import { GoogleGenAI, Type } from "@google/genai";
import type { FlashcardItem, QuizQuestion } from "@/types";

export interface GeneratedStudyPack {
  title: string;
  summary: string[];
  flashcards: FlashcardItem[];
  quiz: QuizQuestion[];
}

interface GenerateStudyPackInput {
  titleHint?: string;
  textContent?: string;
  imageBuffer?: Buffer;
  mimeType?: string;
}

const STUDY_PACK_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: {
      type: Type.STRING,
      description: "Judul topik belajar yang singkat, jelas, dan rapi dalam Bahasa Indonesia.",
    },
    summary: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "5 sampai 8 poin ringkasan inti yang padat, terstruktur, dan mudah dipelajari mahasiswa.",
    },
    flashcards: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          front: {
            type: Type.STRING,
            description: "Pertanyaan singkat atau konsep kunci di sisi depan kartu.",
          },
          back: {
            type: Type.STRING,
            description: "Jawaban jelas dan ringkas di sisi belakang kartu.",
          },
        },
        required: ["front", "back"],
      },
      description: "5 sampai 8 flashcard tanya-jawab untuk latihan hafalan.",
    },
    quiz: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: {
            type: Type.STRING,
            description: "Soal pilihan ganda untuk menguji pemahaman materi.",
          },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "Tepat 4 opsi jawaban tanpa huruf A/B/C/D di depannya.",
          },
          correctIndex: {
            type: Type.INTEGER,
            description: "Indeks jawaban benar (0, 1, 2, atau 3).",
          },
          explanation: {
            type: Type.STRING,
            description: "Penjelasan singkat mengapa jawaban tersebut benar.",
          },
        },
        required: ["question", "options", "correctIndex", "explanation"],
      },
      description: "3 sampai 5 soal pilihan ganda beserta penjelasan jawaban.",
    },
  },
  required: ["title", "summary", "flashcards", "quiz"],
};

export async function generateStudyPack(
  input: GenerateStudyPackInput
): Promise<GeneratedStudyPack> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY belum disetel di environment variables.");
  }

  const ai = new GoogleGenAI({ apiKey });
  const configuredModel = process.env.GEMINI_MODEL?.trim();
  const candidateModels = Array.from(
    new Set(
      [
        configuredModel,
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash",
        "gemini-2.5-flash-lite",
      ].filter((m): m is string => Boolean(m))
    )
  );

  const systemPrompt = [
    "Kamu adalah Study Buddy AI untuk mahasiswa Indonesia.",
    "Analisis materi perkuliahan yang diberikan (baik berupa teks panjang, slide PowerPoint/PPTX, dokumen PDF, screenshot slide, maupun foto papan tulis).",
    "Hasilkan JSON terstruktur dalam Bahasa Indonesia yang jelas, akurat, ramah dibaca, dan tidak bertele-tele:",
    "- title: judul topik materi yang rapi.",
    "- summary: 5-8 poin inti yang langsung menangkap konsep utama, rumus/definisi penting, dan hubungan antar konsep.",
    "- flashcards: 5-8 kartu tanya-jawab untuk latihan active recall.",
    "- quiz: 3-5 soal pilihan ganda (tepat 4 pilihan per soal) dengan correctIndex (0-3) dan explanation singkat.",
  ].join("\n");

  const parts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
  > = [{ text: systemPrompt }];

  if (input.titleHint) {
    parts.push({ text: `Petunjuk judul/topik dari mahasiswa: ${input.titleHint}` });
  }

  if (input.textContent) {
    parts.push({ text: `Materi teks:\n${input.textContent}` });
  }

  if (input.imageBuffer) {
    parts.push({
      inlineData: {
        mimeType: input.mimeType || "image/jpeg",
        data: input.imageBuffer.toString("base64"),
      },
    });
  }

  let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
  let lastError: unknown = null;

  for (const model of candidateModels) {
    try {
      response = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts }],
        config: {
          responseMimeType: "application/json",
          responseSchema: STUDY_PACK_SCHEMA,
          temperature: 0.4,
        },
      });
      break;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isModelUnavailable =
        msg.includes("NOT_FOUND") ||
        msg.includes("404") ||
        msg.includes("no longer available") ||
        msg.includes("not found");
      if (!isModelUnavailable) {
        throw err;
      }
    }
  }

  if (!response) {
    throw lastError instanceof Error
      ? lastError
      : new Error("Semua model Gemini tidak tersedia untuk API key ini.");
  }

  const rawText = response.text;
  if (!rawText) {
    throw new Error("Gemini tidak mengembalikan output JSON.");
  }

  const parsed = JSON.parse(rawText) as {
    title?: string;
    summary?: string[];
    flashcards?: Array<{ front: string; back: string }>;
    quiz?: Array<{
      question: string;
      options: string[];
      correctIndex: number;
      explanation: string;
    }>;
  };

  const title = (parsed.title || input.titleHint || "Materi Belajar Baru").trim();
  const summary = Array.isArray(parsed.summary)
    ? parsed.summary.map((s) => String(s).trim()).filter(Boolean)
    : [];

  const flashcards: FlashcardItem[] = Array.isArray(parsed.flashcards)
    ? parsed.flashcards
        .filter((f) => f && f.front && f.back)
        .map((f, idx) => ({
          id: `fc-${idx + 1}`,
          front: String(f.front).trim(),
          back: String(f.back).trim(),
          mastered: false,
        }))
    : [];

  const quiz: QuizQuestion[] = Array.isArray(parsed.quiz)
    ? parsed.quiz
        .filter((q) => q && q.question && Array.isArray(q.options) && q.options.length >= 2)
        .map((q, idx) => {
          const cleanOptions = q.options.slice(0, 4).map((o) => String(o).trim());
          const safeIndex =
            typeof q.correctIndex === "number" &&
            q.correctIndex >= 0 &&
            q.correctIndex < cleanOptions.length
              ? q.correctIndex
              : 0;
          return {
            id: `qz-${idx + 1}`,
            question: String(q.question).trim(),
            options: cleanOptions,
            correctIndex: safeIndex,
            explanation: String(q.explanation || "Pelajari kembali ringkasan inti materi ini.").trim(),
          };
        })
    : [];

  return { title, summary, flashcards, quiz };
}
