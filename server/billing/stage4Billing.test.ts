import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildBillingAccountSummary,
  fulfillVerifiedPaymentTransaction,
  isCreditPackPlan,
  type PaymentTransactionRecord,
} from './fulfillment';
import { isValidPaymentCallbackUrl, verifyPaymentWebhookSignature } from './providers';
import {
  generateBillingIdempotencyKey,
  isSafeCheckoutUrl,
  mapServerPlanToProgressTier,
  syncBillingSummaryToLocalProgress,
} from '../../src/utils/billingClient';
import { getRealUserProgress, saveRealUserProgress } from '../../src/utils/userProgressStore';

interface MockDbState {
  plans: Record<string, any>;
  catalogue: Set<string>;
  subscriptions: any[];
  entitlements: any[];
  creditLedger: any[];
  transactions: Record<string, any>;
}

function createMockBillingDb(initial: Partial<MockDbState> = {}) {
  const state: MockDbState = {
    plans: initial.plans || {},
    catalogue: initial.catalogue || new Set(),
    subscriptions: initial.subscriptions || [],
    entitlements: initial.entitlements || [],
    creditLedger: initial.creditLedger || [],
    transactions: initial.transactions || {},
  };

  const makeQuery = (table: string) => {
    const filters: Array<{ op: 'eq' | 'in'; col: string; val: any }> = [];
    let pendingUpdate: Record<string, any> | null = null;
    let pendingInsert: any = null;
    let pendingUpsert: { payload: any; options?: any } | null = null;

    const execute = async (): Promise<{ data: any; error: null }> => {
      if (table === 'subscription_plans') {
        const idFilter = filters.find((f) => f.col === 'id')?.val;
        const plan = idFilter ? state.plans[idFilter] || null : null;
        return { data: plan, error: null };
      }

      if (table === 'entitlement_catalogue') {
        const inFilter = filters.find((f) => f.op === 'in' && f.col === 'entitlement_key')?.val || [];
        const rows = (inFilter as string[])
          .filter((key) => state.catalogue.has(key))
          .map((key) => ({ entitlement_key: key }));
        return { data: rows, error: null };
      }

      if (table === 'student_subscriptions') {
        if (pendingInsert) {
          const created = { id: `sub-${state.subscriptions.length + 1}`, ...pendingInsert };
          state.subscriptions.push(created);
          return { data: created, error: null };
        }
        if (pendingUpdate) {
          const idFilter = filters.find((f) => f.col === 'id')?.val;
          const target = state.subscriptions.find((s) => s.id === idFilter);
          if (target) Object.assign(target, pendingUpdate);
          return { data: target || null, error: null };
        }
        const matched = state.subscriptions.filter((row) =>
          filters.every((f) => (f.op === 'eq' ? row[f.col] === f.val : (f.val as any[]).includes(row[f.col]))),
        );
        return { data: matched, error: null };
      }

      if (table === 'student_entitlements') {
        if (pendingUpsert) {
          const items = Array.isArray(pendingUpsert.payload) ? pendingUpsert.payload : [pendingUpsert.payload];
          for (const item of items) {
            const existingIdx = state.entitlements.findIndex(
              (e) =>
                e.user_id === item.user_id &&
                e.entitlement_key === item.entitlement_key &&
                e.source_type === item.source_type &&
                e.source_id === item.source_id,
            );
            if (existingIdx >= 0) state.entitlements[existingIdx] = item;
            else state.entitlements.push(item);
          }
          return { data: items, error: null };
        }
        const userId = filters.find((f) => f.col === 'user_id')?.val;
        const rows = state.entitlements.filter((e) => e.user_id === userId && e.status === 'active');
        return { data: rows, error: null };
      }

      if (table === 'ai_credit_ledger') {
        if (pendingUpsert) {
          const item = pendingUpsert.payload;
          const dup = state.creditLedger.find(
            (row) => row.user_id === item.user_id && row.idempotency_key === item.idempotency_key,
          );
          if (!dup) {
            state.creditLedger.push(item);
          }
          return { data: item, error: null };
        }
        const userId = filters.find((f) => f.col === 'user_id')?.val;
        const rows = state.creditLedger.filter((r) => r.user_id === userId);
        return { data: rows, error: null };
      }

      if (table === 'payment_transactions') {
        if (pendingUpdate) {
          const idFilter = filters.find((f) => f.col === 'id')?.val;
          if (idFilter && state.transactions[idFilter]) {
            Object.assign(state.transactions[idFilter], pendingUpdate);
          }
          return { data: idFilter ? state.transactions[idFilter] : null, error: null };
        }
        return { data: Object.values(state.transactions), error: null };
      }

      return { data: null, error: null };
    };

    const builder: any = {
      select: () => builder,
      eq: (col: string, val: any) => {
        filters.push({ op: 'eq', col, val });
        return builder;
      },
      in: (col: string, val: any[]) => {
        filters.push({ op: 'in', col, val });
        return builder;
      },
      lte: () => builder,
      or: () => builder,
      order: () => builder,
      insert: (payload: any) => {
        pendingInsert = payload;
        return builder;
      },
      update: (payload: any) => {
        pendingUpdate = payload;
        return builder;
      },
      upsert: (payload: any, options?: any) => {
        pendingUpsert = { payload, options };
        return builder;
      },
      maybeSingle: async () => {
        const res = await execute();
        return {
          data: Array.isArray(res.data) ? res.data[0] ?? null : res.data,
          error: null,
        };
      },
      single: async () => {
        const res = await execute();
        return {
          data: Array.isArray(res.data) ? res.data[0] ?? null : res.data,
          error: null,
        };
      },
      then: (resolve: any, reject: any) => execute().then(resolve, reject),
    };

    return builder;
  };

  return {
    state,
    db: {
      from: (table: string) => makeQuery(table),
    },
  };
}

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
});

