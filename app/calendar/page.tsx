import Link from "next/link";
import { getBoardData } from "@/lib/data";
import { formatTime, localDateString, localParts, zonedTime } from "@/lib/time";
import { eventsOn, memberById } from "@/lib/derive";
import { addEvent, cancelEvent } from "@/app/actions";

export const dynamic = "force-dynamic";

// Week grid, Monday-first, driver visible on every event that needs one.
// Month view is deliberately out of scope — nobody plans a Tuesday from a
// month grid.

const KINDS = ["game", "appt", "practice", "school", "work", "church", "other"] as const;

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  const { week } = await searchParams;
  const weekOffset = parseInt(week ?? "0", 10) || 0;
  const data = await getBoardData();
  const byId = memberById(data.members);

  const now = new Date();
  const today = localDateString(now);
  // Find this week's Monday in the family timezone.
  const weekdayIndex: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
  const idx = weekdayIndex[localParts(now).weekday] ?? 0;
  const monday = new Date(zonedTime(today, "12:00").getTime() - idx * 24 * 60 * 60 * 1000 + weekOffset * 7 * 24 * 60 * 60 * 1000);

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday.getTime() + i * 24 * 60 * 60 * 1000);
    return { date: d, dateStr: localDateString(d) };
  });

  return (
    <main>
      <h1>Calendar</h1>
      <p className="sub">
        <Link href={`/calendar?week=${weekOffset - 1}`}>← previous</Link>
        {" · "}
        <Link href="/calendar">this week</Link>
        {" · "}
        <Link href={`/calendar?week=${weekOffset + 1}`}>next →</Link>
      </p>

      {!data.configured && (
        <div className="banner">Supabase is not configured — the grid renders empty until it is.</div>
      )}

      <div className="week">
        {days.map(({ date, dateStr }) => {
          const dayEvents = eventsOn(data.events, dateStr);
          const p = localParts(date);
          return (
            <div className={`day${dateStr === today ? " today" : ""}`} key={dateStr}>
              <h3>
                {p.weekday} {p.month}/{p.day}
              </h3>
              {dayEvents.length === 0 && <div className="empty" style={{ padding: 0, fontSize: 12 }}>—</div>}
              {dayEvents.map((e) => {
                const owner = byId.get(e.member_id);
                const driver = e.driver_id ? byId.get(e.driver_id) : null;
                return (
                  <div className="week-event" key={e.id} style={{ borderLeftColor: owner?.color_hex ?? "var(--muted)" }}>
                    <div>
                      <strong>{formatTime(new Date(e.starts_at))}</strong> {e.title}
                    </div>
                    <div className="who">{owner?.name ?? e.member_id}</div>
                    {driver && (
                      <div className="drive" style={{ color: driver.color_hex }}>
                        {driver.name} drives
                      </div>
                    )}
                    <form action={cancelEvent} style={{ marginTop: 3 }}>
                      <input type="hidden" name="event_id" value={e.id} />
                      <button type="submit" style={{ fontSize: 11, padding: "1px 7px" }}>
                        Cancel
                      </button>
                    </form>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      <section className="card" style={{ marginTop: 18 }}>
        <h2>Quick add</h2>
        <form action={addEvent} className="row">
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
          <select name="kind" defaultValue="game">
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          <input name="date" type="date" required defaultValue={today} />
          <input name="start" type="time" required />
          <input name="end" type="time" />
          <select name="driver_id" defaultValue="">
            <option value="">No ride needed</option>
            {data.members
              .filter((m) => m.role === "parent")
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} drives
                </option>
              ))}
          </select>
          <input name="location" placeholder="Location" />
          <button type="submit" className="primary">
            Add
          </button>
        </form>
      </section>
    </main>
  );
}
