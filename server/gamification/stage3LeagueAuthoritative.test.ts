import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SEED_QUESTIONS } from '../../src/data/questions';

const mockGetUser = vi.fn();

const dbState = {
  seasonStandings: [] as Array<Record<string, any>>,
  legacyStandings: [] as Array<Record<string, any>>,
  dailyUsage: [] as Array<Record<string, any>>,
  activityEvents: [] as Array<Record<string, any>>,
  topicMastery: [] as Array<Record<string, any>>,
  xpLedger: [] as Array<Record<string, any>>,
  profiles: [] as Array<Record<string, any>>,
  streakStates: [] as Array<Record<string, any>>,
  questionBank: [] as Array<Record<string, any>>,
};

function resetDbState() {
  dbState.seasonStandings = [];
  dbState.legacyStandings = [];
  dbState.dailyUsage = [];
  dbState.activityEvents = [];
  dbState.topicMastery = [];
  dbState.xpLedger = [];
  dbState.profiles = [];
  dbState.streakStates = [];
  dbState.questionBank = [];
}

vi.mock('../lib/supabaseAdmin', () => {
  const applyFilters = (
    rows: Array<Record<string, any>>,
    filters: Array<{ col: string; val: any; op: 'eq' | 'in' }>
  ) => {
    return rows.filter((row) =>
      filters.every((f) => {
        if (f.op === 'eq') return row[f.col] === f.val;
        if (f.op === 'in') return Array.isArray(f.val) && f.val.includes(row[f.col]);
        return true;
      })
    );
  };

  const makeTableQuery = (table: string) => {
    const filters: Array<{ col: string; val: any; op: 'eq' | 'in' }> = [];
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitCount: number | null = null;

    const getTableArray = (): Array<Record<string, any>> => {
      if (table === 'league_season_standings') return dbState.seasonStandings;
      if (table === 'student_league_standings') return dbState.legacyStandings;
      if (table === 'student_daily_usage') return dbState.dailyUsage;
      if (table === 'student_activity_events') return dbState.activityEvents;
      if (table === 'student_topic_mastery') return dbState.topicMastery;
      if (table === 'student_xp_ledger') return dbState.xpLedger;
      if (table === 'profiles') return dbState.profiles;
      if (table === 'student_streak_state') return dbState.streakStates;
      if (table === 'question_bank') return dbState.questionBank;
      return [];
    };

    const executeSelect = () => {
      let rows = applyFilters(getTableArray(), filters);
      if (orderCol) {
        const col = orderCol;
        rows = [...rows].sort((a, b) => {
          const av = a[col] ?? 0;
          const bv = b[col] ?? 0;
          if (av === bv) return 0;
          return orderAsc ? (av > bv ? 1 : -1) : av < bv ? 1 : -1;
        });
      }
      if (typeof limitCount === 'number') {
        rows = rows.slice(0, limitCount);
      }
      return { data: rows, error: null };
    };

    const builder: any = {
      select: () => builder,
      eq: (col: string, val: any) => {
        filters.push({ col, val, op: 'eq' });
        return builder;
      },
      in: (col: string, val: any) => {
        filters.push({ col, val, op: 'in' });
        return builder;
      },
      lt: () => builder,
      ilike: () => builder,
      order: (col: string, opts?: { ascending?: boolean }) => {
        orderCol = col;
        orderAsc = opts?.ascending !== false;
        return builder;
      },
      limit: (n: number) => {
        limitCount = n;
        return builder;
      },
      maybeSingle: () => {
        const res = executeSelect();
        return Promise.resolve({ data: res.data[0] || null, error: null });
      },
      single: () => {
        const res = executeSelect();
        return Promise.resolve({ data: res.data[0] || null, error: null });
      },
      then: (resolve: any, reject: any) => Promise.resolve(executeSelect()).then(resolve, reject),
      upsert: (payload: any, opts?: { onConflict?: string }) => {
        const target = getTableArray();
        const items = Array.isArray(payload) ? payload : [payload];
        const conflictCols = (opts?.onConflict || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

        for (const item of items) {
          if (conflictCols.length > 0) {
            const idx = target.findIndex((existing) =>
              conflictCols.every((c) => existing[c] === item[c])
            );
            if (idx >= 0) {
              target[idx] = { ...target[idx], ...item };
              continue;
            }
          }
          target.push({ ...item });
        }
        return Promise.resolve({ data: items, error: null });
      },
      insert: (payload: any) => {
        const target = getTableArray();
        const items = Array.isArray(payload) ? payload : [payload];
        for (const item of items) {
          target.push({ ...item });
        }
        return Promise.resolve({ data: items, error: null });
      },
    };
    return builder;
  };

  return {
    supabaseAdmin: {
      auth: {
        getUser: (...args: any[]) => mockGetUser(...args),
      },
      from: (table: string) => makeTableQuery(table),
      rpc: (fnName: string) => {
        if (fnName === 'refresh_stale_league_inactivity') {
          return Promise.resolve({ data: 0, error: null });
        }
        return Promise.resolve({ data: { current_streak: 1, longest_streak: 1 }, error: null });
      },
    },
  };
});

import gamificationRouter from './routes';
import {
  CURRENT_LEAGUE_SEASON_KEY,
  computeLeagueMetricsFromUsageRows,
  computePerformanceWeightedLeagueScore,
  computeRolling14dEventSignals,
  resolveAuthoritativeLeagueTier,
  resolveLeagueInactivityState,
} from './leagueService';
import { getLagosIsoDate, registerStage3LearningRoutes, shiftIsoDate } from '../learning/activitySync';

function createTestApp() {
  const app = express();
  app.use(express.json());
  const learningRouter = express.Router();
  registerStage3LearningRoutes(learningRouter);
  app.use('/api/learning', learningRouter);
  app.use('/api/gamification', gamificationRouter);
  return app;
}

describe('Stage 3 — Server-Authoritative Leagues, Inactivity Decay & Server-Side CBT/Custom Grading', () => {
  beforeEach(() => {
    resetDbState();
    mockGetUser.mockReset();
  });

  it('removes volatile cross-user in-memory Map and 2000-row scan, backed by indexed league_season_standings SQL migration', () => {
    const leagueServiceSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'server/gamification/leagueService.ts'),
      'utf8'
    );
    const gamificationRoutesSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'server/gamification/routes.ts'),
      'utf8'
    );
    const migrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261212100000_stage3_league_season_standings.sql'),
      'utf8'
    );
    const cbtScreenSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/Screen14CbtExamWonderland.tsx'),
      'utf8'
    );

    expect(leagueServiceSrc).not.toContain('liveCrossUserLeagueRegistry');
    expect(leagueServiceSrc).not.toContain('clearLiveLeagueRegistryForTests');
    expect(gamificationRoutesSrc).not.toContain('.limit(2000)');
    expect(gamificationRoutesSrc).toContain('league_season_standings');

    expect(migrationSql).toContain('CREATE TABLE IF NOT EXISTS public.league_season_standings');
    expect(migrationSql).toContain('refresh_stale_league_inactivity');
    expect(migrationSql).toContain('idx_league_season_standings_division_rank');

    // Stage 3 180Q hydration completeness guard present in CBT runner
    expect(cbtScreenSrc).toContain('gradeCbtExamAuthoritative');
    expect(cbtScreenSrc).toContain('getCbtAvailabilityReport');
    expect(cbtScreenSrc).toContain('expectedFloor');
    expect(cbtScreenSrc).toContain('hydrationError');
  });

  it('computes Rolling 14-Day Verified XP × Accuracy, difficulty weights (twin1 < twin2 < twin3), CBT mocks, and multi-week tier gates', () => {
    const today = getLagosIsoDate();
    const staleDate = shiftIsoDate(today, -20);
    const recentDate = shiftIsoDate(today, -2);

    // Events older than 14 days must drop out of Rolling 14d metrics
    const usageMetrics = computeLeagueMetricsFromUsageRows(
      [
        {
          activityDate: staleDate,
          questionsPracticed: 100,
          correctCount: 95,
          xpEarned: 400,
          studySeconds: 3600,
          sessionsCompleted: 5,
        },
        {
          activityDate: recentDate,
          questionsPracticed: 20,
          correctCount: 16,
          xpEarned: 60,
          studySeconds: 900,
          sessionsCompleted: 2,
        },
      ],
      today
    );
    expect(usageMetrics.rolling14dSolved).toBe(20);
    expect(usageMetrics.rolling14dCorrect).toBe(16);
    expect(usageMetrics.rolling14dXp).toBe(60);
    expect(usageMetrics.rolling14dAccuracy).toBe(80);

    // Difficulty weighting: twin3 (1.2) > twin2 (1.0) > twin1 (0.85)
    const twinSignals = computeRolling14dEventSignals(
      [
        { event_type: 'question_attempt', mode: 'smart', is_correct: true, variant: 'twin1', xp_awarded: 1, activity_date_wat: recentDate },
        { event_type: 'question_attempt', mode: 'smart', is_correct: true, variant: 'twin2', xp_awarded: 1, activity_date_wat: recentDate },
        { event_type: 'question_attempt', mode: 'smart', is_correct: true, variant: 'twin3', xp_awarded: 1, activity_date_wat: recentDate },
        { event_type: 'session_completed', mode: 'cbt', xp_awarded: 20, activity_date_wat: recentDate },
      ],
      today
    );
    expect(twinSignals.difficultyWeightedCorrect).toBeCloseTo(3.05, 2);
    expect(twinSignals.rolling14dCbtMocks).toBe(1);

    const easyScore = computePerformanceWeightedLeagueScore({
      rolling14dXp: 200,
      rolling14dSolved: 25,
      rolling14dCorrect: 20,
      difficultyWeightedCorrect: 20 * 0.85,
      accuracyPercent: 80,
      rolling14dCbtMocks: 0,
      sessionsCompleted: 2,
      streakDays: 2,
      consistentWeeks: 0,
      rolling14dActiveDays: 2,
    });
    const hardCbtScore = computePerformanceWeightedLeagueScore({
      rolling14dXp: 200,
      rolling14dSolved: 25,
      rolling14dCorrect: 20,
      difficultyWeightedCorrect: 20 * 1.2,
      accuracyPercent: 80,
      rolling14dCbtMocks: 1,
      sessionsCompleted: 2,
      streakDays: 2,
      consistentWeeks: 0,
      rolling14dActiveDays: 2,
    });
    expect(hardCbtScore).toBeGreaterThan(easyScore);

    // High score without multi-week consistency cannot skip into Contender/Master/Legend
    const blockedMaster = resolveAuthoritativeLeagueTier({
      rolling14dXp: 900,
      totalXp: 900,
      rolling14dSolved: 100,
      questionsSolved: 100,
      rolling14dCorrect: 85,
      accuracyPercent: 85,
      sessionsCompleted: 8,
      consistentWeeks: 1,
      leagueScore: 1400,
      previousTier: 'contender',
    });
    expect(blockedMaster.tier).toBe('contender');
  });

  it('persists and exposes 7-day warning, 10-day -15% decay, and 14-day demotion across reads and syncs', async () => {
    expect(resolveLeagueInactivityState(6).inactivityStatus).toBe('active');
    expect(resolveLeagueInactivityState(7).inactivityStatus).toBe('warning_7d');
    expect(resolveLeagueInactivityState(10).inactivityStatus).toBe('decay_10d');
    expect(resolveLeagueInactivityState(10).decayMultiplier).toBe(0.85);
    expect(resolveLeagueInactivityState(14).inactivityStatus).toBe('demoted_14d');
    expect(resolveLeagueInactivityState(14).decayMultiplier).toBe(0.7);

    const today = getLagosIsoDate();
    const tenDaysAgo = shiftIsoDate(today, -10);
    const fourteenDaysAgo = shiftIsoDate(today, -14);

    // Zero verified DB activity ignores forged client claims & stays unranked
    const app = createTestApp();
    mockGetUser.mockResolvedValue({
      data: { user: { id: 'spoof-user', email: 'spoof@example.com' } },
      error: null,
    });
    const spoofRes = await request(app)
      .post('/api/gamification/league/sync')
      .set('Authorization', 'Bearer token-spoof')
      .send({
        totalXp: 99999,
        questionsSolved: 5000,
        correctCount: 5000,
        accuracyPercent: 100,
      });
    expect(spoofRes.status).toBe(200);
    expect(spoofRes.body.tier).toBe('unranked');
    expect(spoofRes.body.leagueScore).toBe(0);

    // Seed an active Master user who went 14 days inactive in `league_season_standings`
    dbState.seasonStandings.push({
      season_key: CURRENT_LEAGUE_SEASON_KEY,
      user_id: 'inactive-master',
      display_name: 'Kola',
      avatar_color: '#711AE3',
      league_tier: 'master',
      previous_tier: 'master',
      movement: 'stayed',
      league_score: 1300,
      rolling_14d_xp: 700,
      rolling_14d_solved: 90,
      rolling_14d_correct: 75,
      rolling_14d_accuracy: 83,
      difficulty_weighted_correct: 80,
      rolling_14d_active_days: 6,
      rolling_14d_cbt_mocks: 2,
      sessions_completed: 6,
      consistent_weeks: 2,
      streak_days: 0,
      weekly_xp: 700,
      total_xp: 900,
      inactivity_days: 14,
      inactivity_status: 'active',
      decay_multiplier: 1.0,
      last_active_date: fourteenDaysAgo,
    });

    // Also verify a 10-day inactive Contender sees -15% decay warning on GET /api/gamification/league
    dbState.seasonStandings.push({
      season_key: CURRENT_LEAGUE_SEASON_KEY,
      user_id: 'decay-contender',
      display_name: 'Bola',
      avatar_color: '#2563EB',
      league_tier: 'contender',
      previous_tier: 'challenger',
      movement: 'promoted',
      league_score: 700,
      rolling_14d_xp: 400,
      rolling_14d_solved: 50,
      rolling_14d_correct: 40,
      rolling_14d_accuracy: 80,
      difficulty_weighted_correct: 42,
      rolling_14d_active_days: 5,
      rolling_14d_cbt_mocks: 1,
      sessions_completed: 4,
      consistent_weeks: 1,
      streak_days: 0,
      weekly_xp: 400,
      total_xp: 400,
      inactivity_days: 10,
      inactivity_status: 'active',
      decay_multiplier: 1.0,
      last_active_date: tenDaysAgo,
    });

    mockGetUser.mockResolvedValue({
      data: { user: { id: 'inactive-master', email: 'kola@example.com' } },
      error: null,
    });
    const demotedRead = await request(app)
      .get('/api/gamification/league?tier=contender')
      .set('Authorization', 'Bearer token-kola');
    expect(demotedRead.status).toBe(200);
    expect(demotedRead.body.inactivityStatus).toBe('demoted_14d');
    expect(demotedRead.body.decayMultiplier).toBe(0.7);
    expect(demotedRead.body.currentUserTier).toBe('contender');
    expect(demotedRead.body.inactivityWarning).toContain('demoted');

    mockGetUser.mockResolvedValue({
      data: { user: { id: 'decay-contender', email: 'bola@example.com' } },
      error: null,
    });
    const decayRead = await request(app)
      .get('/api/gamification/league?tier=contender')
      .set('Authorization', 'Bearer token-bola');
    expect(decayRead.status).toBe(200);
    expect(decayRead.body.inactivityStatus).toBe('decay_10d');
    expect(decayRead.body.decayMultiplier).toBe(0.85);
    expect(decayRead.body.inactivityWarning).toContain('-15%');
  });

  it('grades CBT & Custom sessions strictly server-side, rejects spoofed XP/score payloads, prevents double-crediting, and updates league_season_standings', async () => {
    const app = createTestApp();
    mockGetUser.mockResolvedValue({
      data: { user: { id: 'student-grade-1', email: 'amaka@example.com' } },
      error: null,
    });

    const sampleQuestions = SEED_QUESTIONS.slice(0, 4);
    expect(sampleQuestions).toHaveLength(4);
    const wrongOptionFor = (ans: 'A' | 'B' | 'C' | 'D'): 'A' | 'B' | 'C' | 'D' =>
      ans === 'A' ? 'B' : 'A';

    // 1. Strict schema rejects tampered client score / XP claims
    const tamperedRes = await request(app)
      .post('/api/learning/cbt/grade')
      .set('Authorization', 'Bearer token-amaka')
      .send({
        sessionRunId: 'cbt-tampered-1',
        preset: 'quick_40',
        sourceMode: 'shuffle',
        durationUsedSeconds: 180,
        timeLimitSeconds: 1800,
        scaledUtme400: 400,
        xpAwarded: 99999,
        items: [{ questionId: `${sampleQuestions[0].id}-cbt-0`, selectedOption: 'A' }],
      });
    expect(tamperedRes.status).toBe(400);

    // 2. Valid CBT grade call verifies answers strictly on server (2 right, 2 wrong -> 50% / 200 UTME or exact server calculation)
    const cbtRes = await request(app)
      .post('/api/learning/cbt/grade')
      .set('Authorization', 'Bearer token-amaka')
      .send({
        sessionRunId: 'cbt-real-run-1',
        preset: 'quick_40',
        sourceMode: 'shuffle',
        durationUsedSeconds: 240,
        timeLimitSeconds: 1800,
        subjects: sampleQuestions.map((q) => q.subject),
        items: sampleQuestions.map((q, idx) => ({
          questionId: `${q.id}-cbt-${idx}`,
          selectedOption: idx < 2 ? q.answer : wrongOptionFor(q.answer),
          subject: q.subject,
          topic: q.topic,
        })),
      });

    expect(cbtRes.status).toBe(200);
    expect(cbtRes.body.authoritative).toBe(true);
    expect(cbtRes.body.result.correctCount).toBe(2);
    expect(cbtRes.body.result.totalQuestions).toBe(4);
    expect(cbtRes.body.result.accuracyPercent).toBe(50);
    expect(cbtRes.body.xpAwarded).toBeGreaterThan(0);
    expect(cbtRes.body.xpAwarded).toBeLessThanOrEqual(15); // server mini cap enforced!
    expect(dbState.seasonStandings.length).toBeGreaterThanOrEqual(1);
    const savedStanding = dbState.seasonStandings.find((r) => r.user_id === 'student-grade-1');
    expect(savedStanding?.league_score).toBeGreaterThan(0);
    expect(savedStanding?.rolling_14d_cbt_mocks).toBe(1);

    // 3. Replaying identical sessionRunId must be idempotent (0 duplicate XP awarded)
    const replayRes = await request(app)
      .post('/api/learning/cbt/grade')
      .set('Authorization', 'Bearer token-amaka')
      .send({
        sessionRunId: 'cbt-real-run-1',
        preset: 'quick_40',
        sourceMode: 'shuffle',
        durationUsedSeconds: 240,
        timeLimitSeconds: 1800,
        subjects: sampleQuestions.map((q) => q.subject),
        items: sampleQuestions.map((q, idx) => ({
          questionId: `${q.id}-cbt-${idx}`,
          selectedOption: idx < 2 ? q.answer : wrongOptionFor(q.answer),
          subject: q.subject,
          topic: q.topic,
        })),
      });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.xpAwarded).toBe(0);

    // 4. Server-authoritative Custom Practice grading verifies answers & updates summary
    const customRes = await request(app)
      .post('/api/learning/custom/grade')
      .set('Authorization', 'Bearer token-amaka')
      .send({
        sessionRunId: 'custom-real-run-1',
        subjects: [sampleQuestions[0].subject, sampleQuestions[1].subject],
        durationUsedSeconds: 120,
        items: [
          {
            questionId: sampleQuestions[0].id,
            selectedOption: sampleQuestions[0].answer,
            subject: sampleQuestions[0].subject,
            topic: sampleQuestions[0].topic,
          },
          {
            questionId: sampleQuestions[1].id,
            selectedOption: wrongOptionFor(sampleQuestions[1].answer),
            subject: sampleQuestions[1].subject,
            topic: sampleQuestions[1].topic,
          },
        ],
      });
    expect(customRes.status).toBe(200);
    expect(customRes.body.authoritative).toBe(true);
    expect(customRes.body.result.correctCount).toBe(1);
    expect(customRes.body.result.totalQuestions).toBe(2);
    expect(customRes.body.result.accuracyPercent).toBe(50);
    expect(customRes.body.result.items[0].isCorrect).toBe(true);
    expect(customRes.body.result.items[1].isCorrect).toBe(false);
  });
});
