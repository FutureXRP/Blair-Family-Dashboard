import { serviceClient, familyId } from "./supabase/server";
import { localDateString } from "./time";
import type {
  AlertChannel,
  AlertRule,
  BudgetCategory,
  BudgetEntry,
  Chore,
  ChoreLog,
  DinnerPlan,
  FamilyEvent,
  LedgerEntry,
  Member,
  OutboxRow,
} from "./types";

// Server-side reads for the pages. When Supabase is not configured (local
// checkout without env vars), every query returns empty and the UI renders
// its empty states — never a fabricated value.

export interface BoardData {
  configured: boolean;
  members: Member[];
  events: FamilyEvent[];
  chores: Chore[];
  choreLog: ChoreLog[];
  ledger: LedgerEntry[];
  budgetCategories: BudgetCategory[];
  budgetEntries: BudgetEntry[];
  alertRules: AlertRule[];
  alertChannels: AlertChannel[];
  dinnerPlans: DinnerPlan[];
  outbox: OutboxRow[];
}

export const EMPTY_BOARD: BoardData = {
  configured: false,
  members: [],
  events: [],
  chores: [],
  choreLog: [],
  ledger: [],
  budgetCategories: [],
  budgetEntries: [],
  alertRules: [],
  alertChannels: [],
  dinnerPlans: [],
  outbox: [],
};

export async function getBoardData(): Promise<BoardData> {
  const db = serviceClient();
  if (!db) return EMPTY_BOARD;
  const fid = familyId();

  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const twoWeeksOut = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
  const today = localDateString(now);

  const [members, events, chores, choreLog, ledger, budgetCategories, budgetEntries, alertRules, alertChannels, dinnerPlans, outbox] =
    await Promise.all([
      db.from("members").select("*").eq("family_id", fid).order("role").order("name"),
      db
        .from("events")
        .select("*")
        .eq("family_id", fid)
        .gte("starts_at", weekAgo.toISOString())
        .lte("starts_at", twoWeeksOut.toISOString())
        .order("starts_at"),
      db.from("chores").select("*").eq("family_id", fid).eq("active", true),
      db.from("chore_log").select("*").order("occurrence", { ascending: false }).limit(2000),
      db.from("ledger").select("*").eq("family_id", fid).order("occurred_on", { ascending: false }),
      db.from("budget_categories").select("*").eq("family_id", fid).eq("period_month", today.slice(0, 7) + "-01"),
      db.from("budget_entries").select("*"),
      db.from("alert_rules").select("*").eq("family_id", fid),
      db.from("alert_channels").select("*"),
      db.from("dinner_plans").select("*").eq("family_id", fid).gte("plan_date", today).order("plan_date").limit(7),
      db.from("outbox").select("*").order("scheduled_for", { ascending: false }).limit(50),
    ]);

  const categories = (budgetCategories.data ?? []) as BudgetCategory[];
  const categoryIds = new Set(categories.map((c) => c.id));

  return {
    configured: true,
    members: (members.data ?? []) as Member[],
    events: (events.data ?? []) as FamilyEvent[],
    chores: (chores.data ?? []) as Chore[],
    choreLog: (choreLog.data ?? []) as ChoreLog[],
    ledger: (ledger.data ?? []) as LedgerEntry[],
    budgetCategories: categories,
    budgetEntries: ((budgetEntries.data ?? []) as BudgetEntry[]).filter((e) => categoryIds.has(e.category_id)),
    alertRules: (alertRules.data ?? []) as AlertRule[],
    alertChannels: (alertChannels.data ?? []) as AlertChannel[],
    dinnerPlans: (dinnerPlans.data ?? []) as DinnerPlan[],
    outbox: (outbox.data ?? []) as OutboxRow[],
  };
}
