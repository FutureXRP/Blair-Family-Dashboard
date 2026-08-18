# FAMILY_BOARD.md

Persistent project context for **The Blair Family Board** — a household operations app for one family (not multi-tenant, not a product).

**Owner:** Matt Blair / PassageLab LLC
**Status:** Mock approved, pre-build
**Reference mock:** `blair-family-board.html` (single-file HTML, no backend, simulated alert outbox)

---

## 1. The job

Five people share one household calendar, one chore rotation, one money pile, and two drivers. The board exists to answer three questions in under five seconds, on a phone, from a parking lot:

1. **What's next, and who owns it?**
2. **Who is driving, and does anything collide?**
3. **Who owes who?**

Everything else is secondary. If a feature does not serve one of those three, it does not ship in v1.

The board is not a family social network, a photo album, a habit tracker, or a journal. It is logistics.

---

## 2. Family roster

Grade and age fields are intentionally blank. Do not populate them with guesses — they get entered once through the admin screen and are then authoritative.

| id | Name | Role | Lane color | Email | SMS | Notes |
|---|---|---|---|---|---|---|
| `matt` | Matt | Parent | `#1F5D4C` pine | yes | yes | Full admin. Primary driver for evening games. |
| `jennifer` | Jennifer | Parent | `#37479B` indigo | yes | yes | Full admin. Primary driver for school and appointments. |
| `grady` | Grady | Child | `#7A3A6E` plum | TBD | TBD | Grade TBD |
| `graham` | Graham | Child | `#8A5A2B` bronze | TBD | TBD | Grade TBD |
| `georgia` | Georgia | Child | `#136F6B` teal | TBD | TBD | Grade TBD |

Lane color is functional, not decorative. The same hex identifies a person on the runway, in the week grid, on the chore board, on avatars, and in the outbox. Never reuse a color for a category or a status.

**Roles:** `parent` sees and edits everything. `child` sees the whole family calendar and their own chores and balance, and can log a payment to a parent, but cannot edit the budget, edit another person's chores, or change alert routing.

---

## 3. Non-negotiables

These are hard rules. A PR that breaks one gets reverted, not patched.

1. **All money is integer cents.** No floats anywhere — not in the DB, not in JS, not in a chart. Parse at the input boundary, format at the render boundary, integers in between. Column type is `bigint`.
2. **Deterministic code does all arithmetic.** Balances, settle-up, budget pace, chore earnings, and lead times are computed in TypeScript. If an LLM is ever added to this project, it phrases things. It never computes a number that reaches the UI.
3. **No fabricated values in the UI.** If a field is unknown, render the empty state. Never fill a gap with a plausible-looking default. A blank grade is correct; a guessed grade is a bug.
4. **Every scheduled send is idempotent.** See §5.
5. **Quiet hours are enforced at the delivery layer,** not the scheduling layer. A rule can fire at 11:40 PM; the sender is what holds it.
6. **A child's phone number requires a parent to enter it.** Kids cannot add their own contact channels.
7. **One batch commit per session,** complete file replacements over surgical patches, per standing convention.

---

## 4. Data model

Supabase / Postgres. RLS on every table, keyed to `family_id` (single row today, but do not hardcode — it costs nothing now and saves a migration if this ever gets shared with another family).

