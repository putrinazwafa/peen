import JSZip from "jszip";

export type SupportedFileKind = "pptx" | "ppt" | "pdf" | "image" | "other";

export function detectFileKind(fileName = "", mimeType = ""): SupportedFileKind {
  const name = fileName.toLowerCase();
  const mime = mimeType.toLowerCase();

  if (
    name.endsWith(".pptx") ||
    mime === "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  ) {
    return "pptx";
  }
  if (name.endsWith(".ppt") || mime === "application/vnd.ms-powerpoint") {
    return "ppt";
  }
  if (name.endsWith(".pdf") || mime === "application/pdf") {
    return "pdf";
  }
  if (
    mime.startsWith("image/") ||
    /\.(png|jpe?g|webp|gif)$/i.test(name)
  ) {
    return "image";
  }
  return "other";
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function extractTextFromSlideXml(xml: string): string {
  // Pisahkan paragraf <a:p> agar struktur bullet/heading tetap rapi
  const paragraphs = xml.match(/<a:p\b[\s\S]*?<\/a:p>/g) ?? [];
  const lines: string[] = [];

  for (const para of paragraphs) {
    const textRuns = para.match(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g) ?? [];
    if (textRuns.length === 0) continue;

    const line = textRuns
      .map((run) => {
        const inner = run.replace(/^<a:t\b[^>]*>/, "").replace(/<\/a:t>$/, "");
        return decodeXmlEntities(inner);
      })
      .join("")
      .trim();

    if (line) lines.push(line);
  }

  return lines.join("\n");
}

function getNumericSlideOrder(path: string): number {
  const match = path.match(/(\d+)\.xml$/);
  return match ? Number(match[1]) : 9999;
}

/**
 * Mengekstrak seluruh teks slide dan speaker notes dari file PowerPoint (.pptx)
 * secara berurutan agar bisa dianalisis oleh Gemini AI di Vercel Serverless.
 */
export async function extractPptxText(buffer: Buffer): Promise<{
  text: string;
  slideCount: number;
}> {
  const zip = await JSZip.loadAsync(buffer);

  const slidePaths = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
    .sort((a, b) => getNumericSlideOrder(a) - getNumericSlideOrder(b));

  if (slidePaths.length === 0) {
    throw new Error("File .pptx tidak memiliki slide yang dapat dibaca.");
  }

  const sections: string[] = [];

  for (const slidePath of slidePaths) {
    const slideNum = getNumericSlideOrder(slidePath);
    const slideFile = zip.file(slidePath);
    if (!slideFile) continue;

    const slideXml = await slideFile.async("string");
    const slideText = extractTextFromSlideXml(slideXml);

    // Cek apakah slide ini memiliki catatan pembicara (Speaker Notes)
    const notesPath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
    const notesFile = zip.file(notesPath);
    let notesText = "";
    if (notesFile) {
      const notesXml = await notesFile.async("string");
      notesText = extractTextFromSlideXml(notesXml);
    }

    if (slideText || notesText) {
      const block = [
        `--- Slide ${slideNum} ---`,
        slideText,
        notesText ? `[Catatan Slide]: ${notesText}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      sections.push(block);
    }
  }

  const combined = sections.join("\n\n").trim();
  if (!combined) {
    throw new Error(
      "Slide di dalam file .pptx ini hanya berisi gambar tanpa teks. Export ke PDF atau unggah screenshot slide agar AI bisa membacanya secara visual."
    );
  }

  // Batasi panjang teks ekstrem agar tetap cepat diproses Gemini
  const maxChars = 60000;
  return {
    text: combined.length > maxChars ? `${combined.slice(0, maxChars)}\n\n[...terpotong karena sangat panjang]` : combined,
    slideCount: slidePaths.length,
  };
}
