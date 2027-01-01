import { NextResponse } from "next/server";
import { formatDeadlineWIB, getDeadlineUrgency, PRIORITY_LABELS } from "@/lib/date";
import { getSupabaseAdmin } from "@/lib/supabase";
import { escapeTelegramHtml, sendTelegramMessage } from "@/lib/telegram";
import type { PriorityLevel, Todo } from "@/types";

const VALID_PRIORITIES = new Set(["low", "medium", "high", "urgent"]);

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("todos")
      .select(
        "*, course:courses(id, code, name, lecturer, day_of_week, start_time, end_time, room)"
      )
      .order("due_at", { ascending: true });

    if (error) throw error;
    return NextResponse.json({ data: data ?? [] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal mengambil daftar tugas.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const rawCourseId = String(body.course_id ?? "").trim();
    const course_id = rawCourseId || null;
    const custom_label = course_id
      ? ""
      : String(body.custom_label ?? "").trim() || "Pribadi / Lainnya";
    const title = String(body.title ?? "").trim();
    const notes = String(body.notes ?? "").trim();
    const due_at = String(body.due_at ?? "").trim();
    const priority = String(body.priority ?? "medium").trim().toLowerCase();

    if (!title || !due_at) {
      return NextResponse.json(
        { error: "Judul Tugas/Pengingat dan Tanggal/Jam Deadline wajib diisi." },
        { status: 400 }
      );
    }

    if (!VALID_PRIORITIES.has(priority)) {
      return NextResponse.json({ error: "Tingkat prioritas tidak valid." }, { status: 400 });
    }

    const parsedDate = new Date(due_at);
    if (Number.isNaN(parsedDate.getTime())) {
      return NextResponse.json({ error: "Format tanggal deadline tidak valid." }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("todos")
      .insert({
        course_id,
        custom_label,
        title,
        notes,
        due_at: parsedDate.toISOString(),
        priority,
        is_completed: false,
      })
      .select(
        "*, course:courses(id, code, name, lecturer, day_of_week, start_time, end_time, room)"
      )
      .single();

    if (error) throw error;

    // Kirim konfirmasi instan ke Telegram agar Peen langsung tahu agenda sudah masuk pengingat!
    const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
    if (chatId && process.env.TELEGRAM_BOT_TOKEN && data) {
      try {
        const created = data as Todo;
        const isPersonal = !created.course?.name;
        const cat = created.course?.name || created.custom_label || "Pribadi / Lainnya";
        const icon = isPersonal ? "✨" : "📘";
        const urgency = getDeadlineUrgency(
          created.due_at,
          new Date(),
          undefined,
          created.priority as PriorityLevel
        );
        await sendTelegramMessage(
          chatId,
          [
            "📌 <b>Halo Peen! Pengingat Baru Tercatat dari Web</b>",
            "",
            `📝 <b>${escapeTelegramHtml(created.title)}</b>`,
            `${icon} ${escapeTelegramHtml(cat)} | Prioritas: <b>${escapeTelegramHtml(
              PRIORITY_LABELS[created.priority]
            )}</b>`,
            `⏰ <b>${escapeTelegramHtml(formatDeadlineWIB(created.due_at))}</b> (${escapeTelegramHtml(
              urgency.badge
            )})`,
            "",
            "<i>Bot akan otomatis mengingatkanmu 15 menit sebelum waktunya, tepat jam deadline, serta tiap pukul 08.00 &amp; 12.00 WIB!</i>",
          ].join("\n"),
          {
            inline_keyboard: [
              [
                {
                  text: `✅ Selesai: ${created.title.slice(0, 34)}`,
                  callback_data: `todo_done:${created.id}`,
                },
              ],
            ],
          }
        );
      } catch {
        // Jangan gagalkan penyimpanan web jika Telegram sedang lambat
      }
    }

    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menambahkan tugas.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
