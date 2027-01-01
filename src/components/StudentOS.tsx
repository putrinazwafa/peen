"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Brain,
  CheckCircle2,
  Cloud,
  Download,
  Flower2,
  Heart,
  Home,
  Loader2,
  RefreshCw,
  Smartphone,
  X,
} from "lucide-react";
import HomeTab from "@/components/HomeTab";
import MaterialsTab from "@/components/MaterialsTab";
import StudyBuddyTab from "@/components/StudyBuddyTab";
import type {
  Course,
  DashboardPayload,
  Material,
  MoodCheckin,
  ProjectItem,
  QuickNote,
  Semester,
  StudySession,
  TabId,
  Todo,
} from "@/types";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const TAB_THEME: Record<
  TabId,
  {
    bgClass: string;
    headerClass: string;
    brandBadge: string;
    brandText: string;
    activePill: string;
    subtitle: string;
  }
> = {
  home: {
    bgClass: "theme-pink-floral",
    headerClass: "border-pink-200/80 bg-white/85",
    brandBadge: "bg-gradient-to-br from-pink-500 to-rose-500 text-white",
    brandText: "text-rose-950",
    activePill: "bg-gradient-to-r from-pink-500 to-rose-500 text-white shadow-sm",
    subtitle: "Jadwal Kuliah, Pengingat & Catatan Kilat Peen",
  },
  materials: {
    bgClass: "theme-cream-hearts",
    headerClass: "border-[#E3CCB4] bg-[#FFFDF9]/85",
    brandBadge: "bg-gradient-to-br from-[#8B5A3C] to-[#6B4226] text-[#FFF8F0]",
    brandText: "text-[#4A2C1D]",
    activePill: "bg-gradient-to-r from-[#8B5A3C] to-[#6F452E] text-[#FFFDF9] shadow-sm",
    subtitle: "Arsip Materi Perkuliahan & Google Drive per MK",
  },
  study: {
    bgClass: "theme-sky-clouds",
    headerClass: "border-sky-200/80 bg-white/85",
    brandBadge: "bg-gradient-to-br from-sky-500 to-blue-500 text-white",
    brandText: "text-slate-900",
    activePill: "bg-gradient-to-r from-sky-500 to-blue-500 text-white shadow-sm",
    subtitle: "Ringkasan, Flashcard 3D, Mini Quiz & Tutor AI",
  },
};

