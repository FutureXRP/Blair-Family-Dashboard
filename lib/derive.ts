import { choreDueOn, localDateString, localMinutes } from "./time";
import { netBalances } from "./settle";
import type { Chore, ChoreLog, FamilyEvent, LedgerEntry, Member } from "./types";

// Derivations shared by the pages. Pure functions — deterministic code does
// all arithmetic that reaches the UI.

/** Kid balance = banked chore earnings + ledger net. Integer cents. */
export function memberBalanceCents(
  memberId: string,
  chores: Chore[],
  choreLog: ChoreLog[],
  ledger: LedgerEntry[]
): number {
  const valueByChore = new Map(chores.map((c) => [c.id, { value: c.value_cents, member: c.member_id }]));
  let earnings = 0;
  for (const log of choreLog) {
    if (!log.completed_at) continue;
    const chore = valueByChore.get(log.chore_id);
    if (chore && chore.member === memberId) earnings += chore.value;
  }
  return earnings + (netBalances(ledger).get(memberId) ?? 0);
}

/** Chores due for a member on a local date, with completion state. */
export function choresDueOn(
  dateStr: string,
  chores: Chore[],
  choreLog: ChoreLog[]
): { chore: Chore; done: boolean }[] {
  return chores
    .filter((c) => c.active && choreDueOn(c.cadence, dateStr))
    .map((chore) => ({
      chore,
      done: choreLog.some((l) => l.chore_id === chore.id && l.occurrence === dateStr && l.completed_at),
    }));
}

/** Consecutive-day completion streak for a chore, counting back from today. */
export function choreStreak(choreId: string, choreLog: ChoreLog[], today: string): number {
  const completed = new Set(
    choreLog.filter((l) => l.chore_id === choreId && l.completed_at).map((l) => l.occurrence)
  );
  let streak = 0;
  const d = new Date(`${today}T12:00:00Z`);
  for (;;) {
    const ds = d.toISOString().slice(0, 10);
    if (completed.has(ds)) {
      streak++;
      d.setUTCDate(d.getUTCDate() - 1);
    } else if (ds === today) {
      // today not done yet doesn't break yesterday's streak
      d.setUTCDate(d.getUTCDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

export interface Interval {
  startMin: number;
  endMin: number;
}

/**
 * Time windows today where two or more driver assignments overlap — the
 * shaded column across all runway lanes.
 */
export function driverOverlapIntervals(events: FamilyEvent[], todayStr: string): Interval[] {
  const drives = events.filter(
    (e) => e.driver_id && !e.canceled_at && localDateString(new Date(e.starts_at)) === todayStr
  );
  const edges: { min: number; delta: number }[] = [];
  for (const e of drives) {
    edges.push({ min: localMinutes(new Date(e.starts_at)), delta: 1 });
    edges.push({ min: localMinutes(new Date(e.ends_at)), delta: -1 });
  }
  edges.sort((a, b) => a.min - b.min || b.delta - a.delta);
  const intervals: Interval[] = [];
  let depth = 0;
  let openAt: number | null = null;
  for (const edge of edges) {
    depth += edge.delta;
    if (depth >= 2 && openAt === null) openAt = edge.min;
    if (depth < 2 && openAt !== null) {
      if (edge.min > openAt) intervals.push({ startMin: openAt, endMin: edge.min });
      openAt = null;
    }
  }
  return intervals;
}

/** Events on a local date, oldest first, canceled excluded. */
export function eventsOn(events: FamilyEvent[], dateStr: string): FamilyEvent[] {
  return events
    .filter((e) => !e.canceled_at && localDateString(new Date(e.starts_at)) === dateStr)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

export function memberById(members: Member[]): Map<string, Member> {
  return new Map(members.map((m) => [m.id, m]));
}

/** School/work/church are fixed and uninteresting: dashed outlines on the runway. */
export function isOutlineKind(kind: string): boolean {
  return kind === "school" || kind === "work" || kind === "church";
}
