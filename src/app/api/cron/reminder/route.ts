import { NextResponse } from "next/server";
import {
  formatDeadlineWIB,
  getDeadlineUrgency,
  PRIORITY_LABELS,
  sortDeadlines,
} from "@/lib/date";
import { getSupabaseAdmin } from "@/lib/supabase";
import { escapeTelegramHtml, sendTelegramMessage } from "@/lib/telegram";
import type { Todo } from "@/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  // Validasi CRON_SECRET (Vercel Cron otomatis mengirim Authorization: Bearer <CRON_SECRET>)
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (cronSecret) {
    const authHeader = request.headers.get("authorization");
    const { searchParams } = new URL(request.url);
    const querySecret = searchParams.get("secret");

    if (authHeader !== `Bearer ${cronSecret}` && querySecret !== cronSecret) {
      return NextResponse.json({ error: "Unauthorized cron request" }, { status: 401 });
    }
  }

  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!chatId) {
    return NextResponse.json(
      { error: "TELEGRAM_CHAT_ID belum dikonfigurasi." },
      { status: 500 }
    );
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("todos")
      .select("*, course:courses(id, code, name, lecturer)")
      .eq("is_completed", false);

    if (error) throw error;

    const now = new Date();
    const pendingTodos = sortDeadlines((data ?? []) as Todo[]);

    if (pendingTodos.length === 0) {
      await sendTelegramMessage(
        chatId,
        [
          "🌅 <b>Selamat Pagi! Pengingat Student OS (07.00 WIB)</b>",
          "",
          "🎉 Semua tugas saat ini sudah beres! Tidak ada deadline yang tertunda.",
          "Manfaatkan waktu luangmu untuk review Flashcard di Tab 3 Study Buddy ya! ✨",
        ].join("\n")
      );
      return NextResponse.json({ ok: true, count: 0 });
    }

    const doTodayList: string[] = [];
    const upcomingList: string[] = [];

    for (const todo of pendingTodos) {
      const urgency = getDeadlineUrgency(todo.due_at, now);
      const courseName = todo.course?.name || "Umum";
      const priorityLabel = PRIORITY_LABELS[todo.priority] || todo.priority;

      const entry = [
        `• <b>${escapeTelegramHtml(todo.title)}</b>`,
        `  📘 ${escapeTelegramHtml(courseName)} | Prioritas: <b>${escapeTelegramHtml(
          priorityLabel
        )}</b>`,
        `  ⏳ <b>${escapeTelegramHtml(urgency.badge)}</b> (${escapeTelegramHtml(
          urgency.remainingText
        )})`,
        `  🗓 ${escapeTelegramHtml(formatDeadlineWIB(todo.due_at))}`,
      ].join("\n");

      if (urgency.doToday) {
        doTodayList.push(entry);
      } else {
        upcomingList.push(entry);
      }
    }

    const sections: string[] = [
      "🌸 <b>Selamat Pagi! Pengingat Harian Student OS</b>",
      `Total tugas belum selesai: <b>${pendingTodos.length} tugas</b>`,
    ];

    if (doTodayList.length > 0) {
      sections.push(
        "",
        "🔥 <b>KERJAKAN TERLEBIH DAHULU HARI INI:</b>",
        doTodayList.join("\n\n")
      );
    }

    if (upcomingList.length > 0) {
      sections.push(
        "",
        "📌 <b>Deadline Mendatang:</b>",
        upcomingList.slice(0, 5).join("\n\n")
      );
    }

    sections.push("", "Semangat kuliah hari ini! 💪✨");

    await sendTelegramMessage(chatId, sections.join("\n"));

    return NextResponse.json({
      ok: true,
      totalPending: pendingTodos.length,
      urgentToday: doTodayList.length,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menjalankan cron reminder.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
