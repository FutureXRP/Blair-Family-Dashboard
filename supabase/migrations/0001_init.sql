-- The Blair Family Board — initial schema.
-- All money is integer cents (bigint). Everything time-based is timestamptz,
-- except chore due_local, which is deliberately a wall-clock time so
-- "dishes by 7 PM" does not drift with DST.

create table families (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  timezone      text not null default 'America/Chicago',
  created_at    timestamptz default now()
);

create table members (
  id            text primary key,          -- 'matt', 'jennifer', ...
  family_id     uuid not null references families(id),
  name          text not null,
  role          text not null check (role in ('parent','child')),
  color_hex     text not null,
  email         text,
  phone_e164    text,
  grade         text,
  quiet_start   time not null default '21:30',
  quiet_end     time not null default '06:30',
  sms_stopped_at timestamptz,               -- set by inbound STOP; drives the board banner
  created_at    timestamptz default now()
);

create table events (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references families(id),
  member_id     text not null references members(id),
  kind          text not null check (kind in ('game','appt','practice','school','work','church','other')),
  title         text not null,
  location      text,
  starts_at     timestamptz not null,
  ends_at       timestamptz not null,
  driver_id     text references members(id),   -- null = no ride needed
  notes         text,
  attachments   jsonb not null default '[]',   -- reserved before the schema hardens (§9)
  canceled_at   timestamptz,                   -- same-day cancellation drives an urgent alert
  created_by    text references members(id),
  created_at    timestamptz default now()
);
create index on events (family_id, starts_at);

create table chores (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references families(id),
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
  family_id     uuid not null references families(id),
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
  family_id     uuid not null references families(id),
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
  family_id     uuid not null references families(id),
  label         text not null,
  watch         text not null,             -- 'game'|'appt'|'practice'|'driver'|'chore'|'budget'|'money'|'meals'
  lead_minutes  integer not null default 0,
  audience      text[] not null,           -- member ids, or 'driver' / 'assignee' tokens
  channels      text[] not null,           -- 'sms' | 'email' | 'push'
  severity      text not null default 'routine' check (severity in ('routine','urgent')),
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
  idempotency_key text not null unique,     -- sha256(rule_id|subject_type|subject_id|occurrence_date|member_id|channel)
  rule_id         text references alert_rules(id),
  member_id       text references members(id),
  channel         text not null,
  destination     text not null,            -- phone or email, snapshotted at send time
  subject         text,
  body            text not null,
  severity        text not null default 'routine',
  relevant_until  timestamptz,              -- held past this → skipped, not sent
  scheduled_for   timestamptz not null,
  sent_at         timestamptz,
  status          text not null default 'queued',  -- queued|sent|held|failed|skipped
  provider_id     text,
  error           text
);
create index on outbox (status, scheduled_for);

create table dinner_plans (
  family_id     uuid not null references families(id),
  plan_date     date not null,
  title         text not null,
  cook_id       text references members(id),
  primary key (family_id, plan_date)
);

-- ---------------------------------------------------------------------------
-- Row-level security. Single family today, but keyed to family_id everywhere
-- so this never needs a migration if it is ever shared with another family.
-- ---------------------------------------------------------------------------

alter table families          enable row level security;
alter table members           enable row level security;
alter table events            enable row level security;
alter table chores            enable row level security;
alter table chore_log         enable row level security;
alter table ledger            enable row level security;
alter table budget_categories enable row level security;
alter table budget_entries    enable row level security;
alter table alert_rules       enable row level security;
alter table alert_channels    enable row level security;
alter table outbox            enable row level security;
alter table dinner_plans      enable row level security;

-- Maps the authenticated Supabase user to a member row.
create table member_auth (
  auth_user_id  uuid primary key,
  member_id     text not null unique references members(id)
);
alter table member_auth enable row level security;

create or replace function current_member_id() returns text
language sql stable security definer set search_path = public as $$
  select member_id from member_auth where auth_user_id = auth.uid()
