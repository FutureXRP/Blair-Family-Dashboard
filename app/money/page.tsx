import { getBoardData } from "@/lib/data";
import { formatCents, formatCentsCompact } from "@/lib/money";
import { netBalances, settleUp } from "@/lib/settle";
import { categoryPace, daysInMonth } from "@/lib/budget";
import { localParts } from "@/lib/time";
import { memberBalanceCents, memberById } from "@/lib/derive";
import { addBudgetCategory, addBudgetEntry, addLedgerEntry } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function MoneyPage() {
  const data = await getBoardData();
  const byId = memberById(data.members);
  const name = (id: string) => byId.get(id)?.name ?? id;

  const net = netBalances(data.ledger);
  const transfers = settleUp(net);

  const now = new Date();
  const p = localParts(now);
  const totalDays = daysInMonth(p.year, p.month);

  const spentByCategory = new Map<string, number>();
  for (const e of data.budgetEntries) {
    spentByCategory.set(e.category_id, (spentByCategory.get(e.category_id) ?? 0) + e.amount_cents);
  }

  const kids = data.members.filter((m) => m.role === "child");

  return (
    <main>
      <h1>Money</h1>
      <p className="sub">Bookkeeping between family members. No real money moves here.</p>

      {!data.configured && <div className="banner">Supabase is not configured — everything renders empty until it is.</div>}

      <div className="grid2">
        <section className="card">
          <h2>Settle up</h2>
          {transfers.length === 0 ? (
            <p className="empty">{data.ledger.length === 0 ? "No ledger entries yet." : "Everyone is settled."}</p>
          ) : (
            <table className="plain">
              <tbody>
                {transfers.map((t, i) => (
                  <tr key={i}>
                    <td>
                      <span className="chip">
                        <span className="dot" style={{ background: byId.get(t.from)?.color_hex ?? "var(--muted)" }} />
                        {name(t.from)}
                      </span>{" "}
                      pays{" "}
                      <span className="chip">
                        <span className="dot" style={{ background: byId.get(t.to)?.color_hex ?? "var(--muted)" }} />
                        {name(t.to)}
                      </span>
                    </td>
                    <td className="num">
                      <strong>{formatCents(t.amount_cents)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="sub" style={{ margin: "8px 0 0", fontSize: 13 }}>
            Minimum transfers: largest debtor matched to largest creditor, not one row per ledger entry.
          </p>
        </section>

        <section className="card">
          <h2>Kid balances</h2>
          {kids.length === 0 ? (
            <p className="empty">No kids on the roster yet.</p>
          ) : (
            <table className="plain">
              <tbody>
                {kids.map((k) => {
                  const balance = memberBalanceCents(k.id, data.chores, data.choreLog, data.ledger);
                  return (
                    <tr key={k.id}>
                      <td>
                        <span className="chip">
                          <span className="dot" style={{ background: k.color_hex }} />
                          {k.name}
                        </span>
                      </td>
                      <td className="num" style={{ color: balance < 0 ? "var(--danger)" : undefined }}>
                        <strong>{formatCents(balance)}</strong>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <p className="sub" style={{ margin: "8px 0 0", fontSize: 13 }}>
            Banked chore earnings plus ledger net.
          </p>
        </section>
      </div>

      <section className="card">
        <h2>Budget — this month</h2>
        {data.budgetCategories.length === 0 ? (
          <p className="empty">No budget categories for this month yet.</p>
        ) : (
          <table className="plain">
            <thead>
              <tr>
                <th>Category</th>
                <th className="num">Spent</th>
                <th className="num">Planned</th>
                <th style={{ width: "35%" }}>Pace</th>
              </tr>
            </thead>
            <tbody>
              {data.budgetCategories.map((cat) => {
                const spent = spentByCategory.get(cat.id) ?? 0;
                const pace = categoryPace(spent, cat.planned_cents, p.day, totalDays);
                const spentPct = cat.planned_cents > 0 ? Math.min((spent * 100) / cat.planned_cents, 100) : 100;
                const tickPct = cat.planned_cents > 0 ? (pace.pace_cents * 100) / cat.planned_cents : 0;
                return (
                  <tr key={cat.id}>
                    <td>{cat.name}</td>
                    <td className="num">{formatCentsCompact(spent)}</td>
                    <td className="num">{formatCentsCompact(cat.planned_cents)}</td>
                    <td>
                      <div className="pace-bar">
                        <div className={`spent${pace.over_pace ? " over" : ""}`} style={{ width: `${spentPct}%` }} />
                        <div className="pace-tick" style={{ left: `${tickPct}%` }} title="Where spend should be today" />
                      </div>
                      {pace.over_pace && (
                        <span style={{ color: "var(--danger)", fontSize: 12, fontWeight: 600 }}>
                          Over pace for day {p.day} of {totalDays}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="grid2" style={{ marginTop: 12 }}>
          <form action={addBudgetCategory} className="row">
            <input name="name" placeholder="New category" required />
            <input name="planned" placeholder="$ planned" required style={{ width: 100 }} />
            <button type="submit">Add category</button>
          </form>
          {data.budgetCategories.length > 0 && (
            <form action={addBudgetEntry} className="row">
              <select name="category_id" required defaultValue="">
                <option value="" disabled>
                  Category
                </option>
                {data.budgetCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input name="amount" placeholder="$ spent" required style={{ width: 90 }} />
              <input name="note" placeholder="Note" />
              <button type="submit">Log spend</button>
            </form>
          )}
        </div>
      </section>

      <section className="card">
        <h2>Ledger</h2>
        <form action={addLedgerEntry} className="row" style={{ marginBottom: 12 }}>
          <select name="from_member" required defaultValue="">
            <option value="" disabled>
              Who paid
            </option>
            {data.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <span>put out</span>
          <input name="amount" placeholder="$0.00" required style={{ width: 90 }} />
          <span>for</span>
          <select name="to_member" required defaultValue="">
            <option value="" disabled>
              Who benefited
            </option>
            {data.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <input name="note" placeholder="Note" />
          <button type="submit" className="primary">
            Add
          </button>
        </form>
        {data.ledger.length === 0 ? (
          <p className="empty">No entries yet. A payback is just an entry in the other direction — one rule, both directions.</p>
        ) : (
          <table className="plain">
            <thead>
              <tr>
                <th>Date</th>
                <th>From → to</th>
                <th className="num">Amount</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {data.ledger.slice(0, 30).map((e) => (
                <tr key={e.id}>
                  <td>{e.occurred_on}</td>
                  <td>
                    {name(e.from_member)} → {name(e.to_member)}
                  </td>
                  <td className="num">{formatCents(e.amount_cents)}</td>
                  <td>{e.note ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
