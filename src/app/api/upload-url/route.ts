import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const BUCKET = "course-materials";
const ALLOWED_EXTENSIONS = new Set([
  "pptx",
  "ppt",
  "pdf",
  "docx",
  "doc",
  "jpg",
  "jpeg",
  "png",
  "webp",
]);

function sanitizeFileName(name: string): string {
  const cleaned = name
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_+/g, "_");
  return cleaned.slice(0, 120) || "file";
}

/**
 * Membuat Signed Upload URL untuk Supabase Storage agar file PPT/PDF berukuran besar
 * (hingga 50MB) bisa di-upload langsung dari browser tanpa terkena batas 4.5MB Vercel.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const fileName = String(body.fileName ?? "").trim();
    const folder = body.folder === "study-temp" ? "study-temp" : "materials";

    if (!fileName) {
      return NextResponse.json({ error: "Nama file wajib diisi." }, { status: 400 });
    }

    const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return NextResponse.json(
        {
          error:
            "Format file belum didukung. Gunakan PPTX, PPT, PDF, DOCX, JPG, PNG, atau WebP.",
        },
        { status: 400 }
      );
    }

    const safeName = sanitizeFileName(fileName);
    const objectPath = `${folder}/${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}-${safeName}`;

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUploadUrl(objectPath);

    if (error || !data) {
      throw error ?? new Error("Gagal membuat URL upload Supabase Storage.");
    }

    const { data: pubData } = supabase.storage.from(BUCKET).getPublicUrl(objectPath);

    return NextResponse.json({
      signedUrl: data.signedUrl,
      token: data.token,
      path: objectPath,
      publicUrl: pubData.publicUrl,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal menyiapkan upload file.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
