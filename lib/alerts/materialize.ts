import { idempotencyKey } from "./idempotency";
import {
  gameReminderCopy,
  driverPingCopy,
  apptReminderCopy,
  choreNudgeCopy,
  moneySummaryCopy,
  budgetOverspendCopy,
  dinnerGapsCopy,
} from "./copy";
import { choreDueOn, localDateString, localParts, zonedTime } from "../time";
import { netBalances, settleUp } from "../settle";
import type {
  AlertChannel,
  AlertRule,
  BudgetCategory,
  BudgetEntry,
  Channel,
  Chore,
  ChoreLog,
  DinnerPlan,
  FamilyEvent,
  LedgerEntry,
  Member,
  Severity,
} from "../types";

// The materializer is a pure function over a data snapshot. The tick route
// fetches the snapshot, calls this, and INSERTs the candidates with
// ON CONFLICT (idempotency_key) DO NOTHING — so overlapping cron ticks and
// manual replays are harmless by construction.

export interface OutboxCandidate {
  idempotency_key: string;
  rule_id: string;
  member_id: string;
  channel: Channel;
  destination: string;
  subject: string | null;
  body: string;
  severity: Severity;
  relevant_until: string | null;
  scheduled_for: string;
  status: "queued";
}

export interface Snapshot {
  now: Date;
  rules: AlertRule[];
  members: Member[];
  channels: AlertChannel[];
  events: FamilyEvent[]; // upcoming events in the horizon
  chores: Chore[];
  choreLog: ChoreLog[]; // today's occurrences
  ledger: LedgerEntry[];
  budgetCategories: BudgetCategory[];
  budgetEntries: BudgetEntry[];
  dinnerPlans: DinnerPlan[]; // next 7 days
}

/** How far ahead of scheduled_for a candidate is written to the outbox. */
const HORIZON_MS = 30 * 60 * 1000;

function destinationFor(member: Member, channel: Channel): string | null {
  if (channel === "sms") return member.phone_e164;
  if (channel === "email") return member.email;
  if (channel === "push") return `push:${member.id}`;
  return null;
}

function channelEnabled(channels: AlertChannel[], memberId: string, channel: Channel): boolean {
  return channels.some((c) => c.member_id === memberId && c.channel === channel && c.enabled);
}

/** Expand 'driver' / 'assignee' tokens to real member ids. */
function resolveAudience(audience: string[], subject: { driver_id?: string | null; member_id?: string | null }): string[] {
  const ids = new Set<string>();
  for (const token of audience) {
    if (token === "driver") {
      if (subject.driver_id) ids.add(subject.driver_id);
    } else if (token === "assignee") {
      if (subject.member_id) ids.add(subject.member_id);
    } else {
      ids.add(token);
    }
  }
  return [...ids];
}

