import { NextResponse } from "next/server";
import {
  formatDeadlineWIB,
  getDeadlineUrgency,
  parseIndonesianReminderDate,
  sortCourses,
  sortDeadlines,
} from "@/lib/date";
import { generateStudyPack } from "@/lib/gemini";
import { detectFileKind, extractPptxText } from "@/lib/ppt";
import { getSupabaseAdmin } from "@/lib/supabase";
import {
  answerCallbackQuery,
  BTN_DEADLINE,
  BTN_JADWAL,
  BTN_MATERI,
  BTN_STUDY,
  BTN_TAMBAH_PENGINGAT,
  BTN_TUGAS_SELESAI,
  downloadTelegramFile,
  editTelegramMessage,
  escapeTelegramHtml,
  isAuthorizedTelegramChat,
  isValidTelegramSecret,
  MAIN_MENU_KEYBOARD,
  sendTelegramMessage,
  type InlineKeyboardButton,
  type InlineKeyboardMarkup,
} from "@/lib/telegram";
import type { Course, Todo } from "@/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const STORAGE_BUCKET = "course-materials";
const TELEGRAM_MAX_FILE_BYTES = 20 * 1024 * 1024;

interface TelegramPhotoSize {
  file_id: string;
  width: number;
  height: number;
}

interface TelegramDocument {
  file_id: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
}

interface TelegramMessage {
  message_id: number;
  chat: { id: number };
  text?: string;
  caption?: string;
  photo?: TelegramPhotoSize[];
  document?: TelegramDocument;
  reply_to_message?: {
    text?: string;
    caption?: string;
    photo?: TelegramPhotoSize[];
    document?: TelegramDocument;
  };
}

