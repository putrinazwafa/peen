import { GoogleGenAI, Type, type Schema } from "@google/genai";
import type { FlashcardItem, QuizQuestion, TutorVisual } from "@/types";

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

function buildQuizArraySchema(countDescription: string): Schema {
  return {
    type: Type.ARRAY,
    items: {
      type: Type.OBJECT,
      properties: {
        question: {
          type: Type.STRING,
          description: "Soal pilihan ganda unik dan bervariasi untuk menguji pemahaman materi.",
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
    description: countDescription,
  };
}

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
    quiz: buildQuizArraySchema(
      "Tepat 10 soal pilihan ganda unik beserta penjelasan jawaban."
    ),
  },
  required: ["title", "summary", "flashcards", "quiz"],
};

type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

function isFallbackGeminiError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes("not_found") ||
    lower.includes("404") ||
    lower.includes("no longer available") ||
    lower.includes("not found") ||
    lower.includes("503") ||
    lower.includes("unavailable") ||
    lower.includes("high demand") ||
    lower.includes("overloaded") ||
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("rate limit") ||
    lower.includes("500") ||
    lower.includes("internal") ||
    lower.includes("unterminated string") ||
    lower.includes("unexpected end of json") ||
    lower.includes("json")
  );
}

function isTransientBusyError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes("503") ||
    lower.includes("unavailable") ||
    lower.includes("high demand") ||
    lower.includes("overloaded") ||
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("rate limit")
  );
}

function formatFriendlyGeminiError(err: unknown): Error {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (
    lower.includes("503") ||
    lower.includes("unavailable") ||
    lower.includes("high demand") ||
    lower.includes("overloaded")
  ) {
    return new Error(
      "Server AI Gemini sedang ramai sesaat. Tunggu beberapa detik lalu klik kirim ulang ya, Peen!"
    );
  }
  if (lower.includes("429") || lower.includes("resource_exhausted") || lower.includes("rate limit")) {
    return new Error(
      "Batas permintaan AI sementara penuh. Tunggu sebentar (±1 menit) lalu coba lagi ya, Peen!"
    );
  }
  return err instanceof Error ? err : new Error("AI tidak dapat merespons saat ini. Coba lagi sebentar ya.");
}

async function sleepMs(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function callGeminiStructured(
  parts: GeminiPart[],
  schema: Schema,
  temperature = 0.5,
  maxOutputTokens = 8192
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
        "gemini-2.0-flash",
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
          maxOutputTokens,
        },
      });
      break;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (!isFallbackGeminiError(msg)) {
        throw formatFriendlyGeminiError(err);
      }
      if (isTransientBusyError(msg)) {
        await sleepMs(600);
      }
    }
  }

  if (!response) {
    throw formatFriendlyGeminiError(lastError);
  }

  const rawText = response.text;
  if (!rawText) {
    throw new Error("Gemini tidak mengembalikan output JSON.");
  }

  return rawText;
}

export function normalizeQuestionKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isSimilarQuestion(candidate: string, seenKeys: Set<string>): boolean {
  const key = normalizeQuestionKey(candidate);
  if (!key) return true;
  if (seenKeys.has(key)) return true;

  // Cek kemiripan kata (Jaccard >= 0.72) agar tidak ada soal yang nyaris identik
  const candWords = new Set(key.split(" ").filter((w) => w.length > 2));
  if (candWords.size === 0) return false;

  for (const existing of seenKeys) {
    const existWords = new Set(existing.split(" ").filter((w) => w.length > 2));
    if (existWords.size === 0) continue;
    let inter = 0;
    for (const w of candWords) {
      if (existWords.has(w)) inter++;
    }
    const union = candWords.size + existWords.size - inter;
    if (union > 0 && inter / union >= 0.72) {
      return true;
    }
  }
  return false;
}

