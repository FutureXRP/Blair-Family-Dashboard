export type Role = "parent" | "child";
export type EventKind = "game" | "appt" | "practice" | "school" | "work" | "church" | "other";
export type Channel = "sms" | "email" | "push";
export type Watch = "game" | "appt" | "practice" | "driver" | "chore" | "budget" | "money" | "meals";
export type Severity = "routine" | "urgent";
export type OutboxStatus = "queued" | "sent" | "held" | "failed" | "skipped";

export interface Member {
  id: string;
  family_id: string;
  name: string;
  role: Role;
  color_hex: string;
  email: string | null;
  phone_e164: string | null;
  grade: string | null;
  quiet_start: string; // 'HH:MM:SS'
  quiet_end: string;
  sms_stopped_at: string | null;
}

export interface FamilyEvent {
  id: string;
  family_id: string;
  member_id: string;
  kind: EventKind;
  title: string;
  location: string | null;
  starts_at: string; // ISO timestamptz
  ends_at: string;
  driver_id: string | null;
  notes: string | null;
  canceled_at: string | null;
  created_by: string | null;
}

export interface Chore {
  id: string;
  family_id: string;
  member_id: string;
  title: string;
  cadence: string; // 'daily' | 'weekly' | 'dow:tue' | 'once'
  due_local: string; // 'HH:MM:SS'
  value_cents: number;
  active: boolean;
}

export interface ChoreLog {
  id: string;
  chore_id: string;
  occurrence: string; // date
  completed_at: string | null;
  completed_by: string | null;
}

export interface LedgerEntry {
  id: string;
  family_id: string;
  from_member: string;
  to_member: string;
  amount_cents: number;
  note: string | null;
  occurred_on: string;
}

export interface BudgetCategory {
  id: string;
  family_id: string;
  name: string;
  planned_cents: number;
  period_month: string;
}

export interface BudgetEntry {
  id: string;
  category_id: string;
  amount_cents: number;
  note: string | null;
  spent_on: string;
  entered_by: string | null;
}

export interface AlertRule {
  id: string;
  family_id: string;
  label: string;
  watch: Watch;
  lead_minutes: number;
  audience: string[]; // member ids, or 'driver' / 'assignee' tokens
  channels: Channel[];
  severity: Severity;
  enabled: boolean;
}

export interface AlertChannel {
  member_id: string;
  channel: Channel;
  enabled: boolean;
}

export interface OutboxRow {
  id: string;
  idempotency_key: string;
  rule_id: string | null;
  member_id: string | null;
  channel: Channel;
  destination: string;
  subject: string | null;
  body: string;
  severity: Severity;
  relevant_until: string | null;
  scheduled_for: string;
  sent_at: string | null;
  status: OutboxStatus;
  provider_id: string | null;
  error: string | null;
}

export interface DinnerPlan {
  family_id: string;
  plan_date: string;
  title: string;
  cook_id: string | null;
}

export const FAMILY_TIMEZONE = "America/Chicago";
