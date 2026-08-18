import { FAMILY_TIMEZONE } from "./types";

/** Wall-clock parts of an instant in the family timezone. */
export function localParts(d: Date, timeZone: string = FAMILY_TIMEZONE) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    weekday: "short",
  });
  const parts: Record<string, string> = {};
  for (const p of fmt.formatToParts(d)) parts[p.type] = p.value;
  return {
    year: parseInt(parts.year, 10),
    month: parseInt(parts.month, 10),
    day: parseInt(parts.day, 10),
    hour: parseInt(parts.hour, 10) % 24, // Intl can emit "24" at midnight
    minute: parseInt(parts.minute, 10),
    second: parseInt(parts.second, 10),
    weekday: parts.weekday, // 'Mon', 'Tue', ...
  };
}

/** 'YYYY-MM-DD' of an instant in the family timezone. */
export function localDateString(d: Date, timeZone: string = FAMILY_TIMEZONE): string {
  const p = localParts(d, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** Minutes past local midnight for an instant, in the family timezone. */
export function localMinutes(d: Date, timeZone: string = FAMILY_TIMEZONE): number {
  const p = localParts(d, timeZone);
  return p.hour * 60 + p.minute;
}

/** Parse 'HH:MM' or 'HH:MM:SS' into minutes past midnight. */
export function parseTimeToMinutes(t: string): number {
  const [h, m] = t.split(":");
  return parseInt(h, 10) * 60 + parseInt(m, 10);
}

/**
 * The UTC instant at which a wall-clock time occurs on a given local date in
 * the family timezone. Iterative fix-up handles DST — exact for every real
 * offset, including the fall-back hour (picks the first occurrence).
 */
export function zonedTime(dateStr: string, timeStr: string, timeZone: string = FAMILY_TIMEZONE): Date {
  const [y, mo, da] = dateStr.split("-").map((s) => parseInt(s, 10));
  const targetMinutes = parseTimeToMinutes(timeStr);
  let guess = Date.UTC(y, mo - 1, da, Math.floor(targetMinutes / 60), targetMinutes % 60);
  for (let i = 0; i < 3; i++) {
    const p = localParts(new Date(guess), timeZone);
    const gotMinutes = p.hour * 60 + p.minute;
    const dayDelta = Date.UTC(p.year, p.month - 1, p.day) - Date.UTC(y, mo - 1, da);
    const diff = dayDelta / 60000 + (gotMinutes - targetMinutes);
    if (diff === 0) break;
    guess -= diff * 60000;
  }
  return new Date(guess);
}

export function formatTime(d: Date, timeZone: string = FAMILY_TIMEZONE): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(d);
}

export function formatDay(d: Date, timeZone: string = FAMILY_TIMEZONE): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(d);
}

const DOW_TOKENS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** Is this chore due on the given local date, per its cadence? */
export function choreDueOn(cadence: string, dateStr: string, timeZone: string = FAMILY_TIMEZONE): boolean {
  if (cadence === "daily") return true;
  if (cadence === "once") return true; // 'once' chores stay due until completed
  const noon = zonedTime(dateStr, "12:00", timeZone);
  const weekday = localParts(noon, timeZone).weekday.toLowerCase().slice(0, 3);
  if (cadence === "weekly") return weekday === "sat"; // weekly chores land on Saturday
  if (cadence.startsWith("dow:")) return cadence.slice(4).toLowerCase().slice(0, 3) === weekday;
  return false;
}

export { DOW_TOKENS };
