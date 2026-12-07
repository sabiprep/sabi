import { addBillingPeriod } from './period';
import { getAICreditBalance, listActiveEntitlements } from './entitlements';
import type { PaymentProviderName, PaymentVerification } from './providers';

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function isCreditPackPlan(plan: {
  plan_key?: string | null;
  limits?: unknown;
}): boolean {
  const limits =
    plan.limits && typeof plan.limits === 'object' && !Array.isArray(plan.limits)
      ? (plan.limits as Record<string, unknown>)
      : null;
  if (limits?.kind === 'credit_pack') return true;
  return String(plan.plan_key || '').trim().toLowerCase().startsWith('pack_');
}

export interface PaymentTransactionRecord {
  id: string;
  user_id: string;
  plan_id: string | null;
  subscription_id?: string | null;
  amount: number | string;
  currency: string;
  status: string;
  reference: string;
  metadata?: Record<string, unknown> | null;
}

export type FulfillmentResult =
  | {
      ok: true;
      alreadyProcessed: boolean;
      kind: 'credit_pack' | 'subscription';
      planKey: string | null;
      creditsGranted: number;
      subscriptionId: string | null;
      periodEnd: string | null;
    }
  | {
      ok: false;
      reason: 'provider_verification_mismatch' | 'not_yet_successful';
    };

/**
 * Shared, idempotent payment fulfillment pipeline used by BOTH:
 * - POST /api/billing/webhooks/:provider
 * - POST /api/billing/verify/:reference
 *
 * Whichever arrives first activates the plan/entitlements/AI credits exactly once.
 * Subsequent retries or callbacks observe `status === 'successful'` (and/or the
 * `payment:<reference>:ai-credit-grant` idempotency key) and never double-credit
 * or double-extend billing periods.
 */
