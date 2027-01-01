import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();

    const updates: Record<string, unknown> = {};
    if (body.title !== undefined) updates.title = String(body.title).trim();
    if (Array.isArray(body.flashcards)) updates.flashcards = body.flashcards;
    if (Array.isArray(body.summary)) updates.summary = body.summary;
    if (Array.isArray(body.quiz)) updates.quiz = body.quiz;
    if (Array.isArray(body.quiz_attempts)) updates.quiz_attempts = body.quiz_attempts;
    if (Array.isArray(body.wrong_questions)) updates.wrong_questions = body.wrong_questions;
    if (Array.isArray(body.saved_tutor_notes)) updates.saved_tutor_notes = body.saved_tutor_notes;

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("study_sessions")
      .update(updates)
      .eq("id", id)
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memperbarui sesi belajar.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("study_sessions").delete().eq("id", id);

    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menghapus sesi belajar.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
