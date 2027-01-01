"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CalendarClock,
  CheckCircle2,
  Circle,
  Clock,
  Edit3,
  Flame,
  GraduationCap,
  MapPin,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  User,
  X,
} from "lucide-react";
import ProjectsSection from "@/components/ProjectsSection";
import QuickNotesSection from "@/components/QuickNotesSection";
import {
  formatDeadlineWIB,
  getDeadlineUrgency,
  PRIORITY_LABELS,
  sortCourses,
  sortDeadlines,
  toDateTimeLocalValue,
} from "@/lib/date";
import {
  DAYS_OF_WEEK,
  type Course,
  type DayOfWeek,
  type MoodCheckin,
  type MoodId,
  type PriorityLevel,
  type ProjectItem,
  type QuickNote,
  type Semester,
  type Todo,
} from "@/types";

interface HomeTabProps {
  courses: Course[];
  todos: Todo[];
  quickNotes: QuickNote[];
  moodCheckins: MoodCheckin[];
  semesters: Semester[];
  activeSemester: Semester | null;
  projects: ProjectItem[];
  onRefresh: () => Promise<void>;
  onNotify: (message: string, type?: "success" | "error") => void;
}

const MOOD_OPTIONS: Array<{
  id: MoodId;
  emoji: string;
  label: string;
  affirmations: string[];
}> = [
  {
    id: "semangat",
    emoji: "✨",
    label: "Semangat",
    affirmations: [
      "Energi kamu lagi bagus banget hari ini! Gas cicil 1 tugas prioritas dulu biar makin lega ya, Peen!",
      "Vibe produktifnya dapet banget nih! Yuk manfaatkan momentum ini buat taklukin target hari ini, Peen!",
      "Keren banget semangatnya, Peen! Langkah kecil yang konsisten hari ini bakal bikin kamu bangga pas ujian nanti.",
      "Mode fokus ON! Coba selesaikan 1 hal paling penting dulu, habis itu kasih reward kecil buat diri sendiri ya!",
      "Kamu lagi bersinar banget hari ini, Peen! Ingat, jangan lupa tetap minum air putih di sela-sela belajar.",
      "Hari yang pas banget buat bikin progres besar! Satu tugas beres hari ini = satu beban berkurang besok.",
    ],
  },
  {
    id: "santai",
    emoji: "🌷",
    label: "Santai",
    affirmations: [
      "Nikmati ritmenya pelan-pelan ya, Peen — review 5 flashcard ringan juga sudah termasuk progres keren!",
      "Nggak harus selalu ngebut kok, Peen. Jalan santai tapi tetap maju jauh lebih sehat buat pikiranmu.",
      "Hari yang tenang cocok banget buat merapikan catatan kuliah atau baca ringkasan santai di Study Buddy.",
      "Ambil napas dalam-dalam, nikmati harinya! Kerjakan hal-hal ringan dulu supaya tetap terasa menyenangkan.",
      "Progres pelan tetaplah progres, Peen. Yang penting kamu nyaman dan nggak terburu-buru hari ini!",
      "Mood kalem kayak gini enak banget buat nyicil pelan tanpa stres. Kamu hebat banget udah jaga keseimbangan!",
    ],
  },
  {
    id: "capek",
    emoji: "🧸",
    label: "Lagi Capek",
    affirmations: [
      "Istirahat dulu nggak apa-apa banget kok, Peen. Kerjakan yang paling penting saja hari ini, sisanya bisa besok ya.",
      "Peluk jauh buat Peen! Kamu udah berusaha keras belakangan ini — badan dan pikiranmu juga berhak recharge.",
      "Kalau kepala lagi penuh, rebahan 15–20 menit dulu yuk. Kamu tetap keren bahkan di hari yang rasanya berat.",
      "Nggak semua hal harus sempurna hari ini, Peen. Cukup hadir, tarik napas, dan selesaikan hal paling kecil dulu.",
      "Jangan terlalu keras sama diri sendiri ya, Peen. Istirahat itu bagian dari proses menuju sukses juga kok!",
      "Hari ini cukup bertahan dan jaga kesehatanmu dulu ya, Peen. Besok energi kamu pasti balik lagi pelan-pelan.",
    ],
  },
  {
    id: "kopi",
    emoji: "☕",
    label: "Butuh Kopi",
    affirmations: [
      "Minum air atau kopi favoritmu dulu biar segar, habis itu fokus pelan-pelan satu per satu ya, Peen!",
      "Waktunya isi ulang bahan bakar dulu! Habis ngopi atau jajan enak, otak pasti langsung klik lagi.",
      "Ngantuk itu wajar kok, Peen! Coba cuci muka, minum yang segar, lalu mulai dengan 1 sesi kuis singkat 5 soal.",
      "Sebelum mulai tugas, kasih jeda 5 menit buat bikin minuman hangat/dingin favoritmu dulu ya!",
      "Low battery dikit nggak masalah! Isi energi dulu, habis itu kita beresin agenda hari ini bareng-bareng.",
      "Sambil ditemani kopi atau teh, baca 1–2 poin ringkasan materi aja dulu biar pelan-pelan masuk mode belajar!",
    ],
  },
];

function pickFreshAffirmation(moodId: MoodId, exclude?: string): string {
  const opt = MOOD_OPTIONS.find((m) => m.id === moodId);
  if (!opt || opt.affirmations.length === 0) return "";
  const pool = opt.affirmations.filter((a) => a !== exclude);
  const candidates = pool.length > 0 ? pool : opt.affirmations;
  const idx = Math.floor(Math.random() * candidates.length);
  return candidates[idx];
}

function formatShortDayIndo(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d, 5, 0, 0));
  return new Intl.DateTimeFormat("id-ID", {
    weekday: "short",
    timeZone: "Asia/Jakarta",
  }).format(dt);
}

function getTodayWibInfo(): { greeting: string; dayName: DayOfWeek; dateLabel: string; dateKey: string } {
  const now = new Date();
  const hourStr = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    hour12: false,
    timeZone: "Asia/Jakarta",
  }).format(now);
  const hour = Number(hourStr) || 9;
  const greeting =
    hour < 11
      ? "Selamat Pagi, Peen 🌸"
      : hour < 15
      ? "Selamat Siang, Peen ☀️"
      : hour < 18
      ? "Selamat Sore, Peen 🌷"
      : "Selamat Malam, Peen 🌙";

  const weekdayRaw = new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    timeZone: "Asia/Jakarta",
  }).format(now);
  const normalizedDay = (DAYS_OF_WEEK.find(
    (d) => d.toLowerCase() === weekdayRaw.toLowerCase()
  ) ?? "Senin") as DayOfWeek;

  const dateLabel = new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(now);

  const dateKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
  }).format(now);

  return { greeting, dayName: normalizedDay, dateLabel, dateKey };
}

