import { DAYS_OF_WEEK, type Course, type PriorityLevel, type Todo } from "@/types";

const DEFAULT_TZ = process.env.APP_TIMEZONE || "Asia/Jakarta";
const MS_PER_DAY = 1000 * 60 * 60 * 24;

export function getDayIndex(day: string): number {
  const idx = DAYS_OF_WEEK.indexOf(day as (typeof DAYS_OF_WEEK)[number]);
  return idx === -1 ? 99 : idx;
}

export function sortCourses(courses: Course[]): Course[] {
  return [...courses].sort((a, b) => {
    const dayDiff = getDayIndex(a.day_of_week) - getDayIndex(b.day_of_week);
    if (dayDiff !== 0) return dayDiff;
    return a.start_time.localeCompare(b.start_time);
  });
}

export function formatDeadlineWIB(isoString: string, timeZone = DEFAULT_TZ): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "-";

  const datePart = new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone,
  }).format(date);

  const timePart = new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone,
  }).format(date);

  return `${datePart} • ${timePart} WIB`;
}

export function formatShortDate(isoString: string, timeZone = DEFAULT_TZ): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone,
  }).format(date);
}

/**
 * Mengubah ISO string menjadi format value untuk <input type="datetime-local" />
 */
export function toDateTimeLocalValue(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export interface UrgencyMeta {
  level: "overdue" | "today" | "tomorrow" | "soon" | "upcoming";
  badge: string;
  remainingText: string;
  doToday: boolean;
}

function getDateKeyInTZ(date: Date, timeZone = DEFAULT_TZ): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone,
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

function dateKeyToUtcMidnightMs(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y || 1970, (m || 1) - 1, d || 1);
}

/**
 * Menghitung H-X murni berdasarkan selisih TANGGAL kalender pengumpulan (WIB),
 * bukan selisih jam/waktu MK dimulai — sehingga semua tugas di tanggal yang sama
 * selalu menampilkan H-X dan jumlah hari yang konsisten.
 */
export function getDeadlineUrgency(
  isoString: string,
  now = new Date(),
  timeZone = DEFAULT_TZ
): UrgencyMeta {
  const due = new Date(isoString);
  const diffMs = due.getTime() - now.getTime();
  const diffMinutes = Math.round(diffMs / (1000 * 60));
  const diffHours = Math.round(diffMs / (1000 * 60 * 60));

  const todayKey = getDateKeyInTZ(now, timeZone);
  const dueKey = getDateKeyInTZ(due, timeZone);
  const calendarDiffDays = Math.round(
    (dateKeyToUtcMidnightMs(dueKey) - dateKeyToUtcMidnightMs(todayKey)) / MS_PER_DAY
  );

  // Sudah melewati batas waktu pengumpulan
  if (diffMs < 0) {
    const lateDays = Math.abs(calendarDiffDays);
    const lateHours = Math.max(1, Math.abs(diffHours));
    const lateText =
      lateDays >= 1 ? `Terlewat ${lateDays} hari` : `Terlewat ${lateHours} jam`;
    return {
      level: "overdue",
      badge: "Mendesak • Terlewat",
      remainingText: lateText,
      doToday: true,
    };
  }

  // Jatuh tempo di TANGGAL HARI INI
  if (calendarDiffDays === 0) {
    const rem =
      diffMinutes < 60
        ? `Hari ini • Sisa ${Math.max(1, diffMinutes)} menit`
        : `Hari ini • Sisa ${Math.max(1, diffHours)} jam`;
    return {
      level: "today",
      badge: "Kerjakan Hari Ini",
      remainingText: rem,
      doToday: true,
    };
  }

  // Jatuh tempo BESOK (H-1 berdasarkan tanggal)
  if (calendarDiffDays === 1) {
    return {
      level: "tomorrow",
      badge: "H-1 • Besok",
      remainingText: "1 hari lagi (Besok)",
      doToday: true,
    };
  }

  // Jatuh tempo 2-3 hari lagi berdasarkan tanggal pengumpulan
  if (calendarDiffDays <= 3) {
    return {
      level: "soon",
      badge: `H-${calendarDiffDays} • Segera`,
      remainingText: `${calendarDiffDays} hari lagi`,
      doToday: false,
    };
  }

  // Jatuh tempo > 3 hari berdasarkan tanggal pengumpulan
  return {
    level: "upcoming",
    badge: `H-${calendarDiffDays}`,
    remainingText: `${calendarDiffDays} hari lagi`,
    doToday: false,
  };
}

const PRIORITY_WEIGHT: Record<PriorityLevel, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export function sortDeadlines(todos: Todo[]): Todo[] {
  return [...todos]
    .filter((t) => !t.is_completed)
    .sort((a, b) => {
      const timeDiff = new Date(a.due_at).getTime() - new Date(b.due_at).getTime();
      if (Math.abs(timeDiff) > 1000 * 60 * 60 * 6) {
        return timeDiff;
      }
      const prioDiff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
      if (prioDiff !== 0) return prioDiff;
      return timeDiff;
    });
}

export const PRIORITY_LABELS: Record<PriorityLevel, string> = {
  low: "Rendah",
  medium: "Sedang",
  high: "Tinggi",
  urgent: "Mendesak",
};
