"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowDown,
  BarChart3,
  Bookmark,
  BookmarkCheck,
  Bot,
  GitBranch,
  Loader2,
  MessageCircle,
  Send,
  Sparkles,
  Table2,
  Trash2,
  User,
} from "lucide-react";
import type { SavedTutorNote, StudySession, TutorMessage, TutorVisual } from "@/types";

interface StudyTutorPanelProps {
  session: StudySession;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, type?: "success" | "error") => void;
}

const STARTER_PROMPTS = [
  "Buatkan diagram alur atau tabel perbandingan supaya materi ini mudah dipahami",
  "Jelaskan konsep paling penting dari materi ini pakai analogi yang gampang",
  "Bagian mana dari materi ini yang paling sering jadi jebakan saat ujian?",
  "Berikan 1 contoh soal latihan tambahan beserta pembahasan langkah demi langkah",
];

function TutorVisualCard({ visual }: { visual: TutorVisual }) {
  if (visual.type === "flowchart") {
    return (
      <div className="mt-3 rounded-2xl border border-sky-200 bg-gradient-to-b from-sky-50/80 to-white p-4 space-y-2">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-700 mb-2">
          <GitBranch className="w-3.5 h-3.5" />
          <span>{visual.title}</span>
        </div>

        <div className="flex flex-col items-stretch">
          {visual.steps.map((step, idx) => (
            <React.Fragment key={idx}>
              <div className="rounded-xl border border-sky-200 bg-white px-3.5 py-2.5 shadow-sm flex items-start gap-3">
                <span className="w-6 h-6 rounded-lg bg-sky-500 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                  {idx + 1}
                </span>
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 text-xs sm:text-sm leading-snug">
                    {step.label}
                  </p>
                  {step.detail && (
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      {step.detail}
                    </p>
                  )}
                </div>
              </div>
              {idx < visual.steps.length - 1 && (
                <div className="flex justify-center py-1 text-sky-400">
                  <ArrowDown className="w-4 h-4" />
                </div>
              )}
            </React.Fragment>
          ))}
        </div>
      </div>
    );
  }

  if (visual.type === "table") {
    return (
      <div className="mt-3 rounded-2xl border border-sky-200 bg-white overflow-hidden shadow-sm">
        <div className="bg-sky-50/90 px-4 py-2.5 border-b border-sky-100 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-800">
          <Table2 className="w-3.5 h-3.5" />
          <span>{visual.title}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-sky-50/50 text-sky-900">
                {visual.headers.map((header, idx) => (
                  <th
                    key={idx}
                    className="px-3.5 py-2.5 font-bold border-b border-sky-100 whitespace-nowrap"
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visual.rows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className={rIdx % 2 === 0 ? "bg-white" : "bg-sky-50/25"}
                >
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-3.5 py-2.5 border-b border-sky-100/70 text-slate-700 align-top leading-relaxed"
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (visual.type === "barchart") {
    const maxVal = Math.max(...visual.items.map((it) => Math.abs(it.value)), 1);
    return (
      <div className="mt-3 rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50/70 to-white p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-800">
          <BarChart3 className="w-3.5 h-3.5" />
          <span>{visual.title}</span>
        </div>

        <div className="space-y-2.5">
          {visual.items.map((item, idx) => {
            const pct = Math.max(8, Math.round((Math.abs(item.value) / maxVal) * 100));
            return (
              <div key={idx} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-800">{item.label}</span>
                  <span className="font-bold text-sky-700">
                    {item.value}
                    {visual.unit ? ` ${visual.unit}` : ""}
                  </span>
                </div>
                <div className="h-3 w-full rounded-full bg-sky-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-400 to-blue-500 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                {item.note && <p className="text-[11px] text-slate-500">{item.note}</p>}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return null;
}

export default function StudyTutorPanel({
  session,
  onRefresh,
  onNotify,
}: StudyTutorPanelProps) {
  const [subView, setSubView] = useState<"chat" | "saved">("chat");
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [savedNotes, setSavedNotes] = useState<SavedTutorNote[]>(
    session.saved_tutor_notes ?? []
  );
  const [savingMsgId, setSavingMsgId] = useState<string | null>(null);
  const [deletingNoteId, setDeletingNoteId] = useState<string | null>(null);

  useEffect(() => {
    setSavedNotes(session.saved_tutor_notes ?? []);
  }, [session.saved_tutor_notes]);

  useEffect(() => {
    setMessages([]);
    setSubView("chat");
  }, [session.id]);

  async function sendQuestion(rawQuestion: string) {
    const question = rawQuestion.trim();
    if (!question || sending) return;

    const userMsg: TutorMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: question,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput("");
    setSending(true);

    try {
      const res = await fetch(`/api/study-sessions/${session.id}/tutor`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          history: messages.map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const json = (await res.json()) as {
        answer?: string;
        visual?: TutorVisual | null;
        error?: string;
      };
      if (!res.ok || !json.answer) {
        throw new Error(json.error || "Tutor AI gagal menjawab.");
      }

      const aiMsg: TutorMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        text: json.answer,
        visual: json.visual ?? null,
      };
      setMessages((prev) => [...prev, aiMsg]);
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
      setInput(question);
      onNotify(err instanceof Error ? err.message : "Gagal menghubungi Tutor AI.", "error");
    } finally {
      setSending(false);
    }
  }

  function isMessageSaved(msg: TutorMessage): boolean {
    return savedNotes.some((n) => n.id === msg.id || n.answer === msg.text);
  }

  async function handleSaveMessage(msg: TutorMessage, msgIndex: number) {
    if (savingMsgId || isMessageSaved(msg)) return;
    setSavingMsgId(msg.id);

    // Cari pertanyaan user tepat sebelum jawaban AI ini
    let matchedQuestion = "Penjelasan Tutor AI";
    for (let i = msgIndex - 1; i >= 0; i--) {
      if (messages[i]?.role === "user") {
        matchedQuestion = messages[i].text;
        break;
      }
    }

    const newNote: SavedTutorNote = {
      id: msg.id,
      question: matchedQuestion,
      answer: msg.text,
      visual: msg.visual ?? null,
      saved_at: new Date().toISOString(),
    };

    const nextNotes = [newNote, ...savedNotes];
    try {
      const res = await fetch(`/api/study-sessions/${session.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ saved_tutor_notes: nextNotes }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menyimpan jawaban Tutor.");
      setSavedNotes(nextNotes);
      await onRefresh();
      onNotify("Jawaban Tutor disimpan ke Catatan Tersimpan!");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal menyimpan jawaban.", "error");
    } finally {
      setSavingMsgId(null);
    }
  }

  async function handleDeleteSavedNote(noteId: string) {
    const ok = window.confirm("Hapus catatan Tutor yang tersimpan ini?");
    if (!ok) return;
    setDeletingNoteId(noteId);

    const nextNotes = savedNotes.filter((n) => n.id !== noteId);
    try {
      const res = await fetch(`/api/study-sessions/${session.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ saved_tutor_notes: nextNotes }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menghapus catatan tersimpan.");
      setSavedNotes(nextNotes);
      await onRefresh();
      onNotify("Catatan Tutor dihapus.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal menghapus catatan.", "error");
    } finally {
      setDeletingNoteId(null);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void sendQuestion(input);
  }

  return (
    <div className="mt-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageCircle className="w-4 h-4 text-sky-600" />
          <h4 className="font-display font-bold text-slate-900 text-sm sm:text-base">
            Tanya Tutor AI (Teks + Visual Diagram/Tabel/Grafik)
          </h4>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl bg-sky-50 border border-sky-200/80 p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setSubView("chat")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition ${
                subView === "chat"
                  ? "bg-white text-sky-700 shadow-sm"
                  : "text-slate-600 hover:text-sky-700"
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Chat
            </button>
            <button
              type="button"
              onClick={() => setSubView("saved")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition ${
                subView === "saved"
                  ? "bg-white text-sky-700 shadow-sm"
                  : "text-slate-600 hover:text-sky-700"
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              Tersimpan ({savedNotes.length})
            </button>
          </div>

          {subView === "chat" && messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-rose-600 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Bersihkan
            </button>
          )}
        </div>
      </div>

      {/* SUBVIEW 1: CHAT TUTOR */}
      {subView === "chat" && (
        <>
          {/* Starter prompt chips */}
          {messages.length === 0 && (
            <div className="rounded-2xl border border-sky-100 bg-sky-50/60 p-4 space-y-3">
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                Bingung dengan salah satu poin di materi <strong>{session.title}</strong>? Tanya bebas di sini — jawaban biasa tidak menuhin database, dan kalau ada penjelasan atau diagram yang penting tinggal klik{" "}
                <strong>Simpan Jawaban</strong>!
              </p>
              <div className="flex flex-wrap gap-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={sending}
                    onClick={() => void sendQuestion(prompt)}
                    className="text-left text-xs font-semibold px-3 py-2 rounded-xl bg-white border border-sky-200 hover:border-sky-400 hover:bg-sky-50 text-sky-800 transition"
                  >
                    <Sparkles className="w-3 h-3 inline mr-1.5 text-sky-500" />
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Chat log */}
          {messages.length > 0 && (
            <div className="space-y-4 max-h-[540px] overflow-y-auto pr-1">
              {messages.map((msg, idx) => {
                const isUser = msg.role === "user";
                const alreadySaved = !isUser && isMessageSaved(msg);
                return (
                  <div
                    key={msg.id}
                    className={`flex items-start gap-2.5 ${isUser ? "flex-row-reverse" : ""}`}
                  >
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        isUser
                          ? "bg-sky-500 text-white"
                          : "bg-sky-100 text-sky-700 border border-sky-200"
                      }`}
                    >
                      {isUser ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
                    </div>

                    <div
                      className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                        isUser
                          ? "bg-sky-500 text-white rounded-tr-sm whitespace-pre-line"
                          : "bg-white border border-sky-100 text-slate-800 shadow-sm rounded-tl-sm"
                      }`}
                    >
                      <p className="whitespace-pre-line">{msg.text}</p>
                      {!isUser && msg.visual && <TutorVisualCard visual={msg.visual} />}

                      {/* Tombol Simpan selektif khusus jawaban Tutor */}
                      {!isUser && (
                        <div className="mt-3 pt-2.5 border-t border-sky-100/80 flex items-center justify-end">
                          <button
                            type="button"
                            disabled={alreadySaved || savingMsgId === msg.id}
                            onClick={() => void handleSaveMessage(msg, idx)}
                            className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl transition ${
                              alreadySaved
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default"
                                : "bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200"
                            }`}
                          >
                            {savingMsgId === msg.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : alreadySaved ? (
                              <BookmarkCheck className="w-3.5 h-3.5" />
                            ) : (
                              <Bookmark className="w-3.5 h-3.5" />
                            )}
                            {alreadySaved ? "Tersimpan" : "Simpan Jawaban"}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {sending && (
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-sky-100 text-sky-700 border border-sky-200 flex items-center justify-center shrink-0">
                    <Bot className="w-4 h-4" />
                  </div>
                  <div className="rounded-2xl rounded-tl-sm bg-sky-50 border border-sky-100 px-4 py-3 text-xs sm:text-sm text-sky-800 inline-flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Tutor AI sedang menyiapkan penjelasan &amp; visual...
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Input form */}
          <form onSubmit={handleSubmit} className="flex items-center gap-2 pt-1">
            <input
              type="text"
              disabled={sending}
              placeholder="Tanya materi atau minta dibuatkan diagram / tabel / grafik..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="flex-1 rounded-2xl border border-sky-200 bg-white px-4 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-sky-500 hover:bg-sky-600 disabled:opacity-50 text-white font-semibold text-sm px-4 py-2.5 transition shrink-0"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span className="hidden sm:inline">Kirim</span>
            </button>
          </form>
        </>
      )}

      {/* SUBVIEW 2: CATATAN JAWABAN TUTOR YANG DISIMPAN */}
      {subView === "saved" && (
        <div className="space-y-3">
          {savedNotes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-sky-200 bg-sky-50/40 p-8 text-center space-y-2">
              <Bookmark className="w-7 h-7 text-sky-400 mx-auto" />
              <p className="text-sm font-bold text-slate-800">
                Belum ada jawaban Tutor yang disimpan
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Saat kamu dapat penjelasan, diagram, atau tabel penting di tab <strong>Chat</strong>, klik tombol <strong>Simpan Jawaban</strong> supaya tersimpan rapi di sini buat bahan belajar ujian!
              </p>
              <button
                type="button"
                onClick={() => setSubView("chat")}
                className="inline-flex items-center gap-1.5 mt-2 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold transition"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Kembali ke Chat Tutor
              </button>
            </div>
          ) : (
            savedNotes.map((note) => {
              const savedDate = new Intl.DateTimeFormat("id-ID", {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
                timeZone: "Asia/Jakarta",
              }).format(new Date(note.saved_at));

              return (
                <article
                  key={note.id}
                  className="rounded-2xl border border-sky-200/80 bg-white p-4 shadow-sm space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 bg-sky-50 border border-sky-200 px-2.5 py-0.5 rounded-full">
                        <BookmarkCheck className="w-3 h-3" />
                        Disimpan {savedDate} WIB
                      </span>
                      <p className="font-bold text-slate-900 text-xs sm:text-sm leading-snug">
                        Q: {note.question}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={deletingNoteId === note.id}
                      onClick={() => void handleDeleteSavedNote(note.id)}
                      title="Hapus catatan ini"
                      className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition shrink-0"
                    >
                      {deletingNoteId === note.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed pt-1 border-t border-sky-50">
                    {note.answer}
                  </p>
                  {note.visual && <TutorVisualCard visual={note.visual} />}
                </article>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
