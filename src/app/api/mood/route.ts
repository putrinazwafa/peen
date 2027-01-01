import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import type { MoodId } from "@/types";

export const dynamic = "force-dynamic";

const ALLOWED_MOODS: MoodId[] = ["semangat", "santai", "capek", "kopi"];

function getTodayWibDateKey(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
  }).format(new Date());
}

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("mood_checkins")
      .select("*")
      .order("checkin_date", { ascending: false })
      .limit(7);

    if (error) throw error;
    return NextResponse.json({ data: data ?? [] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memuat data mood.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const mood = String(body.mood || "").trim() as MoodId;
    const noteMessage = String(body.note_message || "").trim();
    const checkinDate =
      typeof body.checkin_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.checkin_date)
        ? body.checkin_date
        : getTodayWibDateKey();

    if (!ALLOWED_MOODS.includes(mood)) {
      return NextResponse.json({ error: "Pilihan mood tidak valid." }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("mood_checkins")
      .upsert(
        {
          checkin_date: checkinDate,
          mood,
          note_message: noteMessage,
        },
        { onConflict: "checkin_date" }
      )
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menyimpan mood check-in.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
