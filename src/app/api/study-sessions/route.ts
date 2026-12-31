import { NextResponse } from "next/server";
import { generateStudyPack } from "@/lib/gemini";
import { getSupabaseAdmin } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("study_sessions")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) throw error;
    return NextResponse.json({ data: data ?? [] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memuat sesi Study Buddy.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get("content-type") || "";
    let titleHint = "";
    let textContent = "";
    let imageBuffer: Buffer | undefined;
    let mimeType: string | undefined;
    let courseId: string | null = null;
    let sourceType: "text" | "image" | "manual" = "manual";

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      titleHint = String(formData.get("title") ?? "").trim();
      textContent = String(formData.get("text") ?? "").trim();
      const rawCourseId = String(formData.get("course_id") ?? "").trim();
      courseId = rawCourseId || null;

      const file = formData.get("image");
      if (file && file instanceof File && file.size > 0) {
        const bytes = await file.arrayBuffer();
        imageBuffer = Buffer.from(bytes);
        mimeType = file.type || "image/jpeg";
        sourceType = "image";
      }
    } else {
      const body = await request.json();
      titleHint = String(body.title ?? "").trim();
      textContent = String(body.text ?? "").trim();
      courseId = body.course_id ? String(body.course_id).trim() : null;
      sourceType = "manual";
    }

    if (!textContent && !imageBuffer) {
      return NextResponse.json(
        { error: "Masukkan teks materi atau unggah gambar/screenshot terlebih dahulu." },
        { status: 400 }
      );
    }

    const pack = await generateStudyPack({
      titleHint: titleHint || undefined,
      textContent: textContent || undefined,
      imageBuffer,
      mimeType,
    });

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("study_sessions")
      .insert({
        course_id: courseId,
        title: pack.title,
        source_type: sourceType,
        raw_excerpt: textContent.slice(0, 500),
        summary: pack.summary,
        flashcards: pack.flashcards,
        quiz: pack.quiz,
      })
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memproses materi dengan AI.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
