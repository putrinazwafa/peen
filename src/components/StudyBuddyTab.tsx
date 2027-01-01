"use client";

import React, { useMemo, useState } from "react";
import {
  Award,
  BarChart3,
  BookMarked,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cloud,
  FileImage,
  FileText,
  HelpCircle,
  Layers,
  Loader2,
  Minus,
  Plus,
  Presentation,
  RefreshCw,
  RotateCw,
  Send,
  Shuffle,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { formatShortDate } from "@/lib/date";
import { uploadFileToStorage } from "@/lib/upload";
import type { FlashcardItem, QuizAttempt, QuizQuestion, StudySession } from "@/types";

interface StudyBuddyTabProps {
  studySessions: StudySession[];
  onRefresh: () => Promise<void>;
  onNotify: (message: string, type?: "success" | "error") => void;
}

type StudyMode = "summary" | "flashcards" | "quiz";
type QuizSize = 5 | 10 | 25;

const QUIZ_SIZES: QuizSize[] = [5, 10, 25];

function getSourceBadge(sourceType: StudySession["source_type"]) {
  switch (sourceType) {
    case "ppt":
      return { label: "Slide PPT", Icon: Presentation };
    case "pdf":
      return { label: "Dokumen PDF", Icon: FileText };
    case "image":
      return { label: "Foto / Screenshot", Icon: FileImage };
    case "text":
      return { label: "Teks Telegram", Icon: FileText };
    default:
      return { label: "Input Web", Icon: FileText };
  }
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function loadSeenIds(sessionId: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(`student-os-seen-quiz-${sessionId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function persistSeenIds(sessionId: string, ids: string[]): void {
  if (typeof window === "undefined") return;
  try {
    const unique = Array.from(new Set(ids)).slice(-200);
    window.localStorage.setItem(`student-os-seen-quiz-${sessionId}`, JSON.stringify(unique));
  } catch {
    // Abaikan jika storage penuh
  }
}

function evaluateGrade(percentage: number): {
  grade: string;
  shortLabel: string;
  feedback: string;
  badgeClass: string;
  barClass: string;
} {
  if (percentage >= 85) {
    return {
      grade: "Sangat Baik (A)",
      shortLabel: "Sangat Baik",
      feedback: "Pemahamanmu sudah sangat mantap! Siap menghadapi ujian.",
      badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200",
      barClass: "bg-emerald-500",
    };
  }
  if (percentage >= 70) {
    return {
      grade: "Baik (B)",
      shortLabel: "Baik",
      feedback: "Sudah bagus! Review sedikit poin yang masih salah agar makin sempurna.",
      badgeClass: "bg-sky-100 text-sky-800 border-sky-200",
      barClass: "bg-sky-500",
    };
  }
  if (percentage >= 55) {
    return {
      grade: "Cukup (C)",
      shortLabel: "Cukup",
      feedback: "Mulai paham, coba latih Flashcard lalu klik Ganti Soal untuk latihan ulang.",
      badgeClass: "bg-amber-100 text-amber-800 border-amber-200",
      barClass: "bg-amber-400",
    };
  }
  return {
    grade: "Masih Kurang (D)",
    shortLabel: "Masih Kurang",
    feedback: "Yuk baca kembali Ringkasan Inti & ulangi Flashcard sebelum kuis lagi!",
    badgeClass: "bg-rose-100 text-rose-800 border-rose-200",
    barClass: "bg-rose-500",
  };
}

export default function StudyBuddyTab({
  studySessions,
  onRefresh,
  onNotify,
}: StudyBuddyTabProps) {
  // Accordion: null = semua materi tertutup rapi
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [mode, setMode] = useState<StudyMode>("summary");

  // Flashcard state
  const [cardIndex, setCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [onlyUnmastered, setOnlyUnmastered] = useState(false);
  const [savingMastery, setSavingMastery] = useState(false);

  // Quiz state (5 / 10 / 25 soal + anti-pengulangan lintas ronde & lintas refresh)
  const [quizSize, setQuizSize] = useState<QuizSize>(5);
  const [activeQuestions, setActiveQuestions] = useState<QuizQuestion[]>([]);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [roundNumber, setRoundNumber] = useState(1);
  const [savedRoundKey, setSavedRoundKey] = useState<string>("");
  const [savingAttempt, setSavingAttempt] = useState(false);
  const [regeneratingQuiz, setRegeneratingQuiz] = useState(false);
  const [regenLabel, setRegenLabel] = useState("Membuat soal baru...");

  // Web AI generator modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [genTitle, setGenTitle] = useState("");
  const [genText, setGenText] = useState("");
  const [genFile, setGenFile] = useState<File | null>(null);
  const [generating, setGenerating] = useState(false);
  const [genStatusText, setGenStatusText] = useState("Memproses AI...");

  const activeSession = useMemo(
    () => studySessions.find((s) => s.id === expandedSessionId) ?? null,
    [studySessions, expandedSessionId]
  );

  function activateQuestionBatch(sessionId: string, batch: QuizQuestion[]) {
    setActiveQuestions(batch);
    setSelectedAnswers({});
    setRoundNumber((r) => r + 1);
    const prevSeen = loadSeenIds(sessionId);
    persistSeenIds(sessionId, [...prevSeen, ...batch.map((q) => q.id)]);
  }

  /**
   * Memanggil Gemini AI untuk membuat tepat `count` (5, 10, atau 25) soal BARU
   * yang 100% berbeda dari seluruh soal sebelumnya.
   */
  async function generateFreshBatchFromAI(session: StudySession, count: QuizSize) {
    setRegeneratingQuiz(true);
    setRegenLabel(`Membuat ${count} soal baru (AI)...`);
    try {
      const existingTexts = [
        ...(session.quiz ?? []).map((q) => q.question),
        ...activeQuestions.map((q) => q.question),
      ];

      const res = await fetch(`/api/study-sessions/${session.id}/quiz`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          count,
          excludeQuestions: existingTexts,
        }),
      });
      const json = (await res.json()) as {
        data?: StudySession;
        freshQuestions?: QuizQuestion[];
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "Gagal membuat soal kuis baru.");

      const fresh = json.freshQuestions ?? [];
      await onRefresh();
      if (fresh.length > 0) {
        activateQuestionBatch(session.id, fresh.slice(0, count));
      }
      onNotify(`${fresh.length} soal baru (100% berbeda) siap dikerjakan!`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal membuat soal baru.", "error");
    } finally {
      setRegeneratingQuiz(false);
    }
  }

  /**
   * Mengambil `targetSize` soal yang BELUM PERNAH dikerjakan dari bank soal.
   * Jika sisa soal yang belum pernah dilihat kurang dari `targetSize`,
   * otomatis memanggil Gemini AI agar tidak ada soal yang berulang!
   */
  async function loadNextNonRepeatingQuestions(
    session: StudySession,
    targetSize: QuizSize,
    forceFreshAI = false
  ) {
    if (forceFreshAI) {
      await generateFreshBatchFromAI(session, targetSize);
      return;
    }

    const bank = session.quiz ?? [];
    const seenSet = new Set(loadSeenIds(session.id));
    const unseen = shuffleArray(bank.filter((q) => !seenSet.has(q.id)));

    if (unseen.length >= targetSize) {
      const picked = unseen.slice(0, targetSize);
      activateQuestionBatch(session.id, picked);
      onNotify(`Menampilkan ${picked.length} soal baru yang belum pernah kamu kerjakan!`);
      return;
    }

    // Soal baru di bank sudah habis (atau kurang untuk mode 10/25) -> otomatis buat soal baru via AI!
    await generateFreshBatchFromAI(session, targetSize);
  }

  function toggleSession(session: StudySession) {
    if (expandedSessionId === session.id) {
      setExpandedSessionId(null);
      return;
    }
    setExpandedSessionId(session.id);
    setMode("summary");
    setCardIndex(0);
    setIsFlipped(false);
    setOnlyUnmastered(false);
    setQuizSize(5);

    // Saat membuka materi, siapkan 5 soal yang belum pernah dilihat (jika ada di bank)
    const bank = session.quiz ?? [];
    const seenSet = new Set(loadSeenIds(session.id));
    const unseen = shuffleArray(bank.filter((q) => !seenSet.has(q.id)));
    if (unseen.length >= 5) {
      activateQuestionBatch(session.id, unseen.slice(0, 5));
    } else if (bank.length > 0) {
      // Tampilkan dulu yang ada (unseen diprioritaskan), lalu tombol Ganti Soal akan otomatis generate baru
      const initial = [...unseen, ...shuffleArray(bank.filter((q) => seenSet.has(q.id)))].slice(
        0,
        Math.min(5, bank.length)
      );
      setActiveQuestions(initial);
      setSelectedAnswers({});
      setRoundNumber((r) => r + 1);
    } else {
      setActiveQuestions([]);
      setSelectedAnswers({});
    }
  }

  // Flashcard computations
  const deck = useMemo(() => {
    if (!activeSession) return [];
    const cards = activeSession.flashcards ?? [];
    return onlyUnmastered ? cards.filter((c) => !c.mastered) : cards;
  }, [activeSession, onlyUnmastered]);

  const currentCard: FlashcardItem | null =
    deck.length > 0 ? deck[Math.min(cardIndex, deck.length - 1)] : null;

  const masteredCount = useMemo(() => {
    if (!activeSession) return 0;
    return (activeSession.flashcards ?? []).filter((c) => c.mastered).length;
  }, [activeSession]);

  const displayedQuiz = activeQuestions;
  const answeredCount = displayedQuiz.reduce(
    (acc, q) => acc + (selectedAnswers[q.id] !== undefined ? 1 : 0),
    0
  );
  const correctCount = displayedQuiz.reduce(
    (acc, q) => acc + (selectedAnswers[q.id] === q.correctIndex ? 1 : 0),
    0
  );
  const isRoundComplete = displayedQuiz.length > 0 && answeredCount === displayedQuiz.length;
  const currentPercentage =
    displayedQuiz.length > 0 ? Math.round((correctCount / displayedQuiz.length) * 100) : 0;

  async function saveQuizAttempt(
    session: StudySession,
    score: number,
    total: number,
    roundKey: string
  ) {
    if (savingAttempt || savedRoundKey === roundKey) return;
    setSavedRoundKey(roundKey);
    setSavingAttempt(true);

    try {
      const percentage = total > 0 ? Math.round((score / total) * 100) : 0;
      const evalInfo = evaluateGrade(percentage);
      const newAttempt: QuizAttempt = {
        id: `att-${Date.now()}`,
        score,
        total,
        percentage,
        grade: evalInfo.grade,
        created_at: new Date().toISOString(),
      };
      const existing = Array.isArray(session.quiz_attempts) ? session.quiz_attempts : [];
      const updatedAttempts = [...existing, newAttempt].slice(-20);

      const res = await fetch(`/api/study-sessions/${session.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quiz_attempts: updatedAttempts }),
      });
      if (!res.ok) {
        const json = await res.json();
        throw new Error(json.error || "Gagal menyimpan nilai kuis.");
      }

      await onRefresh();
      onNotify(`Nilai kuis ${percentage}% (${evalInfo.shortLabel}) tersimpan ke progres belajar!`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal menyimpan penilaian kuis.", "error");
    } finally {
      setSavingAttempt(false);
    }
  }

  function handleSelectOption(session: StudySession, questionId: string, optionIndex: number) {
    if (selectedAnswers[questionId] !== undefined) return;
    const nextAnswers = { ...selectedAnswers, [questionId]: optionIndex };
    setSelectedAnswers(nextAnswers);

    const nextAnsweredCount = displayedQuiz.reduce(
      (acc, q) => acc + (nextAnswers[q.id] !== undefined ? 1 : 0),
      0
    );
    if (displayedQuiz.length > 0 && nextAnsweredCount === displayedQuiz.length) {
      const nextCorrect = displayedQuiz.reduce(
        (acc, q) => acc + (nextAnswers[q.id] === q.correctIndex ? 1 : 0),
        0
      );
      const roundKey = `${session.id}-r${roundNumber}`;
      void saveQuizAttempt(session, nextCorrect, displayedQuiz.length, roundKey);
    }
  }

  async function handleSwitchQuizSize(session: StudySession, newSize: QuizSize) {
    setQuizSize(newSize);
    await loadNextNonRepeatingQuestions(session, newSize, false);
  }

  async function handleSetMastery(cardId: string, mastered: boolean) {
    if (!activeSession) return;
    setSavingMastery(true);
    try {
      const updatedCards = (activeSession.flashcards ?? []).map((c) =>
        c.id === cardId ? { ...c, mastered } : c
      );

      const res = await fetch(`/api/study-sessions/${activeSession.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ flashcards: updatedCards }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menyimpan progres flashcard.");

      await onRefresh();
      setIsFlipped(false);
      if (cardIndex < deck.length - 1) {
        setCardIndex((prev) => prev + 1);
      } else {
        setCardIndex(0);
      }
      onNotify(mastered ? "Ditandai Sudah Hafal! Keren!" : "Masuk daftar ulangi lagi.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal menyimpan status.", "error");
    } finally {
      setSavingMastery(false);
    }
  }

  async function handleDeleteSession(session: StudySession) {
    const ok = window.confirm(`Hapus kartu belajar "${session.title}"?`);
    if (!ok) return;
    try {
      const res = await fetch(`/api/study-sessions/${session.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menghapus materi belajar.");
      if (expandedSessionId === session.id) {
        setExpandedSessionId(null);
      }
      await onRefresh();
      onNotify("Materi Study Buddy dihapus.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal menghapus materi.", "error");
    }
  }

  async function handleGenerateFromWeb(e: React.FormEvent) {
    e.preventDefault();
    if (!genText.trim() && !genFile) {
      onNotify("Masukkan teks materi atau pilih file PPTX / PDF / gambar.", "error");
      return;
    }

    if (genFile && genFile.name.toLowerCase().endsWith(".ppt")) {
      onNotify(
        "File .ppt lama perlu disimpan sebagai .pptx atau .pdf dulu agar bisa dibaca AI.",
        "error"
      );
      return;
    }

    setGenerating(true);
    try {
      let res: Response;

      if (genFile) {
        setGenStatusText("Mengunggah file...");
        const uploaded = await uploadFileToStorage(genFile, "study-temp");

        setGenStatusText("Gemini AI sedang menganalisis...");
        res = await fetch("/api/study-sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: genTitle.trim() || undefined,
            text: genText.trim() || undefined,
            storage_path: uploaded.path,
            file_name: genFile.name,
            mime_type: uploaded.mimeType,
          }),
        });
      } else {
        setGenStatusText("Gemini AI sedang menganalisis...");
        res = await fetch("/api/study-sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: genTitle.trim() || undefined,
            text: genText.trim(),
          }),
        });
      }

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memproses materi dengan Gemini AI.");

      setCreateOpen(false);
      setGenTitle("");
      setGenText("");
      setGenFile(null);
      await onRefresh();
      if (json.data?.id) {
        const created = json.data as StudySession;
        setExpandedSessionId(created.id);
        setMode("summary");
        setQuizSize(5);
        activateQuestionBatch(created.id, (created.quiz ?? []).slice(0, 5));
      }
      onNotify("Ringkasan, Flashcard, dan Mini Quiz siap dipelajari!");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal memproses materi.", "error");
    } finally {
      setGenerating(false);
      setGenStatusText("Memproses AI...");
    }
  }

  return (
    <div className="space-y-6">
      {/* ====================================================================
          HEADER STUDY BUDDY + BANNER TELEGRAM AI
         ==================================================================== */}
      <section className="rounded-3xl border border-sky-200/80 bg-white/90 backdrop-blur-md p-5 sm:p-7 shadow-sky-soft">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-700 bg-sky-50 border border-sky-200/80 px-3 py-1 rounded-full mb-2">
              <Cloud className="w-3.5 h-3.5 fill-sky-200 text-sky-600" />
              AI Study Buddy • Gemini Multimodal
            </div>
            <h2 className="font-display text-2xl font-bold text-slate-900">
              Ruang Belajar Interaktif
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Klik panah pada materi untuk membuka atau menutup Ringkasan, Flashcard 3D, dan Mini Quiz (5, 10, atau 25 soal anti-pengulangan).
            </p>
          </div>

          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-500 hover:from-sky-600 hover:to-blue-600 text-white font-semibold text-sm px-4 py-2.5 shadow-sm transition shrink-0"
          >
            <Plus className="w-4 h-4" />
            Upload PPT / Buat AI
          </button>
        </div>

        <div className="mt-4 rounded-2xl border border-sky-200/80 bg-sky-50/75 px-4 py-3 text-xs sm:text-sm text-sky-950 flex items-start gap-2.5">
          <Send className="w-4 h-4 text-sky-600 mt-0.5 shrink-0" />
          <div>
            <span className="font-semibold">Kirim via Bot Telegram:</span>{" "}
            langsung kirim <strong>file PPTX / PDF</strong>, <strong>foto papan tulis</strong>, atau{" "}
            <strong>teks panjang</strong> ke bot, lalu klik tombol{" "}
            <strong>🧠 Olah di Study Buddy AI</strong> atau <strong>✨ Keduanya</strong>!
          </div>
        </div>
      </section>

      {/* ====================================================================
          KOLEKSI MATERI (ACCORDION BUKA / TUTUP DENGAN TOMBOL PANAH)
         ==================================================================== */}
      {studySessions.length === 0 ? (
        <section className="rounded-3xl border border-dashed border-sky-300 bg-white/85 backdrop-blur-md p-10 text-center shadow-sky-soft">
          <Brain className="w-10 h-10 text-sky-500 mx-auto mb-3" />
          <h3 className="font-display text-xl font-bold text-slate-800">
            Belum ada materi Study Buddy
          </h3>
          <p className="text-sm text-slate-600 max-w-md mx-auto mt-1.5">
            Kirim file PPTX, PDF, foto papan tulis, atau teks ke Bot Telegram lalu klik{" "}
            <strong>🧠 Study Buddy AI</strong>, atau klik tombol{" "}
            <strong>Upload PPT / Buat AI</strong> di atas!
          </p>
        </section>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between px-1">
            <p className="text-xs font-bold uppercase tracking-wider text-sky-900">
              Koleksi Materi Belajar ({studySessions.length})
            </p>
            {expandedSessionId && (
              <button
                type="button"
                onClick={() => setExpandedSessionId(null)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900 bg-white/90 border border-sky-200 px-3 py-1.5 rounded-xl transition"
              >
                <ChevronUp className="w-3.5 h-3.5" />
                Tutup Materi
              </button>
            )}
          </div>

          {studySessions.map((session) => {
            const isOpen = session.id === expandedSessionId;
            const totalCards = session.flashcards?.length ?? 0;
            const doneCards = (session.flashcards ?? []).filter((c) => c.mastered).length;
            const totalSummary = session.summary?.length ?? 0;
            const totalQuizBank = session.quiz?.length ?? 0;
            const attempts = Array.isArray(session.quiz_attempts) ? session.quiz_attempts : [];
            const bestScore =
              attempts.length > 0 ? Math.max(...attempts.map((a) => a.percentage)) : null;
            const avgScore =
              attempts.length > 0
                ? Math.round(
                    attempts.reduce((sum, a) => sum + a.percentage, 0) / attempts.length
                  )
                : null;
            const latestAttempt = attempts.length > 0 ? attempts[attempts.length - 1] : null;
            const prevAttempt = attempts.length > 1 ? attempts[attempts.length - 2] : null;
            const trendDiff =
              latestAttempt && prevAttempt
                ? latestAttempt.percentage - prevAttempt.percentage
                : null;
            const { label: sourceLabel, Icon: SourceIcon } = getSourceBadge(session.source_type);

            return (
              <article
                key={session.id}
                className={`rounded-3xl border backdrop-blur-md transition-all shadow-sky-soft overflow-hidden ${
                  isOpen
                    ? "border-sky-300 bg-white/95"
                    : "border-sky-200/80 bg-white/90 hover:border-sky-300"
                }`}
              >
                {/* Header kartu (klik judul atau tombol panah untuk buka/tutup) */}
                <div
                  onClick={() => toggleSession(session)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleSession(session);
                    }
                  }}
                  className={`p-4 sm:p-5 flex items-center justify-between gap-3 cursor-pointer select-none transition ${
                    isOpen
                      ? "bg-gradient-to-r from-sky-50/90 via-blue-50/60 to-white border-b border-sky-100"
                      : "hover:bg-sky-50/40"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 font-bold px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-700">
                        <SourceIcon className="w-3.5 h-3.5" />
                        {sourceLabel}
                      </span>
                      <span className="text-slate-500">
                        {formatShortDate(session.created_at)}
                      </span>
                      <span className="text-slate-400">•</span>
                      <span className="font-semibold text-sky-700">
                        {totalSummary} poin • Hafal {doneCards}/{totalCards} • {totalQuizBank} bank soal
                      </span>
                      {bestScore !== null && (
                        <span
                          className={`inline-flex items-center gap-1 font-bold px-2.5 py-0.5 rounded-full border ${
                            evaluateGrade(bestScore).badgeClass
                          }`}
                        >
                          <BarChart3 className="w-3 h-3" />
                          Nilai terbaik: {bestScore}%
                        </span>
                      )}
                    </div>

                    <h3 className="font-display text-lg sm:text-xl font-bold text-slate-900 mt-1.5 leading-snug">
                      {session.title}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteSession(session);
                      }}
                      title="Hapus kartu belajar"
                      className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-label={isOpen ? "Tutup materi" : "Buka materi"}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSession(session);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-bold border transition ${
                        isOpen
                          ? "bg-sky-500 text-white border-sky-500 hover:bg-sky-600"
                          : "bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100"
                      }`}
                    >
                      <span className="hidden sm:inline">{isOpen ? "Tutup" : "Buka"}</span>
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Isi 3 mode belajar (hanya tampil saat dibuka!) */}
                {isOpen && (
                  <div className="p-5 sm:p-7">
                    {/* Switcher 3 Mode Interaktif */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-sky-100">
                      <div className="inline-flex rounded-2xl bg-sky-50 p-1 border border-sky-200/80">
                        {(
                          [
                            { id: "summary", label: "Ringkasan", icon: BookMarked },
                            { id: "flashcards", label: "Flashcard", icon: Layers },
                            { id: "quiz", label: "Mini Quiz", icon: HelpCircle },
                          ] as const
                        ).map((tab) => {
                          const Icon = tab.icon;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setMode(tab.id)}
                              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                                mode === tab.id
                                  ? "bg-white text-sky-700 shadow-sm"
                                  : "text-slate-600 hover:text-sky-700"
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                              {tab.label}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => setExpandedSessionId(null)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-sky-700 transition"
                      >
                        <ChevronUp className="w-4 h-4" />
                        Sembunyikan materi
                      </button>
                    </div>

                    {/* MODE 1: RINGKASAN INTI */}
                    {mode === "summary" && (
                      <div className="mt-6 space-y-3">
                        <h4 className="font-display font-bold text-slate-800 flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-sky-500" />
                          Poin-Poin Penting ({session.summary?.length ?? 0})
                        </h4>

                        {(session.summary ?? []).length === 0 ? (
                          <p className="text-sm text-slate-500">Belum ada ringkasan tersedia.</p>
                        ) : (
                          <div className="space-y-3">
                            {session.summary.map((point, idx) => (
                              <div
                                key={idx}
                                className="flex items-start gap-3.5 rounded-2xl border border-sky-100 bg-gradient-to-r from-sky-50/60 to-white p-4"
                              >
                                <span className="w-7 h-7 rounded-xl bg-sky-500 text-white font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                                  {idx + 1}
                                </span>
                                <p className="text-sm sm:text-base text-slate-700 leading-relaxed">
                                  {point}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* MODE 2: FLASHCARD INTERAKTIF */}
                    {mode === "flashcards" && (
                      <div className="mt-6 space-y-5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="text-sm text-slate-600">
                            Progres Hafalan:{" "}
                            <strong className="text-sky-700">
                              {masteredCount} / {session.flashcards?.length ?? 0} kartu
                            </strong>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setOnlyUnmastered((v) => !v);
                              setCardIndex(0);
                              setIsFlipped(false);
                            }}
                            className={`text-xs font-semibold px-3 py-1.5 rounded-xl border transition ${
                              onlyUnmastered
                                ? "bg-sky-500 text-white border-sky-500"
                                : "bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100"
                            }`}
                          >
                            {onlyUnmastered
                              ? "Menampilkan: Perlu Diulang"
                              : "Filter: Hanya Yang Belum Hafal"}
                          </button>
                        </div>

                        <div className="h-2 w-full rounded-full bg-sky-100 overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-sky-400 to-blue-500 transition-all duration-300"
                            style={{
                              width: `${
                                (session.flashcards?.length ?? 0) > 0
                                  ? Math.round(
                                      (masteredCount / session.flashcards.length) * 100
                                    )
                                  : 0
                              }%`,
                            }}
                          />
                        </div>

                        {!currentCard ? (
                          <div className="rounded-2xl border border-dashed border-sky-200 bg-sky-50/50 p-10 text-center">
                            <Award className="w-10 h-10 text-emerald-500 mx-auto mb-2" />
                            <p className="font-bold text-slate-800">
                              Semua flashcard sudah kamu hafal! 🎉
                            </p>
                            <button
                              type="button"
                              onClick={() => setOnlyUnmastered(false)}
                              className="mt-3 text-xs font-semibold text-sky-600 hover:underline"
                            >
                              Tampilkan semua kartu kembali
                            </button>
                          </div>
                        ) : (
                          <>
                            <div
                              onClick={() => setIsFlipped((f) => !f)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") setIsFlipped((f) => !f);
                              }}
                              className="flip-perspective w-full h-64 sm:h-72 cursor-pointer select-none"
                            >
                              <div
                                className={`flip-card-inner relative w-full h-full ${
                                  isFlipped ? "is-flipped" : ""
                                }`}
                              >
                                <div className="flip-card-face absolute inset-0 rounded-3xl border-2 border-sky-200 bg-gradient-to-br from-white via-sky-50/50 to-sky-100/70 p-6 sm:p-8 flex flex-col justify-between shadow-sm">
                                  <div className="flex items-center justify-between text-xs font-bold text-sky-600">
                                    <span>
                                      PERTANYAAN ({Math.min(cardIndex + 1, deck.length)} /{" "}
                                      {deck.length})
                                    </span>
                                    {currentCard.mastered && (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                                        <Check className="w-3.5 h-3.5" />
                                        Sudah Hafal
                                      </span>
                                    )}
                                  </div>

                                  <p className="font-display text-lg sm:text-xl font-bold text-slate-900 text-center leading-relaxed">
                                    {currentCard.front}
                                  </p>

                                  <p className="text-center text-xs text-sky-600/80 flex items-center justify-center gap-1.5">
                                    <RotateCw className="w-3.5 h-3.5" />
                                    Klik kartu untuk membalik dan melihat jawaban
                                  </p>
                                </div>

                                <div className="flip-card-face flip-card-back absolute inset-0 rounded-3xl border-2 border-blue-400 bg-gradient-to-br from-sky-600 to-blue-600 text-white p-6 sm:p-8 flex flex-col justify-between shadow-md">
                                  <div className="flex items-center justify-between text-xs font-bold text-sky-100">
                                    <span>JAWABAN</span>
                                    <span>
                                      Kartu {Math.min(cardIndex + 1, deck.length)} / {deck.length}
                                    </span>
                                  </div>

                                  <p className="text-base sm:text-lg font-medium text-center leading-relaxed">
                                    {currentCard.back}
                                  </p>

                                  <p className="text-center text-xs text-sky-100/90">
                                    Klik lagi untuk kembali ke pertanyaan
                                  </p>
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsFlipped(false);
                                    setCardIndex((prev) => (prev - 1 + deck.length) % deck.length);
                                  }}
                                  className="p-2.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 text-sky-700"
                                  title="Kartu sebelumnya"
                                >
                                  <ChevronLeft className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsFlipped(false);
                                    setCardIndex((prev) => (prev + 1) % deck.length);
                                  }}
                                  className="p-2.5 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 text-sky-700"
                                  title="Kartu berikutnya"
                                >
                                  <ChevronRight className="w-4 h-4" />
                                </button>
                              </div>

                              <div className="flex items-center gap-2.5 w-full sm:w-auto">
                                <button
                                  type="button"
                                  disabled={savingMastery}
                                  onClick={() => handleSetMastery(currentCard.id, false)}
                                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-sm font-semibold transition"
                                >
                                  <RotateCw className="w-4 h-4" />
                                  Ulangi
                                </button>
                                <button
                                  type="button"
                                  disabled={savingMastery}
                                  onClick={() => handleSetMastery(currentCard.id, true)}
                                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-semibold transition"
                                >
                                  <CheckCircle2 className="w-4 h-4" />
                                  Sudah Hafal
                                </button>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {/* MODE 3: MINI QUIZ (5 / 10 / 25 SOAL + ANTI-PENGULANGAN + PENILAIAN) */}
                    {mode === "quiz" && (
                      <div className="mt-6 space-y-5">
                        {/* Kontrol Jumlah Soal (5 / 10 / 25) + Tombol Ganti Soal Anti-Pengulangan */}
                        <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold uppercase tracking-wider text-sky-800 mr-1">
                              Jumlah Soal:
                            </span>
                            <div className="inline-flex rounded-xl bg-white p-1 border border-sky-200">
                              {QUIZ_SIZES.map((sz) => (
                                <button
                                  key={sz}
                                  type="button"
                                  disabled={regeneratingQuiz}
                                  onClick={() => void handleSwitchQuizSize(session, sz)}
                                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                                    quizSize === sz
                                      ? "bg-sky-500 text-white shadow-sm"
                                      : "text-slate-600 hover:text-sky-700"
                                  }`}
                                >
                                  {sz} Soal
                                </button>
                              ))}
                            </div>
                            <span className="text-xs text-slate-500">
                              (Bank: {totalQuizBank} soal)
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={regeneratingQuiz}
                              onClick={() =>
                                void loadNextNonRepeatingQuestions(session, quizSize, false)
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-sky-300 hover:bg-sky-100 disabled:opacity-50 text-sky-800 text-xs font-bold px-3.5 py-2 transition"
                            >
                              {regeneratingQuiz ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Shuffle className="w-3.5 h-3.5" />
                              )}
                              Ganti Soal (Tanpa Ulang)
                            </button>

                            <button
                              type="button"
                              disabled={regeneratingQuiz}
                              onClick={() =>
                                void loadNextNonRepeatingQuestions(session, quizSize, true)
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-500 hover:from-sky-600 hover:to-blue-600 disabled:opacity-50 text-white text-xs font-bold px-3.5 py-2 shadow-sm transition"
                            >
                              {regeneratingQuiz ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  {regenLabel}
                                </>
                              ) : (
                                <>
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  Buat {quizSize} Soal Baru (AI)
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Loading indicator saat AI sedang membuat soal baru (5 / 10 / 25 soal) */}
                        {regeneratingQuiz && (
                          <div className="rounded-2xl border border-sky-200 bg-sky-50 p-5 flex items-center gap-3 text-sky-900">
                            <Loader2 className="w-5 h-5 animate-spin text-sky-600 shrink-0" />
                            <div className="text-xs sm:text-sm">
                              <p className="font-bold">{regenLabel}</p>
                              <p className="text-sky-700/80">
                                Gemini AI sedang menyusun soal-soal baru yang berbeda dari seluruh soal sebelumnya...
                              </p>
                            </div>
                          </div>
                        )}

                        {/* Panel Penilaian & Perkembangan Belajar */}
                        {attempts.length > 0 && (
                          <div className="rounded-2xl border border-sky-200/90 bg-gradient-to-br from-white via-sky-50/40 to-blue-50/50 p-4 sm:p-5 space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <BarChart3 className="w-4 h-4 text-sky-600" />
                                <h4 className="font-display font-bold text-slate-900 text-sm sm:text-base">
                                  Perkembangan Nilai Belajarmu
                                </h4>
                              </div>

                              {trendDiff !== null && (
                                <span
                                  className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full ${
                                    trendDiff > 0
                                      ? "bg-emerald-100 text-emerald-800"
                                      : trendDiff < 0
                                      ? "bg-rose-100 text-rose-800"
                                      : "bg-sky-100 text-sky-800"
                                  }`}
                                >
                                  {trendDiff > 0 ? (
                                    <>
                                      <TrendingUp className="w-3.5 h-3.5" />
                                      Meningkat +{trendDiff}% dari sebelumnya
                                    </>
                                  ) : trendDiff < 0 ? (
                                    <>
                                      <TrendingDown className="w-3.5 h-3.5" />
                                      Turun {trendDiff}% dari sebelumnya
                                    </>
                                  ) : (
                                    <>
                                      <Minus className="w-3.5 h-3.5" />
                                      Stabil dibanding sebelumnya
                                    </>
                                  )}
                                </span>
                              )}
                            </div>

                            {/* 3 Metrik Ringkas */}
                            <div className="grid grid-cols-3 gap-2.5">
                              <div className="rounded-xl bg-white border border-sky-100 p-3 text-center">
                                <p className="text-[11px] font-semibold text-slate-500">
                                  Total Latihan
                                </p>
                                <p className="font-display text-lg font-bold text-slate-900">
                                  {attempts.length}x
                                </p>
                              </div>
                              <div className="rounded-xl bg-white border border-sky-100 p-3 text-center">
                                <p className="text-[11px] font-semibold text-slate-500">
                                  Skor Terbaik
                                </p>
                                <p className="font-display text-lg font-bold text-emerald-600">
                                  {bestScore}%
                                </p>
                              </div>
                              <div className="rounded-xl bg-white border border-sky-100 p-3 text-center">
                                <p className="text-[11px] font-semibold text-slate-500">
                                  Rata-rata
                                </p>
                                <p className="font-display text-lg font-bold text-sky-600">
                                  {avgScore}%
                                </p>
                              </div>
                            </div>

                            {/* Grafik Batang Mini Perkembangan */}
                            <div>
                              <p className="text-[11px] font-semibold text-slate-500 mb-2">
                                Tren Nilai Percobaan Terakhir:
                              </p>
                              <div className="flex items-end gap-2 h-24 rounded-xl bg-white border border-sky-100 p-3">
                                {attempts.slice(-8).map((att, idx) => {
                                  const evalMeta = evaluateGrade(att.percentage);
                                  const attemptNum =
                                    attempts.length > 8
                                      ? attempts.length - 8 + idx + 1
                                      : idx + 1;
                                  return (
                                    <div
                                      key={att.id}
                                      title={`#${attemptNum}: ${att.score}/${att.total} (${att.percentage}%) - ${att.grade}`}
                                      className="flex-1 flex flex-col items-center justify-end h-full gap-1"
                                    >
                                      <span className="text-[10px] font-bold text-slate-600">
                                        {att.percentage}%
                                      </span>
                                      <div className="w-full max-w-[34px] flex-1 flex items-end">
                                        <div
                                          className={`w-full rounded-t-lg transition-all ${evalMeta.barClass}`}
                                          style={{
                                            height: `${Math.max(12, att.percentage)}%`,
                                          }}
                                        />
                                      </div>
                                      <span className="text-[10px] text-slate-400">
                                        #{attemptNum}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Live Score & Evaluasi Ronde Saat Ini */}
                        <div
                          className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                            isRoundComplete
                              ? "border-sky-300 bg-gradient-to-r from-sky-50 via-white to-blue-50"
                              : "border-sky-200 bg-white"
                          }`}
                        >
                          <div>
                            <p className="text-xs font-bold uppercase tracking-wider text-sky-700">
                              Skor Sesi Ini ({answeredCount}/{displayedQuiz.length} terjawab)
                            </p>
                            <div className="flex flex-wrap items-center gap-2 mt-0.5">
                              <p className="font-display text-xl font-bold text-slate-900">
                                {correctCount} / {displayedQuiz.length} Benar ({currentPercentage}%)
                              </p>
                              {isRoundComplete && (
                                <span
                                  className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${
                                    evaluateGrade(currentPercentage).badgeClass
                                  }`}
                                >
                                  {evaluateGrade(currentPercentage).grade}
                                </span>
                              )}
                            </div>
                            {isRoundComplete && (
                              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                                {evaluateGrade(currentPercentage).feedback}
                              </p>
                            )}
                          </div>

                          {answeredCount > 0 && (
                            <button
                              type="button"
                              disabled={regeneratingQuiz}
                              onClick={() =>
                                void loadNextNonRepeatingQuestions(session, quizSize, false)
                              }
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-600 disabled:opacity-50 text-white text-xs font-bold px-4 py-2.5 transition shrink-0"
                            >
                              <Shuffle className="w-3.5 h-3.5" />
                              {isRoundComplete
                                ? `Latihan Lagi (${quizSize} Soal Baru)`
                                : "Ganti Soal Baru"}
                            </button>
                          )}
                        </div>

                        {/* Daftar Soal Pilihan Ganda */}
                        {displayedQuiz.length === 0 ? (
                          <p className="text-sm text-slate-500">
                            Belum ada soal kuis untuk materi ini. Klik{" "}
                            <strong>Buat {quizSize} Soal Baru (AI)</strong>.
                          </p>
                        ) : (
                          <div className="space-y-4">
                            {displayedQuiz.map((q, qIdx) => {
                              const chosen = selectedAnswers[q.id];
                              const isAnswered = chosen !== undefined;
                              const isCorrect = chosen === q.correctIndex;

                              return (
                                <div
                                  key={q.id}
                                  className="rounded-2xl border border-sky-100 bg-white p-5 space-y-3.5 shadow-sm"
                                >
                                  <p className="font-bold text-slate-900 text-sm sm:text-base leading-relaxed whitespace-pre-line">
                                    {qIdx + 1}. {q.question}
                                  </p>

                                  <div className="grid grid-cols-1 gap-2">
                                    {q.options.map((opt, optIdx) => {
                                      const letter = String.fromCharCode(65 + optIdx);
                                      let optionStyle =
                                        "border-slate-200 bg-white hover:border-sky-400 hover:bg-sky-50/50 text-slate-700";

                                      if (isAnswered) {
                                        if (optIdx === q.correctIndex) {
                                          optionStyle =
                                            "border-emerald-400 bg-emerald-50 text-emerald-900 font-semibold";
                                        } else if (optIdx === chosen && !isCorrect) {
                                          optionStyle =
                                            "border-rose-400 bg-rose-50 text-rose-900";
                                        } else {
                                          optionStyle =
                                            "border-slate-100 bg-slate-50/60 text-slate-400";
                                        }
                                      }

                                      return (
                                        <button
                                          key={optIdx}
                                          type="button"
                                          disabled={isAnswered}
                                          onClick={() =>
                                            handleSelectOption(session, q.id, optIdx)
                                          }
                                          className={`w-full text-left rounded-xl border px-3.5 py-2.5 text-sm flex items-center justify-between gap-2 transition ${optionStyle}`}
                                        >
                                          <span>
                                            <strong className="mr-2">{letter}.</strong>
                                            {opt}
                                          </span>
                                          {isAnswered && optIdx === q.correctIndex && (
                                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                          )}
                                          {isAnswered && optIdx === chosen && !isCorrect && (
                                            <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                                          )}
                                        </button>
                                      );
                                    })}
                                  </div>

                                  {isAnswered && (
                                    <div
                                      className={`rounded-xl p-3.5 text-xs sm:text-sm leading-relaxed ${
                                        isCorrect
                                          ? "bg-emerald-50 border border-emerald-200 text-emerald-900"
                                          : "bg-sky-50 border border-sky-200 text-slate-800"
                                      }`}
                                    >
                                      <p className="font-bold mb-1">
                                        {isCorrect
                                          ? "✅ Jawaban Tepat!"
                                          : "💡 Penjelasan Jawaban Benar:"}
                                      </p>
                                      <p>{q.explanation}</p>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* ====================================================================
          MODAL BUAT MATERI STUDY BUDDY (PPTX / PDF / GAMBAR / TEKS)
         ==================================================================== */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white border border-sky-200 p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-display text-xl font-bold text-slate-900">
                  Olah Materi dengan Gemini AI
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Unggah file <strong>PowerPoint (.pptx)</strong>, <strong>PDF</strong>, foto papan tulis, atau paste teks panjang.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-sky-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleGenerateFromWeb} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Judul / Topik (Opsional)
                </label>
                <input
                  type="text"
                  placeholder="Otomatis dari nama file PPT/PDF jika dikosongkan"
                  value={genTitle}
                  onChange={(e) => setGenTitle(e.target.value)}
                  className="w-full rounded-xl border border-sky-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Upload Slide PPTX / PDF / Foto Papan Tulis (Opsional)
                </label>
                <label className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-sky-300 bg-sky-50/50 hover:bg-sky-50 p-4 cursor-pointer text-center transition">
                  <Upload className="w-5 h-5 text-sky-600" />
                  <span className="text-sm text-sky-800 font-semibold">
                    {genFile ? genFile.name : "Pilih file .pptx, .pdf, atau gambar"}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Mendukung PowerPoint (.pptx), PDF slide, JPG, PNG, WebP
                  </span>
                  <input
                    type="file"
                    accept=".pptx,.pdf,image/*"
                    className="hidden"
                    onChange={(e) => setGenFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                {genFile && (
                  <button
                    type="button"
                    onClick={() => setGenFile(null)}
                    className="mt-1.5 text-xs text-rose-600 hover:underline"
                  >
                    Hapus file terpilih
                  </button>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Teks Materi / Catatan Tambahan (Opsional jika sudah upload file)
                </label>
                <textarea
                  rows={4}
                  placeholder="Copy-paste materi kuliah atau fokus pertanyaan yang ingin ditekankan..."
                  value={genText}
                  onChange={(e) => setGenText(e.target.value)}
                  className="w-full rounded-xl border border-sky-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={generating}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-semibold text-white bg-sky-500 hover:bg-sky-600 disabled:opacity-60"
                >
                  {generating ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {genStatusText}
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      Generate Study Pack
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
