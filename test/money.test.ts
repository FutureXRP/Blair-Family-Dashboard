import { describe, expect, it } from "vitest";
import { parseCents, formatCents, formatCentsCompact } from "../lib/money";

describe("parseCents", () => {
  it("parses at the input boundary into integer cents", () => {
    expect(parseCents("12")).toBe(1200);
    expect(parseCents("12.5")).toBe(1250);
    expect(parseCents("$12.50")).toBe(1250);
    expect(parseCents("1,240.00")).toBe(124000);
    expect(parseCents("0.01")).toBe(1);
  });

  it("rejects garbage instead of guessing", () => {
    expect(parseCents("")).toBeNull();
    expect(parseCents("abc")).toBeNull();
    expect(parseCents("12.345")).toBeNull();
    expect(parseCents("-5")).toBeNull();
  });

  it("never produces float drift", () => {
    // 0.1 + 0.2 style cases stay exact because we never touch floats.
    expect(parseCents("0.10")! + parseCents("0.20")!).toBe(30);
  });
});

describe("formatCents", () => {
  it("formats at the render boundary", () => {
    expect(formatCents(1250)).toBe("$12.50");
    expect(formatCents(0)).toBe("$0.00");
    expect(formatCents(-330)).toBe("-$3.30");
    expect(formatCents(124000)).toBe("$1,240.00");
  });

  it("throws on non-integers — floats are a bug, not an input", () => {
    expect(() => formatCents(12.5)).toThrow();
  });

  it("compact form drops .00 on whole dollars", () => {
    expect(formatCentsCompact(500)).toBe("$5");
    expect(formatCentsCompact(550)).toBe("$5.50");
    expect(formatCentsCompact(-500)).toBe("-$5");
  });
});
