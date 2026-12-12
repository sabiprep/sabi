// @vitest-environment jsdom
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SCORE_PREDICTION_PRIOR_ATTEMPTS,
  SCORE_PREDICTION_PRIOR_CORRECT,
  aggregateWeightedAttempts,
  buildScorePrediction,
  computeRecencyDecayWeight,
  computeUnifiedBetaMastery,
} from '../../shared/scorePrediction';

const mockGetUser = vi.fn();
const mockUsageRows: { current: any[] } = { current: [] };

vi.mock('../../server/lib/supabaseAdmin', () => {
  const createChain = (result: any = { data: null, error: null }) => {
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      lt: () => chain,
      in: () => chain,
      ilike: () => chain,
      order: () => chain,
      limit: () => Promise.resolve(result),
      maybeSingle: () => Promise.resolve(result),
      single: () => Promise.resolve(result),
      upsert: () => Promise.resolve({ data: null, error: null }),
      insert: () => Promise.resolve({ data: null, error: null }),
    };
    return chain;
  };

  return {
    supabaseAdmin: {
      auth: {
        getUser: (...args: any[]) => mockGetUser(...args),
      },
      from: (table: string) => {
        if (table === 'student_daily_usage') {
          return createChain({ data: mockUsageRows.current, error: null });
        }
        if (table === 'student_xp_ledger') {
          return createChain({ data: [{ xp_delta: 30 }], error: null });
        }
        if (table === 'student_streak_state') {
          return createChain({
            data: { current_streak: 3, longest_streak: 5, last_activity_date: '2026-12-10' },
            error: null,
          });
        }
        return createChain({ data: [], error: null });
      },
    },
  };
});

import gamificationRouter from '../../server/gamification/routes';
import { clearLiveLeagueRegistryForTests } from '../../server/gamification/leagueService';
import { computeServerXpForEvent } from '../../server/learning/activitySync';
import {
  classifyMasteryStage,
  computeBayesianSubjectMastery,
} from './adaptiveTwinEngine';
import { buildLocalBoostSnapshot } from './learningBoostClient';
import {
  DAILY_LOGIN_XP,
  THREE_HOUR_STUDY_SECONDS,
  claimDailyLoginXp,
  computeThreeHourPerformanceXp,
  getActivePracticeDaysCount,
  getRealUserProgress,
  getSubjectActiveDaysCount,
  getSubjectEvidenceGateState,
  reconcileServerProgressSummary,
  recordSessionDurationBonus,
  recordStudyActivity,
  saveRealUserProgress,
} from './userProgressStore';
import { getWonderlandDashboardState } from './wonderlandStudentState';

const FOUR_SUBJECTS = ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