const PRIORITY_STYLES: Record<PriorityLevel, string> = {
  low: "bg-slate-100 text-slate-600 border-slate-200",
  medium: "bg-sky-50 text-sky-700 border-sky-200",
  high: "bg-amber-50 text-amber-700 border-amber-200",
  urgent: "bg-rose-100 text-rose-700 border-rose-200",
};

const EMPTY_COURSE_FORM = {
  code: "",
  name: "",
  day_of_week: "Senin" as DayOfWeek,
  start_time: "08:00",
  end_time: "10:00",
  room: "",
  lecturer: "",
};

const EMPTY_TODO_FORM = {
  course_id: "",
  custom_label: "",
  title: "",
  notes: "",
  due_at: "",
  priority: "medium" as PriorityLevel,
};

function getTodoCategoryLabel(todo: Todo): { label: string; isPersonal: boolean } {
  if (todo.course?.name) {
    return { label: todo.course.name, isPersonal: false };
  }
  return {
    label: todo.custom_label?.trim() || "Pribadi / Lainnya",
    isPersonal: true,
  };
}

export default function HomeTab({
  courses,
  todos,
  quickNotes,
  moodCheckins,
  semesters,
  activeSemester,
  projects,
  onRefresh,
  onNotify,
}: HomeTabProps) {
  const activeSemesterCourses = useMemo(
    () =>
      courses.filter(
        (c) => !activeSemester || !c.semester_id || c.semester_id === activeSemester.id
      ),
    [courses, activeSemester]
  );
  const sortedCourses = useMemo(
    () => sortCourses(activeSemesterCourses),
    [activeSemesterCourses]
  );

  // Arsip Semester modal state
  const [semesterModalOpen, setSemesterModalOpen] = useState(false);
  const [newSemesterNum, setNewSemesterNum] = useState<number>(
    (activeSemester?.semester_number ?? 5) + 1
  );
  const [newSemesterName, setNewSemesterName] = useState<string>(
    `Semester ${(activeSemester?.semester_number ?? 5) + 1}`
  );
  const [switchingSemester, setSwitchingSemester] = useState(false);

  async function handleCreateNextSemester(e: React.FormEvent) {
    e.preventDefault();
    setSwitchingSemester(true);
    try {
      const res = await fetch("/api/semesters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          semester_number: newSemesterNum,
          name: newSemesterName.trim() || `Semester ${newSemesterNum}`,
          set_active: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal membuat semester baru.");
      setSemesterModalOpen(false);
      await onRefresh();
      onNotify(
        `Berhasil pindah ke ${json.data?.name || `Semester ${newSemesterNum}`}! Materi semester lama aman di Arsip.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal membuat semester baru.", "error");
    } finally {
      setSwitchingSemester(false);
    }
  }

  async function handleSwitchActiveSemester(semesterId: string) {
    setSwitchingSemester(true);
    try {
      const res = await fetch("/api/semesters", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active_semester_id: semesterId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal berpindah semester.");
      setSemesterModalOpen(false);
      await onRefresh();
      onNotify(`Semester aktif diganti ke ${json.data?.name || "semester terpilih"}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal berpindah semester.", "error");
    } finally {
      setSwitchingSemester(false);
    }
  }
  const sortedDeadlines = useMemo(() => sortDeadlines(todos), [todos]);
  const urgentTodayDeadlines = useMemo(
    () =>
      sortedDeadlines.filter(
        (t) => getDeadlineUrgency(t.due_at, new Date(), undefined, t.priority).doToday
      ),
    [sortedDeadlines]
  );

  // Sapaan harian + Rangkuman Hari Ini + Mood Check-in (tersinkron di Supabase)
  const todayInfo = useMemo(() => getTodayWibInfo(), []);
  const todayCourses = useMemo(
    () => sortedCourses.filter((c) => c.day_of_week === todayInfo.dayName),
    [sortedCourses, todayInfo.dayName]
  );

  const serverTodayMood = useMemo(
    () => moodCheckins.find((m) => m.checkin_date === todayInfo.dateKey) ?? null,
    [moodCheckins, todayInfo.dateKey]
  );

  const [selectedMood, setSelectedMood] = useState<MoodId | null>(
    serverTodayMood?.mood ?? null
  );
  const [moodMessage, setMoodMessage] = useState<string>(
    serverTodayMood?.note_message || ""
  );
  const [savingMood, setSavingMood] = useState(false);

  useEffect(() => {
    if (serverTodayMood) {
      setSelectedMood(serverTodayMood.mood);
      setMoodMessage(
        serverTodayMood.note_message || pickFreshAffirmation(serverTodayMood.mood)
      );
      return;
    }
    if (typeof window === "undefined") return;
    const saved = window.localStorage.getItem(`peen-os-mood-${todayInfo.dateKey}`) as MoodId | null;
    if (saved && MOOD_OPTIONS.some((m) => m.id === saved)) {
      setSelectedMood(saved);
      setMoodMessage((prev) => prev || pickFreshAffirmation(saved));
    }
  }, [serverTodayMood, todayInfo.dateKey]);

  async function saveMoodToServer(moodId: MoodId, message: string) {
    setSavingMood(true);
    try {
      const res = await fetch("/api/mood", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          checkin_date: todayInfo.dateKey,
          mood: moodId,
          note_message: message,
        }),
      });
      if (res.ok) {
        await onRefresh();
      }
    } catch {
      // Tetap tampil lokal jika jaringan lambat
    } finally {
      setSavingMood(false);
    }
  }

  function handleSelectMood(moodId: MoodId) {
    const freshMsg = pickFreshAffirmation(moodId, moodMessage);
    setSelectedMood(moodId);
    setMoodMessage(freshMsg);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(`peen-os-mood-${todayInfo.dateKey}`, moodId);
    }
    void saveMoodToServer(moodId, freshMsg);
  }

  function handleShuffleMoodQuote() {
    if (!selectedMood) return;
    const freshMsg = pickFreshAffirmation(selectedMood, moodMessage);
    setMoodMessage(freshMsg);
    void saveMoodToServer(selectedMood, freshMsg);
  }

  const activeMoodObj = MOOD_OPTIONS.find((m) => m.id === selectedMood) ?? null;
  const recentMoodStrip = useMemo(
    () => [...moodCheckins].slice(0, 7).reverse(),
    [moodCheckins]
  );

  // Course modal state
  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [courseForm, setCourseForm] = useState(EMPTY_COURSE_FORM);
  const [savingCourse, setSavingCourse] = useState(false);

  // Reset semester double-confirmation state
  const [resetStep, setResetStep] = useState<0 | 1 | 2>(0);
  const [resetConfirmInput, setResetConfirmInput] = useState("");
  const [resetIncludeStudy, setResetIncludeStudy] = useState(false);
  const [resetting, setResetting] = useState(false);

  // Inline new Todo form state
  const [todoForm, setTodoForm] = useState(EMPTY_TODO_FORM);
  const [savingTodo, setSavingTodo] = useState(false);
  const [todoFilter, setTodoFilter] = useState<"all" | "active" | "done">("all");

  // Edit Todo modal state
  const [editingTodo, setEditingTodo] = useState<Todo | null>(null);
  const [editTodoForm, setEditTodoForm] = useState(EMPTY_TODO_FORM);
  const [updatingTodo, setUpdatingTodo] = useState(false);

  const filteredTodos = useMemo(() => {
    return todos.filter((t) => {
      if (todoFilter === "active") return !t.is_completed;
      if (todoFilter === "done") return t.is_completed;
      return true;
    });
  }, [todos, todoFilter]);

  // --------------------------------------------------------------------------
  // Course CRUD handlers
  // --------------------------------------------------------------------------
  function openCreateCourseModal() {
    setEditingCourse(null);
    setCourseForm(EMPTY_COURSE_FORM);
    setCourseModalOpen(true);
  }

  function openEditCourseModal(course: Course) {
    setEditingCourse(course);
    setCourseForm({
      code: course.code || "",
      name: course.name,
      day_of_week: course.day_of_week,
      start_time: course.start_time,
      end_time: course.end_time,
      room: course.room || "",
      lecturer: course.lecturer || "",
    });
    setCourseModalOpen(true);
  }

  async function handleSaveCourse(e: React.FormEvent) {
    e.preventDefault();
    if (!courseForm.name.trim()) return;
    setSavingCourse(true);
    try {
      const url = editingCourse ? `/api/courses/${editingCourse.id}` : "/api/courses";
      const method = editingCourse ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(courseForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menyimpan MK.");

      setCourseModalOpen(false);
      await onRefresh();
      onNotify(
        editingCourse
          ? "MK diperbarui & otomatis tersinkronisasi ke seluruh tab!"
          : "Mata kuliah baru berhasil ditambahkan!"
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Terjadi kesalahan.", "error");
    } finally {
      setSavingCourse(false);
    }
  }

  async function handleDeleteCourse(course: Course) {
    const ok = window.confirm(
      `Hapus mata kuliah "${course.name}"?\n\nPerhatian: Semua To-Do dan Materi Perkuliahan yang terhubung dengan MK ini juga akan terhapus otomatis.`
    );
    if (!ok) return;

    try {
      const res = await fetch(`/api/courses/${course.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menghapus MK.");
      await onRefresh();
      onNotify(`Mata kuliah "${course.name}" berhasil dihapus.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal menghapus MK.", "error");
    }
  }

  // --------------------------------------------------------------------------
  // Reset Semester (Double Confirmation)
  // --------------------------------------------------------------------------
  async function handleResetSemester() {
    if (resetConfirmInput.trim().toUpperCase() !== "RESET SEMESTER") return;
    setResetting(true);
    try {
      const res = await fetch("/api/semester/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmText: "RESET SEMESTER",
          includeStudySessions: resetIncludeStudy,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal reset semester.");

      setResetStep(0);
      setResetConfirmInput("");
      setResetIncludeStudy(false);
      await onRefresh();
      onNotify("Semester berhasil direset! Selamat datang di semester baru.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal reset semester.", "error");
    } finally {
      setResetting(false);
    }
  }

  // --------------------------------------------------------------------------
  // Todo CRUD handlers
  // --------------------------------------------------------------------------
  async function handleCreateTodo(e: React.FormEvent) {
    e.preventDefault();
    const selectedCourseId = todoForm.course_id || null;
    if (!todoForm.title.trim() || !todoForm.due_at) {
      onNotify("Lengkapi Judul Tugas/Pengingat dan Tanggal/Jam Deadline.", "error");
      return;
    }

    setSavingTodo(true);
    try {
      const res = await fetch("/api/todos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          course_id: selectedCourseId,
          custom_label: selectedCourseId
            ? ""
            : todoForm.custom_label.trim() || "Pribadi / Lainnya",
          title: todoForm.title,
          notes: todoForm.notes,
          priority: todoForm.priority,
          due_at: new Date(todoForm.due_at).toISOString(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menambah tugas.");

      setTodoForm({
        course_id: todoForm.course_id,
        custom_label: "",
        title: "",
        notes: "",
        due_at: "",
        priority: "medium",
      });
      await onRefresh();
      onNotify(
        selectedCourseId
          ? "Tugas MK ditambahkan & masuk ke Daftar Deadline!"
          : "Pengingat Pribadi/Lainnya ditambahkan & akan diingatkan di Telegram!"
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal menambah tugas.", "error");
    } finally {
      setSavingTodo(false);
    }
  }

  async function handleToggleTodo(todo: Todo) {
    try {
      const res = await fetch(`/api/todos/${todo.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_completed: !todo.is_completed }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal mengubah status tugas.");
      await onRefresh();
      onNotify(todo.is_completed ? "Tugas dikembalikan ke daftar aktif." : "Tugas selesai! Keren!");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal memperbarui tugas.", "error");
    }
  }

  function openEditTodoModal(todo: Todo) {
    setEditingTodo(todo);
    setEditTodoForm({
      course_id: todo.course_id || "",
      custom_label: todo.custom_label || "",
      title: todo.title,
      notes: todo.notes || "",
      due_at: toDateTimeLocalValue(todo.due_at),
      priority: todo.priority,
    });
  }

  async function handleUpdateTodo(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTodo) return;
    setUpdatingTodo(true);
    try {
      const res = await fetch(`/api/todos/${editingTodo.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...editTodoForm,
          due_at: new Date(editTodoForm.due_at).toISOString(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memperbarui tugas.");

      setEditingTodo(null);
      await onRefresh();
      onNotify("Detail tugas berhasil diperbarui!");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal memperbarui tugas.", "error");
    } finally {
      setUpdatingTodo(false);
    }
  }

  async function handleDeleteTodo(todo: Todo) {
    const ok = window.confirm(`Hapus tugas "${todo.title}"?`);
    if (!ok) return;
    try {
      const res = await fetch(`/api/todos/${todo.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menghapus tugas.");
      await onRefresh();
      onNotify("Tugas dihapus.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Gagal menghapus tugas.", "error");
    }
  }

  return (
    <div className="space-y-8">
      {/* ====================================================================
          SAPAAN PERSONAL + RANGKUMAN HARI INI + MOOD CHECK-IN
         ==================================================================== */}
      <section className="rounded-3xl border border-pink-200/80 bg-white/90 backdrop-blur-md p-5 sm:p-6 shadow-pink-soft">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wider text-pink-600">
              {todayInfo.dateLabel}
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-rose-950">
              {todayInfo.greeting}
            </h2>
            <p className="text-sm text-rose-900/80">
              {todayCourses.length > 0 ? (
                <>
                  Hari ini ada <strong>{todayCourses.length} kelas</strong> (
                  {todayCourses.map((c) => `${c.name} ${c.start_time}`).join(", ")})
                </>
              ) : (
                <>Hari ini <strong>tidak ada jadwal kelas</strong></>
              )}{" "}
              •{" "}
              {urgentTodayDeadlines.length > 0 ? (
                <strong className="text-rose-600">
                  {urgentTodayDeadlines.length} agenda prioritas hari ini
                </strong>
              ) : (
                <span>tidak ada deadline mendesak hari ini</span>
              )}
              .
            </p>
          </div>

          <div className="space-y-2 lg:text-right">
            <p className="text-xs font-semibold text-rose-800/80">
              Lagi gimana mood hari ini?
            </p>
            <div className="flex flex-wrap lg:justify-end gap-1.5">
              {MOOD_OPTIONS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleSelectMood(m.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-xs font-bold border transition ${
                    selectedMood === m.id
                      ? "bg-gradient-to-r from-pink-500 to-rose-500 text-white border-pink-500 shadow-sm scale-[1.02]"
                      : "bg-pink-50/80 text-rose-800 border-pink-200 hover:bg-pink-100"
                  }`}
                >
                  <span>{m.emoji}</span>
                  <span>{m.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {activeMoodObj && (
          <div className="mt-4 rounded-2xl border border-pink-100 bg-gradient-to-r from-pink-50/90 via-rose-50/60 to-white px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <p className="text-xs sm:text-sm text-rose-900 leading-relaxed">
              <span className="mr-1.5">{activeMoodObj.emoji}</span>
              {moodMessage || activeMoodObj.affirmations[0]}
            </p>
            <button
              type="button"
              disabled={savingMood}
              onClick={handleShuffleMoodQuote}
              className="inline-flex items-center gap-1 self-start sm:self-center shrink-0 text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-white border border-pink-200 text-pink-700 hover:bg-pink-50 transition"
            >
              <Sparkles className="w-3 h-3" />
              Ganti Kalimat
            </button>
          </div>
        )}

        {recentMoodStrip.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-rose-800/75">
            <span className="font-semibold mr-1">Jejak mood minggu ini:</span>
            {recentMoodStrip.map((entry) => {
              const opt = MOOD_OPTIONS.find((m) => m.id === entry.mood);
              const isToday = entry.checkin_date === todayInfo.dateKey;
              return (
                <span
                  key={entry.checkin_date}
                  title={`${entry.checkin_date}: ${opt?.label ?? entry.mood}`}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${
                    isToday
                      ? "bg-pink-100/90 border-pink-300 text-rose-900 font-bold"
                      : "bg-white/80 border-pink-100 text-rose-800/80"
                  }`}
                >
                  <span>{formatShortDayIndo(entry.checkin_date)}</span>
                  <span>{opt?.emoji ?? "✨"}</span>
                </span>
              );
            })}
          </div>
        )}
      </section>

      {/* ====================================================================
          BAGIAN 1: JADWAL KULIAH (DETAIL & CRUD + RESET SEMESTER)
         ==================================================================== */}
      <section className="rounded-3xl border border-pink-200/80 bg-white/90 backdrop-blur-md p-5 sm:p-7 shadow-pink-soft">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-pink-600 bg-pink-50 border border-pink-200/70 px-3 py-1 rounded-full mb-2">
              <GraduationCap className="w-3.5 h-3.5" />
              Bagian 1 • {activeSemester ? activeSemester.name : "Master Data MK"}
            </div>
            <h2 className="font-display text-2xl font-bold text-rose-950">
              Jadwal Kuliah {activeSemester ? activeSemester.name : "Semester Ini"}
            </h2>
            <p className="text-sm text-rose-900/70 mt-0.5">
              Edit nama MK, dosen, atau jadwal di sini — otomatis sinkron ke To-Do, Deadline, dan Tab Materi.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openCreateCourseModal}
              className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-600 hover:to-rose-600 text-white font-semibold text-sm px-4 py-2.5 shadow-sm transition active:scale-[0.98]"
            >
              <Plus className="w-4 h-4" />
              Tambah MK
            </button>
            <button
              type="button"
              onClick={() => {
                const nextNum = Math.max(...semesters.map((s) => s.semester_number), 5) + 1;
                setNewSemesterNum(nextNum);
                setNewSemesterName(`Semester ${nextNum}`);
                setSemesterModalOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-2xl border border-pink-200 bg-pink-50/90 hover:bg-pink-100 text-pink-800 font-semibold text-sm px-4 py-2.5 transition"
            >
              <Archive className="w-4 h-4" />
              Arsip / Naik Semester
            </button>
            <button
              type="button"
              onClick={() => {
                setResetConfirmInput("");
                setResetIncludeStudy(false);
                setResetStep(1);
              }}
              className="inline-flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50/90 hover:bg-rose-100 text-rose-700 font-semibold text-sm px-3.5 py-2.5 transition"
            >
              <RotateCcw className="w-4 h-4" />
              Reset
            </button>
          </div>
        </div>

        {sortedCourses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-pink-300 bg-pink-50/50 p-8 text-center">
            <p className="text-rose-900 font-semibold">Belum ada jadwal mata kuliah</p>
            <p className="text-sm text-rose-800/70 mt-1">
              Klik tombol <strong>Tambah MK</strong> untuk mulai menyusun jadwal kuliah semester ini.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {sortedCourses.map((course) => (
              <div
                key={course.id}
                className="group relative rounded-2xl border border-pink-100 bg-gradient-to-br from-white via-white to-pink-50/60 p-4 shadow-sm hover:shadow-md hover:border-pink-300 transition"
              >
                <div className="flex items-start justify-between gap-2 mb-2.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full bg-pink-100 text-pink-700">
                    <Clock className="w-3.5 h-3.5" />
                    {course.day_of_week} • {course.start_time}–{course.end_time}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditCourseModal(course)}
                      title="Edit MK"
                      className="p-1.5 rounded-xl text-rose-500 hover:bg-pink-100 transition"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCourse(course)}
                      title="Hapus MK"
                      className="p-1.5 rounded-xl text-rose-400 hover:text-rose-600 hover:bg-rose-100 transition"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {course.code && (
                  <p className="text-xs font-semibold tracking-wide text-pink-600/80 uppercase">
                    {course.code}
                  </p>
                )}
                <h3 className="font-display text-lg font-bold text-rose-950 leading-snug">
                  {course.name}
                </h3>

                <div className="mt-3 pt-3 border-t border-pink-100/80 space-y-1.5 text-xs text-slate-600">
                  <div className="flex items-center gap-2">
                    <MapPin className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                    <span className="truncate">{course.room || "Ruang belum diisi"}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <User className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                    <span className="truncate">{course.lecturer || "Dosen belum diisi"}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ====================================================================
          BAGIAN 2: TO-DO LIST (TERHUBUNG DENGAN JADWAL MK)
         ==================================================================== */}
      <section className="rounded-3xl border border-pink-200/80 bg-white/90 backdrop-blur-md p-5 sm:p-7 shadow-pink-soft">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-pink-600 bg-pink-50 border border-pink-200/70 px-3 py-1 rounded-full mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              Bagian 2 • Tugas Kuliah &amp; Pengingat Lainnya
            </div>
            <h2 className="font-display text-2xl font-bold text-rose-950">
              To-Do List &amp; Pengingat
            </h2>
          </div>

          <div className="inline-flex rounded-2xl bg-pink-50/90 p-1 border border-pink-200/70 self-start">
            {(
              [
                { id: "all", label: `Semua (${todos.length})` },
                { id: "active", label: `Aktif (${sortedDeadlines.length})` },
                { id: "done", label: `Selesai (${todos.length - sortedDeadlines.length})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setTodoFilter(f.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition ${
                  todoFilter === f.id
                    ? "bg-white text-pink-700 shadow-sm"
                    : "text-rose-800/70 hover:text-rose-950"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Form Tambah Tugas */}
        <form
          onSubmit={handleCreateTodo}
          className="rounded-2xl border border-pink-100 bg-pink-50/50 p-4 mb-6"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-rose-900 mb-1">
                Mata Kuliah / Kategori *
              </label>
              <select
                value={todoForm.course_id}
                onChange={(e) => setTodoForm((prev) => ({ ...prev, course_id: e.target.value }))}
                className="w-full rounded-xl border border-pink-200 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-pink-400"
              >
                <option value="">✨ Pribadi / Lainnya (Non-MK)</option>
                {sortedCourses.map((c) => (
                  <option key={c.id} value={c.id}>
                    📘 {c.code ? `[${c.code}] ` : ""}
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-rose-900 mb-1">
                Judul Tugas / Pengingat *
              </label>
              <input
                type="text"
                required
                placeholder={
                  todoForm.course_id
                    ? "Misal: Laporan Praktikum Modul 3"
                    : "Misal: Bayar kos, Rapat organisasi, Janji dokter"
                }
                value={todoForm.title}
                onChange={(e) => setTodoForm((prev) => ({ ...prev, title: e.target.value }))}
                className="w-full rounded-xl border border-pink-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-pink-400"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-rose-900 mb-1">
                Deadline (Tanggal & Jam) *
              </label>
              <input
                type="datetime-local"
                required
                value={todoForm.due_at}
                onChange={(e) => setTodoForm((prev) => ({ ...prev, due_at: e.target.value }))}
                className="w-full rounded-xl border border-pink-200 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-pink-400"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-rose-900 mb-1">
                Prioritas
              </label>
              <select
                value={todoForm.priority}
                onChange={(e) =>
                  setTodoForm((prev) => ({
                    ...prev,
                    priority: e.target.value as PriorityLevel,
                  }))
                }
                className="w-full rounded-xl border border-pink-200 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-pink-400"
              >
                <option value="low">Rendah</option>
                <option value="medium">Sedang</option>
                <option value="high">Tinggi</option>
                <option value="urgent">Mendesak</option>
              </select>
            </div>
          </div>

          <div className="mt-3 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
            {!todoForm.course_id && (
              <input
                type="text"
                placeholder="Label kategori (misal: Pribadi, Organisasi, Tagihan)..."
                value={todoForm.custom_label}
                onChange={(e) =>
                  setTodoForm((prev) => ({ ...prev, custom_label: e.target.value }))
                }
                className="sm:w-64 rounded-xl border border-purple-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-300"
              />
            )}
            <input
              type="text"
              placeholder="Catatan tambahan opsional..."
              value={todoForm.notes}
              onChange={(e) => setTodoForm((prev) => ({ ...prev, notes: e.target.value }))}
              className="flex-1 rounded-xl border border-pink-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-pink-400"
            />
            <button
              type="submit"
              disabled={savingTodo}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-pink-500 hover:bg-pink-600 disabled:opacity-50 text-white font-semibold text-sm px-5 py-2.5 transition"
            >
              <Plus className="w-4 h-4" />
              {savingTodo ? "Menyimpan..." : "Tambah"}
            </button>
          </div>

          <p className="mt-2.5 text-[11px] text-rose-900/70 leading-relaxed">
            <strong>Efek Prioritas:</strong>{" "}
            <span className="font-semibold text-rose-700">Mendesak</span> (langsung masuk sorotan utama &amp; pengingat prioritas),{" "}
            <span className="font-semibold text-amber-700">Tinggi</span> (sorotan awal sejak H-3 &amp; urutan atas di tanggal sama),{" "}
            <span className="font-semibold text-sky-700">Sedang</span> (sorotan mulai H-1),{" "}
            <span className="font-semibold text-slate-600">Rendah</span> (urutan bawah di tanggal sama).
          </p>
        </form>

        {/* Daftar To-Do */}
        {filteredTodos.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-pink-200 p-6 text-center text-sm text-rose-900/65">
            Belum ada tugas pada filter ini.
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredTodos.map((todo) => (
              <div
                key={todo.id}
                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border p-4 transition ${
                  todo.is_completed
                    ? "border-pink-100 bg-slate-50/70 opacity-75"
                    : "border-pink-100 bg-white hover:border-pink-300"
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => handleToggleTodo(todo)}
                    title={todo.is_completed ? "Tandai belum selesai" : "Tandai selesai"}
                    className="mt-0.5 text-pink-500 hover:text-pink-600 shrink-0 transition"
                  >
                    {todo.is_completed ? (
                      <CheckCircle2 className="w-5 h-5 fill-pink-100" />
                    ) : (
                      <Circle className="w-5 h-5" />
                    )}
                  </button>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {(() => {
                        const cat = getTodoCategoryLabel(todo);
                        return (
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                              cat.isPersonal
                                ? "bg-purple-100 text-purple-700"
                                : "bg-pink-100 text-pink-700"
                            }`}
                          >
                            {cat.isPersonal ? `✨ ${cat.label}` : cat.label}
                          </span>
                        );
                      })()}
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${
                          PRIORITY_STYLES[todo.priority]
                        }`}
                      >
                        {PRIORITY_LABELS[todo.priority]}
                      </span>
                    </div>
                    <p
                      className={`font-semibold text-sm sm:text-base mt-1 ${
                        todo.is_completed ? "line-through text-slate-400" : "text-slate-800"
                      }`}
                    >
                      {todo.title}
                    </p>
                    {todo.notes && (
                      <p className="text-xs text-slate-500 mt-0.5 break-words">{todo.notes}</p>
                    )}
                    <p className="text-xs text-rose-700/80 mt-1.5 flex items-center gap-1.5">
                      <CalendarClock className="w-3.5 h-3.5" />
                      {formatDeadlineWIB(todo.due_at)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditTodoModal(todo)}
                    className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-xl bg-pink-50 hover:bg-pink-100 text-pink-700 transition"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteTodo(todo)}
                    className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ====================================================================
          BAGIAN 3: DAFTAR DEADLINE & PENGINGAT PRIORITAS
         ==================================================================== */}
      <section className="rounded-3xl border border-pink-200/80 bg-white/90 backdrop-blur-md p-5 sm:p-7 shadow-pink-soft">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-rose-600 bg-rose-50 border border-rose-200/70 px-3 py-1 rounded-full mb-2">
              <Flame className="w-3.5 h-3.5" />
              Bagian 3 • Urutan Deadline Terdekat
            </div>
            <h2 className="font-display text-2xl font-bold text-rose-950">
              Daftar Deadline & Prioritas Hari Ini
            </h2>
            <p className="text-sm text-rose-900/70 mt-0.5">
              Otomatis tersinkronisasi dari To-Do List yang belum selesai & dikirim ke Telegram tiap pukul 08.00 dan 12.00 WIB.
            </p>
          </div>

          {urgentTodayDeadlines.length > 0 && (
            <div className="rounded-2xl bg-gradient-to-r from-rose-500 to-pink-500 text-white px-4 py-2.5 text-sm font-semibold shadow-sm self-start">
              🔥 {urgentTodayDeadlines.length} tugas prioritas hari ini / H-1
            </div>
          )}
        </div>

        {sortedDeadlines.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-pink-200 bg-pink-50/40 p-8 text-center">
            <p className="text-rose-950 font-semibold">Semua deadline beres! 🎉</p>
            <p className="text-sm text-rose-900/70 mt-1">
              Tidak ada tugas tertunda saat ini. Kamu bisa istirahat atau review materi di Tab 3 Study Buddy.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {sortedDeadlines.map((todo, index) => {
              const urgency = getDeadlineUrgency(
                todo.due_at,
                new Date(),
                undefined,
                todo.priority
              );
              const badgeColor =
                urgency.level === "overdue"
                  ? "bg-red-600 text-white"
                  : urgency.level === "today"
                  ? "bg-rose-500 text-white"
                  : urgency.level === "tomorrow"
                  ? "bg-amber-500 text-white"
                  : urgency.level === "soon"
                  ? "bg-pink-100 text-pink-700"
                  : "bg-slate-100 text-slate-600";

              return (
                <div
                  key={todo.id}
                  className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition ${
                    urgency.doToday
                      ? "border-rose-300 bg-gradient-to-r from-rose-50/90 via-pink-50/70 to-white shadow-sm"
                      : "border-pink-100 bg-white"
                  }`}
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${
                        urgency.doToday
                          ? "bg-rose-500 text-white"
                          : "bg-pink-100 text-pink-700"
                      }`}
                    >
                      {index + 1}
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${badgeColor}`}>
                          {urgency.badge}
                        </span>
                        {(() => {
                          const cat = getTodoCategoryLabel(todo);
                          return (
                            <span
                              className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                                cat.isPersonal
                                  ? "text-purple-700 bg-purple-50/90 border-purple-200"
                                  : "text-rose-700 bg-white/90 border-pink-200"
                              }`}
                            >
                              {cat.isPersonal ? `✨ ${cat.label}` : cat.label}
                            </span>
                          );
                        })()}
                        <span className="text-xs font-medium text-slate-500">
                          • {urgency.remainingText}
                        </span>
                      </div>

                      <h3 className="font-bold text-rose-950 text-base mt-1.5">
                        {todo.title}
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Batas waktu: <strong>{formatDeadlineWIB(todo.due_at)}</strong> • Prioritas{" "}
                        <strong>{PRIORITY_LABELS[todo.priority]}</strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={() => openEditTodoModal(todo)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-pink-200 bg-white hover:bg-pink-50 text-pink-700 transition"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleTodo(todo)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white transition"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Selesai
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ====================================================================
          BAGIAN 4: PROGRESS TRACKER KKP / PROYEK BESAR
         ==================================================================== */}
      <ProjectsSection
        projects={projects}
        onRefresh={onRefresh}
        onNotify={onNotify}
      />

      {/* ====================================================================
          BAGIAN 5: CATATAN KILAT (STICKY NOTES PASTEL)
         ==================================================================== */}
      <QuickNotesSection
        notes={quickNotes}
        onRefresh={onRefresh}
        onNotify={onNotify}
      />

      {/* ====================================================================
          MODAL ARSIP & NAIK SEMESTER (SEMESTER 5 -> SEMESTER 6 DST.)
         ==================================================================== */}
      {semesterModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-rose-950/40 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white border border-pink-200 p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-xl font-bold text-rose-950">
                  Arsip &amp; Naik Semester
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Materi &amp; Study Buddy semester sebelumnya tetap tersimpan aman di Arsip!
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSemesterModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-pink-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {semesters.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-rose-800">
                  Daftar Semester Kamu
                </p>
                <div className="space-y-1.5">
                  {semesters.map((sem) => {
                    const countMk = courses.filter((c) => c.semester_id === sem.id).length;
                    return (
                      <div
                        key={sem.id}
                        className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-sm ${
                          sem.is_active
                            ? "bg-pink-50/90 border-pink-300"
                            : "bg-slate-50/70 border-slate-200"
                        }`}
                      >
                        <div>
                          <span className="font-bold text-rose-950">{sem.name}</span>
                          <span className="text-xs text-slate-500 ml-2">({countMk} MK)</span>
                        </div>
                        {sem.is_active ? (
                          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-pink-500 text-white">
                            Aktif Sekarang
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={switchingSemester}
                            onClick={() => void handleSwitchActiveSemester(sem.id)}
                            className="text-xs font-bold px-3 py-1.5 rounded-xl bg-white border border-pink-200 text-pink-700 hover:bg-pink-50 transition"
                          >
                            Aktifkan
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <form
              onSubmit={handleCreateNextSemester}
              className="rounded-2xl border border-pink-200 bg-pink-50/50 p-4 space-y-3"
            >
              <p className="text-xs font-bold uppercase tracking-wider text-pink-700">
                ✨ Mulai Semester Baru (Arsipkan {activeSemester?.name ?? "Semester Lama"})
              </p>
              <p className="text-xs text-rose-900/80 leading-relaxed">
                Jadwal kuliah di Tab 1 &amp; pengingat kelas Telegram akan otomatis bersih untuk semester baru, sementara seluruh materi &amp; file PPT <strong>{activeSemester?.name ?? "semester sebelumnya"}</strong> tetap bisa dibuka kapan saja di <strong>Tab Materi</strong> &amp; <strong>Study Buddy</strong>!
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-rose-900 mb-1">
                    Semester ke-
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={14}
                    value={newSemesterNum}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 6;
                      setNewSemesterNum(val);
                      setNewSemesterName(`Semester ${val}`);
                    }}
                    className="w-full rounded-xl border border-pink-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-rose-900 mb-1">
                    Nama Label Semester
                  </label>
                  <input
                    type="text"
                    required
                    value={newSemesterName}
                    onChange={(e) => setNewSemesterName(e.target.value)}
                    placeholder="Contoh: Semester 6"
                    className="w-full rounded-xl border border-pink-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                  />
                </div>
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={switchingSemester}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-600 hover:to-rose-600 text-white font-semibold text-sm px-4 py-2 shadow-sm transition disabled:opacity-60"
                >
                  <Archive className="w-4 h-4" />
                  Arsipkan &amp; Mulai {newSemesterName || "Semester Baru"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL TAMBAH / EDIT MATA KULIAH
         ==================================================================== */}
      {courseModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-rose-950/40 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white border border-pink-200 p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-xl font-bold text-rose-950">
                {editingCourse ? "Edit Mata Kuliah" : "Tambah Mata Kuliah Baru"}
              </h3>
              <button
                type="button"
                onClick={() => setCourseModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-pink-50 hover:text-rose-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCourse} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-rose-900 mb-1">
                    Kode MK (Opsional)
                  </label>
                  <input
                    type="text"
                    placeholder="IF201"
                    value={courseForm.code}
                    onChange={(e) => setCourseForm((p) => ({ ...p, code: e.target.value }))}
                    className="w-full rounded-xl border border-pink-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-rose-900 mb-1">
                    Nama Mata Kuliah *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Basis Data Lanjut"
                    value={courseForm.name}
                    onChange={(e) => setCourseForm((p) => ({ ...p, name: e.target.value }))}
                    className="w-full rounded-xl border border-pink-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-rose-900 mb-1">Hari *</label>
                  <select
                    value={courseForm.day_of_week}
                    onChange={(e) =>
                      setCourseForm((p) => ({ ...p, day_of_week: e.target.value as DayOfWeek }))
                    }
                    className="w-full rounded-xl border border-pink-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-400"
                  >
                    {DAYS_OF_WEEK.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-rose-900 mb-1">
                    Jam Mulai *
                  </label>
                  <input
                    type="time"
                    required
                    value={courseForm.start_time}
                    onChange={(e) => setCourseForm((p) => ({ ...p, start_time: e.target.value }))}
                    className="w-full rounded-xl border border-pink-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-rose-900 mb-1">
                    Jam Selesai *
                  </label>
                  <input
                    type="time"
                    required
                    value={courseForm.end_time}
                    onChange={(e) => setCourseForm((p) => ({ ...p, end_time: e.target.value }))}
                    className="w-full rounded-xl border border-pink-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-rose-900 mb-1">
                    Ruang Kelas
                  </label>
                  <input
                    type="text"
                    placeholder="Gedung B • R.304"
                    value={courseForm.room}
                    onChange={(e) => setCourseForm((p) => ({ ...p, room: e.target.value }))}
                    className="w-full rounded-xl border border-pink-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-rose-900 mb-1">
                    Nama Dosen
                  </label>
                  <input
                    type="text"
                    placeholder="Dr. Andi Pratama, M.Kom"
                    value={courseForm.lecturer}
                    onChange={(e) => setCourseForm((p) => ({ ...p, lecturer: e.target.value }))}
                    className="w-full rounded-xl border border-pink-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCourseModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingCourse}
                  className="px-5 py-2 rounded-xl text-sm font-semibold text-white bg-pink-500 hover:bg-pink-600 disabled:opacity-50"
                >
                  {savingCourse ? "Menyimpan..." : editingCourse ? "Simpan Perubahan" : "Tambah MK"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL EDIT TO-DO / DEADLINE
         ==================================================================== */}
      {editingTodo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-rose-950/40 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white border border-pink-200 p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-xl font-bold text-rose-950">Edit Tugas</h3>
              <button
                type="button"
                onClick={() => setEditingTodo(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-pink-50 hover:text-rose-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateTodo} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-rose-900 mb-1">
                  Mata Kuliah / Kategori *
                </label>
                <select
                  value={editTodoForm.course_id}
                  onChange={(e) => setEditTodoForm((p) => ({ ...p, course_id: e.target.value }))}
                  className="w-full rounded-xl border border-pink-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                >
                  <option value="">✨ Pribadi / Lainnya (Non-MK)</option>
                  {sortedCourses.map((c) => (
                    <option key={c.id} value={c.id}>
                      📘 {c.code ? `[${c.code}] ` : ""}
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              {!editTodoForm.course_id && (
                <div>
                  <label className="block text-xs font-semibold text-rose-900 mb-1">
                    Label Kategori
                  </label>
                  <input
                    type="text"
                    placeholder="Pribadi, Organisasi, Acara, Tagihan..."
                    value={editTodoForm.custom_label}
                    onChange={(e) =>
                      setEditTodoForm((p) => ({ ...p, custom_label: e.target.value }))
                    }
                    className="w-full rounded-xl border border-purple-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-300"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-rose-900 mb-1">
                  Judul Tugas *
                </label>
                <input
                  type="text"
                  required
                  value={editTodoForm.title}
                  onChange={(e) => setEditTodoForm((p) => ({ ...p, title: e.target.value }))}
                  className="w-full rounded-xl border border-pink-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-rose-900 mb-1">
                    Deadline *
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={editTodoForm.due_at}
                    onChange={(e) => setEditTodoForm((p) => ({ ...p, due_at: e.target.value }))}
                    className="w-full rounded-xl border border-pink-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-rose-900 mb-1">
                    Prioritas
                  </label>
                  <select
                    value={editTodoForm.priority}
                    onChange={(e) =>
                      setEditTodoForm((p) => ({
                        ...p,
                        priority: e.target.value as PriorityLevel,
                      }))
                    }
                    className="w-full rounded-xl border border-pink-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                  >
                    <option value="low">Rendah</option>
                    <option value="medium">Sedang</option>
                    <option value="high">Tinggi</option>
                    <option value="urgent">Mendesak</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-rose-900 mb-1">Catatan</label>
                <textarea
                  rows={2}
                  value={editTodoForm.notes}
                  onChange={(e) => setEditTodoForm((p) => ({ ...p, notes: e.target.value }))}
                  className="w-full rounded-xl border border-pink-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-400"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTodo(null)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={updatingTodo}
                  className="px-5 py-2 rounded-xl text-sm font-semibold text-white bg-pink-500 hover:bg-pink-600 disabled:opacity-50"
                >
                  {updatingTodo ? "Menyimpan..." : "Simpan Perubahan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL KONFIRMASI GANDA: RESET SEMESTER
         ==================================================================== */}
      {resetStep > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-rose-950/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-white border border-rose-200 p-6 shadow-2xl">
            <div className="flex items-center gap-3 text-rose-600 mb-3">
              <div className="p-2.5 rounded-2xl bg-rose-100">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-rose-500">
                  Konfirmasi {resetStep} dari 2
                </p>
                <h3 className="font-display text-lg font-bold text-rose-950">
                  Reset Data Semester?
                </h3>
              </div>
            </div>

            {resetStep === 1 ? (
              <div className="space-y-4">
                <p className="text-sm text-slate-600 leading-relaxed">
                  Tindakan ini akan <strong>menghapus permanen</strong> seluruh data semester ini:
                </p>
                <ul className="text-sm text-rose-900 bg-rose-50 border border-rose-100 rounded-2xl p-3.5 space-y-1 list-disc list-inside">
                  <li>Seluruh Jadwal Mata Kuliah ({courses.length} MK)</li>
                  <li>Seluruh To-Do List & Daftar Deadline ({todos.length} tugas)</li>
                  <li>Seluruh Materi Perkuliahan yang terhubung ke MK</li>
                </ul>

                <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={resetIncludeStudy}
                    onChange={(e) => setResetIncludeStudy(e.target.checked)}
                    className="mt-0.5 rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                  />
                  <span>
                    Ikut hapus juga seluruh kartu belajar di <strong>Tab 3 Study Buddy</strong>{" "}
                    (default: tidak dicentang agar catatan belajarmu tetap tersimpan).
                  </span>
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setResetStep(0)}
                    className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => setResetStep(2)}
                    className="px-4 py-2 rounded-xl text-sm font-semibold text-white bg-rose-500 hover:bg-rose-600"
                  >
                    Lanjut ke Konfirmasi Akhir
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-slate-600 leading-relaxed">
                  Untuk memastikan ini bukan klik yang tidak disengaja, ketik kalimat berikut:
                </p>
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-center font-mono text-sm font-bold text-rose-700 select-all">
                  RESET SEMESTER
                </div>
                <input
                  type="text"
                  autoFocus
                  placeholder="Ketik RESET SEMESTER di sini..."
                  value={resetConfirmInput}
                  onChange={(e) => setResetConfirmInput(e.target.value)}
                  className="w-full rounded-xl border border-rose-300 px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-rose-500"
                />

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setResetStep(1)}
                    className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Kembali
                  </button>
                  <button
                    type="button"
                    disabled={
                      resetting ||
                      resetConfirmInput.trim().toUpperCase() !== "RESET SEMESTER"
                    }
                    onClick={handleResetSemester}
                    className="px-4 py-2 rounded-xl text-sm font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-40"
                  >
                    {resetting ? "Menghapus..." : "Ya, Hapus Semua Data"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
