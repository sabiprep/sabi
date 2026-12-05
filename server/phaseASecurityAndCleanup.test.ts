import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateAIText } from './ai/gateway';
import tutorRoutes, { isOpenAiGuestAllowed, requireAuthOrOpenAiGuest } from './ai/tutorRoutes';

describe('Phase A — Safe Cleanup, Demographic Fixes & Security Hardening', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('removes all 6 hardcoded "Lagos" state_of_origin fallbacks from server.ts and AuthContext.tsx', () => {
    const rootDir = process.cwd();
    const serverTs = fs.readFileSync(path.join(rootDir, 'server.ts'), 'utf8');
    const authContextTsx = fs.readFileSync(path.join(rootDir, 'src/context/AuthContext.tsx'), 'utf8');

    expect(serverTs).not.toMatch(/state_of_origin\s*\|\|\s*['"]Lagos['"]/);
    expect(serverTs).not.toMatch(/stateOfOrigin\s*\|\|\s*['"]Lagos['"]/);
    expect(serverTs).not.toMatch(/:\s*['"]Lagos['"]/);
    expect(authContextTsx).not.toMatch(/:\s*['"]Lagos['"]/);
  });

  it('enables a structured Content-Security-Policy in server.ts instead of contentSecurityPolicy: false', () => {
    const rootDir = process.cwd();
    const serverTs = fs.readFileSync(path.join(rootDir, 'server.ts'), 'utf8');

    expect(serverTs).not.toContain('contentSecurityPolicy: false');
    expect(serverTs).toContain('contentSecurityPolicy: {');
    expect(serverTs).toContain("'https://*.supabase.co'");
    expect(serverTs).toContain("'capacitor://localhost'");
    expect(serverTs).toContain("'https://cdn.jsdelivr.net'");
  });

  it('ships the supporting foreign-key index on public.shared_question_links(shared_by_user_id)', () => {
    const rootDir = process.cwd();
    const migrationPath = path.join(
      rootDir,
      'supabase/migrations/20261205140000_phase_a_shared_links_fk_index.sql'
    );
    expect(fs.existsSync(migrationPath)).toBe(true);
    const sql = fs.readFileSync(migrationPath, 'utf8');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_shared_question_links_shared_by_user');
    expect(sql).toContain('ON public.shared_question_links (shared_by_user_id)');
  });

  it('checks privacy policy BEFORE reserving AI budget so blocked requests never strand a reservation', async () => {
    process.env.SABI_AI_ENABLED = 'true';
    process.env.SABI_AI_PROVIDER_ORDER = 'gemini';
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.SABI_GEMINI_MODEL = 'gemini-4-hydrogen';
    process.env.SABI_GEMINI_INPUT_PRICE_PER_MILLION = '0.15';
    process.env.SABI_GEMINI_OUTPUT_PRICE_PER_MILLION = '0.60';
    // Pseudonymous learner external traffic disabled -> must throw BEFORE reserve_ai_budget RPC
    process.env.SABI_AI_ALLOW_EXTERNAL_PUBLIC = 'true';
    process.env.SABI_AI_ALLOW_EXTERNAL_PSEUDONYMOUS = 'false';

    const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    const mockDb = {
      rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
        rpcCalls.push({ fn, args });
        return {
          data: [{ allowed: true, reservation_id: 'res-001' }],
          error: null,
        };
      }),
      from: vi.fn(() => ({
        insert: vi.fn(async () => ({ error: null })),
      })),
    };

    await expect(
      generateAIText({
        task: 'tutor_chat',
        systemInstruction: 'You are Sabi.',
        prompt: 'Explain Boyle law.',
        control: {
          db: mockDb,
          userId: 'user-123',
          consentGranted: true,
        },
      })
    ).rejects.toThrow('AI_PRIVACY_POLICY_BLOCKED');

    // Verify reserve_ai_budget was NEVER called when privacy policy blocked the external call
    expect(rpcCalls.filter((c) => c.fn === 'reserve_ai_budget')).toHaveLength(0);
  });

  it('gates unauthenticated X-Sabi-Open-Ai guest requests in production unless SABI_ALLOW_GUEST_AI=true', async () => {
    const app = express();
    app.use(express.json());
    app.get('/test-ai-guard', requireAuthOrOpenAiGuest, (req, res) => {
      res.json({ ok: true, user: (req as any).user });
    });
    app.use('/api/ai/tutor', tutorRoutes);

    // 1. In development/test, X-Sabi-Open-Ai: 1 is permitted by default
    process.env.NODE_ENV = 'test';
    delete process.env.SABI_ALLOW_GUEST_AI;
    expect(isOpenAiGuestAllowed()).toBe(true);
    const devRes = await request(app).get('/test-ai-guard').set('X-Sabi-Open-Ai', '1');
    expect(devRes.status).toBe(200);
    expect(devRes.body.user.id).toBe('sabi-open-guest');

    // 2. In production, unauthenticated X-Sabi-Open-Ai: 1 is blocked with 401 AUTH_REQUIRED
    process.env.NODE_ENV = 'production';
    delete process.env.SABI_ALLOW_GUEST_AI;
    expect(isOpenAiGuestAllowed()).toBe(false);
    const prodBlockedRes = await request(app).get('/test-ai-guard').set('X-Sabi-Open-Ai', '1');
    expect(prodBlockedRes.status).toBe(401);
    expect(prodBlockedRes.body.code).toBe('AUTH_REQUIRED');

    // 3. In production with SABI_ALLOW_GUEST_AI=true explicitly enabled, guest mode is allowed
    process.env.SABI_ALLOW_GUEST_AI = 'true';
    expect(isOpenAiGuestAllowed()).toBe(true);
    const prodAllowedRes = await request(app).get('/test-ai-guard').set('X-Sabi-Open-Ai', '1');
    expect(prodAllowedRes.status).toBe(200);
  });
});
