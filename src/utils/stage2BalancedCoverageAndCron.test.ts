import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockRpc = vi.fn();

vi.mock('../../server/lib/supabaseAdmin', () => ({
  supabaseAdmin: {
    auth: {
      getUser: vi.fn(),
    },
    from: vi.fn(),
    rpc: (...args: any[]) => mockRpc(...args),
  },
}));

import gamificationRouter from '../../server/gamification/routes';
import { CURRENT_LEAGUE_SEASON_KEY } from '../../server/gamification/leagueService';
import {
  buildPostLoginAdaptiveQueue,
  evaluateSubjectCoverageBalance,
  getDailyFailureDrillPlan,
  isTopicInCooldown,
  recordSessionTopicCooldownsIfEligible,
  TOPIC_COOLDOWN_KEY,
} from './dailyFailurePlan';
import { saveRealUserProgress, type UserRealProgress } from './userProgressStore';
import { getWonderlandDashboardState } from './wonderlandStudentState';
import { buildLearnerCoachTelemetry } from './sabiAssistantStore';
import { writeScopedItem } from './accountStorage';

const CHOSEN_SUBJECTS = ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => (store.has(k) ? (store.get(k) as string) : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
}

function makeBaseProgress(overrides: Partial<UserRealProgress> = {}): UserRealProgress {
  return {
    diamonds: 0,
    mainDiamonds: 0,
    streakBonusDiamonds: 0,
    diamondSections: {
      blitzUnlock: 0,
      smartRoadUnlock: 0,
      cbtSimulators: 0,
      aiVerifications: 0,
    },
    subscriptionPlan: 'free',
    streakDays: 2,
    longestStreak: 2,
    lastActiveDate: '2026-12-17',
    totalXp: 120,
    dailyXp: 40,
    dailyXpDate: '2026-12-17',
    totalStudySeconds: 900,
    dailyStudySeconds: 450,
    xpConvertedToDiamonds: 0,
    dailyAssistanceDiamondsEarned: 0,
    dailyAssistanceDiamondsDate: null,
    dailyBlitzSolved: 0,
    dailySmartLevelsCleared: 0,
    dailyDiagnosticsCompleted: 0,
    blitzUnlockedLevel: 1,
    blitzStarsByLevel: {},
    smartUnlockedLevel: 1,
    smartStarsByLevel: {},
    subjectStats: {},
    topicStats: {},
    dailyActivityLog: {},
    ...overrides,
  };
}

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/gamification', gamificationRouter);
  return app;
}