function normalizeQuizItems(
  rawQuiz: unknown,
  idPrefix: string,
  maxCount: number,
  excludeTexts: string[] = []
): QuizQuestion[] {
  if (!Array.isArray(rawQuiz)) return [];
  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const seenKeys = new Set(excludeTexts.map(normalizeQuestionKey).filter(Boolean));
  const result: QuizQuestion[] = [];

  for (const item of rawQuiz) {
    if (result.length >= maxCount) break;
    if (
      !item ||
      typeof item !== "object" ||
      !("question" in item) ||
      !("options" in item) ||
      !Array.isArray(item.options) ||
      item.options.length < 2
    ) {
      continue;
    }

    const qObj = item as {
      question: string;
      options: string[];
      correctIndex: number;
      explanation?: string;
    };

    const questionText = String(qObj.question).trim();
    if (!questionText || isSimilarQuestion(questionText, seenKeys)) {
      continue;
    }

    seenKeys.add(normalizeQuestionKey(questionText));
    const cleanOptions = qObj.options.slice(0, 4).map((o) => String(o).trim());
    const safeIndex =
      typeof qObj.correctIndex === "number" &&
      qObj.correctIndex >= 0 &&
      qObj.correctIndex < cleanOptions.length
        ? qObj.correctIndex
        : 0;

    result.push({
      id: `${idPrefix}-${stamp}-${result.length + 1}`,
      question: questionText,
      options: cleanOptions,
      correctIndex: safeIndex,
      explanation: String(
        qObj.explanation || "Pelajari kembali ringkasan inti materi ini."
      ).trim(),
    });
  }

  return result;
}

const ADAPTIVE_QUIZ_RULES = [
  "ATURAN PENYESUAIAN FORMAT SOAL DENGAN JENIS MATERI (WAJIB DIIKUTI!):",
  "Analisis isi/topik materi terlebih dahulu, lalu SESUAIKAN 100% bentuk soal dengan karakteristik materinya:",
  "1. Jika materi tentang TOEFL Written Expression / Error Recognition / Error Analysis / Analisis Kesalahan Grammar Bahasa Inggris:",
  "   - JANGAN membuat soal teori umum seperti 'Apa tujuan TOEFL Written Expression?'.",
  "   - Buat soal PRAKTIK ANALISIS KESALAHAN KALIMAT BAHASA INGGRIS asli bergaya TOEFL!",
  "   - Format question: 'Pilih bagian yang SALAH secara tata bahasa:\\n<kalimat bahasa Inggris lengkap dengan 4 kata/frasa ditandai [A: ...], [B: ...], [C: ...], [D: ...]>'.",
  "   - Format options: 4 kata/frasa tersebut (tanpa huruf A/B/C/D di depannya, berurutan sesuai [A], [B], [C], [D]).",
  "   - Pastikan TEPAT 1 bagian yang salah secara tata bahasa dan 3 bagian lainnya 100% benar secara gramatikal!",
  "   - Format explanation (Bahasa Indonesia): 'Keyword: ... | Perbaikan: <salah> -> <benar>. <penjelasan aturan grammar secara ringkas & jelas>'.",
  "   - Contoh: question = 'Pilih bagian yang SALAH secara tata bahasa:\\nOn Ellesmere Island in the Arctic, one fossil forest [A: consists] of [B: a nearly] hundred large stumps [C: scattered] on an [D: exposed] coal bed.', options = ['consists', 'a nearly', 'scattered', 'exposed'], correctIndex = 1, explanation = 'Keyword: hundred large stumps | Perbaikan: a nearly -> nearly. Kata \"a nearly\" tidak memerlukan indefinite article \"a\" karena kata benda \"stumps\" berbentuk jamak (plural).'",
  "2. Jika materi tentang English Structure / Grammar / Fill-in-the-blank / Vocabulary / Reading:",
  "   - Buat soal latihan praktik bahasa Inggris asli (melengkapi kalimat rumpang / memilih tenses atau struktur yang tepat / makna kosakata dalam konteks) dengan pembahasan Bahasa Indonesia yang jelas.",
  "3. Jika materi berisi rumus, perhitungan, rangkaian, elektronika, robotika, atau pemrograman:",
  "   - Buat soal latihan hitungan, analisis rangkaian/algoritma, atau studi kasus teknis sesuai pola soal pada materi tersebut.",
  "4. Jika materi bersifat teori / arsitektur / konsep umum:",
  "   - Buat soal pemahaman mendalam, perbandingan konsep, studi kasus nyata, dan troubleshooting yang 100% merujuk pada isi materi.",
].join("\n");

