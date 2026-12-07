-- Stage 5: Production notification templates & Google Play Data Safety account deletion compliance.
-- 1. Idempotently seed active in-app and email templates for core student notifications.
-- 2. Allow payment_transactions.user_id to be anonymized (ON DELETE SET NULL) so paying students
--    can exercise self-service account deletion without violating foreign key constraints while
--    preserving anonymized financial accounting records.

insert into public.notification_templates (
  template_key,
  channel,
  locale,
  version,
  subject_template,
  body_template,
  variables_schema,
  status
)
values
  (
    'daily_streak_reminder',
    'in_app',
    'en',
    1,
    'Protect your {{streakDays}}-day JAMB study streak',
    'A quick 10-question Smart Practice drill today keeps your streak alive and boosts your weakest topic.',
    '{"type":"object","properties":{"streakDays":{"type":"number"}}}'::jsonb,
    'active'
  ),
  (
    'daily_streak_reminder',
    'email',
    'en',
    1,
    'Keep your SABI JAMB streak alive today',
    'Hi {{firstName}}, complete a quick practice session on SABI before midnight WAT to protect your study streak.',
    '{"type":"object","properties":{"firstName":{"type":"string"}}}'::jsonb,
    'active'
  ),
  (
    'payment_verified',
    'in_app',
    'en',
    1,
    '{{planName}} is now active',
    'Your payment ({{reference}}) was verified. Your SABI access and AI Coach credits are ready across Web and Android.',
    '{"type":"object","properties":{"planName":{"type":"string"},"reference":{"type":"string"}}}'::jsonb,
    'active'
  ),
  (
    'payment_verified',
    'email',
    'en',
    1,
    'Your SABI payment receipt ({{reference}})',
    'Your payment for {{planName}} has been verified. Your entitlements and AI Coach credits are now active on your SABI account.',
    '{"type":"object","properties":{"planName":{"type":"string"},"reference":{"type":"string"}}}'::jsonb,
    'active'
  ),
  (
    'cbt_milestone',
    'in_app',
    'en',
    1,
    'CBT Mock Completed: {{score}}/400 est.',
    'Review your missed questions and worked solutions to turn weak topics into guaranteed JAMB marks.',
    '{"type":"object","properties":{"score":{"type":"number"}}}'::jsonb,
    'active'
  ),
  (
    'weekly_league_update',
    'in_app',
    'en',
    1,
    'Weekly League Standings Updated',
    'You are currently ranked in the {{tier}} division. Keep practicing accurately to climb into the promotion zone.',
    '{"type":"object","properties":{"tier":{"type":"string"}}}'::jsonb,
    'active'
  )
on conflict (template_key, channel, locale, version) do nothing;

alter table public.payment_transactions
  alter column user_id drop not null;

alter table public.payment_transactions
  drop constraint if exists payment_transactions_user_id_fkey;

alter table public.payment_transactions
  add constraint payment_transactions_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;
