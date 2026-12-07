-- Stage 4: Seed active SABI billing catalog (entitlements, subscription plans, AI credit packs,
-- and AI task credit pricing) plus supporting lookup indexes for payment verification.
-- Fully idempotent and safe to re-run without overwriting active admin pricing changes.

insert into public.entitlement_catalogue (
  entitlement_key,
  description,
  value_schema,
  is_active
)
values
  (
    'cbt_unlimited',
    'Unlimited 180-question full UTME mock and 40-question quick CBT exam simulators.',
    '{"type":"boolean"}'::jsonb,
    true
  ),
  (
    'ai_practice_studio',
    'Full SABI AI Practice Studio configuration and personalized study blueprint.',
    '{"type":"boolean"}'::jsonb,
    true
  ),
  (
    'deep_ai_explanations',
    'Deep step-by-step and Nigerian Pidgin SABI AI Coach explanations.',
    '{"type":"boolean"}'::jsonb,
    true
  ),
  (
    'mistake_vault_sync',
    'Cross-device Saved Questions and Mistake Vault cloud synchronization.',
    '{"type":"boolean"}'::jsonb,
    true
  ),
  (
    'ai_credit_pack',
    'One-time SABI AI Coach credit wallet top-up bundle.',
    '{"type":"boolean"}'::jsonb,
    true
  )
on conflict (entitlement_key) do update
set
  description = excluded.description,
  value_schema = excluded.value_schema,
  is_active = true,
  updated_at = now()
where public.entitlement_catalogue.is_active = false;

insert into public.subscription_plans (
  plan_key,
  display_name,
  description,
  price_amount,
  currency,
  billing_interval,
  features,
  limits,
  ai_credit_allowance,
  is_active,
  display_order
)
values
  (
    'season_unlock',
    'JAMB Season Unlock',
    'Complete access through your entire JAMB sitting, including unlimited CBT simulators and 250 SABI AI Coach credits.',
    4000.00,
    'NGN',
    'one_time',
    '{"cbt_unlimited":true,"ai_practice_studio":true,"deep_ai_explanations":true,"mistake_vault_sync":true}'::jsonb,
    '{"kind":"subscription","season_days":365}'::jsonb,
    250,
    true,
    10
  ),
  (
    'monthly_pass',
    'Monthly Pass',
    'Flexible month-to-month full exam readiness with 100 SABI AI Coach credits refreshed each billing period.',
    1500.00,
    'NGN',
    'monthly',
    '{"cbt_unlimited":true,"ai_practice_studio":true,"deep_ai_explanations":true,"mistake_vault_sync":true}'::jsonb,
    '{"kind":"subscription","trial_days":7}'::jsonb,
    100,
    true,
    20
  ),
  (
    'pack_50',
    'Quick Top-Up (+50 AI Credits)',
    'One-time bundle adding 50 AI Coach credits to your SABI account wallet.',
    500.00,
    'NGN',
    'one_time',
    '{"ai_credit_pack":true}'::jsonb,
    '{"kind":"credit_pack","credits":50}'::jsonb,
    50,
    true,
    110
  ),
  (
    'pack_150',
    'Exam Boost (+150 AI Credits)',
    'One-time bundle adding 150 AI Coach credits to your SABI account wallet.',
    1200.00,
    'NGN',
    'one_time',
    '{"ai_credit_pack":true}'::jsonb,
    '{"kind":"credit_pack","credits":150}'::jsonb,
    150,
    true,
    120
  ),
  (
    'pack_400',
    'Power Scholar (+400 AI Credits)',
    'One-time bundle adding 400 AI Coach credits to your SABI account wallet.',
    2500.00,
    'NGN',
    'one_time',
    '{"ai_credit_pack":true}'::jsonb,
    '{"kind":"credit_pack","credits":400}'::jsonb,
    400,
    true,
    130
  )
on conflict (plan_key) do update
set
  display_name = excluded.display_name,
  description = excluded.description,
  price_amount = excluded.price_amount,
  currency = excluded.currency,
  billing_interval = excluded.billing_interval,
  features = excluded.features,
  limits = excluded.limits,
  ai_credit_allowance = excluded.ai_credit_allowance,
  is_active = true,
  display_order = excluded.display_order,
  updated_at = now()
where public.subscription_plans.is_active = false;

insert into public.ai_task_pricing (task, credit_cost, is_active)
values
  ('explanation', 1, true),
  ('tutor_chat', 1, true),
  ('study_plan', 2, true),
  ('content_draft', 1, true)
on conflict (task) do nothing;

create index if not exists idx_payment_transactions_provider_reference
  on public.payment_transactions(provider, reference);

create index if not exists idx_student_entitlements_user_key_active
  on public.student_entitlements(user_id, entitlement_key)
  where status = 'active';
