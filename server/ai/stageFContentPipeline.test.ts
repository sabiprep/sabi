import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockFrom, mockAuthUser, mockUserRole } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockAuthUser: { current: { id: 'admin-user-1', email: 'admin@sabi.ng' } as any },
  mockUserRole: { current: 'ADMIN' as string },
}));

vi.mock('../lib/supabaseAdmin', () => ({
  hasServiceRoleKey: () => false,
  supabaseAdmin: {
    from: (...args: unknown[]) => mockFrom(...args),
  },
}));

vi.mock('../middleware/requireAuth', () => ({
  requireAuth: (req: any, res: any, next: any) => {
    if (!mockAuthUser.current) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    req.user = mockAuthUser.current;
    return next();
  },
}));

vi.mock('../middleware/requireRole', () => ({
  requireRole:
    (...allowed: string[]) =>
    (req: any, res: any, next: any) => {
      if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
      if (!allowed.includes(mockUserRole.current)) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      req.role = mockUserRole.current;
      return next();
    },
}));

import { stripDuplicateSectionPrefix } from './contentStudio';
import { createContentStudioRouter } from './contentStudioRoutes';
import {
  getBookExtractionPromptAndTemplate,
  validateAndNormalizeBookPayload,
  writeBookQuestionsToBank,
} from '../../scripts/import-book-questions';
import catalog from '../../src/data/question-bank/catalog.json';
import { buildSupabaseRowsFromFolders } from '../../scripts/sync-question-bank-supabase';

