-- Seed: one family, five members, the seven v1 alert rules.
-- Grades, ages, and kid contact channels are intentionally blank — they get
-- entered once through the admin screen and are then authoritative.

insert into families (id, name, timezone)
values ('00000000-0000-0000-0000-000000000001', 'Blair', 'America/Chicago');

insert into members (id, family_id, name, role, color_hex, email, phone_e164, grade) values
  ('matt',     '00000000-0000-0000-0000-000000000001', 'Matt',     'parent', '#1F5D4C', null, null, null),
  ('jennifer', '00000000-0000-0000-0000-000000000001', 'Jennifer', 'parent', '#37479B', null, null, null),
  ('grady',    '00000000-0000-0000-0000-000000000001', 'Grady',    'child',  '#7A3A6E', null, null, null),
  ('graham',   '00000000-0000-0000-0000-000000000001', 'Graham',   'child',  '#8A5A2B', null, null, null),
  ('georgia',  '00000000-0000-0000-0000-000000000001', 'Georgia',  'child',  '#136F6B', null, null, null);

-- Parents get email + SMS. Kid channels stay disabled until a parent enters
-- a contact channel — kids cannot add their own.
insert into alert_channels (member_id, channel, enabled) values
  ('matt', 'sms', true), ('matt', 'email', true), ('matt', 'push', false),
  ('jennifer', 'sms', true), ('jennifer', 'email', true), ('jennifer', 'push', false),
  ('grady', 'sms', false), ('grady', 'email', false), ('grady', 'push', false),
  ('graham', 'sms', false), ('graham', 'email', false), ('graham', 'push', false),
  ('georgia', 'sms', false), ('georgia', 'email', false), ('georgia', 'push', false);

insert into alert_rules (id, family_id, label, watch, lead_minutes, audience, channels, severity, enabled) values
  ('game-reminder',   '00000000-0000-0000-0000-000000000001', 'Ball game reminder',    'game',   120,  '{matt,jennifer}', '{sms,email}', 'routine', true),
  ('driver-ping',     '00000000-0000-0000-0000-000000000001', 'Game day driver ping',  'driver', 45,   '{driver}',        '{sms}',       'routine', true),
  ('appt-reminder',   '00000000-0000-0000-0000-000000000001', 'Appointment reminder',  'appt',   1440, '{matt,jennifer}', '{email}',     'routine', true),
  ('chore-nudge',     '00000000-0000-0000-0000-000000000001', 'Chore nudge',           'chore',  0,    '{assignee}',      '{sms,push}',  'routine', true),
  ('money-summary',   '00000000-0000-0000-0000-000000000001', 'Weekly money summary',  'money',  0,    '{matt,jennifer}', '{email}',     'routine', true),
  ('budget-overspend','00000000-0000-0000-0000-000000000001', 'Budget overspend',      'budget', 0,    '{matt,jennifer}', '{sms}',       'routine', true),
  ('dinner-gaps',     '00000000-0000-0000-0000-000000000001', 'Dinner plan gaps',      'meals',  0,    '{matt,jennifer}', '{sms}',       'routine', false);
