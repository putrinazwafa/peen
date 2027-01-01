import { NextResponse } from "next/server";
import { generateFreshQuizSet } from "@/lib/gemini";
import { getSupabaseAdmin } from "@/lib/supabase";
import type { FlashcardItem, QuizQuestion, StudySession } from "@/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Menghasilkan 10 soal pilihan ganda baru (berbeda dari sebelumnya) via Gemini AI
 * untuk sesi Study Buddy yang sudah ada, lalu menyimpannya ke Supabase.
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const supabase = getSupabaseAdmin();

    const { data: existing, error: fetchErr } = await supabase
      .from("study_sessions")
      .select("*")
      .eq("id", id)
      .single();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: "Sesi belajar tidak ditemukan." }, { status: 404 });
    }

    const session = existing as StudySession;
    const previousQuestions = ((session.quiz ?? []) as QuizQuestion[]).map((q) => q.question);

    const freshQuiz = await generateFreshQuizSet({
      title: session.title,
      summary: Array.isArray(session.summary) ? session.summary : [],
      flashcards: Array.isArray(session.flashcards)
        ? (session.flashcards as FlashcardItem[])
        : [],
      rawExcerpt: session.raw_excerpt || "",
      previousQuestions,
    });

    const { data: updated, error: updateErr } = await supabase
      .from("study_sessions")
      .update({ quiz: freshQuiz })
      .eq("id", id)
      .select("*")
      .single();

    if (updateErr) throw updateErr;
    return NextResponse.json({ data: updated });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal membuat soal kuis baru.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
