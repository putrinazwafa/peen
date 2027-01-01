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
      quickNotes: [],
      moodCheckins: [],
      semesters: [],
      projects: [],
    });
  }

  try {
    const supabase = getSupabaseAdmin();

    const [coursesRes, todosRes, materialsRes, studyRes, notesRes, moodRes, semRes, projRes] =
      await Promise.all([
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
        supabase
          .from("quick_notes")
          .select("*")
          .order("is_pinned", { ascending: false })
          .order("updated_at", { ascending: false }),
        supabase
          .from("mood_checkins")
          .select("*")
          .order("checkin_date", { ascending: false })
          .limit(7),
        supabase
          .from("semesters")
          .select("*")
          .order("semester_number", { ascending: false })
          .order("created_at", { ascending: false }),
        supabase
          .from("projects")
          .select("*")
          .order("is_archived", { ascending: true })
          .order("created_at", { ascending: false }),
      ]);

    if (coursesRes.error) throw coursesRes.error;
    if (todosRes.error) throw todosRes.error;
    if (materialsRes.error) throw materialsRes.error;
    if (studyRes.error) throw studyRes.error;
    if (notesRes.error) throw notesRes.error;
    if (moodRes.error) throw moodRes.error;
    if (semRes.error) throw semRes.error;
    if (projRes.error) throw projRes.error;

    return NextResponse.json({
      configured: true,
      courses: coursesRes.data ?? [],
      todos: todosRes.data ?? [],
      materials: materialsRes.data ?? [],
      studySessions: studyRes.data ?? [],
      quickNotes: notesRes.data ?? [],
      moodCheckins: moodRes.data ?? [],
      semesters: semRes.data ?? [],
      projects: projRes.data ?? [],
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memuat data dashboard.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
