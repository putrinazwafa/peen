import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const courseId = searchParams.get("courseId");

    const supabase = getSupabaseAdmin();
    let query = supabase
      .from("materials")
      .select("*, course:courses(id, code, name, lecturer)")
      .order("created_at", { ascending: false });

    if (courseId) {
      query = query.eq("course_id", courseId);
    }

    const { data, error } = await query;
    if (error) throw error;

    return NextResponse.json({ data: data ?? [] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal mengambil materi.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const course_id = String(body.course_id ?? "").trim();
    const title = String(body.title ?? "").trim();
    const notes = String(body.notes ?? "").trim();
    const link_url = String(body.link_url ?? "").trim();

    if (!course_id || !title) {
      return NextResponse.json(
        { error: "Mata Kuliah dan Judul Materi wajib diisi." },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("materials")
      .insert({
        course_id,
        title,
        notes,
        link_url,
        source: "web",
      })
      .select("*, course:courses(id, code, name, lecturer)")
      .single();

    if (error) throw error;
    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menyimpan materi.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
