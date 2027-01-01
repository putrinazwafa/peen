"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Archive,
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
  Clock,
  Cloud,
  FileImage,
  FileText,
  HelpCircle,
  Layers,
  Loader2,
  MessageCircle,
  Minus,
  Pause,
  Play,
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
import StudyTutorPanel from "@/components/StudyTutorPanel";
import { formatShortDate } from "@/lib/date";
import { uploadFileToStorage } from "@/lib/upload";
import type { FlashcardItem, QuizAttempt, QuizQuestion, Semester, StudySession } from "@/types";

interface StudyBuddyTabProps {
  studySessions: StudySession[];
  semesters: Semester[];
  activeSemester: Semester | null;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, type?: "success" | "error") => void;
}

type StudyMode = "summary" | "flashcards" | "quiz" | "tutor";
type QuizSize = 5 | 10 | 25;
type QuizPlayStyle = "practice" | "exam";
type ExamState = "setup" | "running" | "finished";

const QUIZ_SIZES: QuizSize[] = [5, 10, 25];
const TIMER_PRESETS = [5, 10, 15, 20, 30];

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

function normalizeQuestionText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function formatTimerMMSS(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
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
      feedback: "Mulai paham, coba latih Flashcard atau Bank Soal Salah lalu ulangi lagi.",
      badgeClass: "bg-amber-100 text-amber-800 border-amber-200",
      barClass: "bg-amber-400",
    };
  }
  return {
    grade: "Masih Kurang (D)",
    shortLabel: "Masih Kurang",
    feedback: "Yuk baca kembali Ringkasan Inti, tanya Tutor AI, dan latih Bank Soal Salah!",
    badgeClass: "bg-rose-100 text-rose-800 border-rose-200",
    barClass: "bg-rose-500",
  };
}