describe('Stage 2 Overhaul: Hybrid Evidence Gate, Unified Beta(5,5) Engine & Anti-Farm XP', () => {
  beforeEach(() => {
    localStorage.clear();
    clearLiveLeagueRegistryForTests();
    mockGetUser.mockReset();
    mockUsageRows.current = [];
  });

  it('enforces Hybrid 5-day global + per-subject (>= 10 Qs, >= 2 days) gate and blocks streakDays spoofing', () => {
    const base = getRealUserProgress();

    // Spoofed streakDays=9 with only 1 logged day cannot bypass 5-day gate
    saveRealUserProgress(
      {
        ...base,
        streakDays: 9,
        longestStreak: 9,
        dailyActivityLog: {
          '2026-12-01': {
            date: '2026-12-01',
            questionsPracticed: 10,
            correctCount: 8,
            levelsAttempted: 1,
            flawlessLevelsCleared: 0,
            subjectsPracticed: ['Chemistry'],
            xpEarned: 15,
          },
        },
      },
      { skipRemoteSync: true }
    );
    expect(getActivePracticeDaysCount()).toBe(1);

    // 5 global active days + >= 15 Qs in all 4 subjects, EXCEPT Physics only has 1 active day
    saveRealUserProgress(
      {
        ...base,
        subjectStats: {
          'English Language': { solved: 20, correct: 16, activeDates: ['2026-12-01', '2026-12-02'] },
          Mathematics: { solved: 20, correct: 15, activeDates: ['2026-12-02', '2026-12-03'] },
          Physics: { solved: 20, correct: 14, activeDates: ['2026-12-03'] }, // crammed on 1 day!
          Chemistry: { solved: 20, correct: 18, activeDates: ['2026-12-04', '2026-12-05'] },
        },
        dailyActivityLog: {
          '2026-12-01': { date: '2026-12-01', questionsPracticed: 15, correctCount: 12, levelsAttempted: 1, flawlessLevelsCleared: 0, subjectsPracticed: ['English Language'] },
          '2026-12-02': { date: '2026-12-02', questionsPracticed: 15, correctCount: 12, levelsAttempted: 1, flawlessLevelsCleared: 0, subjectsPracticed: ['English Language', 'Mathematics'] },
          '2026-12-03': { date: '2026-12-03', questionsPracticed: 25, correctCount: 19, levelsAttempted: 2, flawlessLevelsCleared: 0, subjectsPracticed: ['Mathematics', 'Physics'] },
          '2026-12-04': { date: '2026-12-04', questionsPracticed: 15, correctCount: 13, levelsAttempted: 1, flawlessLevelsCleared: 0, subjectsPracticed: ['Chemistry'] },
          '2026-12-05': { date: '2026-12-05', questionsPracticed: 10, correctCount: 7, levelsAttempted: 1, flawlessLevelsCleared: 0, subjectsPracticed: ['Chemistry'] },
        },
      },
      { skipRemoteSync: true }
    );

    expect(getActivePracticeDaysCount()).toBe(5);
    expect(getSubjectActiveDaysCount('Physics')).toBe(1);
    expect(getSubjectEvidenceGateState('Physics').isSubjectReady).toBe(false);
    expect(classifyMasteryStage(20, false, 5, 1)).toBe('calibrating');

    const dashBlocked = getWonderlandDashboardState();
    expect(dashBlocked.subjects.find((s) => s.canonicalName === 'Physics')?.masteryStage).toBe(
      'calibrating'
    );
    expect(dashBlocked.subjects.find((s) => s.canonicalName === 'Chemistry')?.masteryStage).toBe(
      'assessed'
    );

    const boostBlocked = buildLocalBoostSnapshot(FOUR_SUBJECTS);
    expect(boostBlocked.scorePrediction.evidenceGateUnlocked).toBe(true);
    expect(boostBlocked.scorePrediction.readySubjectsCount).toBe(3);
    expect(boostBlocked.scorePrediction.status).toBe('insufficient_data');
    expect(boostBlocked.scorePrediction.predictedScore).toBeNull();

    // Adding a 2nd day for Physics unlocks full UTME projection cleanly
    const cur = getRealUserProgress();
    saveRealUserProgress(
      {
        ...cur,
        dailyActivityLog: {
          ...cur.dailyActivityLog,
          '2026-12-05': {
            ...cur.dailyActivityLog['2026-12-05'],
            subjectsPracticed: ['Chemistry', 'Physics'],
          },
        },
      },
      { skipRemoteSync: true }
    );
    expect(getSubjectActiveDaysCount('Physics')).toBe(2);
    expect(getWonderlandDashboardState().subjects.find((s) => s.canonicalName === 'Physics')?.masteryStage).toBe('assessed');
    const boostReady = buildLocalBoostSnapshot(FOUR_SUBJECTS);
    expect(boostReady.scorePrediction.readySubjectsCount).toBe(4);
    expect(boostReady.scorePrediction.status).toBe('ready');
    expect(boostReady.scorePrediction.predictedScore).toBeGreaterThan(200);
  });

  it('unifies Beta(5,5) + difficulty (twin1/2/3) + CBT (1.3x) + 14–21d recency decay across score and subject ratings', () => {
    expect(SCORE_PREDICTION_PRIOR_CORRECT).toBe(5);
    expect(SCORE_PREDICTION_PRIOR_ATTEMPTS).toBe(10);

    const nowMs = Date.UTC(2026, 11, 12, 12, 0, 0);
    expect(computeRecencyDecayWeight(nowMs, nowMs)).toBe(1);
    expect(computeRecencyDecayWeight(nowMs - 14 * 86_400_000, nowMs)).toBe(1);
    expect(computeRecencyDecayWeight(nowMs - 21 * 86_400_000, nowMs)).toBeCloseTo(0.6, 4);
    expect(computeRecencyDecayWeight(nowMs - 45 * 86_400_000, nowMs)).toBe(0.5);

    const recentHardCbt = aggregateWeightedAttempts(
      [
        {
          isCorrect: true,
          mode: 'cbt',
          variant: 'twin3',
          difficulty: 'hard',
          answeredAt: new Date(nowMs - 86_400_000).toISOString(),
        },
        {
          isCorrect: false,
          mode: 'smart',
          variant: 'twin1',
          difficulty: 'easy',
          answeredAt: new Date(nowMs - 30 * 86_400_000).toISOString(),
        },
      ],
      nowMs
    );
    // Attempt 1: 1.2 * 1.3 * 1.0 = 1.56 weight (correct)
    // Attempt 2: 0.85 * 1.0 * 0.5 = 0.425 weight (wrong)
    expect(recentHardCbt.weightedCorrect).toBeCloseTo(1.56, 3);
    expect(recentHardCbt.weightedAttempted).toBeCloseTo(1.985, 3);

    const beta = computeUnifiedBetaMastery({
      attempted: recentHardCbt.attempted,
      correct: recentHardCbt.correct,
      weightedAttempted: recentHardCbt.weightedAttempted,
      weightedCorrect: recentHardCbt.weightedCorrect,
    });
    const expectedPct = Math.round(((1.56 + 5) / (1.985 + 10)) * 100);
    expect(beta.percent).toBe(expectedPct);

    // Client recordStudyActivity stores unified Beta(5,5) weighted rating + twin/cbt multiplier
    recordStudyActivity({
      subject: 'Physics',
      topic: 'Optics',
      isCorrect: true,
      mode: 'cbt',
      variant: 'twin3',
      difficulty: 'hard',
      elapsedSeconds: 20,
      skipStudySeconds: true,
    });
    const afterCbt = getRealUserProgress().subjectStats['Physics'];
    // Weight = 1.2 * 1.3 = 1.56 => (1.56 + 5) / (1.56 + 10) = 6.56 / 11.56 = 57%
    expect(afterCbt?.rating).toBe(57);
    expect(afterCbt?.rawAccuracy).toBe(100);

    const engineMirror = computeBayesianSubjectMastery(1, 1, undefined, 5, 2, {
      weightedAttempted: afterCbt?.baseWeightedAttempted! + (afterCbt?.recentAttempts ? 1.56 : 0),
      weightedCorrect: afterCbt?.baseWeightedCorrect! + (afterCbt?.recentAttempts ? 1.56 : 0),
    });
    expect(engineMirror.smoothedPercent).toBe(57);

    // Direct buildScorePrediction agrees identically
    const pred = buildScorePrediction(
      FOUR_SUBJECTS.map((subj) => ({
        subject: subj,
        attempted: 10,
        correct: 8,
        activeDays: 2,
      })),
      { activePracticeDays: 5 }
    );
    // Each subject: (8 + 5) / (10 + 10) = 65 => 65 * 4 = 260
    expect(pred.status).toBe('ready');
    expect(pred.predictedScore).toBe(260);
  });

  it('enforces anti-farm XP (0 XP login/wrong/under-30s/0%-3h), client spoof wipe on empty-queue reconcile, and authoritative league sync', async () => {
    // 1. Daily login is strictly 0 XP on both client and server
    expect(DAILY_LOGIN_XP).toBe(0);
    expect(claimDailyLoginXp().xpAwarded).toBe(0);
    expect(getRealUserProgress().totalXp).toBe(0);
    expect(
      computeServerXpForEvent({
        clientEventId: 'dl-1',
        eventType: 'daily_login',
        mode: 'smart',
        subject: 'Daily Attendance',
        topic: 'Check-In',
        elapsedSeconds: 0,
      }).xpAwarded
    ).toBe(0);

    // 2. Wrong answers are strictly 0 XP even with spoofed xpOverride
    recordStudyActivity({
      subject: 'Chemistry',
      topic: 'Acids',
      isCorrect: false,
      xpOverride: 99,
      elapsedSeconds: 60,
      mode: 'smart',
      skipStudySeconds: true,
    });
    expect(getRealUserProgress().totalXp).toBe(0);
    expect(
      computeServerXpForEvent({
        clientEventId: 'qa-wrong',
        eventType: 'question_attempt',
        mode: 'cbt',
        subject: 'Chemistry',
        topic: 'Acids',
        isCorrect: false,
        elapsedSeconds: 60,
        comboMultiplier: 3,
      }).xpAwarded
    ).toBe(0);

    // 3. Session under 30s & spoofed completionBonusXp earn 0 XP; 0% 3h earns 0 XP
    recordSessionDurationBonus({
      mode: 'cbt',
      durationSeconds: 15,
      completionBonusXp: 500,
      skipStudySeconds: true,
    });
    expect(getRealUserProgress().totalXp).toBe(0);
    expect(computeThreeHourPerformanceXp(THREE_HOUR_STUDY_SECONDS, 0, 0)).toBe(0);
    expect(computeThreeHourPerformanceXp(THREE_HOUR_STUDY_SECONDS, 20, 0)).toBe(0);

    // 4. Spoofed localStorage XP is overwritten when offline queue is empty (post-flush state)
    localStorage.removeItem('sabi_offline_activity_queue_v1');
    const current = getRealUserProgress();
    saveRealUserProgress(
      { ...current, totalXp: 99999, dailyXp: 88888 },
      { skipRemoteSync: true }
    );
    const reconciled = reconcileServerProgressSummary({
      todayWat: '2026-12-10',
      totalXp: 42,
      dailyXp: 12,
      streakDays: 2,
      longestStreak: 4,
      lastActivityDate: '2026-12-10',
      totalStudySeconds: 600,
      dailyStudySeconds: 600,
      subjectStats: { Chemistry: { solved: 10, correct: 8, rating: 80 } },
      topicStats: {},
      dailyActivityLog: {
        '2026-12-10': {
          date: '2026-12-10',
          questionsPracticed: 10,
          correctCount: 8,
          xpEarned: 12,
          studySeconds: 600,
          sessionsCompleted: 1,
          subjectsPracticed: ['Chemistry'],
        },
      },
    });
    expect(reconciled.totalXp).toBe(42);
    expect(reconciled.dailyXp).toBe(12);
    expect(reconciled.subjectStats['Chemistry']?.rating).toBe(65); // (8+5)/(10+10)=65%

    // 5. Server /api/gamification/league/sync overrides spoofed client totalXp with verified DB rows
    const app = express();
    app.use(express.json());
    app.use('/api/gamification', gamificationRouter);

    mockGetUser.mockResolvedValue({
      data: { user: { id: 'user-stage2-auth', email: 'auth@sabi.ng' } },
      error: null,
    });
    mockUsageRows.current = [
      {
        activity_date: '2026-12-10',
        questions_practiced: 12,
        correct_count: 9,
        sessions_completed: 2,
        xp_earned: 15,
      },
      {
        activity_date: '2026-12-09',
        questions_practiced: 8,
        correct_count: 6,
        sessions_completed: 1,
        xp_earned: 15,
      },
    ];

    const leagueRes = await request(app)
      .post('/api/gamification/league/sync')
      .set('Authorization', 'Bearer token-stage2')
      .send({
        displayName: 'Tunde',
        totalXp: 450000,
        questionsSolved: 5000,
        correctCount: 5000,
        sessionsCompleted: 200,
        accuracyPercent: 100,
        streakDays: 99,
      });

    expect(leagueRes.status).toBe(200);
    expect(leagueRes.body.totalXp).toBe(30);
    expect(leagueRes.body.questionsSolved).toBe(20);
    expect(leagueRes.body.accuracyPercent).toBe(75);
  });
});
