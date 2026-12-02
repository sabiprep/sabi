import http from 'node:http';
import express from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockFrom, mockAuthUser, mockUserRole } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockAuthUser: { current: { id: 'admin-user-1', email: 'admin@sabi.ng' } as any },
  mockUserRole: { current: 'ADMIN' as string },
}));

vi.mock('../lib/supabaseAdmin', () => ({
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

import {
  auditQuestionForMathOrMediaRepair,
  generateThreeTierTwinsForQuestion,
  normalizeMathAndLatex,
  reconcileSolverVerification,
  repairQuestionMathAndMedia,
  sanitizeMediaPayload,
  sanitizeSvgMarkup,
  validateGeneratedTwin,
  type StudioQuestionInput,
  type StructuredJsonRunner,
} from './contentStudio';
import { createContentStudioRouter } from './contentStudioRoutes';

function createCountChain(count: number) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    gt: vi.fn(() => chain),
    then: (resolve: any, reject: any) =>
      Promise.resolve({ count, data: null, error: null }).then(resolve, reject),
  };
  return chain;
}

async function requestStudioApp(app: express.Express, method: 'GET' | 'POST', path: string, body?: unknown) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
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

const SAMPLE_MATH_ORIGINAL: StudioQuestionInput = {
  id: 'math-2024-q1',
  subject: 'Mathematics',
  topic: 'Quadratic Equations',
  subtopic: 'Factorization',
  year: 2024,
  question: 'Solve for x if x^2 - 5x + 6 = 0.',
  options: {
    A: 'x = 2 or 3',
    B: 'x = -2 or -3',
    C: 'x = 1 or 6',
    D: 'x = -1 or 6',
  },
  answer: 'A',
  explanation: 'Factorizing gives (x - 2)(x - 3) = 0, so x = 2 or x = 3.',
  explanation_short: 'Factorize to (x - 2)(x - 3) = 0.',
};

describe('Stage 4 — AI Content Studio (3-Tier Twins, Blind Solver-Verifier & KaTeX/Media Repair)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthUser.current = { id: 'admin-user-1', email: 'admin@sabi.ng' };
    mockUserRole.current = 'ADMIN';
  });

  it('strictly sanitizes SVG diagrams to prevent XSS while preserving valid geometry vectors', () => {
    expect(sanitizeSvgMarkup('<svg><script>alert(1)</script><circle r="10"/></svg>')).toBeNull();
    expect(sanitizeSvgMarkup('<svg onload="alert(1)"><line x1="0" y1="0" x2="10" y2="10"/></svg>')).toBeNull();
    expect(sanitizeSvgMarkup('<svg><foreignObject><div>hack</div></foreignObject></svg>')).toBeNull();

    const safeSvg = sanitizeSvgMarkup('<svg><polygon points="20,180 200,40 340,180" stroke="#260559" fill="none"/></svg>');
    expect(safeSvg).not.toBeNull();
    expect(safeSvg).toContain('viewBox="0 0 400 240"');
    expect(safeSvg).toContain('<polygon');

    const media = sanitizeMediaPayload('table', {
      table: {
        caption: 'Score Frequency',
        headers: ['Score', 'Frequency'],
        rows: [['2', '5'], ['4', '8']],
      },
    });
    expect(media.mediaType).toBe('table');
    expect(media.mediaPayload?.table?.rows.length).toBe(2);
  });

  it('detects raw HTML entities, unformatted STEM math, unbalanced KaTeX, and missing diagrams', () => {
    expect(normalizeMathAndLatex('Find 3 &times; &pi; &le; 10')).toBe('Find 3 × π ≤ 10');

    const audit = auditQuestionForMathOrMediaRepair(SAMPLE_MATH_ORIGINAL);
    expect(audit.needsRepair).toBe(true);
    expect(audit.reasons).toContain('unformatted_stem_math_needs_katex');
    expect(audit.reasons).toContain('missing_pidgin_explanation');

    const diagramAudit = auditQuestionForMathOrMediaRepair({
      ...SAMPLE_MATH_ORIGINAL,
      question: 'From the diagram above, calculate angle $x$.',
      explanation_pidgin: 'We calculate the angle from the triangle sum.',
    });
    expect(diagramAudit.reasons).toContain('missing_required_diagram_or_table');
  });

  it('rejects duplicate twins identical to the parent original or with duplicate options', () => {
    const identical = validateGeneratedTwin(
      {
        variant: 'twin1',
        question: SAMPLE_MATH_ORIGINAL.question,
        options: SAMPLE_MATH_ORIGINAL.options,
        answer: 'A',
        explanation: 'Factorize (x-2)(x-3)=0 to obtain roots 2 and 3.',
        explanation_short: 'Roots are 2 and 3.',
        explanation_pidgin: 'When you factorize am, x na 2 or 3.',
      },
      SAMPLE_MATH_ORIGINAL,
      'twin1'
    );
    expect(identical.ok).toBe(false);

    const dupOptions = validateGeneratedTwin(
      {
        variant: 'twin1',
        question: 'Solve $x^2 - 3x + 2 = 0$.',
        options: { A: '$1$ or $2$', B: '$1$ or $2$', C: '$-1$ or $2$', D: '$0$ or $2$' },
        answer: 'A',
        explanation: 'Factorizing gives $(x-1)(x-2)=0$, so $x=1$ or $x=2$.',
        explanation_short: 'Roots are 1 and 2.',
        explanation_pidgin: 'Factorize am so you go get 1 or 2.',
      },
      SAMPLE_MATH_ORIGINAL,
      'twin1'
    );
    expect(dupOptions.ok).toBe(false);
  });

  it('generates 3-tier twins and quarantines any draft whose independent blind solver disagrees', async () => {
    let callCount = 0;
    const mockRunner: StructuredJsonRunner = async <T>() => {
      callCount += 1;
      if (callCount === 1) {
        return {
          model: 'gemini-4-hydrogen',
          data: {
            twins: [
              {
                variant: 'twin1',
                question: 'Solve for $x$ if $x^2 - 3x + 2 = 0$.',
                option_a: '$x = 1$ or $2$',
                option_b: '$x = -1$ or $-2$',
                option_c: '$x = 2$ or $3$',
                option_d: '$x = 0$ or $3$',
                answer: 'A',
                explanation: 'Factorizing $x^2 - 3x + 2 = (x - 1)(x - 2) = 0$ gives $x = 1$ or $x = 2$.',
                explanation_short: 'Factorize to $(x - 1)(x - 2) = 0$.',
                explanation_pidgin: 'Just factorize am to $(x - 1)(x - 2) = 0$, so $x$ na $1$ or $2$.',
              },
              {
                variant: 'twin2',
                question: 'Solve for $x$ if $x^2 - 7x + 12 = 0$.',
                option_a: '$x = 2$ or $6$',
                option_b: '$x = 3$ or $4$',
                option_c: '$x = -3$ or $-4$',
                option_d: '$x = 1$ or $12$',
                answer: 'B',
                explanation: 'Factorizing $x^2 - 7x + 12 = (x - 3)(x - 4) = 0$ yields $x = 3$ or $4$.',
                explanation_short: 'Factorize to $(x - 3)(x - 4) = 0$.',
                explanation_pidgin: 'Two numbers wey multiply give 12 and add give -7 na -3 and -4, so $x = 3$ or $4$.',
              },
              {
                variant: 'twin3',
                question: 'Find the sum of the roots of $2x^2 - 10x + 12 = 0$.',
                option_a: '$3$',
                option_b: '$5$',
                option_c: '$6$',
                option_d: '$10$',
                answer: 'C', // Deliberate wrong answer key to test quarantine!
                explanation: 'Wrongly claims sum of roots is 6.',
                explanation_short: 'Claims 6.',
                explanation_pidgin: 'Dis one get mistake for answer key.',
              },
            ],
          } as T,
        };
      }
      // Blind solver calls (2 = twin1, 3 = twin2, 4 = twin3)
      if (callCount === 2) {
        return {
          model: 'gemini-4-hydrogen',
          data: { solved_answer: 'A', confidence: 0.98, step_by_step: '(x-1)(x-2)=0 -> 1 or 2', is_ambiguous: false } as T,
        };
      }
      if (callCount === 3) {
        return {
          model: 'gemini-4-hydrogen',
          data: { solved_answer: 'B', confidence: 0.96, step_by_step: '(x-3)(x-4)=0 -> 3 or 4', is_ambiguous: false } as T,
        };
      }
      // Blind solver correctly solves twin3 as B (sum = -(-10)/2 = 5), catching draft's bad key C!
      return {
        model: 'gemini-4-hydrogen',
        data: { solved_answer: 'B', confidence: 0.99, step_by_step: 'Sum of roots = -b/a = 10/2 = 5 -> B', is_ambiguous: false } as T,
      };
    };

    const result = await generateThreeTierTwinsForQuestion(SAMPLE_MATH_ORIGINAL, {
      runner: mockRunner,
    });

    expect(result.verifiedTwins).toHaveLength(2);
    expect(result.verifiedTwins.map((t) => `${t.variant}:${t.difficulty}`)).toEqual([
      'twin1:easy',
      'twin2:medium',
    ]);
    expect(result.verifiedTwins.every((t) => t.verified_by === 'ai_solver_verified')).toBe(true);
    expect(result.verifiedTwins.every((t) => t.parent_question_id === SAMPLE_MATH_ORIGINAL.id)).toBe(true);

    expect(result.rejectedTwins).toHaveLength(1);
    expect(result.rejectedTwins[0].variant).toBe('twin3');
    expect(result.rejectedTwins[0].reason).toContain('Answer key mismatch');
  });

  it('repairs raw math to KaTeX and blind-verifies answer preservation', async () => {
    let call = 0;
    const mockRunner: StructuredJsonRunner = async <T>() => {
      call += 1;
      if (call === 1) {
        return {
          model: 'gemini-4-hydrogen',
          data: {
            question: 'Solve for $x$ if $x^2 - 5x + 6 = 0$.',
            option_a: '$x = 2$ or $3$',
            option_b: '$x = -2$ or $-3$',
            option_c: '$x = 1$ or $6$',
            option_d: '$x = -1$ or $6$',
            explanation: 'Factorizing gives $(x - 2)(x - 3) = 0$, hence $x = 2$ or $3$.',
            explanation_short: 'Factorize to $(x - 2)(x - 3) = 0$.',
            explanation_pidgin: 'Factorize am as $(x - 2)(x - 3) = 0$, so $x$ na $2$ or $3$.',
            media_type: 'none',
            repair_summary: 'Wrapped quadratic equation and roots in KaTeX and added Pidgin explanation.',
          } as T,
        };
      }
      return {
        model: 'gemini-4-hydrogen',
        data: { solved_answer: 'A', confidence: 0.99, step_by_step: '(x-2)(x-3)=0 -> A', is_ambiguous: false } as T,
      };
    };

    const res = await repairQuestionMathAndMedia(SAMPLE_MATH_ORIGINAL, { runner: mockRunner });
    expect(res.solverVerified).toBe(true);
    expect(res.repaired.question).toContain('$x^2 - 5x + 6 = 0$');
    expect(res.changedFields).toContain('question');
    expect(res.changedFields).toContain('explanation_pidgin');

    // Also test direct reconciliation failure on ambiguity
    const badReconcile = reconcileSolverVerification(
      {
        variant: 'twin1',
        difficulty: 'easy',
        question: 'Test',
        options: { A: '1', B: '2', C: '3', D: '4' },
        answer: 'A',
        explanation: 'Test explanation text here.',
        explanation_short: 'Short.',
        explanation_pidgin: 'Pidgin explanation here.',
      },
      { solvedAnswer: 'A', confidence: 0.95, stepByStep: 'Unclear', isAmbiguous: true, ambiguityReason: 'Missing diagram' }
    );
    expect(badReconcile.verified).toBe(false);
  });

  it('enforces RBAC on /api/ai/studio routes (401 unauthenticated, 403 student, 200 admin status)', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/ai/studio', createContentStudioRouter());

    // 1. Unauthenticated -> 401
    mockAuthUser.current = null;
    const unauth = await requestStudioApp(app, 'GET', '/api/ai/studio/status');
    expect(unauth.status).toBe(401);

    // 2. Authenticated STUDENT -> 403
    mockAuthUser.current = { id: 'student-1', email: 'student@sabi.ng' };
    mockUserRole.current = 'STUDENT';
    const forbidden = await requestStudioApp(app, 'GET', '/api/ai/studio/status');
    expect(forbidden.status).toBe(403);

    // 3. Authenticated ADMIN -> 200 without leaking API key
    mockUserRole.current = 'ADMIN';
    mockFrom.mockImplementation(() => createCountChain(10));
    const okRes = await requestStudioApp(app, 'GET', '/api/ai/studio/status');
    expect(okRes.status).toBe(200);
    expect(typeof okRes.json.geminiConfigured).toBe('boolean');
    expect(okRes.json.model).toBeTruthy();
    expect(JSON.stringify(okRes.json)).not.toContain('AIza');
  });
});
