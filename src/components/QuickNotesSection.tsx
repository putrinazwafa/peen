"use client";

import React, { useState } from "react";
import { Edit3, Pin, Plus, StickyNote, Trash2, X } from "lucide-react";
import { formatShortDate } from "@/lib/date";
import type { NoteColor, QuickNote } from "@/types";

interface QuickNotesSectionProps {
  notes: QuickNote[];
  onRefresh: () => Promise<void>;
  onNotify: (message: string, type?: "success" | "error") => void;
}

const COLOR_STYLES: Record<
  NoteColor,
  { card: string; dot: string; label: string }
> = {
  pink: {
    card: "bg-pink-50/95 border-pink-200 text-rose-950",
    dot: "bg-pink-400",
    label: "Pink",
  },
  cream: {
    card: "bg-[#FDF5E6]/95 border-[#E5CFAF] text-[#4A2C1D]",
    dot: "bg-[#C89B6E]",
    label: "Cream",
  },
  sky: {
    card: "bg-sky-50/95 border-sky-200 text-slate-900",
    dot: "bg-sky-400",
    label: "Sky",
  },
  lavender: {
    card: "bg-purple-50/95 border-purple-200 text-purple-950",
    dot: "bg-purple-400",
    label: "Lavender",
  },
};

const COLOR_KEYS: NoteColor[] = ["pink", "cream", "sky", "lavender"];

