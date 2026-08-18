# The Blair Family Board

Household operations app for one family — not multi-tenant, not a product. Full context and hard rules live in [`Build.md`](Build.md); this file covers running it.

The board answers three questions in under five seconds, on a phone, from a parking lot:

1. **What's next, and who owns it?**
2. **Who is driving, and does anything collide?**
3. **Who owes who?**

## Stack

Next.js (App Router) on Vercel · Supabase (Postgres, RLS) · Vercel Cron → `/api/alerts/tick` · Resend (email) · Twilio (SMS + inbound webhook).

## Setup

1. **Database.** Create a Supabase project, then run `supabase/migrations/0001_init.sql` followed by `supabase/seed.sql` (SQL editor or `supabase db push`). The seed installs the family, the five members, and the seven v1 alert rules. Grades and kid contact info are deliberately blank — they get entered once on the Settings screen and are then authoritative.
2. **Env.** Copy `.env.example` to `.env.local` and fill in Supabase keys, `CRON_SECRET`, and (when those phases ship) Resend and Twilio credentials. Without env vars every surface renders its empty state — nothing is fabricated.
3. **Run.** `npm install && npm run dev`.

## Alert engine

`GET /api/alerts/tick` (Bearer `CRON_SECRET`, wired to Vercel Cron every 5 minutes in `vercel.json`):

```
materialize → resolve audience → filter by channel toggles
→ idempotency key → INSERT ... ON CONFLICT DO NOTHING
→ sender picks up queued+due → quiet-hours gate → provider call
```

- **Idempotency**: `sha256(rule_id|subject_type|subject_id|occurrence_date|member_id|channel)` backs a unique index on `outbox`. Overlapping ticks and manual replays produce exactly one message. The database is the only dedupe.
- **Quiet hours** (default 21:30 → 06:30, per-member) are enforced by the sender, not the scheduler. Routine messages hold until the window opens; only driver reassignment and same-day cancellation are urgent and break through. Anything that would arrive after its own relevance is skipped, not sent late.
- **Inbound SMS** (`POST /api/inbound/sms`, Twilio webhook) handles exactly `SWAP` (hand next-24 h driver assignments to the other parent, urgent text to them) and `STOP` (carrier-mandated; disables the member's channels and banners the board). Everything else gets one line pointing at the board.

## Tests

`npm test` — the deterministic core: integer-cents parsing/formatting, settle-up minimum transfers, budget pace, quiet-hours gate, idempotency keys, materializer determinism, DST-stable chore times.

## Build order & current phase

Per `Build.md` §8 this repo ships phases 1–6 as code: schema + RLS + seed, events CRUD + week grid + Today's runway, the alert engine (Resend first — prove it never double-sends before spending money on SMS), Twilio inbound, chores + earnings, ledger + settle-up + budget. Web push / PWA (phase 7) is stubbed: the push provider reports itself unconfigured in the outbox rather than pretending to send.

Before exposing the app beyond the household, wire Supabase Auth sign-in and the `member_auth` mapping (the RLS policies are already keyed to it); the server currently reads with the service role for the single-family deployment.