```sql
create table members (
  id            text primary key,          -- 'matt', 'jennifer', ...
  family_id     uuid not null,
  name          text not null,
  role          text not null check (role in ('parent','child')),
  color_hex     text not null,
  email         text,
  phone_e164    text,
  grade         text,
  created_at    timestamptz default now()
);

create table events (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null,
  member_id     text not null references members(id),
  kind          text not null check (kind in ('game','appt','practice','school','work','church','other')),
  title         text not null,
  location      text,
  starts_at     timestamptz not null,
  ends_at       timestamptz not null,
  driver_id     text references members(id),   -- null = no ride needed
  notes         text,
  created_by    text references members(id),
  created_at    timestamptz default now()
);
create index on events (family_id, starts_at);

create table chores (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null,
  member_id     text not null references members(id),
  title         text not null,
  cadence       text not null,             -- 'daily' | 'weekly' | 'dow:tue' | 'once'
  due_local     time not null,             -- wall-clock time in family timezone
  value_cents   bigint not null default 0,
  active        boolean not null default true
);

create table chore_log (
  id            uuid primary key default gen_random_uuid(),
  chore_id      uuid not null references chores(id) on delete cascade,
  occurrence    date not null,             -- the day this instance was due
  completed_at  timestamptz,
  completed_by  text references members(id),
  unique (chore_id, occurrence)            -- one row per due instance
);

-- from_member put money out; to_member is who it was for.
-- A payback is just an entry pointing the other direction. One rule, both directions.
create table ledger (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null,
  from_member   text not null references members(id),
  to_member     text not null references members(id),
  amount_cents  bigint not null check (amount_cents > 0),
  note          text,
  occurred_on   date not null default current_date,
  created_at    timestamptz default now(),
  check (from_member <> to_member)
);

create table budget_categories (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null,
  name          text not null,
  planned_cents bigint not null,
  period_month  date not null              -- first of month
);

create table budget_entries (
  id            uuid primary key default gen_random_uuid(),
  category_id   uuid not null references budget_categories(id) on delete cascade,
  amount_cents  bigint not null,
  note          text,
  spent_on      date not null default current_date,
  entered_by    text references members(id)
);

create table alert_rules (
  id            text primary key,
  family_id     uuid not null,
  label         text not null,
  watch         text not null,             -- 'game'|'appt'|'practice'|'driver'|'chore'|'budget'|'money'|'meals'
  lead_minutes  integer not null default 0,
  audience      text[] not null,           -- member ids, or 'driver' / 'assignee' tokens
  channels      text[] not null,           -- 'sms' | 'email' | 'push'
  enabled       boolean not null default true
);

create table alert_channels (
  member_id     text references members(id),
  channel       text check (channel in ('sms','email','push')),
  enabled       boolean not null default false,
  primary key (member_id, channel)
);

create table outbox (
  id              uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,     -- see §5
  rule_id         text references alert_rules(id),
  member_id       text references members(id),
  channel         text not null,
  destination     text not null,            -- phone or email, snapshotted at send time
  subject         text,
  body            text not null,
  scheduled_for   timestamptz not null,
  sent_at         timestamptz,
  status          text not null default 'queued',  -- queued|sent|held|failed|skipped
  provider_id     text,
  error           text
);
create index on outbox (status, scheduled_for);
```

**Timezone:** the family runs on `America/Chicago`. Store everything as `timestamptz`, convert at the edges. Chore `due_local` is deliberately a wall-clock `time`, not a timestamp — "dishes by 7 PM" must not drift with DST.

---

## 5. Alert engine

This is the part that decides whether the board survives. A family board that texts a kid at 11 PM, or sends the same reminder three times because two cron ticks overlapped, gets muted within a week and is then dead. Build this before the pretty parts.

### Pipeline

```
cron (*/5 min)
  → materialize: find events/chores in the horizon that match an enabled rule
  → resolve audience (expand 'driver' / 'assignee' tokens to real member ids)
  → filter by alert_channels (a rule can request SMS; the person's toggle wins)
  → compute idempotency_key
  → INSERT ... ON CONFLICT (idempotency_key) DO NOTHING
  → sender picks up status='queued' AND scheduled_for <= now()
  → quiet-hours gate
  → provider call → status='sent' + provider_id, or 'failed' + error
```

### Idempotency

```
idempotency_key = sha256(rule_id | subject_type | subject_id | occurrence_date | member_id | channel)
```

`subject_id` is the event id, chore id, or budget category id. Because the key is a unique index, the cron can run twice, overlap itself, or be manually replayed and the family still gets exactly one message. **Never dedupe in application memory.** The database is the only source of truth for "did this already go out."

### Quiet hours

Default `21:30` → `06:30` local, configurable per member. Behavior inside the window:

- `severity: routine` → hold until the window opens, then send.
- `severity: urgent` → send anyway. Only two rules are urgent: driver reassignment and a same-day event cancellation.
- Anything held longer than its own relevance (a reminder for an event that already started) is marked `skipped`, not sent. A late reminder is worse than no reminder.

### Rules shipped in v1

| Rule | Watches | Lead | To | Channels |
|---|---|---|---|---|
| Ball game reminder | `game` | 2 h | Both parents | Text + email |
| Game day driver ping | `driver` | 45 min | The assigned driver | Text |
| Appointment reminder | `appt` | 24 h | Both parents | Email |
| Chore nudge | `chore` | at due time | The assignee | Text + push |
| Weekly money summary | `money` | Sun 6 PM | Both parents | Email |
| Budget overspend | `budget` | on crossing | Both parents | Text |
| Dinner plan gaps | `meals` | Sun 4 PM | Both parents | Text (off by default) |

### Copy discipline

