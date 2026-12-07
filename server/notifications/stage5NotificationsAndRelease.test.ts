import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fulfillVerifiedPaymentTransaction } from '../billing/fulfillment';
import {
  formatRelativeNotificationTime,
  mapServerNotificationToItem,
  sanitizeInternalActionPath,
} from '../../src/utils/notificationsClient';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Stage 5: Migration #46, Account Deletion Safety & CI Registration', () => {
  it('seeds active production notification templates and sets payment_transactions FK to ON DELETE SET NULL', () => {
    const migrationPath =
      'supabase/migrations/20261207180000_stage5_notifications_templates_and_deletion_safety.sql';
    const sql = readProjectFile(migrationPath);

    expect(sql).toContain('daily_streak_reminder');
    expect(sql).toContain('payment_verified');
    expect(sql).toContain('cbt_milestone');
    expect(sql).toContain('weekly_league_update');
    expect(sql.toLowerCase()).toContain('on conflict (template_key, channel, locale, version) do nothing');
    expect(sql.toLowerCase()).toContain('alter table public.payment_transactions');
    expect(sql.toLowerCase()).toContain('alter column user_id drop not null');
    expect(sql.toLowerCase()).toContain('on delete set null');

    const readme = readProjectFile('supabase/migrations/README.md');
    const ci = readProjectFile('.github/workflows/backend-ci.yml');
    expect(readme).toContain('20261207180000_stage5_notifications_templates_and_deletion_safety.sql');
    expect(ci).toContain('20261207180000_stage5_notifications_templates_and_deletion_safety.sql');
  });

  it('anonymizes payment_transactions and purges all user-owned tables in DELETE /api/profile/me', () => {
    const serverSrc = readProjectFile('server.ts');

    expect(serverSrc).toContain("app.delete('/api/profile/me'");
    expect(serverSrc).toContain("from('payment_transactions')");
    expect(serverSrc).toContain('user_id: null');
    expect(serverSrc).toContain('subscription_id: null');

    const requiredPurgeTables = [
      'in_app_notifications',
      'notification_preferences',
      'notification_queue',
      'student_entitlements',
      'student_subscriptions',
      'ai_credit_ledger',
      'ai_usage_events',
      'student_consent_history',
      'learning_sessions',
    ];
    for (const table of requiredPurgeTables) {
      expect(serverSrc).toContain(`'${table}'`);
    }
  });

  it('reports multi-provider AI readiness and billing checkout readiness in GET /api/health', () => {
    const serverSrc = readProjectFile('server.ts');
    expect(serverSrc).toContain('getConfiguredStudioProviders');
    expect(serverSrc).toContain('getPaymentProviderReadiness');
    expect(serverSrc).toContain('active_ai_providers_count');
    expect(serverSrc).toContain('billing_checkout_ready');
  });
});

