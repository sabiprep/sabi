// @vitest-environment jsdom
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
}

vi.mock('../../server/lib/supabaseAdmin', () => {
  const applyFilters = (rows: Array<Record<string, any>>, filters: Array<{ col: string; val: any; op: 'eq' | 'in' }>) => {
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
          return orderAsc ? (av > bv ? 1 : -1) : (av < bv ? 1 : -1);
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
        return Promise.resolve({ data: { current_streak: 2, longest_streak: 2 }, error: null });
      },
    },
  };
});

import {
  annotateStandingsWithZones,
  buildAuthoritativeLeagueRecord,
  mergeCrossUserLeagueRowsForTier,
  type RawLeagueStandingRow,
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

describe('Stage 5 & Stage 3 — Real Cross-User 5-Tier Database-Authoritative League Sync', () => {
  beforeEach(() => {
    localStorage.clear();
    resetDbState();
    mockGetUser.mockReset();
    vi.restoreAllMocks();
  });

  it('ranks users by Performance-Weighted League Score across Novice -> Challenger -> Contender -> Master -> Legend', () => {
    const ada = buildAuthoritativeLeagueRecord({
      userId: 'user-ada',
      displayName: 'Adaeze',
      totalXp: 150,
      rolling14dXp: 150,
      streakDays: 2,
      questionsSolved: 24,
      rolling14dSolved: 24,
      correctCount: 20,
      rolling14dCorrect: 20,
      accuracyPercent: 83,
      sessionsCompleted: 2,
      activeDaysCount: 2,
    })!;
    const kemi = buildAuthoritativeLeagueRecord({
      userId: 'user-kemi',
      displayName: 'Kemi',
      totalXp: 240,
      rolling14dXp: 240,
      streakDays: 2,
      questionsSolved: 40,
      rolling14dSolved: 40,
      correctCount: 6,
      rolling14dCorrect: 6,
      accuracyPercent: 15,
      sessionsCompleted: 0,
      activeDaysCount: 1,
    })!;
    const seyi = buildAuthoritativeLeagueRecord({
      userId: 'user-seyi',
      displayName: 'Seyi',
      totalXp: 180,
      rolling14dXp: 180,
      streakDays: 2,
      questionsSolved: 26,
      rolling14dSolved: 26,
      correctCount: 23,
      rolling14dCorrect: 23,
      accuracyPercent: 88,
      sessionsCompleted: 3,
      activeDaysCount: 3,
    })!;

    const dbRows: RawLeagueStandingRow[] = [ada, kemi, seyi];

    // Kemi stays in Novice; Adaeze & Seyi promote to Challenger
    const noviceRows = annotateStandingsWithZones(
      mergeCrossUserLeagueRowsForTier('novice', dbRows),
      'novice',
      'user-kemi'
    );
    expect(noviceRows).toHaveLength(1);
    expect(noviceRows[0].displayName).toBe('Kemi (You)');

    const challengerRows = annotateStandingsWithZones(
      mergeCrossUserLeagueRowsForTier('challenger', dbRows),
      'challenger',
      'user-ada'
    );
    expect(challengerRows).toHaveLength(2);
    expect(challengerRows[0].displayName).toBe('Seyi');
    expect(challengerRows[0].rank).toBe(1);
    expect(challengerRows[0].leagueScore).toBeGreaterThan(challengerRows[1].leagueScore);
    expect(challengerRows[1].displayName).toBe('Adaeze (You)');
    expect(challengerRows[1].isCurrentUser).toBe(true);

    // Seyi sustains 3 consistent weeks with verified Rolling 14d work -> rises to Legend
    const promoted = buildAuthoritativeLeagueRecord({
      userId: 'user-seyi',
      displayName: 'Seyi',
      totalXp: 1400,
      rolling14dXp: 1400,
      streakDays: 15,
      questionsSolved: 140,
      rolling14dSolved: 140,
      correctCount: 120,
      rolling14dCorrect: 120,
      sessionsCompleted: 10,
      consistentWeeks: 3,
      activeDaysCount: 14,
      previousTierOverride: seyi.leagueTier,
    })!;
    expect(promoted.leagueTier).toBe('legend');
    expect(promoted.movement).toBe('promoted');

    const updatedDbRows: RawLeagueStandingRow[] = [ada, kemi, promoted];
    expect(mergeCrossUserLeagueRowsForTier('challenger', updatedDbRows).map((r) => r.userId)).not.toContain('user-seyi');
    expect(mergeCrossUserLeagueRowsForTier('legend', updatedDbRows).map((r) => r.userId)).toContain('user-seyi');
  });

  it('auto-syncs real users via /api/learning/activity/sync into league_season_standings and exposes all 5 tiers at /api/gamification/league', async () => {
    const app = express();
    app.use(express.json());
    const learningRouter = express.Router();
    registerStage3LearningRoutes(learningRouter);
    app.use('/api/learning', learningRouter);
    app.use('/api/gamification', gamificationRouter);

    // User 1 (Zainab) syncs 2 correct question attempts
    mockGetUser.mockResolvedValue({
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
    mockGetUser.mockResolvedValue({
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

    // User 3 (Chidi) has verified Challenger performance stored in Supabase tables
    const todayWat = new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
    const yesterdayWat = new Date(Date.now() + 3600_000 - 86_400_000).toISOString().slice(0, 10);
    dbState.profiles.push({ id: 'real-user-chidi', full_name: 'Chidi Okafor' });
    dbState.dailyUsage.push(
      {
        user_id: 'real-user-chidi',
        activity_date: todayWat,
        questions_practiced: 15,
        correct_count: 13,
        xp_earned: 80,
        study_seconds: 900,
        sessions_completed: 2,
      },
      {
        user_id: 'real-user-chidi',
        activity_date: yesterdayWat,
        questions_practiced: 12,
        correct_count: 11,
        xp_earned: 70,
        study_seconds: 700,
        sessions_completed: 1,
      }
    );
    dbState.streakStates.push({
      user_id: 'real-user-chidi',
      current_streak: 3,
      longest_streak: 3,
      last_activity_date: todayWat,
    });

    mockGetUser.mockResolvedValue({
      data: { user: { id: 'real-user-chidi', email: 'chidi@example.com' } },
      error: null,
    });
    const directSyncRes = await request(app)
      .post('/api/gamification/league/sync')
      .set('Authorization', 'Bearer token-chidi')
      .send({
        displayName: 'Chidi',
      });
    expect(directSyncRes.status).toBe(200);
    expect(directSyncRes.body.tier).toBe('challenger');
    expect(directSyncRes.body.leagueScore).toBeGreaterThanOrEqual(220);

    // Emeka fetches GET /api/gamification/league?tier=novice — sees Zainab #1, Emeka #2, and all 5 tiers returned!
    mockGetUser.mockResolvedValue({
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
          inactivityStatus: 'active',
          inactivityDays: 0,
          inactivityWarning: null,
          decayMultiplier: 1,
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
    expect(dispatchSpy.mock.calls.some((args) => (args[0] as Event)?.type === 'sabi-league-updated')).toBe(true);
  });
});
