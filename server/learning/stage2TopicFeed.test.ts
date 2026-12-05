import http from 'node:http';
import express from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { topicsMatch } from '../../src/utils/topicAliasMapper';

const { mockFrom, mockOrCalls } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockOrCalls: [] as string[],
}));

vi.mock('../lib/supabaseAdmin', () => ({
  supabaseAdmin: {
    from: (...args: unknown[]) => mockFrom(...args),
    rpc: vi.fn().mockResolvedValue({ ok: true }),
  },
}));

vi.mock('../middleware/requireAuth', () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.user = { id: 'user-stage2-feed', email: 'scholar@sabi.ng' };
    return next();
  },
}));

vi.mock('../middleware/requireRole', () => ({
  requireRole: () => (_req: any, _res: any, next: any) => next(),
}));

import learningRouter from './routes';

function createFeedChain(resolvedValue: { data: any; error: any }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    lt: vi.fn(() => chain),
    ilike: vi.fn(() => chain),
    not: vi.fn(() => chain),
    or: vi.fn((expr: string) => {
      mockOrCalls.push(expr);
      return chain;
    }),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    then: (resolve: any, reject: any) =>
      Promise.resolve(resolvedValue).then(resolve, reject),
  };
  return chain;
}

async function requestFeed(app: express.Express, path: string) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`);
    const json = await res.json().catch(() => null);
    return { status: res.status, json };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Stage 2 Server — Strict topicLock SQL + Topic Isolation on /api/learning/question-feed', () => {
  let app: express.Express;

  beforeEach(() => {
    vi.clearAllMocks();
    mockOrCalls.length = 0;
    app = express();
    app.use(express.json());
    app.use('/api/learning', learningRouter);
  });

  it('applies parameterized SQL .or() filter and excludes off-topic & cross-subject rows when topicLock=1', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'question_bank') {
        return createFeedChain({
          data: [
            {
              id: 'q-elec-1',
              subject: 'Chemistry',
              topic: 'Electrolysis & Redox',
              year: 2022,
              variant_type: 'twin1',
              difficulty: 'easy',
              question: 'During electrolysis of brine, what gas is evolved at the anode?',
              option_a: 'Chlorine',
              option_b: 'Hydrogen',
              option_c: 'Oxygen',
              option_d: 'Nitrogen',
              answer: 'A',
            },
            {
              id: 'q-off-topic',
              subject: 'Chemistry',
              topic: 'Nuclear Chemistry',
              year: 2021,
              variant_type: 'twin1',
              difficulty: 'easy',
              question: 'Which particle has a mass number of 4 and atomic number 2?',
              option_a: 'Beta',
              option_b: 'Alpha',
              option_c: 'Gamma',
              option_d: 'Neutron',
              answer: 'B',
            },
            {
              id: 'q-cross-subject',
              subject: 'Physics',
              topic: 'Electrolysis & Redox',
              year: 2021,
              variant_type: 'twin1',
              difficulty: 'easy',
              question: 'Off-subject leakage row',
              option_a: 'A',
              option_b: 'B',
              option_c: 'C',
              option_d: 'D',
              answer: 'A',
            },
          ],
          error: null,
        });
      }
      return createFeedChain({ data: [], error: null });
    });

    const res = await requestFeed(
      app,
      '/api/learning/question-feed?subjects=Chemistry&scope=single&focus=Chemistry&topic=Electrolysis%20%26%20Redox&topicLock=1&limit=15'
    );

    expect(res.status).toBe(200);
    expect(res.json.adaptiveMeta.topicLock).toBe(true);
    expect(mockOrCalls.length).toBeGreaterThan(0);
    expect(mockOrCalls[0]).toContain('topic.ilike.');
    const returnedIds = (res.json.questions as any[]).map((q) => q.id);
    expect(returnedIds).toContain('q-elec-1');
    expect(returnedIds).not.toContain('q-off-topic');
    expect(returnedIds).not.toContain('q-cross-subject');
    expect(
      (res.json.questions as any[]).every(
        (q) =>
          q.subjectCanonical === 'Chemistry' &&
          topicsMatch('Chemistry', q.topicLabel, 'Electrolysis & Redox', q.question)
      )
    ).toBe(true);
  });
});
