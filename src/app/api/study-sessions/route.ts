import { NextResponse } from "next/server";
import { generateStudyPack } from "@/lib/gemini";
import { detectFileKind, extractPptxText } from "@/lib/ppt";
import { getSupabaseAdmin } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BUCKET = "course-materials";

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
  let tempStoragePath: string | null = null;

  try {
    const contentType = request.headers.get("content-type") || "";
    let titleHint = "";
    let textContent = "";
    let fileBuffer: Buffer | undefined;
    let fileName = "";
    let fileMimeType = "";
    let courseId: string | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      titleHint = String(formData.get("title") ?? "").trim();
      textContent = String(formData.get("text") ?? "").trim();
      const rawCourseId = String(formData.get("course_id") ?? "").trim();
      courseId = rawCourseId || null;

      const uploaded = formData.get("file") ?? formData.get("image");
      if (uploaded && uploaded instanceof File && uploaded.size > 0) {
        const bytes = await uploaded.arrayBuffer();
        fileBuffer = Buffer.from(bytes);
        fileName = uploaded.name || "file";
        fileMimeType = uploaded.type || "";
      }
    } else {
      const body = await request.json();
      titleHint = String(body.title ?? "").trim();
      textContent = String(body.text ?? "").trim();
      courseId = body.course_id ? String(body.course_id).trim() : null;

      // Mendukung file PPTX/PDF/gambar besar yang di-upload via Supabase Storage signed URL
      if (body.storage_path) {
        const storagePath = String(body.storage_path).trim();
        tempStoragePath = storagePath.startsWith("study-temp/") ? storagePath : null;
        fileName = String(body.file_name ?? storagePath.split("/").pop() ?? "file");
        fileMimeType = String(body.mime_type ?? "");

        const supabase = getSupabaseAdmin();
        const { data: blob, error: dlErr } = await supabase.storage
          .from(BUCKET)
          .download(storagePath);

        if (dlErr || !blob) {
          throw new Error(dlErr?.message || "Gagal mengunduh file dari Supabase Storage.");
        }
        fileBuffer = Buffer.from(await blob.arrayBuffer());
      }
    }

    if (!textContent && !fileBuffer) {
      return NextResponse.json(
        { error: "Masukkan teks materi atau unggah file PPTX, PDF, atau gambar terlebih dahulu." },
        { status: 400 }
      );
    }

    let sourceType: "text" | "image" | "ppt" | "pdf" | "manual" = "manual";
    let finalTextContent = textContent;
    let mediaBuffer: Buffer | undefined;
    let mediaMimeType: string | undefined;

    if (fileBuffer) {
      const kind = detectFileKind(fileName, fileMimeType);

      if (kind === "ppt") {
        return NextResponse.json(
          {
            error:
              "Format PowerPoint lama (.ppt) belum bisa dibaca langsung oleh AI. Simpan ulang sebagai .pptx atau .pdf (Save As -> .pptx / .pdf) lalu unggah kembali! (Catatan: di Tab 2 Materi, file .ppt tetap bisa disimpan).",
          },
          { status: 400 }
        );
      }

      if (kind === "pptx") {
        const extracted = await extractPptxText(fileBuffer);
        sourceType = "ppt";
        const baseName = fileName.replace(/\.pptx$/i, "");
        if (!titleHint) titleHint = baseName;
        finalTextContent = [
          `File Presentasi PowerPoint: ${fileName} (${extracted.slideCount} slide)`,
          textContent ? `Catatan tambahan mahasiswa:\n${textContent}` : "",
          extracted.text,
        ]
          .filter(Boolean)
          .join("\n\n");
      } else if (kind === "pdf") {
        sourceType = "pdf";
        if (!titleHint) titleHint = fileName.replace(/\.pdf$/i, "");
        mediaBuffer = fileBuffer;
        mediaMimeType = "application/pdf";
      } else if (kind === "image") {
        sourceType = "image";
        mediaBuffer = fileBuffer;
        mediaMimeType = fileMimeType || "image/jpeg";
      } else {
        return NextResponse.json(
          {
            error:
              "Format file belum didukung Study Buddy AI. Gunakan file .pptx, .pdf, atau gambar (JPG/PNG/WebP).",
          },
          { status: 400 }
        );
      }
    }

    const pack = await generateStudyPack({
      titleHint: titleHint || undefined,
      textContent: finalTextContent || undefined,
      imageBuffer: mediaBuffer,
      mimeType: mediaMimeType,
    });

    const supabase = getSupabaseAdmin();
    const { data: activeSem } = await supabase
      .from("semesters")
      .select("id")
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { data, error } = await supabase
      .from("study_sessions")
      .insert({
        course_id: courseId,
        semester_id: activeSem?.id ?? null,
        title: pack.title,
        source_type: sourceType,
        raw_excerpt: (finalTextContent || titleHint).slice(0, 12000),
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
  } finally {
    // Bersihkan file sementara di folder study-temp agar kuota storage tetap hemat
    if (tempStoragePath) {
      try {
        const supabase = getSupabaseAdmin();
        await supabase.storage.from(BUCKET).remove([tempStoragePath]);
      } catch {
        // Abaikan jika gagal hapus file temp
      }
    }
  }
}
