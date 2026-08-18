import { getBoardData } from "@/lib/data";
import { memberById } from "@/lib/derive";
import { choresDueOn } from "@/lib/derive";
import { localDateString, formatTime } from "@/lib/time";
import { netBalances, settleUp } from "@/lib/settle";
import {
  apptReminderCopy,
  budgetOverspendCopy,
  choreNudgeCopy,
  dinnerGapsCopy,
  driverPingCopy,
  gameReminderCopy,
  moneySummaryCopy,
  type MessageCopy,
} from "@/lib/alerts/copy";
import { toggleChannel, toggleRule } from "@/app/actions";
import type { AlertRule, Channel } from "@/lib/types";

export const dynamic = "force-dynamic";

const CHANNELS: Channel[] = ["sms", "email", "push"];

// The live preview shows the literal text and email body each rule will
// produce, built from the next real matching subject. No matching subject →
// the empty state. Never a sample with made-up names or times.

export default async function AlertsPage() {
  const data = await getBoardData();
  const byId = memberById(data.members);
  const now = new Date();
  const today = localDateString(now);

  const upcoming = data.events
    .filter((e) => !e.canceled_at && new Date(e.starts_at).getTime() >= now.getTime())
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));

  function previewFor(rule: AlertRule): { copy: MessageCopy; about: string } | null {
    if (rule.watch === "game" || rule.watch === "appt" || rule.watch === "practice") {
      const ev = upcoming.find((e) => e.kind === rule.watch);
      if (!ev) return null;
      const member = byId.get(ev.member_id);
      if (!member) return null;
      const starts = new Date(ev.starts_at);
      const copy =
        rule.watch === "appt"
          ? apptReminderCopy({ title: ev.title, memberName: member.name, startsAt: starts, location: ev.location })
          : gameReminderCopy({
              title: ev.title,
              memberName: member.name,
              startsAt: starts,
              location: ev.location,
              driverName: ev.driver_id ? (byId.get(ev.driver_id)?.name ?? null) : null,
            });
      return { copy, about: `next ${rule.watch}: ${ev.title}, ${formatTime(starts)}` };
    }
    if (rule.watch === "driver") {
      const ev = upcoming.find((e) => e.driver_id);
      if (!ev || !ev.driver_id) return null;
      const member = byId.get(ev.member_id);
      const driver = byId.get(ev.driver_id);
      if (!member || !driver) return null;
      const starts = new Date(ev.starts_at);
      return {
        copy: driverPingCopy({
          driverName: driver.name,
          memberName: member.name,
          title: ev.title,
          startsAt: starts,
          location: ev.location,
        }),
        about: `next drive: ${driver.name} → ${ev.title}`,
      };
    }
    if (rule.watch === "chore") {
      const due = choresDueOn(today, data.chores, data.choreLog).find((d) => !d.done);
      if (!due) return null;
      const assignee = byId.get(due.chore.member_id);
      if (!assignee) return null;
      return {
        copy: choreNudgeCopy({ assigneeName: assignee.name, title: due.chore.title, valueCents: due.chore.value_cents }),
        about: `next open chore: ${due.chore.title}`,
      };
    }
    if (rule.watch === "money") {
      if (data.ledger.length === 0) return null;
      const nameOf = (id: string) => byId.get(id)?.name ?? id;
      const transfers = settleUp(netBalances(data.ledger)).map((t) => ({
        fromName: nameOf(t.from),
        toName: nameOf(t.to),
        amountCents: t.amount_cents,
      }));
      const kidBalances = data.members
        .filter((m) => m.role === "child")
        .map((m) => ({ name: m.name, balanceCents: netBalances(data.ledger).get(m.id) ?? 0 }));
      return { copy: moneySummaryCopy({ transfers, kidBalances }), about: "current ledger" };
    }
    if (rule.watch === "budget") {
      const spentByCategory = new Map<string, number>();
      for (const e of data.budgetEntries) {
        spentByCategory.set(e.category_id, (spentByCategory.get(e.category_id) ?? 0) + e.amount_cents);
      }
      const over = data.budgetCategories.find((c) => (spentByCategory.get(c.id) ?? 0) > c.planned_cents);
      if (!over) return null;
      return {
        copy: budgetOverspendCopy({
          categoryName: over.name,
          spentCents: spentByCategory.get(over.id) ?? 0,
          plannedCents: over.planned_cents,
        }),
        about: `category over plan: ${over.name}`,
      };
    }
    if (rule.watch === "meals") {
      const gaps: string[] = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(now.getTime() + i * 24 * 60 * 60 * 1000);
        const ds = localDateString(d);
        if (!data.dinnerPlans.some((p) => p.plan_date === ds)) {
          gaps.push(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short" }).format(d));
        }
      }
      if (gaps.length === 0) return null;
      return { copy: dinnerGapsCopy({ gapDays: gaps }), about: "current week's gaps" };
    }
    return null;
  }

  return (
    <main>
      <h1>Alerts</h1>
      <p className="sub">
        A rule can request a channel; the person&apos;s toggle wins. Quiet hours 21:30–06:30 are enforced at delivery.
      </p>

      {!data.configured && <div className="banner">Supabase is not configured — matrix and rules render empty until it is.</div>}

      <section className="card">
        <h2>Channels per member</h2>
        {data.members.length === 0 ? (
          <p className="empty">No members yet.</p>
        ) : (
          <table className="plain">
            <thead>
              <tr>
                <th>Who</th>
                {CHANNELS.map((c) => (
                  <th key={c}>{c.toUpperCase()}</th>
                ))}
                <th>Destination on file</th>
              </tr>
            </thead>
            <tbody>
              {data.members.map((m) => (
                <tr key={m.id}>
                  <td>
                    <span className="chip">
                      <span className="dot" style={{ background: m.color_hex }} />
                      {m.name}
                    </span>
                  </td>
                  {CHANNELS.map((c) => {
                    const enabled = data.alertChannels.some(
                      (ch) => ch.member_id === m.id && ch.channel === c && ch.enabled
                    );
                    return (
                      <td key={c}>
                        <form action={toggleChannel}>
                          <input type="hidden" name="member_id" value={m.id} />
                          <input type="hidden" name="channel" value={c} />
                          <input type="hidden" name="enabled" value={String(!enabled)} />
                          <button type="submit" className={enabled ? "primary" : undefined}>
                            {enabled ? "On" : "Off"}
                          </button>
                        </form>
                      </td>
                    );
                  })}
                  <td style={{ fontSize: 13, color: "var(--muted)" }}>
                    {[m.phone_e164, m.email].filter(Boolean).join(" · ") || "Nothing on file — add in Settings"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2>Rules — with live preview</h2>
        {data.alertRules.length === 0 ? (
          <p className="empty">No rules loaded. Run the seed to install the seven v1 rules.</p>
        ) : (
          data.alertRules.map((rule) => {
            const preview = previewFor(rule);
            return (
              <div key={rule.id} style={{ borderBottom: "1px solid var(--line)", padding: "10px 0" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <strong>{rule.label}</strong>
                  <span className="tag" style={{ color: "var(--muted)" }}>
                    {rule.watch}
                    {rule.lead_minutes > 0 ? ` · ${rule.lead_minutes >= 60 ? rule.lead_minutes / 60 + "h" : rule.lead_minutes + "m"} lead` : ""}
                  </span>
                  <span className="tag" style={{ color: "var(--muted)" }}>{rule.channels.join(" + ")}</span>
                  <form action={toggleRule} style={{ marginLeft: "auto" }}>
                    <input type="hidden" name="rule_id" value={rule.id} />
                    <input type="hidden" name="enabled" value={String(!rule.enabled)} />
                    <button type="submit" className={rule.enabled ? "primary" : undefined}>
                      {rule.enabled ? "Enabled" : "Off"}
                    </button>
                  </form>
                </div>
                {preview ? (
                  <div className="preview">
                    <div className="kind">Preview — from {preview.about}</div>
                    {rule.channels.includes("sms") && (
                      <>
                        <div className="kind" style={{ marginTop: 6 }}>
                          SMS ({preview.copy.sms.length} chars)
                        </div>
                        <pre>{preview.copy.sms}</pre>
                      </>
                    )}
                    {rule.channels.includes("email") && (
                      <>
                        <div className="kind" style={{ marginTop: 6 }}>
                          Email — {preview.copy.subject}
                        </div>
                        <pre>{preview.copy.email}</pre>
                      </>
                    )}
                  </div>
                ) : (
                  <p className="empty" style={{ padding: "6px 0 0", fontSize: 13 }}>
                    Nothing upcoming matches this rule, so there is nothing to preview.
                  </p>
                )}
              </div>
            );
          })
        )}
      </section>

      <section className="card">
        <h2>Outbox — last 50</h2>
        {data.outbox.length === 0 ? (
          <p className="empty">Nothing queued or sent yet.</p>
        ) : (
          <table className="plain">
            <thead>
              <tr>
                <th>Scheduled</th>
                <th>To</th>
                <th>Channel</th>
                <th>Status</th>
                <th>Body</th>
              </tr>
            </thead>
            <tbody>
              {data.outbox.map((o) => (
                <tr key={o.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{new Date(o.scheduled_for).toLocaleString("en-US", { timeZone: "America/Chicago" })}</td>
                  <td>{o.member_id ? (byId.get(o.member_id)?.name ?? o.member_id) : o.destination}</td>
                  <td>{o.channel}</td>
                  <td>
                    <span className={`status-${o.status}`}>{o.status}</span>
                    {o.error && <div style={{ fontSize: 12, color: "var(--danger)" }}>{o.error}</div>}
                  </td>
                  <td style={{ fontSize: 13 }}>{o.body.slice(0, 120)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