describe('Stage 5: Notifications Client Sanitization & Formatting', () => {
  it('allows only safe internal SPA paths and blocks external or script schemes', () => {
    expect(sanitizeInternalActionPath('/subscriptions')).toBe('/subscriptions');
    expect(sanitizeInternalActionPath('/practice/setup?pace=smart')).toBe('/practice/setup?pace=smart');
    expect(sanitizeInternalActionPath('  /cbt  ')).toBe('/cbt');

    expect(sanitizeInternalActionPath('https://evil.example/phish')).toBeUndefined();
    expect(sanitizeInternalActionPath('http://evil.example')).toBeUndefined();
    expect(sanitizeInternalActionPath('//evil.example/path')).toBeUndefined();
    expect(sanitizeInternalActionPath('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeInternalActionPath('data:text/html,<script>alert(1)</script>')).toBeUndefined();
    expect(sanitizeInternalActionPath('/\\evil.example')).toBeUndefined();
    expect(sanitizeInternalActionPath('')).toBeUndefined();
    expect(sanitizeInternalActionPath(null)).toBeUndefined();
  });

  it('formats relative notification timestamps cleanly', () => {
    const base = Date.parse('2026-12-07T12:00:00.000Z');
    expect(formatRelativeNotificationTime('2026-12-07T11:59:30.000Z', base)).toBe('Just now');
    expect(formatRelativeNotificationTime('2026-12-07T11:45:00.000Z', base)).toBe('15m ago');
    expect(formatRelativeNotificationTime('2026-12-07T09:00:00.000Z', base)).toBe('3h ago');
    expect(formatRelativeNotificationTime('2026-12-05T12:00:00.000Z', base)).toBe('2d ago');
    expect(formatRelativeNotificationTime('not-a-date', base)).toBe('Recently');
  });

  it('maps server notification rows with inferred categories and sanitized action paths', () => {
    const now = Date.parse('2026-12-07T12:00:00.000Z');

    const streakItem = mapServerNotificationToItem(
      {
        id: '11111111-1111-4111-8111-111111111111',
        notification_key: 'daily_streak_reminder',
        title: 'Keep your streak alive',
        body: 'Complete 5 questions before midnight.',
        data: { actionPath: '/practice', actionLabel: 'Continue' },
        read_at: null,
        created_at: '2026-12-07T11:50:00.000Z',
      },
      now,
    );
    expect(streakItem.category).toBe('streak');
    expect(streakItem.read).toBe(false);
    expect(streakItem.actionPath).toBe('/practice');
    expect(streakItem.timeAgo).toBe('10m ago');

    const unsafeItem = mapServerNotificationToItem(
      {
        id: '22222222-2222-4222-8222-222222222222',
        notification_key: 'cbt_milestone',
        title: 'CBT Mock Ready',
        body: 'Your weekly CBT mock is live.',
        data: { actionPath: 'https://evil.example/redirect', actionLabel: 'Open' },
        read_at: '2026-12-07T11:55:00.000Z',
        created_at: '2026-12-07T10:00:00.000Z',
      },
      now,
    );
    expect(unsafeItem.category).toBe('cbt');
    expect(unsafeItem.read).toBe(true);
    expect(unsafeItem.actionPath).toBeUndefined();
  });
});

describe('Stage 5: Verified Payment Receipt Notification Side-Effect', () => {
  it('writes an idempotent in-app receipt notification after verified credit pack fulfillment', async () => {
    const writes: Array<{ table: string; payload: any }> = [];

    const db = {
      from(table: string) {
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          maybeSingle: async () => {
            if (table === 'subscription_plans') {
              return {
                data: {
                  id: 'plan-pack-100',
                  plan_key: 'pack_100',
                  display_name: '100 AI Credits Pack',
                  billing_interval: 'one_time',
                  features: {},
                  limits: { kind: 'credit_pack' },
                  ai_credit_allowance: 100,
                },
                error: null,
              };
            }
            return { data: null, error: null };
          },
          upsert(payload: any) {
            writes.push({ table, payload });
            if (table === 'notification_queue') {
              return {
                select() {
                  return {
                    maybeSingle: async () => ({
                      data: { id: 'queue-receipt-uuid-1' },
                      error: null,
                    }),
                  };
                },
              };
            }
            return Promise.resolve({ data: null, error: null });
          },
          update(payload: any) {
            writes.push({ table, payload });
            return {
              eq: async () => ({ data: null, error: null }),
            };
          },
        };
      },
    };

    const result = await fulfillVerifiedPaymentTransaction(db, {
      provider: 'paystack',
      transaction: {
        id: 'tx-100',
        user_id: 'user-abc',
        plan_id: 'plan-pack-100',
        amount: 1000,
        currency: 'NGN',
        status: 'pending',
        reference: 'SABI-PACK-REF-001',
        metadata: { plan_key: 'pack_100' },
      },
      verified: {
        successful: true,
        providerReference: 'ps-ref-100',
        reference: 'SABI-PACK-REF-001',
        amount: 1000,
        currency: 'NGN',
      },
    });

    expect(result.ok).toBe(true);
    const queueWrite = writes.find((w) => w.table === 'notification_queue');
    const inAppWrite = writes.find((w) => w.table === 'in_app_notifications');

    expect(queueWrite?.payload.idempotency_key).toBe('payment:SABI-PACK-REF-001:in_app_receipt');
    expect(queueWrite?.payload.template_key).toBe('payment_verified');
    expect(inAppWrite?.payload.queue_id).toBe('queue-receipt-uuid-1');
    expect(inAppWrite?.payload.data.actionPath).toBe('/subscriptions');
    expect(inAppWrite?.payload.title).toContain('+100 AI Credits');
  });

  it('does not fail verified fulfillment when notification tables are unavailable', async () => {
    const db = {
      from(table: string) {
        if (table === 'notification_queue' || table === 'in_app_notifications') {
          throw new Error('notification table offline');
        }
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          maybeSingle: async () => ({
            data: {
              id: 'plan-pack-100',
              plan_key: 'pack_100',
              display_name: '100 AI Credits Pack',
              billing_interval: 'one_time',
              features: {},
              limits: { kind: 'credit_pack' },
              ai_credit_allowance: 100,
            },
            error: null,
          }),
          upsert: async () => ({ data: null, error: null }),
          update() {
            return { eq: async () => ({ data: null, error: null }) };
          },
        };
      },
    };

    const result = await fulfillVerifiedPaymentTransaction(db, {
      provider: 'paystack',
      transaction: {
        id: 'tx-101',
        user_id: 'user-abc',
        plan_id: 'plan-pack-100',
        amount: 1000,
        currency: 'NGN',
        status: 'pending',
        reference: 'SABI-PACK-REF-002',
        metadata: { plan_key: 'pack_100' },
      },
      verified: {
        successful: true,
        providerReference: 'ps-ref-101',
        reference: 'SABI-PACK-REF-002',
        amount: 1000,
        currency: 'NGN',
      },
    });

    expect(result.ok).toBe(true);
  });
});