export async function fulfillVerifiedPaymentTransaction(
  db: any,
  params: {
    provider: PaymentProviderName;
    transaction: PaymentTransactionRecord;
    verified: PaymentVerification;
  },
): Promise<FulfillmentResult> {
  const { provider, transaction, verified } = params;

  if (transaction.status === 'successful') {
    const txMeta =
      transaction.metadata && typeof transaction.metadata === 'object'
        ? (transaction.metadata as Record<string, unknown>)
        : {};
    const planKey = typeof txMeta.plan_key === 'string' ? txMeta.plan_key : null;
    return {
      ok: true,
      alreadyProcessed: true,
      kind: planKey?.startsWith('pack_') ? 'credit_pack' : 'subscription',
      planKey,
      creditsGranted: 0,
      subscriptionId: transaction.subscription_id ?? null,
      periodEnd: null,
    };
  }

  if (!verified.successful) {
    return { ok: false, reason: 'not_yet_successful' };
  }

  const expectedCurrency = String(transaction.currency || '').trim().toUpperCase();
  const verifiedCurrency = String(verified.currency || '').trim().toUpperCase();
  if (
    verified.reference !== transaction.reference ||
    roundMoney(verified.amount) !== roundMoney(Number(transaction.amount)) ||
    verifiedCurrency !== expectedCurrency
  ) {
    return { ok: false, reason: 'provider_verification_mismatch' };
  }

  const { data: plan, error: planError } = await db
    .from('subscription_plans')
    .select('id, plan_key, display_name, billing_interval, features, limits, ai_credit_allowance')
    .eq('id', transaction.plan_id)
    .maybeSingle();
  if (planError || !plan) throw new Error('PAYMENT_PLAN_LOOKUP_FAILED');

  const now = new Date();
  const creditAllowance = Math.max(0, Number(plan.ai_credit_allowance || 0));

  // Branch A: One-time AI Credit Pack top-up — grants directly to ai_credit_ledger
  // without creating or overwriting a student_subscriptions row.
  if (isCreditPackPlan(plan)) {
    if (creditAllowance > 0) {
      const { error: creditError } = await db.from('ai_credit_ledger').upsert(
        {
          user_id: transaction.user_id,
          entry_type: 'grant',
          credits_delta: creditAllowance,
          reason: 'credit_pack_purchase',
          reference_type: 'payment_transactions',
          reference_id: transaction.id,
          idempotency_key: `payment:${transaction.reference}:ai-credit-grant`,
          metadata: {
            plan_id: plan.id,
            plan_key: plan.plan_key,
            kind: 'credit_pack',
          },
        },
        { onConflict: 'user_id,idempotency_key', ignoreDuplicates: true },
      );
      if (creditError) throw new Error('AI_CREDIT_GRANT_FAILED');
    }

    const { error: txUpdateError } = await db
      .from('payment_transactions')
      .update({
        status: 'successful',
        provider_reference: verified.providerReference,
        verified_at: now.toISOString(),
        updated_at: now.toISOString(),
      })
      .eq('id', transaction.id);
    if (txUpdateError) throw new Error('PAYMENT_TRANSACTION_FINALIZE_FAILED');

    await recordPaymentVerifiedInAppNotification(db, {
      userId: transaction.user_id,
      reference: transaction.reference,
      planName: String(plan.display_name || 'AI Credit Pack'),
      creditsGranted: creditAllowance,
      kind: 'credit_pack',
    });

    return {
      ok: true,
      alreadyProcessed: false,
      kind: 'credit_pack',
      planKey: String(plan.plan_key || ''),
      creditsGranted: creditAllowance,
      subscriptionId: null,
      periodEnd: null,
    };
  }

  // Branch B: Subscription plan (e.g. season_unlock, monthly_pass)
  const { data: existingSubscription, error: subscriptionLookupError } = await db
    .from('student_subscriptions')
    .select('id, current_period_end')
    .eq('user_id', transaction.user_id)
    .eq('plan_id', plan.id)
    .eq('status', 'active')
    .maybeSingle();
  if (subscriptionLookupError) throw new Error('SUBSCRIPTION_LOOKUP_FAILED');

  // Persist the billing period on the payment before entitlement writes.
  // A retried webhook or concurrent callback reuses the exact same period, never extending twice.
  const transactionMetadata =
    transaction.metadata && typeof transaction.metadata === 'object'
      ? (transaction.metadata as Record<string, any>)
      : {};
  let periodStart: Date;
  let periodEnd: Date | null;
  const savedPeriod = transactionMetadata.activationPeriod;
  if (savedPeriod?.start) {
    periodStart = new Date(savedPeriod.start);
    periodEnd = savedPeriod.end ? new Date(savedPeriod.end) : null;
  } else {
    periodStart =
      existingSubscription?.current_period_end &&
      new Date(existingSubscription.current_period_end) > now
        ? new Date(existingSubscription.current_period_end)
        : now;
    periodEnd = addBillingPeriod(periodStart, plan.billing_interval);
    const { error: periodPersistError } = await db
      .from('payment_transactions')
      .update({
        metadata: {
          ...transactionMetadata,
          plan_key: plan.plan_key,
          plan_name: plan.display_name,
          activationPeriod: {
            start: periodStart.toISOString(),
            end: periodEnd?.toISOString() || null,
          },
        },
        updated_at: now.toISOString(),
      })
      .eq('id', transaction.id);
    if (periodPersistError) throw new Error('PAYMENT_PERIOD_PERSIST_FAILED');
  }

  if (
    !Number.isFinite(periodStart.getTime()) ||
    (periodEnd && !Number.isFinite(periodEnd.getTime()))
  ) {
    throw new Error('PAYMENT_PERIOD_INVALID');
  }

  let subscriptionId = existingSubscription?.id || null;
  if (subscriptionId) {
    const { error } = await db
      .from('student_subscriptions')
      .update({
        provider,
        status: 'active',
        current_period_start: periodStart.toISOString(),
        current_period_end: periodEnd?.toISOString() || null,
        updated_at: now.toISOString(),
      })
      .eq('id', subscriptionId);
    if (error) throw new Error('SUBSCRIPTION_UPDATE_FAILED');
  } else {
    const { data: subscription, error } = await db
      .from('student_subscriptions')
      .insert({
        user_id: transaction.user_id,
        plan_id: plan.id,
        provider,
        status: 'active',
        current_period_start: periodStart.toISOString(),
        current_period_end: periodEnd?.toISOString() || null,
      })
      .select('id')
      .single();
    if (error || !subscription) throw new Error('SUBSCRIPTION_CREATE_FAILED');
    subscriptionId = subscription.id;
  }

  const featureMap =
    plan.features && typeof plan.features === 'object' && !Array.isArray(plan.features)
      ? (plan.features as Record<string, unknown>)
      : {};
  const featureKeys = Object.entries(featureMap)
    .filter(([, value]) => value !== false && value !== null && value !== undefined)
    .map(([key]) => key);

  if (featureKeys.length) {
    const { data: catalogue, error: catalogueError } = await db
      .from('entitlement_catalogue')
      .select('entitlement_key')
      .in('entitlement_key', featureKeys)
      .eq('is_active', true);
    if (catalogueError) throw new Error('ENTITLEMENT_CATALOGUE_LOOKUP_FAILED');
    const activeKeys = new Set((catalogue || []).map((row: any) => row.entitlement_key));
    if (featureKeys.some((key) => !activeKeys.has(key))) {
      throw new Error('PLAN_ENTITLEMENTS_NOT_ACTIVE');
    }
    const entitlementRows = featureKeys.map((key) => ({
      user_id: transaction.user_id,
      entitlement_key: key,
      source_type: 'subscription',
      source_id: subscriptionId,
      status: 'active',
      starts_at: periodStart.toISOString(),
      expires_at: periodEnd?.toISOString() || null,
      entitlement_value: featureMap[key],
    }));
    if (entitlementRows.length) {
      const { error } = await db
        .from('student_entitlements')
        .upsert(entitlementRows, { onConflict: 'user_id,entitlement_key,source_type,source_id' });
      if (error) throw new Error('ENTITLEMENT_GRANT_FAILED');
    }
  }

  if (creditAllowance > 0) {
    const { error } = await db.from('ai_credit_ledger').upsert(
      {
        user_id: transaction.user_id,
        entry_type: 'grant',
        credits_delta: creditAllowance,
        reason: 'subscription_period_allowance',
        reference_type: 'student_subscriptions',
        reference_id: subscriptionId,
        idempotency_key: `payment:${transaction.reference}:ai-credit-grant`,
        metadata: {
          plan_id: plan.id,
          plan_key: plan.plan_key,
          period_end: periodEnd?.toISOString() || null,
        },
      },
      { onConflict: 'user_id,idempotency_key', ignoreDuplicates: true },
    );
    if (error) throw new Error('AI_CREDIT_GRANT_FAILED');
  }

  const { error: transactionUpdateError } = await db
    .from('payment_transactions')
    .update({
      status: 'successful',
      subscription_id: subscriptionId,
      provider_reference: verified.providerReference,
      verified_at: now.toISOString(),
      updated_at: now.toISOString(),
    })
    .eq('id', transaction.id);
  if (transactionUpdateError) throw new Error('PAYMENT_TRANSACTION_FINALIZE_FAILED');

  await recordPaymentVerifiedInAppNotification(db, {
    userId: transaction.user_id,
    reference: transaction.reference,
    planName: String(plan.display_name || 'SABI Subscription'),
    creditsGranted: creditAllowance,
    kind: 'subscription',
  });

  return {
    ok: true,
    alreadyProcessed: false,
    kind: 'subscription',
    planKey: String(plan.plan_key || ''),
    creditsGranted: creditAllowance,
    subscriptionId,
    periodEnd: periodEnd?.toISOString() || null,
  };
}

