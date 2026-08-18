import { getBoardData } from "@/lib/data";
import { formatCentsCompact } from "@/lib/money";
import { localDateString } from "@/lib/time";
import { choresDueOn, choreStreak, memberById } from "@/lib/derive";
import { addChore, completeChore } from "@/app/actions";

export const dynamic = "force-dynamic";

// One column per person. Streaks. Dollar value banks to the child's balance
// on completion — a completed chore writes a chore_log row; it never mutates
// the chores row.

export default async function ChoresPage() {
  const data = await getBoardData();
  const today = localDateString(new Date());
  const byId = memberById(data.members);
  const dueToday = choresDueOn(today, data.chores, data.choreLog);

  return (
    <main>
      <h1>Chores</h1>
      <p className="sub">Done marks bank the dollar value to the kid&apos;s balance. Streaks count consecutive days.</p>

      {!data.configured && <div className="banner">Supabase is not configured — columns render empty until it is.</div>}

      {data.members.length === 0 ? (
        <p className="empty">No family members yet.</p>
      ) : (
        <div className="chore-cols">
          {data.members.map((m) => {
            const mine = data.chores.filter((c) => c.member_id === m.id && c.active);
            return (
              <div className="chore-col" key={m.id}>
                <header>
                  <span className="dot" style={{ background: m.color_hex, width: 11, height: 11, borderRadius: "50%", display: "inline-block" }} />
                  {m.name}
                </header>
                {mine.length === 0 && <p className="empty" style={{ padding: 0, fontSize: 13 }}>No chores assigned.</p>}
                {mine.map((chore) => {
                  const dueEntry = dueToday.find((d) => d.chore.id === chore.id);
                  const done = dueEntry?.done ?? false;
                  const dueNow = !!dueEntry;
                  const streak = choreStreak(chore.id, data.choreLog, today);
                  return (
                    <div className={`chore-item${done ? " done" : ""}`} key={chore.id}>
                      <div>{chore.title}</div>
                      <div className="meta">
                        <span>
                          {chore.cadence} · {chore.due_local.slice(0, 5)}
                          {chore.value_cents > 0 ? ` · ${formatCentsCompact(chore.value_cents)}` : ""}
                        </span>
                        {streak > 0 && <span className="streak">{streak}-day streak</span>}
                      </div>
                      {dueNow && !done && (
                        <form action={completeChore} style={{ marginTop: 5 }}>
                          <input type="hidden" name="chore_id" value={chore.id} />
                          <input type="hidden" name="completed_by" value={chore.member_id} />
                          <button type="submit">Done{chore.value_cents > 0 ? ` · bank ${formatCentsCompact(chore.value_cents)}` : ""}</button>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      <section className="card" style={{ marginTop: 18 }}>
        <h2>Add chore</h2>
        <form action={addChore} className="row">
          <input name="title" placeholder="Title" required style={{ minWidth: 160 }} />
          <select name="member_id" required defaultValue="">
            <option value="" disabled>
              Who
            </option>
            {data.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <select name="cadence" defaultValue="daily">
            <option value="daily">daily</option>
            <option value="weekly">weekly (Sat)</option>
            <option value="dow:mon">Mondays</option>
            <option value="dow:tue">Tuesdays</option>
            <option value="dow:wed">Wednesdays</option>
            <option value="dow:thu">Thursdays</option>
            <option value="dow:fri">Fridays</option>
            <option value="dow:sat">Saturdays</option>
            <option value="dow:sun">Sundays</option>
            <option value="once">once</option>
          </select>
          <input name="due_local" type="time" required defaultValue="19:00" />
          <input name="value" placeholder="$ value" style={{ width: 90 }} />
          <button type="submit" className="primary">
            Add
          </button>
        </form>
        <p className="sub" style={{ margin: "8px 0 0", fontSize: 13 }}>
          Due time is wall-clock in {byId.size > 0 ? "the family timezone" : "America/Chicago"} — &quot;dishes by 7 PM&quot; does not drift with DST.
        </p>
      </section>
    </main>
  );
}
