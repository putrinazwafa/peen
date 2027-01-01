"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Archive,
  BookOpen,
  CheckCircle2,
  Edit3,
  ExternalLink,
  FileText,
  FolderOpen,
  Heart,
  Loader2,
  Plus,
  Presentation,
  Search,
  Send,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { formatShortDate, sortCourses } from "@/lib/date";
import { uploadFileToStorage } from "@/lib/upload";
import type { Course, Material, Semester } from "@/types";

interface MaterialsTabProps {
  courses: Course[];
  materials: Material[];
  semesters: Semester[];
  activeSemester: Semester | null;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, type?: "success" | "error") => void;
}

const EMPTY_MATERIAL_FORM = {
  course_id: "",
  title: "",
  link_url: "",
  notes: "",
};

function getLinkMeta(url: string): { label: string; isPpt: boolean } {
  const lower = url.toLowerCase();
  if (lower.includes(".pptx") || lower.includes(".ppt")) {
    return { label: "Buka / Unduh PPT", isPpt: true };
  }
  if (lower.includes(".pdf")) {
    return { label: "Buka / Unduh PDF", isPpt: false };
  }
  if (lower.includes("drive.google.com") || lower.includes("docs.google.com")) {
    return { label: "Buka di Google Drive", isPpt: false };
  }
  if (lower.includes("youtube.com") || lower.includes("youtu.be")) {
    return { label: "Buka Video Referensi", isPpt: false };
  }
  return { label: "Buka Link Materi", isPpt: false };
}

