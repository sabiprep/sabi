import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import catalog from '../data/question-bank/catalog.json';
import {
  CATALOG_SUBJECT_METADATA,
  SUBJECT_QUESTION_PACK_LOADERS,
} from '../data/question-bank/subjectLoaders';
import {
  getClientSeedQuestions,
  preloadQuestionBankSubjects,
} from '../data/clientQuestionBank';
import { CURATED_STARTER_QUESTIONS } from '../data/curatedStarterQuestions';
import {
  ALL_JAMB_SUBJECTS,
  BANK_BACKED_JAMB_SUBJECTS,
  buildCbtMockDeck,
  getAllNormalizedQuestions,
  getAvailableCbtYearsForSubjects,
  getCbtAvailabilityReport,
} from './cbtAndCustomEngine';
import { resolvePublicQuestionByIdAsync } from './questionSnapshotStore';
import {
  buildSupabaseRowsFromFolders,
  normalizeSupabaseProjectUrl,
} from '../../scripts/sync-question-bank-supabase';
import {
  auditQuestionForMathOrMediaRepair,
  generateThreeTierTwinsForQuestion,
  normalizeMathAndLatex,
} from '../../server/ai/contentStudio';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Stage E — 14-Subject Question Bank, 23-Subject JAMB Coverage & Lazy Bundle Split', () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', {
      localStorage: storage,
      location: { origin: 'https://sabi.example.ng' },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('covers all 23 official JAMB subjects in starters and all 14 bank-backed subjects in catalog & lazy loaders', () => {
    expect(ALL_JAMB_SUBJECTS).toHaveLength(23);
    expect(BANK_BACKED_JAMB_SUBJECTS).toHaveLength(14);
    expect(catalog.total_subjects).toBe(14);
    expect(CATALOG_SUBJECT_METADATA).toHaveLength(14);
    expect(Object.keys(SUBJECT_QUESTION_PACK_LOADERS)).toHaveLength(14);

    const catalogNames = new Set(catalog.subjects.map((s) => s.subject));
    const starterNames = new Set(CURATED_STARTER_QUESTIONS.map((q) => q.subjectCanonical));

    for (const subject of BANK_BACKED_JAMB_SUBJECTS) {
      expect(catalogNames.has(subject)).toBe(true);
    }
    for (const subject of ALL_JAMB_SUBJECTS) {
      expect(starterNames.has(subject)).toBe(true);
    }

    expect(catalogNames.has('Agricultural Science')).toBe(true);
    expect(catalogNames.has('Islamic Religious Studies')).toBe(true);
  });

  it('has minimal malformed items, zero raw HTML tags/entities, and zero unbalanced KaTeX delimiters across the bank', () => {
    const scan = buildSupabaseRowsFromFolders();
    expect(scan.stats.skippedMalformedCount).toBeLessThanOrEqual(13);
    expect(scan.stats.needsMediaCount).toBeLessThanOrEqual(9);
    expect(scan.rows.length).toBeGreaterThanOrEqual(11000);
    expect(scan.rows.some((r) => r.subject === 'Mathematics' && r.year >= 2024)).toBe(true);
    expect(scan.rows.some((r) => r.subject === 'Chemistry' && r.year >= 2024)).toBe(true);
    expect(scan.rows.some((r) => r.subject === 'Biology' && r.year <= 2003)).toBe(true);
    expect(scan.rows.some((r) => r.subject === 'Economics' && r.year >= 2024)).toBe(true);
    expect(scan.rows.some((r) => r.subject === 'Financial Accounting' && r.year <= 1997)).toBe(true);
    expect(scan.rows.some((r) => r.subject === 'Commerce' && r.year <= 2000)).toBe(true);
    expect(scan.rows.some((r) => r.subject === 'Government' && r.year >= 2024)).toBe(true);
    expect(scan.rows.some((r) => r.subject === 'Literature-in-English' && r.year <= 2008)).toBe(true);
    expect(scan.rows.some((r) => r.subject === 'Christian Religious Studies' && r.year <= 2009)).toBe(true);
    expect(scan.rows.some((r) => r.subject === 'Geography' && r.year <= 2016)).toBe(true);

    for (const row of scan.rows) {
      const audit = auditQuestionForMathOrMediaRepair({
        id: row.id,
        subject: row.subject,
        topic: row.topic,
        subtopic: row.subtopic,
        year: row.year,
        section: row.section,
        passage_group_id: row.passage_group_id,
        image_url: row.image_url,
        media_type: row.media_type,
        media_payload: row.media_payload,
        question: row.question,
        options: {
          A: row.option_a,
          B: row.option_b,
          C: row.option_c,
          D: row.option_d,
        },
        answer: row.answer,
        explanation: row.explanation,
        explanation_short: row.explanation_short,
        explanation_pidgin: row.explanation_pidgin,
      });

      expect(audit.reasons).not.toContain('contains_raw_html_tags');
      expect(audit.reasons).not.toContain('contains_raw_html_entities');
      expect(audit.reasons).not.toContain('unbalanced_katex_delimiters');
    }
  });

  it('repairs ALOC HTML tag typos deterministically and avoids flagging literal USD currency as broken KaTeX', () => {
    const dirty = '10sup>-4</sup> <i>cutthroat</i> competition costs <sp>2</sup> &times; <u>bond</a>';
    const cleaned = normalizeMathAndLatex(dirty);
    expect(cleaned).not.toContain('<');
    expect(cleaned).not.toContain('>');
    expect(cleaned).toContain('*cutthroat*');
    expect(cleaned).toContain('×');

    const currencyAudit = auditQuestionForMathOrMediaRepair({
      id: 'ENG-CURR-TEST',
      subject: 'English Language',
      question: 'She won $30,000 in the national innovation grant last month.',
      options: { A: 'won', B: 'lost', C: 'spent', D: 'saved' },
      answer: 'A',
      explanation_pidgin: 'She collect $30,000 prize money cleanly for the competition.',
    });
    expect(currencyAudit.reasons).not.toContain('unbalanced_katex_delimiters');
  });

  it('starts lightweight in browser, lists all catalog CBT years upfront, and lazily hydrates requested subject packs', async () => {
    // Before hydration, synchronous client bank is tiny (< 120 starter items), NOT 2,500+
    const initialCount = getClientSeedQuestions().length;
    expect(initialCount).toBeLessThan(150);

    // CBT years for Agric & Maths are available immediately from lightweight catalog metadata
    const yearsBefore = getAvailableCbtYearsForSubjects([
      'English Language',
      'Mathematics',
      'Agricultural Science',
      'Biology',
    ]);
    expect(yearsBefore.some((y) => y.year === 2020 && y.matchedSubjects.includes('Agricultural Science'))).toBe(true);
    expect(yearsBefore.some((y) => y.year === 2023 && y.matchedSubjects.includes('Mathematics'))).toBe(true);
    expect(yearsBefore.some((y) => y.year >= 2024 && y.matchedSubjects.includes('Mathematics'))).toBe(true);

    // Hydrate English Language, Agricultural Science, Islamic Religious Studies, and Chemistry on demand
    await preloadQuestionBankSubjects([
      'English Language',
      'Agricultural Science',
      'Islamic Religious Studies',
      'Chemistry',
    ]);

    const afterQuestions = getAllNormalizedQuestions();
    expect(afterQuestions.some((q) => q.id === 'AGR-2020-ORIG-Q01')).toBe(true);
    expect(afterQuestions.some((q) => q.id === 'IRS-2020-ORIG-Q01')).toBe(true);
    expect(afterQuestions.some((q) => q.subjectCanonical === 'Chemistry' && q.year === 2020)).toBe(true);

    // Build CBT mock using newly hydrated subjects (no duplicate cloning for 5Q Agric/IRS packs)
    const mockDeck = buildCbtMockDeck(
      ['English Language', 'Agricultural Science', 'Islamic Religious Studies', 'Chemistry'],
      'quick_40'
    );
    expect(mockDeck).toHaveLength(30);
    expect(new Set(mockDeck.map((q) => q.id.replace(/-cbt-\d+$/, ''))).size).toBe(30);
    expect(mockDeck.some((q) => q.subjectCanonical === 'Agricultural Science')).toBe(true);
    expect(mockDeck.some((q) => q.subjectCanonical === 'Islamic Religious Studies')).toBe(true);

    // Public question share link resolver also lazily loads a single subject pack if needed
    const sharedGeo = await resolvePublicQuestionByIdAsync('GEO-2020-ORIG-Q01');
    expect(sharedGeo).not.toBeNull();
    expect(sharedGeo?.subjectCanonical).toBe('Geography');
  });

  it('shows truthful 2000-2026 CBT year coverage (4/4, 3/4, 2/4, 1/4), matches published counts, and blocks starter cache pollution', async () => {
    // 1. Every subject-year playable count in CATALOG_SUBJECT_METADATA matches published original rows 100%
    const scan = buildSupabaseRowsFromFolders();
    const publishedBySlugYear = new Map<string, number>();
    for (const row of scan.rows) {
      if (row.variant_type !== 'original' || row.status !== 'published') continue;
      const key = `${row.subject_slug}::${row.year}`;
      publishedBySlugYear.set(key, (publishedBySlugYear.get(key) || 0) + 1);
    }
    for (const meta of CATALOG_SUBJECT_METADATA) {
      for (const yr of meta.years) {
        expect(yr.originalQuestions).toBe(
          publishedBySlugYear.get(`${meta.subjectSlug}::${yr.year}`) || 0
        );
      }
    }

    // 2. Cached seed/starter questions in localStorage must NOT fabricate CBT paper years (e.g. Biology 2020)
    localStorage.setItem(
      'sabi_question_bank_cache_v1',
      JSON.stringify([
        {
          id: 'BIO-E-1',
          subjectCanonical: 'Biology',
          subjectLabel: 'Biology',
          topicLabel: 'Ecology',
          year: 2020,
          variant: 'original',
          source: 'seed',
          question: 'Starter biology question',
          options: { A: 'One', B: 'Two', C: 'Three', D: 'Four' },
          answer: 'A',
          explanationShort: 'Starter',
          explanationFull: 'Starter',
          explanationPidgin: 'Starter',
        },
      ])
    );

    const stemCombo = ['English Language', 'Mathematics', 'Physics', 'Chemistry'];
    const stemYears = getAvailableCbtYearsForSubjects(stemCombo);
    expect(stemYears.map((y) => y.year)).toEqual(
      expect.arrayContaining([2000, 2001, 2002, 2003, 2004, 2010, 2011, 2022, 2023, 2024, 2025, 2026])
    );
    expect(stemYears).toHaveLength(27);
    expect(stemYears.find((y) => y.year === 2026)?.matchedSubjectsCount).toBe(3);
    expect(stemYears.find((y) => y.year === 2022)?.matchedSubjectsCount).toBe(4);
    expect(stemYears.find((y) => y.year === 2003)?.matchedSubjectsCount).toBe(3);
    expect(stemYears.find((y) => y.year === 2000)?.matchedSubjectsCount).toBe(2);

    const bioCombo = ['English Language', 'Mathematics', 'Biology', 'Chemistry'];
    const bioYears = getAvailableCbtYearsForSubjects(bioCombo);
    // 2020 has English, Math, Chemistry (3/4) — Biology starter 2020 MUST NOT inflate it to 4/4
    expect(bioYears.find((y) => y.year === 2020)?.matchedSubjectsCount).toBe(3);
    expect(bioYears.find((y) => y.year === 2020)?.matchedSubjects).not.toContain('Biology');

    const acctYears = getAvailableCbtYearsForSubjects([
      'English Language',
      'Mathematics',
      'Economics',
      'Financial Accounting',
    ]);
    expect(acctYears.find((y) => y.year === 1997)?.matchedSubjectsCount).toBe(1);

    // 3. Hydrated CBT decks for partial years (2000 & 2026) contain ONLY exact-year authentic playable originals
    await preloadQuestionBankSubjects(stemCombo);
    const report2000 = getCbtAvailabilityReport(stemCombo, 'full_180', 'year', 2000);
    expect(report2000.matchedSubjectsCount).toBe(2);
    // 37 raw items in Math 2000, deduplicated to 36 unique questions (Q32 & Q34 are upstream ALOC duplicates)
    expect(report2000.perSubject.find((s) => s.subjectCanonical === 'Mathematics')?.availableCount).toBe(36);
    expect(report2000.perSubject.find((s) => s.subjectCanonical === 'Physics')?.hasDirectPaper).toBe(false);

    const deck2000 = buildCbtMockDeck(stemCombo, 'quick_40', { source: 'year', year: 2000 });
    expect(deck2000).toHaveLength(20);
    expect(deck2000.every((q) => q.year === 2000 && (q.variant || 'original') === 'original')).toBe(true);

    const deck2026 = buildCbtMockDeck(stemCombo, 'quick_40', { source: 'year', year: 2026 });
    expect(deck2026).toHaveLength(30);
    expect(deck2026.every((q) => q.year === 2026 && (q.variant || 'original') === 'original')).toBe(true);

    // 4. Screen13 CBT Hub renders all chronological years without `.slice(0, 12)`
    const screen13Src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/Screen13CbtHubWonderland.tsx'),
      'utf8'
    );
    expect(screen13Src).not.toContain('availableYears.slice(0, 12)');
    expect(screen13Src).toContain('chronologicalYears.map');
  });

  it('enforces blind-solver agreement when generating three-tier AI twins', async () => {
    let callIdx = 0;
    const mockRunner = vi.fn(async () => {
      callIdx += 1;
      // Call 1: Twin draft batch
      if (callIdx === 1) {
        return {
          model: 'gemini-4-hydrogen',
          data: {
            twins: [
              {
                variant: 'twin1',
                question: 'Calculate the pH of a $0.01\\text{ M}$ solution of $HCl$.',
                option_a: '1',
                option_b: '2',
                option_c: '3',
                option_d: '4',
                answer: 'B',
                explanation: 'Since $0.01 = 10^{-2}$, $\\text{pH} = -\\log(10^{-2}) = 2$.',
                explanation_short: 'Complete dissociation gives $\\text{pH} = 2$.',
                explanation_pidgin: 'Because $0.01$ na $10^{-2}$, de pH na 2 sharp!',
              },
              {
                variant: 'twin2',
                question: 'Calculate the pH of a $0.0001\\text{ M}$ solution of nitric acid $HNO_3$.',
                option_a: '4',
                option_b: '2',
                option_c: '3',
                option_d: '1',
                answer: 'A',
                explanation: 'Complete dissociation yields $[H^+] = 10^{-4}$, so $\\text{pH} = 4$.',
                explanation_short: 'Complete dissociation gives $\\text{pH} = 4$.',
                explanation_pidgin: 'Concentration be $10^{-4}$, so de pH value na 4 correct.',
              },
              {
                variant: 'twin3',
                question: 'A solution of $H_2SO_4$ has molarity $0.005\\text{ M}$. Find its pH.',
                option_a: '1',
                option_b: '2',
                option_c: '3',
                option_d: '4',
                answer: 'B',
                explanation: 'Diprotic $H_2SO_4$ yields $[H^+] = 2 \\times 0.005 = 0.01 = 10^{-2}$, $\\text{pH} = 2$.',
                explanation_short: 'Doubling $0.005\\text{ M}$ gives $[H^+] = 0.01\\text{ M}$, $\\text{pH} = 2$.',
                explanation_pidgin: 'Sulfuric acid get 2 hydrogen ions, so $2 \\times 0.005 = 0.01$. pH na 2.',
              },
            ],
          },
        };
      }
      // Call 2 (twin1 solver agrees: B), Call 3 (twin2 solver mismatches: B -> rejected!), Call 4 (twin3 solver agrees: B)
      const solverAnswers = ['B', 'B', 'B'];
      const solved = solverAnswers[callIdx - 2] || 'B';
      return {
        model: 'gemini-4-hydrogen',
        data: {
          solved_answer: solved,
          confidence: 0.96,
          step_by_step: 'Verified mathematically from first principles.',
          is_ambiguous: false,
        },
      };
    }) as any;

    const result = await generateThreeTierTwinsForQuestion(
      {
        id: 'CHM-2022-ORIG-Q05',
        subject: 'Chemistry',
        topic: 'Acids, Bases & Salts',
        subtopic: 'pH scale',
        year: 2022,
        question: 'Calculate the pH of a $0.001\\text{ M}$ solution of $HCl$.',
        options: { A: '1', B: '2', C: '3', D: '4' },
        answer: 'C',
      },
      { runner: mockRunner }
    );

    expect(result.verifiedTwins).toHaveLength(2);
    expect(result.verifiedTwins.map((t) => t.variant)).toEqual(['twin1', 'twin3']);
    expect(result.rejectedTwins).toHaveLength(1);
    expect(result.rejectedTwins[0].variant).toBe('twin2');
    expect(result.rejectedTwins[0].reason).toContain('mismatch');
  });

  it('normalizes SUPABASE_URL inputs so /rest/v1 or dashboard URLs do not trigger Invalid path specified in request URL', () => {
    expect(normalizeSupabaseProjectUrl('https://dnrzixaasphxiswjyglj.supabase.co')).toBe(
      'https://dnrzixaasphxiswjyglj.supabase.co'
    );
    expect(normalizeSupabaseProjectUrl('https://dnrzixaasphxiswjyglj.supabase.co/rest/v1/')).toBe(
      'https://dnrzixaasphxiswjyglj.supabase.co'
    );
    expect(normalizeSupabaseProjectUrl('"https://dnrzixaasphxiswjyglj.supabase.co/auth/v1"')).toBe(
      'https://dnrzixaasphxiswjyglj.supabase.co'
    );
    expect(
      normalizeSupabaseProjectUrl('https://supabase.com/dashboard/project/dnrzixaasphxiswjyglj/settings/api')
    ).toBe('https://dnrzixaasphxiswjyglj.supabase.co');
  });
});

