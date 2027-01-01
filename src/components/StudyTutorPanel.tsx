"use client";

import React, { useState } from "react";
import { Bot, Loader2, MessageCircle, Send, Sparkles, Trash2, User } from "lucide-react";
import type { StudySession, TutorMessage } from "@/types";

interface StudyTutorPanelProps {
  session: StudySession;
  onNotify: (message: string, type?: "success" | "error") => void;
}

const STARTER_PROMPTS = [
  "Jelaskan konsep paling penting dari materi ini pakai analogi yang gampang dipahami",
  "Bagian mana dari materi ini yang paling sering jadi jebakan saat ujian?",
  "Berikan 1 contoh soal latihan tambahan beserta pembahasan langkah demi langkah",
];

export default function StudyTutorPanel({ session, onNotify }: StudyTutorPanelProps) {
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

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
      const json = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok || !json.answer) {
        throw new Error(json.error || "Tutor AI gagal menjawab.");
      }

      const aiMsg: TutorMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        text: json.answer,
      };
      setMessages((prev) => [...prev, aiMsg]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal menghubungi Tutor AI.", "error");
    } finally {
      setSending(false);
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
            Tanya Tutor AI — {session.title}
          </h4>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => setMessages([])}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-rose-600 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Bersihkan Chat
          </button>
        )}
      </div>

      {/* Starter prompt chips */}
      {messages.length === 0 && (
        <div className="rounded-2xl border border-sky-100 bg-sky-50/60 p-4 space-y-3">
          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
            Bingung dengan salah satu poin di materi <strong>{session.title}</strong>? Tanyakan langsung ke Tutor AI—atau klik pertanyaan cepat di bawah:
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
        <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
          {messages.map((msg) => {
            const isUser = msg.role === "user";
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
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                    isUser
                      ? "bg-sky-500 text-white rounded-tr-sm"
                      : "bg-white border border-sky-100 text-slate-800 shadow-sm rounded-tl-sm"
                  }`}
                >
                  {msg.text}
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
                Tutor AI sedang menyiapkan penjelasan...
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
          placeholder="Tanya apa saja tentang materi ini..."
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
    </div>
  );
}
