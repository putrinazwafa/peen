import { NextResponse } from "next/server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      configured: false,
      courses: [],
      todos: [],
      materials: [],
      studySessions: [],
    });
  }

  try {
    const supabase = getSupabaseAdmin();

    const [coursesRes, todosRes, materialsRes, studyRes] = await Promise.all([
      supabase.from("courses").select("*").order("created_at", { ascending: true }),
      supabase
        .from("todos")
        .select(
          "*, course:courses(id, code, name, lecturer, day_of_week, start_time, end_time, room)"
        )
        .order("due_at", { ascending: true }),
      supabase
        .from("materials")
        .select("*, course:courses(id, code, name, lecturer)")
        .order("created_at", { ascending: false }),
      supabase
        .from("study_sessions")
        .select("*")
        .order("created_at", { ascending: false }),
    ]);

    if (coursesRes.error) throw coursesRes.error;
    if (todosRes.error) throw todosRes.error;
    if (materialsRes.error) throw materialsRes.error;
    if (studyRes.error) throw studyRes.error;

    return NextResponse.json({
      configured: true,
      courses: coursesRes.data ?? [],
      todos: todosRes.data ?? [],
      materials: materialsRes.data ?? [],
      studySessions: studyRes.data ?? [],
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memuat data dashboard.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
