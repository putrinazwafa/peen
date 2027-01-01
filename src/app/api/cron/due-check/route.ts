import { NextResponse } from "next/server";
import { formatDeadlineWIB, PRIORITY_LABELS } from "@/lib/date";
import { getSupabaseAdmin } from "@/lib/supabase";
import { escapeTelegramHtml, sendTelegramMessage } from "@/lib/telegram";
import type { Todo } from "@/types";

export const dynamic = "force-dynamic";

interface DueTodoRow extends Todo {
  reminded_soon_at?: string | null;
  reminded_due_at?: string | null;
}

async function isAuthorized(request: Request): Promise<boolean> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization");
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return true;
  }

  const dueHeader = request.headers.get("x-due-check-secret")?.trim();
  if (!dueHeader) return false;

  const supabase = getSupabaseAdmin();
  const { data } = await supabase
    .from("app_settings")
    .select("value")
    .eq("key", "due_check_secret")
    .maybeSingle();

  return Boolean(data?.value && data.value === dueHeader);
}

async function handleDueCheck(request: Request) {
  if (!(await isAuthorized(request))) {
    return NextResponse.json({ error: "Unauthorized due-check request" }, { status: 401 });
  }

  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!chatId) {
    return NextResponse.json({ error: "TELEGRAM_CHAT_ID belum disetel." }, { status: 500 });
  }

  try {
    const supabase = getSupabaseAdmin();
    const now = new Date();
    const soonThreshold = new Date(now.getTime() + 15 * 60 * 1000);
    const pastWindow = new Date(now.getTime() - 12 * 60 * 60 * 1000);

    const { data, error } = await supabase
      .from("todos")
      .select("*, course:courses(id, code, name)")
      .eq("is_completed", false)
      .gte("due_at", pastWindow.toISOString())
      .lte("due_at", soonThreshold.toISOString())
      .order("due_at", { ascending: true });

    if (error) throw error;

    const rows = (data ?? []) as DueTodoRow[];
    let sentSoon = 0;
    let sentDue = 0;

    for (const todo of rows) {
      const dueTime = new Date(todo.due_at).getTime();
      const diffMinutes = Math.round((dueTime - now.getTime()) / (1000 * 60));
      const isPersonal = !todo.course?.name;
      const categoryLabel = todo.course?.name || todo.custom_label || "Pribadi / Lainnya";
      const icon = isPersonal ? "✨" : "📘";
      const priorityLabel = PRIORITY_LABELS[todo.priority] || todo.priority;

      // 1. Tepat jam deadline / sudah masuk waktunya
      if (diffMinutes <= 0 && !todo.reminded_due_at) {
        const msg = [
          "🔔 <b>Halo Peen! Waktunya Sekarang nih!</b>",
          "",
          `📌 <b>${escapeTelegramHtml(todo.title)}</b>`,
          `${icon} ${escapeTelegramHtml(categoryLabel)} | Prioritas: <b>${escapeTelegramHtml(
            priorityLabel
          )}</b>`,
          `⏰ Jadwal: <b>${escapeTelegramHtml(formatDeadlineWIB(todo.due_at))}</b>`,
          todo.notes ? `💬 ${escapeTelegramHtml(todo.notes)}` : "",
        ]
          .filter(Boolean)
          .join("\n");

        await sendTelegramMessage(chatId, msg, {
          inline_keyboard: [
            [{ text: `✅ Selesai: ${todo.title.slice(0, 34)}`, callback_data: `todo_done:${todo.id}` }],
          ],
        });

        await supabase
          .from("todos")
          .update({
            reminded_due_at: now.toISOString(),
            reminded_soon_at: todo.reminded_soon_at || now.toISOString(),
          })
          .eq("id", todo.id);
        sentDue++;
        continue;
      }

      // 2. Pengingat H-15 menit sebelum jadwal/deadline
      if (diffMinutes > 0 && diffMinutes <= 15 && !todo.reminded_soon_at) {
        const msg = [
          `⏰ <b>Halo Peen! Sebentar lagi (${diffMinutes} menit lagi)</b>`,
          "",
          `📌 <b>${escapeTelegramHtml(todo.title)}</b>`,
          `${icon} ${escapeTelegramHtml(categoryLabel)} | Prioritas: <b>${escapeTelegramHtml(
            priorityLabel
          )}</b>`,
          `🗓 Waktu: <b>${escapeTelegramHtml(formatDeadlineWIB(todo.due_at))}</b>`,
          todo.notes ? `💬 ${escapeTelegramHtml(todo.notes)}` : "",
        ]
          .filter(Boolean)
          .join("\n");

        await sendTelegramMessage(chatId, msg, {
          inline_keyboard: [
            [{ text: `✅ Selesai: ${todo.title.slice(0, 34)}`, callback_data: `todo_done:${todo.id}` }],
          ],
        });

        await supabase
          .from("todos")
          .update({ reminded_soon_at: now.toISOString() })
          .eq("id", todo.id);
        sentSoon++;
      }
    }

    return NextResponse.json({ ok: true, sentSoon, sentDue });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memeriksa deadline tepat waktu.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return handleDueCheck(request);
}

export async function GET(request: Request) {
  return handleDueCheck(request);
}