/**
 * Best-effort, idempotent in-app receipt notification written after payment verification.
 * Never fails or rolls back a verified payment if notification tables are unavailable.
 */
async function recordPaymentVerifiedInAppNotification(
  db: any,
  params: {
    userId: string;
    reference: string;
    planName: string;
    creditsGranted: number;
    kind: 'credit_pack' | 'subscription';
  },
): Promise<void> {
  try {
    const nowIso = new Date().toISOString();
    const title =
      params.kind === 'credit_pack'
        ? `+${params.creditsGranted} AI Credits Added`
        : `${params.planName} Activated`;
    const body =
      params.kind === 'credit_pack'
        ? `Payment ${params.reference.slice(0, 14)} verified. +${params.creditsGranted} AI Coach credits are ready in your wallet.`
        : `Payment ${params.reference.slice(0, 14)} verified. Your ${params.planName} entitlements${
            params.creditsGranted > 0 ? ` and ${params.creditsGranted} AI credits` : ''
          } are now active across Web and Android.`;

    const { data: queueRow } = await db
      .from('notification_queue')
      .upsert(
        {
          user_id: params.userId,
          channel: 'in_app',
          template_key: 'payment_verified',
          payload: {
            planName: params.planName,
            reference: params.reference,
            creditsGranted: params.creditsGranted,
          },
          idempotency_key: `payment:${params.reference}:in_app_receipt`,
          status: 'sent',
          sent_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'idempotency_key' },
      )
      .select('id')
      .maybeSingle();

    if (!queueRow?.id) return;

    await db.from('in_app_notifications').upsert(
      {
        user_id: params.userId,
        queue_id: queueRow.id,
        notification_key: 'payment_verified',
        title,
        body,
        data: {
          category: 'coach',
          actionPath: '/subscriptions',
          actionLabel: 'View Plan & Credits',
          reference: params.reference,
        },
      },
      { onConflict: 'queue_id', ignoreDuplicates: true },
    );
  } catch {
    // Non-blocking: verified payment fulfillment must never fail due to notification side-effects
  }
}

