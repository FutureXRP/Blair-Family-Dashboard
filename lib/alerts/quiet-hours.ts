import { localMinutes, parseTimeToMinutes, zonedTime, localDateString } from "../time";
import type { Severity } from "../types";

// Quiet hours are enforced at the delivery layer, not the scheduling layer.
// A rule can fire at 11:40 PM; the sender is what holds it.

export interface QuietWindow {
  start: string; // 'HH:MM' local, e.g. '21:30'
  end: string;   // 'HH:MM' local, e.g. '06:30'
}

export const DEFAULT_QUIET: QuietWindow = { start: "21:30", end: "06:30" };

/** Is this instant inside the member's quiet window (family timezone)? */
export function inQuietHours(now: Date, window: QuietWindow, timeZone?: string): boolean {
  const mins = localMinutes(now, timeZone);
  const start = parseTimeToMinutes(window.start);
  const end = parseTimeToMinutes(window.end);
  if (start === end) return false; // zero-length window = quiet hours off
  if (start < end) return mins >= start && mins < end;
  return mins >= start || mins < end; // window crosses midnight
}

/** The next instant the quiet window opens, at or after `now`. */
export function quietWindowOpens(now: Date, window: QuietWindow, timeZone?: string): Date {
  const today = localDateString(now, timeZone);
  const candidate = zonedTime(today, window.end, timeZone as string | undefined);
  if (candidate.getTime() > now.getTime()) return candidate;
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  return zonedTime(localDateString(tomorrow, timeZone), window.end, timeZone as string | undefined);
}

export type DeliveryDecision =
  | { action: "send" }
  | { action: "hold"; until: Date }
  | { action: "skip"; reason: string };

/**
 * The delivery gate, evaluated by the sender for each queued message:
 * - stale (past its own relevance) → skipped. A late reminder is worse than none.
 * - urgent inside quiet hours → send anyway (driver reassignment, same-day cancellation).
 * - routine inside quiet hours → hold until the window opens — unless the
 *   message would already be stale by then, in which case skip now.
 */
export function deliveryGate(
  now: Date,
  severity: Severity,
  window: QuietWindow,
  relevantUntil: Date | null,
  timeZone?: string
): DeliveryDecision {
  if (relevantUntil && now.getTime() > relevantUntil.getTime()) {
    return { action: "skip", reason: "stale: past relevance window" };
  }
  if (!inQuietHours(now, window, timeZone)) return { action: "send" };
  if (severity === "urgent") return { action: "send" };
  const opens = quietWindowOpens(now, window, timeZone);
  if (relevantUntil && opens.getTime() > relevantUntil.getTime()) {
    return { action: "skip", reason: "stale: would be irrelevant when quiet hours end" };
  }
  return { action: "hold", until: opens };
}
