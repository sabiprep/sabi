import { apiGetJson, apiPostJson } from './apiClient';
import { writeScopedItem } from './accountStorage';
import { getRealUserProgress, saveRealUserProgress } from './userProgressStore';

export interface BillingPlanItem {
  plan_key: string;
  display_name: string;
  description: string | null;
  price_amount: number;
  currency: string;
  billing_interval: 'monthly' | 'quarterly' | 'yearly' | 'one_time';
  features: Record<string, unknown>;
  limits: Record<string, unknown>;
  ai_credit_allowance: number;
}

export interface BillingReadiness {
  enabled: boolean;
  configured: boolean;
  checkoutConfigured: boolean;
  provider: 'paystack' | 'flutterwave' | null;
  missingConfiguration: string[];
}

export interface BillingEntitlementItem {
  key: string;
  value: unknown;
  expiresAt: string | null;
}

export interface BillingAccountSummary {
  activePlanKey: string;
  activePlanName: string;
  activePeriodEnd: string | null;
  subscriptions: Array<{
    id: string;
    status: string;
    current_period_start: string | null;
    current_period_end: string | null;
    cancel_at_period_end: boolean;
    subscription_plans?: {
      plan_key?: string;
      display_name?: string;
      billing_interval?: string;
    } | null;
  }>;
  entitlements: BillingEntitlementItem[];
  aiCredits: number;
}

export interface BillingTransactionItem {
  reference: string;
  amount: number;
  currency: string;
  status: string;
  checkout_url: string | null;
  plan_key: string | null;
  plan_name: string | null;
  created_at: string;
  verified_at: string | null;
}

export interface BillingCheckoutResult {
  ok: boolean;
  checkoutUrl?: string;
  reference?: string;
  provider?: string;
  reused?: boolean;
  code?: string;
  error?: string;
  missingConfiguration?: string[];
}

export interface BillingVerifyResult {
  ok: boolean;
  verified: boolean;
  alreadyProcessed?: boolean;
  status?: string;
  reference?: string;
  kind?: 'credit_pack' | 'subscription';
  planKey?: string | null;
  creditsGranted?: number;
  message?: string;
  error?: string;
  summary?: BillingAccountSummary;
}

export function mapServerPlanToProgressTier(
  planKey: string | null | undefined,
): 'free' | 'scholar_pass' | 'citadel_pro' {
  const normalized = String(planKey || '').trim().toLowerCase();
  if (normalized === 'season_unlock') return 'citadel_pro';
  if (normalized === 'monthly_pass') return 'scholar_pass';
  return 'free';
}

export function resolvePlanDisplayName(
  planKey: string | null | undefined,
  fallbackName?: string | null,
): string {
  if (fallbackName && fallbackName.trim()) return fallbackName.trim();
  const normalized = String(planKey || '').trim().toLowerCase();
  switch (normalized) {
    case 'season_unlock':
      return 'JAMB Season Unlock';
    case 'monthly_pass':
      return 'Monthly Pass';
    case 'pack_50':
      return 'Quick Top-Up (+50 AI Credits)';
    case 'pack_150':
      return 'Exam Boost (+150 AI Credits)';
    case 'pack_400':
      return 'Power Scholar (+400 AI Credits)';
    default:
      return 'Free Scholar';
  }
}

export function isSafeCheckoutUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function generateBillingIdempotencyKey(planKey: string): string {
  const safePlan = String(planKey || 'plan')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 32);
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;
  return `sabi-chk-${safePlan || 'plan'}-${rand}`.slice(0, 120);
}

export const BILLING_UPDATED_EVENT = 'sabi-billing-updated';

/**
 * Mirrors server-verified subscription tier and paid AI credit balance into the
 * device's fast local progress snapshot while preserving earned XP Assistance Diamonds.
 */
