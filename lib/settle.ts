import type { LedgerEntry } from "./types";

// Ledger rule: from_member put money out, to_member benefited.
// So each entry moves the beneficiary's net down and the payer's net up.
// net > 0: the family owes this member. net < 0: this member owes the family.

export function netBalances(entries: Pick<LedgerEntry, "from_member" | "to_member" | "amount_cents">[]): Map<string, number> {
  const net = new Map<string, number>();
  for (const e of entries) {
    net.set(e.from_member, (net.get(e.from_member) ?? 0) + e.amount_cents);
    net.set(e.to_member, (net.get(e.to_member) ?? 0) - e.amount_cents);
  }
  return net;
}

export interface Transfer {
  from: string; // debtor
  to: string;   // creditor
  amount_cents: number;
}

/**
 * Greedy-match largest debtor to largest creditor. Produces the minimum
 * number of transfers, not one row per ledger entry.
 */
export function settleUp(net: Map<string, number>): Transfer[] {
  const creditors: { id: string; amount: number }[] = [];
  const debtors: { id: string; amount: number }[] = [];
  for (const [id, amount] of net) {
    if (amount > 0) creditors.push({ id, amount });
    else if (amount < 0) debtors.push({ id, amount: -amount });
  }
  creditors.sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));
  debtors.sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));

  const transfers: Transfer[] = [];
  let ci = 0;
  let di = 0;
  while (ci < creditors.length && di < debtors.length) {
    const c = creditors[ci];
    const d = debtors[di];
    const amount = Math.min(c.amount, d.amount);
    transfers.push({ from: d.id, to: c.id, amount_cents: amount });
    c.amount -= amount;
    d.amount -= amount;
    if (c.amount === 0) ci++;
    if (d.amount === 0) di++;
  }
  return transfers;
}
