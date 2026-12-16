import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const mocks = vi.hoisted(() => ({
  hasActiveServerCbtSession: vi.fn(async () => false),
  searchApprovedKnowledge: vi.fn(async () => []),
  buildBillingAccountSummary: vi.fn(async () => ({
    activePlanKey: 'free',
    activePlanName: 'Free Scholar',
    activePeriodEnd: null,
    subscriptions: [],
    entitlements: [],
    aiCredits: 0,
  })),
  reserveAIRequestCredits: vi.fn(async () => ({
    allowed: true,
    creditCost: 1,
    reason: 'reserved',
  })),
  refundAIRequestCredits: vi.fn(async () => true),
  recordAIUsage: vi.fn(async () => 'req-test-1'),
  generateMultiProviderStream: vi.fn(async (input: any) => {
    input.onChunk?.('Hello **Scholar**! ', 'Hello **Scholar**! ');
    input.onChunk?.('Here is the solution.', 'Hello **Scholar**! Here is the solution.');
    return {
      text: 'Hello **Scholar**! Here is the solution.',
      provider: 'gemini',
      model: 'gemini-4-hydrogen',
      groundingSources: [
        {
          title: 'JAMB Official Portal',
          url: 'https://www.jamb.gov.ng/',
          domain: 'jamb.gov.ng',
        },
      ],
    };
  }),
  isGeminiStudioConfigured: vi.fn(() => true),
  requireAuthUserId: '11111111-1111-4111-8111-111111111111',
  supabaseState: {
    consentGranted: true as boolean | null,
    masteryRows: [
      {
        subject: 'Chemistry',
        topic: 'Electrolysis',
        mastery_score: 42,
        attempted_count: 14,
        correct_count: 6,
        next_review_at: null,
      },
    ],
    questionRows: [
      {
        subject: 'Chemistry',
        topic: 'Electrolysis',
        question: 'During the electrolysis of brine, what gas is liberated at the anode?',
        explanation_short: 'Chloride ions are oxidized at the anode to chlorine gas.',
        explanation: null,
      },
    ],
    dailyUsageCount: 0,
  },
}));

vi.mock('../lib/supabaseAdmin', () => {
  const buildChain = (table: string) => {
    let isCountHead = false;
    const chain: any = {
      select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
        if (opts?.head) isCountHead = true;
        return chain;
      },
      eq: () => chain,
      gte: () => chain,
      order: () => chain,
      limit: () => chain,
      maybeSingle: async () => {
        if (table === 'student_consent_history') {
          return mocks.supabaseState.consentGranted === null
            ? { data: null, error: null }
            : { data: { granted: mocks.supabaseState.consentGranted }, error: null };
        }
        if (table === 'profiles') {
          return {
            data: {
              full_name: 'Adaeze Okonkwo',
              registered_subjects: ['English Language', 'Chemistry', 'Physics', 'Mathematics'],
              target_score: 320,
              target_course: 'Medicine',
              target_university: 'UNILAG',
            },
            error: null,
          };
        }
        return { data: null, error: null };
      },
      then: (resolve: (value: any) => void) => {
        if (table === 'ai_usage_events' && isCountHead) {
          return Promise.resolve({ count: mocks.supabaseState.dailyUsageCount, error: null }).then(
            resolve,
          );
        }
        if (table === 'student_topic_mastery') {
          return Promise.resolve({ data: mocks.supabaseState.masteryRows, error: null }).then(
            resolve,
          );
        }
        if (table === 'question_bank') {
          return Promise.resolve({ data: mocks.supabaseState.questionRows, error: null }).then(
            resolve,
          );
        }
        return Promise.resolve({ data: [], error: null }).then(resolve);
      },
    };
    return chain;
  };
  return {
    supabaseAdmin: {
      from: (table: string) => buildChain(table),
    },
  };
});

vi.mock('../middleware/requireAuth', () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.user = { id: mocks.requireAuthUserId, email: 'ada@sabi.ng' };
    next();
  },
}));

