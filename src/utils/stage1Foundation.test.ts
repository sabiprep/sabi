import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import catalog from '../data/question-bank/catalog.json';
import { CATALOG_SUBJECT_METADATA } from '../data/question-bank/subjectLoaders';
import {
  getClientSeedQuestions,
  preloadQuestionBankSubjects,
} from '../data/clientQuestionBank';
import { getAllNormalizedQuestions, getQuestionsForSubject } from './cbtAndCustomEngine';
import { normalizeAlocMathAndMarkup } from './mathNormalization';
import {
  inferQuestionTopicFromContent,
  resolveCanonicalTopic,
  topicsMatch,
} from './topicAliasMapper';
import {
  buildFallbackProfileFromUser,
  canBootWithOptimisticProfile,
} from '../context/AuthContext';
import { navigateSpaRoute } from './capacitorBridge';
import {
  buildSmartPracticeDeck,
  buildSmartPracticeSessionSignature,
  clearActiveSmartPracticeSession,
  flushActiveSmartPracticeSession,
  loadActiveSmartPracticeSession,
  saveActiveSmartPracticeSession,
} from './smartPracticeSession';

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

describe('Stage 1 — Data Authenticity, Topic Aliases, KaTeX Repair & Android Startup Stability', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const storage = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', {
      localStorage: storage,
      location: { origin: 'https://sabi.example.ng', pathname: '/home', search: '' },
      history: { pushState: vi.fn() },
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
    });
    clearActiveSmartPracticeSession();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps expanded catalog metadata, original past-question pools, and curated twin2 separation structurally valid', async () => {
    expect(catalog.total_subjects).toBeGreaterThanOrEqual(14);
    expect(catalog.total_original_questions).toBeGreaterThanOrEqual(11000);
    const summedCatalog = catalog.subjects.reduce(
      (sum, s) => sum + (s.total_original_questions || 0),
      0
    );
    expect(summedCatalog).toBe(catalog.total_original_questions);

    const mathCatalog = catalog.subjects.find((s) => s.subject_slug === 'mathematics');
    const mathMeta = CATALOG_SUBJECT_METADATA.find((s) => s.subjectSlug === 'mathematics');
    expect(mathCatalog?.total_original_questions).toBeGreaterThan(500);
    expect(mathMeta?.years.length).toBe(mathCatalog?.total_years);
    expect(mathMeta?.years.some((y) => y.year === 2023)).toBe(true);

    // Curated SABI-* starters are separated into twin2, never original
    const starterCurated = getClientSeedQuestions().filter((q) => q.id.startsWith('SABI-'));
    expect(starterCurated.length).toBeGreaterThan(0);
    expect(starterCurated.every((q) => q.variant === 'twin2')).toBe(true);

    // Once Mathematics pack hydrates, original_past_years returns ONLY real structured past questions
    await preloadQuestionBankSubjects(['Mathematics']);
    const mathOrig = getQuestionsForSubject('Mathematics', 20, { sourcePool: 'original_past_years' });
    expect(mathOrig).toHaveLength(20);
    expect(
      mathOrig.every((q) => (q.variant || 'original') === 'original' && !q.id.startsWith('SABI-'))
    ).toBe(true);
  });

  it('normalizes 2013–2023 mathematics bank stems cleanly without OCR bracket artifacts', () => {
    const q2023 = JSON.parse(
      fs.readFileSync(
        path.resolve(process.cwd(), 'src/data/question-bank/mathematics/2023/original/questions.json'),
        'utf8'
      )
    );
    const itemQ02 = q2023.questions.find((q: any) => q.question_id === 'MTH-2023-ORIG-Q02');
    expect(itemQ02).toBeTruthy();
    const normQ02 = normalizeAlocMathAndMarkup(itemQ02.question);
    expect(normQ02).not.toContain('〖');
    expect(normQ02).not.toContain('〗');

    const q2013 = JSON.parse(
      fs.readFileSync(
        path.resolve(process.cwd(), 'src/data/question-bank/mathematics/2013/original/questions.json'),
        'utf8'
      )
    );
    const itemQ05 = q2013.questions.find((q: any) => q.question_id === 'MTH-2013-ORIG-Q05');
    expect(itemQ05).toBeTruthy();
    const normQ05 = normalizeAlocMathAndMarkup(itemQ05.question);
    expect(normQ05).not.toContain('〖');
    expect(normQ05).not.toContain('〗');
  });

  it('normalizes mixed KaTeX, double-escaped LaTeX, plain exponents, compound units, log bases, and chemical formulas', () => {
    const mixed = normalizeAlocMathAndMarkup(
      'Mixed: $x^2 + 1$ and \\frac{3}{4} plus H2SO4 in 50 mol/dm3 at 9.8 m/s2'
    );
    expect(mixed).toContain('$x^2 + 1$');
    expect(mixed).toContain('$\\frac{3}{4}$');
    expect(mixed).toContain('\\mathrm{H_{2}SO_{4}}');
    expect(mixed).toContain('\\text{mol/dm}^{3}');
    expect(mixed).toContain('\\text{m/s}^{2}');

    const doubleEsc = normalizeAlocMathAndMarkup('She sells \\\\(\\\\frac{2}{3}\\\\) of her share');
    expect(doubleEsc).toContain('$\\frac{2}{3}$');

    const expAndLog = normalizeAlocMathAndMarkup('Solve 1.5^x = a^m and log_b(x) + log_(3)18');
    expect(expAndLog).toContain('$1.5^{x}$');
    expect(expAndLog).toContain('$a^{m}$');
    expect(expAndLog).toContain('$\\log_{b}(x)$');
    expect(expAndLog).toContain('$\\log_{3}$');

    const hydrocarbon = normalizeAlocMathAndMarkup('Alkanes follow CₙH₂ₙ₊₂ and G = 6.7 × 10⁻¹¹ Nm²/kg²');
    expect(hydrocarbon).toContain('$10^{-11}$');
    expect(hydrocarbon).toContain('$C_{n}H_{2n+2}$');
  });

  it('maps UI syllabus topics and short bank/ALOC labels via the Canonical Topic Alias Mapper', () => {
    expect(resolveCanonicalTopic('Mathematics', 'Logarithms')).toBe('Laws of Logarithms');
    expect(resolveCanonicalTopic('Chemistry', 'Stoichiometry')).toBe('Stoichiometry & Mole Concept');
    expect(topicsMatch('Physics', 'Kinematics', 'Projectile Motion & Vectors')).toBe(true);
    expect(topicsMatch('Chemistry', 'Stoichiometry', 'Stoichiometry & Mole Concept')).toBe(true);
    expect(
      inferQuestionTopicFromContent(
        'Mathematics',
        'Find dy/dx if y = 3x^2 + 2x - 1',
        'Core Syllabus'
      )
    ).toBe('Differentiation & Integration');
  });

  it('wraps question renders on Screen4, Screen7c, and Screen21 properly without raw option text hacks', () => {
    const screen4 = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/Screen4OnboardingWonderland.tsx'),
      'utf8'
    );
    const screen7c = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/Screen7cSubjectRatingsWonderland.tsx'),
      'utf8'
    );
    const screen21 = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/Screen21MistakesVaultWonderland.tsx'),
      'utf8'
    );

    expect(screen4).toContain('<MathText text={question.question} />');
    expect(screen7c).toContain('<MathText text={m.question} />');
    expect(screen21).toContain('<QuestionStemView');
    expect(screen21).toContain('question={snap.question}');
    expect(screen21).not.toContain('<QuestionOptionText text={snap.question}');
  });

  it('supports optimistic cached boot, SPA deep-link routing, and debounced Smart Practice session persistence', () => {
    const userId = 'user-fast-boot-1';
    localStorage.setItem('sabi_active_user_id', userId);
    localStorage.setItem('sabi_user_signed_in', 'true');
    localStorage.setItem('sabi_onboarding_completed', 'true');
    localStorage.setItem('sabi_user_name', 'Chinedu');
    localStorage.setItem(
      'sabi_onboarding_v3_answers',
      JSON.stringify({ chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'] })
    );

    expect(canBootWithOptimisticProfile(userId)).toBe(true);
    const optimistic = buildFallbackProfileFromUser({
      id: userId,
      email: 'chinedu@sabi.ng',
      app_metadata: { provider: 'email' },
      user_metadata: {},
    } as any);
    expect(optimistic.onboarding_completed).toBe(true);
    expect(optimistic.full_name).toBe('Chinedu');
    expect(optimistic.registered_subjects).toEqual([
      'English Language',
      'Mathematics',
      'Physics',
      'Chemistry',
    ]);

    expect(navigateSpaRoute('/q/CHM-2020-ORIG-Q01')).toBe(true);
    expect(window.history.pushState).toHaveBeenCalledWith({}, '', '/q/CHM-2020-ORIG-Q01');

    const subjects = ['English Language', 'Chemistry'];
    const deck = buildSmartPracticeDeck('Chemistry', subjects, {
      scope: 'single',
      selectedSubjects: subjects,
    });
    const sig = buildSmartPracticeSessionSignature({
      scope: 'single',
      mode: 'standard',
      focusSubject: 'Chemistry',
      selectedSubjects: subjects,
    });

    const setSpy = vi.spyOn(localStorage, 'setItem');
    saveActiveSmartPracticeSession({
      version: 1,
      sessionSignature: sig,
      pace: 'guided',
      scope: 'single',
      mode: 'standard',
      focusSubject: 'Chemistry',
      selectedSubjects: subjects,
      sessionStartMs: Date.now(),
      currentIndex: 0,
      frontierIndex: 0,
      deck,
      records: [],
      hintsByQuestionId: {},
      diagnosesByQuestionId: {},
      currentStreak: 0,
      bestStreak: 0,
      sessionXp: 0,
      adaptiveTier: 'twin1',
      usePidgin: false,
      updatedAt: Date.now(),
    });

    // Immediate RAM read succeeds while disk write stays debounced
    expect(setSpy).not.toHaveBeenCalled();
    expect(loadActiveSmartPracticeSession(sig)?.focusSubject).toBe('Chemistry');

    // Advancing timer or calling explicit flush commits to localStorage
    flushActiveSmartPracticeSession();
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(getAllNormalizedQuestions().length).toBeGreaterThan(50);
  });
});