export default function StudentOS() {
  const [activeTab, setActiveTab] = useState<TabId>("home");
  const [courses, setCourses] = useState<Course[]>([]);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [studySessions, setStudySessions] = useState<StudySession[]>([]);
  const [quickNotes, setQuickNotes] = useState<QuickNote[]>([]);
  const [moodCheckins, setMoodCheckins] = useState<MoodCheckin[]>([]);
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [configured, setConfigured] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(
    null
  );

  // PWA Install Prompt state
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);

  const showToast = useCallback((message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    setIsStandalone(standalone);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
  }, []);

  async function handleInstallClick() {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        showToast("Peen OS berhasil ditambahkan ke layar utama!");
        setDeferredPrompt(null);
      }
      return;
    }
    setInstallGuideOpen(true);
  }

  const loadDashboard = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      const data = (await res.json()) as DashboardPayload & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Gagal memuat data dari server.");
      }

      setConfigured(data.configured);
      setCourses(data.courses ?? []);
      setTodos(data.todos ?? []);
      setMaterials(data.materials ?? []);
      setStudySessions(data.studySessions ?? []);
      setQuickNotes(data.quickNotes ?? []);
      setMoodCheckins(data.moodCheckins ?? []);
      setSemesters(data.semesters ?? []);
      setProjects(data.projects ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal terhubung ke server.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard(false);
  }, [loadDashboard]);

  const theme = TAB_THEME[activeTab];
  const activeTodoCount = todos.filter((t) => !t.is_completed).length;
  const activeSemester = semesters.find((s) => s.is_active) ?? semesters[0] ?? null;

  return (
    <div className={`min-h-screen transition-colors duration-500 ${theme.bgClass}`}>
      {/* ====================================================================
          TOP NAVIGATION HEADER (RESPONSIF LAPTOP & HP)
         ==================================================================== */}
      <header
        className={`sticky top-0 z-40 border-b backdrop-blur-lg transition-colors duration-300 ${theme.headerClass}`}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            {/* Brand: Peen OS */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-2xl flex items-center justify-center shadow-sm transition-colors ${theme.brandBadge}`}
                >
                  {activeTab === "home" && <Flower2 className="w-5 h-5" />}
                  {activeTab === "materials" && <Heart className="w-5 h-5 fill-current" />}
                  {activeTab === "study" && <Cloud className="w-5 h-5 fill-current" />}
                </div>
                <div>
                  <h1 className={`font-display text-lg sm:text-xl font-bold leading-tight ${theme.brandText}`}>
                    Peen OS
                  </h1>
                  <p className="text-xs text-slate-500 hidden sm:block">{theme.subtitle}</p>
                </div>
              </div>

              {/* Mobile actions: Install PWA + Refresh */}
              <div className="flex md:hidden items-center gap-1.5">
                {!isStandalone && (
                  <button
                    type="button"
                    onClick={() => void handleInstallClick()}
                    title="Pasang Peen OS di Layar Utama HP"
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-pink-200 bg-pink-50 text-pink-700 text-xs font-bold transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    App
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => loadDashboard(true)}
                  disabled={refreshing}
                  title="Sinkronkan data terbaru"
                  className="p-2 rounded-xl border border-slate-200/80 bg-white/80 text-slate-600 hover:bg-white transition"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>

            {/* 3 Main Tabs (Desktop) + Desktop Install & Refresh */}
            <div className="hidden md:flex items-center gap-2">
              <nav
                aria-label="Navigasi Utama"
                className="flex items-center gap-1.5 rounded-2xl bg-white/75 border border-slate-200/70 p-1"
              >
                <button
                  type="button"
                  onClick={() => setActiveTab("home")}
                  className={`flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition ${
                    activeTab === "home"
                      ? TAB_THEME.home.activePill
                      : "text-slate-600 hover:bg-pink-50 hover:text-pink-700"
                  }`}
                >
                  <Home className="w-4 h-4 shrink-0" />
                  <span className="truncate">Home</span>
                  {activeTodoCount > 0 && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                        activeTab === "home"
                          ? "bg-white/25 text-white"
                          : "bg-pink-100 text-pink-700"
                      }`}
                    >
                      {activeTodoCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("materials")}
                  className={`flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition ${
                    activeTab === "materials"
                      ? TAB_THEME.materials.activePill
                      : "text-slate-600 hover:bg-[#F7EDE2] hover:text-[#7F4F24]"
                  }`}
                >
                  <BookOpen className="w-4 h-4 shrink-0" />
                  <span className="truncate">Materi</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                      activeTab === "materials"
                        ? "bg-white/25 text-white"
                        : "bg-[#EFE1D1] text-[#7F4F24]"
                    }`}
                  >
                    {materials.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("study")}
                  className={`flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition ${
                    activeTab === "study"
                      ? TAB_THEME.study.activePill
                      : "text-slate-600 hover:bg-sky-50 hover:text-sky-700"
                  }`}
                >
                  <Brain className="w-4 h-4 shrink-0" />
                  <span className="truncate">Study Buddy</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                      activeTab === "study"
                        ? "bg-white/25 text-white"
                        : "bg-sky-100 text-sky-700"
                    }`}
                  >
                    {studySessions.length}
                  </span>
                </button>
              </nav>

              {!isStandalone && (
                <button
                  type="button"
                  onClick={() => void handleInstallClick()}
                  title="Pasang Peen OS sebagai Aplikasi di HP / Laptop"
                  className="hidden md:inline-flex items-center gap-1.5 px-3 py-2.5 rounded-2xl border border-pink-200 bg-pink-50/90 hover:bg-pink-100 text-pink-700 text-xs font-bold transition shrink-0"
                >
                  <Smartphone className="w-4 h-4" />
                  Install App
                </button>
              )}

              <button
                type="button"
                onClick={() => loadDashboard(true)}
                disabled={refreshing}
                title="Sinkronkan data terbaru dari Supabase & Telegram"
                className="hidden md:inline-flex items-center justify-center p-2.5 rounded-2xl border border-slate-200/80 bg-white/80 hover:bg-white text-slate-600 transition"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* ====================================================================
          MAIN CONTENT AREA
         ==================================================================== */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 pb-28 md:pb-16">
        {!configured && (
          <div className="mb-6 rounded-3xl border border-amber-300 bg-amber-50/95 p-5 text-amber-950 shadow-sm flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
            <div className="text-sm leading-relaxed">
              <p className="font-bold">Supabase belum dikonfigurasi</p>
              <p className="mt-0.5">
                Lengkapi Environment Variables Supabase dan jalankan{" "}
                <code className="font-mono bg-white px-1.5 py-0.5 rounded">supabase/schema.sql</code>.
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="mb-6 rounded-3xl border border-rose-300 bg-rose-50/95 p-4 text-rose-900 text-sm flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => loadDashboard(false)}
              className="text-xs font-bold px-3 py-1.5 rounded-xl bg-white border border-rose-200 hover:bg-rose-100"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {loading ? (
          <div className="rounded-3xl border border-white/80 bg-white/80 backdrop-blur-md p-16 text-center shadow-soft">
            <Loader2 className="w-8 h-8 animate-spin text-slate-400 mx-auto mb-3" />
            <p className="text-sm font-semibold text-slate-600">Memuat Peen OS...</p>
          </div>
        ) : (
          <>
            {activeTab === "home" && (
              <HomeTab
                courses={courses}
                todos={todos}
                quickNotes={quickNotes}
                moodCheckins={moodCheckins}
                semesters={semesters}
                activeSemester={activeSemester}
                projects={projects}
                onRefresh={() => loadDashboard(true)}
                onNotify={showToast}
              />
            )}

            {activeTab === "materials" && (
              <MaterialsTab
                courses={courses}
                materials={materials}
                semesters={semesters}
                activeSemester={activeSemester}
                onRefresh={() => loadDashboard(true)}
                onNotify={showToast}
              />
            )}

            {activeTab === "study" && (
              <StudyBuddyTab
                studySessions={studySessions}
                semesters={semesters}
                activeSemester={activeSemester}
                onRefresh={() => loadDashboard(true)}
                onNotify={showToast}
              />
            )}
          </>
        )}
      </main>

      {/* ====================================================================
          MODAL PANDUAN INSTALL PWA KE LAYAR UTAMA HP
         ==================================================================== */}
      {installGuideOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-white border border-pink-200 p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <img
                  src="/icon-192.png"
                  alt="Peen OS"
                  className="w-10 h-10 rounded-2xl shadow-sm border border-pink-100"
                />
                <div>
                  <h3 className="font-display text-lg font-bold text-rose-950">
                    Pasang Peen OS di HP
                  </h3>
                  <p className="text-xs text-slate-500">Buka layar penuh seperti aplikasi asli!</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInstallGuideOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-pink-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-sm text-slate-700">
              <div className="rounded-2xl bg-pink-50/70 border border-pink-100 p-3.5">
                <p className="font-bold text-rose-950 mb-1">📱 Android (Chrome):</p>
                <p className="text-xs leading-relaxed">
                  Klik ikon <strong>titik tiga (⋮)</strong> di pojok kanan atas Chrome → pilih{" "}
                  <strong>Tambahkan ke layar utama / Install app</strong> → klik <strong>Install</strong>.
                </p>
              </div>
              <div className="rounded-2xl bg-sky-50/70 border border-sky-100 p-3.5">
                <p className="font-bold text-slate-900 mb-1">🍎 iPhone (Safari):</p>
                <p className="text-xs leading-relaxed">
                  Klik ikon <strong>Share (kotak panah ke atas)</strong> di bagian bawah Safari →
                  pilih <strong>Add to Home Screen / Tambah ke Layar Utama</strong> → klik{" "}
                  <strong>Add</strong>.
                </p>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setInstallGuideOpen(false)}
                className="px-5 py-2 rounded-xl text-sm font-semibold text-white bg-pink-500 hover:bg-pink-600"
              >
                Oke, Mengerti!
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MOBILE / PWA BOTTOM NAVIGATION BAR (KHUSUS HP & APLIKASI TERINSTALL)
         ==================================================================== */}
      <nav
        aria-label="Navigasi Bawah HP"
        className={`md:hidden fixed bottom-0 inset-x-0 z-40 border-t backdrop-blur-xl shadow-[0_-6px_24px_rgba(15,23,42,0.08)] px-3 pt-2 pb-[max(0.6rem,env(safe-area-inset-bottom))] transition-colors duration-300 ${theme.headerClass}`}
      >
        <div className="grid grid-cols-3 gap-1.5 max-w-md mx-auto">
          <button
            type="button"
            onClick={() => {
              setActiveTab("home");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className={`relative flex flex-col items-center justify-center gap-1 py-2 px-2 rounded-2xl transition ${
              activeTab === "home"
                ? "bg-gradient-to-r from-pink-500 to-rose-500 text-white shadow-sm"
                : "text-slate-600 hover:bg-pink-50/70"
            }`}
          >
            <div className="relative">
              <Home className="w-5 h-5" />
              {activeTodoCount > 0 && (
                <span
                  className={`absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center ${
                    activeTab === "home"
                      ? "bg-white text-pink-600"
                      : "bg-pink-500 text-white"
                  }`}
                >
                  {activeTodoCount}
                </span>
              )}
            </div>
            <span className="text-[11px] font-bold leading-none">Home</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("materials");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className={`relative flex flex-col items-center justify-center gap-1 py-2 px-2 rounded-2xl transition ${
              activeTab === "materials"
                ? "bg-gradient-to-r from-[#8D5B34] to-[#6F4322] text-white shadow-sm"
                : "text-slate-600 hover:bg-[#F7EDE2]/70"
            }`}
          >
            <div className="relative">
              <BookOpen className="w-5 h-5" />
              {materials.length > 0 && (
                <span
                  className={`absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center ${
                    activeTab === "materials"
                      ? "bg-white text-[#7F4F24]"
                      : "bg-[#8D5B34] text-white"
                  }`}
                >
                  {materials.length}
                </span>
              )}
            </div>
            <span className="text-[11px] font-bold leading-none">Materi</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("study");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className={`relative flex flex-col items-center justify-center gap-1 py-2 px-2 rounded-2xl transition ${
              activeTab === "study"
                ? "bg-gradient-to-r from-sky-500 to-blue-500 text-white shadow-sm"
                : "text-slate-600 hover:bg-sky-50/70"
            }`}
          >
            <div className="relative">
              <Brain className="w-5 h-5" />
              {studySessions.length > 0 && (
                <span
                  className={`absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center ${
                    activeTab === "study"
                      ? "bg-white text-sky-600"
                      : "bg-sky-500 text-white"
                  }`}
                >
                  {studySessions.length}
                </span>
              )}
            </div>
            <span className="text-[11px] font-bold leading-none">Study Buddy</span>
          </button>
        </div>
      </nav>

      {/* ====================================================================
          TOAST NOTIFICATION
         ==================================================================== */}
      {toast && (
        <div className="fixed bottom-24 md:bottom-5 right-4 md:right-5 left-4 md:left-auto z-50 md:max-w-sm">
          <div
            className={`flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-semibold shadow-xl border ${
              toast.type === "error"
                ? "bg-rose-600 text-white border-rose-500"
                : "bg-slate-900 text-white border-slate-800"
            }`}
          >
            {toast.type === "error" ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
        </div>
      )}
    </div>
  );
}
