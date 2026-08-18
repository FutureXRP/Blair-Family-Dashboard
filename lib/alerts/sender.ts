import type { SupabaseClient } from "@supabase/supabase-js";
import { deliveryGate, DEFAULT_QUIET, type QuietWindow } from "./quiet-hours";
import { sendEmail, sendSms, sendPush } from "./providers";
import type { Member, OutboxRow, Severity } from "../types";

// The sender is the delivery layer. Quiet hours are enforced HERE, not at
// scheduling — a rule can queue a message at 11:40 PM; this is what holds it.

function quietWindowFor(member: Member | undefined): QuietWindow {
  if (!member) return DEFAULT_QUIET;
  return {
    start: member.quiet_start?.slice(0, 5) ?? DEFAULT_QUIET.start,
    end: member.quiet_end?.slice(0, 5) ?? DEFAULT_QUIET.end,
  };
}

export interface SenderReport {
  sent: number;
  held: number;
  skipped: number;
  failed: number;
}

export async function runSender(db: SupabaseClient, now: Date): Promise<SenderReport> {
  const report: SenderReport = { sent: 0, held: 0, skipped: 0, failed: 0 };

  const { data: due, error } = await db
    .from("outbox")
    .select("*")
    .in("status", ["queued", "held"])
    .lte("scheduled_for", now.toISOString())
    .order("scheduled_for", { ascending: true })
    .limit(100);
  if (error) throw new Error(`outbox select failed: ${error.message}`);

  const rows = (due ?? []) as OutboxRow[];
  if (rows.length === 0) return report;

  const memberIds = [...new Set(rows.map((r) => r.member_id).filter((id): id is string => !!id))];
  const { data: members } = await db.from("members").select("*").in("id", memberIds);
  const memberById = new Map(((members ?? []) as Member[]).map((m) => [m.id, m]));

  for (const row of rows) {
    const member = row.member_id ? memberById.get(row.member_id) : undefined;
    const gate = deliveryGate(
      now,
      row.severity as Severity,
      quietWindowFor(member),
      row.relevant_until ? new Date(row.relevant_until) : null
    );

    if (gate.action === "skip") {
      await db.from("outbox").update({ status: "skipped", error: gate.reason }).eq("id", row.id);
      report.skipped++;
      continue;
    }
    if (gate.action === "hold") {
      await db
        .from("outbox")
        .update({ status: "held", scheduled_for: gate.until.toISOString() })
        .eq("id", row.id);
      report.held++;
      continue;
    }

    const result =
      row.channel === "email"
        ? await sendEmail(row.destination, row.subject ?? "Blair Board", row.body)
        : row.channel === "sms"
          ? await sendSms(row.destination, row.body)
          : await sendPush();

    if (result.ok) {
      await db
        .from("outbox")
        .update({ status: "sent", sent_at: now.toISOString(), provider_id: result.providerId ?? null, error: null })
        .eq("id", row.id);
      report.sent++;
    } else {
      await db.from("outbox").update({ status: "failed", error: result.error ?? "unknown" }).eq("id", row.id);
      report.failed++;
    }
  }

  return report;
}