Every SMS opens with `BLAIR BOARD — ` so it is identifiable in a lock screen preview, and fits in one segment (160 chars) whenever possible. Two segments is acceptable for game reminders; three is a bug.

Banned from all generated copy: "seamlessly," "effortlessly," "delve," "elevate," "unlock," "journey," "leverage" (as a verb), and any exclamation point outside a child-facing chore congratulation.

Failure copy states what happened and what to do. It does not apologize. "Text to Grady failed — no number on file. Add one in Settings." Not "Sorry, we couldn't send that."

### Inbound

Twilio inbound webhook handles exactly two keywords in v1:

- `SWAP` — releases the sender's driver assignment and texts the other parent.
- `STOP` — carrier-mandated. Sets all that member's channels to disabled and surfaces a banner on the board so a parent knows why the kid stopped getting nudges.

Everything else gets a one-line reply pointing at the board. Do not build a conversational SMS interface.

---

## 6. Surfaces

### Today's runway (the signature element)

One shared time axis, 6 AM to 10 PM, one lane per person, a live now-needle. School and work render as dashed outlines because they are fixed and uninteresting; games and appointments render as solid color blocks. **Overlapping driver assignments render as a shaded column across all lanes.** This is the single most valuable thing on the board — it surfaces the 4:45 PM scramble at 7 AM.

Do not replace this with five stacked mini-calendars. The whole point is one axis.

### Today

Next up, chores due, your standing (owed / owe, open chores, budget left), rides to cover for the next 48 hours, dinner plan.

### Calendar

Week grid, Monday-first, driver visible on every event that needs one. Quick-add inline. Month view is deliberately out of scope for v1 — nobody plans a Tuesday from a month grid.

### Chores

One column per person. Streaks. Dollar value banks to the child's balance on completion. A completed chore writes a `chore_log` row; it never mutates the `chores` row.

### Money

- **Settle up:** net every member from the ledger, then greedy-match largest debtor to largest creditor. This produces the minimum number of transfers, not one row per ledger entry. Verified against the seed data: 5 ledger entries collapse to 4 transfers.
- **Ledger:** one uniform rule — `from_member` put money out, `to_member` benefited. A payback is an entry in the other direction. Do not add a separate "payment" type.
- **Budget:** planned vs spent per category, plus pace against the calendar (day-of-month / days-in-month). Over-pace is the useful signal, not over-budget, which arrives too late to act on.
- **Kid balances:** allowance plus banked chore earnings.

### Alerts

Per-member channel matrix, rule list with enable toggles, and a **live preview pane showing the literal text and email body each rule will produce.** Keep the preview permanently. Being able to read the exact message before it goes to a kid's phone is what makes this trustworthy.

---

## 7. Stack

- **Next.js (App Router)** on **Vercel**
- **Supabase** — Postgres, Auth, RLS
- **Vercel Cron** — `*/5 * * * *` hitting `/api/alerts/tick`, protected by `CRON_SECRET`
- **Resend** — transactional email
- **Twilio** — SMS + inbound webhook
- **Web Push** (VAPID) — free, works on iOS 16.4+ for installed PWAs, worth it to keep kid alerts off SMS billing

No Stripe. No payments processor. The money features are bookkeeping between family members, not transfers. Do not add real money movement.

---

## 8. Build order

1. Schema, RLS, seed the five members. Nothing renders yet.
2. Events CRUD + week grid + Today's runway. This alone is worth shipping.
3. Alert engine: cron, outbox, idempotency, quiet hours, **Resend only.** Prove it never double-sends before spending money on SMS.
4. Twilio + inbound `SWAP` / `STOP`.
5. Chores + chore_log + earnings.
6. Ledger + settle-up + budget.
7. Web push, PWA install, offline read of today's runway.

Ship each phase to the family and let it break in real use before starting the next. Standing preference is ship-first-then-iterate; this project is the strongest case for it, because the people filing the bug reports live in the house.

---

## 9. Open decisions

- **Grades and ages** for Grady, Graham, and Georgia — needed for school calendar imports and for the child/parent role cutoff.
- **Kid phone numbers** — which kids get SMS at all, versus push-only.
- **School calendar import** — most districts publish an `.ics`. Worth a one-way subscribe in v2; do not hand-enter a school year.
- **Sports schedule import** — TeamSnap and GameChanger both export `.ics`. Same call.
- **Photo/attachment on events** (a field map, a doctor's paperwork) — deferred, but the events table should get a `attachments jsonb` column before the first migration hardens.
