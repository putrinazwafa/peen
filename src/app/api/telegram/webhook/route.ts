import { NextResponse } from "next/server";
import { formatDeadlineWIB, getDeadlineUrgency, sortCourses, sortDeadlines } from "@/lib/date";
import { generateStudyPack } from "@/lib/gemini";
import { detectFileKind, extractPptxText } from "@/lib/ppt";
import { getSupabaseAdmin } from "@/lib/supabase";
import {
  downloadTelegramFile,
  escapeTelegramHtml,
  isAuthorizedTelegramChat,
  isValidTelegramSecret,
  sendTelegramMessage,
} from "@/lib/telegram";
import type { Course, Todo } from "@/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const STORAGE_BUCKET = "course-materials";
const TELEGRAM_MAX_FILE_BYTES = 20 * 1024 * 1024; // Batas resmi Bot API getFile = 20MB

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

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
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

  // 1. Exact code or exact name
  const exact = courses.find(
    (c) =>
      (c.code && c.code.toLowerCase() === normalized) ||
      c.name.toLowerCase() === normalized
  );
  if (exact) return exact;

  // 2. Substring match on code or name
  const partial = courses.find(
    (c) =>
      (c.code && c.code.toLowerCase().includes(normalized)) ||
      c.name.toLowerCase().includes(normalized) ||
      normalized.includes(c.name.toLowerCase())
  );
  if (partial) return partial;

  // 3. Compact alphanumeric fuzzy match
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

function buildHelpMessage(): string {
  return [
    "<b>🌸 Student OS Bot — Panduan Perintah</b>",
    "",
    "<b>1. Simpan Materi ke Tab 2:</b>",
    "• Teks/Link Google Drive:",
    "  <code>/materi Nama/Kode MK | Judul Materi | Link GDrive</code>",
    "• Upload <b>file PPT/PPTX/PDF</b> (pilih salah satu cara):",
    "  1) Kirim file dengan caption <code>/materi Nama/Kode MK | Judul</code>",
    "  2) Atau kirim/forward file dulu, lalu <b>Balas (Reply)</b> file tersebut dengan <code>/materi Nama/Kode MK | Judul</code>",
    "",
    "<b>2. Olah Materi ke Tab 3 (Study Buddy AI):</b>",
    "• Kirim (atau <b>Reply</b>) <b>file PPTX / PDF / foto papan tulis</b> dengan:",
    "  <code>/study Judul Topik</code>",
    "• Atau kirim teks panjang:",
    "  <code>/study [copy-paste materi panjang]</code>",
    "",
    "<b>3. Cek Cepat:</b>",
    "• <code>/deadline</code> — Lihat daftar deadline terdekat",
    "• <code>/jadwal</code> — Lihat jadwal kuliah semester ini",
  ].join("\n");
}

