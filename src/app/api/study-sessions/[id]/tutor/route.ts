import { NextResponse } from "next/server";
import { askStudyTutor } from "@/lib/gemini";
import { getSupabaseAdmin } from "@/lib/supabase";
import type { FlashcardItem, StudySession } from "@/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as {
      question?: string;
      history?: Array<{ role: "user" | "assistant"; text: string }>;
    };

    const question = String(body.question ?? "").trim();
    if (!question) {
      return NextResponse.json({ error: "Pertanyaan tidak boleh kosong." }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("study_sessions")
      .select("*")
      .eq("id", id)
      .single();

    if (error || !data) {
      return NextResponse.json({ error: "Materi belajar tidak ditemukan." }, { status: 404 });
    }

    const session = data as StudySession;
    const result = await askStudyTutor({
      title: session.title,
      summary: Array.isArray(session.summary) ? session.summary : [],
      flashcards: Array.isArray(session.flashcards)
        ? (session.flashcards as FlashcardItem[])
        : [],
      rawExcerpt: session.raw_excerpt || "",
      history: Array.isArray(body.history) ? body.history : [],
      question,
    });

    return NextResponse.json({ answer: result.answer, visual: result.visual });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Tutor AI gagal menjawab pertanyaan.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
