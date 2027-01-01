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

export interface Course {
  id: string;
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

export interface TutorMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
}

export interface StudySession {
  id: string;
  course_id: string | null;
  title: string;
  source_type: "text" | "image" | "ppt" | "pdf" | "manual";
  raw_excerpt: string;
  summary: string[];
  flashcards: FlashcardItem[];
  quiz: QuizQuestion[];
  quiz_attempts?: QuizAttempt[];
  wrong_questions?: QuizQuestion[];
  created_at: string;
  updated_at: string;
}

export interface DashboardPayload {
  courses: Course[];
  todos: Todo[];
  materials: Material[];
  studySessions: StudySession[];
  configured: boolean;
}