async function requestStudioApp(
  app: express.Express,
  method: 'GET' | 'POST',
  urlPath: string,
  body?: unknown
) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${urlPath}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, json };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Stage F — Duplicate Section Stem Cleanup, Book Importer & Flagged Question Triage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthUser.current = { id: 'admin-user-1', email: 'admin@sabi.ng' };
    mockUserRole.current = 'ADMIN';
  });

  it('strips duplicate [section] prefixes cleanly across the entire expanded question bank', () => {
    const section = 'Questions below are based on Bolaji Abdullahi\'s "Sweet Sixteen"';
    const rawQuestion =
      '[ Questions below are based on Bolaji Abdullahi\'s "Sweet Sixteen" ] The significance of Mr Bello\'s advice to Aliya on Bobo\'s gift is that';
    const cleaned = stripDuplicateSectionPrefix(rawQuestion, section);
    expect(cleaned).toBe(
      'The significance of Mr Bello\'s advice to Aliya on Bobo\'s gift is that'
    );

    const scan = buildSupabaseRowsFromFolders();
    expect(scan.rows.length).toBeGreaterThanOrEqual(11000);
    expect(scan.rows.length).toBeLessThanOrEqual(catalog.total_original_questions);
    // Upstream incomplete-option records are quarantined cleanly without blocking sync
    expect(scan.stats.skippedMalformedCount).toBeLessThan(25);
    expect(
      scan.rows.every(
        (row) =>
          Boolean(row.id) &&
          Boolean(row.subject) &&
          Boolean(row.question) &&
          Boolean(row.option_a) &&
          Boolean(row.option_b) &&
          Boolean(row.option_c) &&
          Boolean(row.option_d) &&
          ['A', 'B', 'C', 'D'].includes(row.answer)
      )
    ).toBe(true);

    // Confirm zero questions in the bank start with a duplicate [section] prefix
    const duplicatesRemaining = scan.rows.filter((row) => {
      if (!row.section) return false;
      const sec = row.section.trim();
      return row.question.startsWith(`[${sec}]`) || row.question.startsWith(`[ ${sec} ]`);
    });
    expect(duplicatesRemaining).toHaveLength(0);
  });

  it('validates, normalizes, and writes physical book JSON questions into ordered bank folders with twin envelopes', () => {
    expect(getBookExtractionPromptAndTemplate()).toContain('Agricultural Science');

    const rawBookPayload = {
      subject: 'Agricultural Science',
      year: 2021,
      questions: [
        {
          question_number: 1,
          topic: 'Soil Science',
          subtopic: 'Soil Conservation',
          section: 'Answer all questions carefully.',
          question:
            '[Answer all questions carefully.] Which farming practice prevents sheet erosion on a gentle slope?',
          options: {
            A: 'Contour ridging',
            B: 'Bush burning',
            C: 'Clean clearing',
            D: 'Overgrazing',
          },
          answer: 'A',
          explanation: 'Contour ridging slows surface runoff and traps soil.',
        },
        {
          question_number: 2,
          topic: 'Agricultural Economics',
          subtopic: 'Demand Schedule',
          question:
            'Use the demand schedule below to find the quantity demanded at $N20$:\n| Price (N) | Quantity (kg) |\n| 10 | 50 |\n| 20 | 35 |',
          options: {
            A: '50 kg',
            B: '35 kg',
            C: '20 kg',
            D: '15 kg',
          },
          answer: 'B',
        },
      ],
    };

    const validation = validateAndNormalizeBookPayload(rawBookPayload);
    expect(validation.ok).toBe(true);
    expect(validation.validQuestions).toHaveLength(2);
    expect(validation.validQuestions[0].question_id).toBe('AGR-2021-ORIG-Q01');
    // Duplicate [section] prefix stripped automatically
    expect(validation.validQuestions[0].question).toBe(
      'Which farming practice prevents sheet erosion on a gentle slope?'
    );
    // Inline markdown pipe table automatically converted to structured media_payload.table
    expect(validation.validQuestions[1].media_type).toBe('table');
    expect(validation.validQuestions[1].media_payload?.table?.headers).toEqual([
      'Price (N)',
      'Quantity (kg)',
    ]);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sabi-book-import-'));
    try {
      const writeRes = writeBookQuestionsToBank(validation, { rootDir: tmpDir });
      expect(writeRes.totalQuestionsInYear).toBe(2);
      expect(writeRes.addedCount).toBe(2);
      expect(fs.existsSync(writeRes.originalFilePath)).toBe(true);

      const twin1Path = path.join(
        tmpDir,
        'agricultural-science',
        '2021',
        'twin',
        'twin1',
        'questions.json'
      );
      const twin2Path = path.join(
        tmpDir,
        'agricultural-science',
        '2021',
        'twin',
        'twin2',
        'questions.json'
      );
      const twin3Path = path.join(
        tmpDir,
        'agricultural-science',
        '2021',
        'twin',
        'twin3',
        'questions.json'
      );
      expect(fs.existsSync(twin1Path)).toBe(true);
      expect(fs.existsSync(twin2Path)).toBe(true);
      expect(fs.existsSync(twin3Path)).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('serves GET /api/ai/studio/flagged with audit diagnostics and handles POST /api/ai/studio/resolve-flag', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/ai/studio', createContentStudioRouter());

    const flaggedBankRows = [
      {
        id: 'MTH-2020-ORIG-Q05',
        subject: 'Mathematics',
        topic: 'Algebra',
        subtopic: 'Indices',
        year: 2020,
        variant_type: 'original',
        question: 'Simplify 2^3 * 2^4.',
        option_a: '2^7',
        option_b: '2^12',
        option_c: '4^7',
        option_d: '2^1',
        answer: 'A',
        explanation: 'Add indices: 3 + 4 = 7.',
        explanation_short: '2^(3+4) = 2^7.',
        explanation_pidgin: 'Add de power dem together: 3 + 4 na 7, so e be 2^7.',
        status: 'flagged',
        flag_count: 3,
        quarantined_at: '2026-12-03T10:00:00Z',
      },
    ];

    const openReports = [
      {
        id: 'rep-1',
        question_id: 'MTH-2020-ORIG-Q05',
        reason: 'broken_math',
        details: 'Exponents are not formatted in KaTeX',
        status: 'open',
        created_at: '2026-12-03T09:55:00Z',
      },
    ];

    mockFrom.mockImplementation((table: string) => {
      if (table === 'question_bank') {
        const chain: any = {
          select: vi.fn(() => chain),
          gt: vi.fn(() => chain),
          order: vi.fn(() => chain),
          limit: vi.fn(() => chain),
          eq: vi.fn(() => chain),
          maybeSingle: vi.fn(async () => ({ data: flaggedBankRows[0], error: null })),
          update: vi.fn(() => ({
            eq: vi.fn(async () => ({ error: null })),
          })),
          then: (resolve: any, reject: any) =>
            Promise.resolve({ data: flaggedBankRows, error: null }).then(resolve, reject),
        };
        return chain;
      }
      if (table === 'question_reports') {
        const chain: any = {
          select: vi.fn(() => chain),
          in: vi.fn(() => chain),
          order: vi.fn(() => chain),
          update: vi.fn(() => chain),
          eq: vi.fn(() => chain),
          then: (resolve: any, reject: any) =>
            Promise.resolve({ data: openReports, error: null }).then(resolve, reject),
        };
        return chain;
      }
      return {};
    });

    const queueRes = await requestStudioApp(app, 'GET', '/api/ai/studio/flagged?limit=10');
    expect(queueRes.status).toBe(200);
    expect(queueRes.json.totalFlaggedReturned).toBe(1);
    expect(queueRes.json.items[0].id).toBe('MTH-2020-ORIG-Q05');
    expect(queueRes.json.items[0].flag_count).toBe(3);
    expect(queueRes.json.items[0].reports).toHaveLength(1);
    expect(queueRes.json.items[0].audit.reasons).toContain('unformatted_stem_math_needs_katex');

    const resolveRes = await requestStudioApp(app, 'POST', '/api/ai/studio/resolve-flag', {
      questionId: 'MTH-2020-ORIG-Q05',
      action: 'dismiss',
    });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.json.resolved).toBe(true);
    expect(resolveRes.json.status).toBe('published');
    expect(resolveRes.json.reportStatus).toBe('dismissed');
    expect(resolveRes.json.flag_count).toBe(0);
  });
});
