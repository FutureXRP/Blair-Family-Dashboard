import { NextRequest, NextResponse } from "next/server";
import { serviceClient, familyId } from "@/lib/supabase/server";
import { idempotencyKey } from "@/lib/alerts/idempotency";
import { driverReassignedCopy } from "@/lib/alerts/copy";
import { localDateString } from "@/lib/time";
import type { FamilyEvent, Member } from "@/lib/types";

export const dynamic = "force-dynamic";

// Twilio inbound webhook. Exactly two keywords in v1:
//   SWAP — releases the sender's driver assignment and texts the other parent.
//   STOP — carrier-mandated: disables all the member's channels and surfaces
//          a banner on the board so a parent knows why the kid stopped
//          getting nudges.
// Everything else gets a one-line reply pointing at the board. This is not a
// conversational SMS interface.

function twiml(message: string | null): NextResponse {
  const body = message
    ? `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${message}</Message></Response>`
    : `<?xml version="1.0" encoding="UTF-8"?><Response></Response>`;
  return new NextResponse(body, { headers: { "Content-Type": "text/xml" } });
}

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const from = String(form.get("From") ?? "");
  const keyword = String(form.get("Body") ?? "").trim().toUpperCase();

  const db = serviceClient();
  if (!db) return twiml(null);
  const fid = familyId();

  const { data: memberRows } = await db.from("members").select("*").eq("family_id", fid).eq("phone_e164", from);
  const member = (memberRows ?? [])[0] as Member | undefined;
  if (!member) return twiml(null); // unknown number: no reply, no information leak

  if (keyword === "STOP") {
    // Carrier-mandated. Twilio already blocks further SMS to this number;
    // mirror that in our state and stamp the banner.
    await db.from("alert_channels").update({ enabled: false }).eq("member_id", member.id);
    await db.from("members").update({ sms_stopped_at: new Date().toISOString() }).eq("id", member.id);
    return twiml(null); // Twilio sends the mandated confirmation itself
  }

  if (keyword === "SWAP") {
    // Release this sender's next driver assignments (next 24h) to the other parent.
    const now = new Date();
    const dayOut = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const { data: parents } = await db.from("members").select("*").eq("family_id", fid).eq("role", "parent");
    const other = ((parents ?? []) as Member[]).find((p) => p.id !== member.id);
    if (!other) {
      return twiml("BLAIR BOARD — No other parent on file to hand off to. Update the roster in Settings.");
    }

    const { data: driveRows } = await db
      .from("events")
      .select("*")
      .eq("family_id", fid)
      .eq("driver_id", member.id)
      .is("canceled_at", null)
      .gte("starts_at", now.toISOString())
      .lte("starts_at", dayOut.toISOString())
      .order("starts_at");
    const drives = (driveRows ?? []) as FamilyEvent[];
    if (drives.length === 0) {
      return twiml("BLAIR BOARD — You have no driver assignments in the next 24 hours. Nothing to swap.");
    }

    const memberNames = new Map<string, string>();
    const { data: allMembers } = await db.from("members").select("id,name").eq("family_id", fid);
    for (const m of (allMembers ?? []) as { id: string; name: string }[]) memberNames.set(m.id, m.name);

    for (const ev of drives) {
      await db.from("events").update({ driver_id: other.id }).eq("id", ev.id);
      // Driver reassignment is one of the two urgent severities — it may
      // break quiet hours. Queue through the outbox so it is idempotent.
      const starts = new Date(ev.starts_at);
      const copy = driverReassignedCopy({
        newDriverName: other.name,
        memberName: memberNames.get(ev.member_id) ?? ev.member_id,
        title: ev.title,
        startsAt: starts,
      });
      const rows = [];
      if (other.phone_e164) {
        rows.push({
          idempotency_key: idempotencyKey("driver-swap", "event", ev.id, localDateString(starts), other.id, "sms"),
          rule_id: null,
          member_id: other.id,
          channel: "sms",
          destination: other.phone_e164,
          subject: null,
          body: copy.sms,
          severity: "urgent",
          relevant_until: starts.toISOString(),
          scheduled_for: now.toISOString(),
          status: "queued",
        });
      }
      if (rows.length > 0) {
        await db.from("outbox").upsert(rows, { onConflict: "idempotency_key", ignoreDuplicates: true });
      }
    }

    const count = drives.length === 1 ? "1 drive" : `${drives.length} drives`;
    return twiml(`BLAIR BOARD — Handed ${count} to ${other.name}. They get a text now.`);
  }

  return twiml("BLAIR BOARD — This number handles SWAP and STOP. Everything else lives on the board.");
}
