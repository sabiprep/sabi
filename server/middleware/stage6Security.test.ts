import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockRpc = vi.fn();

vi.mock('../lib/supabaseAdmin', () => ({
  hasServiceRoleKey: true,
  SUPABASE_ADMIN_ERROR: null,
  supabaseAdmin: {
    rpc: (...args: any[]) => mockRpc(...args),
    from: () => ({
      delete: () => ({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    }),
  },
}));

describe('Stage 6 — Cloudflare Turnstile, Google Play Integrity & Persistent Rate Limiting', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    process.env = { ...originalEnv, NODE_ENV: 'test' };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.unstubAllGlobals();
  });

  it('enforces Cloudflare Turnstile for web auth when TURNSTILE_SECRET_KEY is configured', async () => {
    process.env.SABI_FORCE_BOT_PROTECTION = 'true';
    process.env.TURNSTILE_SECRET_KEY = 'turnstile-secret-test';

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { verifyHumanOrAppMiddleware } = await import('./botProtection');
    const app = express();
    app.use(express.json());
    app.post('/auth-check', verifyHumanOrAppMiddleware, (req, res) => {
      res.json({ ok: true, body: req.body });
    });

    const missingRes = await request(app).post('/auth-check').send({ email: 'a@sabi.ng' });
    expect(missingRes.status).toBe(403);
    expect(missingRes.body.code).toBe('TURNSTILE_VERIFICATION_FAILED');

    const validRes = await request(app)
      .post('/auth-check')
      .set('X-Sabi-Platform', 'web')
      .set('X-Turnstile-Token', 'valid-cf-token')
      .send({ email: 'a@sabi.ng' });
    expect(validRes.status).toBe(200);
    expect(validRes.body.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: false, 'error-codes': ['invalid-input-response'] }),
    });
    const invalidRes = await request(app)
      .post('/auth-check')
      .set('X-Turnstile-Token', 'bad-cf-token')
      .send({ email: 'a@sabi.ng' });
    expect(invalidRes.status).toBe(403);
    expect(invalidRes.body.code).toBe('TURNSTILE_VERIFICATION_FAILED');
  });

  it('verifies Google Play Integrity tokens for Android APK requests and bypasses Web Turnstile', async () => {
    process.env.SABI_FORCE_BOT_PROTECTION = 'true';
    process.env.TURNSTILE_SECRET_KEY = 'turnstile-secret-test';
    process.env.SABI_PLAY_INTEGRITY_ENABLED = 'true';
    process.env.GOOGLE_PLAY_INTEGRITY_BEARER_TOKEN = 'google-bearer-test';
    process.env.PLAY_INTEGRITY_PACKAGE_NAME = 'ng.sabi.jambcbt';

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        tokenPayloadExternal: {
          requestDetails: {
            requestPackageName: 'ng.sabi.jambcbt',
            timestampMillis: String(Date.now()),
          },
          appIntegrity: {
            appRecognitionVerdict: 'PLAY_RECOGNIZED',
          },
          deviceIntegrity: {
            deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'],
          },
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { verifyHumanOrAppMiddleware } = await import('./botProtection');
    const app = express();
    app.use(express.json());
    app.post('/android-check', verifyHumanOrAppMiddleware, (req, res) => {
      res.json({ ok: true, email: req.body.email });
    });

    const missingApkRes = await request(app)
      .post('/android-check')
      .set('X-Sabi-Platform', 'android')
      .send({ email: 'apk@sabi.ng' });
    expect(missingApkRes.status).toBe(403);
    expect(missingApkRes.body.code).toBe('PLAY_INTEGRITY_FAILED');

    const validApkRes = await request(app)
      .post('/android-check')
      .set('X-Sabi-Platform', 'android')
      .set('X-Play-Integrity-Token', 'valid-integrity-token-jwt')
      .send({ email: 'apk@sabi.ng' });
    expect(validApkRes.status).toBe(200);
    expect(validApkRes.body.ok).toBe(true);

    // Reject spoofed package name
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        tokenPayloadExternal: {
          requestDetails: {
            requestPackageName: 'com.clone.spoofed',
            timestampMillis: String(Date.now()),
          },
          appIntegrity: { appRecognitionVerdict: 'PLAY_RECOGNIZED' },
          deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'] },
        },
      }),
    });
    const spoofedRes = await request(app)
      .post('/android-check')
      .set('X-Sabi-Platform', 'android')
      .set('X-Play-Integrity-Token', 'spoof-token')
      .send({ email: 'apk@sabi.ng' });
    expect(spoofedRes.status).toBe(403);
    expect(spoofedRes.body.code).toBe('PLAY_INTEGRITY_FAILED');
  });

  it('persists rate-limit hits via Supabase consume_api_rate_limit RPC and falls back gracefully on RPC error', async () => {
    process.env.SABI_FORCE_PERSISTENT_RATE_LIMIT = 'true';
    process.env.SABI_PERSISTENT_RATE_LIMIT = 'true';

    mockRpc.mockResolvedValueOnce({
      data: [{ total_hits: 3, reset_at: new Date(Date.now() + 45_000).toISOString() }],
      error: null,
    });

    const { SupabaseRateLimitStore } = await import('./rateLimit');
    const store = new SupabaseRateLimitStore('auth-test');
    store.init({ windowMs: 60_000 } as any);

    const persistentHit = await store.increment('127.0.0.1');
    expect(mockRpc).toHaveBeenCalledWith('consume_api_rate_limit', {
      p_bucket_key: 'auth-test:127.0.0.1',
      p_window_seconds: 60,
    });
    expect(persistentHit.totalHits).toBe(3);

    // Fallback when RPC rejects
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'function not found' },
    });
    const fallbackHit = await store.increment('127.0.0.1');
    expect(fallbackHit.totalHits).toBe(1);
  });
});
