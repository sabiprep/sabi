import { beforeEach, describe, expect, it } from 'vitest';
import { buildScorePrediction } from '../../server/learning/engineExecution';
import { buildLocalBoostSnapshot } from './learningBoostClient';
import { getSubjectRatingsSnapshot } from './progressInsightsEngine';
import {
  EVIDENCE_MIN_ACTIVE_DAYS,
  getActivePracticeDaysCount,
  getEvidenceGateState,
  getRealUserProgress,
  saveRealUserProgress,
} from './userProgressStore';
import { getWonderlandDashboardState } from './wonderlandStudentState';

const FOUR_SUBJECTS = ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

function createMockStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe('Stage 4: 5-Day Performance Evidence Gate for Score Estimates & Subject Gradings', () => {
  beforeEach(() => {
    const storage = createMockStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: {
        dispatchEvent: () => true,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        localStorage: storage,
      },
      configurable: true,
    });
  });

  it('tracks active practice days and blocks score estimates & final subject gradings on Days 1–4 even with high question volume', () => {
    const base = getRealUserProgress();

    // Brand-new student (Day 0 of 5)
    const day0Gate = getEvidenceGateState(base);
    expect(day0Gate.activePracticeDays).toBe(0);
    expect(day0Gate.requiredPracticeDays).toBe(EVIDENCE_MIN_ACTIVE_DAYS);
    expect(day0Gate.daysRemaining).toBe(5);
    expect(day0Gate.isEvidenceUnlocked).toBe(false);

    // Simulate a student on Day 2 who has solved 20 questions in every subject (80 total) across 2 active days
    saveRealUserProgress(
      {
        ...base,
        streakDays: 2,
        longestStreak: 2,
        subjectStats: {
          'English Language': { solved: 20, correct: 16, rating: 80 },
          Mathematics: { solved: 20, correct: 15, rating: 75 },
          Physics: { solved: 20, correct: 14, rating: 70 },
          Chemistry: { solved: 20, correct: 18, rating: 90 },
        },
        dailyActivityLog: {
          '2026-12-01': {
            date: '2026-12-01',
            questionsPracticed: 40,
            correctCount: 31,
            levelsAttempted: 2,
            flawlessLevelsCleared: 1,
            subjectsPracticed: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
            xpEarned: 400,
          },
          '2026-12-02': {
            date: '2026-12-02',
            questionsPracticed: 40,
            correctCount: 32,
            levelsAttempted: 2,
            flawlessLevelsCleared: 1,
            subjectsPracticed: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
            xpEarned: 420,
          },
        },
      },
      { skipRemoteSync: true }
    );

    const day2Gate = getEvidenceGateState();
    expect(getActivePracticeDaysCount()).toBe(2);
    expect(day2Gate.activePracticeDays).toBe(2);
    expect(day2Gate.daysRemaining).toBe(3);
    expect(day2Gate.isEvidenceUnlocked).toBe(false);

    // Home dashboard & Subject Ratings must remain in evidence-gathering/calibrating state on Day 2
    const dashDay2 = getWonderlandDashboardState();
    expect(dashDay2.isEvidenceUnlocked).toBe(false);
    expect(dashDay2.activePracticeDays).toBe(2);
    expect(dashDay2.evidenceDaysRemaining).toBe(3);
    expect(dashDay2.subjects.every((s) => s.masteryStage === 'calibrating')).toBe(true);

    const ratingsDay2 = getSubjectRatingsSnapshot();
    expect(ratingsDay2.isEvidenceUnlocked).toBe(false);
    expect(ratingsDay2.activePracticeDays).toBe(2);
    expect(ratingsDay2.subjects.every((s) => s.readinessLabel === 'Calibrating')).toBe(true);
    expect(ratingsDay2.subjects[0].aiSummary).toContain('5-Day Evidence Gate (Day 2 of 5)');

    // 0-400 UTME Score Estimate must remain locked on Day 2 despite 4/4 subjects having 20 questions each
    const boostDay2 = buildLocalBoostSnapshot(FOUR_SUBJECTS);
    expect(boostDay2.scorePrediction.readySubjectsCount).toBe(4);
    expect(boostDay2.scorePrediction.evidenceGateUnlocked).toBe(false);
    expect(boostDay2.scorePrediction.status).toBe('insufficient_data');
    expect(boostDay2.scorePrediction.predictedScore).toBeNull();
    expect(boostDay2.scorePrediction.activePracticeDays).toBe(2);
  });

  it('unlocks verified Subject Gradings and the 0–400 UTME Score Estimate once 5 active practice days are reached', () => {
    const base = getRealUserProgress();

    saveRealUserProgress(
      {
        ...base,
        streakDays: 5,
        longestStreak: 5,
        subjectStats: {
          'English Language': { solved: 20, correct: 17, rating: 85 },
          Mathematics: { solved: 20, correct: 15, rating: 75 },
          Physics: { solved: 20, correct: 14, rating: 70 },
          Chemistry: { solved: 20, correct: 18, rating: 90 },
        },
        dailyActivityLog: {
          '2026-11-30': {
            date: '2026-11-30',
            questionsPracticed: 16,
            correctCount: 13,
            levelsAttempted: 1,
            flawlessLevelsCleared: 0,
            subjectsPracticed: ['English Language', 'Mathematics'],
            xpEarned: 160,
          },
          '2026-12-01': {
            date: '2026-12-01',
            questionsPracticed: 16,
            correctCount: 12,
            levelsAttempted: 1,
            flawlessLevelsCleared: 0,
            subjectsPracticed: ['Mathematics', 'Physics'],
            xpEarned: 150,
          },
          '2026-12-02': {
            date: '2026-12-02',
            questionsPracticed: 16,
            correctCount: 12,
            levelsAttempted: 1,
            flawlessLevelsCleared: 0,
            subjectsPracticed: ['Physics', 'Chemistry'],
            xpEarned: 150,
          },
          '2026-12-03': {
            date: '2026-12-03',
            questionsPracticed: 16,
            correctCount: 14,
            levelsAttempted: 1,
            flawlessLevelsCleared: 1,
            subjectsPracticed: ['Chemistry', 'English Language'],
            xpEarned: 180,
          },
          '2026-12-04': {
            date: '2026-12-04',
            questionsPracticed: 16,
            correctCount: 13,
            levelsAttempted: 1,
            flawlessLevelsCleared: 0,
            subjectsPracticed: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
            xpEarned: 170,
          },
        },
      },
      { skipRemoteSync: true }
    );

    const day5Gate = getEvidenceGateState();
    expect(day5Gate.activePracticeDays).toBe(5);
    expect(day5Gate.daysRemaining).toBe(0);
    expect(day5Gate.isEvidenceUnlocked).toBe(true);

    const dashDay5 = getWonderlandDashboardState();
    expect(dashDay5.isEvidenceUnlocked).toBe(true);
    expect(dashDay5.subjects.every((s) => s.masteryStage === 'assessed')).toBe(true);

    const ratingsDay5 = getSubjectRatingsSnapshot();
    expect(ratingsDay5.isEvidenceUnlocked).toBe(true);
    expect(
      ratingsDay5.subjects.every((s) =>
        ['Building Momentum', 'Exam Ready', 'Distinction Track'].includes(s.readinessLabel)
      )
    ).toBe(true);

    const boostDay5 = buildLocalBoostSnapshot(FOUR_SUBJECTS);
    expect(boostDay5.scorePrediction.evidenceGateUnlocked).toBe(true);
    expect(boostDay5.scorePrediction.status).toBe('ready');
    expect(boostDay5.scorePrediction.predictedScore).toBeGreaterThanOrEqual(260);
    expect(boostDay5.scorePrediction.lowerBound).not.toBeNull();
    expect(boostDay5.scorePrediction.upperBound).not.toBeNull();
  });

  it('enforces the 5-day activePracticeDays gate in backend buildScorePrediction', () => {
    const subjectsInput = [
      { subject: 'English Language', attempted: 25, correct: 20 },
      { subject: 'Mathematics', attempted: 25, correct: 19 },
      { subject: 'Physics', attempted: 25, correct: 18 },
      { subject: 'Chemistry', attempted: 25, correct: 21 },
    ];

    const gatedDay3 = buildScorePrediction(subjectsInput, {
      activePracticeDays: 3,
      requiredPracticeDays: 5,
    });
    expect(gatedDay3.evidenceGateUnlocked).toBe(false);
    expect(gatedDay3.status).toBe('insufficient_data');
    expect(gatedDay3.predictedScore).toBeNull();

    const unlockedDay5 = buildScorePrediction(subjectsInput, {
      activePracticeDays: 5,
      requiredPracticeDays: 5,
    });
    expect(unlockedDay5.evidenceGateUnlocked).toBe(true);
    expect(unlockedDay5.status).toBe('ready');
    expect(unlockedDay5.predictedScore).toBeGreaterThan(250);
  });
});