export default function StudyBuddyTab({
  studySessions,
  semesters,
  activeSemester,
  onRefresh,
  onNotify,
}: StudyBuddyTabProps) {
  const [semesterFilter, setSemesterFilter] = useState<string>("all");
  const filteredSessions = useMemo(() => {
    if (semesterFilter === "all") return studySessions;
    return studySessions.filter((s) => !s.semester_id || s.semester_id === semesterFilter);
  }, [studySessions, semesterFilter]);

  // Accordion: null = semua materi tertutup rapi
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [mode, setMode] = useState<StudyMode>("summary");

  // Flashcard state
  const [cardIndex, setCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [onlyUnmastered, setOnlyUnmastered] = useState(false);
  const [savingMastery, setSavingMastery] = useState(false);

  // Quiz state (5 / 10 / 25 soal + Error Bank + Exam Simulation Timer)
  const [quizSize, setQuizSize] = useState<QuizSize>(5);
  const [quizPlayStyle, setQuizPlayStyle] = useState<QuizPlayStyle>("practice");
  const [reviewingWrongOnly, setReviewingWrongOnly] = useState(false);
  const [activeQuestions, setActiveQuestions] = useState<QuizQuestion[]>([]);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [roundNumber, setRoundNumber] = useState(1);
  const [savedRoundKey, setSavedRoundKey] = useState<string>("");
  const [savingAttempt, setSavingAttempt] = useState(false);
  const [regeneratingQuiz, setRegeneratingQuiz] = useState(false);
  const [regenLabel, setRegenLabel] = useState("Membuat soal baru...");

  // Exam timer state (durasi bebas dipilih user!)
  const [examMinutes, setExamMinutes] = useState<number>(10);
  const [examState, setExamState] = useState<ExamState>("setup");
  const [examPaused, setExamPaused] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(600);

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

  // Countdown tick untuk Mode Ujian
  useEffect(() => {
    if (quizPlayStyle !== "exam" || examState !== "running" || examPaused) {
      return;
    }
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [quizPlayStyle, examState, examPaused]);

  function activateQuestionBatch(sessionId: string, batch: QuizQuestion[], markSeen = true) {
    setActiveQuestions(batch);
    setSelectedAnswers({});
    setRoundNumber((r) => r + 1);
    if (quizPlayStyle === "exam") {
      setExamState("setup");
      setExamPaused(false);
    }
    if (markSeen) {
      const prevSeen = loadSeenIds(sessionId);
      persistSeenIds(sessionId, [...prevSeen, ...batch.map((q) => q.id)]);
    }
  }

  /**
   * Simpan perubahan Bank Soal Salah (tambah yang salah, hapus yang berhasil dijawab benar)
   */
  const syncWrongQuestions = useCallback(
    async (
      session: StudySession,
      toAdd: QuizQuestion[],
      toRemove: QuizQuestion[],
      notifyMastered = false
    ) => {
      const currentWrong = Array.isArray(session.wrong_questions)
        ? session.wrong_questions
        : [];
      const removeKeys = new Set(toRemove.map((q) => normalizeQuestionText(q.question)));

      const nextList: QuizQuestion[] = [];
      const seenKeys = new Set<string>();
      let removedCount = 0;

      for (const q of currentWrong) {
        const key = normalizeQuestionText(q.question);
        if (removeKeys.has(key)) {
          removedCount++;
          continue;
        }
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          nextList.push(q);
        }
      }

      let addedCount = 0;
      for (const q of toAdd) {
        const key = normalizeQuestionText(q.question);
        if (key && !seenKeys.has(key)) {
          seenKeys.add(key);
          nextList.push(q);
          addedCount++;
        }
      }

      if (addedCount === 0 && removedCount === 0) return;

      try {
        await fetch(`/api/study-sessions/${session.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ wrong_questions: nextList.slice(-40) }),
        });
        await onRefresh();
        if (notifyMastered && removedCount > 0) {
          onNotify(
            `Mantap! ${removedCount} soal salah sudah kamu kuasai & dihapus dari Bank Soal Salah!`
          );
        }
      } catch {
        // Jangan ganggu alur kuis jika sync latar belakang gagal
      }
    },
    [onNotify, onRefresh]
  );

  const saveQuizAttempt = useCallback(
    async (session: StudySession, score: number, total: number, roundKey: string) => {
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
        onNotify(`Nilai ${percentage}% (${evalInfo.shortLabel}) tersimpan ke progres belajar!`);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : "Gagal menyimpan penilaian kuis.", "error");
      } finally {
        setSavingAttempt(false);
      }
    },
    [onNotify, onRefresh, savedRoundKey, savingAttempt]
  );

  const finalizeExam = useCallback(
    async (session: StudySession, timedOut = false) => {
      if (examState === "finished") return;
      setExamState("finished");
      setExamPaused(false);

      const total = activeQuestions.length;
      if (total === 0) return;

      let correct = 0;
      const wrongOnes: QuizQuestion[] = [];
      const correctOnes: QuizQuestion[] = [];

      for (const q of activeQuestions) {
        const chosen = selectedAnswers[q.id];
        if (chosen === q.correctIndex) {
          correct++;
          correctOnes.push(q);
        } else {
          wrongOnes.push(q);
        }
      }

      if (timedOut) {
        onNotify("Waktu ujian habis! Jawaban otomatis dikumpulkan & dinilai.");
      }

      const roundKey = `${session.id}-exam-r${roundNumber}`;
      await saveQuizAttempt(session, correct, total, roundKey);
      await syncWrongQuestions(session, wrongOnes, correctOnes, false);
    },
    [activeQuestions, examState, onNotify, roundNumber, saveQuizAttempt, selectedAnswers, syncWrongQuestions]
  );

  // Auto-submit ketika timer ujian mencapai 00:00
  useEffect(() => {
    if (
      quizPlayStyle === "exam" &&
      examState === "running" &&
      secondsLeft === 0 &&
      activeSession
    ) {
      void finalizeExam(activeSession, true);
    }
  }, [activeSession, examState, finalizeExam, quizPlayStyle, secondsLeft]);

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
        setReviewingWrongOnly(false);
        activateQuestionBatch(session.id, fresh.slice(0, count), true);
      }
      onNotify(`${fresh.length} soal baru (100% berbeda) siap dikerjakan!`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal membuat soal baru.", "error");
    } finally {
      setRegeneratingQuiz(false);
    }
  }

  async function loadNextNonRepeatingQuestions(
    session: StudySession,
    targetSize: QuizSize,
    forceFreshAI = false
  ) {
    setReviewingWrongOnly(false);
    if (forceFreshAI) {
      await generateFreshBatchFromAI(session, targetSize);
      return;
    }

    const bank = session.quiz ?? [];
    const seenSet = new Set(loadSeenIds(session.id));
    const unseen = shuffleArray(bank.filter((q) => !seenSet.has(q.id)));

    if (unseen.length >= targetSize) {
      const picked = unseen.slice(0, targetSize);
      activateQuestionBatch(session.id, picked, true);
      onNotify(`Menampilkan ${picked.length} soal baru yang belum pernah kamu kerjakan!`);
      return;
    }

    await generateFreshBatchFromAI(session, targetSize);
  }

  function startWrongQuestionsReview(session: StudySession) {
    const wrongBank = Array.isArray(session.wrong_questions) ? session.wrong_questions : [];
    if (wrongBank.length === 0) {
      onNotify("Belum ada soal salah — semua soal sudah aman!");
      return;
    }
    setReviewingWrongOnly(true);
    setQuizPlayStyle("practice");
    setExamState("setup");
    setExamPaused(false);
    activateQuestionBatch(session.id, shuffleArray(wrongBank), false);
    onNotify(`Mode Bank Soal Salah: ${wrongBank.length} soal siap kamu perbaiki!`);
  }

  function toggleSession(session: StudySession) {
    if (expandedSessionId === session.id) {
      setExpandedSessionId(null);
      setExamState("setup");
      setExamPaused(false);
      return;
    }
    setExpandedSessionId(session.id);
    setMode("summary");
    setCardIndex(0);
    setIsFlipped(false);
    setOnlyUnmastered(false);
    setQuizSize(5);
    setQuizPlayStyle("practice");
    setReviewingWrongOnly(false);
    setExamState("setup");
    setExamPaused(false);

    const bank = session.quiz ?? [];
    const seenSet = new Set(loadSeenIds(session.id));
    const unseen = shuffleArray(bank.filter((q) => !seenSet.has(q.id)));
    if (unseen.length >= 5) {
      activateQuestionBatch(session.id, unseen.slice(0, 5), true);
    } else if (bank.length > 0) {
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
  const isPracticeComplete =
    quizPlayStyle === "practice" &&
    displayedQuiz.length > 0 &&
    answeredCount === displayedQuiz.length;
  const isExamFinished = quizPlayStyle === "exam" && examState === "finished";
  const showFinalScore = isPracticeComplete || isExamFinished;
  const currentPercentage =
    displayedQuiz.length > 0 ? Math.round((correctCount / displayedQuiz.length) * 100) : 0;

  function handleSelectOption(session: StudySession, q: QuizQuestion, optionIndex: number) {
    // Di Mode Ujian: user boleh ganti jawaban bebas selama ujian masih berjalan (tidak langsung dibocorkan)
    if (quizPlayStyle === "exam") {
      if (examState !== "running") return;
      setSelectedAnswers((prev) => ({ ...prev, [q.id]: optionIndex }));
      return;
    }

    // Di Mode Latihan: jawaban langsung dikunci, langsung tampilkan benar/salah + pembahasan + update Bank Soal Salah
    if (selectedAnswers[q.id] !== undefined) return;
    const nextAnswers = { ...selectedAnswers, [q.id]: optionIndex };
    setSelectedAnswers(nextAnswers);

    const isRight = optionIndex === q.correctIndex;
    if (isRight) {
      void syncWrongQuestions(session, [], [q], reviewingWrongOnly);
    } else {
      void syncWrongQuestions(session, [q], [], false);
    }

    const nextAnsweredCount = displayedQuiz.reduce(
      (acc, item) => acc + (nextAnswers[item.id] !== undefined ? 1 : 0),
      0
    );
    if (displayedQuiz.length > 0 && nextAnsweredCount === displayedQuiz.length) {
      const nextCorrect = displayedQuiz.reduce(
        (acc, item) => acc + (nextAnswers[item.id] === item.correctIndex ? 1 : 0),
        0
      );
      const roundKey = `${session.id}-r${roundNumber}`;
      void saveQuizAttempt(session, nextCorrect, displayedQuiz.length, roundKey);
    }
  }

  function handleStartExam() {
    const safeMinutes = Math.min(120, Math.max(1, Number(examMinutes) || 10));
    setExamMinutes(safeMinutes);
    setSecondsLeft(safeMinutes * 60);
    setSelectedAnswers({});
    setRoundNumber((r) => r + 1);
    setExamPaused(false);
    setExamState("running");
  }

  async function handleSwitchQuizSize(session: StudySession, newSize: QuizSize) {
    setQuizSize(newSize);
    await loadNextNonRepeatingQuestions(session, newSize, false);
  }

  function handleSwitchPlayStyle(nextStyle: QuizPlayStyle) {
    setQuizPlayStyle(nextStyle);
    setSelectedAnswers({});
    setExamState("setup");
    setExamPaused(false);
    if (nextStyle === "exam") {
      setReviewingWrongOnly(false);
    }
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
        activateQuestionBatch(created.id, (created.quiz ?? []).slice(0, 5), true);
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
              Ringkasan, Flashcard 3D, Mini Quiz (Mode Latihan / Mode Ujian + Timer + Bank Soal Salah), dan Tanya Tutor AI per materi.
            </p>
            {semesters.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                <button
                  type="button"
                  onClick={() => setSemesterFilter("all")}
                  className={`px-3 py-1 rounded-full text-xs font-bold border transition ${
                    semesterFilter === "all"
                      ? "bg-sky-600 text-white border-sky-600 shadow-sm"
                      : "bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100"
                  }`}
                >
                  Semua ({studySessions.length})
                </button>
                {semesters.map((sem) => (
                  <button
                    key={sem.id}
                    type="button"
                    onClick={() => setSemesterFilter(sem.id)}
                    className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold border transition ${
                      semesterFilter === sem.id
                        ? "bg-sky-600 text-white border-sky-600 shadow-sm"
                        : "bg-white text-sky-700 border-sky-200 hover:bg-sky-50"
                    }`}
                  >
                    <Archive className="w-3 h-3" />
                    {sem.name}
                    {sem.id === activeSemester?.id ? " (Aktif)" : " (Arsip)"}
                  </button>
                ))}
              </div>
            )}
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
      {filteredSessions.length === 0 ? (
        <section className="rounded-3xl border border-dashed border-sky-300 bg-white/85 backdrop-blur-md p-10 text-center shadow-sky-soft">
          <Brain className="w-10 h-10 text-sky-500 mx-auto mb-3" />
          <h3 className="font-display text-xl font-bold text-slate-800">
            Belum ada materi Study Buddy di filter ini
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
              Koleksi Materi Belajar ({filteredSessions.length})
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

          {filteredSessions.map((session) => {
            const isOpen = session.id === expandedSessionId;
            const totalCards = session.flashcards?.length ?? 0;
            const doneCards = (session.flashcards ?? []).filter((c) => c.mastered).length;
            const totalSummary = session.summary?.length ?? 0;
            const totalQuizBank = session.quiz?.length ?? 0;
            const wrongList = Array.isArray(session.wrong_questions)
              ? session.wrong_questions
              : [];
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
                      {wrongList.length > 0 && (
                        <span className="inline-flex items-center gap-1 font-bold px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                          <AlertCircle className="w-3 h-3" />
                          {wrongList.length} soal perlu diulang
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

                {/* Isi 4 mode belajar (hanya tampil saat dibuka!) */}
                {isOpen && (
                  <div className="p-5 sm:p-7">
                    {/* Switcher 4 Mode Interaktif */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-sky-100">
                      <div className="inline-flex flex-wrap rounded-2xl bg-sky-50 p-1 border border-sky-200/80 gap-1">
                        {(
                          [
                            { id: "summary", label: "Ringkasan", icon: BookMarked },
                            { id: "flashcards", label: "Flashcard", icon: Layers },
                            { id: "quiz", label: "Mini Quiz", icon: HelpCircle },
                            { id: "tutor", label: "Tanya Tutor", icon: MessageCircle },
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

                    {/* MODE 3: MINI QUIZ (LATIHAN / UJIAN + TIMER + BANK SOAL SALAH) */}
                    {mode === "quiz" && (
                      <div className="mt-6 space-y-5">
                        {/* Baris 1: Switch Mode Latihan vs Mode Ujian + Bank Soal Salah */}
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="inline-flex rounded-2xl bg-sky-50 p-1 border border-sky-200">
                            <button
                              type="button"
                              disabled={regeneratingQuiz}
                              onClick={() => handleSwitchPlayStyle("practice")}
                              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                                quizPlayStyle === "practice" && !reviewingWrongOnly
                                  ? "bg-white text-sky-700 shadow-sm"
                                  : "text-slate-600 hover:text-sky-700"
                              }`}
                            >
                              📝 Mode Latihan
                            </button>
                            <button
                              type="button"
                              disabled={regeneratingQuiz}
                              onClick={() => handleSwitchPlayStyle("exam")}
                              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                                quizPlayStyle === "exam"
                                  ? "bg-gradient-to-r from-sky-500 to-blue-500 text-white shadow-sm"
                                  : "text-slate-600 hover:text-sky-700"
                              }`}
                            >
                              <Clock className="w-3.5 h-3.5" />
                              Mode Ujian (Timer)
                            </button>
                          </div>

                          {/* Tombol Bank Soal Salah */}
                          {reviewingWrongOnly ? (
                            <button
                              type="button"
                              onClick={() =>
                                void loadNextNonRepeatingQuestions(session, quizSize, false)
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-sky-300 hover:bg-sky-50 text-sky-700 text-xs font-bold px-3.5 py-2 transition"
                            >
                              ← Kembali ke Kuis Biasa
                            </button>
                          ) : (
                            wrongList.length > 0 && (
                              <button
                                type="button"
                                disabled={regeneratingQuiz}
                                onClick={() => startWrongQuestionsReview(session)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 text-xs font-bold px-3.5 py-2 transition"
                              >
                                <AlertCircle className="w-3.5 h-3.5" />
                                Latih Soal Salah ({wrongList.length})
                              </button>
                            )
                          )}
                        </div>

                        {/* Banner saat sedang di Mode Bank Soal Salah */}
                        {reviewingWrongOnly && (
                          <div className="rounded-2xl border border-rose-200 bg-rose-50/80 px-4 py-3 text-xs sm:text-sm text-rose-900 flex items-center gap-2.5">
                            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                            <span>
                              <strong>Bank Soal Salah ({displayedQuiz.length} soal):</strong>{" "}
                              Jawab benar untuk menghapus soal dari daftar kesalahan secara otomatis!
                            </span>
                          </div>
                        )}

                        {/* Baris 2: Kontrol Jumlah Soal (5 / 10 / 25) + Ganti Soal */}
                        {!reviewingWrongOnly && (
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
                                    disabled={regeneratingQuiz || examState === "running"}
                                    onClick={() => void handleSwitchQuizSize(session, sz)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition disabled:opacity-50 ${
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
                                disabled={regeneratingQuiz || examState === "running"}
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
                                disabled={regeneratingQuiz || examState === "running"}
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
                        )}

                        {/* Loading indicator AI */}
                        {regeneratingQuiz && (
                          <div className="rounded-2xl border border-sky-200 bg-sky-50 p-5 flex items-center gap-3 text-sky-900">
                            <Loader2 className="w-5 h-5 animate-spin text-sky-600 shrink-0" />
                            <div className="text-xs sm:text-sm">
                              <p className="font-bold">{regenLabel}</p>
                              <p className="text-sky-700/80">
                                Gemini AI sedang menyusun soal-soal baru yang sesuai materi & berbeda dari sebelumnya...
                              </p>
                            </div>
                          </div>
                        )}

                        {/* Panel Setup Timer untuk Mode Ujian */}
                        {quizPlayStyle === "exam" && examState === "setup" && !regeneratingQuiz && (
                          <div className="rounded-3xl border-2 border-sky-200 bg-gradient-to-br from-sky-50/90 via-white to-blue-50/80 p-6 space-y-5 text-center">
                            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-700 bg-sky-100 px-3 py-1 rounded-full">
                              <Clock className="w-3.5 h-3.5" />
                              Simulasi Ujian • Timer Pilihan Sendiri
                            </div>

                            <div>
                              <h4 className="font-display text-xl font-bold text-slate-900">
                                Atur Durasi Ujianmu ({displayedQuiz.length} Soal)
                              </h4>
                              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                                Pembahasan & nilai disembunyikan selama ujian berlangsung, lalu tampil lengkap setelah dikumpulkan atau waktu habis.
                              </p>
                            </div>

                            {/* Preset cepat + input bebas */}
                            <div className="flex flex-wrap items-center justify-center gap-2">
                              {TIMER_PRESETS.map((m) => (
                                <button
                                  key={m}
                                  type="button"
                                  onClick={() => setExamMinutes(m)}
                                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                                    examMinutes === m
                                      ? "bg-sky-500 text-white border-sky-500 shadow-sm"
                                      : "bg-white text-slate-700 border-sky-200 hover:border-sky-400"
                                  }`}
                                >
                                  {m} menit
                                </button>
                              ))}

                              <div className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-sky-300 px-3 py-1.5">
                                <span className="text-xs font-semibold text-slate-500">
                                  Atau isi:
                                </span>
                                <input
                                  type="number"
                                  min={1}
                                  max={120}
                                  value={examMinutes}
                                  onChange={(e) =>
                                    setExamMinutes(
                                      Math.min(120, Math.max(1, Number(e.target.value) || 1))
                                    )
                                  }
                                  className="w-14 text-center text-sm font-bold text-sky-800 focus:outline-none"
                                />
                                <span className="text-xs font-semibold text-slate-500">mnt</span>
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={displayedQuiz.length === 0}
                              onClick={handleStartExam}
                              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-600 hover:to-blue-700 disabled:opacity-50 text-white font-bold text-sm px-6 py-3 shadow-md transition"
                            >
                              <Play className="w-4 h-4 fill-current" />
                              Mulai Ujian ({examMinutes} menit • {displayedQuiz.length} soal)
                            </button>
                          </div>
                        )}

                        {/* Live Timer Bar saat Ujian Berjalan */}
                        {quizPlayStyle === "exam" && examState === "running" && (
                          <div
                            className={`sticky top-20 z-20 rounded-2xl border-2 p-4 flex flex-wrap items-center justify-between gap-3 shadow-md backdrop-blur-md ${
                              secondsLeft <= 60
                                ? "border-rose-400 bg-rose-50/95 text-rose-900"
                                : secondsLeft <= 120
                                ? "border-amber-400 bg-amber-50/95 text-amber-900"
                                : "border-sky-300 bg-white/95 text-slate-900"
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <div
                                className={`px-3.5 py-2 rounded-xl font-mono text-lg font-extrabold flex items-center gap-2 ${
                                  secondsLeft <= 60
                                    ? "bg-rose-600 text-white animate-pulse"
                                    : secondsLeft <= 120
                                    ? "bg-amber-500 text-white"
                                    : "bg-sky-500 text-white"
                                }`}
                              >
                                <Clock className="w-4 h-4" />
                                {formatTimerMMSS(secondsLeft)}
                              </div>
                              <div className="text-xs sm:text-sm">
                                <p className="font-bold">
                                  Mode Ujian {examPaused ? "(Dijeda)" : "Berjalan"}
                                </p>
                                <p className="text-slate-600">
                                  Terjawab:{" "}
                                  <strong>
                                    {answeredCount} / {displayedQuiz.length}
                                  </strong>
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setExamPaused((p) => !p)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold px-3 py-2 transition"
                              >
                                {examPaused ? (
                                  <>
                                    <Play className="w-3.5 h-3.5" />
                                    Lanjut
                                  </>
                                ) : (
                                  <>
                                    <Pause className="w-3.5 h-3.5" />
                                    Jeda
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => void finalizeExam(session, false)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold px-4 py-2 shadow-sm transition"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Selesai &amp; Nilai
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Panel Penilaian & Perkembangan Belajar (sembunyikan saat ujian masih jalan) */}
                        {attempts.length > 0 && !(quizPlayStyle === "exam" && examState === "running") && (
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

                        {/* Live Score / Hasil Akhir (tampil di Mode Latihan, atau setelah Mode Ujian selesai) */}
                        {(quizPlayStyle === "practice" || isExamFinished) && (
                          <div
                            className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                              showFinalScore
                                ? "border-sky-300 bg-gradient-to-r from-sky-50 via-white to-blue-50"
                                : "border-sky-200 bg-white"
                            }`}
                          >
                            <div>
                              <p className="text-xs font-bold uppercase tracking-wider text-sky-700">
                                {isExamFinished
                                  ? "Hasil Simulasi Ujian"
                                  : `Skor Sesi Ini (${answeredCount}/${displayedQuiz.length} terjawab)`}
                              </p>
                              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                                <p className="font-display text-xl font-bold text-slate-900">
                                  {correctCount} / {displayedQuiz.length} Benar ({currentPercentage}%)
                                </p>
                                {showFinalScore && (
                                  <span
                                    className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${
                                      evaluateGrade(currentPercentage).badgeClass
                                    }`}
                                  >
                                    {evaluateGrade(currentPercentage).grade}
                                  </span>
                                )}
                              </div>
                              {showFinalScore && (
                                <p className="text-xs sm:text-sm text-slate-600 mt-1">
                                  {evaluateGrade(currentPercentage).feedback}
                                </p>
                              )}
                            </div>

                            {(answeredCount > 0 || isExamFinished) && (
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={regeneratingQuiz}
                                  onClick={() =>
                                    void loadNextNonRepeatingQuestions(session, quizSize, false)
                                  }
                                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-600 disabled:opacity-50 text-white text-xs font-bold px-4 py-2.5 transition"
                                >
                                  <Shuffle className="w-3.5 h-3.5" />
                                  {isExamFinished
                                    ? `Ujian Lagi (${quizSize} Soal Baru)`
                                    : `Latihan Lagi (${quizSize} Soal Baru)`}
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Daftar Soal Pilihan Ganda (disembunyikan saat Mode Ujian masih di layar setup) */}
                        {!(quizPlayStyle === "exam" && examState === "setup") && (
                          <>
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
                                  const revealResult =
                                    (quizPlayStyle === "practice" && isAnswered) ||
                                    isExamFinished;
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

                                          if (revealResult) {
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
                                          } else if (optIdx === chosen) {
                                            // Di Mode Ujian yang sedang berjalan: tandai pilihan user dengan biru tanpa membocorkan benar/salah
                                            optionStyle =
                                              "border-sky-500 bg-sky-50 text-sky-900 font-semibold ring-1 ring-sky-400";
                                          }

                                          return (
                                            <button
                                              key={optIdx}
                                              type="button"
                                              disabled={
                                                quizPlayStyle === "practice"
                                                  ? isAnswered
                                                  : examState !== "running" || examPaused
                                              }
                                              onClick={() =>
                                                handleSelectOption(session, q, optIdx)
                                              }
                                              className={`w-full text-left rounded-xl border px-3.5 py-2.5 text-sm flex items-center justify-between gap-2 transition ${optionStyle}`}
                                            >
                                              <span>
                                                <strong className="mr-2">{letter}.</strong>
                                                {opt}
                                              </span>
                                              {revealResult && optIdx === q.correctIndex && (
                                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                              )}
                                              {revealResult &&
                                                optIdx === chosen &&
                                                !isCorrect && (
                                                  <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                                                )}
                                            </button>
                                          );
                                        })}
                                      </div>

                                      {revealResult && (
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
                                              : !isAnswered
                                              ? "⏱ Tidak Terjawab — Penjelasan Jawaban Benar:"
                                              : "💡 Penjelasan Jawaban Benar:"}
                                          </p>
                                          <p>{q.explanation}</p>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}

                                {/* Tombol Kumpulkan di bagian bawah soal Mode Ujian */}
                                {quizPlayStyle === "exam" && examState === "running" && (
                                  <div className="pt-2 flex justify-end">
                                    <button
                                      type="button"
                                      onClick={() => void finalizeExam(session, false)}
                                      className="inline-flex items-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-sm px-6 py-3 shadow-md transition"
                                    >
                                      <CheckCircle2 className="w-4 h-4" />
                                      Kumpulkan &amp; Lihat Nilai ({answeredCount}/
                                      {displayedQuiz.length})
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}

                    {/* MODE 4: TANYA TUTOR AI PER MATERI */}
                    {mode === "tutor" && (
                      <StudyTutorPanel
                        session={session}
                        onRefresh={onRefresh}
                        onNotify={onNotify}
                      />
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