interface TelegramCallbackQuery {
  id: string;
  data?: string;
  message?: {
    message_id: number;
    chat: { id: number };
  };
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

interface PendingPayload {
  kind?: "document" | "photo" | "text";
  fileId?: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  text?: string;
  caption?: string;
  titleHint?: string;
}

interface TelegramSessionRow {
  chat_id: string;
  mode:
    | "idle"
    | "awaiting_material_input"
    | "awaiting_study_input"
    | "awaiting_reminder_input"
    | "choosing_destination"
    | "choosing_course";
  selected_course_id: string | null;
  pending_payload: PendingPayload;
}

function truncateLabel(text: string, max = 38): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function stripCommand(input: string, cmd: string): string {
  const regex = new RegExp(`^/${cmd}(?:@[a-zA-Z0-9_]+)?\\s*`, "i");
  return input.replace(regex, "").trim();
}

function sanitizeFileName(name: string): string {
  return (
    name
      .normalize("NFKD")
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .replace(/_+/g, "_")
      .slice(0, 120) || "materi"
  );
}

function matchCourse(courses: Course[], query: string): Course | null {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return null;

  const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const compactQuery = compact(normalized);

  const exact = courses.find(
    (c) =>
      (c.code && c.code.toLowerCase() === normalized) ||
      c.name.toLowerCase() === normalized
  );
  if (exact) return exact;

  const partial = courses.find(
    (c) =>
      (c.code && c.code.toLowerCase().includes(normalized)) ||
      c.name.toLowerCase().includes(normalized) ||
      normalized.includes(c.name.toLowerCase())
  );
  if (partial) return partial;

  if (!compactQuery) return null;
  const fuzzy = courses.find(
    (c) =>
      (c.code && compact(c.code).includes(compactQuery)) ||
      compact(c.name).includes(compactQuery)
  );
  return fuzzy ?? null;
}

function extractUrlAndNotes(raw: string): { linkUrl: string; notes: string } {
  const urlMatch = raw.match(/https?:\/\/[^\s]+/i);
  if (!urlMatch) {
    return { linkUrl: "", notes: raw.trim() };
  }
  const linkUrl = urlMatch[0].trim();
  const remaining = raw.replace(linkUrl, "").trim();
  return { linkUrl, notes: remaining };
}

function canProcessWithStudyBuddy(payload: PendingPayload): boolean {
  if (payload.kind === "photo") return true;
  if (payload.kind === "document") {
    const kind = detectFileKind(payload.fileName || "", payload.mimeType || "");
    return kind === "pptx" || kind === "pdf" || kind === "image";
  }
  if (payload.kind === "text") {
    const { notes } = extractUrlAndNotes(payload.text || "");
    // Teks panjang (>= 40 karakter non-URL) cocok diolah jadi Ringkasan, Flashcard & Quiz
    return notes.length >= 40;
  }
  return false;
}

function buildWelcomeMessage(): string {
  return [
    "<b>🌸 Halo Peen! Siap bantu kuliahmu hari ini</b>",
    "",
    "Pilih menu langsung di bawah atau langsung kirim file/link apa saja:",
    "",
    "• <b>📚 Simpan Materi</b> — Upload PPT/PDF, link Google Drive, atau catatan per MK (bisa langsung sekalian diolah ke Study Buddy!)",
    "• <b>🧠 Study Buddy AI</b> — Ubah PPTX/PDF/foto/teks jadi Ringkasan, Flashcard & 10 Soal Quiz",
    "• <b>⏰ Cek Deadline</b> — Lihat semua deadline MK & pengingat pribadi",
    "• <b>✅ Tugas Selesai</b> — Tandai tugas/pengingat sudah selesai langsung dari Telegram",
    "• <b>➕ Tambah Pengingat</b> — Tambah pengingat pribadi/acara/tagihan selain MK langsung dari chat!",
    "• <b>📅 Jadwal Kuliah</b> — Lihat jadwal kuliah semester ini",
    "",
    "<i>Tip: Langsung kirim file PPTX/PDF/foto ke chat ini → kamu bisa pilih <b>✨ Keduanya (Materi + Study Buddy)</b> biar nggak perlu kirim dua kali!</i>",
  ].join("\n");
}

function buildCourseKeyboard(
  courses: Course[],
  prefix: "course_pick" | "course_save" | "course_both"
): InlineKeyboardMarkup {
  const rows: InlineKeyboardButton[][] = courses.map((c) => [
    {
      text: `📘 ${c.code ? `[${c.code}] ` : ""}${c.name}`,
      callback_data: `${prefix}:${c.id}`,
    },
  ]);
  rows.push([{ text: "❌ Batal", callback_data: "cancel" }]);
  return { inline_keyboard: rows };
}

function buildTodoCompleteKeyboard(todos: Todo[]): InlineKeyboardMarkup {
  const rows: InlineKeyboardButton[][] = todos.slice(0, 10).map((todo) => {
    const prefix = todo.course?.code || todo.course?.name || todo.custom_label || "Pribadi";
    const label = `${prefix}: ${todo.title}`;
    return [
      {
        text: `✅ ${truncateLabel(label, 42)}`,
        callback_data: `todo_done:${todo.id}`,
      },
    ];
  });
  rows.push([{ text: "❌ Tutup", callback_data: "cancel" }]);
  return { inline_keyboard: rows };
}

async function getSession(chatId: number | string): Promise<TelegramSessionRow | null> {
  const supabase = getSupabaseAdmin();
  const { data } = await supabase
    .from("telegram_sessions")
    .select("*")
    .eq("chat_id", String(chatId))
    .maybeSingle();
  return (data as TelegramSessionRow | null) ?? null;
}

async function upsertSession(
  chatId: number | string,
  patch: {
    mode: TelegramSessionRow["mode"];
    selected_course_id?: string | null;
    pending_payload?: PendingPayload;
  }
): Promise<void> {
  const supabase = getSupabaseAdmin();
  await supabase.from("telegram_sessions").upsert({
    chat_id: String(chatId),
    mode: patch.mode,
    selected_course_id: patch.selected_course_id ?? null,
    pending_payload: patch.pending_payload ?? {},
  });
}

async function clearSession(chatId: number | string): Promise<void> {
  await upsertSession(chatId, {
    mode: "idle",
    selected_course_id: null,
    pending_payload: {},
  });
}

function extractPayloadFromMessage(message: TelegramMessage): PendingPayload | null {
  const doc = message.document ?? message.reply_to_message?.document;
  if (doc?.file_id) {
    return {
      kind: "document",
      fileId: doc.file_id,
      fileName: doc.file_name || "materi",
      mimeType: doc.mime_type || "",
      fileSize: doc.file_size,
      caption: (message.caption || message.text || "").trim(),
    };
  }

  const photos =
    message.photo && message.photo.length > 0
      ? message.photo
      : message.reply_to_message?.photo;
  if (photos && photos.length > 0) {
    const best = photos[photos.length - 1];
    return {
      kind: "photo",
      fileId: best.file_id,
      fileName: "foto-materi.jpg",
      mimeType: "image/jpeg",
      caption: (message.caption || message.text || "").trim(),
    };
  }

  const text = (message.text || message.caption || "").trim();
  if (text) {
    return {
      kind: "text",
      text,
    };
  }

  return null;
}

async function saveMaterialPayloadToCourse(
  chatId: number,
  course: Course,
  payload: PendingPayload,
  options?: {
    explicitTitle?: string;
    offerStudyBuddy?: boolean;
  }
): Promise<{ savedTitle: string; saved: boolean }> {
  const supabase = getSupabaseAdmin();
  let linkUrl = "";
  let notes = "";
  let title = (options?.explicitTitle || payload.titleHint || "").trim();

  if (payload.kind === "document" && payload.fileId) {
    if (payload.fileSize && payload.fileSize > TELEGRAM_MAX_FILE_BYTES) {
      await sendTelegramMessage(
        chatId,
        "⚠️ Ukuran file melebihi batas Telegram Bot (20MB). Untuk file > 20MB, unggah langsung dari tombol <b>Tambah / Upload Materi</b> di web (maks 50MB) ya!",
        MAIN_MENU_KEYBOARD
      );
      return { savedTitle: "", saved: false };
    }

    const downloaded = await downloadTelegramFile(
      payload.fileId,
      payload.fileName,
      payload.mimeType
    );
    const objectPath = `materials/${Date.now()}-${sanitizeFileName(downloaded.fileName)}`;
    const { error: uploadErr } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(objectPath, downloaded.buffer, {
        contentType: downloaded.mimeType,
        upsert: false,
      });
    if (uploadErr) throw uploadErr;

    const { data: pubData } = supabase.storage
      .from(STORAGE_BUCKET)
      .getPublicUrl(objectPath);
    linkUrl = pubData.publicUrl;

    const cleanCaption = (payload.caption || "").replace(/^\/materi\S*\s*/i, "").trim();
    title = title || cleanCaption || downloaded.fileName.replace(/\.[^/.]+$/, "");
    notes = `File diunggah via Telegram: ${downloaded.fileName}`;
  } else if (payload.kind === "photo" && payload.fileId) {
    const downloaded = await downloadTelegramFile(payload.fileId, "foto-materi.jpg", "image/jpeg");
    const objectPath = `materials/${Date.now()}-foto-materi.jpg`;
    const { error: uploadErr } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(objectPath, downloaded.buffer, {
        contentType: downloaded.mimeType,
        upsert: false,
      });
    if (uploadErr) throw uploadErr;

    const { data: pubData } = supabase.storage
      .from(STORAGE_BUCKET)
      .getPublicUrl(objectPath);
    linkUrl = pubData.publicUrl;

    const cleanCaption = (payload.caption || "").replace(/^\/materi\S*\s*/i, "").trim();
    title = title || cleanCaption || "Foto Catatan Perkuliahan";
    notes = "Foto materi diunggah via Telegram";
  } else {
    const raw = (payload.text || payload.caption || "").trim();
    const extracted = extractUrlAndNotes(raw);
    linkUrl = extracted.linkUrl;

    const textLines = extracted.notes
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    if (!title) {
      if (textLines.length > 0) {
        title = textLines[0].slice(0, 110);
        notes = textLines.slice(1).join("\n");
      } else if (linkUrl) {
        title = linkUrl.includes("drive.google.com")
          ? "Materi Google Drive"
          : "Link Materi Perkuliahan";
      } else {
        title = "Catatan Materi";
      }
    } else {
      notes = extracted.notes;
    }
  }

  const { error: insertErr } = await supabase.from("materials").insert({
    course_id: course.id,
    title,
    notes,
    link_url: linkUrl,
    source: "telegram",
  });
  if (insertErr) throw insertErr;

  const summaryLines = [
    "✅ <b>Materi berhasil disimpan!</b>",
    "",
    `📚 <b>MK:</b> ${escapeTelegramHtml(course.name)}`,
    `📝 <b>Judul:</b> ${escapeTelegramHtml(title)}`,
    linkUrl ? "🔗 <b>File/Link sudah aktif & bisa dibuka di web!</b>" : "",
    notes ? `💬 <b>Catatan:</b> ${escapeTelegramHtml(notes)}` : "",
  ].filter(Boolean);

  // Tawarkan 1-klik olah materi yang SAMA ke Study Buddy AI agar tidak perlu upload 2x!
  const shouldOffer = options?.offerStudyBuddy !== false && canProcessWithStudyBuddy(payload);
  if (shouldOffer) {
    await upsertSession(chatId, {
      mode: "idle",
      selected_course_id: course.id,
      pending_payload: { ...payload, titleHint: title },
    });
    summaryLines.push(
      "",
      "🧠 <i>Mau sekalian diolah jadi Ringkasan, Flashcard & 10 Soal Quiz di Study Buddy AI?</i>"
    );
    await sendTelegramMessage(chatId, summaryLines.join("\n"), {
      inline_keyboard: [
        [
          { text: "🧠 Ya, Olah ke Study Buddy", callback_data: "study_from_materi" },
          { text: "👌 Tidak, Cukup Materi", callback_data: "skip_study" },
        ],
      ],
    });
  } else {
    await sendTelegramMessage(chatId, summaryLines.join("\n"), MAIN_MENU_KEYBOARD);
  }

  return { savedTitle: title, saved: true };
}

async function processStudyPayload(
  chatId: number,
  payload: PendingPayload,
  titleOverride?: string,
  courseId?: string | null
): Promise<void> {
  await sendTelegramMessage(
    chatId,
    "☁️ <b>Sedang memproses materi dengan Gemini AI...</b>\nTunggu sebentar ya, Ringkasan, Flashcard 3D & 10 Soal Quiz sedang dibuat!"
  );

  let mediaBuffer: Buffer | undefined;
  let mediaMimeType: string | undefined;
  let titleHint = (titleOverride || payload.titleHint || "").trim();
  let textContent = "";
  let sourceType: "text" | "image" | "ppt" | "pdf" = "text";

  if (payload.kind === "document" && payload.fileId) {
    if (payload.fileSize && payload.fileSize > TELEGRAM_MAX_FILE_BYTES) {
      await sendTelegramMessage(
        chatId,
        "⚠️ Ukuran file melebihi batas Telegram Bot (20MB). Silakan unggah lewat tombol <b>Upload PPT / Buat AI</b> di Study Buddy web ya!",
        MAIN_MENU_KEYBOARD
      );
      return;
    }

    const downloaded = await downloadTelegramFile(
      payload.fileId,
      payload.fileName,
      payload.mimeType
    );
    const kind = detectFileKind(downloaded.fileName, downloaded.mimeType);

    if (kind === "ppt") {
      await sendTelegramMessage(
        chatId,
        "⚠️ Format <code>.ppt</code> lama belum bisa dibaca AI. Simpan ulang sebagai <b>.pptx</b> atau <b>.pdf</b> lalu kirim lagi ya!",
        MAIN_MENU_KEYBOARD
      );
      return;
    }

    if (kind === "pptx") {
      const extracted = await extractPptxText(downloaded.buffer);
      sourceType = "ppt";
      titleHint =
        titleHint ||
        (payload.caption || "").replace(/^\/study\S*\s*/i, "").trim() ||
        downloaded.fileName.replace(/\.pptx$/i, "");
      textContent = `File PowerPoint: ${downloaded.fileName} (${extracted.slideCount} slide)\n\n${extracted.text}`;
    } else if (kind === "pdf") {
      sourceType = "pdf";
      titleHint =
        titleHint ||
        (payload.caption || "").replace(/^\/study\S*\s*/i, "").trim() ||
        downloaded.fileName.replace(/\.pdf$/i, "");
      mediaBuffer = downloaded.buffer;
      mediaMimeType = "application/pdf";
    } else if (kind === "image") {
      sourceType = "image";
      titleHint =
        titleHint ||
        (payload.caption || "").replace(/^\/study\S*\s*/i, "").trim() ||
        downloaded.fileName.replace(/\.[^/.]+$/, "");
      mediaBuffer = downloaded.buffer;
      mediaMimeType = downloaded.mimeType;
    } else {
      await sendTelegramMessage(
        chatId,
        "⚠️ Format file ini belum didukung Study Buddy AI. Gunakan file <b>.pptx</b>, <b>.pdf</b>, foto, atau teks ya!",
        MAIN_MENU_KEYBOARD
      );
      return;
    }
  } else if (payload.kind === "photo" && payload.fileId) {
    const downloaded = await downloadTelegramFile(payload.fileId, "foto.jpg", "image/jpeg");
    sourceType = "image";
    mediaBuffer = downloaded.buffer;
    mediaMimeType = downloaded.mimeType;
    titleHint =
      titleHint ||
      (payload.caption || "").replace(/^\/study\S*\s*/i, "").trim() ||
      "Catatan Visual Perkuliahan";
  } else {
    sourceType = "text";
    const raw = (payload.text || payload.caption || "").trim();
    const lines = raw
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (!titleHint && lines.length > 1 && lines[0].length <= 85) {
      titleHint = lines[0];
    }
    textContent = raw;
  }

  const pack = await generateStudyPack({
    titleHint: titleHint || undefined,
    textContent: textContent || undefined,
    imageBuffer: mediaBuffer,
    mimeType: mediaMimeType,
  });

  const supabase = getSupabaseAdmin();
  const { error: insertErr } = await supabase.from("study_sessions").insert({
    course_id: courseId || null,
    title: pack.title,
    source_type: sourceType,
    raw_excerpt: (textContent || titleHint).slice(0, 12000),
    summary: pack.summary,
    flashcards: pack.flashcards,
    quiz: pack.quiz,
  });
  if (insertErr) throw insertErr;

  await sendTelegramMessage(
    chatId,
    [
      "✨ <b>Materi Study Buddy sudah siap!</b>",
      "",
      `☁️ <b>Topik:</b> ${escapeTelegramHtml(pack.title)}`,
      `📌 <b>Ringkasan Inti:</b> ${pack.summary.length} poin`,
      `🃏 <b>Flashcard Interaktif:</b> ${pack.flashcards.length} kartu`,
      `🎯 <b>Bank Mini Quiz:</b> ${pack.quiz.length} soal pilihan ganda (bisa mode 5 atau 10 soal)`,
      "",
      "Buka menu <b>Study Buddy</b> di web buat mulai belajar ya, Peen! 💙",
    ].join("\n"),
    MAIN_MENU_KEYBOARD
  );
}

async function sendScheduleList(chatId: number): Promise<void> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from("courses").select("*");
  if (error) throw error;

