-- ============================================================================
-- Student OS / Dashboard Kuliah Pribadi - Supabase PostgreSQL Schema
-- Jalankan seluruh script ini di Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- Aktifkan extension untuk UUID jika belum aktif
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. Helper Trigger untuk auto-update kolom updated_at
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 2. Tabel courses (Jadwal Mata Kuliah - Sumber Utama / Master Data)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.courses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  day_of_week TEXT NOT NULL CHECK (
    day_of_week IN ('Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu')
  ),
  start_time TEXT NOT NULL, -- Format HH:MM (misal '08:00')
  end_time TEXT NOT NULL,   -- Format HH:MM (misal '10:30')
  room TEXT NOT NULL DEFAULT '',
  lecturer TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_courses_updated_at
  BEFORE UPDATE ON public.courses
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE INDEX IF NOT EXISTS idx_courses_day_time
  ON public.courses (day_of_week, start_time);

-- ============================================================================
-- 3. Tabel todos (To-Do List & Sumber Daftar Deadline)
--    ON DELETE CASCADE: Saat MK dihapus atau Reset Semester dijalankan,
--    seluruh tugas yang terhubung otomatis terhapus bersih.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.todos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID REFERENCES public.courses(id) ON DELETE CASCADE,
  custom_label TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  due_at TIMESTAMPTZ NOT NULL,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (
    priority IN ('low', 'medium', 'high', 'urgent')
  ),
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_todos_updated_at
  BEFORE UPDATE ON public.todos
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE INDEX IF NOT EXISTS idx_todos_course_id ON public.todos (course_id);
CREATE INDEX IF NOT EXISTS idx_todos_due_at ON public.todos (due_at);
CREATE INDEX IF NOT EXISTS idx_todos_is_completed ON public.todos (is_completed);

-- ============================================================================
-- 4. Tabel materials (Tab 2: Materi Perkuliahan per MK)
--    ON DELETE CASCADE: Terhubung langsung dengan ID MK di tabel courses.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  link_url TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'telegram')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_materials_updated_at
  BEFORE UPDATE ON public.materials
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE INDEX IF NOT EXISTS idx_materials_course_id ON public.materials (course_id);
CREATE INDEX IF NOT EXISTS idx_materials_created_at ON public.materials (created_at DESC);

-- ============================================================================
-- 5. Tabel study_sessions (Tab 3: Study Buddy AI - Ringkasan, Flashcard, Quiz)
--    course_id bersifat opsional dengan ON DELETE SET NULL agar koleksi
--    materi belajar Study Buddy tetap aman saat berganti semester.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.study_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID REFERENCES public.courses(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'text' CHECK (
    source_type IN ('text', 'image', 'ppt', 'pdf', 'manual')
  ),
  raw_excerpt TEXT NOT NULL DEFAULT '',
  summary JSONB NOT NULL DEFAULT '[]'::jsonb,
  flashcards JSONB NOT NULL DEFAULT '[]'::jsonb,
  quiz JSONB NOT NULL DEFAULT '[]'::jsonb,
  quiz_attempts JSONB NOT NULL DEFAULT '[]'::jsonb,
  wrong_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_study_sessions_updated_at
  BEFORE UPDATE ON public.study_sessions
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE INDEX IF NOT EXISTS idx_study_sessions_course_id
  ON public.study_sessions (course_id);
CREATE INDEX IF NOT EXISTS idx_study_sessions_created_at
  ON public.study_sessions (created_at DESC);

-- ============================================================================
-- 6. Keamanan: Aktifkan Row Level Security (RLS)
--    Aplikasi mengakses Supabase melalui Next.js API Routes menggunakan
--    SUPABASE_SERVICE_ROLE_KEY (server-side), sehingga akses publik anon
--    ditutup secara default untuk menjaga privasi data kuliah pribadi Anda.
-- ============================================================================
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.todos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_sessions ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 6B. Tabel telegram_sessions (State menu interaktif Bot Telegram)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.telegram_sessions (
  chat_id TEXT PRIMARY KEY,
  mode TEXT NOT NULL DEFAULT 'idle' CHECK (
    mode IN ('idle', 'awaiting_material_input', 'awaiting_study_input', 'awaiting_reminder_input', 'choosing_destination', 'choosing_course')
  ),
  selected_course_id UUID REFERENCES public.courses(id) ON DELETE SET NULL,
  pending_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_telegram_sessions_updated_at
  BEFORE UPDATE ON public.telegram_sessions
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.telegram_sessions ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 6C. Tabel quick_notes (Catatan Kilat / Sticky Notes di Tab 1)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.quick_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'pink' CHECK (color IN ('pink', 'cream', 'sky', 'lavender')),
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_quick_notes_updated_at
  BEFORE UPDATE ON public.quick_notes
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.quick_notes ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 6D. Kolom pengingat tepat waktu pada todos + app_settings (pg_cron + pg_net)
-- ============================================================================
ALTER TABLE public.todos
  ADD COLUMN IF NOT EXISTS reminded_soon_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reminded_due_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_todos_due_unreminded
  ON public.todos (due_at)
  WHERE is_completed = FALSE;

CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 6E. Simpan catatan pilihan Tutor AI, pengingat kelas, & Mood Check-in
-- ============================================================================
ALTER TABLE public.study_sessions
  ADD COLUMN IF NOT EXISTS saved_tutor_notes JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS last_reminded_date DATE;

CREATE TABLE IF NOT EXISTS public.mood_checkins (
  checkin_date DATE PRIMARY KEY,
  mood TEXT NOT NULL CHECK (mood IN ('semangat', 'santai', 'capek', 'kopi')),
  note_message TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_mood_checkins_updated_at
  BEFORE UPDATE ON public.mood_checkins
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.mood_checkins ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 6F. Arsip Semester (semesters) & Progress Tracker KKP / Proyek Besar (projects)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.semesters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  semester_number INTEGER NOT NULL DEFAULT 5,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_semesters_updated_at
  BEFORE UPDATE ON public.semesters
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.semesters ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS semester_id UUID REFERENCES public.semesters(id) ON DELETE SET NULL;

ALTER TABLE public.study_sessions
  ADD COLUMN IF NOT EXISTS semester_id UUID REFERENCES public.semesters(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'KKP',
  supervisor TEXT NOT NULL DEFAULT '',
  target_date DATE,
  milestones JSONB NOT NULL DEFAULT '[]'::jsonb,
  revisions JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_projects_updated_at
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 7. Fungsi RPC opsional untuk Reset Semester secara atomik
--    Menghapus semua courses (otomatis cascade ke todos & materials)
--    Note: study_sessions tetap dipertahankan (course_id -> NULL) kecuali
--    Anda memilih menghapusnya secara manual di Tab 3.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.reset_semester_data()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.todos;
  DELETE FROM public.materials;
  DELETE FROM public.courses;
END;
$$;
