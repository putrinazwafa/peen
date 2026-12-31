"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Award,
  BookMarked,
  Brain,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cloud,
  FileImage,
  FileText,
  HelpCircle,
  Layers,
  Loader2,
  Plus,
  Presentation,
  RotateCw,
  Send,
  Sparkles,
  Trash2,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { formatShortDate } from "@/lib/date";
import { uploadFileToStorage } from "@/lib/upload";
import type { FlashcardItem, StudySession } from "@/types";

interface StudyBuddyTabProps {
  studySessions: StudySession[];
  onRefresh: () => Promise<void>;
  onNotify: (message: string, type?: "success" | "error") => void;
}

type StudyMode = "summary" | "flashcards" | "quiz";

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

export default function StudyBuddyTab({
  studySessions,
  onRefresh,
  onNotify,
}: StudyBuddyTabProps) {
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [mode, setMode] = useState<StudyMode>("summary");

  // Flashcard state
  const [cardIndex, setCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [onlyUnmastered, setOnlyUnmastered] = useState(false);
  const [savingMastery, setSavingMastery] = useState(false);

  // Quiz state
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});

  // Web AI generator modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [genTitle, setGenTitle] = useState("");
  const [genText, setGenText] = useState("");
  const [genFile, setGenFile] = useState<File | null>(null);
  const [generating, setGenerating] = useState(false);
  const [genStatusText, setGenStatusText] = useState("Memproses AI...");

  useEffect(() => {
    if (studySessions.length === 0) {
      setSelectedSessionId("");
      return;
    }
    const exists = studySessions.some((s) => s.id === selectedSessionId);
    if (!exists) {
      setSelectedSessionId(studySessions[0].id);
    }
  }, [studySessions, selectedSessionId]);

  const activeSession = useMemo(
    () => studySessions.find((s) => s.id === selectedSessionId) ?? null,
    [studySessions, selectedSessionId]
  );

  // Reset interactive states when switching session
  useEffect(() => {
    setCardIndex(0);
    setIsFlipped(false);
    setOnlyUnmastered(false);
    setSelectedAnswers({});
  }, [selectedSessionId]);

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
        // Upload dulu ke Supabase Storage agar file PPTX/PDF besar (>4MB) aman tanpa limit Vercel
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
        setSelectedSessionId(json.data.id);
      }
      onNotify("Ringkasan, Flashcard, dan Mini Quiz siap dipelajari!");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal memproses materi.", "error");
    } finally {
      setGenerating(false);
      setGenStatusText("Memproses AI...");
    }
  }

  // Quiz calculations
  const quizList = activeSession?.quiz ?? [];
  const answeredCount = Object.keys(selectedAnswers).length;
  const correctCount = quizList.reduce((acc, q) => {
    return acc + (selectedAnswers[q.id] === q.correctIndex ? 1 : 0);
  }, 0);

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
              Otomatis mengubah slide <strong>PPTX</strong>, dokumen <strong>PDF</strong>, foto papan tulis, screenshot, atau teks panjang menjadi Ringkasan, Flashcard, dan Mini Quiz.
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
            <span className="font-semibold">Kirim via Bot Telegram:</span> kirim{" "}
            <strong>file PPTX / PDF</strong> atau <strong>foto papan tulis</strong> dengan caption{" "}
            <code className="px-1.5 py-0.5 rounded bg-white border border-sky-200 font-mono text-xs">
              /study Judul Topik
            </code>{" "}
            atau kirim teks{" "}
            <code className="px-1.5 py-0.5 rounded bg-white border border-sky-200 font-mono text-xs">
              /study [teks materi panjang]
            </code>
          </div>
        </div>
      </section>

      {/* ====================================================================
          WORKSPACE: DAFTAR KARTU BELAJAR + 3 MODE BELAJAR INTERAKTIF
         ==================================================================== */}
      {studySessions.length === 0 ? (
        <section className="rounded-3xl border border-dashed border-sky-300 bg-white/85 backdrop-blur-md p-10 text-center shadow-sky-soft">
          <Brain className="w-10 h-10 text-sky-500 mx-auto mb-3" />
          <h3 className="font-display text-xl font-bold text-slate-800">
            Belum ada materi Study Buddy
          </h3>
          <p className="text-sm text-slate-600 max-w-md mx-auto mt-1.5">
            Kirim file PPTX, PDF, foto papan tulis, atau teks ke Bot Telegram dengan perintah{" "}
            <code className="font-mono font-semibold">/study</code>, atau klik tombol{" "}
            <strong>Upload PPT / Buat AI</strong> di atas!
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Sidebar daftar kartu belajar */}
          <aside className="lg:col-span-4 rounded-3xl border border-sky-200/80 bg-white/90 backdrop-blur-md p-4 shadow-sky-soft space-y-2.5">
            <p className="px-2 text-xs font-bold uppercase tracking-wider text-sky-700">
              Koleksi Materi ({studySessions.length})
            </p>
            <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
              {studySessions.map((session) => {
                const isActive = session.id === selectedSessionId;
                const totalCards = session.flashcards?.length ?? 0;
                const doneCards = (session.flashcards ?? []).filter((c) => c.mastered).length;
                const { label: sourceLabel, Icon: SourceIcon } = getSourceBadge(session.source_type);

                return (
                  <div
                    key={session.id}
                    onClick={() => setSelectedSessionId(session.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") setSelectedSessionId(session.id);
                    }}
                    className={`group rounded-2xl border p-3.5 cursor-pointer transition ${
                      isActive
                        ? "border-sky-500 bg-gradient-to-br from-sky-500 to-blue-500 text-white shadow-md"
                        : "border-sky-100 bg-white hover:border-sky-300 hover:bg-sky-50/50 text-slate-800"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                        <SourceIcon className="w-3.5 h-3.5" />
                        <span className={isActive ? "text-sky-100" : "text-sky-700"}>
                          {sourceLabel}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteSession(session);
                        }}
                        title="Hapus kartu belajar"
                        className={`p-1 rounded-lg transition ${
                          isActive
                            ? "text-sky-100 hover:bg-white/20"
                            : "text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <h3 className="font-display font-bold text-sm sm:text-base mt-1.5 leading-snug">
                      {session.title}
                    </h3>

                    <div
                      className={`mt-2.5 flex items-center justify-between text-[11px] ${
                        isActive ? "text-sky-100" : "text-slate-500"
                      }`}
                    >
                      <span>{formatShortDate(session.created_at)}</span>
                      <span>
                        Hafal {doneCards}/{totalCards} • {session.quiz?.length ?? 0} quiz
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>

          {/* Panel utama 3 mode interaktif */}
          {activeSession && (
            <div className="lg:col-span-8 rounded-3xl border border-sky-200/80 bg-white/95 backdrop-blur-md p-5 sm:p-7 shadow-sky-soft">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-sky-100">
                <div>
                  <span className="text-xs font-semibold text-sky-600">
                    Diproses pada {formatShortDate(activeSession.created_at)}
                  </span>
                  <h3 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
                    {activeSession.title}
                  </h3>
                </div>

                {/* Switcher 3 Mode Interaktif */}
                <div className="inline-flex rounded-2xl bg-sky-50 p-1 border border-sky-200/80 self-start">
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
              </div>

              {/* MODE 1: RINGKASAN INTI */}
              {mode === "summary" && (
                <div className="mt-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-display font-bold text-slate-800 flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-sky-500" />
                      Poin-Poin Penting ({activeSession.summary?.length ?? 0})
                    </h4>
                  </div>

                  {(activeSession.summary ?? []).length === 0 ? (
                    <p className="text-sm text-slate-500">Belum ada ringkasan tersedia.</p>
                  ) : (
                    <div className="space-y-3">
                      {activeSession.summary.map((point, idx) => (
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
                        {masteredCount} / {activeSession.flashcards?.length ?? 0} kartu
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
                      {onlyUnmastered ? "Menampilkan: Perlu Diulang" : "Filter: Hanya Yang Belum Hafal"}
                    </button>
                  </div>

                  <div className="h-2 w-full rounded-full bg-sky-100 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-sky-400 to-blue-500 transition-all duration-300"
                      style={{
                        width: `${
                          (activeSession.flashcards?.length ?? 0) > 0
                            ? Math.round(
                                (masteredCount / activeSession.flashcards.length) * 100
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
                                PERTANYAAN ({Math.min(cardIndex + 1, deck.length)} / {deck.length})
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

              {/* MODE 3: MINI QUIZ */}
              {mode === "quiz" && (
                <div className="mt-6 space-y-5">
                  <div className="rounded-2xl border border-sky-200 bg-sky-50/80 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-sky-700">
                        Skor Mini Quiz
                      </p>
                      <p className="font-display text-lg font-bold text-slate-900">
                        {correctCount} / {quizList.length} Benar{" "}
                        {answeredCount === quizList.length && quizList.length > 0 && (
                          <span className="text-sky-600">
                            ({Math.round((correctCount / quizList.length) * 100)}%)
                          </span>
                        )}
                      </p>
                    </div>

                    {answeredCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedAnswers({})}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-sky-200 hover:bg-sky-100 text-sky-700 text-xs font-bold px-3.5 py-2 transition"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                        Ulangi Quiz
                      </button>
                    )}
                  </div>

                  {quizList.length === 0 ? (
                    <p className="text-sm text-slate-500">Belum ada soal kuis untuk materi ini.</p>
                  ) : (
                    <div className="space-y-4">
                      {quizList.map((q, qIdx) => {
                        const chosen = selectedAnswers[q.id];
                        const isAnswered = chosen !== undefined;
                        const isCorrect = chosen === q.correctIndex;

                        return (
                          <div
                            key={q.id}
                            className="rounded-2xl border border-sky-100 bg-white p-5 space-y-3.5 shadow-sm"
                          >
                            <p className="font-bold text-slate-900 text-sm sm:text-base leading-snug">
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
                                      setSelectedAnswers((prev) => ({
                                        ...prev,
                                        [q.id]: optIdx,
                                      }))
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
                                  {isCorrect ? "✅ Jawaban Tepat!" : "💡 Penjelasan Jawaban Benar:"}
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
