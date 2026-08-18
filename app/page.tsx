import Runway, { type RunwayLane } from "@/components/Runway";
import { getBoardData } from "@/lib/data";
import { formatCentsCompact } from "@/lib/money";
import { formatDay, formatTime, localDateString, localMinutes } from "@/lib/time";
import { FAMILY_TIMEZONE } from "@/lib/types";
import {
  choresDueOn,
  driverOverlapIntervals,
  eventsOn,
  isOutlineKind,
  memberBalanceCents,
  memberById,
} from "@/lib/derive";
import { completeChore, setDinnerPlan } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function TodayPage() {
  const data = await getBoardData();
  const now = new Date();
  const today = localDateString(now);
  const byId = memberById(data.members);

  const todaysEvents = eventsOn(data.events, today);
  const lanes: RunwayLane[] = data.members.map((m) => ({
    memberId: m.id,
    name: m.name,
    color: m.color_hex,
    blocks: todaysEvents
      .filter((e) => e.member_id === m.id)
      .map((e) => ({
        id: e.id,
        title: e.title,
        startMin: localMinutes(new Date(e.starts_at)),
        endMin: localMinutes(new Date(e.ends_at)),
        solid: !isOutlineKind(e.kind),
        color: m.color_hex,
      })),
  }));
  const driverColumns = driverOverlapIntervals(data.events, today);

  const upcoming = data.events
    .filter((e) => !e.canceled_at && new Date(e.starts_at).getTime() >= now.getTime())
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const nextUp = upcoming[0];

  const in48h = upcoming.filter(
    (e) => new Date(e.starts_at).getTime() <= now.getTime() + 48 * 60 * 60 * 1000
  );
  const rides = in48h.filter((e) => e.kind === "game" || e.kind === "appt" || e.kind === "practice");

  const dueToday = choresDueOn(today, data.chores, data.choreLog);

  const stoppedMembers = data.members.filter((m) => m.sms_stopped_at);

  return (
    <main>
      <h1>Today</h1>
      <p className="sub">{formatDay(now)} · {FAMILY_TIMEZONE}</p>

      {!data.configured && (
        <div className="banner">
          Supabase is not configured. Copy <code>.env.example</code> to <code>.env.local</code>, run the migration in{" "}
          <code>supabase/migrations/</code> and the seed in <code>supabase/seed.sql</code>, then restart. Every surface
          below renders its empty state until then.
        </div>
      )}

      {stoppedMembers.map((m) => (
        <div className="banner danger" key={m.id}>
          {m.name} texted STOP — all their alert channels are off, so they are not getting nudges. A parent can re-enter
          their number in Settings to turn texts back on.
        </div>
      ))}

      <section className="card">
        <h2>Today&apos;s runway</h2>
        {data.members.length === 0 ? (
          <p className="empty">No family members yet. Run the seed, then this becomes five lanes on one time axis.</p>
        ) : (
          <Runway lanes={lanes} driverColumns={driverColumns} timeZone={FAMILY_TIMEZONE} />
        )}
        {driverColumns.length > 0 && (
          <p style={{ color: "var(--danger)", fontWeight: 600, marginBottom: 0 }}>
            Driver overlap today — two rides collide in the shaded window. Sort it out now, not at 4:45.
          </p>
        )}
      </section>

      <div className="grid2">
        <section className="card">
          <h2>Next up</h2>
          {!nextUp ? (
            <p className="empty">Nothing on the calendar ahead.</p>
          ) : (
            <p style={{ margin: 0 }}>
              <span className="chip">
                <span className="dot" style={{ background: byId.get(nextUp.member_id)?.color_hex ?? "var(--muted)" }} />
                {byId.get(nextUp.member_id)?.name ?? nextUp.member_id}
              </span>{" "}
              — <strong>{nextUp.title}</strong>, {formatDay(new Date(nextUp.starts_at))} at{" "}
              {formatTime(new Date(nextUp.starts_at))}
              {nextUp.location ? ` · ${nextUp.location}` : ""}
              {nextUp.driver_id ? ` · ${byId.get(nextUp.driver_id)?.name ?? nextUp.driver_id} drives` : ""}
            </p>
          )}
        </section>

        <section className="card">
          <h2>Rides — next 48 hours</h2>
          {rides.length === 0 ? (
            <p className="empty">No games, practices, or appointments in the next 48 hours.</p>
          ) : (
            <table className="plain">
              <tbody>
                {rides.map((e) => (
                  <tr key={e.id}>
                    <td>
                      {formatDay(new Date(e.starts_at))} {formatTime(new Date(e.starts_at))}
                    </td>
                    <td>
                      {byId.get(e.member_id)?.name ?? e.member_id} — {e.title}
                    </td>
                    <td>
                      {e.driver_id ? (
                        <span className="chip">
                          <span className="dot" style={{ background: byId.get(e.driver_id)?.color_hex ?? "var(--muted)" }} />
                          {byId.get(e.driver_id)?.name ?? e.driver_id} drives
                        </span>
                      ) : (
                        <span style={{ color: "var(--danger)", fontWeight: 600 }}>No driver assigned</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="card">
          <h2>Chores due today</h2>
          {dueToday.length === 0 ? (
            <p className="empty">No chores due today.</p>
          ) : (
            <table className="plain">
              <tbody>
                {dueToday.map(({ chore, done }) => (
                  <tr key={chore.id}>
                    <td>
                      <span className="chip">
                        <span className="dot" style={{ background: byId.get(chore.member_id)?.color_hex ?? "var(--muted)" }} />
                        {byId.get(chore.member_id)?.name ?? chore.member_id}
                      </span>
                    </td>
                    <td className={done ? "" : undefined} style={done ? { textDecoration: "line-through", color: "var(--muted)" } : undefined}>
                      {chore.title} · by {chore.due_local.slice(0, 5)}
                    </td>
                    <td>
                      {done ? (
                        "Done"
                      ) : (
                        <form action={completeChore}>
                          <input type="hidden" name="chore_id" value={chore.id} />
                          <input type="hidden" name="completed_by" value={chore.member_id} />
                          <button type="submit">Mark done</button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="card">
          <h2>Standing</h2>
          {data.members.length === 0 ? (
            <p className="empty">No members yet.</p>
          ) : (
            <table className="plain">
              <thead>
                <tr>
                  <th>Who</th>
                  <th className="num">Balance</th>
                  <th className="num">Open chores today</th>
                </tr>
              </thead>
              <tbody>
                {data.members.map((m) => {
                  const balance = memberBalanceCents(m.id, data.chores, data.choreLog, data.ledger);
                  const open = dueToday.filter((d) => d.chore.member_id === m.id && !d.done).length;
                  return (
                    <tr key={m.id}>
                      <td>
                        <span className="chip">
                          <span className="dot" style={{ background: m.color_hex }} />
                          {m.name}
                        </span>
                      </td>
                      <td className="num" style={{ color: balance < 0 ? "var(--danger)" : undefined }}>
                        {formatCentsCompact(balance)}
                      </td>
                      <td className="num">{open}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <section className="card">
        <h2>Dinner — next 7 days</h2>
        <table className="plain">
          <tbody>
            {Array.from({ length: 7 }, (_, i) => {
              const d = new Date(now.getTime() + i * 24 * 60 * 60 * 1000);
              const ds = localDateString(d);
              const plan = data.dinnerPlans.find((p) => p.plan_date === ds);
              return (
                <tr key={ds}>
                  <td style={{ width: 130 }}>{formatDay(d)}</td>
                  <td>
                    {plan ? (
                      <>
                        {plan.title}
                        {plan.cook_id ? ` · ${byId.get(plan.cook_id)?.name ?? plan.cook_id} cooks` : ""}
                      </>
                    ) : (
                      <form action={setDinnerPlan} className="row">
                        <input type="hidden" name="plan_date" value={ds} />
                        <input name="title" placeholder="No plan yet" aria-label={`Dinner plan for ${ds}`} />
                        <select name="cook_id" defaultValue="">
                          <option value="">Cook…</option>
                          {data.members.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                        <button type="submit">Save</button>
                      </form>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </main>
  );
}
