import { describe, expect, it } from "vitest";
import { categoryPace, daysInMonth } from "../lib/budget";

describe("daysInMonth", () => {
  it("knows month lengths and leap years", () => {
    expect(daysInMonth(2026, 8)).toBe(31);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
  });
});

describe("categoryPace", () => {
  it("over-pace fires before over-budget — the signal that arrives in time", () => {
    // $600 planned, $350 spent on day 15 of 30: pace point is $300.
    const p = categoryPace(35000, 60000, 15, 30);
    expect(p.pace_cents).toBe(30000);
    expect(p.over_pace).toBe(true);
    expect(p.over_budget).toBe(false);
  });

  it("on-pace spend is quiet", () => {
    const p = categoryPace(30000, 60000, 15, 30);
    expect(p.over_pace).toBe(false);
  });

  it("comparison is exact integer math, no float rounding", () => {
    // spent/planned = 1/3 exactly vs day 10 of 30 = 1/3 exactly → not over.
    const p = categoryPace(1, 3, 10, 30);
    expect(p.over_pace).toBe(false);
    expect(categoryPace(2, 3, 10, 30).over_pace).toBe(true);
  });
});