describe('Stage 2 — 5-Day Balanced Subject Coverage, Partial Cooldown & Inactivity Cron', () => {
  const origToken = process.env.SABI_INTERNAL_JOB_TOKEN;
  const origLocalStorage = (globalThis as any).localStorage;
  const origWindow = (globalThis as any).window;

  beforeEach(() => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: {
        location: { origin: 'https://sabi-tan.vercel.app', hostname: 'sabi-tan.vercel.app' },
        dispatchEvent: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
    });
    mockRpc.mockReset();
    delete process.env.SABI_INTERNAL_JOB_TOKEN;
  });

  afterEach(() => {
    if (origToken === undefined) {
      delete process.env.SABI_INTERNAL_JOB_TOKEN;
    } else {
      process.env.SABI_INTERNAL_JOB_TOKEN = origToken;
    }
    if (origLocalStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        value: origLocalStorage,
        configurable: true,
      });
    }
    if (origWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: origWindow,
        configurable: true,
      });
    }
  });

  it('triggers Day 1-5 cramming guard when 1-2 subjects have >=20 attempts while others have <10 Qs or <2 days', () => {
    const progress = makeBaseProgress({
      subjectStats: {
        'English Language': { solved: 24, correct: 12, activeDates: ['2026-12-16', '2026-12-17'] },
        Mathematics: { solved: 22, correct: 9, activeDates: ['2026-12-16', '2026-12-17'] },
        Physics: { solved: 4, correct: 2, activeDates: ['2026-12-17'] },
        Chemistry: { solved: 0, correct: 0, activeDates: [] },
      },
      topicStats: {
        Mathematics: {
          Algebra: {
            solved: 12,
            correct: 4,
            lastPracticedAt: '2026-12-17T10:00:00.000Z',
            lastMissedAt: '2026-12-17T10:00:00.000Z',
            correctStreak: 0,
          },
        },
      },
      dailyActivityLog: {
        '2026-12-16': {
          date: '2026-12-16',
          questionsPracticed: 20,
          correctCount: 10,
          levelsAttempted: 1,
          flawlessLevelsCleared: 0,
          subjectsPracticed: ['English Language', 'Mathematics'],
        },
        '2026-12-17': {
          date: '2026-12-17',
          questionsPracticed: 30,
          correctCount: 13,
          levelsAttempted: 2,
          flawlessLevelsCleared: 0,
          subjectsPracticed: ['English Language', 'Mathematics', 'Physics'],
        },
      },
    });
    saveRealUserProgress(progress);

    const guard = evaluateSubjectCoverageBalance(CHOSEN_SUBJECTS, progress);
    expect(guard.active).toBe(true);
    expect(guard.isEvidenceGateWindow).toBe(true);
    expect(guard.crammedSubjects).toEqual(['English Language', 'Mathematics']);
    expect(guard.unassessedSubjects.map((u) => u.subjectCanonical)).toEqual([
      'Chemistry',
      'Physics',
    ]);
    expect(guard.recommendedSubject).toBe('Chemistry');
    expect(guard.message).toContain('Day 2/5 balance check');

    const queue = buildPostLoginAdaptiveQueue(CHOSEN_SUBJECTS);
    expect(queue.coverageGuard.active).toBe(true);
    expect(queue.syllabusQueue[0].subjectCanonical).toBe('Chemistry');

    const plan = getDailyFailureDrillPlan(CHOSEN_SUBJECTS);
    expect(plan.queueStage).toBe('syllabus_advance');
    expect(plan.isFailureDriven).toBe(false);
    expect(plan.coverageGuardActive).toBe(true);
    expect(plan.subjectCanonical).toBe('Chemistry');
  });

  it('deactivates the cramming guard once Evidence Gate unlocks (>=5 days) or all subjects reach >=10 Qs and >=2 days', () => {
    const fiveDaysProgress = makeBaseProgress({
      subjectStats: {
        Mathematics: { solved: 30, correct: 12, activeDates: ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'] },
        'English Language': { solved: 0, correct: 0, activeDates: [] },
        Physics: { solved: 0, correct: 0, activeDates: [] },
        Chemistry: { solved: 0, correct: 0, activeDates: [] },
      },
      topicStats: {
        Mathematics: {
          Algebra: {
            solved: 10,
            correct: 3,
            lastPracticedAt: '2026-12-17T10:00:00.000Z',
            lastMissedAt: '2026-12-17T10:00:00.000Z',
            correctStreak: 0,
          },
        },
      },
      dailyActivityLog: {
        '2026-12-13': { date: '2026-12-13', questionsPracticed: 6, correctCount: 3, levelsAttempted: 1, flawlessLevelsCleared: 0, subjectsPracticed: ['Mathematics'] },
        '2026-12-14': { date: '2026-12-14', questionsPracticed: 6, correctCount: 3, levelsAttempted: 1, flawlessLevelsCleared: 0, subjectsPracticed: ['Mathematics'] },
        '2026-12-15': { date: '2026-12-15', questionsPracticed: 6, correctCount: 2, levelsAttempted: 1, flawlessLevelsCleared: 0, subjectsPracticed: ['Mathematics'] },
        '2026-12-16': { date: '2026-12-16', questionsPracticed: 6, correctCount: 2, levelsAttempted: 1, flawlessLevelsCleared: 0, subjectsPracticed: ['Mathematics'] },
        '2026-12-17': { date: '2026-12-17', questionsPracticed: 6, correctCount: 2, levelsAttempted: 1, flawlessLevelsCleared: 0, subjectsPracticed: ['Mathematics'] },
      },
    });
    saveRealUserProgress(fiveDaysProgress);
    expect(evaluateSubjectCoverageBalance(CHOSEN_SUBJECTS, fiveDaysProgress).active).toBe(false);
    expect(getDailyFailureDrillPlan(CHOSEN_SUBJECTS).queueStage).toBe('failure_recovery');

    const balancedDay2Progress = makeBaseProgress({
      subjectStats: {
        'English Language': { solved: 22, correct: 14, activeDates: ['2026-12-16', '2026-12-17'] },
        Mathematics: { solved: 12, correct: 8, activeDates: ['2026-12-16', '2026-12-17'] },
        Physics: { solved: 10, correct: 7, activeDates: ['2026-12-16', '2026-12-17'] },
        Chemistry: { solved: 11, correct: 6, activeDates: ['2026-12-16', '2026-12-17'] },
      },
      dailyActivityLog: {
        '2026-12-16': { date: '2026-12-16', questionsPracticed: 25, correctCount: 15, levelsAttempted: 2, flawlessLevelsCleared: 0, subjectsPracticed: CHOSEN_SUBJECTS },
        '2026-12-17': { date: '2026-12-17', questionsPracticed: 30, correctCount: 20, levelsAttempted: 2, flawlessLevelsCleared: 0, subjectsPracticed: CHOSEN_SUBJECTS },
      },
    });
    expect(evaluateSubjectCoverageBalance(CHOSEN_SUBJECTS, balancedDay2Progress).active).toBe(false);
  });

  it('records anti-stall topic cooldown only when >=5 answers were logged on partial exit', () => {
    const nowMs = Date.now();
    const fourAnswers = [
      { subject: 'Mathematics', topic: 'Algebra' },
      { subject: 'Mathematics', topic: 'Algebra' },
      { subject: 'Mathematics', topic: 'Trigonometry' },
      { subject: 'Physics', topic: 'Optics' },
    ];
    expect(recordSessionTopicCooldownsIfEligible(fourAnswers, 5, nowMs)).toBe(0);
    expect(isTopicInCooldown('Mathematics', 'Algebra', nowMs)).toBe(false);
    expect((globalThis as any).localStorage.getItem(TOPIC_COOLDOWN_KEY)).toBeNull();

    const fiveAnswers = [
      ...fourAnswers,
      { subject: 'Chemistry', topic: 'Atomic Structure' },
    ];
    expect(recordSessionTopicCooldownsIfEligible(fiveAnswers, 5, nowMs)).toBe(4);
    expect(isTopicInCooldown('Mathematics', 'Algebra', nowMs)).toBe(true);
    expect(isTopicInCooldown('Mathematics', 'Trigonometry', nowMs)).toBe(true);
    expect(isTopicInCooldown('Physics', 'Optics', nowMs)).toBe(true);
    expect(isTopicInCooldown('Chemistry', 'Atomic Structure', nowMs)).toBe(true);
  });

  it('keeps Home, SABI AI telemetry, and Recommendations aligned with Day 1-5 balance even when onboarding or blueprint targets the crammed subject', () => {
    // New user selects Mathematics as priority trouble subject during onboarding,
    // and ranks Physics lower confidence (1) than Chemistry (4) to test onboarding tie-breaking.
    writeScopedItem(
      'sabi_onboarding_v3_answers',
      JSON.stringify({
        firstName: 'Tunde',
        subjects: CHOSEN_SUBJECTS,
        prioritySubjects: ['Mathematics'],
        troubleTopics: ['Algebra'],
        subjectConfidence: {
          'English Language': 3,
          Mathematics: 1,
          Physics: 1,
          Chemistry: 4,
        },
      })
    );
    writeScopedItem(
      'sabi_practice_ai_config_v1',
      JSON.stringify({
        blueprint: {
          recommendedSubjectCanonical: 'Mathematics',
          recommendedTopic: 'Algebra',
          recommendedMinutes: 12,
        },
      })
    );

    const progress = makeBaseProgress({
      subjectStats: {
        Mathematics: { solved: 24, correct: 8, activeDates: ['2026-12-16', '2026-12-17'] },
        'English Language': { solved: 12, correct: 9, activeDates: ['2026-12-16', '2026-12-17'] },
        Physics: { solved: 0, correct: 0, activeDates: [] },
        Chemistry: { solved: 0, correct: 0, activeDates: [] },
      },
      topicStats: {
        Mathematics: {
          Algebra: {
            solved: 14,
            correct: 4,
            lastPracticedAt: '2026-12-17T10:00:00.000Z',
            lastMissedAt: '2026-12-17T10:00:00.000Z',
            correctStreak: 0,
          },
        },
      },
      dailyActivityLog: {
        '2026-12-16': {
          date: '2026-12-16',
          questionsPracticed: 18,
          correctCount: 9,
          levelsAttempted: 1,
          flawlessLevelsCleared: 0,
          subjectsPracticed: ['Mathematics', 'English Language'],
        },
        '2026-12-17': {
          date: '2026-12-17',
          questionsPracticed: 18,
          correctCount: 8,
          levelsAttempted: 1,
          flawlessLevelsCleared: 0,
          subjectsPracticed: ['Mathematics', 'English Language'],
        },
      },
    });
    saveRealUserProgress(progress);

    // 1. Adaptive queue exposes priorityStage = 'coverage_balance' and breaks 0-attempt tie
    //    between Physics (confidence 1) and Chemistry (confidence 4) using onboarding data.
    const queue = buildPostLoginAdaptiveQueue(CHOSEN_SUBJECTS);
    expect(queue.priorityStage).toBe('coverage_balance');
    expect(queue.coverageGuard.active).toBe(true);
    expect(queue.coverageGuard.recommendedSubject).toBe('Physics');
    expect(queue.failureTopics[0].subjectCanonical).toBe('Mathematics');

    // 2. Home dashboard state prioritizes Physics balance check over Mathematics onboarding & blueprint
    const dashboard = getWonderlandDashboardState();
    expect(dashboard.coverageGuardActive).toBe(true);
    expect(dashboard.recommendedSubjectCanonical).toBe('Physics');
    expect(dashboard.recommendedEvidence).toContain('Day 2/5 balance check');

    // 3. SABI AI telemetry prioritizes Physics while keeping Mathematics failure recorded
    const telemetry = buildLearnerCoachTelemetry(new Date('2026-12-17T12:00:00.000Z'));
    expect(telemetry.prioritySubjectCanonical).toBe('Physics');
    expect(telemetry.priorityQueueStage).toBe('syllabus_advance');
    expect(telemetry.topFailureTopics.some((f) => f.subjectCanonical === 'Mathematics')).toBe(true);
  });

  it('wires balanced coverage banner in Screen7, Screen5, Screen20 and partial-session cooldown in Screen8', () => {
    const screen5 = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/Screen5HomeWonderland.tsx'),
      'utf8'
    );
    const screen7 = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/Screen7ProgressWonderland.tsx'),
      'utf8'
    );
    const screen8 = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/Screen8SmartPracticeFeedWonderland.tsx'),
      'utf8'
    );
    const screen20 = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/Screen20RecommendationsWonderland.tsx'),
      'utf8'
    );

    expect(screen5).toContain('isCoverageBalanceActive');
    expect(screen5).toContain('!isCoverageBalanceActive && !hasLocalFailureFix ? boost.focusTopics[0]');
    expect(screen5).toContain('Balance Check');

    expect(screen7).toContain('evaluateSubjectCoverageBalance');
    expect(screen7).toContain('data-testid="coverage-guard-banner"');
    expect(screen7).toContain('/practice/setup?pace=smart&scope=focus&focus=');

    expect(screen8).toContain('recordSessionTopicCooldownsIfEligible(recordsRef.current)');

    expect(screen20).toContain('data-testid="recommendations-coverage-guard-banner"');
    expect(screen20).toContain('QUEUED AFTER BALANCE');
    expect(screen20).toContain('isCoverageBalance: true');
  });

  it('protects POST /api/gamification/cron/refresh-inactivity with fail-closed timing-safe SABI_INTERNAL_JOB_TOKEN auth', async () => {
    const app = createTestApp();

    // 1. Fails closed (503) when secret is not configured
    const unconfiguredRes = await request(app)
      .post('/api/gamification/cron/refresh-inactivity')
      .set('Authorization', 'Bearer any-token')
      .send({});
    expect(unconfiguredRes.status).toBe(503);
    expect(mockRpc).not.toHaveBeenCalled();

    // 2. Rejects missing or wrong token (401)
    process.env.SABI_INTERNAL_JOB_TOKEN = 'super-secret-cron-token-123';
    const missingRes = await request(app)
      .post('/api/gamification/cron/refresh-inactivity')
      .send({});
    expect(missingRes.status).toBe(401);

    const wrongRes = await request(app)
      .post('/api/gamification/cron/refresh-inactivity')
      .set('Authorization', 'Bearer wrong-token')
      .send({});
    expect(wrongRes.status).toBe(401);
    expect(mockRpc).not.toHaveBeenCalled();

    // 3. Rejects invalid body parameters (400)
    const invalidBodyRes = await request(app)
      .post('/api/gamification/cron/refresh-inactivity')
      .set('Authorization', 'Bearer super-secret-cron-token-123')
      .send({ todayWat: '17-12-2026' });
    expect(invalidBodyRes.status).toBe(400);
    expect(mockRpc).not.toHaveBeenCalled();

    // 4. Succeeds with valid Bearer token and invokes RPC with exact parameters
    mockRpc.mockResolvedValueOnce({ data: 7, error: null });
    const okBearerRes = await request(app)
      .post('/api/gamification/cron/refresh-inactivity')
      .set('Authorization', 'Bearer super-secret-cron-token-123')
      .send({ seasonKey: CURRENT_LEAGUE_SEASON_KEY, todayWat: '2026-12-18' });
    expect(okBearerRes.status).toBe(200);
    expect(okBearerRes.body.ok).toBe(true);
    expect(okBearerRes.body.seasonKey).toBe(CURRENT_LEAGUE_SEASON_KEY);
    expect(okBearerRes.body.todayWat).toBe('2026-12-18');
    expect(okBearerRes.body.updatedCount).toBe(7);
    expect(mockRpc).toHaveBeenCalledWith('refresh_stale_league_inactivity', {
      p_season_key: CURRENT_LEAGUE_SEASON_KEY,
      p_today_wat: '2026-12-18',
    });

    // 5. Also accepts X-Sabi-Job-Token header
    mockRpc.mockResolvedValueOnce({ data: 2, error: null });
    const okHeaderRes = await request(app)
      .post('/api/gamification/cron/refresh-inactivity')
      .set('X-Sabi-Job-Token', 'super-secret-cron-token-123')
      .send({});
    expect(okHeaderRes.status).toBe(200);
    expect(okHeaderRes.body.updatedCount).toBe(2);

    // 6. Returns 503 if RPC fails without leaking internal error details
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'pg internal stack detail' } });
    const rpcFailRes = await request(app)
      .post('/api/gamification/cron/refresh-inactivity')
      .set('Authorization', 'Bearer super-secret-cron-token-123')
      .send({});
    expect(rpcFailRes.status).toBe(503);
    expect(JSON.stringify(rpcFailRes.body)).not.toContain('pg internal stack detail');
  });
});