  const courses = sortCourses((data ?? []) as Course[]);
  if (courses.length === 0) {
    await sendTelegramMessage(
      chatId,
      "📅 Belum ada jadwal MK tersimpan. Tambahkan di Dashboard Home ya!",
      MAIN_MENU_KEYBOARD
    );
    return;
  }

  const lines = courses.map(
    (c) =>
      `• <b>${escapeTelegramHtml(c.day_of_week)}</b> (${escapeTelegramHtml(
        c.start_time
      )}–${escapeTelegramHtml(c.end_time)})\n  <b>${escapeTelegramHtml(c.name)}</b>${
        c.code ? ` [${escapeTelegramHtml(c.code)}]` : ""
      }\n  📍 ${escapeTelegramHtml(c.room || "-")} • 👩‍🏫 ${escapeTelegramHtml(
        c.lecturer || "-"
      )}`
  );

  await sendTelegramMessage(
    chatId,
    `<b>📚 Jadwal Kuliah Semester Ini</b>\n\n${lines.join("\n\n")}`,
    MAIN_MENU_KEYBOARD
  );
}

async function sendDeadlineList(chatId: number, markMode = false): Promise<void> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("todos")
    .select("*, course:courses(id, code, name)")
    .eq("is_completed", false);
  if (error) throw error;

  const sorted = sortDeadlines((data ?? []) as Todo[]);
  if (sorted.length === 0) {
    await sendTelegramMessage(
      chatId,
      "🎉 Yeay! Semua tugas sudah selesai — tidak ada deadline yang tertunda saat ini.",
      MAIN_MENU_KEYBOARD
    );
    return;
  }

  const lines = sorted.slice(0, 10).map((todo, idx) => {
    const urgency = getDeadlineUrgency(todo.due_at, new Date(), undefined, todo.priority);
    const isPersonal = !todo.course?.name;
    const categoryLabel = todo.course?.name || todo.custom_label || "Pribadi / Lainnya";
    const icon = isPersonal ? "✨" : "📘";
    return `${idx + 1}. <b>${escapeTelegramHtml(todo.title)}</b>\n   ${icon} ${escapeTelegramHtml(
      categoryLabel
    )} • <b>${escapeTelegramHtml(urgency.badge)}</b> (${escapeTelegramHtml(
      urgency.remainingText
    )})\n   ⏰ ${escapeTelegramHtml(formatDeadlineWIB(todo.due_at))}`;
  });

  const heading = markMode
    ? `<b>✅ Pilih Tugas yang Sudah Selesai (${sorted.length} aktif)</b>\n<i>Klik salah satu tombol di bawah untuk langsung mencentang selesai di web & mematikan pengingatnya:</i>`
    : `<b>⏰ Daftar Deadline Aktif (${sorted.length} tugas)</b>`;

  const footer = markMode
    ? ""
    : "\n\n👇 <i>Sudah mengerjakan salah satu tugas? Klik tombolnya di bawah untuk menandai selesai:</i>";

  await sendTelegramMessage(
    chatId,
    `${heading}\n\n${lines.join("\n\n")}${footer}`,
    buildTodoCompleteKeyboard(sorted)
  );
}

