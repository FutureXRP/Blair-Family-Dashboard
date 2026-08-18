"use server";

import { revalidatePath } from "next/cache";
import { serviceClient, familyId } from "@/lib/supabase/server";
import { parseCents } from "@/lib/money";
import { localDateString, zonedTime } from "@/lib/time";
import { idempotencyKey } from "@/lib/alerts/idempotency";
import { eventCanceledCopy } from "@/lib/alerts/copy";
import type { FamilyEvent, Member } from "@/lib/types";

// All mutations parse at the input boundary (parseCents) and store integers.
// When Supabase is not configured the actions no-op; the UI shows the
// configuration banner instead.

function db() {
  return serviceClient();
}

export async function addEvent(formData: FormData) {
  const client = db();
  if (!client) return;
  const date = String(formData.get("date") ?? "");
  const start = String(formData.get("start") ?? "");
  const end = String(formData.get("end") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const member_id = String(formData.get("member_id") ?? "");
  if (!date || !start || !title || !member_id) return;
  const starts_at = zonedTime(date, start);
  const ends_at = end ? zonedTime(date, end) : new Date(starts_at.getTime() + 60 * 60 * 1000);
  const driver = String(formData.get("driver_id") ?? "");
  await client.from("events").insert({
    family_id: familyId(),
    member_id,
    kind: String(formData.get("kind") ?? "other"),
    title,
    location: String(formData.get("location") ?? "").trim() || null,
    starts_at: starts_at.toISOString(),
    ends_at: ends_at.toISOString(),
    driver_id: driver || null,
    created_by: String(formData.get("created_by") ?? "") || null,
  });
  revalidatePath("/");
  revalidatePath("/calendar");
}

export async function cancelEvent(formData: FormData) {
  const client = db();
  if (!client) return;
  const id = String(formData.get("event_id") ?? "");
  if (!id) return;
  const { data } = await client.from("events").select("*").eq("id", id).single();
  const ev = data as FamilyEvent | null;
  if (!ev || ev.canceled_at) return;
  const now = new Date();
  await client.from("events").update({ canceled_at: now.toISOString() }).eq("id", id);

  // Same-day cancellation is one of the two urgent severities — it may break
  // quiet hours. Queued through the outbox so replays stay idempotent.
  const starts = new Date(ev.starts_at);
  if (localDateString(starts) === localDateString(now)) {
    const { data: parentRows } = await client
      .from("members")
      .select("*")
      .eq("family_id", familyId())
      .eq("role", "parent");
    const { data: memberRow } = await client.from("members").select("name").eq("id", ev.member_id).single();
    const copy = eventCanceledCopy({
      memberName: (memberRow as { name: string } | null)?.name ?? ev.member_id,
      title: ev.title,
      startsAt: starts,
    });
    const rows = ((parentRows ?? []) as Member[])
      .filter((p) => p.phone_e164)
      .map((p) => ({
        idempotency_key: idempotencyKey("event-cancel", "event", ev.id, localDateString(starts), p.id, "sms"),
        rule_id: null,
        member_id: p.id,
        channel: "sms",
        destination: p.phone_e164 as string,
        subject: null,
        body: copy.sms,
        severity: "urgent",
        relevant_until: starts.toISOString(),
        scheduled_for: now.toISOString(),
        status: "queued",
      }));
    if (rows.length > 0) {
      await client.from("outbox").upsert(rows, { onConflict: "idempotency_key", ignoreDuplicates: true });
    }
  }
  revalidatePath("/");
  revalidatePath("/calendar");
}

export async function completeChore(formData: FormData) {
  const client = db();
  if (!client) return;
  const chore_id = String(formData.get("chore_id") ?? "");
  const completed_by = String(formData.get("completed_by") ?? "") || null;
  if (!chore_id) return;
  const occurrence = localDateString(new Date());
  // A completed chore writes a chore_log row; it never mutates the chores row.
  await client.from("chore_log").upsert(
    { chore_id, occurrence, completed_at: new Date().toISOString(), completed_by },
    { onConflict: "chore_id,occurrence" }
  );
  revalidatePath("/chores");
  revalidatePath("/");
}

export async function addLedgerEntry(formData: FormData) {
  const client = db();
  if (!client) return;
  const from_member = String(formData.get("from_member") ?? "");
  const to_member = String(formData.get("to_member") ?? "");
  const amount = parseCents(String(formData.get("amount") ?? ""));
  if (!from_member || !to_member || from_member === to_member || amount === null || amount <= 0) return;
  await client.from("ledger").insert({
    family_id: familyId(),
    from_member,
    to_member,
    amount_cents: amount,
    note: String(formData.get("note") ?? "").trim() || null,
  });
  revalidatePath("/money");
  revalidatePath("/");
}

export async function addBudgetCategory(formData: FormData) {
  const client = db();
  if (!client) return;
  const name = String(formData.get("name") ?? "").trim();
  const planned = parseCents(String(formData.get("planned") ?? ""));
  if (!name || planned === null) return;
  const month = localDateString(new Date()).slice(0, 7) + "-01";
  await client.from("budget_categories").insert({
    family_id: familyId(),
    name,
    planned_cents: planned,
    period_month: month,
  });
  revalidatePath("/money");
}

export async function addBudgetEntry(formData: FormData) {
  const client = db();
  if (!client) return;
  const category_id = String(formData.get("category_id") ?? "");
  const amount = parseCents(String(formData.get("amount") ?? ""));
  if (!category_id || amount === null || amount <= 0) return;
  await client.from("budget_entries").insert({
    category_id,
    amount_cents: amount,
    note: String(formData.get("note") ?? "").trim() || null,
    entered_by: String(formData.get("entered_by") ?? "") || null,
  });
  revalidatePath("/money");
}

export async function toggleRule(formData: FormData) {
  const client = db();
  if (!client) return;
  const id = String(formData.get("rule_id") ?? "");
  const enabled = String(formData.get("enabled") ?? "") === "true";
  if (!id) return;
  await client.from("alert_rules").update({ enabled }).eq("id", id);
  revalidatePath("/alerts");
}

export async function toggleChannel(formData: FormData) {
  const client = db();
  if (!client) return;
  const member_id = String(formData.get("member_id") ?? "");
  const channel = String(formData.get("channel") ?? "");
  const enabled = String(formData.get("enabled") ?? "") === "true";
  if (!member_id || !channel) return;
  await client.from("alert_channels").upsert({ member_id, channel, enabled }, { onConflict: "member_id,channel" });
  revalidatePath("/alerts");
}

export async function updateMember(formData: FormData) {
  const client = db();
  if (!client) return;
  const id = String(formData.get("member_id") ?? "");
  if (!id) return;
  const email = String(formData.get("email") ?? "").trim();
  const phone = String(formData.get("phone_e164") ?? "").trim();
  const grade = String(formData.get("grade") ?? "").trim();
  const quiet_start = String(formData.get("quiet_start") ?? "").trim();
  const quiet_end = String(formData.get("quiet_end") ?? "").trim();
  const patch: Record<string, string | null> = {
    email: email || null,
    phone_e164: phone || null,
    grade: grade || null,
  };
  if (quiet_start) patch.quiet_start = quiet_start;
  if (quiet_end) patch.quiet_end = quiet_end;
  // Re-entering a number clears a prior STOP banner — a parent did it on the
  // settings screen, which is the only way kid contact info gets set.
  if (phone) patch.sms_stopped_at = null;
  await client.from("members").update(patch).eq("id", id);
  revalidatePath("/settings");
  revalidatePath("/alerts");
}

export async function addChore(formData: FormData) {
  const client = db();
  if (!client) return;
  const title = String(formData.get("title") ?? "").trim();
  const member_id = String(formData.get("member_id") ?? "");
  const due = String(formData.get("due_local") ?? "");
  const value = parseCents(String(formData.get("value") ?? "0")) ?? 0;
  if (!title || !member_id || !due) return;
  await client.from("chores").insert({
    family_id: familyId(),
    member_id,
    title,
    cadence: String(formData.get("cadence") ?? "daily"),
    due_local: due,
    value_cents: value,
  });
  revalidatePath("/chores");
}

export async function setDinnerPlan(formData: FormData) {
  const client = db();
  if (!client) return;
  const plan_date = String(formData.get("plan_date") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  if (!plan_date || !title) return;
  await client.from("dinner_plans").upsert(
    {
      family_id: familyId(),
      plan_date,
      title,
      cook_id: String(formData.get("cook_id") ?? "") || null,
    },
    { onConflict: "family_id,plan_date" }
  );
  revalidatePath("/");
}
