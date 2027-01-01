export type TabId = "home" | "materials" | "study";

export type DayOfWeek =
  | "Senin"
  | "Selasa"
  | "Rabu"
  | "Kamis"
  | "Jumat"
  | "Sabtu"
  | "Minggu";

export const DAYS_OF_WEEK: DayOfWeek[] = [
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
  "Minggu",
];

export type PriorityLevel = "low" | "medium" | "high" | "urgent";

export interface Semester {
  id: string;
  name: string;
  semester_number: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProjectMilestone {
  id: string;
  title: string;
  done: boolean;
}

export interface ProjectRevision {
  id: string;
  date: string;
  note: string;
  done: boolean;
}

export interface ProjectItem {
  id: string;
  title: string;
  category: string;
  supervisor: string;
  target_date: string | null;
  milestones: ProjectMilestone[];
  revisions: ProjectRevision[];
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface Course {
  id: string;
  semester_id?: string | null;
  code: string;
  name: string;
  day_of_week: DayOfWeek;
  start_time: string;
  end_time: string;
  room: string;
  lecturer: string;
  created_at: string;
  updated_at: string;
}

export interface Todo {
  id: string;
  course_id: string | null;
  custom_label?: string;
  title: string;
  notes: string;
  due_at: string;
  priority: PriorityLevel;
  is_completed: boolean;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  course?: Pick<Course, "id" | "code" | "name" | "lecturer" | "day_of_week" | "start_time" | "end_time" | "room"> | null;
}

export interface Material {
  id: string;
  course_id: string;
  title: string;
  notes: string;
  link_url: string;
  source: "web" | "telegram";
  created_at: string;
  updated_at: string;
  course?: Pick<Course, "id" | "code" | "name" | "lecturer"> | null;
}

export interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  mastered?: boolean;
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface QuizAttempt {
  id: string;
  score: number;
  total: number;
  percentage: number;
  grade: string;
  created_at: string;
}

export type TutorVisual =
  | {
      type: "flowchart";
      title: string;
      steps: Array<{ label: string; detail?: string }>;
    }
  | {
      type: "table";
      title: string;
      headers: string[];
      rows: string[][];
    }
  | {
      type: "barchart";
      title: string;
      unit?: string;
      items: Array<{ label: string; value: number; note?: string }>;
    };

export interface TutorMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  visual?: TutorVisual | null;
}

export interface SavedTutorNote {
  id: string;
  question: string;
  answer: string;
  visual?: TutorVisual | null;
  saved_at: string;
}

export type MoodId = "semangat" | "santai" | "capek" | "kopi";

export interface MoodCheckin {
  checkin_date: string;
  mood: MoodId;
  note_message: string;
  updated_at?: string;
}

export type NoteColor = "pink" | "cream" | "sky" | "lavender";

export interface QuickNote {
  id: string;
  title: string;
  content: string;
  color: NoteColor;
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
}

export interface StudySession {
  id: string;
  course_id: string | null;
  semester_id?: string | null;
  title: string;
  source_type: "text" | "image" | "ppt" | "pdf" | "manual";
  raw_excerpt: string;
  summary: string[];
  flashcards: FlashcardItem[];
  quiz: QuizQuestion[];
  quiz_attempts?: QuizAttempt[];
  wrong_questions?: QuizQuestion[];
  saved_tutor_notes?: SavedTutorNote[];
  created_at: string;
  updated_at: string;
}

export interface DashboardPayload {
  courses: Course[];
  todos: Todo[];
  materials: Material[];
  studySessions: StudySession[];
  quickNotes: QuickNote[];
  moodCheckins?: MoodCheckin[];
  semesters?: Semester[];
  projects?: ProjectItem[];
  configured: boolean;
}
