import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildSmartPracticeDeck,
  getDailyFailureDrillPlan,
  loadSavedPracticeScope,
  savePracticeScopePref,
} from './smartPracticeSession';
import { preloadQuestionBankSubjects } from '../data/clientQuestionBank';
import {
  buildCbtMockDeck,
  getAvailableCbtYearsForSubjects,
  gradeCbtExam,
  recordMistakeInVault,
} from './cbtAndCustomEngine';
import { recordStudyActivity } from './userProgressStore';

const DEFAULT_SUBJECTS = ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

describe('Stage 2 Engines — Scope Setup, Daily Failure Drill & CBT Year/Shuffle', () => {
  const storage = new Map<string, string>();

  beforeEach(() => {
    storage.clear();
    const mockStorage = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
      clear: () => storage.clear(),
    };
    vi.stubGlobal('window', {
      dispatchEvent: vi.fn(),
      localStorage: mockStorage,
    });
    vi.stubGlobal('localStorage', mockStorage);
  });

  it('persists single vs merged practice scope preference', () => {
    expect(loadSavedPracticeScope()).toBe('merged');
    savePracticeScopePref('single');
    expect(loadSavedPracticeScope()).toBe('single');
    savePracticeScopePref('merged');
    expect(loadSavedPracticeScope()).toBe('merged');
  });

  it('builds a 100% single-subject deck when scope is single', () => {
    const deck = buildSmartPracticeDeck('Physics', DEFAULT_SUBJECTS, {
      scope: 'single',
      mode: 'standard',
    });
    expect(deck.length).toBeGreaterThanOrEqual(10);
    expect(deck.every(q => q.subjectCanonical === 'Physics')).toBe(true);
  });

  it('builds a multi-subject interleaved deck when scope is merged', () => {
    const deck = buildSmartPracticeDeck('Chemistry', DEFAULT_SUBJECTS, {
      scope: 'merged',
      mode: 'standard',
    });
    expect(deck.length).toBeGreaterThanOrEqual(20);
    const uniqueSubjects = new Set(deck.map(q => q.subjectCanonical));
    expect(uniqueSubjects.size).toBeGreaterThanOrEqual(3);
  });

  it('returns truthful starter drill when student has zero mistakes or attempts', () => {
    const plan = getDailyFailureDrillPlan(DEFAULT_SUBJECTS);
    expect(plan.isFailureDriven).toBe(false);
    expect(plan.missedCount).toBe(0);
    expect(plan.weakTopicsCount).toBe(0);
    expect(plan.evidence.length).toBeGreaterThan(0);
  });

  it('generates a failure-driven daily drill prioritizing real missed questions & weak topics', () => {
    recordMistakeInVault(
      {
        id: 'chem-missed-1',
        subjectCanonical: 'Chemistry',
        subjectLabel: 'Chemistry',
        topicLabel: 'Electrolysis',
        question: 'During electrolysis of brine, what is liberated at the cathode?',
        options: { A: 'Chlorine', B: 'Hydrogen', C: 'Sodium', D: 'Oxygen' },
        answer: 'B',
        explanationShort: 'Hydrogen ions are preferentially discharged at the cathode.',
        explanationFull: 'Hydrogen ions are preferentially discharged at the cathode.',
        explanationPidgin: 'Hydrogen gas go come out for cathode.',
      },
      'A'
    );
    recordStudyActivity({
      subject: 'Chemistry',
      topic: 'Electrolysis',
      isCorrect: false,
      mode: 'smart',
      elapsedSeconds: 20,
    });

    const plan = getDailyFailureDrillPlan(DEFAULT_SUBJECTS);
    expect(plan.isFailureDriven).toBe(true);
    expect(plan.subjectCanonical).toBe('Chemistry');
    expect(plan.topicLabel).toBe('Electrolysis');
    expect(plan.missedCount).toBe(1);

    const drillDeck = buildSmartPracticeDeck(plan.subjectCanonical, DEFAULT_SUBJECTS, {
      mode: 'daily-failure',
    });
    expect(drillDeck[0].id).toBe('chem-missed-1');
  });

  it('lists real past JAMB years with coverage counts for chosen subjects', () => {
    const years = getAvailableCbtYearsForSubjects(DEFAULT_SUBJECTS);
    expect(years.length).toBeGreaterThan(0);
    const hasFullCoverageYear = years.some(y => y.matchedSubjectsCount === 4);
    expect(hasFullCoverageYear).toBe(true);
  });

  it('keeps year-targeted CBT mock papers in strict deterministic Q1..QN order across restarts, even after grading seen items or out-of-order cache', async () => {
    await preloadQuestionBankSubjects(DEFAULT_SUBJECTS);
    const years = getAvailableCbtYearsForSubjects(DEFAULT_SUBJECTS);
    const bestYear = years.find((y) => y.matchedSubjectsCount === 4)?.year || years[0].year;

    const firstDeck = buildCbtMockDeck(DEFAULT_SUBJECTS, 'quick_40', {
      source: 'year',
      year: bestYear,
    });
    expect(firstDeck.length).toBe(40);
    expect(firstDeck.every((q) => q.year === bestYear)).toBe(true);

    // Every subject in a year paper must start with its earliest canonical question number (Q1)
    const firstBySubject = new Map<string, number>();
    for (const q of firstDeck) {
      const match = q.id.replace(/-cbt-\d+$/, '').match(/-Q(\d+)$/i);
      const qNum = match ? Number(match[1]) : 9999;
      if (!firstBySubject.has(q.subjectCanonical)) {
        firstBySubject.set(q.subjectCanonical, qNum);
      }
    }
    expect(Array.from(firstBySubject.values()).every((n) => n === 1)).toBe(true);

    // Grade the run so all 40 questions are recorded into `seen` memory
    const graded = gradeCbtExam({
      preset: 'quick_40',
      sourceMode: 'year',
      selectedYear: bestYear,
      deck: firstDeck,
      answers: { 0: firstDeck[0].answer, 1: firstDeck[1].answer, 10: firstDeck[10].answer },
      flagged: {},
      durationUsedSeconds: 120,
      timeLimitSeconds: 1800,
    });
    expect(graded.sourceMode).toBe('year');
    expect(graded.selectedYear).toBe(bestYear);
    expect(graded.title).toContain(String(bestYear));

    // Also inject an out-of-order live cache item (e.g. Q10 before Q1) from that same year
    const tenthQuestion = firstDeck[9];
    localStorage.setItem(
      'sabi_question_bank_cache_v1',
      JSON.stringify([
        {
          ...tenthQuestion,
          id: tenthQuestion.id.replace(/-cbt-\d+$/, ''),
          source: 'supabase',
        },
      ])
    );

    // Restarting the exact same year MUST produce the exact same Question #1 and identical ordered sequence
    const secondDeck = buildCbtMockDeck(DEFAULT_SUBJECTS, 'quick_40', {
      source: 'year',
      year: bestYear,
    });
    expect(secondDeck.map((q) => q.id)).toEqual(firstDeck.map((q) => q.id));
    expect(secondDeck[0].question).toBe(firstDeck[0].question);
  });

  it('builds a Curriculum Shuffle CBT mock deck randomized across multiple past years', async () => {
    await preloadQuestionBankSubjects(DEFAULT_SUBJECTS);
    const fullDeckA = buildCbtMockDeck(DEFAULT_SUBJECTS, 'full_180', {
      source: 'shuffle',
    });
    const fullDeckB = buildCbtMockDeck(DEFAULT_SUBJECTS, 'full_180', {
      source: 'shuffle',
    });

    expect(fullDeckA).toHaveLength(180);
    expect(fullDeckB).toHaveLength(180);

    // Shuffle spans multiple past JAMB years rather than locking to one year
    const distinctYearsA = new Set(fullDeckA.map((q) => q.year).filter(Boolean));
    expect(distinctYearsA.size).toBeGreaterThanOrEqual(4);

    // Two curriculum shuffle runs actually shuffle their question order
    const idsA = fullDeckA.map((q) => q.id.replace(/-cbt-\d+$/, ''));
    const idsB = fullDeckB.map((q) => q.id.replace(/-cbt-\d+$/, ''));
    expect(new Set(idsA).size).toBe(180);
    expect(idsA).not.toEqual(idsB);

    const quickDeck = buildCbtMockDeck(DEFAULT_SUBJECTS, 'quick_40', {
      source: 'shuffle',
    });
    expect(quickDeck).toHaveLength(40);
    const graded = gradeCbtExam({
      preset: 'quick_40',
      sourceMode: 'shuffle',
      selectedYear: null,
      deck: quickDeck,
      answers: {},
      flagged: {},
      durationUsedSeconds: 90,
      timeLimitSeconds: 1800,
    });
    expect(graded.sourceMode).toBe('shuffle');
    expect(graded.title).toContain('Curriculum Shuffle');
  });
});