vi.mock('../middleware/rateLimit', () => ({
  aiLimiter: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('./tutorRoutes', () => ({
  hasActiveServerCbtSession: (userId: string, sessionId?: string) =>
    (mocks.hasActiveServerCbtSession as any)(userId, sessionId),
  requireAuthOrOpenAiGuest: (req: any, _res: any, next: any) => {
    req.user = { id: mocks.requireAuthUserId, email: 'ada@sabi.ng' };
    next();
  },
}));

vi.mock('./retrieval', () => ({
  searchApprovedKnowledge: (db: any, opts: any) =>
    (mocks.searchApprovedKnowledge as any)(db, opts),
  formatApprovedKnowledgeContext: (chunks: any[]) =>
    chunks.map((c) => `[${c.title}]: ${c.content}`).join('\n'),
}));

vi.mock('../billing/fulfillment', () => ({
  buildBillingAccountSummary: (db: any, userId: string) =>
    (mocks.buildBillingAccountSummary as any)(db, userId),
}));

vi.mock('./usage', () => ({
  recordAIUsage: (db: any, entry: any) => (mocks.recordAIUsage as any)(db, entry),
  reserveAIRequestCredits: (db: any, userId: string, task: any, requestId: string) =>
    (mocks.reserveAIRequestCredits as any)(db, userId, task, requestId),
  refundAIRequestCredits: (db: any, userId: string, requestId: string, reason: string) =>
    (mocks.refundAIRequestCredits as any)(db, userId, requestId, reason),
}));

vi.mock('./geminiClient', async () => {
  const actual = await vi.importActual<typeof import('./geminiClient')>('./geminiClient');
  return {
    ...actual,
    isGeminiStudioConfigured: () => mocks.isGeminiStudioConfigured(),
    generateMultiProviderStream: (input: any) => mocks.generateMultiProviderStream(input),
  };
});

import routes, {
  buildVerifiedExplanationPrompt,
  evaluateChatTierAndCreditsGuard,
} from './routes';

function buildTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/ai', routes);
  return app;
}

describe('verified-answer explanation prompt', () => {
  const input = {
    subject: 'Mathematics',
    topic: 'Quadratic Equations',
    question: 'Find the sum of roots.',
    options: { A: '6', B: '5', C: '-6', D: '12' },
    correctOption: 'A' as const,
    selectedOption: 'B' as const,
    storedExplanation: 'The sum of roots is -b/a.',
    preference: 'detailed' as const,
    language: 'english' as const,
  };

  it('grounds the explanation in the verified key and learner selection', () => {
    const prompt = buildVerifiedExplanationPrompt(input);
    expect(prompt.prompt).toContain('Verified correct option: A — 6');
    expect(prompt.prompt).toContain('Student selected: B — 5');
    expect(prompt.prompt).toContain('The sum of roots is -b/a.');
  });

  it('explicitly prohibits the model from changing the key or score', () => {
    const prompt = buildVerifiedExplanationPrompt(input);
    expect(prompt.systemInstruction).toContain('Never change, dispute, reinterpret, or override it.');
    expect(prompt.systemInstruction).toContain('Do not calculate or alter the learner score.');
  });
});

describe('Stage 4 — /api/ai/chat mastery + DB RAG + credit/tier guard + grounding + SSE streaming', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SABI_AI_ENABLED = 'true';
    delete process.env.SABI_AI_CREDITS_ENABLED;
    delete process.env.SABI_FREE_TIER_DAILY_CHAT_LIMIT;
    mocks.supabaseState.consentGranted = true;
    mocks.supabaseState.dailyUsageCount = 0;
    mocks.hasActiveServerCbtSession.mockResolvedValue(false);
    mocks.isGeminiStudioConfigured.mockReturnValue(true);
    mocks.buildBillingAccountSummary.mockResolvedValue({
      activePlanKey: 'free',
      activePlanName: 'Free Scholar',
      activePeriodEnd: null,
      subscriptions: [],
      entitlements: [],
      aiCredits: 0,
    });
  });

  afterEach(() => {
    delete process.env.SABI_AI_CREDITS_ENABLED;
    delete process.env.SABI_FREE_TIER_DAILY_CHAT_LIMIT;
  });

  it('hydrates DB student_topic_mastery, approved knowledge RAG, googleSearch grounding, >=25s timeout, and launcherCards', async () => {
    mocks.searchApprovedKnowledge.mockResolvedValueOnce([
      {
        title: 'JAMB Electrolysis Syllabus',
        content: 'Faraday first law states m = ZIt.',
      },
    ]);

    const app = buildTestApp();
    const res = await request(app)
      .post('/api/ai/chat')
      .set('X-Sabi-Open-Ai', '1') // Ensures even with X-Sabi-Open-Ai header, authenticated users get full DB RAG & guard
      .send({
        messages: [{ role: 'user', content: 'What is the latest 2026 JAMB Chemistry electrolysis syllabus rule?' }],
        subject: 'Chemistry',
        topic: 'Electrolysis',
      });

    expect(res.status).toBe(200);
    expect(mocks.searchApprovedKnowledge).toHaveBeenCalledTimes(1);
    expect(mocks.generateMultiProviderStream).toHaveBeenCalledTimes(1);

    const callArg = mocks.generateMultiProviderStream.mock.calls[0][0];
    expect(callArg.timeoutMs).toBeGreaterThanOrEqual(25000);
    expect(callArg.useGoogleSearch).toBe(true);
    expect(callArg.systemInstruction).toContain('Electrolysis: 42%');
    expect(callArg.systemInstruction).toContain('Faraday first law states m = ZIt.');
    expect(callArg.systemInstruction).toContain('Target UTME=320');

    expect(res.body.groundingSources).toHaveLength(1);
    expect(res.body.groundingSources[0].url).toBe('https://www.jamb.gov.ng/');
    expect(res.body.launcherCards.map((c: any) => c.kind)).toEqual(['smart', 'custom', 'cbt']);
  });

  it('streams incremental SSE meta, delta, and done events when stream=true', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .post('/api/ai/chat')
      .set('Accept', 'text/event-stream')
      .send({
        messages: [{ role: 'user', content: 'Solve x^2 - 5x + 6 = 0' }],
        subject: 'Mathematics',
        topic: 'Quadratic Equations',
        stream: true,
      });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.text).toContain('event: meta\n');
    expect(res.text).toContain('event: delta\n');
    expect(res.text).toContain('event: done\n');
    expect(res.text).toContain('"launcherCards"');
  });

  it('blocks active CBT sessions and revoked AI consent cleanly', async () => {
    const app = buildTestApp();

    mocks.hasActiveServerCbtSession.mockResolvedValueOnce(true);
    const cbtRes = await request(app)
      .post('/api/ai/chat')
      .send({ messages: [{ role: 'user', content: 'Help with Q1' }] });
    expect(cbtRes.status).toBe(403);
    expect(cbtRes.body.code).toBe('CBT_AI_LOCKED');

    mocks.supabaseState.consentGranted = false;
    const consentRes = await request(app)
      .post('/api/ai/chat')
      .send({ messages: [{ role: 'user', content: 'Teach moles' }] });
    expect(consentRes.status).toBe(403);
    expect(consentRes.body.code).toBe('AI_CONSENT_REQUIRED');
  });

  it('enforces server-side free tier daily limit, paid tier expansion, and credit exhaustion guard', async () => {
    process.env.SABI_FREE_TIER_DAILY_CHAT_LIMIT = '3';
    mocks.supabaseState.dailyUsageCount = 3;

    const fakeDb: any = {
      from: () => ({
        select: (_c: any, opts: any) => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                gte: async () => ({ count: opts?.head ? mocks.supabaseState.dailyUsageCount : 0, error: null }),
              }),
            }),
          }),
        }),
      }),
    };

    const freeBlocked = await evaluateChatTierAndCreditsGuard(fakeDb, 'u1', 'req-1');
    expect(freeBlocked.allowed).toBe(false);
    expect(freeBlocked.reason).toBe('AI_TIER_LIMIT_REACHED');
    expect(freeBlocked.tier).toBe('free');

    // Paid tier unlocks higher limit
    mocks.buildBillingAccountSummary.mockResolvedValueOnce({
      activePlanKey: 'season_unlock',
      activePlanName: 'Season Pass',
      activePeriodEnd: null,
      subscriptions: [],
      entitlements: [{ key: 'deep_ai_explanations', value: true, expiresAt: null }],
      aiCredits: 0,
    });
    const paidAllowed = await evaluateChatTierAndCreditsGuard(fakeDb, 'u1', 'req-2');
    expect(paidAllowed.allowed).toBe(true);
    expect(paidAllowed.tier).toBe('paid');

    // When credits are enforced and balance exhausted, return 402 AI_CREDITS_EXHAUSTED
    process.env.SABI_AI_CREDITS_ENABLED = 'true';
    mocks.reserveAIRequestCredits.mockResolvedValueOnce({
      allowed: false,
      creditCost: 1,
      reason: 'insufficient_credits',
    });

    const app = buildTestApp();
    const res = await request(app)
      .post('/api/ai/chat')
      .send({ messages: [{ role: 'user', content: 'Explain Ohm law' }] });
    expect(res.status).toBe(402);
    expect(res.body.code).toBe('AI_CREDITS_EXHAUSTED');
  });

  it('Stage A2: reads safe public URLs, enables urlContext, expands output token budget, and classifies form-and-solve calculus as problem_solve', async () => {
    const dnsMod = await import('node:dns/promises');
    const lookupSpy = vi
      .spyOn(dnsMod.default, 'lookup')
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as any);
    const originalFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any) => {
        const urlStr = String(input || '');
        if (urlStr.startsWith('https://study.example.org')) {
          return new Response(
            '<html><head><title>JAMB Calculus Notes</title></head><body><p>Differentiate polynomial powers cleanly.</p></body></html>',
            { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
          );
        }
        return originalFetch(input);
      }),
    );

    try {
      const app = buildTestApp();
      const res = await request(app)
        .post('/api/ai/chat')
        .send({
          messages: [
            {
              role: 'user',
              content:
                'Read https://study.example.org/calculus then form a calculus question and solve it step by step',
            },
          ],
          subject: 'Mathematics',
          topic: 'Differentiation & Integration',
        });

      expect(res.status).toBe(200);
      expect(mocks.generateMultiProviderStream).toHaveBeenCalledTimes(1);
      const callArg = mocks.generateMultiProviderStream.mock.calls[0][0];
      expect(callArg.maxOutputTokens).toBeGreaterThanOrEqual(3000);
      expect(callArg.useUrlContext).toBe(true);
      expect(callArg.prompt).toContain('Differentiate polynomial powers cleanly.');
      expect(callArg.systemInstruction).toContain('FORMING & SOLVING QUESTIONS');
      expect(
        res.body.groundingSources.some((s: any) => s.url === 'https://study.example.org/calculus'),
      ).toBe(true);
    } finally {
      lookupSpy.mockRestore();
      vi.stubGlobal('fetch', originalFetch);
    }
  });

  it('preserves beyond-UTME syllabus calibration (Measure Point) + full rigorous solving with >= 6000 token budget for hard proofs', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .post('/api/ai/chat')
      .send({
        messages: [
          {
            role: 'user',
            content:
              'Evaluate the improper integral ∫_0^∞ (x^3 ln(1+x^2)) / (1+x^2)^2 dx step by step.',
          },
        ],
        subject: 'All Subjects',
        explanationPreference: 'detailed',
      });

    expect(res.status).toBe(200);
    expect(mocks.generateMultiProviderStream).toHaveBeenCalledTimes(1);
    const callArg = mocks.generateMultiProviderStream.mock.calls[0][0];
    expect(callArg.maxOutputTokens).toBeGreaterThanOrEqual(6000);
    expect(callArg.systemInstruction).toContain('Never refuse, deflect, or dumb down hard, beyond-UTME');
    expect(callArg.systemInstruction).toContain('Measure Point');
    expect(callArg.systemInstruction).toContain('solve the entire problem completely');
    expect(res.body.subject).toBe('Mathematics');
    expect(res.body.topic).toBe('Differentiation & Integration');
  });
});

