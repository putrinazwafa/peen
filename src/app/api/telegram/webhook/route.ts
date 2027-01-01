import { NextResponse } from "next/server";
import { formatDeadlineWIB, getDeadlineUrgency, sortCourses, sortDeadlines } from "@/lib/date";
import { generateStudyPack } from "@/lib/gemini";
import { detectFileKind, extractPptxText } from "@/lib/ppt";
import { getSupabaseAdmin } from "@/lib/supabase";
import {
  answerCallbackQuery,
  BTN_DEADLINE,
  BTN_JADWAL,
  BTN_MATERI,
  BTN_STUDY,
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
}

interface TelegramSessionRow {
  chat_id: string;
  mode:
    | "idle"
    | "awaiting_material_input"
    | "awaiting_study_input"
    | "choosing_destination"
    | "choosing_course";
  selected_course_id: string | null;
  pending_payload: PendingPayload;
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

function buildWelcomeMessage(): string {
  return [
    "<b>🌸 Halo! Selamat datang di Student OS Bot</b>",
    "",
    "Sekarang kamu <b>tidak perlu repot ketik /materi atau /study</b> lagi! Pilih salah satu cara super gampang:",
    "",
    "<b>✨ Cara 1 (Langsung Kirim Apa Saja):</b>",
    "Langsung kirim atau <i>forward</i> file <b>PPT/PDF</b>, <b>foto papan tulis</b>, <b>link Google Drive</b>, atau <b>catatan teks</b> → Bot otomatis munculkan tombol pilih <b>Tab 2 (Materi)</b> atau <b>Tab 3 (Study Buddy)</b>!",
    "",
    "<b>✨ Cara 2 (Klik Tombol Menu di Bawah):</b>",
    "• <b>📚 Simpan Materi (Tab 2)</b> → pilih MK lewat tombol, lalu kirim file/link",
    "• <b>🧠 Study Buddy AI (Tab 3)</b> → kirim PPTX/PDF/foto/teks langsung jadi Ringkasan, Flashcard & Quiz",
    "• <b>⏰ Cek Deadline</b> & <b>📅 Jadwal Kuliah</b> → tinggal 1x klik!",
  ].join("\n");
}

function buildCourseKeyboard(
  courses: Course[],
  prefix: "course_pick" | "course_save"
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
  explicitTitle?: string
): Promise<void> {
  const supabase = getSupabaseAdmin();
  let linkUrl = "";
  let notes = "";
  let title = (explicitTitle || "").trim();

  if (payload.kind === "document" && payload.fileId) {
    if (payload.fileSize && payload.fileSize > TELEGRAM_MAX_FILE_BYTES) {
      await sendTelegramMessage(
        chatId,
        "⚠️ Ukuran file melebihi batas Telegram Bot (20MB). Untuk file > 20MB, unggah langsung dari tombol <b>Tambah / Upload Materi</b> di Tab 2 web (maks 50MB) ya!",
        MAIN_MENU_KEYBOARD
      );
      return;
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

  await sendTelegramMessage(
    chatId,
    [
      "✅ <b>Materi berhasil disimpan ke Tab 2!</b>",
      "",
      `📚 <b>MK:</b> ${escapeTelegramHtml(course.name)}`,
      `📝 <b>Judul:</b> ${escapeTelegramHtml(title)}`,
      linkUrl ? "🔗 <b>File/Link sudah aktif & bisa dibuka di web!</b>" : "",
      notes ? `💬 <b>Catatan:</b> ${escapeTelegramHtml(notes)}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    MAIN_MENU_KEYBOARD
  );
}

async function processStudyPayload(
  chatId: number,
  payload: PendingPayload,
  titleOverride?: string
): Promise<void> {
  await sendTelegramMessage(
    chatId,
    "☁️ <b>Sedang memproses materi dengan Gemini AI...</b>\nTunggu sebentar ya, Ringkasan, Flashcard 3D & Mini Quiz sedang dibuat!"
  );

  let mediaBuffer: Buffer | undefined;
  let mediaMimeType: string | undefined;
  let titleHint = (titleOverride || "").trim();
  let textContent = "";
  let sourceType: "text" | "image" | "ppt" | "pdf" = "text";

  if (payload.kind === "document" && payload.fileId) {
    if (payload.fileSize && payload.fileSize > TELEGRAM_MAX_FILE_BYTES) {
      await sendTelegramMessage(
        chatId,
        "⚠️ Ukuran file melebihi batas Telegram Bot (20MB). Silakan unggah lewat tombol <b>Upload PPT / Buat AI</b> di Tab 3 web ya!",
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
    title: pack.title,
    source_type: sourceType,
    raw_excerpt: (textContent || titleHint).slice(0, 500),
    summary: pack.summary,
    flashcards: pack.flashcards,
    quiz: pack.quiz,
  });
  if (insertErr) throw insertErr;

  await sendTelegramMessage(
    chatId,
    [
      "✨ <b>Materi Study Buddy sudah siap di Tab 3!</b>",
      "",
      `☁️ <b>Topik:</b> ${escapeTelegramHtml(pack.title)}`,
      `📌 <b>Ringkasan Inti:</b> ${pack.summary.length} poin`,
      `🃏 <b>Flashcard Interaktif:</b> ${pack.flashcards.length} kartu`,
      `🎯 <b>Mini Quiz:</b> ${pack.quiz.length} soal pilihan ganda`,
      "",
      "Buka web Student OS → Tab 3 (Study Buddy) untuk mulai belajar! 💙",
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
      "📅 Belum ada jadwal MK tersimpan. Tambahkan di Tab 1 Dashboard Home ya!",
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

async function sendDeadlineList(chatId: number): Promise<void> {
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
      "🎉 Yeay! Tidak ada deadline tugas yang tertunda saat ini.",
      MAIN_MENU_KEYBOARD
    );
    return;
  }

  const lines = sorted.slice(0, 10).map((todo, idx) => {
    const urgency = getDeadlineUrgency(todo.due_at);
    const courseName = todo.course?.name || "Umum";
    return `${idx + 1}. <b>${escapeTelegramHtml(todo.title)}</b>\n   📘 ${escapeTelegramHtml(
      courseName
    )} • <b>${escapeTelegramHtml(urgency.badge)}</b> (${escapeTelegramHtml(
      urgency.remainingText
    )})\n   ⏰ ${escapeTelegramHtml(formatDeadlineWIB(todo.due_at))}`;
  });

  await sendTelegramMessage(
    chatId,
    `<b>⏰ Daftar Deadline Aktif (${sorted.length} tugas)</b>\n\n${lines.join("\n\n")}`,
    MAIN_MENU_KEYBOARD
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
        await answerCallbackQuery(cq.id, "Dibatalkan");
        if (msgId) {
          await editTelegramMessage(chatId, msgId, "❌ Aksi dibatalkan. Pilih tombol menu di bawah kapan saja ya!");
        }
        return NextResponse.json({ ok: true });
      }

      // User memilih simpan file/pesan yang barusan dikirim ke Tab 2 Materi
      if (data === "dest:materi") {
        const supabase = getSupabaseAdmin();
        const { data: coursesData, error } = await supabase.from("courses").select("*");
        if (error) throw error;
        const courses = sortCourses((coursesData ?? []) as Course[]);

        if (courses.length === 0) {
          await clearSession(chatId);
          await answerCallbackQuery(cq.id);
          await sendTelegramMessage(
            chatId,
            "📅 Belum ada Mata Kuliah di Tab 1. Tambahkan MK dulu di web, lalu coba lagi ya!",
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

        const kb = buildCourseKeyboard(courses, "course_save");
        if (msgId) {
          await editTelegramMessage(
            chatId,
            msgId,
            "📚 <b>Pilih Mata Kuliah tujuan di Tab 2:</b>",
            kb
          );
        } else {
          await sendTelegramMessage(chatId, "📚 <b>Pilih Mata Kuliah tujuan di Tab 2:</b>", kb);
        }
        return NextResponse.json({ ok: true });
      }

      // User memilih olah file/pesan yang barusan dikirim ke Tab 3 Study Buddy AI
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
          await editTelegramMessage(chatId, msgId, "🧠 <b>Dipilih: Tab 3 Study Buddy AI</b>");
        }
        await processStudyPayload(chatId, payload);
        return NextResponse.json({ ok: true });
      }

      // User mengklik salah satu MK untuk langsung menyimpan pending_payload ke Tab 2
      if (data.startsWith("course_save:")) {
        const courseId = data.slice("course_save:".length);
        const session = await getSession(chatId);
        const payload = session?.pending_payload;
        await clearSession(chatId);
        await answerCallbackQuery(cq.id, "Menyimpan ke Tab 2...");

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
        await saveMaterialPayloadToCourse(chatId, course as Course, payload);
        return NextResponse.json({ ok: true });
      }

      // User menekan menu "Simpan Materi (Tab 2)" dulu, lalu klik salah satu tombol MK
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
          "Sekarang silakan <b>langsung kirim</b> salah satu ini (tanpa ketik <code>/materi</code>):",
          "• File <b>PPT / PPTX / PDF</b>",
          "• Link <b>Google Drive</b> + judul",
          "• Foto catatan atau teks materi",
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
    // /start atau /help -> tampilkan menu tombol bawah permanen
    if (/^\/(start|help|menu)(?:@\w+)?\b/i.test(rawText)) {
      await clearSession(chatId);
      await sendTelegramMessage(chatId, buildWelcomeMessage(), MAIN_MENU_KEYBOARD);
      return NextResponse.json({ ok: true });
    }

    // Tombol menu bawah: Jadwal Kuliah atau /jadwal
    if (rawText === BTN_JADWAL || /^\/jadwal(?:@\w+)?\b/i.test(rawText)) {
      await clearSession(chatId);
      await sendScheduleList(chatId);
      return NextResponse.json({ ok: true });
    }

    // Tombol menu bawah: Cek Deadline atau /deadline
    if (rawText === BTN_DEADLINE || /^\/deadline(?:@\w+)?\b/i.test(rawText)) {
      await clearSession(chatId);
      await sendDeadlineList(chatId);
      return NextResponse.json({ ok: true });
    }

    // Tombol menu bawah: Simpan Materi (Tab 2)
    if (rawText === BTN_MATERI) {
      const supabase = getSupabaseAdmin();
      const { data: coursesData, error } = await supabase.from("courses").select("*");
      if (error) throw error;
      const courses = sortCourses((coursesData ?? []) as Course[]);

      if (courses.length === 0) {
        await sendTelegramMessage(
          chatId,
          "📅 Belum ada Mata Kuliah di Tab 1. Tambahkan MK dulu di web, nanti langsung muncul tombol pilihannya di sini!",
          MAIN_MENU_KEYBOARD
        );
        return NextResponse.json({ ok: true });
      }

      await upsertSession(chatId, { mode: "choosing_course" });
      await sendTelegramMessage(
        chatId,
        "📚 <b>Simpan Materi ke Tab 2</b>\nPilih Mata Kuliah lewat tombol di bawah ini:",
        buildCourseKeyboard(courses, "course_pick")
      );
      return NextResponse.json({ ok: true });
    }

    // Tombol menu bawah: Study Buddy AI (Tab 3)
    if (rawText === BTN_STUDY) {
      await upsertSession(chatId, { mode: "awaiting_study_input" });
      await sendTelegramMessage(
        chatId,
        [
          "🧠 <b>Mode Study Buddy AI (Tab 3) Aktif!</b>",
          "",
          "Sekarang langsung kirim salah satu ini (tanpa ketik <code>/study</code>):",
          "• File <b>PowerPoint (.pptx)</b> atau <b>PDF</b>",
          "• <b>Foto papan tulis</b> atau screenshot slide",
          "• Copy-paste <b>teks materi panjang</b>",
          "",
          "Gemini AI akan otomatis membuatkan <b>Ringkasan, Flashcard 3D & Mini Quiz</b>!",
        ].join("\n"),
        { inline_keyboard: [[{ text: "❌ Batal", callback_data: "cancel" }]] }
      );
      return NextResponse.json({ ok: true });
    }

    // Perintah klasik /materi tetap didukung penuh
    if (/^\/materi(?:@\w+)?\b/i.test(rawText)) {
      await clearSession(chatId);
      const payloadStr = stripCommand(rawText, "materi");
      const parts = payloadStr.split("|").map((p) => p.trim());
      const courseQuery = parts[0] || "";
      const extractedPayload = extractPayloadFromMessage(message);

      if (!courseQuery) {
        await sendTelegramMessage(
          chatId,
          "Tips: Kamu nggak perlu ketik <code>/materi</code> lagi! Cukup klik tombol <b>📚 Simpan Materi (Tab 2)</b> di bawah atau langsung kirim file/link-nya saja.",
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

      await saveMaterialPayloadToCourse(chatId, matched, finalPayload, parts[1] || undefined);
      return NextResponse.json({ ok: true });
    }

    // Perintah klasik /study tetap didukung penuh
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

    // Jika sebelumnya sudah klik tombol "Simpan Materi" & memilih MK -> langsung simpan!
    if (session?.mode === "awaiting_material_input" && session.selected_course_id) {
      const supabase = getSupabaseAdmin();
      const { data: course } = await supabase
        .from("courses")
        .select("*")
        .eq("id", session.selected_course_id)
        .single();
      await clearSession(chatId);

      if (course) {
        await saveMaterialPayloadToCourse(chatId, course as Course, payload);
        return NextResponse.json({ ok: true });
      }
    }

    // Jika sebelumnya sudah klik tombol "Study Buddy AI" -> langsung proses Gemini AI!
    if (session?.mode === "awaiting_study_input") {
      await clearSession(chatId);
      await processStudyPayload(chatId, payload);
      return NextResponse.json({ ok: true });
    }

    // Jika belum memilih mode -> simpan sementara & langsung munculkan pilihan Tab 2 / Tab 3!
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

    await sendTelegramMessage(
      chatId,
      `${previewLabel}\n\nMau dimasukkan ke mana? Klik tombol di bawah ini 👇`,
      {
        inline_keyboard: [
          [{ text: "📚 Simpan ke Materi (Tab 2)", callback_data: "dest:materi" }],
          [{ text: "🧠 Olah di Study Buddy AI (Tab 3)", callback_data: "dest:study" }],
          [{ text: "❌ Batal", callback_data: "cancel" }],
        ],
      }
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
