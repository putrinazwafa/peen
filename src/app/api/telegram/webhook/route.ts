import { NextResponse } from "next/server";
import { formatDeadlineWIB, getDeadlineUrgency, sortCourses, sortDeadlines } from "@/lib/date";
import { generateStudyPack } from "@/lib/gemini";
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

interface TelegramPhotoSize {
  file_id: string;
  width: number;
  height: number;
}

interface TelegramMessage {
  message_id: number;
  chat: { id: number };
  text?: string;
  caption?: string;
  photo?: TelegramPhotoSize[];
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
}

function stripCommand(input: string, cmd: string): string {
  const regex = new RegExp(`^/${cmd}(?:@[a-zA-Z0-9_]+)?\\s*`, "i");
  return input.replace(regex, "").trim();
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
    "<code>/materi Nama/Kode MK | Judul Materi | Link GDrive atau Catatan</code>",
    "<i>Contoh:</i>",
    "<code>/materi Basis Data | Pertemuan 4 Normalisasi | https://drive.google.com/file/d/xxx Catatan: pelajari 3NF</code>",
    "",
    "<b>2. Olah Materi ke Tab 3 (Study Buddy AI):</b>",
    "• Kirim <b>foto papan tulis / screenshot</b> dengan caption:",
    "  <code>/study Judul Topik</code>",
    "• Atau kirim <b>teks panjang</b>:",
    "  <code>/study [copy-paste materi panjang]</code>",
    "",
    "<b>3. Cek Cepat dari Telegram:</b>",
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
  const hasPhoto = Array.isArray(message.photo) && message.photo.length > 0;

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
    // ------------------------------------------------------------------
    if (/^\/materi(?:@\w+)?\b/i.test(rawText)) {
      const payload = stripCommand(rawText, "materi");
      const parts = payload.split("|").map((p) => p.trim());

      if (parts.length < 2 || !parts[0] || !parts[1]) {
        await sendTelegramMessage(
          chatId,
          [
            "⚠️ Format <code>/materi</code> belum lengkap.",
            "",
            "Gunakan format:",
            "<code>/materi Nama/Kode MK | Judul Materi | Link GDrive atau Catatan</code>",
          ].join("\n")
        );
        return NextResponse.json({ ok: true });
      }

      const courseQuery = parts[0];
      const materialTitle = parts[1];
      const contentRaw = parts.slice(2).join(" | ").trim();
      const { linkUrl, notes } = extractUrlAndNotes(contentRaw);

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
                .map((c) => `• ${escapeTelegramHtml(c.name)}${c.code ? ` (${escapeTelegramHtml(c.code)})` : ""}`)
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
          linkUrl ? `🔗 <b>Link:</b> ${escapeTelegramHtml(linkUrl)}` : "",
          notes ? `💬 <b>Catatan:</b> ${escapeTelegramHtml(notes)}` : "",
        ]
          .filter(Boolean)
          .join("\n")
      );
      return NextResponse.json({ ok: true });
    }

    // ------------------------------------------------------------------
    // /study — Multimodal AI Study Buddy (Foto Papan Tulis / Screenshot / Teks)
    // ------------------------------------------------------------------
    if (/^\/study(?:@\w+)?\b/i.test(rawText)) {
      const content = stripCommand(rawText, "study");

      if (!hasPhoto && !content) {
        await sendTelegramMessage(
          chatId,
          [
            "⚠️ Kirim materi untuk diolah Study Buddy AI:",
            "• Foto papan tulis/screenshot dengan caption <code>/study Judul Topik</code>",
            "• Atau teks panjang: <code>/study [materi kuliah...]</code>",
          ].join("\n")
        );
        return NextResponse.json({ ok: true });
      }

      await sendTelegramMessage(
        chatId,
        "☁️ <b>Sedang memproses materi dengan Gemini AI...</b>\nTunggu sebentar ya, ringkasan, flashcard, dan mini quiz sedang dibuat!"
      );

      let imageBuffer: Buffer | undefined;
      let mimeType: string | undefined;
      let titleHint = "";
      let textContent = "";

      if (hasPhoto && message.photo) {
        const bestPhoto = message.photo[message.photo.length - 1];
        const downloaded = await downloadTelegramFile(bestPhoto.file_id);
        imageBuffer = downloaded.buffer;
        mimeType = downloaded.mimeType;
        titleHint = content || "Catatan Visual Perkuliahan";
      } else {
        const lines = content.split("\n").map((l) => l.trim()).filter(Boolean);
        if (lines.length > 1 && lines[0].length <= 85) {
          titleHint = lines[0];
          textContent = content;
        } else {
          textContent = content;
        }
      }

      const pack = await generateStudyPack({
        titleHint: titleHint || undefined,
        textContent: textContent || undefined,
        imageBuffer,
        mimeType,
      });

      const supabase = getSupabaseAdmin();
      const { error: insertErr } = await supabase.from("study_sessions").insert({
        title: pack.title,
        source_type: hasPhoto ? "image" : "text",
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

    // Jika mengirim foto tanpa /study atau teks umum, beri panduan ramah
    await sendTelegramMessage(
      chatId,
      "Halo! Ketik <code>/help</code> untuk melihat cara simpan <code>/materi</code> ke Tab 2 atau olah <code>/study</code> ke Tab 3 Study Buddy."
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
