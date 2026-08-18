import { describe, expect, it } from "vitest";
import { netBalances, settleUp } from "../lib/settle";

const entry = (from: string, to: string, amount_cents: number) => ({
  from_member: from,
  to_member: to,
  amount_cents,
});

describe("netBalances", () => {
  it("nets both directions with one rule", () => {
    const net = netBalances([entry("matt", "grady", 1000), entry("grady", "matt", 400)]);
    expect(net.get("matt")).toBe(600);
    expect(net.get("grady")).toBe(-600);
  });

  it("sums to zero across the family", () => {
    const net = netBalances([
      entry("matt", "grady", 1234),
      entry("jennifer", "matt", 991),
      entry("georgia", "graham", 57),
    ]);
    let total = 0;
    for (const v of net.values()) total += v;
    expect(total).toBe(0);
  });
});

describe("settleUp", () => {
  it("collapses 5 ledger entries to 4 transfers (seed verification)", () => {
    // Five entries among five members. Greedy largest-debtor→largest-creditor
    // produces at most n-1 transfers for n members with nonzero nets.
    const net = netBalances([
      entry("matt", "grady", 2500),
      entry("matt", "graham", 1400),
      entry("jennifer", "georgia", 2100),
      entry("grady", "jennifer", 500),
      entry("georgia", "matt", 300),
    ]);
    const transfers = settleUp(net);
    expect(transfers).toHaveLength(4);
    // Transfers exactly clear every balance.
    const check = new Map(net);
    for (const t of transfers) {
      check.set(t.from, (check.get(t.from) ?? 0) + t.amount_cents);
      check.set(t.to, (check.get(t.to) ?? 0) - t.amount_cents);
    }
    for (const v of check.values()) expect(v).toBe(0);
  });

  it("produces minimum transfers, not one row per ledger entry", () => {
    // 4 entries, but nets collapse to a single transfer.
    const net = netBalances([
      entry("matt", "grady", 100),
      entry("matt", "grady", 100),
      entry("matt", "grady", 100),
      entry("grady", "matt", 100),
    ]);
    expect(settleUp(net)).toEqual([{ from: "grady", to: "matt", amount_cents: 200 }]);
  });

  it("settled family produces zero transfers", () => {
    const net = netBalances([entry("matt", "grady", 700), entry("grady", "matt", 700)]);
    expect(settleUp(net)).toEqual([]);
  });
});
