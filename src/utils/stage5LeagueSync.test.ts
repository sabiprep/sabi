// @vitest-environment jsdom
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetUser = vi.fn();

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
        if (table === 'student_activity_events') {
          return {
            select: () => ({
              eq: () => ({
                in: () => Promise.resolve({ data: [], error: null }),
              }),
            }),
            upsert: () => Promise.resolve({ data: null, error: null }),
          };
        }
        return createChain({ data: [], error: null });
      },
      rpc: () => Promise.resolve({ data: { current_streak: 2, longest_streak: 2 }, error: null }),
    },
  };
});

import {
  annotateStandingsWithZones,
  clearLiveLeagueRegistryForTests,
  mergeCrossUserLeagueRowsForTier,
  upsertLiveUserLeaguePerformance,
} from '../../server/gamification/leagueService';
import gamificationRouter from '../../server/gamification/routes';
import { registerStage3LearningRoutes } from '../../server/learning/activitySync';
import {
  getMultiTierLeagueSnapshot,
  saveCachedRemoteLeagueTables,
  syncGamificationSnapshot,
} from './progressInsightsEngine';
import { getRealUserProgress, saveRealUserProgress } from './userProgressStore';
import { getWonderlandDashboardState } from './wonderlandStudentState';

describe('Stage 5 — Real Cross-User 5-Tier Performance League Sync', () => {
  beforeEach(() => {
    localStorage.clear();
    clearLiveLeagueRegistryForTests();
    mockGetUser.mockReset();
    vi.restoreAllMocks();
  });

  it('ranks users by Performance-Weighted League Score across Novice -> Challenger -> Contender -> Master -> Legend', () => {
    // 3 real users in Novice League: Kemi clicks randomly with low accuracy; Seyi and Adaeze solve accurately
    upsertLiveUserLeaguePerformance({
      userId: 'user-ada',
      displayName: 'Adaeze',
      totalXp: 120,
      streakDays: 2,
      questionsSolved: 15,
      correctCount: 13, // 87% accuracy
      sessionsCompleted: 2,
      activeDaysCount: 2,
    });
    upsertLiveUserLeaguePerformance({
      userId: 'user-kemi',
      displayName: 'Kemi',
      totalXp: 240, // higher raw XP, but low verified accuracy (click grinding)
      streakDays: 2,
      questionsSolved: 40,
      correctCount: 6, // 15% accuracy
      sessionsCompleted: 0,
      activeDaysCount: 1,
    });
    upsertLiveUserLeaguePerformance({
      userId: 'user-seyi',
      displayName: 'Seyi',
      totalXp: 120,
      streakDays: 2,
      questionsSolved: 18,
      correctCount: 16, // 89% accuracy + 2 sessions -> higher performance score than Adaeze
      sessionsCompleted: 2,
      activeDaysCount: 2,
    });

    // Wait: both Seyi (160 + 112 + 50 + 50 = 372 -> Challenger!) and Adaeze (130 + 90 + 50 + 50 = 320 -> Challenger!) promote to Challenger, while Kemi stays in Novice!
    const noviceRows = annotateStandingsWithZones(
      mergeCrossUserLeagueRowsForTier('novice', []),
      'novice',
      'user-kemi'
    );
    expect(noviceRows).toHaveLength(1);
    expect(noviceRows[0].displayName).toBe('Kemi (You)');

    const challengerRows = annotateStandingsWithZones(
      mergeCrossUserLeagueRowsForTier('challenger', []),
      'challenger',
      'user-ada'
    );
    expect(challengerRows).toHaveLength(2);
    expect(challengerRows[0].displayName).toBe('Seyi');
    expect(challengerRows[0].rank).toBe(1);
    expect(challengerRows[0].leagueScore).toBeGreaterThan(challengerRows[1].leagueScore);
    expect(challengerRows[1].displayName).toBe('Adaeze (You)');
    expect(challengerRows[1].isCurrentUser).toBe(true);

    // Seyi sustains 3 consistent weeks with 120/140 correct + 10 sessions -> rises through Contender -> Master -> Legend
    const promoted = upsertLiveUserLeaguePerformance({
      userId: 'user-seyi',
      displayName: 'Seyi',
      totalXp: 1400,
      streakDays: 15,
      questionsSolved: 140,
      correctCount: 120,
      sessionsCompleted: 10,
      consistentWeeks: 3,
      activeDaysCount: 15,
    });
    expect(promoted?.leagueTier).toBe('legend');
    expect(promoted?.movement).toBe('promoted');
    expect(mergeCrossUserLeagueRowsForTier('challenger', []).map(r => r.userId)).not.toContain('user-seyi');
    expect(mergeCrossUserLeagueRowsForTier('legend', []).map(r => r.userId)).toContain('user-seyi');
  });

  it('auto-syncs real users via /api/learning/activity/sync and exposes all 5 tiers at /api/gamification/league', async () => {
    const app = express();
    app.use(express.json());
    const learningRouter = express.Router();
    registerStage3LearningRoutes(learningRouter);
    app.use('/api/learning', learningRouter);
    app.use('/api/gamification', gamificationRouter);

    // User 1 (Zainab) syncs 2 correct question attempts
    mockGetUser.mockResolvedValueOnce({
      data: { user: { id: 'real-user-zainab', email: 'zainab@example.com' } },
      error: null,
    });
    const syncRes1 = await request(app)
      .post('/api/learning/activity/sync')
      .set('Authorization', 'Bearer token-zainab')
      .send({
        events: [
          {
            clientEventId: 'zainab-ev-1',
            eventType: 'question_attempt',
            mode: 'smart',
            questionId: 'q-1',
            subject: 'Physics',
            topic: 'Mechanics',
            selectedOption: 'A',
            isCorrect: true,
            elapsedSeconds: 20,
            comboMultiplier: 2,
          },
          {
            clientEventId: 'zainab-ev-2',
            eventType: 'question_attempt',
            mode: 'smart',
            questionId: 'q-2',
            subject: 'Physics',
            topic: 'Optics',
            selectedOption: 'B',
            isCorrect: true,
            elapsedSeconds: 20,
            comboMultiplier: 2,
          },
        ],
      });
    expect(syncRes1.status).toBe(200);

    // User 2 (Emeka) syncs 1 missed question attempt
    mockGetUser.mockResolvedValueOnce({
      data: { user: { id: 'real-user-emeka', email: 'emeka@example.com' } },
      error: null,
    });
    const syncRes2 = await request(app)
      .post('/api/learning/activity/sync')
      .set('Authorization', 'Bearer token-emeka')
      .send({
        events: [
          {
            clientEventId: 'emeka-ev-1',
            eventType: 'question_attempt',
            mode: 'smart',
            questionId: 'q-3',
            subject: 'Chemistry',
            topic: 'Acids',
            selectedOption: 'C',
            isCorrect: false,
            elapsedSeconds: 15,
            comboMultiplier: 1,
          },
        ],
      });
    expect(syncRes2.status).toBe(200);

    // User 3 (Chidi) posts directly via /api/gamification/league/sync with Challenger performance
    mockGetUser.mockResolvedValueOnce({
      data: { user: { id: 'real-user-chidi', email: 'chidi@example.com' } },
      error: null,
    });
    const directSyncRes = await request(app)
      .post('/api/gamification/league/sync')
      .set('Authorization', 'Bearer token-chidi')
      .send({
        totalXp: 150,
        streakDays: 3,
        questionsSolved: 25,
        correctCount: 22,
        sessionsCompleted: 3,
        accuracyPercent: 88,
        consistentWeeks: 0,
        activeDaysCount: 3,
        displayName: 'Chidi',
      });
    expect(directSyncRes.status).toBe(200);
    expect(directSyncRes.body.tier).toBe('challenger');
    expect(directSyncRes.body.leagueScore).toBeGreaterThanOrEqual(220);

    // Emeka fetches GET /api/gamification/league?tier=novice — sees Zainab #1, Emeka #2, and all 5 tiers returned!
    mockGetUser.mockResolvedValueOnce({
      data: { user: { id: 'real-user-emeka', email: 'emeka@example.com' } },
      error: null,
    });
    const leagueRes = await request(app)
      .get('/api/gamification/league?tier=novice')
      .set('Authorization', 'Bearer token-emeka');

    expect(leagueRes.status).toBe(200);
    expect(leagueRes.body.source).toBe('supabase');
    expect(leagueRes.body.standings).toHaveLength(2);
    expect(leagueRes.body.standings[0].displayName).toBe('zainab');
    expect(leagueRes.body.standings[0].rank).toBe(1);
    expect(leagueRes.body.standings[0].leagueScore).toBeGreaterThan(
      leagueRes.body.standings[1].leagueScore
    );
    expect(leagueRes.body.standings[0].userId).toBe('peer_1');

    expect(leagueRes.body.standings[1].displayName).toBe('emeka (You)');
    expect(leagueRes.body.standings[1].rank).toBe(2);
    expect(leagueRes.body.standings[1].isCurrentUser).toBe(true);
    expect(Object.keys(leagueRes.body.allTiers)).toEqual([
      'novice',
      'challenger',
      'contender',
      'master',
      'legend',
    ]);
    expect(leagueRes.body.allTiers.challenger).toHaveLength(1);
    expect(leagueRes.body.allTiers.challenger[0].displayName).toBe('Chidi');
  });

  it('hydrates cached cross-user 5-tier standings across Home, Progress, and League views', () => {
    localStorage.setItem('sabi_user_name', 'Ngozi');
    const prog = getRealUserProgress();
    prog.totalXp = 60;
    prog.dailyXp = 60;
    prog.subjectStats['English Language'] = { solved: 5, correct: 4, rating: 80 };
    saveRealUserProgress(prog);

    saveCachedRemoteLeagueTables(
      {
        novice: [
          {
            rank: 1,
            name: 'Tunde',
            initial: 'T',
            avatarBg: '#2563EB',
            leagueScore: 210,
            xp: 180,
            questionsSolved: 18,
            accuracyPercent: 89,
            streakDays: 4,
            isCurrentUser: false,
            zone: 'promote',
          },
          {
            rank: 2,
            name: 'Ngozi (You)',
            initial: 'N',
            avatarBg: '#711AE3',
            leagueScore: 109,
            xp: 60,
            questionsSolved: 5,
            accuracyPercent: 80,
            streakDays: 1,
            isCurrentUser: true,
            zone: 'safe',
          },
        ],
      },
      'supabase'
    );

    const dashboard = getWonderlandDashboardState();
    expect(dashboard.leagueTier).toBe('novice');
    expect(dashboard.leagueRows).toHaveLength(2);
    expect(dashboard.leagueRows[0].name).toBe('Tunde');
    expect(dashboard.leagueRows[1].name).toBe('Ngozi (You)');

    const multiSnapshot = getMultiTierLeagueSnapshot();
    expect(multiSnapshot.syncSource).toBe('supabase');
    expect(multiSnapshot.currentRank).toBe(2);
    expect(multiSnapshot.tables.novice).toHaveLength(2);
    expect(multiSnapshot.tables.novice[0].accuracyPercent).toBe(89);
  });

  it('syncGamificationSnapshot posts user snapshot and dispatches sabi-league-updated', async () => {
    localStorage.setItem('sabi_user_name', 'Ifeoma');
    const prog = getRealUserProgress();
    prog.totalXp = 80;
    prog.streakDays = 2;
    prog.subjectStats['Chemistry'] = { solved: 10, correct: 9, rating: 90 };
    saveRealUserProgress(prog);

    const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ status: 'synced', tier: 'novice', leagueScore: 180 }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          source: 'supabase',
          currentUserTier: 'novice',
          currentUserScore: 180,
          standings: [
            {
              rank: 1,
              displayName: 'Ifeoma (You)',
              initial: 'I',
              avatarColor: '#711AE3',
              leagueScore: 180,
              xp: 80,
              questionsSolved: 10,
              accuracyPercent: 90,
              streakDays: 2,
              isCurrentUser: true,
              zone: 'promote',
            },
          ],
          allTiers: {
            novice: [
              {
                rank: 1,
                displayName: 'Ifeoma (You)',
                initial: 'I',
                avatarColor: '#711AE3',
                leagueScore: 180,
                xp: 80,
                questionsSolved: 10,
                accuracyPercent: 90,
                streakDays: 2,
                isCurrentUser: true,
                zone: 'promote',
              },
            ],
            challenger: [],
            contender: [],
            master: [],
            legend: [],
          },
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const synced = await syncGamificationSnapshot('novice');
    expect(synced.source).toBe('supabase');
    expect(synced.currentTier).toBe('novice');
    expect(synced.currentScore).toBe(180);
    expect(synced.standings).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/gamification/league/sync');
    expect(String(fetchMock.mock.calls[1][0])).toContain('/api/gamification/league?tier=novice');
    expect(dispatchSpy.mock.calls.some(args => (args[0] as Event)?.type === 'sabi-league-updated')).toBe(true);
  });
});
