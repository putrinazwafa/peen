import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { DAYS_OF_WEEK } from "@/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("courses")
      .select("*")
      .order("created_at", { ascending: true });

    if (error) throw error;
    return NextResponse.json({ data: data ?? [] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal mengambil daftar MK.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const name = String(body.name ?? "").trim();
    const code = String(body.code ?? "").trim();
    const day_of_week = String(body.day_of_week ?? "").trim();
    const start_time = String(body.start_time ?? "").trim();
    const end_time = String(body.end_time ?? "").trim();
    const room = String(body.room ?? "").trim();
    const lecturer = String(body.lecturer ?? "").trim();

    if (!name || !day_of_week || !start_time || !end_time) {
      return NextResponse.json(
        { error: "Nama MK, Hari, Jam Mulai, dan Jam Selesai wajib diisi." },
        { status: 400 }
      );
    }

    if (!DAYS_OF_WEEK.includes(day_of_week as (typeof DAYS_OF_WEEK)[number])) {
      return NextResponse.json({ error: "Hari kuliah tidak valid." }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("courses")
      .insert({
        code,
        name,
        day_of_week,
        start_time,
        end_time,
        room,
        lecturer,
      })
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menambahkan MK.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
