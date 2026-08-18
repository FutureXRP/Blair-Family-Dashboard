import { describe, expect, it } from "vitest";
import { idempotencyKey } from "../lib/alerts/idempotency";
import { materialize, type Snapshot } from "../lib/alerts/materialize";
import { choreDueOn, zonedTime } from "../lib/time";
import type { AlertChannel, AlertRule, FamilyEvent, Member } from "../lib/types";

const member = (id: string, over: Partial<Member> = {}): Member => ({
  id,
  family_id: "fam",
  name: id[0].toUpperCase() + id.slice(1),
  role: "parent",
  color_hex: "#1F5D4C",
  email: `${id}@example.com`,
  phone_e164: `+1555000${id.length}000`,
  grade: null,
  quiet_start: "21:30:00",
  quiet_end: "06:30:00",
  sms_stopped_at: null,
  ...over,
});

describe("idempotencyKey", () => {
  it("is stable for identical inputs and distinct otherwise", () => {
    const a = idempotencyKey("game-reminder", "event", "ev1", "2026-08-18", "matt", "sms");
    const b = idempotencyKey("game-reminder", "event", "ev1", "2026-08-18", "matt", "sms");
    const c = idempotencyKey("game-reminder", "event", "ev1", "2026-08-18", "matt", "email");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("materialize", () => {
  const matt = member("matt");
  const jennifer = member("jennifer");
  const grady = member("grady", { role: "child", phone_e164: null, email: null });

  const channels: AlertChannel[] = [
    { member_id: "matt", channel: "sms", enabled: true },
    { member_id: "matt", channel: "email", enabled: true },
    { member_id: "jennifer", channel: "sms", enabled: false }, // her toggle wins
    { member_id: "jennifer", channel: "email", enabled: true },
  ];

  const gameRule: AlertRule = {
    id: "game-reminder",
    family_id: "fam",
    label: "Ball game reminder",
    watch: "game",
    lead_minutes: 120,
    audience: ["matt", "jennifer"],
    channels: ["sms", "email"],
    severity: "routine",
    enabled: true,
  };

  // Game at 18:00 CDT on 2026-08-18 = 23:00 UTC. "Now" 16:10 local puts the
  // 2-hour-lead send time (16:00) inside the 30-minute horizon.
  const game: FamilyEvent = {
    id: "ev1",
    family_id: "fam",
    member_id: "grady",
    kind: "game",
    title: "Baseball vs Tigers",
    location: "Field 3",
    starts_at: zonedTime("2026-08-18", "18:00").toISOString(),
    ends_at: zonedTime("2026-08-18", "20:00").toISOString(),
    driver_id: "matt",
    notes: null,
    canceled_at: null,
    created_by: "matt",
  };

  const snap = (over: Partial<Snapshot> = {}): Snapshot => ({
    now: zonedTime("2026-08-18", "16:10"),
    rules: [gameRule],
    members: [matt, jennifer, grady],
    channels,
    events: [game],
    chores: [],
    choreLog: [],
    ledger: [],
    budgetCategories: [],
    budgetEntries: [],
    dinnerPlans: [],
    ...over,
  });

  it("expands audience and honors per-member channel toggles", () => {
    const out = materialize(snap());
    // matt: sms + email. jennifer: email only (sms toggle off).
    const byMember = new Map<string, string[]>();
    for (const c of out) {
      byMember.set(c.member_id, [...(byMember.get(c.member_id) ?? []), c.channel]);
    }
    expect(byMember.get("matt")?.sort()).toEqual(["email", "sms"]);
    expect(byMember.get("jennifer")).toEqual(["email"]);
  });

  it("is deterministic — two overlapping ticks produce identical keys", () => {
    const first = materialize(snap());
    const second = materialize(snap({ now: zonedTime("2026-08-18", "16:12") }));
    expect(first.map((c) => c.idempotency_key).sort()).toEqual(second.map((c) => c.idempotency_key).sort());
  });

  it("schedules at starts_at minus lead and caps relevance at start", () => {
    const out = materialize(snap());
    expect(out[0].scheduled_for).toBe(zonedTime("2026-08-18", "16:00").toISOString());
    expect(out[0].relevant_until).toBe(game.starts_at);
  });

  it("SMS copy opens with the board prefix and fits two segments", () => {
    const out = materialize(snap());
    const sms = out.find((c) => c.channel === "sms")!;
    expect(sms.body.startsWith("BLAIR BOARD — ")).toBe(true);
    expect(sms.body.length).toBeLessThanOrEqual(320); // three segments is a bug
  });

  it("skips canceled events and disabled rules", () => {
    expect(materialize(snap({ events: [{ ...game, canceled_at: new Date().toISOString() }] }))).toEqual([]);
    expect(materialize(snap({ rules: [{ ...gameRule, enabled: false }] }))).toEqual([]);
  });

  it("resolves the 'driver' token to the assigned driver", () => {
    const driverRule: AlertRule = {
      ...gameRule,
      id: "driver-ping",
      watch: "driver",
      lead_minutes: 45,
      audience: ["driver"],
      channels: ["sms"],
    };
    const out = materialize(snap({ rules: [driverRule], now: zonedTime("2026-08-18", "17:10") }));
    expect(out).toHaveLength(1);
    expect(out[0].member_id).toBe("matt");
    expect(out[0].body).toContain("You drive Grady");
  });

  it("queues nothing for a member with no destination on file", () => {
    const choreRule: AlertRule = {
      ...gameRule,
      id: "chore-nudge",
      watch: "chore",
      lead_minutes: 0,
      audience: ["assignee"],
      channels: ["sms"],
    };
    const out = materialize(
      snap({
        rules: [choreRule],
        channels: [...channels, { member_id: "grady", channel: "sms", enabled: true }],
        chores: [
          {
            id: "ch1",
            family_id: "fam",
            member_id: "grady", // no phone on file
            title: "Dishes",
            cadence: "daily",
            due_local: "16:00:00",
            value_cents: 200,
            active: true,
          },
        ],
      })
    );
    expect(out).toEqual([]); // blank stays blank — nothing fabricated, nothing sent
  });
});

describe("choreDueOn", () => {
  it("matches cadences against the local weekday", () => {
    // 2026-08-18 is a Tuesday in America/Chicago.
    expect(choreDueOn("daily", "2026-08-18")).toBe(true);
    expect(choreDueOn("dow:tue", "2026-08-18")).toBe(true);
    expect(choreDueOn("dow:wed", "2026-08-18")).toBe(false);
    expect(choreDueOn("weekly", "2026-08-18")).toBe(false);
    expect(choreDueOn("weekly", "2026-08-22")).toBe(true); // Saturday
  });
});

describe("zonedTime DST behavior", () => {
  it("keeps wall-clock chore times fixed across the DST change", () => {
    // 19:00 local is UTC-5 in summer, UTC-6 in winter.
    expect(zonedTime("2026-08-18", "19:00").toISOString()).toBe("2026-08-19T00:00:00.000Z");
    expect(zonedTime("2026-12-18", "19:00").toISOString()).toBe("2026-12-19T01:00:00.000Z");
  });
});