export async function generateStudyPack(
  input: GenerateStudyPackInput
): Promise<GeneratedStudyPack> {
  const systemPrompt = [
    "Kamu adalah Study Buddy AI untuk mahasiswa Indonesia.",
    "Analisis materi perkuliahan yang diberikan (baik berupa teks panjang, slide PowerPoint/PPTX, dokumen PDF, screenshot slide, maupun foto papan tulis).",
    "Hasilkan JSON terstruktur dalam Bahasa Indonesia yang jelas, akurat, ramah dibaca, dan tidak bertele-tele:",
    "- title: judul topik materi yang rapi.",
    "- summary: 5-8 poin inti yang langsung menangkap konsep utama, rumus/aturan penting, dan contoh kunci.",
    "- flashcards: 6-10 kartu tanya-jawab untuk latihan active recall (untuk materi bahasa Inggris/grammar, buat flashcard aturan grammar + contoh salah vs benar).",
    "- quiz: TEPAT 10 soal pilihan ganda UNIK (tidak boleh mirip satu sama lain), masing-masing 4 pilihan jawaban, correctIndex 0-3, dan explanation jelas.",
    "",
    ADAPTIVE_QUIZ_RULES,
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

  const rawText = await callGeminiStructured(parts, STUDY_PACK_SCHEMA, 0.45, 8192);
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

  const quiz = normalizeQuizItems(parsed.quiz, "qz", 10);

  return { title, summary, flashcards, quiz };
}

export async function generateFreshQuizSet(input: {
  title: string;
  summary: string[];
  flashcards: FlashcardItem[];
  rawExcerpt?: string;
  previousQuestions?: string[];
  count?: number;
}): Promise<QuizQuestion[]> {
  const requestedCount = Math.min(25, Math.max(5, Number(input.count) || 10));
  // Minta sedikit buffer (+2 soal) agar jika ada soal mirip yang ter-filter tetap memenuhi target jumlah soal
  const askCount = Math.min(28, requestedCount + 2);

  const schema: Schema = {
    type: Type.OBJECT,
    properties: {
      quiz: buildQuizArraySchema(
        `Tepat ${askCount} soal pilihan ganda yang seluruhnya BARU, UNIK, dan tidak mengulang soal lama.`
      ),
    },
    required: ["quiz"],
  };

  const previous = (input.previousQuestions ?? []).filter(Boolean);
  const promptLines = [
    "Kamu adalah dosen & Study Buddy AI untuk mahasiswa Indonesia.",
    `Buatkan TEPAT ${askCount} soal pilihan ganda BARU, BERBEDA, dan TIDAK SALING MENGULANG untuk topik: "${input.title}".`,
    "Setiap soal wajib punya tepat 4 opsi jawaban (tanpa huruf A/B/C/D), correctIndex (0-3), dan explanation jelas dalam Bahasa Indonesia.",
    "",
    ADAPTIVE_QUIZ_RULES,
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

  if (previous.length > 0) {
    promptLines.push(
      "",
      `ATURAN WAJIB ANTI-PENGULANGAN — JANGAN PERNAH mengulang, memparafrase ringan, atau menanyakan hal yang sama persis dengan daftar ${Math.min(
        previous.length,
        45
      )} soal yang SUDAH PERNAH DIKERJAKAN berikut ini:`,
      ...previous.slice(-45).map((q, i) => `- (${i + 1}) ${q}`)
    );
  }

  const rawText = await callGeminiStructured(
    [{ text: promptLines.join("\n") }],
    schema,
    0.85,
    8192
  );
  const parsed = JSON.parse(rawText) as { quiz?: unknown };
  const fresh = normalizeQuizItems(parsed.quiz, "qzf", requestedCount, previous);

  if (fresh.length === 0) {
    throw new Error("Gemini tidak menghasilkan soal kuis baru yang berbeda. Coba klik lagi.");
  }

  return fresh;
}

function cleanNaturalTutorText(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    // Hapus heading markdown (#, ##, ###)
    .replace(/^\s*#{1,6}\s+/gm, "")
    // Hapus simbol blockquote (>) di awal baris
    .replace(/^\s*>\s?/gm, "")
    // Ubah bullet markdown (* atau -) di awal baris menjadi bullet rapi (•)
    .replace(/^\s*[\*\-]\s+/gm, "• ")
    // Hapus bold/italic/code markdown (**text**, __text__, *text*, `text`)
    .replace(/\*\*([\s\S]*?)\*\*/g, "$1")
    .replace(/__([\s\S]*?)__/g, "$1")
    .replace(/\*([^\*\n]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    // Bersihkan sisa bintang nyasar
    .replace(/\*\*/g, "")
    // Rapikan baris kosong berlebihan
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const TUTOR_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    answer: {
      type: Type.STRING,
      description:
        "Jawaban tutor dalam teks polos Bahasa Indonesia yang ramah, natural, jelas, tanpa simbol markdown (**, *, ###, >, `).",
    },
    visualType: {
      type: Type.STRING,
      description:
        "Pilih salah satu: 'none' (jika cukup teks), 'flowchart' (untuk alur/proses/arsitektur/langkah cek), 'table' (untuk perbandingan 2+ konsep/aturan), atau 'barchart' (untuk perbandingan angka/kecepatan/skala).",
    },
    visualTitle: {
      type: Type.STRING,
      description: "Judul singkat visual/grafik/tabel (kosongkan jika visualType = 'none').",
    },
    flowchartSteps: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          detail: { type: Type.STRING },
        },
        required: ["label"],
      },
      description: "3-6 langkah berurutan untuk visualType = 'flowchart'.",
    },
    tableHeaders: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "2-4 judul kolom untuk visualType = 'table'.",
    },
    tableRows: {
      type: Type.ARRAY,
      items: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      description: "2-6 baris isi tabel untuk visualType = 'table'.",
    },
    chartUnit: {
      type: Type.STRING,
      description: "Satuan angka opsional untuk barchart, misal 'Mbps', '%', 'ms', atau 'skor'.",
    },
    chartItems: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          value: { type: Type.NUMBER },
          note: { type: Type.STRING },
        },
        required: ["label", "value"],
      },
      description: "2-6 batang data numerik untuk visualType = 'barchart'.",
    },
  },
  required: ["answer", "visualType"],
};