describe('Stage 5: UI Cloud Sync Wiring & OpenAPI Alignment', () => {
  it('wires Screen 22, Screen 11, SabiAppChrome, and billingClient to cloud sync & live events', () => {
    const screen22 = readProjectFile('src/pages/Screen22NotificationsWonderland.tsx');
    expect(screen22).toContain('fetchNotificationsFromServer');
    expect(screen22).toContain('markNotificationReadOnServer');
    expect(screen22).toContain('markAllNotificationsReadOnServer');
    expect(screen22).toContain('saveNotificationPreferencesToServer');

    const screen11 = readProjectFile('src/pages/Screen11AccountProfileWonderland.tsx');
    expect(screen11).toContain('BILLING_UPDATED_EVENT');
    expect(screen11).toContain('fetchAiConsentFromServer');
    expect(screen11).toContain('saveAiConsentToServer');
    expect(screen11).toContain('saveNotificationPreferencesToServer');

    const chrome = readProjectFile('src/components/common/SabiAppChrome.tsx');
    expect(chrome).toContain('BILLING_UPDATED_EVENT');

    const billingClient = readProjectFile('src/utils/billingClient.ts');
    expect(billingClient).toContain("BILLING_UPDATED_EVENT = 'sabi-billing-updated'");
  });

  it('keeps docs/openapi.json aligned with Stages 2–5 endpoints and required metadata', () => {
    const spec = JSON.parse(readProjectFile('docs/openapi.json'));
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.info?.version).toBe('2.4.0');

    const expectedPaths = [
      '/api/notifications',
      '/api/notifications/preferences',
      '/api/assistant/sessions',
      '/api/study-vault',
      '/api/billing/me',
      '/api/billing/plans',
      '/api/billing/checkout',
      '/api/billing/verify/{reference}',
      '/api/billing/webhooks/{provider}',
      '/api/ai/consent',
    ];
    for (const p of expectedPaths) {
      expect(spec.paths[p]).toBeDefined();
    }
  });
});