export default function QuickNotesSection({
  notes,
  onRefresh,
  onNotify,
}: QuickNotesSectionProps) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [color, setColor] = useState<NoteColor>("pink");
  const [saving, setSaving] = useState(false);

  const [editingNote, setEditingNote] = useState<QuickNote | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editColor, setEditColor] = useState<NoteColor>("pink");
  const [updating, setUpdating] = useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!content.trim()) return;
    setSaving(true);
    try {
      const res = await fetch("/api/quick-notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, content, color }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menyimpan catatan.");
      setTitle("");
      setContent("");
      await onRefresh();
      onNotify("Catatan kilat tersimpan!");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal menyimpan catatan.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleTogglePin(note: QuickNote) {
    try {
      const res = await fetch(`/api/quick-notes/${note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_pinned: !note.is_pinned }),
      });
      if (!res.ok) throw new Error("Gagal mengubah pin.");
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal mengubah pin.", "error");
    }
  }

  function openEdit(note: QuickNote) {
    setEditingNote(note);
    setEditTitle(note.title || "");
    setEditContent(note.content);
    setEditColor(note.color || "pink");
  }

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editingNote || !editContent.trim()) return;
    setUpdating(true);
    try {
      const res = await fetch(`/api/quick-notes/${editingNote.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editTitle,
          content: editContent,
          color: editColor,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memperbarui catatan.");
      setEditingNote(null);
      await onRefresh();
      onNotify("Catatan diperbarui!");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal memperbarui catatan.", "error");
    } finally {
      setUpdating(false);
    }
  }

  async function handleDelete(note: QuickNote) {
    const ok = window.confirm(`Hapus catatan "${note.title || note.content.slice(0, 30)}"?`);
    if (!ok) return;
    try {
      const res = await fetch(`/api/quick-notes/${note.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Gagal menghapus catatan.");
      await onRefresh();
      onNotify("Catatan dihapus.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal menghapus catatan.", "error");
    }
  }

  return (
    <section className="rounded-3xl border border-pink-200/80 bg-white/90 backdrop-blur-md p-5 sm:p-7 shadow-pink-soft">
      <div className="mb-5">
        <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-pink-600 bg-pink-50 border border-pink-200/70 px-3 py-1 rounded-full mb-2">
          <StickyNote className="w-3.5 h-3.5" />
          Bagian 5 • Sticky Notes Pastel
        </div>
        <h2 className="font-display text-2xl font-bold text-rose-950">Catatan Kilat Peen</h2>
        <p className="text-sm text-rose-900/70 mt-0.5">
          Simpan info cepat di luar deadline &amp; materi (WiFi lab, nama kelompok, link penting, ide KKP, dll.).
        </p>
      </div>

      {/* Form tambah catatan kilat */}
      <form
        onSubmit={handleCreate}
        className="rounded-2xl border border-pink-100 bg-pink-50/50 p-4 mb-6 space-y-3"
      >
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            placeholder="Judul singkat (opsional, misal: WiFi Lab / Kelompok KKP)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="flex-1 rounded-xl border border-pink-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-pink-400"
          />

          <div className="flex items-center gap-2 self-start sm:self-center">
            <span className="text-xs font-semibold text-rose-900">Warna:</span>
            {COLOR_KEYS.map((c) => (
              <button
                key={c}
                type="button"
                title={COLOR_STYLES[c].label}
                onClick={() => setColor(c)}
                className={`w-6 h-6 rounded-full ${COLOR_STYLES[c].dot} transition ${
                  color === c ? "ring-2 ring-offset-2 ring-rose-500 scale-110" : "opacity-70 hover:opacity-100"
                }`}
              />
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
          <textarea
            rows={2}
            required
            placeholder="Tulis catatan kilat di sini..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="flex-1 rounded-xl border border-pink-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-pink-400"
          />
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-pink-500 hover:bg-pink-600 disabled:opacity-50 text-white font-semibold text-sm px-5 py-2.5 transition shrink-0"
          >
            <Plus className="w-4 h-4" />
            {saving ? "Menyimpan..." : "Tempel"}
          </button>
        </div>
      </form>

      {/* Grid Sticky Notes */}
      {notes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-pink-200 bg-pink-50/30 p-6 text-center text-sm text-rose-900/65">
          Belum ada catatan kilat. Tempel catatan kecil pertama kamu di atas! ✨
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {notes.map((note) => {
            const style = COLOR_STYLES[note.color] ?? COLOR_STYLES.pink;
            return (
              <div
                key={note.id}
                className={`rounded-2xl border p-4 shadow-sm flex flex-col justify-between gap-3 transition hover:shadow-md ${style.card}`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <span className="text-[11px] font-semibold opacity-65">
                      {formatShortDate(note.updated_at)}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleTogglePin(note)}
                        title={note.is_pinned ? "Lepas pin" : "Sematkan di atas"}
                        className={`p-1 rounded-lg transition ${
                          note.is_pinned
                            ? "bg-rose-500 text-white"
                            : "opacity-60 hover:opacity-100 hover:bg-white/60"
                        }`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(note)}
                        title="Edit catatan"
                        className="p-1 rounded-lg opacity-65 hover:opacity-100 hover:bg-white/60 transition"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(note)}
                        title="Hapus catatan"
                        className="p-1 rounded-lg opacity-65 hover:text-rose-600 hover:bg-white/60 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {note.title && (
                    <h3 className="font-display font-bold text-base leading-snug mb-1">
                      {note.title}
                    </h3>
                  )}
                  <p className="text-sm leading-relaxed whitespace-pre-line break-words opacity-90">
                    {note.content}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Edit Catatan */}
      {editingNote && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-rose-950/40 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-white border border-pink-200 p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-bold text-rose-950">Edit Catatan Kilat</h3>
              <button
                type="button"
                onClick={() => setEditingNote(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-pink-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdate} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-rose-900 mb-1">
                  Judul (Opsional)
                </label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full rounded-xl border border-pink-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-rose-900 mb-1">
                  Isi Catatan *
                </label>
                <textarea
                  rows={4}
                  required
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  className="w-full rounded-xl border border-pink-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                />
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-rose-900">Warna:</span>
                {COLOR_KEYS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setEditColor(c)}
                    className={`w-6 h-6 rounded-full ${COLOR_STYLES[c].dot} ${
                      editColor === c ? "ring-2 ring-offset-2 ring-rose-500 scale-110" : "opacity-70"
                    }`}
                  />
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingNote(null)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={updating}
                  className="px-5 py-2 rounded-xl text-sm font-semibold text-white bg-pink-500 hover:bg-pink-600 disabled:opacity-50"
                >
                  {updating ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