export function syncBillingSummaryToLocalProgress(summary: BillingAccountSummary): void {
  if (typeof window === 'undefined') return;
  try {
    const activePlanKey = summary.activePlanKey || 'free';
    const activePlanName = resolvePlanDisplayName(activePlanKey, summary.activePlanName);
    writeScopedItem('sabi_plan_id', activePlanKey, { mirrorUnscoped: true });
    writeScopedItem('sabi_plan_label', activePlanName, { mirrorUnscoped: true });

    const current = getRealUserProgress();
    const serverPaidCredits = Math.max(0, Math.floor(Number(summary.aiCredits || 0)));
    const nextPlanTier = mapServerPlanToProgressTier(activePlanKey);

    saveRealUserProgress(
      {
        ...current,
        mainDiamonds: serverPaidCredits,
        diamonds: Math.max(0, current.streakBonusDiamonds) + serverPaidCredits,
        subscriptionPlan: nextPlanTier,
      },
      { skipRemoteSync: true },
    );

    if (typeof window.dispatchEvent === 'function' && typeof Event !== 'undefined') {
      window.dispatchEvent(new Event(BILLING_UPDATED_EVENT));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchBillingSummary(): Promise<BillingAccountSummary | null> {
  const res = await apiGetJson<BillingAccountSummary>('/api/billing/me');
  if (!res.ok || !res.data) return null;
  const normalized: BillingAccountSummary = {
    activePlanKey: res.data.activePlanKey || 'free',
    activePlanName: resolvePlanDisplayName(res.data.activePlanKey, res.data.activePlanName),
    activePeriodEnd: res.data.activePeriodEnd || null,
    subscriptions: Array.isArray(res.data.subscriptions) ? res.data.subscriptions : [],
    entitlements: Array.isArray(res.data.entitlements) ? res.data.entitlements : [],
    aiCredits: Math.max(0, Number(res.data.aiCredits || 0)),
  };
  syncBillingSummaryToLocalProgress(normalized);
  return normalized;
}

export async function hydrateBillingFromServer(): Promise<BillingAccountSummary | null> {
  try {
    return await fetchBillingSummary();
  } catch {
    return null;
  }
}

export async function fetchBillingCatalog(): Promise<{
  plans: BillingPlanItem[];
  readiness: BillingReadiness | null;
}> {
  const [plansRes, readinessRes] = await Promise.all([
    apiGetJson<{ plans?: BillingPlanItem[] }>('/api/billing/plans'),
    apiGetJson<BillingReadiness>('/api/billing/readiness'),
  ]);
  return {
    plans: plansRes.ok && Array.isArray(plansRes.data?.plans) ? plansRes.data.plans : [],
    readiness: readinessRes.ok && readinessRes.data ? readinessRes.data : null,
  };
}

export async function fetchBillingTransactions(limit = 10): Promise<BillingTransactionItem[]> {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const res = await apiGetJson<{ transactions?: BillingTransactionItem[] }>(
    `/api/billing/transactions?limit=${safeLimit}`,
  );
  if (!res.ok || !Array.isArray(res.data?.transactions)) return [];
  return res.data.transactions;
}

export async function startBillingCheckout(
  planKey: string,
  idempotencyKey?: string,
): Promise<BillingCheckoutResult> {
  const key = idempotencyKey || generateBillingIdempotencyKey(planKey);
  const res = await apiPostJson<{
    checkoutUrl?: string;
    reference?: string;
    provider?: string;
    reused?: boolean;
    code?: string;
    error?: string;
    missingConfiguration?: string[];
  }>('/api/billing/checkout', {
    planKey,
    idempotencyKey: key,
  });

  if (res.ok && isSafeCheckoutUrl(res.data?.checkoutUrl)) {
    return {
      ok: true,
      checkoutUrl: res.data.checkoutUrl,
      reference: res.data.reference,
      provider: res.data.provider,
      reused: Boolean(res.data.reused),
    };
  }

  return {
    ok: false,
    code: res.data?.code,
    error: res.data?.error || 'Could not start checkout right now.',
    missingConfiguration: res.data?.missingConfiguration,
  };
}

export async function verifyBillingReference(
  reference: string,
  providerTransactionId?: string | null,
): Promise<BillingVerifyResult> {
  const cleanRef = String(reference || '').trim();
  if (!/^SABI-[A-F0-9]{32}$/.test(cleanRef)) {
    return { ok: false, verified: false, error: 'Invalid payment reference.' };
  }

  const body = providerTransactionId ? { providerTransactionId: String(providerTransactionId).trim() } : {};
  const res = await apiPostJson<BillingVerifyResult>(
    `/api/billing/verify/${encodeURIComponent(cleanRef)}`,
    body,
  );

  if (res.ok && res.data) {
    if (res.data.verified && res.data.summary) {
      syncBillingSummaryToLocalProgress(res.data.summary);
    }
    return {
      ...res.data,
      ok: true,
    };
  }

  return {
    ok: false,
    verified: false,
    error: res.data?.error || 'Could not verify your payment right now.',
  };
}
