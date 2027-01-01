import { NextResponse } from "next/server";
import {
  formatDeadlineWIB,
  getDeadlineUrgency,
  PRIORITY_LABELS,
  sortDeadlines,
} from "@/lib/date";
import { getSupabaseAdmin } from "@/lib/supabase";
import {
  escapeTelegramHtml,
  sendTelegramMessage,
  type InlineKeyboardButton,
} from "@/lib/telegram";
import type { Todo } from "@/types";

export const dynamic = "force-dynamic";

function truncateLabel(text: string, max = 36): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  // Validasi CRON_SECRET (Vercel Cron otomatis mengirim Authorization: Bearer <CRON_SECRET>)
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (cronSecret) {
    const authHeader = request.headers.get("authorization");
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

  const slot = searchParams.get("slot") === "siang" ? "siang" : "pagi";
  const headerTitle =
    slot === "siang"
      ? "☀️ <b>Halo Peen! Ada Pengingat Siang nih (12.00 WIB)</b>"
      : "🌅 <b>Halo Peen! Ada Pengingat Pagi nih (08.00 WIB)</b>";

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
          headerTitle,
          "",
          "🎉 Semua tugas & pengingat saat ini sudah beres! Tidak ada agenda yang tertunda.",
          "Manfaatkan waktu luangmu untuk review Flashcard di Study Buddy ya! ✨",
        ].join("\n")
      );
      return NextResponse.json({ ok: true, slot, count: 0 });
    }

    const doTodayList: string[] = [];
    const upcomingList: string[] = [];

    for (const todo of pendingTodos) {
      const urgency = getDeadlineUrgency(todo.due_at, now, undefined, todo.priority);
      const isPersonal = !todo.course?.name;
      const categoryLabel = todo.course?.name || todo.custom_label || "Pribadi / Lainnya";
      const categoryIcon = isPersonal ? "✨" : "📘";
      const priorityLabel = PRIORITY_LABELS[todo.priority] || todo.priority;

      const entry = [
        `• <b>${escapeTelegramHtml(todo.title)}</b>`,
        `  ${categoryIcon} ${escapeTelegramHtml(categoryLabel)} | Prioritas: <b>${escapeTelegramHtml(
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
      headerTitle,
      `Total tugas & pengingat aktif: <b>${pendingTodos.length} agenda</b>`,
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
        upcomingList.slice(0, 6).join("\n\n")
      );
    }

    sections.push(
      "",
      "👇 <i>Sudah selesai mengerjakan salah satu tugas di atas? Langsung klik tombolnya di bawah ini untuk mencentang otomatis!</i>"
    );

    // Sertakan tombol 1-klik "Selesai" langsung di bawah pesan pengingat
    const doneButtons: InlineKeyboardButton[][] = pendingTodos.slice(0, 8).map((todo) => [
      {
        text: `✅ Selesai: ${truncateLabel(todo.title)}`,
        callback_data: `todo_done:${todo.id}`,
      },
    ]);

    await sendTelegramMessage(chatId, sections.join("\n"), {
      inline_keyboard: doneButtons,
    });

    return NextResponse.json({
      ok: true,
      slot,
      totalPending: pendingTodos.length,
      urgentToday: doTodayList.length,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menjalankan cron reminder.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