$$;

create or replace function current_family_id() returns uuid
language sql stable security definer set search_path = public as $$
  select m.family_id from members m where m.id = current_member_id()
$$;

create or replace function current_member_role() returns text
language sql stable security definer set search_path = public as $$
  select m.role from members m where m.id = current_member_id()
$$;

create policy "own auth row" on member_auth
  for select using (auth_user_id = auth.uid());

create policy "family read" on families
  for select using (id = current_family_id());

-- Everyone in the family sees the whole roster and the whole calendar.
create policy "family read" on members
  for select using (family_id = current_family_id());
create policy "parents edit members" on members
  for all using (family_id = current_family_id() and current_member_role() = 'parent')
  with check (family_id = current_family_id() and current_member_role() = 'parent');

create policy "family read" on events
  for select using (family_id = current_family_id());
create policy "family write" on events
  for all using (family_id = current_family_id())
  with check (family_id = current_family_id());

create policy "family read" on chores
  for select using (family_id = current_family_id());
create policy "parents edit chores" on chores
  for all using (family_id = current_family_id() and current_member_role() = 'parent')
  with check (family_id = current_family_id() and current_member_role() = 'parent');

create policy "family read" on chore_log
  for select using (exists (select 1 from chores c where c.id = chore_id and c.family_id = current_family_id()));
-- A child can complete their own chore; a parent can complete anyone's.
create policy "complete own chore" on chore_log
  for insert with check (exists (
    select 1 from chores c
    where c.id = chore_id
      and c.family_id = current_family_id()
      and (c.member_id = current_member_id() or current_member_role() = 'parent')
  ));
create policy "update own chore log" on chore_log
  for update using (exists (
    select 1 from chores c
    where c.id = chore_id
      and c.family_id = current_family_id()
      and (c.member_id = current_member_id() or current_member_role() = 'parent')
  ));

create policy "family read" on ledger
  for select using (family_id = current_family_id());
-- A child can log a payment they are a party to; parents can log anything.
create policy "log own payment" on ledger
  for insert with check (
    family_id = current_family_id()
    and (current_member_role() = 'parent' or from_member = current_member_id())
  );

create policy "family read" on budget_categories
  for select using (family_id = current_family_id());
create policy "parents edit budget" on budget_categories
  for all using (family_id = current_family_id() and current_member_role() = 'parent')
  with check (family_id = current_family_id() and current_member_role() = 'parent');

create policy "family read" on budget_entries
  for select using (exists (select 1 from budget_categories bc where bc.id = category_id and bc.family_id = current_family_id()));
create policy "parents edit budget entries" on budget_entries
  for all using (exists (select 1 from budget_categories bc where bc.id = category_id and bc.family_id = current_family_id()) and current_member_role() = 'parent')
  with check (exists (select 1 from budget_categories bc where bc.id = category_id and bc.family_id = current_family_id()) and current_member_role() = 'parent');

create policy "family read" on alert_rules
  for select using (family_id = current_family_id());
create policy "parents edit alert rules" on alert_rules
  for all using (family_id = current_family_id() and current_member_role() = 'parent')
  with check (family_id = current_family_id() and current_member_role() = 'parent');

create policy "family read" on alert_channels
  for select using (exists (select 1 from members m where m.id = member_id and m.family_id = current_family_id()));
-- Alert routing is parent-only. Kids cannot add their own contact channels.
create policy "parents edit alert channels" on alert_channels
  for all using (current_member_role() = 'parent')
  with check (current_member_role() = 'parent');

-- Outbox is written by the service role (cron) only; parents can read it.
create policy "parents read outbox" on outbox
  for select using (current_member_role() = 'parent');

create policy "family read" on dinner_plans
  for select using (family_id = current_family_id());
create policy "family write" on dinner_plans
  for all using (family_id = current_family_id())
  with check (family_id = current_family_id());
