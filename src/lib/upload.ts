export function inferMimeType(file: File): string {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pptx")) {
    return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  }
  if (name.endsWith(".ppt")) {
    return "application/vnd.ms-powerpoint";
  }
  if (name.endsWith(".pdf")) {
    return "application/pdf";
  }
  if (name.endsWith(".docx")) {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  if (name.endsWith(".doc")) {
    return "application/msword";
  }
  if (name.endsWith(".png")) return "image/png";
  if (name.endsWith(".webp")) return "image/webp";
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
  return file.type || "application/octet-stream";
}

export async function uploadFileToStorage(
  file: File,
  folder: "materials" | "study-temp" = "materials"
): Promise<{ path: string; publicUrl: string; mimeType: string }> {
  const mimeType = inferMimeType(file);

  // 1. Minta Signed Upload URL dari API server kita
  const signRes = await fetch("/api/upload-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName: file.name, folder }),
  });
  const signJson = (await signRes.json()) as {
    signedUrl?: string;
    path?: string;
    publicUrl?: string;
    error?: string;
  };
  if (!signRes.ok || !signJson.signedUrl || !signJson.path || !signJson.publicUrl) {
    throw new Error(signJson.error || "Gagal menyiapkan upload file.");
  }

  // 2. Upload langsung dari browser ke Supabase Storage (mendukung file hingga 50MB)
  const putRes = await fetch(signJson.signedUrl, {
    method: "PUT",
    headers: {
      "Content-Type": mimeType,
      "x-upsert": "false",
    },
    body: file,
  });

  if (!putRes.ok) {
    const errText = await putRes.text();
    throw new Error(`Upload file gagal (${putRes.status}): ${errText.slice(0, 140)}`);
  }

  return {
    path: signJson.path,
    publicUrl: signJson.publicUrl,
    mimeType,
  };
}
