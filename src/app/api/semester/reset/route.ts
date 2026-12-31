import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";

const NIL_UUID = "00000000-0000-0000-0000-000000000000";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const confirmText = String(body.confirmText ?? "").trim().toUpperCase();
    const includeStudySessions = Boolean(body.includeStudySessions);

    if (confirmText !== "RESET SEMESTER") {
      return NextResponse.json(
        { error: 'Konfirmasi tidak cocok. Ketik "RESET SEMESTER" untuk melanjutkan.' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();

    // Hapus todos, materials, dan courses secara bersih (cascade juga aktif di DB)
    const { error: todosError } = await supabase.from("todos").delete().neq("id", NIL_UUID);
    if (todosError) throw todosError;

    const { error: materialsError } = await supabase
      .from("materials")
      .delete()
      .neq("id", NIL_UUID);
    if (materialsError) throw materialsError;

    const { error: coursesError } = await supabase.from("courses").delete().neq("id", NIL_UUID);
    if (coursesError) throw coursesError;

    if (includeStudySessions) {
      const { error: studyError } = await supabase
        .from("study_sessions")
        .delete()
        .neq("id", NIL_UUID);
      if (studyError) throw studyError;
    }

    return NextResponse.json({
      success: true,
      message: "Semester berhasil direset. Siap memulai semester baru!",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal melakukan reset semester.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
