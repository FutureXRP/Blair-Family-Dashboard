import { getBoardData } from "@/lib/data";
import { updateMember } from "@/app/actions";

export const dynamic = "force-dynamic";

// The admin screen. Grades and contact channels get entered once here and
// are then authoritative — blank fields stay blank until a parent fills
// them; the board never fills a gap with a plausible-looking default.
// A child's phone number requires a parent to enter it here.

export default async function SettingsPage() {
  const data = await getBoardData();

  return (
    <main>
      <h1>Settings</h1>
      <p className="sub">
        Roster, contact channels, quiet hours. Kid phone numbers are entered here by a parent — kids cannot add their
        own.
      </p>

      {!data.configured && <div className="banner">Supabase is not configured — the roster renders empty until it is.</div>}

      {data.members.length === 0 ? (
        <p className="empty">No members yet. Run the seed in supabase/seed.sql.</p>
      ) : (
        data.members.map((m) => (
          <section className="card" key={m.id}>
            <h2>
              <span className="chip" style={{ textTransform: "none", letterSpacing: 0, fontSize: 15 }}>
                <span className="dot" style={{ background: m.color_hex }} />
                {m.name}
              </span>{" "}
              <span style={{ fontWeight: 400 }}>· {m.role}</span>
            </h2>
            {m.sms_stopped_at && (
              <div className="banner danger" style={{ marginBottom: 12 }}>
                {m.name} texted STOP on {m.sms_stopped_at.slice(0, 10)}. Re-entering their number below clears this and
                re-enables texting.
              </div>
            )}
            <form action={updateMember} className="row">
              <input type="hidden" name="member_id" value={m.id} />
              <label>
                Email <input name="email" type="email" defaultValue={m.email ?? ""} placeholder="none on file" />
              </label>
              <label>
                Phone <input name="phone_e164" defaultValue={m.phone_e164 ?? ""} placeholder="+1..." />
              </label>
              {m.role === "child" && (
                <label>
                  Grade <input name="grade" defaultValue={m.grade ?? ""} placeholder="not set" style={{ width: 70 }} />
                </label>
              )}
              <label>
                Quiet from <input name="quiet_start" type="time" defaultValue={m.quiet_start?.slice(0, 5) ?? "21:30"} />
              </label>
              <label>
                until <input name="quiet_end" type="time" defaultValue={m.quiet_end?.slice(0, 5) ?? "06:30"} />
              </label>
              <button type="submit" className="primary">
                Save
              </button>
            </form>
          </section>
        ))
      )}
    </main>
  );
}