describe('Stage 4 — Subscriptions, Webhooks, Verification & Billing Sync', () => {
  it('captures raw wire bytes via express.json verify hook and verifies Paystack HMAC-SHA512 signatures', async () => {
    process.env.PAYSTACK_SECRET_KEY = 'sk_test_stage4_secret_key';
    const app = express();
    app.use(
      express.json({
        verify: (req, _res, buf) => {
          if (buf && buf.length > 0) (req as any).rawBody = Buffer.from(buf);
        },
      }),
    );

    let capturedValid = false;
    app.post('/hook', (req, res) => {
      const rawBody = (req as any).rawBody as Buffer | undefined;
      const sig = req.get('x-paystack-signature');
      capturedValid = verifyPaymentWebhookSignature('paystack', sig, rawBody);
      res.status(capturedValid ? 200 : 401).json({ ok: capturedValid });
    });

    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const port = (server.address() as any).port;
      const bodyStr = JSON.stringify({ event: 'charge.success', data: { reference: 'SABI-0123456789ABCDEF0123456789ABCDEF' } });
      const validSig = createHmac('sha512', process.env.PAYSTACK_SECRET_KEY)
        .update(Buffer.from(bodyStr, 'utf8'))
        .digest('hex');

      const okRes = await fetch(`http://127.0.0.1:${port}/hook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-paystack-signature': validSig },
        body: bodyStr,
      });
      expect(okRes.status).toBe(200);
      expect(capturedValid).toBe(true);

      const badRes = await fetch(`http://127.0.0.1:${port}/hook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-paystack-signature': validSig },
        body: bodyStr.replace('charge.success', 'charge.tampered'),
      });
      expect(badRes.status).toBe(401);
      expect(capturedValid).toBe(false);
    } finally {
      server.close();
    }

    const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    expect(serverSource).toContain('(req as any).rawBody = Buffer.from(buf)');
    const vercelEntry = fs.readFileSync(path.join(process.cwd(), 'api/index.ts'), 'utf8');
    expect(vercelEntry).toContain('bodyParser: false');
  });

  it('fulfills a season_unlock subscription idempotently across webhook + callback verify without double-crediting', async () => {
    const planId = 'plan-season-1';
    const txId = 'tx-season-1';
    const reference = 'SABI-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const userId = 'user-1';

    const txRecord: PaymentTransactionRecord = {
      id: txId,
      user_id: userId,
      plan_id: planId,
      amount: 4000,
      currency: 'NGN',
      status: 'pending',
      reference,
      metadata: { plan_key: 'season_unlock' },
    };

    const { db, state } = createMockBillingDb({
      plans: {
        [planId]: {
          id: planId,
          plan_key: 'season_unlock',
          display_name: 'JAMB Season Unlock',
          billing_interval: 'one_time',
          ai_credit_allowance: 250,
          limits: { kind: 'subscription', season_days: 365 },
          features: {
            cbt_unlimited: true,
            ai_practice_studio: true,
            deep_ai_explanations: true,
            mistake_vault_sync: true,
          },
        },
      },
      catalogue: new Set([
        'cbt_unlimited',
        'ai_practice_studio',
        'deep_ai_explanations',
        'mistake_vault_sync',
      ]),
      transactions: { [txId]: txRecord },
    });

    const verified = {
      successful: true,
      reference,
      amount: 4000,
      currency: 'NGN',
      providerReference: '99123456',
    };

    // First arrival (e.g. redirect callback verify)
    const first = await fulfillVerifiedPaymentTransaction(db, {
      provider: 'paystack',
      transaction: state.transactions[txId],
      verified,
    });
    expect(first).toMatchObject({
      ok: true,
      alreadyProcessed: false,
      kind: 'subscription',
      planKey: 'season_unlock',
      creditsGranted: 250,
    });
    expect(state.subscriptions).toHaveLength(1);
    expect(state.entitlements).toHaveLength(4);
    expect(state.creditLedger).toHaveLength(1);
    expect(state.creditLedger[0].credits_delta).toBe(250);
    expect(state.transactions[txId].status).toBe('successful');

    // Second arrival (e.g. delayed Paystack webhook)
    const second = await fulfillVerifiedPaymentTransaction(db, {
      provider: 'paystack',
      transaction: state.transactions[txId],
      verified,
    });
    expect(second).toMatchObject({
      ok: true,
      alreadyProcessed: true,
      creditsGranted: 0,
    });
    expect(state.subscriptions).toHaveLength(1);
    expect(state.creditLedger).toHaveLength(1);
  });

  it('fulfills one-time AI credit packs directly into ai_credit_ledger without creating subscription rows', async () => {
    const packPlanId = 'plan-pack-50';
    const txId = 'tx-pack-1';
    const reference = 'SABI-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

    const { db, state } = createMockBillingDb({
      plans: {
        [packPlanId]: {
          id: packPlanId,
          plan_key: 'pack_50',
          display_name: 'Quick Top-Up (+50 AI Credits)',
          billing_interval: 'one_time',
          ai_credit_allowance: 50,
          limits: { kind: 'credit_pack', credits: 50 },
          features: { ai_credit_pack: true },
        },
      },
      catalogue: new Set(['ai_credit_pack']),
      transactions: {
        [txId]: {
          id: txId,
          user_id: 'user-1',
          plan_id: packPlanId,
          amount: 500,
          currency: 'NGN',
          status: 'pending',
          reference,
          metadata: { plan_key: 'pack_50' },
        },
      },
    });

    expect(isCreditPackPlan(state.plans[packPlanId])).toBe(true);

    const outcome = await fulfillVerifiedPaymentTransaction(db, {
      provider: 'paystack',
      transaction: state.transactions[txId],
      verified: {
        successful: true,
        reference,
        amount: 500,
        currency: 'NGN',
        providerReference: '881234',
      },
    });

    expect(outcome).toMatchObject({
      ok: true,
      alreadyProcessed: false,
      kind: 'credit_pack',
      planKey: 'pack_50',
      creditsGranted: 50,
      subscriptionId: null,
    });
    expect(state.subscriptions).toHaveLength(0);
    expect(state.creditLedger).toHaveLength(1);
    expect(state.creditLedger[0]).toMatchObject({
      credits_delta: 50,
      reason: 'credit_pack_purchase',
      reference_type: 'payment_transactions',
      reference_id: txId,
    });
  });

  it('rejects provider verification mismatches and leaves credits and subscriptions untouched', async () => {
    const planId = 'plan-season-2';
    const txId = 'tx-mismatch-1';
    const reference = 'SABI-CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';

    const { db, state } = createMockBillingDb({
      plans: {
        [planId]: {
          id: planId,
          plan_key: 'season_unlock',
          display_name: 'JAMB Season Unlock',
          billing_interval: 'one_time',
          ai_credit_allowance: 250,
          limits: { kind: 'subscription' },
          features: { cbt_unlimited: true },
        },
      },
      catalogue: new Set(['cbt_unlimited']),
      transactions: {
        [txId]: {
          id: txId,
          user_id: 'user-1',
          plan_id: planId,
          amount: 4000,
          currency: 'NGN',
          status: 'pending',
          reference,
        },
      },
    });

    const mismatch = await fulfillVerifiedPaymentTransaction(db, {
      provider: 'paystack',
      transaction: state.transactions[txId],
      verified: {
        successful: true,
        reference,
        amount: 400, // tampered amount
        currency: 'NGN',
        providerReference: '777',
      },
    });

    expect(mismatch).toEqual({ ok: false, reason: 'provider_verification_mismatch' });
    expect(state.subscriptions).toHaveLength(0);
    expect(state.creditLedger).toHaveLength(0);
    expect(state.transactions[txId].status).toBe('pending');
  });

  it('computes authoritative billing summary and syncs paid credits without clobbering XP Assistance Diamonds', async () => {
    const futureIso = new Date(Date.now() + 86_400_000 * 30).toISOString();
    const { db } = createMockBillingDb({
      subscriptions: [
        {
          id: 'sub-monthly',
          user_id: 'user-2',
          status: 'active',
          current_period_end: futureIso,
          subscription_plans: {
            plan_key: 'monthly_pass',
            display_name: 'Monthly Pass',
            billing_interval: 'monthly',
            limits: { kind: 'subscription' },
          },
        },
        {
          id: 'sub-season',
          user_id: 'user-2',
          status: 'active',
          current_period_end: null,
          subscription_plans: {
            plan_key: 'season_unlock',
            display_name: 'JAMB Season Unlock',
            billing_interval: 'one_time',
            limits: { kind: 'subscription' },
          },
        },
      ],
      entitlements: [
        {
          user_id: 'user-2',
          entitlement_key: 'cbt_unlimited',
          entitlement_value: true,
          expires_at: null,
          status: 'active',
        },
      ],
      creditLedger: [
        { user_id: 'user-2', credits_delta: 250 },
        { user_id: 'user-2', credits_delta: 50 },
        { user_id: 'user-2', credits_delta: -12 },
      ],
    });

    const summary = await buildBillingAccountSummary(db, 'user-2');
    expect(summary.activePlanKey).toBe('season_unlock');
    expect(summary.activePlanName).toBe('JAMB Season Unlock');
    expect(summary.aiCredits).toBe(288);
    expect(summary.entitlements).toHaveLength(1);

    // Client local progress sync check
    const store = new Map<string, string>();
    (globalThis as any).window = globalThis;
    (globalThis as any).localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => store.set(k, String(v)),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    };

    const baseline = getRealUserProgress();
    saveRealUserProgress(
      { ...baseline, streakBonusDiamonds: 4, mainDiamonds: 0, diamonds: 4 },
      { skipRemoteSync: true },
    );

    syncBillingSummaryToLocalProgress(summary);
    const synced = getRealUserProgress();
    expect(synced.subscriptionPlan).toBe('citadel_pro');
    expect(synced.mainDiamonds).toBe(288);
    expect(synced.streakBonusDiamonds).toBe(4);
    expect(synced.diamonds).toBe(292);
    expect(store.get('sabi_plan_id')).toBe('season_unlock');
    expect(store.get('sabi_plan_label')).toBe('JAMB Season Unlock');
    expect(mapServerPlanToProgressTier('monthly_pass')).toBe('scholar_pass');
  });

  it('validates checkout URLs, callback URLs, idempotency keys, Migration #45 SQL, and Screen 12 wiring', () => {
    expect(isSafeCheckoutUrl('https://checkout.paystack.com/abc123')).toBe(true);
    expect(isSafeCheckoutUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeCheckoutUrl('http://checkout.paystack.com/abc123')).toBe(false);

    process.env.NODE_ENV = 'production';
    expect(isValidPaymentCallbackUrl('https://sabi-exam.vercel.app/subscriptions')).toBe(true);
    expect(isValidPaymentCallbackUrl('http://localhost:3000/subscriptions')).toBe(false);

    const idemKey = generateBillingIdempotencyKey('season_unlock');
    expect(idemKey.length).toBeGreaterThanOrEqual(12);
    expect(idemKey.length).toBeLessThanOrEqual(128);

    const rootDir = process.cwd();
    const migSql = fs.readFileSync(
      path.join(rootDir, 'supabase/migrations/20261207160000_stage4_billing_catalog_and_verification.sql'),
      'utf8',
    );
    for (const key of [
      'cbt_unlimited',
      'ai_practice_studio',
      'deep_ai_explanations',
      'mistake_vault_sync',
      'ai_credit_pack',
      'season_unlock',
      'monthly_pass',
      'pack_50',
      'pack_150',
      'pack_400',
      'ai_task_pricing',
    ]) {
      expect(migSql).toContain(key);
    }

    const screen12 = fs.readFileSync(
      path.join(rootDir, 'src/pages/Screen12SubscriptionsWonderland.tsx'),
      'utf8',
    );
    expect(screen12).toContain('startBillingCheckout');
    expect(screen12).toContain('verifyBillingReference');
    expect(screen12).toContain('fetchBillingSummary');
    expect(screen12).not.toContain('authorization_url');

    const authContext = fs.readFileSync(
      path.join(rootDir, 'src/context/AuthContext.tsx'),
      'utf8',
    );
    expect(authContext).toContain('hydrateBillingFromServer');
  });
});
