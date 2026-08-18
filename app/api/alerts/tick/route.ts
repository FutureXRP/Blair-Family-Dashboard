import { NextRequest, NextResponse } from "next/server";
import { serviceClient, familyId } from "@/lib/supabase/server";
import { materialize, type Snapshot } from "@/lib/alerts/materialize";
import { runSender } from "@/lib/alerts/sender";
import { localDateString } from "@/lib/time";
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
} from "@/lib/types";

export const dynamic = "force-dynamic";

// Vercel Cron hits this every 5 minutes:
//   cron → materialize → resolve audience → filter by channel toggles
//   → idempotency key → INSERT ... ON CONFLICT DO NOTHING
//   → sender picks up queued+due → quiet-hours gate → provider call.
//
// Overlapping ticks are harmless: the unique index on idempotency_key is the
// only dedupe. Never dedupe in application memory.

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const db = serviceClient();
  if (!db) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }

  const now = new Date();
  const fid = familyId();
  const horizonEnd = new Date(now.getTime() + 26 * 60 * 60 * 1000); // covers 24h appt lead + slack
  const today = localDateString(now);

  const [rules, members, channels, events, chores, choreLog, ledger, budgetCategories, budgetEntries, dinnerPlans] =
    await Promise.all([
      db.from("alert_rules").select("*").eq("family_id", fid).eq("enabled", true),
      db.from("members").select("*").eq("family_id", fid),
      db.from("alert_channels").select("*"),
      db
        .from("events")
        .select("*")
        .eq("family_id", fid)
        .gte("starts_at", now.toISOString())
        .lte("starts_at", horizonEnd.toISOString()),
      db.from("chores").select("*").eq("family_id", fid).eq("active", true),
      db.from("chore_log").select("*").eq("occurrence", today),
      db.from("ledger").select("*").eq("family_id", fid),
      db.from("budget_categories").select("*").eq("family_id", fid).eq("period_month", today.slice(0, 7) + "-01"),
      db.from("budget_entries").select("*"),
      db.from("dinner_plans").select("*").eq("family_id", fid).gte("plan_date", today),
    ]);

  const snapshot: Snapshot = {
    now,
    rules: (rules.data ?? []) as AlertRule[],
    members: (members.data ?? []) as Member[],
    channels: (channels.data ?? []) as AlertChannel[],
    events: (events.data ?? []) as FamilyEvent[],
    chores: (chores.data ?? []) as Chore[],
    choreLog: (choreLog.data ?? []) as ChoreLog[],
    ledger: (ledger.data ?? []) as LedgerEntry[],
    budgetCategories: (budgetCategories.data ?? []) as BudgetCategory[],
    budgetEntries: (budgetEntries.data ?? []) as BudgetEntry[],
    dinnerPlans: (dinnerPlans.data ?? []) as DinnerPlan[],
  };

  const candidates = materialize(snapshot);

  let inserted = 0;
  if (candidates.length > 0) {
    // upsert with ignoreDuplicates issues INSERT ... ON CONFLICT DO NOTHING
    // against the unique idempotency_key index — the only dedupe there is.
    const { error, count } = await db
      .from("outbox")
      .upsert(candidates, { onConflict: "idempotency_key", ignoreDuplicates: true, count: "exact" });
    if (error) {
      return NextResponse.json({ error: `outbox insert failed: ${error.message}` }, { status: 500 });
    }
    inserted = count ?? 0;
  }

  const report = await runSender(db, now);

  return NextResponse.json({ materialized: candidates.length, inserted, ...report });
}
