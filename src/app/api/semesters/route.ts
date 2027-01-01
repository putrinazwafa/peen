import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("semesters")
      .select("*")
      .order("semester_number", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) throw error;
    return NextResponse.json({ data: data ?? [] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memuat daftar semester.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const semesterNumber = Math.max(1, Math.min(20, Number(body.semester_number) || 6));
    const name = String(body.name ?? "").trim() || `Semester ${semesterNumber}`;
    const setActive = body.set_active !== false;

    const supabase = getSupabaseAdmin();

    if (setActive) {
      await supabase.from("semesters").update({ is_active: false }).eq("is_active", true);
    }

    const { data, error } = await supabase
      .from("semesters")
      .insert({
        name,
        semester_number: semesterNumber,
        is_active: setActive,
      })
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal membuat semester baru.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const activeId = String(body.active_semester_id ?? "").trim();
    if (!activeId) {
      return NextResponse.json({ error: "ID semester tidak valid." }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    await supabase.from("semesters").update({ is_active: false }).neq("id", activeId);

    const { data, error } = await supabase
      .from("semesters")
      .update({ is_active: true })
      .eq("id", activeId)
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal mengganti semester aktif.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
