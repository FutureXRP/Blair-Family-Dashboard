import { describe, expect, it } from "vitest";
import { deliveryGate, inQuietHours, DEFAULT_QUIET } from "../lib/alerts/quiet-hours";

// All instants below are expressed in UTC and checked against America/Chicago.
// 2026-08-18 is CDT (UTC-5): 23:40 local = 04:40 UTC next day.

const cdt = (local: string) => {
  // '2026-08-18 23:40' local CDT → UTC
  const [date, time] = local.split(" ");
  const [h, m] = time.split(":").map(Number);
  const [y, mo, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h + 5, m));
};

describe("inQuietHours", () => {
  it("holds inside the default 21:30→06:30 window (crosses midnight)", () => {
    expect(inQuietHours(cdt("2026-08-18 23:40"), DEFAULT_QUIET)).toBe(true);
    expect(inQuietHours(cdt("2026-08-18 05:00"), DEFAULT_QUIET)).toBe(true);
    expect(inQuietHours(cdt("2026-08-18 21:29"), DEFAULT_QUIET)).toBe(false);
    expect(inQuietHours(cdt("2026-08-18 06:30"), DEFAULT_QUIET)).toBe(false);
    expect(inQuietHours(cdt("2026-08-18 12:00"), DEFAULT_QUIET)).toBe(false);
  });
});

describe("deliveryGate", () => {
  it("sends routine messages outside quiet hours", () => {
    expect(deliveryGate(cdt("2026-08-18 15:00"), "routine", DEFAULT_QUIET, null)).toEqual({ action: "send" });
  });

  it("holds a routine 11:40 PM message until 6:30 AM", () => {
    const gate = deliveryGate(cdt("2026-08-18 23:40"), "routine", DEFAULT_QUIET, null);
    expect(gate.action).toBe("hold");
    if (gate.action === "hold") {
      expect(gate.until.toISOString()).toBe(cdt("2026-08-19 06:30").toISOString());
    }
  });

  it("urgent messages break quiet hours", () => {
    expect(deliveryGate(cdt("2026-08-18 23:40"), "urgent", DEFAULT_QUIET, null)).toEqual({ action: "send" });
  });

  it("skips a message already past its relevance — late is worse than never", () => {
    const gate = deliveryGate(cdt("2026-08-18 15:00"), "routine", DEFAULT_QUIET, cdt("2026-08-18 14:00"));
    expect(gate.action).toBe("skip");
  });

  it("skips a held message that would be stale when the window opens", () => {
    // 11:40 PM reminder for a 6:00 AM event: quiet hours end 6:30, too late.
    const gate = deliveryGate(cdt("2026-08-18 23:40"), "routine", DEFAULT_QUIET, cdt("2026-08-19 06:00"));
    expect(gate.action).toBe("skip");
  });
});