export function materialize(snap: Snapshot): OutboxCandidate[] {
  const out: OutboxCandidate[] = [];
  const memberById = new Map(snap.members.map((m) => [m.id, m]));
  const nowMs = snap.now.getTime();

  const push = (args: {
    rule: AlertRule;
    subjectType: string;
    subjectId: string;
    occurrenceDate: string;
    audience: string[];
    subject: string | null;
    smsBody: string;
    emailBody: string;
    scheduledFor: Date;
    relevantUntil: Date | null;
  }) => {
    // Only materialize inside the horizon; the sender fires at scheduled_for.
    if (args.scheduledFor.getTime() > nowMs + HORIZON_MS) return;
    if (args.relevantUntil && nowMs > args.relevantUntil.getTime()) return;
    for (const memberId of args.audience) {
      const member = memberById.get(memberId);
      if (!member) continue;
      for (const channel of args.rule.channels) {
        // A rule can request SMS; the person's toggle wins.
        if (!channelEnabled(snap.channels, memberId, channel)) continue;
        const destination = destinationFor(member, channel);
        if (!destination) continue; // no address on file — nothing to queue
        out.push({
          idempotency_key: idempotencyKey(args.rule.id, args.subjectType, args.subjectId, args.occurrenceDate, memberId, channel),
          rule_id: args.rule.id,
          member_id: memberId,
          channel,
          destination,
          subject: channel === "email" ? args.subject : null,
          body: channel === "email" ? args.emailBody : args.smsBody,
          severity: args.rule.severity,
          relevant_until: args.relevantUntil ? args.relevantUntil.toISOString() : null,
          scheduled_for: args.scheduledFor.toISOString(),
          status: "queued",
        });
      }
    }
  };

  for (const rule of snap.rules) {
    if (!rule.enabled) continue;

    if (rule.watch === "game" || rule.watch === "appt" || rule.watch === "practice") {
      for (const ev of snap.events) {
        if (ev.kind !== rule.watch || ev.canceled_at) continue;
        const starts = new Date(ev.starts_at);
        const member = memberById.get(ev.member_id);
        if (!member) continue;
        const driver = ev.driver_id ? memberById.get(ev.driver_id) : null;
        const copy =
          rule.watch === "appt"
            ? apptReminderCopy({ title: ev.title, memberName: member.name, startsAt: starts, location: ev.location })
            : gameReminderCopy({
                title: ev.title,
                memberName: member.name,
                startsAt: starts,
                location: ev.location,
                driverName: driver?.name ?? null,
              });
        push({
          rule,
          subjectType: "event",
          subjectId: ev.id,
          occurrenceDate: localDateString(starts),
          audience: resolveAudience(rule.audience, ev),
          subject: copy.subject,
          smsBody: copy.sms,
          emailBody: copy.email,
          scheduledFor: new Date(starts.getTime() - rule.lead_minutes * 60 * 1000),
          relevantUntil: starts, // a reminder for an event that already started is worse than none
        });
      }
    }

    if (rule.watch === "driver") {
      for (const ev of snap.events) {
        if (!ev.driver_id || ev.canceled_at) continue;
        const starts = new Date(ev.starts_at);
        const member = memberById.get(ev.member_id);
        const driver = memberById.get(ev.driver_id);
        if (!member || !driver) continue;
        const copy = driverPingCopy({
          driverName: driver.name,
          memberName: member.name,
          title: ev.title,
          startsAt: starts,
          location: ev.location,
        });
        push({
          rule,
          subjectType: "event",
          subjectId: ev.id,
          occurrenceDate: localDateString(starts),
          audience: resolveAudience(rule.audience, ev),
          subject: copy.subject,
          smsBody: copy.sms,
          emailBody: copy.email,
          scheduledFor: new Date(starts.getTime() - rule.lead_minutes * 60 * 1000),
          relevantUntil: starts,
        });
      }
    }

    if (rule.watch === "chore") {
      const today = localDateString(snap.now);
      for (const chore of snap.chores) {
        if (!chore.active || !choreDueOn(chore.cadence, today)) continue;
        const done = snap.choreLog.some((l) => l.chore_id === chore.id && l.occurrence === today && l.completed_at);
        if (done) continue;
        const assignee = memberById.get(chore.member_id);
        if (!assignee) continue;
        const due = zonedTime(today, chore.due_local);
        const copy = choreNudgeCopy({ assigneeName: assignee.name, title: chore.title, valueCents: chore.value_cents });
        push({
          rule,
          subjectType: "chore",
          subjectId: chore.id,
          occurrenceDate: today,
          audience: resolveAudience(rule.audience, chore),
          subject: copy.subject,
          smsBody: copy.sms,
          emailBody: copy.email,
          scheduledFor: new Date(due.getTime() + rule.lead_minutes * 60 * 1000),
          relevantUntil: new Date(due.getTime() + 6 * 60 * 60 * 1000), // a nudge six hours late is noise
        });
      }
    }

    if (rule.watch === "money") {
      // Sunday 6 PM local. Occurrence is that Sunday's date.
      const p = localParts(snap.now);
      if (p.weekday === "Sun") {
        const today = localDateString(snap.now);
        const scheduledFor = zonedTime(today, "18:00");
        const memberName = (id: string) => memberById.get(id)?.name ?? id;
        const transfers = settleUp(netBalances(snap.ledger)).map((t) => ({
          fromName: memberName(t.from),
          toName: memberName(t.to),
          amountCents: t.amount_cents,
        }));
        const kidBalances = snap.members
          .filter((m) => m.role === "child")
          .map((m) => {
            const net = netBalances(snap.ledger).get(m.id) ?? 0;
            return { name: m.name, balanceCents: net };
          });
        const copy = moneySummaryCopy({ transfers, kidBalances });
        push({
          rule,
          subjectType: "money",
          subjectId: "weekly",
          occurrenceDate: today,
          audience: resolveAudience(rule.audience, {}),
          subject: copy.subject,
          smsBody: copy.sms,
          emailBody: copy.email,
          scheduledFor,
          relevantUntil: zonedTime(today, "23:59"),
        });
      }
    }

    if (rule.watch === "budget") {
      // Fires on crossing plan. Idempotency key is per category per month, so
      // it fires exactly once per crossing no matter how often the cron runs.
      const spentByCategory = new Map<string, number>();
      for (const e of snap.budgetEntries) {
        spentByCategory.set(e.category_id, (spentByCategory.get(e.category_id) ?? 0) + e.amount_cents);
      }
      for (const cat of snap.budgetCategories) {
        const spent = spentByCategory.get(cat.id) ?? 0;
        if (spent <= cat.planned_cents) continue;
        const copy = budgetOverspendCopy({ categoryName: cat.name, spentCents: spent, plannedCents: cat.planned_cents });
        push({
          rule,
          subjectType: "budget",
          subjectId: cat.id,
          occurrenceDate: cat.period_month,
          audience: resolveAudience(rule.audience, {}),
          subject: copy.subject,
          smsBody: copy.sms,
          emailBody: copy.email,
          scheduledFor: snap.now,
          relevantUntil: null,
        });
      }
    }

    if (rule.watch === "meals") {
      // Sunday 4 PM local: list days in the coming week with no dinner plan.
      const p = localParts(snap.now);
      if (p.weekday === "Sun") {
        const today = localDateString(snap.now);
        const gapDays: string[] = [];
        for (let i = 0; i < 7; i++) {
          const d = new Date(zonedTime(today, "12:00").getTime() + i * 24 * 60 * 60 * 1000);
          const ds = localDateString(d);
          if (!snap.dinnerPlans.some((pl) => pl.plan_date === ds)) {
            gapDays.push(localParts(d).weekday);
          }
        }
        if (gapDays.length > 0) {
          const copy = dinnerGapsCopy({ gapDays });
          push({
            rule,
            subjectType: "meals",
            subjectId: "week",
            occurrenceDate: today,
            audience: resolveAudience(rule.audience, {}),
            subject: copy.subject,
            smsBody: copy.sms,
            emailBody: copy.email,
            scheduledFor: zonedTime(today, "16:00"),
            relevantUntil: zonedTime(today, "23:59"),
          });
        }
      }
    }
  }

  return out;
}
