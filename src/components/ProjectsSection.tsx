"use client";

import React, { useState } from "react";
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  ClipboardCheck,
  Edit3,
  FolderKanban,
  Loader2,
  MessageSquarePlus,
  Plus,
  Sparkles,
  Trash2,
  User,
  X,
} from "lucide-react";
import type { ProjectItem, ProjectMilestone, ProjectRevision } from "@/types";

interface ProjectsSectionProps {
  projects: ProjectItem[];
  onRefresh: () => Promise<void>;
  onNotify: (message: string, type?: "success" | "error") => void;
}

const PROJECT_TEMPLATES: Array<{
  id: string;
  label: string;
  category: string;
  defaultTitle: string;
  milestones: string[];
}> = [
  {
    id: "kkp",
    label: "🎓 Laporan KKP",
    category: "KKP",
    defaultTitle: "Laporan KKP",
    milestones: [
      "Pengajuan tempat & judul KKP",
      "Penyusunan Bab 1 & Bab 2",
      "Penyusunan Bab 3 (Analisis & Implementasi)",
      "Bimbingan & revisi akhir dengan dosen",
      "Finalisasi & pengumpulan laporan KKP",
    ],
  },
  {
    id: "proyek",
    label: "🤖 Proyek MK / Presentasi",
    category: "Proyek MK",
    defaultTitle: "Proyek Kuliah",
    milestones: [
      "Riset konsep & pembagian tugas",
      "Pengerjaan rangkaian / sistem",
      "Pengujian & dokumentasi hasil",
      "Pembuatan slide & latihan presentasi",
    ],
  },
  {
    id: "skripsi",
    label: "📖 Skripsi / TA",
    category: "Skripsi",
    defaultTitle: "Tugas Akhir / Skripsi",
    milestones: [
      "Pengajuan judul & proposal",
      "Seminar proposal",
      "Penyusunan Bab 1 – Bab 3",
      "Penelitian & penyusunan Bab 4 – Bab 5",
      "Bimbingan & revisi akhir",
      "Sidang akhir",
    ],
  },
  {
    id: "blank",
    label: "✨ Kosong (Atur Sendiri)",
    category: "Proyek",
    defaultTitle: "",
    milestones: [],
  },
];

function formatDateShort(raw: string | null): string {
  if (!raw) return "";
  const [y, m, d] = raw.split("-").map(Number);
  if (!y || !m || !d) return raw;
  const dt = new Date(Date.UTC(y, m - 1, d, 5, 0, 0));
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(dt);
}

function getTodayWibDateInput(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
  }).format(new Date());
}

