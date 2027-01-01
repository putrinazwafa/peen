import { NextResponse } from "next/server";
import { generateFreshQuizSet, normalizeQuestionKey } from "@/lib/gemini";
import { getSupabaseAdmin } from "@/lib/supabase";
import type { FlashcardItem, QuizQuestion, StudySession } from "@/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Menghasilkan 5, 10, atau 25 soal pilihan ganda BARU yang 100% berbeda dari soal-soal
 * yang pernah dikerjakan sebelumnya, menyimpannya ke bank soal sesi di Supabase,
 * dan mengembalikan batch `freshQuestions` agar langsung tampil tanpa pengulangan.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    let requestedCount = 10;
    let clientExcludeQuestions: string[] = [];

    try {
      const body = (await request.json()) as {
        count?: number;
        excludeQuestions?: string[];
      };
      if (body.count && [5, 10, 25].includes(Number(body.count))) {
        requestedCount = Number(body.count);
      }
      if (Array.isArray(body.excludeQuestions)) {
        clientExcludeQuestions = body.excludeQuestions.map((q) => String(q).trim()).filter(Boolean);
      }
    } catch {
      // Body kosong -> gunakan default count 10
    }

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
    const existingBank = Array.isArray(session.quiz) ? (session.quiz as QuizQuestion[]) : [];

    // Gabungkan seluruh soal di bank lama + soal yang dikirim client agar tidak terulang
    const seenTextsSet = new Set<string>();
    const allExcludedTexts: string[] = [];
    for (const qText of [...existingBank.map((q) => q.question), ...clientExcludeQuestions]) {
      const k = normalizeQuestionKey(qText);
      if (k && !seenTextsSet.has(k)) {
        seenTextsSet.add(k);
        allExcludedTexts.push(qText);
      }
    }

    const freshQuestions = await generateFreshQuizSet({
      title: session.title,
      summary: Array.isArray(session.summary) ? session.summary : [],
      flashcards: Array.isArray(session.flashcards)
        ? (session.flashcards as FlashcardItem[])
        : [],
      rawExcerpt: session.raw_excerpt || "",
      previousQuestions: allExcludedTexts,
      count: requestedCount,
    });

    // Simpan bank gabungan (maks 75 soal terbaru agar riwayat anti-duplikat terus terjaga)
    const mergedBank = [...existingBank, ...freshQuestions].slice(-75);

    const { data: updated, error: updateErr } = await supabase
      .from("study_sessions")
      .update({ quiz: mergedBank })
      .eq("id", id)
      .select("*")
      .single();

    if (updateErr) throw updateErr;
    return NextResponse.json({
      data: updated,
      freshQuestions,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal membuat soal kuis baru.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