export interface BillingAccountSummary {
  activePlanKey: string;
  activePlanName: string;
  activePeriodEnd: string | null;
  subscriptions: any[];
  entitlements: Array<{
    key: string;
    value: unknown;
    expiresAt: string | null;
  }>;
  aiCredits: number;
}

function unwrapJoinedPlan(raw: unknown): {
  plan_key?: string;
  display_name?: string;
  billing_interval?: string;
  limits?: unknown;
} | null {
  if (!raw) return null;
  if (Array.isArray(raw)) return (raw[0] as any) || null;
  if (typeof raw === 'object') return raw as any;
  return null;
}

export async function buildBillingAccountSummary(
  db: any,
  userId: string,
): Promise<BillingAccountSummary> {
  const [subscriptionsResult, entitlements, aiCredits] = await Promise.all([
    db
      .from('student_subscriptions')
      .select(
        'id, status, current_period_start, current_period_end, cancel_at_period_end, subscription_plans(plan_key, display_name, billing_interval, limits)',
      )
      .eq('user_id', userId)
      .in('status', ['active', 'past_due', 'pending'])
      .order('created_at', { ascending: false }),
    listActiveEntitlements(db, userId),
    getAICreditBalance(db, userId),
  ]);

  if (subscriptionsResult.error) {
    throw new Error('SUBSCRIPTION_SUMMARY_FAILED');
  }

  const subscriptions = subscriptionsResult.data || [];
  const nowMs = Date.now();

  const liveActiveSubscriptions = subscriptions.filter((sub: any) => {
    if (sub.status !== 'active') return false;
    const plan = unwrapJoinedPlan(sub.subscription_plans);
    if (plan && isCreditPackPlan(plan)) return false;
    if (!sub.current_period_end) return true;
    const endMs = Date.parse(sub.current_period_end);
    return Number.isFinite(endMs) && endMs > nowMs;
  });

  // Prefer season_unlock over recurring plans if both are active simultaneously.
  const primaryActive =
    liveActiveSubscriptions.find(
      (sub: any) => unwrapJoinedPlan(sub.subscription_plans)?.plan_key === 'season_unlock',
    ) ||
    liveActiveSubscriptions[0] ||
    null;

  const primaryPlan = primaryActive ? unwrapJoinedPlan(primaryActive.subscription_plans) : null;

  return {
    activePlanKey: primaryPlan?.plan_key || 'free',
    activePlanName: primaryPlan?.display_name || 'Free Scholar',
    activePeriodEnd: primaryActive?.current_period_end || null,
    subscriptions,
    entitlements: entitlements.map((item) => ({
      key: item.entitlement_key,
      value: item.entitlement_value,
      expiresAt: item.expires_at,
    })),
    aiCredits: Math.max(0, aiCredits),
  };
}