export async function POST(request: Request) {
  // 1. Verifikasi secret header webhook Telegram (jika disetel)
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

  const message = update.message;
  if (!message || !message.chat) {
    return NextResponse.json({ ok: true });
  }

  const chatId = message.chat.id;

  // 2. Keamanan pribadi: Hanya terima pesan dari TELEGRAM_CHAT_ID pemilik
  if (!isAuthorizedTelegramChat(chatId)) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const rawText = (message.text || message.caption || "").trim();

  // Dukung lampiran langsung di pesan INI maupun di pesan yang di-REPLY
  const targetDocument: TelegramDocument | undefined =
    message.document ?? message.reply_to_message?.document;
  const targetPhotos: TelegramPhotoSize[] | undefined =
    message.photo && message.photo.length > 0
      ? message.photo
      : message.reply_to_message?.photo && message.reply_to_message.photo.length > 0
      ? message.reply_to_message.photo
      : undefined;

  const hasPhoto = Boolean(targetPhotos && targetPhotos.length > 0);
  const hasDocument = Boolean(targetDocument?.file_id);

  try {
    // ------------------------------------------------------------------
    // /start atau /help
    // ------------------------------------------------------------------
    if (/^\/(start|help)(?:@\w+)?\b/i.test(rawText)) {
      await sendTelegramMessage(chatId, buildHelpMessage());
      return NextResponse.json({ ok: true });
    }

    // ------------------------------------------------------------------
    // /jadwal — Ringkasan jadwal kuliah dari Supabase
    // ------------------------------------------------------------------
    if (/^\/jadwal(?:@\w+)?\b/i.test(rawText)) {
      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase.from("courses").select("*");
      if (error) throw error;

      const courses = sortCourses((data ?? []) as Course[]);
      if (courses.length === 0) {
        await sendTelegramMessage(
          chatId,
          "📅 Belum ada jadwal MK tersimpan. Tambahkan di Tab 1 Dashboard Home ya!"
        );
        return NextResponse.json({ ok: true });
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
        `<b>📚 Jadwal Kuliah Semester Ini</b>\n\n${lines.join("\n\n")}`
      );
      return NextResponse.json({ ok: true });
    }

    // ------------------------------------------------------------------
    // /deadline — Cek tugas terdekat kapan saja
    // ------------------------------------------------------------------
    if (/^\/deadline(?:@\w+)?\b/i.test(rawText)) {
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
          "🎉 Yeay! Tidak ada deadline tugas yang tertunda saat ini."
        );
        return NextResponse.json({ ok: true });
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
        `<b>⏰ Daftar Deadline Aktif (${sorted.length} tugas)</b>\n\n${lines.join("\n\n")}`
      );
      return NextResponse.json({ ok: true });
    }

    // ------------------------------------------------------------------
    // /materi [Nama/Kode MK] | [Judul Materi] | [Link GDrive atau Catatan]
    //         (Mendukung file PPT/PPTX/PDF via caption MAUPUN Reply!)
    // ------------------------------------------------------------------
    if (/^\/materi(?:@\w+)?\b/i.test(rawText)) {
      const payload = stripCommand(rawText, "materi");
      const parts = payload.split("|").map((p) => p.trim());

      const courseQuery = parts[0] || "";
      const docName = targetDocument?.file_name || "";
      let rawTitle =
        parts[1] || (hasDocument && docName ? docName.replace(/\.[^/.]+$/, "") : "");

      const contentRaw = parts.slice(2).join(" | ").trim();
      let { linkUrl, notes } = extractUrlAndNotes(contentRaw);

      // Jika user menaruh URL di bagian judul (misal dipisah Enter tanpa tanda | kedua),
      // ekstrak URL tersebut otomatis agar tombol link muncul rapi di web!
      if (!linkUrl && rawTitle) {
        const fromTitle = extractUrlAndNotes(rawTitle);
        if (fromTitle.linkUrl) {
          linkUrl = fromTitle.linkUrl;
          rawTitle = fromTitle.notes || "Materi Kuliah";
        }
      }

      // Jika juga me-reply pesan teks yang berisi link
      if (!linkUrl && message.reply_to_message?.text) {
        const fromReply = extractUrlAndNotes(message.reply_to_message.text);
        if (fromReply.linkUrl) {
          linkUrl = fromReply.linkUrl;
        }
      }

      const materialTitle = rawTitle.trim();

      if (!courseQuery || !materialTitle) {
        await sendTelegramMessage(
          chatId,
          [
            "⚠️ Format <code>/materi</code> belum lengkap.",
            "",
            "• Teks/Link: <code>/materi Nama/Kode MK | Judul Materi | Link GDrive</code>",
            "• File PPT/PDF: kirim file dengan caption <code>/materi Nama/Kode MK | Judul</code> atau <b>Reply</b> file yang sudah dikirim!",
          ].join("\n")
        );
        return NextResponse.json({ ok: true });
      }

      const supabase = getSupabaseAdmin();
      const { data: coursesData, error: coursesErr } = await supabase
        .from("courses")
        .select("*");
      if (coursesErr) throw coursesErr;

      const courses = (coursesData ?? []) as Course[];
      const matched = matchCourse(courses, courseQuery);

      if (!matched) {
        const availableList =
          courses.length > 0
            ? courses
                .map(
                  (c) =>
                    `• ${escapeTelegramHtml(c.name)}${
                      c.code ? ` (${escapeTelegramHtml(c.code)})` : ""
                    }`
                )
                .join("\n")
            : "(Belum ada MK di Jadwal Kuliah)";

        await sendTelegramMessage(
          chatId,
          [
            `❌ Mata kuliah <b>"${escapeTelegramHtml(courseQuery)}"</b> tidak ditemukan di Supabase.`,
            "",
            "<b>Daftar MK yang tersedia:</b>",
            availableList,
          ].join("\n")
        );
        return NextResponse.json({ ok: true });
      }

      // Jika ada lampiran file dokumen (langsung atau lewat Reply), upload ke Supabase Storage
      if (hasDocument && targetDocument) {
        if (targetDocument.file_size && targetDocument.file_size > TELEGRAM_MAX_FILE_BYTES) {
          await sendTelegramMessage(
            chatId,
            "⚠️ Ukuran file melebihi batas unduhan Telegram Bot (20MB). Untuk file PPT > 20MB, unggah langsung dari web Tab 2 (mendukung sampai 50MB) atau kirim link Google Drive-nya ya!"
          );
          return NextResponse.json({ ok: true });
        }

        const downloaded = await downloadTelegramFile(
          targetDocument.file_id,
          targetDocument.file_name,
          targetDocument.mime_type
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
        if (!notes) {
          notes = `File PPT/Dokumen: ${downloaded.fileName}`;
        }
      }

      const { error: insertErr } = await supabase.from("materials").insert({
        course_id: matched.id,
        title: materialTitle,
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
          `📚 <b>MK:</b> ${escapeTelegramHtml(matched.name)}`,
          `📝 <b>Judul:</b> ${escapeTelegramHtml(materialTitle)}`,
          linkUrl ? `🔗 <b>File/Link siap dibuka di web!</b>` : "ℹ️ <i>Tersimpan sebagai catatan teks (tanpa file/link).</i>",
          notes ? `💬 <b>Catatan:</b> ${escapeTelegramHtml(notes)}` : "",
        ]
          .filter(Boolean)
          .join("\n")
      );
      return NextResponse.json({ ok: true });
    }

    // ------------------------------------------------------------------
    // /study — Multimodal AI Study Buddy (PPTX, PDF, Foto, atau Teks)
    //          (Mendukung lampiran langsung MAUPUN Reply!)
    // ------------------------------------------------------------------
    if (/^\/study(?:@\w+)?\b/i.test(rawText)) {
      const content = stripCommand(rawText, "study");
      const replyText = message.reply_to_message?.text?.trim() || "";

      if (!hasPhoto && !hasDocument && !content && !replyText) {
        await sendTelegramMessage(
          chatId,
          [
            "⚠️ Kirim materi untuk diolah Study Buddy AI:",
            "• Kirim (atau <b>Reply</b>) file <b>PPTX / PDF</b> dengan <code>/study Judul Topik</code>",
            "• Kirim (atau <b>Reply</b>) foto papan tulis/screenshot dengan <code>/study Judul Topik</code>",
            "• Atau teks panjang: <code>/study [materi kuliah...]</code>",
          ].join("\n")
        );
        return NextResponse.json({ ok: true });
      }

      await sendTelegramMessage(
        chatId,
        "☁️ <b>Sedang memproses materi dengan Gemini AI...</b>\nTunggu sebentar ya, ringkasan, flashcard, dan mini quiz sedang dibuat!"
      );

      let mediaBuffer: Buffer | undefined;
      let mediaMimeType: string | undefined;
      let titleHint = "";
      let textContent = "";
      let sourceType: "text" | "image" | "ppt" | "pdf" = "text";

      if (hasDocument && targetDocument) {
        if (targetDocument.file_size && targetDocument.file_size > TELEGRAM_MAX_FILE_BYTES) {
          await sendTelegramMessage(
            chatId,
            "⚠️ Ukuran file melebihi batas Telegram Bot (20MB). Silakan unggah file tersebut langsung dari tombol <b>Upload PPT / Buat AI</b> di Tab 3 web ya!"
          );
          return NextResponse.json({ ok: true });
        }

        const downloaded = await downloadTelegramFile(
          targetDocument.file_id,
          targetDocument.file_name,
          targetDocument.mime_type
        );
        const kind = detectFileKind(downloaded.fileName, downloaded.mimeType);

        if (kind === "ppt") {
          await sendTelegramMessage(
            chatId,
            "⚠️ Format <code>.ppt</code> lama belum bisa dibaca AI. Simpan ulang sebagai <b>.pptx</b> atau <b>.pdf</b> lalu kirim kembali dengan <code>/study</code> ya!"
          );
          return NextResponse.json({ ok: true });
        }

        if (kind === "pptx") {
          const extracted = await extractPptxText(downloaded.buffer);
          sourceType = "ppt";
          titleHint = content || downloaded.fileName.replace(/\.pptx$/i, "");
          textContent = `File PowerPoint: ${downloaded.fileName} (${extracted.slideCount} slide)\n\n${extracted.text}`;
        } else if (kind === "pdf") {
          sourceType = "pdf";
          titleHint = content || downloaded.fileName.replace(/\.pdf$/i, "");
          mediaBuffer = downloaded.buffer;
          mediaMimeType = "application/pdf";
        } else if (kind === "image") {
          sourceType = "image";
          titleHint = content || downloaded.fileName.replace(/\.[^/.]+$/, "");
          mediaBuffer = downloaded.buffer;
          mediaMimeType = downloaded.mimeType;
        } else {
          await sendTelegramMessage(
            chatId,
            "⚠️ Format dokumen ini belum didukung Study Buddy AI. Kirim file <b>.pptx</b>, <b>.pdf</b>, gambar, atau teks ya!"
          );
          return NextResponse.json({ ok: true });
        }
      } else if (hasPhoto && targetPhotos) {
        const bestPhoto = targetPhotos[targetPhotos.length - 1];
        const downloaded = await downloadTelegramFile(bestPhoto.file_id);
        sourceType = "image";
        mediaBuffer = downloaded.buffer;
        mediaMimeType = downloaded.mimeType;
        titleHint = content || "Catatan Visual Perkuliahan";
      } else {
        sourceType = "text";
        const combinedText = content || replyText;
        const lines = combinedText
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean);
        if (lines.length > 1 && lines[0].length <= 85) {
          titleHint = lines[0];
          textContent = combinedText;
        } else {
          titleHint = content && replyText ? content : "";
          textContent = replyText ? `${content}\n\n${replyText}`.trim() : combinedText;
        }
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
        ].join("\n")
      );
      return NextResponse.json({ ok: true });
    }

    // Jika user mengirim file PPT/PDF/foto TANPA caption /materi atau /study,
    // beri tahu bahwa mereka cukup REPLY file itu!
    if (message.document) {
      const fname = escapeTelegramHtml(message.document.file_name || "File");
      await sendTelegramMessage(
        chatId,
        [
          `📎 File <b>${fname}</b> diterima!`,
          "",
          "<b>Balas (Reply)</b> pesan file ini dengan salah satu perintah:",
          "• Simpan ke Tab 2 Materi:\n  <code>/materi Nama/Kode MK | Judul Materi</code>",
          "• Olah jadi Ringkasan, Flashcard & Quiz di Tab 3:\n  <code>/study Judul Topik</code>",
        ].join("\n")
      );
      return NextResponse.json({ ok: true });
    }

    if (message.photo && message.photo.length > 0) {
      await sendTelegramMessage(
        chatId,
        [
          "🖼️ Foto diterima!",
          "",
          "<b>Balas (Reply)</b> foto ini dengan <code>/study Judul Topik</code> agar Gemini AI langsung membuatkan Ringkasan, Flashcard & Mini Quiz di Tab 3.",
        ].join("\n")
      );
      return NextResponse.json({ ok: true });
    }

    await sendTelegramMessage(
      chatId,
      "Halo! Ketik <code>/help</code> untuk melihat cara simpan <code>/materi</code> (link/PPT/PDF) ke Tab 2 atau olah <code>/study</code> (PPTX/PDF/foto/teks) ke Tab 3 Study Buddy."
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    const errMessage = error instanceof Error ? error.message : "Terjadi kesalahan server.";
    try {
      await sendTelegramMessage(
        chatId,
        `❌ <b>Gagal memproses perintah:</b>\n<code>${escapeTelegramHtml(errMessage)}</code>`
      );
    } catch {
      // Abaikan jika gagal kirim balik pesan error
    }
    return NextResponse.json({ ok: true, error: errMessage });
  }
}
