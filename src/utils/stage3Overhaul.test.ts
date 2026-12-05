import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isStarterPlaceholderQuestionId,
  preloadQuestionBankSubjects,
} from '../data/clientQuestionBank';
import {
  buildCbtMockDeck,
  buildCustomPracticeDeck,
  getCbtAvailabilityReport,
  inspectCustomPracticeAvailability,
  recordMistakeInVault,
} from './cbtAndCustomEngine';
import {
  buildPostLoginAdaptiveQueue,
  getDailyFailureDrillPlan,
} from './dailyFailurePlan';
import { buildLocalBoostSnapshot } from './learningBoostClient';
import { getRealUserProgress, isTopicGraduated, recordStudyActivity } from './userProgressStore';
import { topicsMatch } from './topicAliasMapper';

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

const DEFAULT_SUBJECTS = ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

describe('Stage 3 — Adaptive Graduation Queue, Custom & CBT Standardization, Screen8 Card Layout', () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', {
      localStorage: storage,
      dispatchEvent: vi.fn(),
      location: { origin: 'https://sabi.example.ng' },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('queues Failure-First topics, graduates them onto spaced review after recovery, and advances smoothly through JAMB syllabus topics', () => {
    // 1. Fresh student starts cleanly on JAMB syllabus queue
    const initialPlan = getDailyFailureDrillPlan(DEFAULT_SUBJECTS);
    expect(initialPlan.isFailureDriven).toBe(false);
    expect(initialPlan.queueStage).toBe('syllabus_advance');
    expect(initialPlan.graduatedCount).toBe(0);

    // 2. Miss a Chemistry Electrolysis question -> immediately enters Failure-First #1
    recordMistakeInVault(
      {
        id: 'CHM-FAIL-1',
        subjectCanonical: 'Chemistry',
        subjectLabel: 'Chemistry',
        topicLabel: 'Electrolysis & Redox',
        question: 'Which ion is discharged at the cathode during brine electrolysis?',
        options: { A: 'Cl-', B: 'H+', C: 'OH-', D: 'Na+' },
        answer: 'B',
        explanationShort: 'H+ is discharged preferentially.',
        explanationFull: 'H+ is discharged preferentially.',
        explanationPidgin: 'Na H+ go discharge for cathode.',
      },
      'A'
    );
    recordStudyActivity({
      subject: 'Chemistry',
      topic: 'Electrolysis & Redox',
      isCorrect: false,
      mode: 'smart',
      elapsedSeconds: 20,
    });

    const failurePlan = getDailyFailureDrillPlan(DEFAULT_SUBJECTS);
    expect(failurePlan.isFailureDriven).toBe(true);
    expect(failurePlan.queueStage).toBe('failure_recovery');
    expect(failurePlan.subjectCanonical).toBe('Chemistry');
    expect(failurePlan.topicLabel).toBe('Electrolysis & Redox');

    // 3. Prove recovery with 3 consecutive correct answers -> topic graduates cleanly onto SM-2 spaced review!
    for (let i = 0; i < 3; i += 1) {
      recordStudyActivity({
        subject: 'Chemistry',
        topic: 'Electrolysis & Redox',
        isCorrect: true,
        mode: 'smart',
        elapsedSeconds: 18,
      });
    }

    const progressAfterRecovery = getRealUserProgress();
    const elecStat = progressAfterRecovery.topicStats['Chemistry']['Electrolysis & Redox'];
    expect(isTopicGraduated(elecStat)).toBe(true);
    expect(elecStat.graduatedAt).toBeTruthy();
    expect(elecStat.nextReviewAt).toBeTruthy();

    // Since nextReviewAt is in the future, student is NOT stuck on Electrolysis — queue advances to next unattempted syllabus topic!
    const postGraduationPlan = getDailyFailureDrillPlan(DEFAULT_SUBJECTS);
    expect(postGraduationPlan.isFailureDriven).toBe(false);
    expect(postGraduationPlan.queueStage).toBe('syllabus_advance');
    expect(postGraduationPlan.graduatedCount).toBe(1);
    expect(postGraduationPlan.topicLabel).not.toBe('Electrolysis & Redox');

    const boostAfterGrad = buildLocalBoostSnapshot(DEFAULT_SUBJECTS);
    expect(boostAfterGrad.graduatedCount).toBe(1);
    expect(boostAfterGrad.focusTopics.some((f) => f.topic === 'Electrolysis & Redox')).toBe(false);

    // 4. When graduated topic's SM-2 review becomes due in the future, spaced review triggers cleanly;
    //    AND if another active failure occurs simultaneously, Failure-First beats Spaced Review!
    const dueQueue = buildPostLoginAdaptiveQueue(
      DEFAULT_SUBJECTS,
      new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
    );
    expect(dueQueue.dueGraduatedReviews.length).toBe(1);
    expect(dueQueue.dueGraduatedReviews[0].topicLabel).toBe('Electrolysis & Redox');

    // 5. Relapse: missing the graduated topic clears its graduation & moves it straight back to Failure-First
    recordStudyActivity({
      subject: 'Chemistry',
      topic: 'Electrolysis & Redox',
      isCorrect: false,
      mode: 'smart',
      elapsedSeconds: 22,
    });
    const relapsedPlan = getDailyFailureDrillPlan(DEFAULT_SUBJECTS);
    expect(relapsedPlan.isFailureDriven).toBe(true);
    expect(relapsedPlan.queueStage).toBe('failure_recovery');
    expect(relapsedPlan.topicLabel).toBe('Electrolysis & Redox');
  });

  it('standardizes Custom Practice with strict difficulty, canonical topics, pool isolation, and zero repeat cloning', async () => {
    await preloadQuestionBankSubjects(['Mathematics', 'Physics', 'Agricultural Science']);

    // 1. Strict difficulty + topic matching + zero -r1 cloning
    const mathConfig = {
      subjects: ['Mathematics'],
      topics: ['Quadratic Equations'],
      questionCount: 40,
      difficulty: 'medium' as const,
      sourcePool: 'original_past_years' as const,
      feedbackTiming: 'instant' as const,
      timerMinutes: null,
    };

    const availability = inspectCustomPracticeAvailability(mathConfig);
    const deck = buildCustomPracticeDeck(mathConfig);

    expect(deck.length).toBe(Math.min(mathConfig.questionCount, availability.totalAvailable));
    expect(deck.length).toBeGreaterThan(0);

    // Zero duplicate base IDs (-r1/-r2 never appear)
    const uniqueBaseIds = new Set(deck.map((q) => q.id.replace(/-(cbt-\d+|r\d+|y\d+)$/i, '')));
    expect(uniqueBaseIds.size).toBe(deck.length);
    expect(deck.every((q) => q.subjectCanonical === 'Mathematics')).toBe(true);
    expect(
      deck.every((q) =>
        topicsMatch('Mathematics', q.topicLabel, 'Quadratic Equations', q.question)
      )
    ).toBe(true);
    expect(deck.every((q) => !isStarterPlaceholderQuestionId(q.id))).toBe(true);
    expect(deck.every((q) => (q.variant || 'original') === 'original')).toBe(true);

    // 2. Small subject pool strictly capped at unique matching count (Agricultural Science has 5 originals)
    const smallOrigConfig = {
      subjects: ['Agricultural Science'],
      topics: [],
      questionCount: 30,
      difficulty: 'mix' as const,
      sourcePool: 'original_past_years' as const,
      feedbackTiming: 'end' as const,
      timerMinutes: 15,
    };
    const smallAvail = inspectCustomPracticeAvailability(smallOrigConfig);
    const smallDeck = buildCustomPracticeDeck(smallOrigConfig);
    expect(smallAvail.totalAvailable).toBe(5);
    expect(smallDeck).toHaveLength(5);
    expect(smallDeck.every((q) => !/-r\d+/.test(q.id))).toBe(true);
  });

  it('standardizes CBT Simulator with pure authentic originals, honest availability reports, and zero silent cross-year backfill', async () => {
    await preloadQuestionBankSubjects(DEFAULT_SUBJECTS);

    // Year 2023 has Mathematics (49Q), while Physics/Chemistry/English lack 2023 packs -> ZERO backfill from 2019/2020/2022!
    const report2023 = getCbtAvailabilityReport(DEFAULT_SUBJECTS, 'quick_40', 'year', 2023);
    expect(report2023.isPartial).toBe(true);
    expect(report2023.matchedSubjectsCount).toBe(1);
    expect(report2023.totalAvailable).toBe(10);

    const deck2023 = buildCbtMockDeck(DEFAULT_SUBJECTS, 'quick_40', {
      source: 'year',
      year: 2023,
    });
    expect(deck2023).toHaveLength(10);
    expect(deck2023.every((q) => q.year === 2023)).toBe(true);
    expect(deck2023.every((q) => !isStarterPlaceholderQuestionId(q.id))).toBe(true);
    expect(deck2023.every((q) => (q.variant || 'original') === 'original')).toBe(true);

    // Shuffle across the 4 hydrated STEM subjects returns 40 unique authentic originals
    const shuffleDeck = buildCbtMockDeck(DEFAULT_SUBJECTS, 'quick_40', {
      source: 'shuffle',
    });
    expect(shuffleDeck).toHaveLength(40);
    expect(shuffleDeck.every((q) => !isStarterPlaceholderQuestionId(q.id))).toBe(true);
    expect(
      new Set(shuffleDeck.map((q) => q.id.replace(/-cbt-\d+$/, ''))).size
    ).toBe(40);
  });

  it('cleanly separates Save, Report, and Share actions out of the Screen8 question stem/options container', () => {
    const screen8Path = path.resolve(
      process.cwd(),
      'src/pages/Screen8SmartPracticeFeedWonderland.tsx'
    );
    const source = fs.readFileSync(screen8Path, 'utf8');

    expect(source).toContain('data-testid="question-stem-options-container"');
    expect(source).toContain('data-testid="question-actions-bar"');
    expect(source).not.toContain('flex items-start gap-3 sm:gap-5');

    const stemContainerStart = source.indexOf('data-testid="question-stem-options-container"');
    const actionsBarStart = source.indexOf('data-testid="question-actions-bar"');
    expect(stemContainerStart).toBeGreaterThan(-1);
    expect(actionsBarStart).toBeGreaterThan(stemContainerStart);

    // Confirm Save/Report/Share are NOT embedded inside the stem+options slice before the actions toolbar
    const stemAndOptionsSlice = source.slice(stemContainerStart, actionsBarStart);
    expect(stemAndOptionsSlice).not.toContain('handleToggleSave');
    expect(stemAndOptionsSlice).not.toContain('handleReportQuestion');
    expect(stemAndOptionsSlice).not.toContain('handleShareQuestion');
  });
});
