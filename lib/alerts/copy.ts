import { formatCentsCompact } from "../money";
import { formatTime, formatDay } from "../time";

// Copy discipline:
// - Every SMS opens with "BLAIR BOARD — " so it is identifiable in a lock
//   screen preview, and fits one segment (160 chars) whenever possible.
// - Failure copy states what happened and what to do. It does not apologize.
// - No marketing verbs, no exclamation points outside a child-facing chore
//   congratulation.
//
// These builders are pure functions so the Alerts page renders the literal
// text each rule will produce — the preview and the send share one source.

export const SMS_PREFIX = "BLAIR BOARD — ";

export interface MessageCopy {
  subject: string; // email subject; unused for SMS
  sms: string;
  email: string;
}

export function gameReminderCopy(args: {
  title: string;
  memberName: string;
  startsAt: Date;
  location: string | null;
  driverName: string | null;
}): MessageCopy {
  const time = formatTime(args.startsAt);
  const where = args.location ? ` at ${args.location}` : "";
  const driver = args.driverName ? ` ${args.driverName} drives.` : " No driver assigned.";
  return {
    subject: `${args.memberName}: ${args.title} at ${time}`,
    sms: `${SMS_PREFIX}${args.memberName}: ${args.title} ${time}${where}.${driver}`,
    email: `${args.memberName} has ${args.title} at ${time}${where}.${driver}\n\nDetails on the board.`,
  };
}

export function driverPingCopy(args: {
  driverName: string;
  memberName: string;
  title: string;
  startsAt: Date;
  location: string | null;
}): MessageCopy {
  const time = formatTime(args.startsAt);
  const where = args.location ? ` at ${args.location}` : "";
  return {
    subject: `You drive: ${args.memberName} to ${args.title} at ${time}`,
    sms: `${SMS_PREFIX}You drive ${args.memberName} to ${args.title} ${time}${where}. Reply SWAP to hand off.`,
    email: `You are the driver for ${args.memberName}: ${args.title} at ${time}${where}.\n\nReply SWAP to any board text to hand off to the other parent.`,
  };
}

export function apptReminderCopy(args: {
  title: string;
  memberName: string;
  startsAt: Date;
  location: string | null;
}): MessageCopy {
  const day = formatDay(args.startsAt);
  const time = formatTime(args.startsAt);
  const where = args.location ? ` at ${args.location}` : "";
  return {
    subject: `Tomorrow: ${args.memberName} — ${args.title}, ${time}`,
    sms: `${SMS_PREFIX}Tomorrow: ${args.memberName} — ${args.title} ${time}${where}.`,
    email: `${args.memberName} has ${args.title} on ${day} at ${time}${where}.\n\nDetails on the board.`,
  };
}

export function choreNudgeCopy(args: { assigneeName: string; title: string; valueCents: number }): MessageCopy {
  const value = args.valueCents > 0 ? ` Worth ${formatCentsCompact(args.valueCents)}.` : "";
  return {
    subject: `Chore due: ${args.title}`,
    sms: `${SMS_PREFIX}${args.assigneeName}, ${args.title} is due now.${value} Mark it done on the board.`,
    email: `${args.assigneeName}, ${args.title} is due now.${value}\n\nMark it done on the board.`,
  };
}

export function moneySummaryCopy(args: {
  transfers: { fromName: string; toName: string; amountCents: number }[];
  kidBalances: { name: string; balanceCents: number }[];
}): MessageCopy {
  const settleLines =
    args.transfers.length === 0
      ? "Everyone is settled."
      : args.transfers.map((t) => `${t.fromName} pays ${t.toName} ${formatCentsCompact(t.amountCents)}`).join("; ");
  const kidLines = args.kidBalances.map((k) => `${k.name} ${formatCentsCompact(k.balanceCents)}`).join(", ");
  const kids = kidLines ? ` Kid balances: ${kidLines}.` : "";
  return {
    subject: "Weekly money summary",
    sms: `${SMS_PREFIX}Settle up: ${settleLines}.${kids}`,
    email: `Settle up this week:\n${
      args.transfers.length === 0
        ? "Everyone is settled."
        : args.transfers.map((t) => `- ${t.fromName} pays ${t.toName} ${formatCentsCompact(t.amountCents)}`).join("\n")
    }\n\nKid balances:\n${
      args.kidBalances.length === 0
        ? "No balances on file."
        : args.kidBalances.map((k) => `- ${k.name}: ${formatCentsCompact(k.balanceCents)}`).join("\n")
    }\n\nFull ledger on the board.`,
  };
}

export function budgetOverspendCopy(args: {
  categoryName: string;
  spentCents: number;
  plannedCents: number;
}): MessageCopy {
  const spent = formatCentsCompact(args.spentCents);
  const planned = formatCentsCompact(args.plannedCents);
  return {
    subject: `Budget: ${args.categoryName} is over plan`,
    sms: `${SMS_PREFIX}${args.categoryName} is over plan: ${spent} spent of ${planned}. Review on the board.`,
    email: `${args.categoryName} has crossed its plan: ${spent} spent of ${planned}.\n\nReview entries on the board.`,
  };
}

export function dinnerGapsCopy(args: { gapDays: string[] }): MessageCopy {
  const days = args.gapDays.join(", ");
  return {
    subject: "Dinner plan gaps this week",
    sms: `${SMS_PREFIX}No dinner plan yet for: ${days}. Fill in on the board.`,
    email: `No dinner plan yet for: ${days}.\n\nFill in on the board.`,
  };
}

export function eventCanceledCopy(args: {
  memberName: string;
  title: string;
  startsAt: Date;
}): MessageCopy {
  const time = formatTime(args.startsAt);
  return {
    subject: `Canceled: ${args.memberName} — ${args.title}`,
    sms: `${SMS_PREFIX}Canceled: ${args.memberName} — ${args.title} ${time} today. No ride needed.`,
    email: `Canceled today: ${args.memberName} — ${args.title} at ${time}. No ride needed.`,
  };
}

export function driverReassignedCopy(args: {
  newDriverName: string;
  memberName: string;
  title: string;
  startsAt: Date;
}): MessageCopy {
  const time = formatTime(args.startsAt);
  return {
    subject: `Driver change: ${args.memberName} — ${args.title}`,
    sms: `${SMS_PREFIX}Driver change: you now drive ${args.memberName} to ${args.title} ${time}.`,
    email: `Driver change: ${args.newDriverName} now drives ${args.memberName} to ${args.title} at ${time}.`,
  };
}
