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
 * dan memadukannya dengan Tingkat Prioritas:
 * - urgent (Mendesak): selalu disorot "Kerjakan Terlebih Dahulu" kapan pun deadline-nya
 * - high (Tinggi): mulai disorot prioritas lebih awal sejak H-3
 * - medium (Sedang): mulai disorot prioritas saat H-1 / Hari Ini
 * - low (Rendah): disorot hanya saat Hari Ini / Terlewat
 */
export function getDeadlineUrgency(
  isoString: string,
  now = new Date(),
  timeZone = DEFAULT_TZ,
  priority: PriorityLevel = "medium"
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
      badge: priority === "urgent" ? "Mendesak • H-1 Besok" : "H-1 • Besok",
      remainingText: "1 hari lagi (Besok)",
      doToday: priority !== "low",
    };
  }

  // Jatuh tempo 2-3 hari lagi berdasarkan tanggal pengumpulan
  if (calendarDiffDays <= 3) {
    const earlySpotlight = priority === "urgent" || priority === "high";
    return {
      level: "soon",
      badge:
        priority === "urgent"
          ? `Mendesak • H-${calendarDiffDays}`
          : priority === "high"
          ? `Prioritas Tinggi • H-${calendarDiffDays}`
          : `H-${calendarDiffDays} • Segera`,
      remainingText: `${calendarDiffDays} hari lagi`,
      doToday: earlySpotlight,
    };
  }

  // Jatuh tempo > 3 hari berdasarkan tanggal pengumpulan
  return {
    level: priority === "urgent" ? "soon" : "upcoming",
    badge: priority === "urgent" ? `Mendesak • H-${calendarDiffDays}` : `H-${calendarDiffDays}`,
    remainingText: `${calendarDiffDays} hari lagi`,
    doToday: priority === "urgent",
  };
}

const PRIORITY_WEIGHT: Record<PriorityLevel, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

/**
 * Mengurutkan Daftar Deadline:
 * 1. Tugas Mendesak (urgent) atau yang sudah terlewat/hari ini diprioritaskan di atas
 * 2. Berdasarkan tanggal kalender pengumpulan terdekat (WIB)
 * 3. Untuk tugas di TANGGAL YANG SAMA -> diurutkan berdasarkan Prioritas (Mendesak > Tinggi > Sedang > Rendah)
 * 4. Jika prioritas juga sama -> diurutkan berdasarkan jam pengumpulan terdekat
 */
export function sortDeadlines(todos: Todo[], timeZone = DEFAULT_TZ): Todo[] {
  return [...todos]
    .filter((t) => !t.is_completed)
    .sort((a, b) => {
      const aDateKey = getDateKeyInTZ(new Date(a.due_at), timeZone);
      const bDateKey = getDateKeyInTZ(new Date(b.due_at), timeZone);

      if (aDateKey !== bDateKey) {
        return aDateKey.localeCompare(bDateKey);
      }

      // Di tanggal pengumpulan yang sama -> prioritas lebih tinggi selalu di atas!
      const prioDiff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
      if (prioDiff !== 0) return prioDiff;

      return new Date(a.due_at).getTime() - new Date(b.due_at).getTime();
    });
}

export const PRIORITY_LABELS: Record<PriorityLevel, string> = {
  low: "Rendah",
  medium: "Sedang",
  high: "Tinggi",
  urgent: "Mendesak",
};

const ID_MONTHS: Record<string, number> = {
  jan: 1,
  januari: 1,
  feb: 2,
  februari: 2,
  mar: 3,
  maret: 3,
  apr: 4,
  april: 4,
  mei: 5,
  may: 5,
  jun: 6,
  juni: 6,
  jul: 7,
  juli: 7,
  agu: 8,
  agt: 8,
  agustus: 8,
  aug: 8,
  sep: 9,
  sept: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  oct: 10,
  nov: 11,
  november: 11,
  des: 12,
  desember: 12,
  dec: 12,
};

/**
 * Mengurai input tanggal/jam fleksibel berbahasa Indonesia (WIB / UTC+7),
 * contoh: "besok 19:00", "hari ini 15.30", "lusa", "10 Jan 14:00", "10/01 18:00", "2027-01-10 09:00"
 */
export function parseIndonesianReminderDate(
  rawInput: string,
  now = new Date()
): Date | null {
  const input = rawInput.trim().toLowerCase();
  if (!input) return null;

  // Ekstrak jam (opsional): "19:00", "19.30", "jam 9", default 09:00 WIB
  let hour = 9;
  let minute = 0;
  const timeMatch = input.match(/\b(?:jam\s*)?(\d{1,2})[:.](\d{2})\b/);
  if (timeMatch) {
    hour = Math.min(23, Math.max(0, Number(timeMatch[1])));
    minute = Math.min(59, Math.max(0, Number(timeMatch[2])));
  } else {
    const simpleHourMatch = input.match(/\bjam\s*(\d{1,2})\b/);
    if (simpleHourMatch) {
      hour = Math.min(23, Math.max(0, Number(simpleHourMatch[1])));
    }
  }

  const todayKey = getDateKeyInTZ(now, "Asia/Jakarta");
  const [nowY, nowM, nowD] = todayKey.split("-").map(Number);

  const makeWibDate = (y: number, m: number, d: number, h: number, min: number) => {
    const pad = (n: number) => String(n).padStart(2, "0");
    const iso = `${y}-${pad(m)}-${pad(d)}T${pad(h)}:${pad(min)}:00+07:00`;
    const parsed = new Date(iso);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  };

  if (input.includes("hari ini") || input.includes("today")) {
    return makeWibDate(nowY, nowM, nowD, hour, minute);
  }
  if (input.includes("besok") || input.includes("tomorrow")) {
    const d = new Date(Date.UTC(nowY, nowM - 1, nowD + 1));
    return makeWibDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), hour, minute);
  }
  if (input.includes("lusa")) {
    const d = new Date(Date.UTC(nowY, nowM - 1, nowD + 2));
    return makeWibDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), hour, minute);
  }

  // Format ISO: YYYY-MM-DD
  const isoMatch = input.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (isoMatch) {
    return makeWibDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]), hour, minute);
  }

  // Format DD/MM atau DD/MM/YYYY atau DD-MM-YYYY
  const slashMatch = input.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (slashMatch) {
    const d = Number(slashMatch[1]);
    const m = Number(slashMatch[2]);
    let y = slashMatch[3] ? Number(slashMatch[3]) : nowY;
    if (y < 100) y += 2000;
    return makeWibDate(y, m, d, hour, minute);
  }

  // Format "10 Jan" atau "10 Januari 2027"
  const monthRegex = new RegExp(
    `\\b(\\d{1,2})\\s+(${Object.keys(ID_MONTHS).join("|")})(?:\\s+(\\d{4}))?\\b`,
    "i"
  );
  const textDateMatch = input.match(monthRegex);
  if (textDateMatch) {
    const d = Number(textDateMatch[1]);
    const m = ID_MONTHS[textDateMatch[2].toLowerCase()];
    const y = textDateMatch[3] ? Number(textDateMatch[3]) : nowY;
    if (m) {
      return makeWibDate(y, m, d, hour, minute);
    }
  }

  return null;
}
