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
} from './progressInsightsEngine';
import { getRealUserProgress, saveRealUserProgress } from './userProgressStore';
import { getWonderlandDashboardState } from './wonderlandStudentState';

describe('Stage 5 — Real Cross-User Performance League Sync', () => {
  beforeEach(() => {
    localStorage.clear();
    clearLiveLeagueRegistryForTests();
    mockGetUser.mockReset();
  });

  it('orders real users by performance (XP, then accuracy %, then questions solved, then streak) and moves promoted users cleanly across tiers', () => {
    // 3 real users in Blue League with identical 320 XP but different accuracy % and questions solved
    upsertLiveUserLeaguePerformance({
      userId: 'user-ada',
      displayName: 'Adaeze',
      totalXp: 320,
      streakDays: 3,
      questionsSolved: 30,
      correctCount: 27, // 90% accuracy
    });
    upsertLiveUserLeaguePerformance({
      userId: 'user-kemi',
      displayName: 'Kemi',
      totalXp: 320,
      streakDays: 4,
      questionsSolved: 30,
      correctCount: 21, // 70% accuracy
    });
    upsertLiveUserLeaguePerformance({
      userId: 'user-seyi',
      displayName: 'Seyi',
      totalXp: 320,
      streakDays: 2,
      questionsSolved: 40,
      correctCount: 36, // 90% accuracy, 40 solved (> Adaeze's 30 solved)
    });

    const blueMerged = mergeCrossUserLeagueRowsForTier('blue', []);
    const standings = annotateStandingsWithZones(blueMerged, 'blue', 'user-ada');

    expect(standings).toHaveLength(3);
    // Seyi: 320 XP, 90% accuracy, 40 solved -> Rank #1
    expect(standings[0].displayName).toBe('Seyi');
    expect(standings[0].rank).toBe(1);
    expect(standings[0].accuracyPercent).toBe(90);
    expect(standings[0].questionsSolved).toBe(40);

    // Adaeze (current user): 320 XP, 90% accuracy, 30 solved -> Rank #2
    expect(standings[1].displayName).toBe('Adaeze (You)');
    expect(standings[1].rank).toBe(2);
    expect(standings[1].isCurrentUser).toBe(true);
    expect(standings[1].accuracyPercent).toBe(90);
    expect(standings[1].questionsSolved).toBe(30);

    // Kemi: 320 XP, 70% accuracy, 30 solved -> Rank #3
    expect(standings[2].displayName).toBe('Kemi');
    expect(standings[2].rank).toBe(3);
    expect(standings[2].accuracyPercent).toBe(70);

    // When Seyi earns 520 XP across 2 consistent weeks at ~91% accuracy, Seyi promotes to Silver League and leaves Blue League
    const promoted = upsertLiveUserLeaguePerformance({
      userId: 'user-seyi',
      displayName: 'Seyi',
      totalXp: 520,
      streakDays: 3,
      questionsSolved: 55,
      correctCount: 50,
      consistentWeeks: 2,
    });
    expect(promoted?.leagueTier).toBe('silver');
    expect(promoted?.movement).toBe('promoted');

    const blueAfter = mergeCrossUserLeagueRowsForTier('blue', []);
    const silverAfter = mergeCrossUserLeagueRowsForTier('silver', []);
    expect(blueAfter.map(r => r.userId)).not.toContain('user-seyi');
    expect(silverAfter.map(r => r.userId)).toContain('user-seyi');
  });

  it('auto-syncs real users into the cross-user league when they sync study activity (/api/learning/activity/sync)', async () => {
    const app = express();
    app.use(express.json());
    const learningRouter = express.Router();
    registerStage3LearningRoutes(learningRouter);
    app.use('/api/learning', learningRouter);
    app.use('/api/gamification', gamificationRouter);

    // User 1 (Zainab) syncs 2 correct question attempts via /api/learning/activity/sync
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

    // User 2 (Emeka) syncs 1 question attempt via /api/learning/activity/sync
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

    // Now Emeka fetches GET /api/gamification/leagues?tier=blue — both real users are synced & ranked by performance!
    mockGetUser.mockResolvedValueOnce({
      data: { user: { id: 'real-user-emeka', email: 'emeka@example.com' } },
      error: null,
    });
    const leagueRes = await request(app)
      .get('/api/gamification/leagues?tier=blue')
      .set('Authorization', 'Bearer token-emeka');

    expect(leagueRes.status).toBe(200);
    expect(leagueRes.body.source).toBe('supabase');
    expect(leagueRes.body.standings).toHaveLength(2);
    expect(leagueRes.body.standings[0].displayName).toBe('zainab');
    expect(leagueRes.body.standings[0].rank).toBe(1);
    expect(leagueRes.body.standings[0].accuracyPercent).toBe(100);
    expect(leagueRes.body.standings[0].questionsSolved).toBe(2);
    expect(leagueRes.body.standings[0].userId).toBe('peer_1');

    expect(leagueRes.body.standings[1].displayName).toBe('emeka (You)');
    expect(leagueRes.body.standings[1].rank).toBe(2);
    expect(leagueRes.body.standings[1].isCurrentUser).toBe(true);
    expect(leagueRes.body.allTiers.blue).toHaveLength(2);
  });

  it('hydrates cached cross-user league standings across Home, Progress, and Multi-Tier League views', () => {
    localStorage.setItem('sabi_user_name', 'Ngozi');
    const prog = getRealUserProgress();
    prog.totalXp = 60;
    prog.dailyXp = 60;
    prog.subjectStats['English Language'] = { solved: 5, correct: 4, rating: 80 };
    saveRealUserProgress(prog);

    saveCachedRemoteLeagueTables(
      {
        blue: [
          {
            rank: 1,
            name: 'Tunde',
            initial: 'T',
            avatarBg: '#2563EB',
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
    expect(dashboard.leagueTier).toBe('blue');
    expect(dashboard.leagueRows).toHaveLength(2);
    expect(dashboard.leagueRows[0].name).toBe('Tunde');
    expect(dashboard.leagueRows[1].name).toBe('Ngozi (You)');

    const multiSnapshot = getMultiTierLeagueSnapshot();
    expect(multiSnapshot.syncSource).toBe('supabase');
    expect(multiSnapshot.currentRank).toBe(2);
    expect(multiSnapshot.tables.blue).toHaveLength(2);
    expect(multiSnapshot.tables.blue[0].accuracyPercent).toBe(89);
  });
});
