"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Brain,
  CheckCircle2,
  Cloud,
  Flower2,
  Heart,
  Home,
  Loader2,
  RefreshCw,
} from "lucide-react";
import HomeTab from "@/components/HomeTab";
import MaterialsTab from "@/components/MaterialsTab";
import StudyBuddyTab from "@/components/StudyBuddyTab";
import type {
  Course,
  DashboardPayload,
  Material,
  StudySession,
  TabId,
  Todo,
} from "@/types";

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
    headerClass: "border-pink-200/80 bg-white/80",
    brandBadge: "bg-gradient-to-br from-pink-500 to-rose-500 text-white",
    brandText: "text-rose-950",
    activePill: "bg-gradient-to-r from-pink-500 to-rose-500 text-white shadow-sm",
    subtitle: "Jadwal Kuliah, To-Do List & Prioritas Deadline",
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
    subtitle: "Ringkasan Inti, Flashcard Interaktif & Mini Quiz AI",
  },
};

export default function StudentOS() {
  const [activeTab, setActiveTab] = useState<TabId>("home");
  const [courses, setCourses] = useState<Course[]>([]);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [studySessions, setStudySessions] = useState<StudySession[]>([]);
  const [configured, setConfigured] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(
    null
  );

  const showToast = useCallback((message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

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
            {/* Brand */}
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
                    Student OS
                  </h1>
                  <p className="text-xs text-slate-500 hidden sm:block">{theme.subtitle}</p>
                </div>
              </div>

              {/* Mobile refresh button */}
              <button
                type="button"
                onClick={() => loadDashboard(true)}
                disabled={refreshing}
                title="Sinkronkan data terbaru"
                className="md:hidden p-2 rounded-xl border border-slate-200/80 bg-white/80 text-slate-600 hover:bg-white transition"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
              </button>
            </div>

            {/* 3 Main Tabs */}
            <div className="flex items-center gap-2">
              <nav
                aria-label="Navigasi Utama"
                className="grid grid-cols-3 md:flex items-center gap-1.5 w-full md:w-auto rounded-2xl bg-white/75 border border-slate-200/70 p-1"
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

              {/* Desktop refresh button */}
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
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-16">
        {/* Banner jika .env.local Supabase belum diisi */}
        {!configured && (
          <div className="mb-6 rounded-3xl border border-amber-300 bg-amber-50/95 p-5 text-amber-950 shadow-sm flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
            <div className="text-sm leading-relaxed">
              <p className="font-bold">Supabase belum dikonfigurasi</p>
              <p className="mt-0.5">
                Salin file <code className="font-mono bg-white px-1.5 py-0.5 rounded">.env.example</code>{" "}
                menjadi <code className="font-mono bg-white px-1.5 py-0.5 rounded">.env.local</code>,
                isi kredensial Supabase, lalu jalankan{" "}
                <code className="font-mono bg-white px-1.5 py-0.5 rounded">supabase/schema.sql</code>{" "}
                di Supabase SQL Editor.
              </p>
            </div>
          </div>
        )}

        {/* Error banner */}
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
            <p className="text-sm font-semibold text-slate-600">
              Memuat Student OS Dashboard...
            </p>
          </div>
        ) : (
          <>
            {activeTab === "home" && (
              <HomeTab
                courses={courses}
                todos={todos}
                onRefresh={() => loadDashboard(true)}
                onNotify={showToast}
              />
            )}

            {activeTab === "materials" && (
              <MaterialsTab
                courses={courses}
                materials={materials}
                onRefresh={() => loadDashboard(true)}
                onNotify={showToast}
              />
            )}

            {activeTab === "study" && (
              <StudyBuddyTab
                studySessions={studySessions}
                onRefresh={() => loadDashboard(true)}
                onNotify={showToast}
              />
            )}
          </>
        )}
      </main>

      {/* ====================================================================
          TOAST NOTIFICATION
         ==================================================================== */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm">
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