export default function MaterialsTab({
  courses,
  materials,
  semesters,
  activeSemester,
  onRefresh,
  onNotify,
}: MaterialsTabProps) {
  const [semesterFilter, setSemesterFilter] = useState<string>(activeSemester?.id ?? "all");

  useEffect(() => {
    if (activeSemester?.id && semesterFilter === "all" && semesters.length === 1) {
      setSemesterFilter(activeSemester.id);
    }
  }, [activeSemester?.id, semesterFilter, semesters.length]);

  const filteredCourses = useMemo(() => {
    if (semesterFilter === "all") return courses;
    return courses.filter((c) => !c.semester_id || c.semester_id === semesterFilter);
  }, [courses, semesterFilter]);

  const sortedCourses = useMemo(() => sortCourses(filteredCourses), [filteredCourses]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMaterial, setEditingMaterial] = useState<Material | null>(null);
  const [form, setForm] = useState(EMPTY_MATERIAL_FORM);
  const [uploadedFileName, setUploadedFileName] = useState<string>("");
  const [uploadingFile, setUploadingFile] = useState(false);
  const [saving, setSaving] = useState(false);

  // Otomatis pilih MK pertama jika belum ada yang dipilih atau MK lama sudah dihapus
  useEffect(() => {
    if (sortedCourses.length === 0) {
      setSelectedCourseId("");
      return;
    }
    const stillExists = sortedCourses.some((c) => c.id === selectedCourseId);
    if (!stillExists) {
      setSelectedCourseId(sortedCourses[0].id);
    }
  }, [sortedCourses, selectedCourseId]);

  const materialCountByCourse = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of materials) {
      counts.set(m.course_id, (counts.get(m.course_id) ?? 0) + 1);
    }
    return counts;
  }, [materials]);

  const selectedCourse = useMemo(
    () => sortedCourses.find((c) => c.id === selectedCourseId) ?? null,
    [sortedCourses, selectedCourseId]
  );

  const visibleMaterials = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return materials.filter((m) => {
      if (selectedCourseId && m.course_id !== selectedCourseId) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.notes.toLowerCase().includes(q) ||
        m.link_url.toLowerCase().includes(q)
      );
    });
  }, [materials, selectedCourseId, searchQuery]);

  function openAddModal() {
    setEditingMaterial(null);
    setUploadedFileName("");
    setForm({
      course_id: selectedCourseId || sortedCourses[0]?.id || "",
      title: "",
      link_url: "",
      notes: "",
    });
    setModalOpen(true);
  }

  function openEditModal(material: Material) {
    setEditingMaterial(material);
    setUploadedFileName("");
    setForm({
      course_id: material.course_id,
      title: material.title,
      link_url: material.link_url || "",
      notes: material.notes || "",
    });
    setModalOpen(true);
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 50 * 1024 * 1024) {
      onNotify("Ukuran file maksimal 50MB.", "error");
      return;
    }

    setUploadingFile(true);
    try {
      const { publicUrl } = await uploadFileToStorage(file, "materials");
      setUploadedFileName(file.name);
      setForm((prev) => ({
        ...prev,
        title: prev.title.trim() ? prev.title : file.name.replace(/\.[^/.]+$/, ""),
        link_url: publicUrl,
      }));
      onNotify(`File "${file.name}" berhasil diunggah!`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal mengunggah file.", "error");
    } finally {
      setUploadingFile(false);
      e.target.value = "";
    }
  }

  async function handleSaveMaterial(e: React.FormEvent) {
    e.preventDefault();
    if (!form.course_id || !form.title.trim()) return;
    setSaving(true);
    try {
      const url = editingMaterial ? `/api/materials/${editingMaterial.id}` : "/api/materials";
      const method = editingMaterial ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menyimpan materi.");

      setModalOpen(false);
      await onRefresh();
      onNotify(editingMaterial ? "Materi diperbarui!" : "Materi baru tersimpan!");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Terjadi kesalahan.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteMaterial(material: Material) {
    const ok = window.confirm(`Hapus materi "${material.title}"?`);
    if (!ok) return;
    try {
      const res = await fetch(`/api/materials/${material.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menghapus materi.");
      await onRefresh();
      onNotify("Materi berhasil dihapus.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal menghapus materi.", "error");
    }
  }

  return (
    <div className="space-y-6">
      {/* ====================================================================
          ATAS: DAFTAR KARTU MATA KULIAH (OTOMATIS SINKRON DARI TAB 1)
         ==================================================================== */}
      <section className="rounded-3xl border border-[#DFC7AE] bg-[#FFFDF9]/90 backdrop-blur-md p-5 sm:p-7 shadow-cream-soft">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#7F4F24] bg-[#F6E8D8] border border-[#E5CEB6] px-3 py-1 rounded-full mb-2">
              <Heart className="w-3.5 h-3.5 fill-[#8B5A3C] text-[#8B5A3C]" />
              Arsip Materi Perkuliahan
            </div>
            <h2 className="font-display text-2xl font-bold text-[#4A2C1D]">
              Pilih Mata Kuliah
            </h2>
            {semesters.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                {semesters.map((sem) => (
                  <button
                    key={sem.id}
                    type="button"
                    onClick={() => setSemesterFilter(sem.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border transition ${
                      semesterFilter === sem.id
                        ? "bg-[#7F4F24] text-white border-[#7F4F24] shadow-sm"
                        : "bg-[#F6E8D8]/80 text-[#7F4F24] border-[#E5CEB6] hover:bg-[#EFE0CE]"
                    }`}
                  >
                    <Archive className="w-3 h-3" />
                    {sem.name}
                    {sem.is_active ? " (Aktif)" : " (Arsip)"}
                  </button>
                ))}
                {semesters.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setSemesterFilter("all")}
                    className={`px-3 py-1 rounded-full text-xs font-bold border transition ${
                      semesterFilter === "all"
                        ? "bg-[#7F4F24] text-white border-[#7F4F24]"
                        : "bg-white text-[#7F4F24] border-[#E5CEB6] hover:bg-[#F6E8D8]"
                    }`}
                  >
                    Semua Semester
                  </button>
                )}
              </div>
            )}
            <p className="text-sm text-[#7B5A45] mt-0.5">
              Daftar MK tersinkronisasi otomatis dari Tab 1. Mendukung upload langsung PPT/PDF maupun link Google Drive.
            </p>
          </div>

          <button
            type="button"
            disabled={sortedCourses.length === 0}
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#7F4F24] hover:bg-[#6A401B] disabled:opacity-45 text-[#FFFDF9] font-semibold text-sm px-4 py-2.5 shadow-sm transition"
          >
            <Plus className="w-4 h-4" />
            Tambah / Upload Materi
          </button>
        </div>

        {/* Info singkat input via Telegram */}
        <div className="mb-5 rounded-2xl border border-[#E7D4BF] bg-[#FAF1E6]/90 px-4 py-3 text-xs sm:text-sm text-[#63412B] flex items-start gap-2.5">
          <Send className="w-4 h-4 text-[#8B5A3C] mt-0.5 shrink-0" />
          <div>
            <span className="font-semibold">Input Super Gampang dari Telegram:</span> cukup{" "}
            <strong>langsung kirim file PPT/PDF atau link Google Drive</strong> ke bot, lalu klik tombol{" "}
            <strong>📚 Simpan ke Materi</strong> dan pilih Mata Kuliah-nya!
          </div>
        </div>

        {sortedCourses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#D6B898] bg-[#FAF2E8]/60 p-8 text-center">
            <p className="font-semibold text-[#5C3A21]">Belum ada Mata Kuliah</p>
            <p className="text-sm text-[#86634B] mt-1">
              Tambahkan jadwal mata kuliah terlebih dahulu di <strong>Tab 1 (Dashboard Home)</strong>.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {sortedCourses.map((course) => {
              const isSelected = course.id === selectedCourseId;
              const count = materialCountByCourse.get(course.id) ?? 0;

              return (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => setSelectedCourseId(course.id)}
                  className={`text-left rounded-2xl border p-4 transition-all ${
                    isSelected
                      ? "border-[#7F4F24] bg-gradient-to-br from-[#7F4F24] to-[#5E3818] text-[#FFF9F2] shadow-md scale-[1.01]"
                      : "border-[#E6D3BE] bg-white/95 hover:border-[#B08968] hover:bg-[#FCF6EE] text-[#4A2C1D]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                        isSelected
                          ? "bg-white/20 text-[#FFF5E8]"
                          : "bg-[#F3E5D4] text-[#7F4F24]"
                      }`}
                    >
                      {course.code || course.day_of_week}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold ${
                        isSelected ? "text-[#FDE8D0]" : "text-[#8B5A3C]"
                      }`}
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      {count} materi
                    </span>
                  </div>

                  <h3 className="font-display font-bold text-base leading-snug">
                    {course.name}
                  </h3>
                  <p
                    className={`text-xs mt-1 truncate ${
                      isSelected ? "text-[#F5DEC6]" : "text-[#8A6A52]"
                    }`}
                  >
                    {course.lecturer || `${course.day_of_week} • ${course.start_time}`}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* ====================================================================
          BAWAH: DAFTAR MATERI KHUSUS UNTUK MK TERPILIH
         ==================================================================== */}
      {selectedCourse && (
        <section className="rounded-3xl border border-[#DFC7AE] bg-[#FFFDF9]/95 backdrop-blur-md p-5 sm:p-7 shadow-cream-soft">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#9C6644]">
                Koleksi Materi • {selectedCourse.code || selectedCourse.day_of_week}
              </p>
              <h3 className="font-display text-xl sm:text-2xl font-bold text-[#4A2C1D] mt-0.5">
                {selectedCourse.name}
              </h3>
              {selectedCourse.lecturer && (
                <p className="text-xs text-[#7E5D46] mt-0.5">Dosen: {selectedCourse.lecturer}</p>
              )}
            </div>

            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-[#9C6644] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Cari judul atau catatan..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-2xl border border-[#DFC7AE] bg-white pl-10 pr-4 py-2 text-sm text-[#4A2C1D] placeholder:text-[#A98A73] focus:outline-none focus:ring-2 focus:ring-[#B08968]"
              />
            </div>
          </div>

          {visibleMaterials.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#D8BE9F] bg-[#FAF2E8]/60 p-8 text-center">
              <BookOpen className="w-8 h-8 text-[#A47148] mx-auto mb-2 opacity-80" />
              <p className="font-semibold text-[#4A2C1D]">
                Belum ada materi untuk {selectedCourse.name}
              </p>
              <p className="text-sm text-[#86634B] mt-1">
                Kirim via Telegram dengan <code className="font-mono">/materi</code> atau klik tombol{" "}
                <strong>Tambah / Upload Materi</strong> di atas untuk unggah PPT/PDF.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {visibleMaterials.map((material) => {
                const linkMeta = material.link_url ? getLinkMeta(material.link_url) : null;
                return (
                  <article
                    key={material.id}
                    className="rounded-2xl border border-[#E7D5C1] bg-white p-5 flex flex-col justify-between gap-4 shadow-sm hover:shadow-md hover:border-[#C7A17E] transition"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                              material.source === "telegram"
                                ? "bg-[#EFE1D1] text-[#6F452E]"
                                : "bg-[#F7EFE6] text-[#8B5A3C]"
                            }`}
                          >
                            {material.source === "telegram" ? "Via Telegram" : "Input Web"}
                          </span>
                          <span className="text-xs text-[#93735B]">
                            {formatShortDate(material.created_at)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditModal(material)}
                            title="Edit Materi"
                            className="p-1.5 rounded-xl text-[#8B5A3C] hover:bg-[#F5E9DB] transition"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteMaterial(material)}
                            title="Hapus Materi"
                            className="p-1.5 rounded-xl text-[#A96B52] hover:text-rose-600 hover:bg-rose-50 transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <h4 className="font-display font-bold text-lg text-[#432818] leading-snug">
                        {material.title}
                      </h4>

                      {material.notes && (
                        <p className="text-sm text-[#6C4F3D] mt-2 whitespace-pre-line leading-relaxed">
                          {material.notes}
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-[#F0E3D4] flex items-center justify-between gap-2">
                      {material.link_url && linkMeta ? (
                        <a
                          href={material.link_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 rounded-xl bg-[#7F4F24] hover:bg-[#653E1B] text-white text-xs font-semibold px-4 py-2 transition"
                        >
                          {linkMeta.isPpt ? (
                            <Presentation className="w-3.5 h-3.5" />
                          ) : (
                            <ExternalLink className="w-3.5 h-3.5" />
                          )}
                          {linkMeta.label}
                        </a>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs text-[#9C7D66]">
                          <FileText className="w-3.5 h-3.5" />
                          Catatan teks tanpa link eksternal
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ====================================================================
          MODAL TAMBAH / EDIT MATERI (MENDUKUNG UPLOAD PPT/PDF & LINK GDRIVE)
         ==================================================================== */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#3C2214]/45 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-3xl bg-[#FFFDF9] border border-[#DFC7AE] p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-xl font-bold text-[#4A2C1D]">
                {editingMaterial ? "Edit Materi Perkuliahan" : "Tambah / Upload Materi"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-xl text-[#8A6A52] hover:bg-[#F4E6D6]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveMaterial} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#5E3818] mb-1">
                  Mata Kuliah *
                </label>
                <select
                  value={form.course_id}
                  onChange={(e) => setForm((p) => ({ ...p, course_id: e.target.value }))}
                  className="w-full rounded-xl border border-[#DFC7AE] bg-white px-3 py-2 text-sm text-[#4A2C1D] focus:outline-none focus:ring-2 focus:ring-[#B08968]"
                >
                  {sortedCourses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code ? `[${c.code}] ` : ""}
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Upload PPT / PDF langsung ke Supabase Storage */}
              <div>
                <label className="block text-xs font-semibold text-[#5E3818] mb-1">
                  Upload File PPT / PPTX / PDF / DOCX (Opsional, maks 50MB)
                </label>
                <label className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-[#D6B898] bg-[#FAF2E8]/70 hover:bg-[#F5E8D8] p-4 cursor-pointer text-center transition">
                  {uploadingFile ? (
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#7F4F24]">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Mengunggah file ke penyimpanan...
                    </span>
                  ) : uploadedFileName ? (
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" />
                      Terunggah: {uploadedFileName}
                    </span>
                  ) : (
                    <>
                      <Upload className="w-5 h-5 text-[#8B5A3C]" />
                      <span className="text-sm font-semibold text-[#5E3818]">
                        Pilih file PPT / PPTX / PDF dari perangkat
                      </span>
                      <span className="text-[11px] text-[#8B6A52]">
                        Link otomatis terisi setelah selesai diunggah
                      </span>
                    </>
                  )}
                  <input
                    type="file"
                    accept=".ppt,.pptx,.pdf,.doc,.docx,image/*"
                    disabled={uploadingFile}
                    className="hidden"
                    onChange={handleFileUpload}
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5E3818] mb-1">
                  Judul Materi *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Misal: Pertemuan 5 — Normalisasi Database (1NF–3NF)"
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  className="w-full rounded-xl border border-[#DFC7AE] bg-white px-3 py-2 text-sm text-[#4A2C1D] focus:outline-none focus:ring-2 focus:ring-[#B08968]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5E3818] mb-1">
                  Link File / Google Drive / Web (Opsional)
                </label>
                <input
                  type="url"
                  placeholder="https://drive.google.com/file/d/... (otomatis terisi jika upload file)"
                  value={form.link_url}
                  onChange={(e) => setForm((p) => ({ ...p, link_url: e.target.value }))}
                  className="w-full rounded-xl border border-[#DFC7AE] bg-white px-3 py-2 text-sm text-[#4A2C1D] focus:outline-none focus:ring-2 focus:ring-[#B08968]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5E3818] mb-1">
                  Catatan Singkat
                </label>
                <textarea
                  rows={3}
                  placeholder="Tulis ringkasan atau highlight penting dari dosen..."
                  value={form.notes}
                  onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                  className="w-full rounded-xl border border-[#DFC7AE] bg-white px-3 py-2 text-sm text-[#4A2C1D] focus:outline-none focus:ring-2 focus:ring-[#B08968]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={saving || uploadingFile}
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-[#7B5A45] hover:bg-[#F3E6D8]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingFile}
                  className="px-5 py-2 rounded-xl text-sm font-semibold text-white bg-[#7F4F24] hover:bg-[#653E1B] disabled:opacity-50"
                >
                  {saving ? "Menyimpan..." : editingMaterial ? "Simpan Perubahan" : "Simpan Materi"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