export async function askStudyTutor(input: {
  title: string;
  summary: string[];
  flashcards: FlashcardItem[];
  rawExcerpt?: string;
  history?: Array<{ role: "user" | "assistant"; text: string }>;
  question: string;
}): Promise<{ answer: string; visual: TutorVisual | null }> {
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
        "gemini-2.0-flash",
      ].filter((m): m is string => Boolean(m))
    )
  );

  const recentHistory = (input.history ?? [])
    .filter((m) => m.text && m.text.trim())
    .slice(-6);

  const historyBlock =
    recentHistory.length > 0
      ? [
          "",
          "=== RIWAYAT OBROLAN SEBELUMNYA ===",
          ...recentHistory.map(
            (m) => `${m.role === "assistant" ? "Tutor" : "Peen"}: ${m.text.slice(0, 600)}`
          ),
        ].join("\n")
      : "";

  const singlePrompt = [
    "Kamu adalah Tutor Pribadi AI yang ramah, sabar, dan cerdas untuk mahasiswa Indonesia bernama Peen.",
    `Saat ini Peen sedang mempelajari materi berjudul: "${input.title}".`,
    "Jawab pertanyaan Peen berdasarkan materi di bawah ini dalam format JSON sesuai schema:",
    "1. answer: Tulis dalam teks polos yang bersih, padat, dan natural (maksimal 180-260 kata, JANGAN mengulang-ulang kalimat). DILARANG memakai simbol markdown apa pun seperti **, *, ###, ##, #, >, _, atau backtick (`). Gunakan penomoran biasa (1., 2., 3.) atau titik bullet (•) dan paragraf singkat saja.",
    "2. visualType + data visual: Sertakan visual ringkas yang membantu pemahaman ('flowchart' maksimal 5 langkah, 'table' maksimal 5 baris, atau 'barchart' maksimal 5 item) terutama saat menjelaskan alur, perbandingan, aturan grammar salah vs benar, atau saat diminta diagram/tabel/grafik. Gunakan 'none' jika pertanyaan sangat singkat/umum.",
    "Jika materi berbahasa Inggris (seperti TOEFL / Grammar), contoh tabel yang bagus adalah kolom ['Aturan / Pola', 'Contoh Salah', 'Perbaikan Benar'].",
    "",
    "=== RINGKASAN MATERI ===",
    ...input.summary.map((s, i) => `${i + 1}. ${s}`),
    input.flashcards.length > 0
      ? [
          "",
          "=== KONSEP FLASHCARD ===",
          ...input.flashcards.slice(0, 10).map((f, i) => `${i + 1}. ${f.front} -> ${f.back}`),
        ].join("\n")
      : "",
    input.rawExcerpt
      ? `\n=== ISI MATERI ASLI ===\n${input.rawExcerpt.slice(0, 6000)}`
      : "",
    historyBlock,
    "",
    `=== PERTANYAAN PEEN SEKARANG ===`,
    input.question,
  ]
    .filter(Boolean)
    .join("\n");

  const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [
    { role: "user", parts: [{ text: singlePrompt }] },
  ];

  let lastError: unknown = null;
  for (const model of candidateModels) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          responseMimeType: "application/json",
          responseSchema: TUTOR_RESPONSE_SCHEMA,
          temperature: 0.45,
          maxOutputTokens: 4096,
        },
      });
      if (response.text) {
        const cleanedJsonText = response.text
          .trim()
          .replace(/^```(?:json)?\s*/i, "")
          .replace(/\s*```$/i, "");

        const parsed = JSON.parse(cleanedJsonText) as {
          answer?: string;
          visualType?: string;
          visualTitle?: string;
          flowchartSteps?: Array<{ label?: string; detail?: string }>;
          tableHeaders?: string[];
          tableRows?: string[][];
          chartUnit?: string;
          chartItems?: Array<{ label?: string; value?: number; note?: string }>;
        };

        const cleanAnswer = cleanNaturalTutorText(parsed.answer || "");
        let visual: TutorVisual | null = null;
        const vType = (parsed.visualType || "none").toLowerCase();
        const vTitle = cleanNaturalTutorText(parsed.visualTitle || "Ringkasan Visual");

        if (
          vType === "flowchart" &&
          Array.isArray(parsed.flowchartSteps) &&
          parsed.flowchartSteps.length >= 2
        ) {
          visual = {
            type: "flowchart",
            title: vTitle,
            steps: parsed.flowchartSteps
              .filter((s) => s && s.label)
              .slice(0, 7)
              .map((s) => ({
                label: cleanNaturalTutorText(String(s.label)),
                detail: s.detail ? cleanNaturalTutorText(String(s.detail)) : undefined,
              })),
          };
        } else if (
          vType === "table" &&
          Array.isArray(parsed.tableHeaders) &&
          parsed.tableHeaders.length >= 2 &&
          Array.isArray(parsed.tableRows) &&
          parsed.tableRows.length >= 1
        ) {
          visual = {
            type: "table",
            title: vTitle,
            headers: parsed.tableHeaders.map((h) => cleanNaturalTutorText(String(h))),
            rows: parsed.tableRows
              .filter((r) => Array.isArray(r) && r.length > 0)
              .slice(0, 8)
              .map((r) => r.map((cell) => cleanNaturalTutorText(String(cell)))),
          };
        } else if (
          vType === "barchart" &&
          Array.isArray(parsed.chartItems) &&
          parsed.chartItems.length >= 2
        ) {
          visual = {
            type: "barchart",
            title: vTitle,
            unit: parsed.chartUnit ? cleanNaturalTutorText(String(parsed.chartUnit)) : undefined,
            items: parsed.chartItems
              .filter((it) => it && it.label && typeof it.value === "number")
              .slice(0, 7)
              .map((it) => ({
                label: cleanNaturalTutorText(String(it.label)),
                value: Number(it.value),
                note: it.note ? cleanNaturalTutorText(String(it.note)) : undefined,
              })),
          };
        }

        return { answer: cleanAnswer, visual };
      }
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (!isFallbackGeminiError(msg)) {
        throw formatFriendlyGeminiError(err);
      }
      if (isTransientBusyError(msg)) {
        await sleepMs(600);
      }
    }
  }

  throw formatFriendlyGeminiError(lastError);
}