export default function ProjectsSection({
  projects,
  onRefresh,
  onNotify,
}: ProjectsSectionProps) {
  const [expandedId, setExpandedId] = useState<string | null>(projects[0]?.id ?? null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectItem | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("KKP");
  const [supervisor, setSupervisor] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [templateMilestones, setTemplateMilestones] = useState<string[]>(
    PROJECT_TEMPLATES[0].milestones
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState("kkp");
  const [saving, setSaving] = useState(false);
  const [busyProjectId, setBusyProjectId] = useState<string | null>(null);

  // Inline milestone & revision input per project
  const [newMilestoneText, setNewMilestoneText] = useState<Record<string, string>>({});
  const [newRevisionDate, setNewRevisionDate] = useState<Record<string, string>>({});
  const [newRevisionText, setNewRevisionText] = useState<Record<string, string>>({});

  function openCreateModal() {
    const tpl = PROJECT_TEMPLATES[0];
    setEditingProject(null);
    setSelectedTemplateId(tpl.id);
    setTitle(tpl.defaultTitle);
    setCategory(tpl.category);
    setSupervisor("");
    setTargetDate("");
    setTemplateMilestones(tpl.milestones);
    setModalOpen(true);
  }

  function applyTemplate(tplId: string) {
    const tpl = PROJECT_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    setSelectedTemplateId(tpl.id);
    setCategory(tpl.category);
    setTemplateMilestones(tpl.milestones);
    if (!title.trim() || PROJECT_TEMPLATES.some((t) => t.defaultTitle === title.trim())) {
      setTitle(tpl.defaultTitle);
    }
  }

  function openEditModal(project: ProjectItem) {
    setEditingProject(project);
    setTitle(project.title);
    setCategory(project.category || "KKP");
    setSupervisor(project.supervisor || "");
    setTargetDate(project.target_date || "");
    setModalOpen(true);
  }

  async function handleSaveProject(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      if (editingProject) {
        const res = await fetch(`/api/projects/${editingProject.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim(),
            category: category.trim() || "KKP",
            supervisor: supervisor.trim(),
            target_date: targetDate || null,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Gagal memperbarui proyek.");
        onNotify("Detail proyek diperbarui!");
      } else {
        const milestones: ProjectMilestone[] = templateMilestones.map((m, idx) => ({
          id: `ms-${Date.now()}-${idx}`,
          title: m,
          done: false,
        }));
        const res = await fetch("/api/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim(),
            category: category.trim() || "KKP",
            supervisor: supervisor.trim(),
            target_date: targetDate || null,
            milestones,
            revisions: [],
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Gagal membuat proyek.");
        if (json.data?.id) {
          setExpandedId(json.data.id);
        }
        onNotify("Proyek baru berhasil ditambahkan!");
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal menyimpan proyek.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function patchProjectData(
    project: ProjectItem,
    payload: Partial<Pick<ProjectItem, "milestones" | "revisions">>
  ) {
    setBusyProjectId(project.id);
    try {
      const res = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memperbarui progres.");
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal memperbarui progres.", "error");
    } finally {
      setBusyProjectId(null);
    }
  }

  function handleToggleMilestone(project: ProjectItem, milestoneId: string) {
    const next = (project.milestones ?? []).map((m) =>
      m.id === milestoneId ? { ...m, done: !m.done } : m
    );
    void patchProjectData(project, { milestones: next });
  }

  function handleAddMilestone(project: ProjectItem, e: React.FormEvent) {
    e.preventDefault();
    const text = (newMilestoneText[project.id] ?? "").trim();
    if (!text) return;
    const next: ProjectMilestone[] = [
      ...(project.milestones ?? []),
      { id: `ms-${Date.now()}`, title: text, done: false },
    ];
    setNewMilestoneText((prev) => ({ ...prev, [project.id]: "" }));
    void patchProjectData(project, { milestones: next });
  }

  function handleDeleteMilestone(project: ProjectItem, milestoneId: string) {
    const next = (project.milestones ?? []).filter((m) => m.id !== milestoneId);
    void patchProjectData(project, { milestones: next });
  }

  function handleAddRevision(project: ProjectItem, e: React.FormEvent) {
    e.preventDefault();
    const note = (newRevisionText[project.id] ?? "").trim();
    if (!note) return;
    const date = newRevisionDate[project.id] || getTodayWibDateInput();
    const next: ProjectRevision[] = [
      { id: `rev-${Date.now()}`, date, note, done: false },
      ...(project.revisions ?? []),
    ];
    setNewRevisionText((prev) => ({ ...prev, [project.id]: "" }));
    void patchProjectData(project, { revisions: next });
  }

  function handleToggleRevision(project: ProjectItem, revId: string) {
    const next = (project.revisions ?? []).map((r) =>
      r.id === revId ? { ...r, done: !r.done } : r
    );
    void patchProjectData(project, { revisions: next });
  }

  function handleDeleteRevision(project: ProjectItem, revId: string) {
    const next = (project.revisions ?? []).filter((r) => r.id !== revId);
    void patchProjectData(project, { revisions: next });
  }

  async function handleDeleteProject(project: ProjectItem) {
    const ok = window.confirm(`Hapus proyek "${project.title}" beserta seluruh tahap & catatan bimbingannya?`);
    if (!ok) return;
    try {
      const res = await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menghapus proyek.");
      if (expandedId === project.id) setExpandedId(null);
      await onRefresh();
      onNotify("Proyek dihapus.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal menghapus proyek.", "error");
    }
  }

  return (
    <section className="rounded-3xl border border-pink-200/80 bg-white/90 backdrop-blur-md p-5 sm:p-7 shadow-pink-soft">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-pink-600 bg-pink-50 border border-pink-200/70 px-3 py-1 rounded-full mb-2">
            <FolderKanban className="w-3.5 h-3.5" />
            Bagian 4 • Progress Tracker KKP &amp; Proyek Besar
          </div>
          <h2 className="font-display text-2xl font-bold text-rose-950">
            Proyek Besar, KKP &amp; Catatan Bimbingan
          </h2>
          <p className="text-sm text-rose-900/70 mt-0.5">
            Pantau progres bertahap (0% → 100%) dan catat revisi dosen bimbingan agar tidak ada yang terlewat.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-600 hover:to-rose-600 text-white font-semibold text-sm px-4 py-2.5 shadow-sm transition self-start sm:self-center shrink-0"
        >
          <Plus className="w-4 h-4" />
          Tambah Proyek / KKP
        </button>
      </div>

      {projects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-pink-200 bg-pink-50/40 p-7 text-center space-y-2.5">
          <FolderKanban className="w-8 h-8 text-pink-400 mx-auto" />
          <p className="text-sm font-bold text-rose-950">
            Belum ada proyek besar atau tracker KKP
          </p>
          <p className="text-xs text-rose-800/75 max-w-md mx-auto">
            Klik <strong>Tambah Proyek / KKP</strong> untuk mencoba — sudah ada template instan 5 tahap <strong>Laporan KKP</strong>, <strong>Proyek MK</strong>, hingga <strong>Skripsi</strong>!
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 mt-1 px-4 py-2 rounded-xl bg-pink-500 hover:bg-pink-600 text-white text-xs font-bold transition"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Buat Tracker KKP Sekarang
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {projects.map((project) => {
            const milestones = project.milestones ?? [];
            const revisions = project.revisions ?? [];
            const doneCount = milestones.filter((m) => m.done).length;
            const totalCount = milestones.length;
            const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
            const openRevisionsCount = revisions.filter((r) => !r.done).length;
            const isExpanded = expandedId === project.id;

            return (
              <article
                key={project.id}
                className="rounded-2xl border border-pink-200/80 bg-gradient-to-br from-white via-pink-50/20 to-white shadow-sm overflow-hidden transition"
              >
                {/* Header Accordion */}
                <div className="p-4 sm:p-5">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : project.id)}
                      className="text-left flex-1 min-w-0 group"
                    >
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-pink-100 text-pink-700 border border-pink-200/70">
                          {project.category || "Proyek"}
                        </span>
                        {pct === 100 && totalCount > 0 && (
                          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200">
                            🎉 Selesai 100%
                          </span>
                        )}
                        {openRevisionsCount > 0 && (
                          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                            📝 {openRevisionsCount} revisi aktif
                          </span>
                        )}
                      </div>

                      <h3 className="font-display text-lg font-bold text-rose-950 group-hover:text-pink-600 transition">
                        {project.title}
                      </h3>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-rose-900/70 mt-1">
                        {project.supervisor && (
                          <span className="inline-flex items-center gap-1">
                            <User className="w-3.5 h-3.5 text-pink-500" />
                            Pembimbing: <strong>{project.supervisor}</strong>
                          </span>
                        )}
                        {project.target_date && (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5 text-pink-500" />
                            Target: <strong>{formatDateShort(project.target_date)}</strong>
                          </span>
                        )}
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-start">
                      <button
                        type="button"
                        onClick={() => openEditModal(project)}
                        title="Edit info proyek"
                        className="p-2 rounded-xl bg-pink-50 hover:bg-pink-100 text-pink-700 transition"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteProject(project)}
                        title="Hapus proyek"
                        className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : project.id)}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-pink-200 bg-white hover:bg-pink-50 text-xs font-bold text-rose-800 transition"
                      >
                        {isExpanded ? (
                          <>
                            Lipat
                            <ChevronUp className="w-4 h-4" />
                          </>
                        ) : (
                          <>
                            Buka
                            <ChevronDown className="w-4 h-4" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="mt-3.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-rose-900/80">
                        Progres Tahapan: <strong>{doneCount} / {totalCount}</strong> selesai
                      </span>
                      <span className="font-bold text-pink-600">{pct}%</span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-pink-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          pct === 100
                            ? "bg-gradient-to-r from-emerald-400 to-teal-500"
                            : "bg-gradient-to-r from-pink-400 via-rose-500 to-pink-500"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Expanded Body: Checklist Tahapan + Log Bimbingan & Revisi */}
                {isExpanded && (
                  <div className="border-t border-pink-100 bg-pink-50/25 p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {/* Kolom Kiri: Checklist Tahapan */}
                    <div className="rounded-2xl bg-white border border-pink-100 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-pink-700 flex items-center gap-1.5">
                          <ClipboardCheck className="w-4 h-4" />
                          Checklist Tahapan ({doneCount}/{totalCount})
                        </h4>
                        {busyProjectId === project.id && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-pink-500" />
                        )}
                      </div>

                      {milestones.length === 0 ? (
                        <p className="text-xs text-slate-500 italic">
                          Belum ada tahapan. Tambahkan langkah pertama di bawah!
                        </p>
                      ) : (
                        <ul className="space-y-2">
                          {milestones.map((ms, idx) => (
                            <li
                              key={ms.id}
                              className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs sm:text-sm transition ${
                                ms.done
                                  ? "bg-emerald-50/60 border-emerald-200/70"
                                  : "bg-white border-pink-100 hover:border-pink-300"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleToggleMilestone(project, ms.id)}
                                className="flex items-start gap-2.5 text-left flex-1 min-w-0"
                              >
                                {ms.done ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                                ) : (
                                  <Circle className="w-4 h-4 text-pink-400 shrink-0 mt-0.5" />
                                )}
                                <span
                                  className={
                                    ms.done
                                      ? "line-through text-slate-400"
                                      : "text-slate-800 font-medium"
                                  }
                                >
                                  {idx + 1}. {ms.title}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteMilestone(project, ms.id)}
                                title="Hapus tahap"
                                className="text-slate-300 hover:text-rose-500 transition p-0.5"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}

                      <form
                        onSubmit={(e) => handleAddMilestone(project, e)}
                        className="flex items-center gap-2 pt-1"
                      >
                        <input
                          type="text"
                          placeholder="Tambah tahapan baru..."
                          value={newMilestoneText[project.id] ?? ""}
                          onChange={(e) =>
                            setNewMilestoneText((prev) => ({
                              ...prev,
                              [project.id]: e.target.value,
                            }))
                          }
                          className="flex-1 rounded-xl border border-pink-200 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-pink-400"
                        />
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 rounded-xl bg-pink-500 hover:bg-pink-600 text-white text-xs font-bold px-3 py-1.5 transition"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Tambah
                        </button>
                      </form>
                    </div>

                    {/* Kolom Kanan: Log Bimbingan & Revisi Dosen */}
                    <div className="rounded-2xl bg-white border border-pink-100 p-4 space-y-3">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-rose-700 flex items-center gap-1.5">
                        <MessageSquarePlus className="w-4 h-4" />
                        Log Bimbingan &amp; Revisi Dosen ({revisions.length})
                      </h4>

                      <form
                        onSubmit={(e) => handleAddRevision(project, e)}
                        className="space-y-2 rounded-xl bg-pink-50/50 border border-pink-100 p-2.5"
                      >
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="date"
                            value={newRevisionDate[project.id] || getTodayWibDateInput()}
                            onChange={(e) =>
                              setNewRevisionDate((prev) => ({
                                ...prev,
                                [project.id]: e.target.value,
                              }))
                            }
                            className="rounded-xl border border-pink-200 bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-pink-400 sm:w-36"
                          />
                          <input
                            type="text"
                            placeholder="Catat poin revisi / masukan dosen..."
                            value={newRevisionText[project.id] ?? ""}
                            onChange={(e) =>
                              setNewRevisionText((prev) => ({
                                ...prev,
                                [project.id]: e.target.value,
                              }))
                            }
                            className="flex-1 rounded-xl border border-pink-200 bg-white px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-pink-400"
                          />
                        </div>
                        <div className="flex justify-end">
                          <button
                            type="submit"
                            className="inline-flex items-center gap-1 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold px-3 py-1.5 transition"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Catat Revisi
                          </button>
                        </div>
                      </form>

                      {revisions.length === 0 ? (
                        <p className="text-xs text-slate-500 italic">
                          Belum ada catatan bimbingan/revisi dosen.
                        </p>
                      ) : (
                        <ul className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                          {revisions.map((rev) => (
                            <li
                              key={rev.id}
                              className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                                rev.done
                                  ? "bg-emerald-50/50 border-emerald-200/70"
                                  : "bg-amber-50/40 border-amber-200/70"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleToggleRevision(project, rev.id)}
                                className="flex items-start gap-2 text-left flex-1 min-w-0"
                              >
                                {rev.done ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                                ) : (
                                  <Circle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                                )}
                                <div className="min-w-0">
                                  <span className="text-[10px] font-bold text-rose-700 block">
                                    {formatDateShort(rev.date)}
                                  </span>
                                  <p
                                    className={`leading-relaxed mt-0.5 ${
                                      rev.done ? "line-through text-slate-400" : "text-slate-800"
                                    }`}
                                  >
                                    {rev.note}
                                  </p>
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteRevision(project, rev.id)}
                                title="Hapus catatan revisi"
                                className="text-slate-300 hover:text-rose-500 transition p-0.5"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Modal Tambah / Edit Proyek */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white border border-pink-200 p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-xl font-bold text-rose-950">
                {editingProject ? "Edit Detail Proyek" : "Buat Tracker Proyek / KKP"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-pink-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProject} className="space-y-4">
              {!editingProject && (
                <div>
                  <label className="block text-xs font-semibold text-rose-900 mb-1.5">
                    Pilih Template Tahapan (Bisa diubah nanti)
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {PROJECT_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => applyTemplate(tpl.id)}
                        className={`text-left px-3 py-2 rounded-xl border text-xs font-bold transition ${
                          selectedTemplateId === tpl.id
                            ? "bg-pink-500 text-white border-pink-500 shadow-sm"
                            : "bg-pink-50/70 text-rose-900 border-pink-200 hover:bg-pink-100"
                        }`}
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-rose-900 mb-1">
                  Judul Proyek / KKP *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Laporan KKP — Sistem Monitoring Jaringan"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-xl border border-pink-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-rose-900 mb-1">
                    Kategori
                  </label>
                  <input
                    type="text"
                    placeholder="KKP / Proyek MK / Skripsi"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-xl border border-pink-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-rose-900 mb-1">
                    Target Selesai (Opsional)
                  </label>
                  <input
                    type="date"
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="w-full rounded-xl border border-pink-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-rose-900 mb-1">
                  Dosen Pembimbing (Opsional)
                </label>
                <input
                  type="text"
                  placeholder="Contoh: Ahmad Kautsar, M.Kom"
                  value={supervisor}
                  onChange={(e) => setSupervisor(e.target.value)}
                  className="w-full rounded-xl border border-pink-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                />
              </div>

              {!editingProject && templateMilestones.length > 0 && (
                <div className="rounded-2xl bg-pink-50/70 border border-pink-100 p-3 text-xs text-rose-900 space-y-1">
                  <p className="font-bold">Tahapan awal yang akan dibuat otomatis:</p>
                  <ul className="list-disc pl-4 space-y-0.5 text-rose-800/85">
                    {templateMilestones.map((m, i) => (
                      <li key={i}>{m}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-600 hover:to-rose-600 disabled:opacity-60"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {editingProject ? "Simpan Perubahan" : "Buat Proyek"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