export async function POST(request: Request) {
  const secretHeader = request.headers.get("x-telegram-bot-api-secret-token");
  if (!isValidTelegramSecret(secretHeader)) {
    return NextResponse.json({ error: "Unauthorized webhook secret" }, { status: 401 });
  }

  let update: TelegramUpdate;
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return NextResponse.json({ ok: true });
  }

  // ========================================================================
  // 1. HANDLE INLINE BUTTON CLICKS (callback_query)
  // ========================================================================
  if (update.callback_query) {
    const cq = update.callback_query;
    const chatId = cq.message?.chat.id;
    const msgId = cq.message?.message_id;
    const data = cq.data || "";

    if (!chatId || !isAuthorizedTelegramChat(chatId)) {
      await answerCallbackQuery(cq.id);
      return NextResponse.json({ ok: true, ignored: true });
    }

    try {
      if (data === "cancel") {
        await clearSession(chatId);
        await answerCallbackQuery(cq.id, "Ditutup");
        if (msgId) {
          await editTelegramMessage(chatId, msgId, "👌 Siap! Pilih tombol menu di bawah kapan saja ya.");
        }
        return NextResponse.json({ ok: true });
      }

      // User memilih "Tidak, Cukup Materi" setelah materi tersimpan
      if (data === "skip_study") {
        await clearSession(chatId);
        await answerCallbackQuery(cq.id, "Oke, cukup simpan di Materi");
        if (msgId) {
          await editTelegramMessage(
            chatId,
            msgId,
            "✅ <b>Tersimpan di Materi saja!</b>\nSiap kapan saja kalau mau kirim materi berikutnya."
          );
        }
        return NextResponse.json({ ok: true });
      }

      // User memilih "Ya, Olah ke Study Buddy" tepat setelah materi tersimpan!
      if (data === "study_from_materi") {
        const session = await getSession(chatId);
        const payload = session?.pending_payload;
        const linkedCourseId = session?.selected_course_id ?? null;
        await clearSession(chatId);
        await answerCallbackQuery(cq.id, "Mengolah ke Study Buddy AI...");

        if (!payload || !payload.kind) {
          await sendTelegramMessage(
            chatId,
            "⚠️ Data materi sebelumnya sudah kedaluwarsa. Kirim ulang file/teksnya ya!",
            MAIN_MENU_KEYBOARD
          );
          return NextResponse.json({ ok: true });
        }

        if (msgId) {
          await editTelegramMessage(
            chatId,
            msgId,
            "✅ <b>Materi tersimpan + sedang diolah ke Study Buddy AI...</b>"
          );
        }
        await processStudyPayload(chatId, payload, payload.titleHint, linkedCourseId);
        return NextResponse.json({ ok: true });
      }

      // Tandai tugas SELESAI langsung dari Telegram
      if (data.startsWith("todo_done:")) {
        const todoId = data.slice("todo_done:".length);
        const supabase = getSupabaseAdmin();
        const { data: updated, error } = await supabase
          .from("todos")
          .update({
            is_completed: true,
            completed_at: new Date().toISOString(),
          })
          .eq("id", todoId)
          .select("*, course:courses(id, code, name)")
          .single();

        if (error || !updated) {
          await answerCallbackQuery(cq.id, "Tugas tidak ditemukan");
          return NextResponse.json({ ok: true });
        }

        const doneTodo = updated as Todo;
        await answerCallbackQuery(cq.id, "Ditandai selesai! 🎉");

        const { data: remainingData } = await supabase
          .from("todos")
          .select("*, course:courses(id, code, name)")
          .eq("is_completed", false);
        const remaining = sortDeadlines((remainingData ?? []) as Todo[]);

        const statusLines = [
          `🎉 <b>Selesai: ${escapeTelegramHtml(doneTodo.title)}</b>`,
          doneTodo.course?.name
            ? `📘 MK: ${escapeTelegramHtml(doneTodo.course.name)}`
            : "",
          "✅ Otomatis tercentang selesai di web & tidak akan diingatkan lagi!",
          "",
          remaining.length > 0
            ? `Masih tersisa <b>${remaining.length} tugas aktif</b>. Klik tombol di bawah jika ada lagi yang sudah selesai:`
            : "🏆 <b>Semua tugas sudah beres!</b> Keren banget!",
        ]
          .filter(Boolean)
          .join("\n");

        const buttons: InlineKeyboardButton[][] = remaining.slice(0, 8).map((t) => [
          {
            text: `✅ ${truncateLabel(t.title, 40)}`,
            callback_data: `todo_done:${t.id}`,
          },
        ]);
        buttons.push([
          {
            text: `↩️ Batalkan "${truncateLabel(doneTodo.title, 24)}"`,
            callback_data: `todo_undo:${doneTodo.id}`,
          },
        ]);

        if (msgId) {
          await editTelegramMessage(chatId, msgId, statusLines, {
            inline_keyboard: buttons,
          });
        } else {
          await sendTelegramMessage(chatId, statusLines, {
            inline_keyboard: buttons,
          });
        }
        return NextResponse.json({ ok: true });
      }

      // Batalkan centang selesai jika tidak sengaja terpencet
      if (data.startsWith("todo_undo:")) {
        const todoId = data.slice("todo_undo:".length);
        const supabase = getSupabaseAdmin();
        const { data: reverted } = await supabase
          .from("todos")
          .update({
            is_completed: false,
            completed_at: null,
          })
          .eq("id", todoId)
          .select("id, title")
          .single();

        await answerCallbackQuery(cq.id, "Dikembalikan ke daftar aktif");
        if (msgId && reverted) {
          await editTelegramMessage(
            chatId,
            msgId,
            `↩️ Tugas <b>${escapeTelegramHtml(
              (reverted as { title: string }).title
            )}</b> dikembalikan ke daftar aktif.`
          );
        }
        return NextResponse.json({ ok: true });
      }

      // User memilih simpan ke Materi saja ATAU Keduanya (Materi + Study Buddy)
      if (data === "dest:materi" || data === "dest:both") {
        const isBoth = data === "dest:both";
        const supabase = getSupabaseAdmin();
        const { data: coursesData, error } = await supabase.from("courses").select("*");
        if (error) throw error;
        const courses = sortCourses((coursesData ?? []) as Course[]);

        if (courses.length === 0) {
          await clearSession(chatId);
          await answerCallbackQuery(cq.id);
          await sendTelegramMessage(
            chatId,
            "📅 Belum ada Mata Kuliah. Tambahkan MK dulu di Dashboard Home web, lalu coba lagi ya!",
            MAIN_MENU_KEYBOARD
          );
          return NextResponse.json({ ok: true });
        }

        const session = await getSession(chatId);
        await upsertSession(chatId, {
          mode: "choosing_course",
          pending_payload: session?.pending_payload ?? {},
        });
        await answerCallbackQuery(cq.id, "Pilih mata kuliah");

        const kb = buildCourseKeyboard(courses, isBoth ? "course_both" : "course_save");
        const heading = isBoth
          ? "✨ <b>Simpan ke Materi + Study Buddy AI</b>\nPilih Mata Kuliah tujuan:"
          : "📚 <b>Pilih Mata Kuliah tujuan:</b>";

        if (msgId) {
          await editTelegramMessage(chatId, msgId, heading, kb);
        } else {
          await sendTelegramMessage(chatId, heading, kb);
        }
        return NextResponse.json({ ok: true });
      }

      // User memilih olah ke Study Buddy AI saja
      if (data === "dest:study") {
        const session = await getSession(chatId);
        const payload = session?.pending_payload;
        await clearSession(chatId);
        await answerCallbackQuery(cq.id, "Memproses Study Buddy AI...");

        if (!payload || !payload.kind) {
          await sendTelegramMessage(
            chatId,
            "⚠️ Data materi sebelumnya tidak ditemukan. Kirim ulang file/foto/teksnya ya!",
            MAIN_MENU_KEYBOARD
          );
          return NextResponse.json({ ok: true });
        }

        if (msgId) {
          await editTelegramMessage(chatId, msgId, "🧠 <b>Dipilih: Study Buddy AI</b>");
        }
        await processStudyPayload(chatId, payload);
        return NextResponse.json({ ok: true });
      }

      // User mengklik MK untuk simpan ke Materi saja (plus tawaran 1-klik lanjut ke Study Buddy!)
      if (data.startsWith("course_save:")) {
        const courseId = data.slice("course_save:".length);
        const session = await getSession(chatId);
        const payload = session?.pending_payload;
        await clearSession(chatId);
        await answerCallbackQuery(cq.id, "Menyimpan materi...");

        if (!payload || !payload.kind) {
          await sendTelegramMessage(
            chatId,
            "⚠️ File/pesan sebelumnya sudah kedaluwarsa. Kirim ulang ya!",
            MAIN_MENU_KEYBOARD
          );
          return NextResponse.json({ ok: true });
        }

        const supabase = getSupabaseAdmin();
        const { data: course } = await supabase
          .from("courses")
          .select("*")
          .eq("id", courseId)
          .single();

        if (!course) {
          await sendTelegramMessage(chatId, "❌ Mata kuliah tidak ditemukan.", MAIN_MENU_KEYBOARD);
          return NextResponse.json({ ok: true });
        }

        if (msgId) {
          await editTelegramMessage(
            chatId,
            msgId,
            `⏳ Menyimpan ke <b>${escapeTelegramHtml((course as Course).name)}</b>...`
          );
        }
        await saveMaterialPayloadToCourse(chatId, course as Course, payload, {
          offerStudyBuddy: true,
        });
        return NextResponse.json({ ok: true });
      }

      // User mengklik MK untuk langsung simpan ke Materi DAN olah ke Study Buddy sekaligus!
      if (data.startsWith("course_both:")) {
        const courseId = data.slice("course_both:".length);
        const session = await getSession(chatId);
        const payload = session?.pending_payload;
        await clearSession(chatId);
        await answerCallbackQuery(cq.id, "Menyimpan & mengolah AI...");

        if (!payload || !payload.kind) {
          await sendTelegramMessage(
            chatId,
            "⚠️ File/pesan sebelumnya sudah kedaluwarsa. Kirim ulang ya!",
            MAIN_MENU_KEYBOARD
          );
          return NextResponse.json({ ok: true });
        }

        const supabase = getSupabaseAdmin();
        const { data: course } = await supabase
          .from("courses")
          .select("*")
          .eq("id", courseId)
          .single();

        if (!course) {
          await sendTelegramMessage(chatId, "❌ Mata kuliah tidak ditemukan.", MAIN_MENU_KEYBOARD);
          return NextResponse.json({ ok: true });
        }

        if (msgId) {
          await editTelegramMessage(
            chatId,
            msgId,
            `✨ <b>Menyimpan ke ${escapeTelegramHtml(
              (course as Course).name
            )} & mengolah ke Study Buddy AI...</b>`
          );
        }
        const res = await saveMaterialPayloadToCourse(chatId, course as Course, payload, {
          offerStudyBuddy: false,
        });
        if (res.saved) {
          await processStudyPayload(chatId, payload, res.savedTitle, courseId);
        }
        return NextResponse.json({ ok: true });
      }

      // User menekan menu "Simpan Materi" dulu, lalu klik salah satu tombol MK
      if (data.startsWith("course_pick:")) {
        const courseId = data.slice("course_pick:".length);
        const supabase = getSupabaseAdmin();
        const { data: course } = await supabase
          .from("courses")
          .select("*")
          .eq("id", courseId)
          .single();

        if (!course) {
          await answerCallbackQuery(cq.id, "MK tidak ditemukan");
          return NextResponse.json({ ok: true });
        }

        await upsertSession(chatId, {
          mode: "awaiting_material_input",
          selected_course_id: courseId,
          pending_payload: {},
        });
        await answerCallbackQuery(cq.id, "MK dipilih!");

        const promptText = [
          `📚 <b>MK dipilih: ${escapeTelegramHtml((course as Course).name)}</b>`,
          "",
          "Sekarang silakan <b>langsung kirim</b> salah satu ini:",
          "• File <b>PPT / PPTX / PDF</b>",
          "• Link <b>Google Drive</b> + judul",
          "• Foto catatan atau teks materi",
          "",
          "<i>Setelah tersimpan, kamu bisa langsung klik 1 tombol kalau mau sekalian diolah ke Study Buddy AI!</i>",
        ].join("\n");

        if (msgId) {
          await editTelegramMessage(chatId, msgId, promptText, {
            inline_keyboard: [[{ text: "❌ Batal", callback_data: "cancel" }]],
          });
        } else {
          await sendTelegramMessage(chatId, promptText, MAIN_MENU_KEYBOARD);
        }
        return NextResponse.json({ ok: true });
      }

      await answerCallbackQuery(cq.id);
      return NextResponse.json({ ok: true });
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : "Terjadi kesalahan.";
      await answerCallbackQuery(cq.id);
      await sendTelegramMessage(
        chatId,
        `❌ <b>Gagal memproses:</b>\n<code>${escapeTelegramHtml(errMsg)}</code>`,
        MAIN_MENU_KEYBOARD
      );
      return NextResponse.json({ ok: true });
    }
  }

  // ========================================================================
  // 2. HANDLE NORMAL MESSAGES (Teks, Tombol Menu Bawah, File PPT/PDF, Foto)
  // ========================================================================
  const message = update.message;
  if (!message || !message.chat) {
    return NextResponse.json({ ok: true });
  }

  const chatId = message.chat.id;
  if (!isAuthorizedTelegramChat(chatId)) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const rawText = (message.text || message.caption || "").trim();

  try {
    if (/^\/(start|help|menu)(?:@\w+)?\b/i.test(rawText)) {
      await clearSession(chatId);
      await sendTelegramMessage(chatId, buildWelcomeMessage(), MAIN_MENU_KEYBOARD);
      return NextResponse.json({ ok: true });
    }

    if (rawText === BTN_JADWAL || /^\/jadwal(?:@\w+)?\b/i.test(rawText)) {
      await clearSession(chatId);
      await sendScheduleList(chatId);
      return NextResponse.json({ ok: true });
    }

    if (rawText === BTN_DEADLINE || /^\/deadline(?:@\w+)?\b/i.test(rawText)) {
      await clearSession(chatId);
      await sendDeadlineList(chatId, false);
      return NextResponse.json({ ok: true });
    }

    if (rawText === BTN_TUGAS_SELESAI || /^\/selesai(?:@\w+)?\b/i.test(rawText)) {
      await clearSession(chatId);
      await sendDeadlineList(chatId, true);
      return NextResponse.json({ ok: true });
    }

    if (rawText === BTN_TAMBAH_PENGINGAT || /^\/ingatkan(?:@\w+)?\b/i.test(rawText)) {
      await upsertSession(chatId, { mode: "awaiting_reminder_input" });
      await sendTelegramMessage(
        chatId,
        [
          "➕ <b>Tambah Pengingat Pribadi / Non-MK</b>",
          "",
          "Kirim dengan format:",
          "<code>Judul Pengingat | Tanggal &amp; Jam | Kategori (opsional)</code>",
          "",
          "<b>Contoh:</b>",
          "• <code>Bayar kos | besok 19:00 | Keuangan</code>",
          "• <code>Rapat organisasi | 10 Jan 15:00 | Organisasi</code>",
          "• <code>Janji dokter gigi | lusa 10:00</code>",
          "",
          "<i>Otomatis masuk ke Web Tab 1 &amp; dikirim pengingatnya jam 08.00 dan 12.00 WIB!</i>",
        ].join("\n"),
        { inline_keyboard: [[{ text: "❌ Batal", callback_data: "cancel" }]] }
      );
      return NextResponse.json({ ok: true });
    }

    if (rawText === BTN_MATERI || rawText === "📚 Simpan Materi (Tab 2)") {
      const supabase = getSupabaseAdmin();
      const { data: coursesData, error } = await supabase.from("courses").select("*");
      if (error) throw error;
      const courses = sortCourses((coursesData ?? []) as Course[]);

      if (courses.length === 0) {
        await sendTelegramMessage(
          chatId,
          "📅 Belum ada Mata Kuliah. Tambahkan MK dulu di Dashboard Home web, nanti langsung muncul tombol pilihannya di sini!",
          MAIN_MENU_KEYBOARD
        );
        return NextResponse.json({ ok: true });
      }

      await upsertSession(chatId, { mode: "choosing_course" });
      await sendTelegramMessage(
        chatId,
        "📚 <b>Simpan Materi</b>\nPilih Mata Kuliah lewat tombol di bawah ini:",
        buildCourseKeyboard(courses, "course_pick")
      );
      return NextResponse.json({ ok: true });
    }

    if (rawText === BTN_STUDY || rawText === "🧠 Study Buddy AI (Tab 3)") {
      await upsertSession(chatId, { mode: "awaiting_study_input" });
      await sendTelegramMessage(
        chatId,
        [
          "🧠 <b>Mode Study Buddy AI Aktif!</b>",
          "",
          "Sekarang langsung kirim salah satu ini:",
          "• File <b>PowerPoint (.pptx)</b> atau <b>PDF</b>",
          "• <b>Foto papan tulis</b> atau screenshot slide",
          "• Copy-paste <b>teks materi panjang</b>",
          "",
          "Gemini AI akan otomatis membuatkan <b>Ringkasan, Flashcard 3D & 10 Soal Quiz</b>!",
        ].join("\n"),
        { inline_keyboard: [[{ text: "❌ Batal", callback_data: "cancel" }]] }
      );
      return NextResponse.json({ ok: true });
    }

    if (/^\/materi(?:@\w+)?\b/i.test(rawText)) {
      await clearSession(chatId);
      const payloadStr = stripCommand(rawText, "materi");
      const parts = payloadStr.split("|").map((p) => p.trim());
      const courseQuery = parts[0] || "";
      const extractedPayload = extractPayloadFromMessage(message);

      if (!courseQuery) {
        await sendTelegramMessage(
          chatId,
          "Tips: Kamu nggak perlu ketik <code>/materi</code> lagi! Cukup klik tombol <b>📚 Simpan Materi</b> di bawah atau langsung kirim file/link-nya saja.",
          MAIN_MENU_KEYBOARD
        );
        return NextResponse.json({ ok: true });
      }

      const supabase = getSupabaseAdmin();
      const { data: coursesData, error } = await supabase.from("courses").select("*");
      if (error) throw error;
      const courses = (coursesData ?? []) as Course[];
      const matched = matchCourse(courses, courseQuery);

      if (!matched) {
        await sendTelegramMessage(
          chatId,
          `❌ MK <b>"${escapeTelegramHtml(courseQuery)}"</b> tidak ditemukan. Pilih MK lewat tombol di bawah saja ya:`,
          buildCourseKeyboard(sortCourses(courses), "course_pick")
        );
        return NextResponse.json({ ok: true });
      }

      const restText = parts.slice(1).join("\n").trim();
      const finalPayload: PendingPayload =
        extractedPayload && (extractedPayload.kind === "document" || extractedPayload.kind === "photo")
          ? { ...extractedPayload, caption: parts[1] || "" }
          : { kind: "text", text: restText || payloadStr };

      await saveMaterialPayloadToCourse(chatId, matched, finalPayload, {
        explicitTitle: parts[1] || undefined,
        offerStudyBuddy: true,
      });
      return NextResponse.json({ ok: true });
    }

    if (/^\/study(?:@\w+)?\b/i.test(rawText)) {
      await clearSession(chatId);
      const content = stripCommand(rawText, "study");
      const extractedPayload = extractPayloadFromMessage(message);

      if (!extractedPayload) {
        await upsertSession(chatId, { mode: "awaiting_study_input" });
        await sendTelegramMessage(
          chatId,
          "🧠 Kirim sekarang file <b>PPTX / PDF / foto / teks</b> untuk diolah Study Buddy AI!",
          MAIN_MENU_KEYBOARD
        );
        return NextResponse.json({ ok: true });
      }

      const finalPayload: PendingPayload =
        extractedPayload.kind === "text"
          ? { kind: "text", text: content }
          : extractedPayload;
      await processStudyPayload(chatId, finalPayload, content || undefined);
      return NextResponse.json({ ok: true });
    }

    // ======================================================================
    // 3. ZERO-COMMAND SMART FLOW: User langsung kirim PPT/PDF/Foto/Link/Teks!
    // ======================================================================
    const payload = extractPayloadFromMessage(message);
    if (!payload) {
      await sendTelegramMessage(chatId, buildWelcomeMessage(), MAIN_MENU_KEYBOARD);
      return NextResponse.json({ ok: true });
    }

    const session = await getSession(chatId);

    // Jika sebelumnya sudah klik "Simpan Materi" & memilih MK -> simpan + tawarkan Study Buddy!
    if (session?.mode === "awaiting_material_input" && session.selected_course_id) {
      const supabase = getSupabaseAdmin();
      const { data: course } = await supabase
        .from("courses")
        .select("*")
        .eq("id", session.selected_course_id)
        .single();
      await clearSession(chatId);

      if (course) {
        await saveMaterialPayloadToCourse(chatId, course as Course, payload, {
          offerStudyBuddy: true,
        });
        return NextResponse.json({ ok: true });
      }
    }

    if (session?.mode === "awaiting_study_input") {
      await clearSession(chatId);
      await processStudyPayload(chatId, payload);
      return NextResponse.json({ ok: true });
    }

    // Jika sedang menunggu input Pengingat Pribadi/Lainnya dari tombol "➕ Tambah Pengingat"
    if (session?.mode === "awaiting_reminder_input") {
      const textInput = (payload.text || payload.caption || "").trim();
      const parts = textInput.split("|").map((p) => p.trim());
      const title = parts[0] || "";
      const dateStr = parts[1] || "";
      const customLabel = parts[2] || "Pribadi / Lainnya";

      const parsedDue = parseIndonesianReminderDate(dateStr);
      if (!title || !parsedDue) {
        await sendTelegramMessage(
          chatId,
          [
            "⚠️ Format tanggalnya belum terbaca. Coba kirim seperti contoh ini ya:",
            "• <code>Bayar listrik | besok 19:00</code>",
            "• <code>Rapat BEM | 10 Jan 15:00 | Organisasi</code>",
            "• <code>Checkup | 15/01 09:00 | Kesehatan</code>",
          ].join("\n"),
          { inline_keyboard: [[{ text: "❌ Batal", callback_data: "cancel" }]] }
        );
        return NextResponse.json({ ok: true });
      }

      await clearSession(chatId);
      const supabase = getSupabaseAdmin();
      const { error: insertErr } = await supabase.from("todos").insert({
        course_id: null,
        custom_label: customLabel,
        title,
        notes: "Ditambahkan via Telegram",
        due_at: parsedDue.toISOString(),
        priority: "medium",
        is_completed: false,
      });
      if (insertErr) throw insertErr;

      const urgency = getDeadlineUrgency(parsedDue.toISOString(), new Date(), undefined, "medium");
      await sendTelegramMessage(
        chatId,
        [
          "✅ <b>Pengingat berhasil ditambahkan!</b>",
          "",
          `✨ <b>Kategori:</b> ${escapeTelegramHtml(customLabel)}`,
          `📝 <b>Agenda:</b> ${escapeTelegramHtml(title)}`,
          `⏰ <b>Waktu:</b> ${escapeTelegramHtml(formatDeadlineWIB(parsedDue.toISOString()))} (${escapeTelegramHtml(urgency.badge)})`,
          "",
          "Sudah tersimpan di Web Tab 1 & otomatis diingatkan tiap jam 08.00 & 12.00 WIB! 🌸",
        ].join("\n"),
        MAIN_MENU_KEYBOARD
      );
      return NextResponse.json({ ok: true });
    }

    await upsertSession(chatId, {
      mode: "choosing_destination",
      pending_payload: payload,
    });

    const previewLabel =
      payload.kind === "document"
        ? `📎 File: <b>${escapeTelegramHtml(payload.fileName || "Dokumen")}</b>`
        : payload.kind === "photo"
        ? "🖼️ <b>Foto / Screenshot diterima!</b>"
        : `📝 <b>Pesan diterima:</b> ${escapeTelegramHtml((payload.text || "").slice(0, 90))}${
            (payload.text || "").length > 90 ? "..." : ""
          }`;

    const inlineRows: InlineKeyboardButton[][] = [
      [{ text: "📚 Simpan ke Materi", callback_data: "dest:materi" }],
      [{ text: "🧠 Olah di Study Buddy AI", callback_data: "dest:study" }],
    ];
    if (canProcessWithStudyBuddy(payload)) {
      inlineRows.push([
        { text: "✨ Keduanya (Materi + Study Buddy)", callback_data: "dest:both" },
      ]);
    }
    inlineRows.push([{ text: "❌ Batal", callback_data: "cancel" }]);

    await sendTelegramMessage(
      chatId,
      `${previewLabel}\n\nMau dimasukkan ke mana? Klik tombol di bawah ini 👇`,
      { inline_keyboard: inlineRows }
    );

    return NextResponse.json({ ok: true });
  } catch (error) {
    const errMessage = error instanceof Error ? error.message : "Terjadi kesalahan server.";
    try {
      await sendTelegramMessage(
        chatId,
        `❌ <b>Gagal memproses:</b>\n<code>${escapeTelegramHtml(errMessage)}</code>`,
        MAIN_MENU_KEYBOARD
      );
    } catch {
      // Abaikan jika gagal kirim balik pesan error
    }
    return NextResponse.json({ ok: true, error: errMessage });
  }
}
