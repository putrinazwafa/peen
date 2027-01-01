import { GoogleGenAI, Type, type Schema } from "@google/genai";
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

const QUIZ_ARRAY_SCHEMA: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      question: {
        type: Type.STRING,
        description: "Soal pilihan ganda yang bervariasi untuk menguji pemahaman materi.",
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
  description: "Tepat 10 soal pilihan ganda bervariasi beserta penjelasan jawaban.",
};

const STUDY_PACK_SCHEMA: Schema = {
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
      description: "6 sampai 10 flashcard tanya-jawab untuk latihan hafalan.",
    },
    quiz: QUIZ_ARRAY_SCHEMA,
  },
  required: ["title", "summary", "flashcards", "quiz"],
};

const FRESH_QUIZ_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    quiz: QUIZ_ARRAY_SCHEMA,
  },
  required: ["quiz"],
};

type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

async function callGeminiStructured(
  parts: GeminiPart[],
  schema: Schema,
  temperature = 0.5
): Promise<string> {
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

  let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
  let lastError: unknown = null;

  for (const model of candidateModels) {
    try {
      response = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts }],
        config: {
          responseMimeType: "application/json",
          responseSchema: schema,
          temperature,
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

  return rawText;
}

function normalizeQuizItems(
  rawQuiz: unknown,
  idPrefix = "qz"
): QuizQuestion[] {
  if (!Array.isArray(rawQuiz)) return [];
  const stamp = Date.now().toString(36);
  return rawQuiz
    .filter(
      (q): q is { question: string; options: string[]; correctIndex: number; explanation?: string } =>
        Boolean(q && typeof q === "object" && "question" in q && "options" in q && Array.isArray(q.options) && q.options.length >= 2)
    )
    .slice(0, 10)
    .map((q, idx) => {
      const cleanOptions = q.options.slice(0, 4).map((o) => String(o).trim());
      const safeIndex =
        typeof q.correctIndex === "number" &&
        q.correctIndex >= 0 &&
        q.correctIndex < cleanOptions.length
          ? q.correctIndex
          : 0;
      return {
        id: `${idPrefix}-${stamp}-${idx + 1}`,
        question: String(q.question).trim(),
        options: cleanOptions,
        correctIndex: safeIndex,
        explanation: String(
          q.explanation || "Pelajari kembali ringkasan inti materi ini."
        ).trim(),
      };
    });
}

export async function generateStudyPack(
  input: GenerateStudyPackInput
): Promise<GeneratedStudyPack> {
  const systemPrompt = [
    "Kamu adalah Study Buddy AI untuk mahasiswa Indonesia.",
    "Analisis materi perkuliahan yang diberikan (baik berupa teks panjang, slide PowerPoint/PPTX, dokumen PDF, screenshot slide, maupun foto papan tulis).",
    "Hasilkan JSON terstruktur dalam Bahasa Indonesia yang jelas, akurat, ramah dibaca, dan tidak bertele-tele:",
    "- title: judul topik materi yang rapi.",
    "- summary: 5-8 poin inti yang langsung menangkap konsep utama, rumus/definisi penting, dan hubungan antar konsep.",
    "- flashcards: 6-10 kartu tanya-jawab untuk latihan active recall.",
    "- quiz: TEPAT 10 soal pilihan ganda (masing-masing 4 pilihan jawaban, correctIndex 0-3, dan explanation singkat). Variasikan tingkat kesulitan (pemahaman konsep, perbandingan, studi kasus/aplikasi) agar soal tidak monoton.",
  ].join("\n");

  const parts: GeminiPart[] = [{ text: systemPrompt }];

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

  const rawText = await callGeminiStructured(parts, STUDY_PACK_SCHEMA, 0.45);
  const parsed = JSON.parse(rawText) as {
    title?: string;
    summary?: string[];
    flashcards?: Array<{ front: string; back: string }>;
    quiz?: unknown;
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

  const quiz = normalizeQuizItems(parsed.quiz, "qz");

  return { title, summary, flashcards, quiz };
}

export async function generateFreshQuizSet(input: {
  title: string;
  summary: string[];
  flashcards: FlashcardItem[];
  rawExcerpt?: string;
  previousQuestions?: string[];
}): Promise<QuizQuestion[]> {
  const promptLines = [
    "Kamu adalah Study Buddy AI untuk mahasiswa Indonesia.",
    `Buatkan TEPAT 10 soal pilihan ganda BARU dan BERBEDA dalam Bahasa Indonesia untuk topik: "${input.title}".`,
    "Setiap soal harus memiliki tepat 4 pilihan jawaban (tanpa huruf A/B/C/D), correctIndex (0-3), dan explanation singkat yang jelas.",
    "Variasikan tipe soal: definisi, perbandingan antar konsep, analisis kasus nyata, sebab-akibat, dan contoh penerapan.",
    "",
    "Ringkasan Inti Materi:",
    ...input.summary.map((s, i) => `${i + 1}. ${s}`),
  ];

  if (input.flashcards.length > 0) {
    promptLines.push(
      "",
      "Konsep dari Flashcard:",
      ...input.flashcards.map((f, i) => `${i + 1}. Q: ${f.front} | A: ${f.back}`)
    );
  }

  if (input.rawExcerpt) {
    promptLines.push("", "Cuplikan Materi Asli:", input.rawExcerpt);
  }

  if (input.previousQuestions && input.previousQuestions.length > 0) {
    promptLines.push(
      "",
      "PENTING — Hindari mengulang persis pertanyaan-pertanyaan lama berikut, buat sudut pandang/kalimat soal yang segar:",
      ...input.previousQuestions.slice(0, 12).map((q, i) => `- ${i + 1}. ${q}`)
    );
  }

  const rawText = await callGeminiStructured(
    [{ text: promptLines.join("\n") }],
    FRESH_QUIZ_SCHEMA,
    0.75
  );
  const parsed = JSON.parse(rawText) as { quiz?: unknown };
  const quiz = normalizeQuizItems(parsed.quiz, "qzf");

  if (quiz.length === 0) {
    throw new Error("Gemini tidak menghasilkan soal kuis baru.");
  }

  return quiz;
}
