import { timingSafeEqual } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabaseAdmin';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { requireRole } from '../middleware/requireRole';
import { validateBody } from '../middleware/validate';
import { getXPBalance } from './service';
import {
  annotateStandingsWithZones,
  buildAuthoritativeLeagueRecord,
  computeLeagueMetricsFromUsageRows,
  computeRolling14dEventSignals,
  CURRENT_LEAGUE_SEASON_KEY,
  getCurrentIsoWeekKey,
  LEAGUE_ROLLING_WINDOW_DAYS,
  LEAGUE_SCORE_WEIGHTS,
  LEAGUE_THRESHOLDS,
  mapLeagueSeasonRowToRawStanding,
  mergeCrossUserLeagueRowsForTier,
  normalizeLeagueTier,
  normalizePlacedLeagueTier,
  pickAvatarColorForUser,
  PLACED_LEAGUE_TIERS,
  resolveAuthoritativeLeagueTier,
  resolveLeagueInactivityState,
  sanitizeDisplayFirstName,
  type LeagueInactivityStatus,
  type PlacedLeagueTier,
  type RawLeagueStandingRow,
  type ServerLeagueTier,
} from './leagueService';
import { getLagosIsoDate } from '../learning/activitySync';

const router = Router();
const ruleSchema = z.strictObject({
  description: z.string().trim().min(3).max(300),
  xpDelta: z.number().int().min(1).max(100000),
  maxAwardsPerDay: z.number().int().min(0).max(10000).default(1),
  isActive: z.boolean().default(false),
});

const leagueSyncSchema = z.strictObject({
  totalXp: z.number().int().min(0).max(500000).optional(),
  weeklyXp: z.number().int().min(0).max(100000).optional(),
  streakDays: z.number().int().min(0).max(3650).optional(),
  questionsSolved: z.number().int().min(0).max(200000).optional(),
  correctCount: z.number().int().min(0).max(200000).optional(),
  sessionsCompleted: z.number().int().min(0).max(50000).optional(),
  accuracyPercent: z.number().int().min(0).max(100).optional(),
  consistentWeeks: z.number().int().min(0).max(104).optional(),
  activeDaysCount: z.number().int().min(0).max(3650).optional(),
  daysSinceLastActive: z.number().int().min(0).max(3650).optional(),
  displayName: z.string().trim().min(1).max(40).optional(),
});

const TIER_QUERY_SCHEMA = z.enum([
  'novice',
  'challenger',
  'contender',
  'master',
  'legend',
  'blue',
  'silver',
  'gold',
]);

const cronRefreshInactivitySchema = z
  .strictObject({
    seasonKey: z.string().trim().min(3).max(64).regex(/^[a-zA-Z0-9_-]+$/).optional(),
    todayWat: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .optional();

function timingSafeTokenMatch(received: string, expected: string): boolean {
  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function verifyInternalJobToken(headers: {
  authorization?: string;
  jobTokenHeader?: string;
  signalSecretHeader?: string;
}): { configured: boolean; authorized: boolean } {
  const expected = process.env.SABI_INTERNAL_JOB_TOKEN?.trim();
  if (!expected) {
    return { configured: false, authorized: false };
  }

  let bearerToken: string | undefined;
  const authHeader = headers.authorization?.trim();
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  }

  const candidates = [
    bearerToken,
    headers.jobTokenHeader?.trim(),
    headers.signalSecretHeader?.trim(),
  ].filter((tok): tok is string => Boolean(tok && tok.length > 0));

  for (const candidate of candidates) {
    if (timingSafeTokenMatch(candidate, expected)) {
      return { configured: true, authorized: true };
    }
  }
  return { configured: true, authorized: false };
}

async function runRefreshStaleLeagueInactivity(
  seasonKey: string,
  todayWat: string
): Promise<{ ok: boolean; updatedCount: number; errorMessage?: string }> {
  if (typeof (supabaseAdmin as any).rpc !== 'function') {
    return { ok: false, updatedCount: 0, errorMessage: 'rpc_unavailable' };
  }
  try {
    const rpcRes = (await supabaseAdmin.rpc('refresh_stale_league_inactivity', {
      p_season_key: seasonKey,
      p_today_wat: todayWat,
    })) as { data?: unknown; error?: { message?: string } | null } | null;
    if (rpcRes?.error) {
      return { ok: false, updatedCount: 0, errorMessage: 'rpc_failed' };
    }
    const updatedCount = Number.isFinite(Number(rpcRes?.data)) ? Math.max(0, Number(rpcRes?.data)) : 0;
    return { ok: true, updatedCount };
  } catch {
    return { ok: false, updatedCount: 0, errorMessage: 'rpc_exception' };
  }
}

interface UserLeagueMetaSnapshot {
  tier: PlacedLeagueTier;
  previousTier: ServerLeagueTier;
  movement: 'entered' | 'promoted' | 'demoted' | 'stayed';
  leagueScore: number;
  questionsSolved: number;
  accuracyPercent: number;
  inactivityStatus: LeagueInactivityStatus;
  inactivityDays: number;
  decayMultiplier: number;
  rolling14dXp: number;
  rolling14dSolved: number;
  rolling14dCorrect: number;
  rolling14dAccuracy: number;
  rolling14dActiveDays: number;
  rolling14dCbtMocks: number;
}

function diffIsoDaysUtc(todayIso: string, pastIso: string): number {
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const [py, pm, pd] = pastIso.split('-').map(Number);
  const todayMs = Date.UTC(ty || 2026, (tm || 1) - 1, td || 1);
  const pastMs = Date.UTC(py || 2026, (pm || 1) - 1, pd || 1);
  return Math.max(0, Math.floor((todayMs - pastMs) / 86_400_000));
}

function applyLiveInactivityReadOverlay(
  row: RawLeagueStandingRow,
  rawDbRow: Record<string, unknown>,
  todayWat: string
): {
  row: RawLeagueStandingRow;
  meta: UserLeagueMetaSnapshot;
} {
  const lastActiveDate =
    row.lastActiveDate ||
    (typeof rawDbRow.last_active_date === 'string'
      ? rawDbRow.last_active_date.slice(0, 10)
      : null);

  const computedDays =
    lastActiveDate && /^\d{4}-\d{2}-\d{2}$/.test(lastActiveDate)
      ? diffIsoDaysUtc(todayWat, lastActiveDate)
      : 0;
  const effectiveDays = Math.max(row.daysSinceLastActive || 0, computedDays);
  const inactivity = resolveLeagueInactivityState(effectiveDays);
  const prevTier = normalizeLeagueTier(
    typeof rawDbRow.previous_tier === 'string'
      ? rawDbRow.previous_tier
      : typeof rawDbRow.league_tier === 'string'
      ? rawDbRow.league_tier
      : null
  );

  let effectiveTier: PlacedLeagueTier = row.leagueTier;
  let effectiveScore = Math.max(0, Math.round(row.leagueScore || 0));
  let movement: UserLeagueMetaSnapshot['movement'] =
    rawDbRow.movement === 'entered' ||
    rawDbRow.movement === 'promoted' ||
    rawDbRow.movement === 'demoted' ||
    rawDbRow.movement === 'stayed'
      ? rawDbRow.movement
      : 'entered';

  const dbInactivityStatus = String(rawDbRow.inactivity_status || 'active');
  if (
    inactivity.inactivityStatus !== 'active' &&
    dbInactivityStatus !== inactivity.inactivityStatus
  ) {
    const recomputed = resolveAuthoritativeLeagueTier({
      rolling14dXp: row.rolling14dXp ?? row.xp,
      totalXp: row.xp,
      rolling14dSolved: row.rolling14dSolved ?? row.questionsSolved,
      questionsSolved: row.questionsSolved ?? 0,
      rolling14dCorrect: row.rolling14dCorrect ?? row.correctCount,
      correctCount: row.correctCount ?? 0,
      difficultyWeightedCorrect: row.difficultyWeightedCorrect,
      rolling14dCbtMocks: row.rolling14dCbtMocks,
      sessionsCompleted: row.sessionsCompleted,
      streakDays: row.streakDays,
      rolling14dActiveDays: row.rolling14dActiveDays,
      activeDaysCount: row.activeDaysCount,
      previousTier: row.leagueTier,
      consistentWeeks: row.consistentWeeks,
      accuracyPercent: row.rolling14dAccuracy ?? row.accuracyPercent,
      daysSinceLastActive: inactivity.inactivityDays,
    });
    if (recomputed.tier !== 'unranked') {
      effectiveTier = recomputed.tier;
      effectiveScore = recomputed.leagueScore;
      movement = recomputed.movement;
    }
  }

  const adjustedRow: RawLeagueStandingRow = {
    ...row,
    leagueTier: effectiveTier,
    leagueScore: effectiveScore,
    daysSinceLastActive: inactivity.inactivityDays,
    inactivityStatus: inactivity.inactivityStatus,
    decayMultiplier: inactivity.decayMultiplier,
    lastActiveDate,
  };

  return {
    row: adjustedRow,
    meta: {
      tier: effectiveTier,
      previousTier: prevTier,
      movement,
      leagueScore: effectiveScore,
      questionsSolved: row.questionsSolved ?? 0,
      accuracyPercent: row.rolling14dAccuracy ?? row.accuracyPercent ?? 0,
      inactivityStatus: inactivity.inactivityStatus,
      inactivityDays: inactivity.inactivityDays,
      decayMultiplier: inactivity.decayMultiplier,
      rolling14dXp: row.rolling14dXp ?? row.xp,
      rolling14dSolved: row.rolling14dSolved ?? row.questionsSolved ?? 0,
      rolling14dCorrect: row.rolling14dCorrect ?? row.correctCount ?? 0,
      rolling14dAccuracy: row.rolling14dAccuracy ?? row.accuracyPercent ?? 0,
      rolling14dActiveDays: row.rolling14dActiveDays ?? row.activeDaysCount ?? 0,
      rolling14dCbtMocks: row.rolling14dCbtMocks ?? 0,
    },
  };
}

/**
 * Loads ranked division standings directly from the indexed `league_season_standings` table
 * (partitioned by `season_key` + `league_tier`, zero `student_daily_usage` full-table scans
 * and zero volatile cross-user in-memory Maps).
 */
async function fetchIndexedSeasonStandingsFromDb(currentUserId: string): Promise<{
  rows: RawLeagueStandingRow[];
  byUserMeta: Map<string, UserLeagueMetaSnapshot>;
  hadDbSuccess: boolean;
}> {
  const byUser = new Map<string, RawLeagueStandingRow>();
  const byUserMeta = new Map<string, UserLeagueMetaSnapshot>();
  const todayWat = getLagosIsoDate();
  let hadDbSuccess = false;

  // Best-effort server-side persistence of 7d/10d/14d inactivity statuses
  await runRefreshStaleLeagueInactivity(CURRENT_LEAGUE_SEASON_KEY, todayWat).catch(() => null);

  try {
    const divisionPromises = PLACED_LEAGUE_TIERS.map((tier) =>
      Promise.resolve(
        supabaseAdmin
          .from('league_season_standings')
          .select('*')
          .eq('season_key', CURRENT_LEAGUE_SEASON_KEY)
          .eq('league_tier', tier)
          .order('league_score', { ascending: false })
          .limit(100)
      ).catch(() => ({ data: null, error: { message: 'unavailable' } }))
    );

    const myStandingPromise = Promise.resolve(
      supabaseAdmin
        .from('league_season_standings')
        .select('*')
        .eq('season_key', CURRENT_LEAGUE_SEASON_KEY)
        .eq('user_id', currentUserId)
        .maybeSingle()
    ).catch(() => ({ data: null, error: null }));

    const [divisionResults, myStandingRes] = await Promise.all([
      Promise.all(divisionPromises),
      myStandingPromise,
    ]);

    const allSeasonRows: Array<Record<string, unknown>> = [];
    let seasonTableMissing = false;

    for (const res of divisionResults) {
      if (res?.error) {
        if (/relation|does not exist|schema cache/i.test(String(res.error.message || ''))) {
          seasonTableMissing = true;
        }
        continue;
      }
      if (Array.isArray(res?.data)) {
        hadDbSuccess = true;
        for (const r of res.data as Array<Record<string, unknown>>) {
          allSeasonRows.push(r);
        }
      }
    }

    if (!myStandingRes?.error && myStandingRes?.data) {
      hadDbSuccess = true;
      allSeasonRows.push(myStandingRes.data as Record<string, unknown>);
    }

    for (const rawRow of allSeasonRows) {
      const mapped = mapLeagueSeasonRowToRawStanding(rawRow, todayWat);
      if (!mapped) continue;
      const overlay = applyLiveInactivityReadOverlay(mapped, rawRow, todayWat);
      byUser.set(mapped.userId, overlay.row);
      byUserMeta.set(mapped.userId, overlay.meta);
    }

    // Legacy fallback if `league_season_standings` migration has not yet been applied
    if (seasonTableMissing && allSeasonRows.length === 0) {
      const legacyRes = await Promise.resolve(
        supabaseAdmin
          .from('student_league_standings')
          .select('*')
          .order('league_score', { ascending: false })
          .limit(250)
      ).catch(() => ({ data: null, error: { message: 'unavailable' } }));

      if (!legacyRes.error && Array.isArray(legacyRes.data)) {
        hadDbSuccess = true;
        for (const r of legacyRes.data as Array<Record<string, unknown>>) {
          const mapped = mapLeagueSeasonRowToRawStanding(r, todayWat);
          if (!mapped) continue;
          const overlay = applyLiveInactivityReadOverlay(mapped, r, todayWat);
          byUser.set(mapped.userId, overlay.row);
          byUserMeta.set(mapped.userId, overlay.meta);
        }
      }
    }
  } catch {
    // Gracefully report local_fallback below
  }

  return {
    rows: Array.from(byUser.values()),
    byUserMeta,
    hadDbSuccess,
  };
}

router.get('/me', requireAuth, async (req, res) => {
  const userId = (req as AuthenticatedRequest).user?.id;
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });
  try {
    const [balance, streakResult, ledgerResult] = await Promise.all([
      getXPBalance(supabaseAdmin, userId),
      supabaseAdmin
        .from('student_streak_state')
        .select('timezone, current_streak, longest_streak, last_activity_date')
        .eq('user_id', userId)
        .maybeSingle(),
      supabaseAdmin
        .from('student_xp_ledger')
        .select('event_key, xp_delta, reason, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(25),
    ]);
    if (streakResult.error || ledgerResult.error) {
      return res.status(503).json({ error: 'Gamification progress is temporarily unavailable.' });
    }
    return res.json({
      xpBalance: balance,
      streak:
        streakResult.data || {
          timezone: 'Africa/Lagos',
          current_streak: 0,
          longest_streak: 0,
          last_activity_date: null,
        },
      recentAwards: ledgerResult.data || [],
    });
  } catch {
    return res.status(503).json({ error: 'Gamification progress is temporarily unavailable.' });
  }
});

/**
 * Computes and persists the authenticated student's authoritative Rolling 14-Day league
 * standing strictly from server-side database tables (`student_daily_usage`,
 * `student_activity_events`, `student_streak_state`, `student_xp_ledger`, `profiles`).
 * Client-supplied XP, question counts, accuracy, and streak fields are unconditionally ignored.
 */
async function handleLeagueSync(req: Request, res: Response) {
  const user = (req as AuthenticatedRequest).user;
  if (!user?.id) return res.status(401).json({ error: 'Authentication required.' });

  const input = (req.body || {}) as z.infer<typeof leagueSyncSchema>;
  const weekKey = getCurrentIsoWeekKey();
  const todayWat = getLagosIsoDate();

  let previousTier: ServerLeagueTier = 'unranked';

  try {
    const [seasonRowRes, legacyRowRes, usageRes, eventsRes, streakRes, profileRes, ledgerBalance] =
      await Promise.all([
        Promise.resolve(
          supabaseAdmin
            .from('league_season_standings')
            .select('league_tier, previous_tier, inactivity_status')
            .eq('season_key', CURRENT_LEAGUE_SEASON_KEY)
            .eq('user_id', user.id)
            .maybeSingle()
        ).catch(() => ({ data: null, error: { message: 'unavailable' } })),
        Promise.resolve(
          supabaseAdmin
            .from('student_league_standings')
            .select('league_tier')
            .eq('user_id', user.id)
            .maybeSingle()
        ).catch(() => ({ data: null, error: null })),
        Promise.resolve(
          supabaseAdmin
            .from('student_daily_usage')
            .select(
              'activity_date, questions_practiced, correct_count, xp_earned, study_seconds, sessions_completed'
            )
            .eq('user_id', user.id)
            .order('activity_date', { ascending: false })
            .limit(180)
        ).catch(() => ({ data: null, error: { message: 'unavailable' } })),
        Promise.resolve(
          supabaseAdmin
            .from('student_activity_events')
            .select(
              'event_type, mode, is_correct, variant, difficulty, xp_awarded, activity_date_wat, occurred_at'
            )
            .eq('user_id', user.id)
            .order('occurred_at', { ascending: false })
            .limit(1000)
        ).catch(() => ({ data: null, error: null })),
        Promise.resolve(
          supabaseAdmin
            .from('student_streak_state')
            .select('current_streak, last_activity_date')
            .eq('user_id', user.id)
            .maybeSingle()
        ).catch(() => ({ data: null, error: null })),
        Promise.resolve(
          supabaseAdmin.from('profiles').select('full_name').eq('id', user.id).maybeSingle()
        ).catch(() => ({ data: null, error: null })),
        Promise.resolve(getXPBalance(supabaseAdmin, user.id)).catch(() => 0),
      ]);

    const existingSeason = seasonRowRes?.data as Record<string, any> | null;
    const existingLegacy = legacyRowRes?.data as Record<string, any> | null;
    if (existingSeason?.league_tier) {
      const normalized = normalizeLeagueTier(String(existingSeason.league_tier));
      if (normalized !== 'unranked') previousTier = normalized;
    } else if (existingLegacy?.league_tier) {
      const normalized = normalizeLeagueTier(String(existingLegacy.league_tier));
      if (normalized !== 'unranked') previousTier = normalized;
    }

    const usageRows =
      !usageRes?.error && Array.isArray(usageRes?.data)
        ? (usageRes.data as Array<Record<string, any>>)
        : [];
    const eventRows =
      !eventsRes?.error && Array.isArray(eventsRes?.data)
        ? (eventsRes.data as Array<Record<string, any>>)
        : [];
    const verifiedLedgerXp = Math.max(0, Number(ledgerBalance || 0));

    const metrics = computeLeagueMetricsFromUsageRows(
      usageRows.map((u) => ({
        activityDate: String(u.activity_date || ''),
        questionsPracticed: Math.max(0, Number(u.questions_practiced || 0)),
        correctCount: Math.max(0, Number(u.correct_count || 0)),
        xpEarned: Math.max(0, Number(u.xp_earned || 0)),
        studySeconds: Math.max(0, Number(u.study_seconds || 0)),
        sessionsCompleted: Math.max(0, Number(u.sessions_completed || 0)),
      })),
      todayWat
    );
    const eventSignals = computeRolling14dEventSignals(
      eventRows as Array<{
        event_type?: string | null;
        mode?: string | null;
        is_correct?: boolean | null;
        variant?: string | null;
        difficulty?: string | null;
        xp_awarded?: number | null;
        activity_date_wat?: string | null;
        occurred_at?: string | null;
      }>,
      todayWat
    );

    const hasVerifiedServerWork =
      metrics.totalXp > 0 ||
      verifiedLedgerXp > 0 ||
      metrics.totalSolved > 0 ||
      metrics.totalSessionsCompleted > 0 ||
      eventSignals.rolling14dSolved > 0 ||
      eventSignals.rolling14dCbtMocks > 0 ||
      eventSignals.rolling14dEventXp > 0;

    if (!hasVerifiedServerWork && previousTier === 'unranked') {
      const inactivity = resolveLeagueInactivityState(0);
      return res.json({
        status: 'unranked',
        seasonKey: CURRENT_LEAGUE_SEASON_KEY,
        tier: 'unranked',
        previousTier,
        movement: 'stayed',
        leagueScore: 0,
        totalXp: 0,
        rolling14dXp: 0,
        questionsSolved: 0,
        rolling14dSolved: 0,
        rolling14dCorrect: 0,
        accuracyPercent: 0,
        rolling14dAccuracy: 0,
        rolling14dActiveDays: 0,
        rolling14dCbtMocks: 0,
        consistentWeeks: 0,
        daysSinceLastActive: 0,
        inactivityStatus: inactivity.inactivityStatus,
        inactivityDays: inactivity.inactivityDays,
        inactivityWarning: inactivity.warningMessage,
        decayMultiplier: inactivity.decayMultiplier,
        weekKey,
      });
    }

    const totalXp = Math.max(metrics.totalXp, verifiedLedgerXp, eventSignals.rolling14dEventXp);
    const rolling14dSolved = Math.max(metrics.rolling14dSolved, eventSignals.rolling14dSolved);
    const rolling14dCorrect =
      metrics.rolling14dSolved >= eventSignals.rolling14dSolved
        ? metrics.rolling14dCorrect
        : eventSignals.rolling14dCorrect;
    const rolling14dAccuracy =
      rolling14dSolved > 0
        ? Math.max(0, Math.min(100, Math.round((rolling14dCorrect / rolling14dSolved) * 100)))
        : 0;
    const rolling14dXp = Math.max(metrics.rolling14dXp, eventSignals.rolling14dEventXp);
    const difficultyWeightedCorrect =
      eventSignals.rolling14dCorrect > 0 ? eventSignals.difficultyWeightedCorrect : rolling14dCorrect;
    const streakDays = Math.max(0, Number(streakRes?.data?.current_streak || 0));
    const safeName = sanitizeDisplayFirstName(
      (profileRes?.data as any)?.full_name || input.displayName || user.email?.split('@')[0]
    );

    const record = buildAuthoritativeLeagueRecord({
      seasonKey: CURRENT_LEAGUE_SEASON_KEY,
      userId: user.id,
      displayName: safeName,
      avatarColor: pickAvatarColorForUser(user.id),
      totalXp,
      weeklyXp: rolling14dXp,
      rolling14dXp,
      streakDays,
      questionsSolved: Math.max(metrics.totalSolved, rolling14dSolved),
      correctCount: Math.max(metrics.totalCorrect, rolling14dCorrect),
      rolling14dSolved,
      rolling14dCorrect,
      rolling14dAccuracy,
      difficultyWeightedCorrect,
      rolling14dActiveDays:
        metrics.rolling14dActiveDays || (rolling14dSolved > 0 ? 1 : 0),
      rolling14dCbtMocks: eventSignals.rolling14dCbtMocks,
      sessionsCompleted: Math.max(
        metrics.totalSessionsCompleted,
        eventSignals.rolling14dCbtMocks
      ),
      accuracyPercent: rolling14dSolved > 0 ? rolling14dAccuracy : metrics.accuracyPercent,
      consistentWeeks: metrics.consistentWeeks,
      activeDaysCount: metrics.activeDaysCount || (metrics.totalSolved > 0 ? 1 : 0),
      daysSinceLastActive: metrics.daysSinceLastActive,
      lastActiveDate:
        metrics.lastActiveDate ||
        (typeof streakRes?.data?.last_activity_date === 'string'
          ? streakRes.data.last_activity_date
          : null),
      previousTierOverride: previousTier,
    });

    if (!record) {
      const inactivity = resolveLeagueInactivityState(metrics.daysSinceLastActive);
      return res.json({
        status: 'unranked',
        seasonKey: CURRENT_LEAGUE_SEASON_KEY,
        tier: 'unranked',
        previousTier,
        movement: 'stayed',
        leagueScore: 0,
        totalXp: 0,
        rolling14dXp: 0,
        questionsSolved: 0,
        rolling14dSolved: 0,
        rolling14dCorrect: 0,
        accuracyPercent: 0,
        rolling14dAccuracy: 0,
        rolling14dActiveDays: 0,
        rolling14dCbtMocks: 0,
        consistentWeeks: 0,
        daysSinceLastActive: metrics.daysSinceLastActive,
        inactivityStatus: inactivity.inactivityStatus,
        inactivityDays: inactivity.inactivityDays,
        inactivityWarning: inactivity.warningMessage,
        decayMultiplier: inactivity.decayMultiplier,
        weekKey,
      });
    }

    const nowIso = new Date().toISOString();
    const { error: seasonUpsertErr } = await supabaseAdmin
      .from('league_season_standings')
      .upsert(
        {
          season_key: CURRENT_LEAGUE_SEASON_KEY,
          user_id: user.id,
          display_name: record.displayName,
          avatar_color: record.avatarColor,
          league_tier: record.leagueTier,
          previous_tier: record.previousTier,
          movement: record.movement,
          league_score: record.leagueScore,
          rolling_14d_xp: record.rolling14dXp,
          rolling_14d_solved: record.rolling14dSolved,
          rolling_14d_correct: record.rolling14dCorrect,
          rolling_14d_accuracy: record.rolling14dAccuracy,
          difficulty_weighted_correct: record.difficultyWeightedCorrect,
          rolling_14d_active_days: record.rolling14dActiveDays,
          rolling_14d_cbt_mocks: record.rolling14dCbtMocks,
          sessions_completed: record.sessionsCompleted,
          consistent_weeks: record.consistentWeeks,
          streak_days: record.streakDays,
          weekly_xp: record.rolling14dXp,
          total_xp: record.xp,
          inactivity_days: record.daysSinceLastActive,
          inactivity_status: record.inactivityStatus,
          decay_multiplier: record.decayMultiplier,
          last_active_date: record.lastActiveDate,
          week_key: weekKey,
          updated_at: nowIso,
        },
        { onConflict: 'season_key,user_id' }
      );

    // Best-effort mirror to legacy table for environments still transitioning
    await Promise.resolve(
      supabaseAdmin.from('student_league_standings').upsert(
        {
          user_id: user.id,
          display_name: record.displayName,
          avatar_color: record.avatarColor,
          league_tier: record.leagueTier,
          previous_tier: record.previousTier,
          movement: record.movement,
          league_score: record.leagueScore,
          correct_count: record.correctCount,
          accuracy_percent: record.accuracyPercent,
          sessions_completed: record.sessionsCompleted,
          active_days_count: record.activeDaysCount,
          consistent_weeks: record.consistentWeeks,
          weekly_xp: record.weeklyXp,
          total_xp: record.xp,
          streak_days: record.streakDays,
          questions_solved: record.questionsSolved,
          week_key: weekKey,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      )
    ).catch(() => null);

    const inactivity = resolveLeagueInactivityState(record.daysSinceLastActive);
    return res.json({
      status: seasonUpsertErr ? 'degraded_db' : 'synced',
      seasonKey: CURRENT_LEAGUE_SEASON_KEY,
      tier: record.leagueTier,
      previousTier: record.previousTier,
      movement: record.movement,
      leagueScore: record.leagueScore,
      totalXp: record.xp,
      rolling14dXp: record.rolling14dXp,
      questionsSolved: record.questionsSolved,
      rolling14dSolved: record.rolling14dSolved,
      rolling14dCorrect: record.rolling14dCorrect,
      accuracyPercent: record.accuracyPercent,
      rolling14dAccuracy: record.rolling14dAccuracy,
      rolling14dActiveDays: record.rolling14dActiveDays,
      rolling14dCbtMocks: record.rolling14dCbtMocks,
      consistentWeeks: record.consistentWeeks,
      daysSinceLastActive: record.daysSinceLastActive,
      inactivityStatus: record.inactivityStatus,
      inactivityDays: record.daysSinceLastActive,
      inactivityWarning: inactivity.warningMessage,
      decayMultiplier: record.decayMultiplier,
      weekKey,
    });
  } catch {
    return res.status(503).json({
      error: 'League standings are temporarily unavailable. Please retry in a moment.',
    });
  }
}

router.post('/league/sync', requireAuth, validateBody(leagueSyncSchema), handleLeagueSync);
router.post('/leagues/sync', requireAuth, validateBody(leagueSyncSchema), handleLeagueSync);

/**
 * Fetch cross-user league standings across all 5 divisions
 * (Novice -> Challenger -> Contender -> Master -> Legend), ranked by Rolling 14-Day League Score.
 * Exposed at both `/api/gamification/league` and `/api/gamification/leagues`.
 * Never exposes PII (emails or internal IDs of other students).
 */
async function handleGetLeague(req: Request, res: Response) {
  const userId = (req as AuthenticatedRequest).user?.id;
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });

  const rawTier = typeof req.query.tier === 'string' ? req.query.tier.toLowerCase() : undefined;
  let requestedTier: PlacedLeagueTier | undefined;
  if (rawTier !== undefined) {
    const parsed = TIER_QUERY_SCHEMA.safeParse(rawTier);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid league tier. Use novice, challenger, contender, master, or legend.',
      });
    }
    requestedTier = normalizePlacedLeagueTier(parsed.data) || 'novice';
  }

  try {
    const { rows: dbRows, byUserMeta, hadDbSuccess } = await fetchIndexedSeasonStandingsFromDb(userId);
    const dbMe = byUserMeta.get(userId);

    const userTier: ServerLeagueTier = dbMe?.tier || 'unranked';
    const previousTier: ServerLeagueTier = dbMe?.previousTier || 'unranked';
    const movement = dbMe?.movement || 'stayed';
    const activeTier: PlacedLeagueTier =
      requestedTier || (userTier === 'unranked' ? 'novice' : userTier);

    const allTiers = {
      novice: annotateStandingsWithZones(mergeCrossUserLeagueRowsForTier('novice', dbRows), 'novice', userId),
      challenger: annotateStandingsWithZones(
        mergeCrossUserLeagueRowsForTier('challenger', dbRows),
        'challenger',
        userId
      ),
      contender: annotateStandingsWithZones(
        mergeCrossUserLeagueRowsForTier('contender', dbRows),
        'contender',
        userId
      ),
      master: annotateStandingsWithZones(mergeCrossUserLeagueRowsForTier('master', dbRows), 'master', userId),
      legend: annotateStandingsWithZones(mergeCrossUserLeagueRowsForTier('legend', dbRows), 'legend', userId),
    };

    const standings = allTiers[activeTier];
    const myRow =
      (userTier !== 'unranked' ? allTiers[userTier].find((r) => r.isCurrentUser) : null) ||
      standings.find((r) => r.isCurrentUser) ||
      null;

    const totalSyncedUsers = PLACED_LEAGUE_TIERS.reduce(
      (sum, t) => sum + allTiers[t].length,
      0
    );
    const inactivity = resolveLeagueInactivityState(dbMe?.inactivityDays ?? myRow?.daysSinceLastActive ?? 0);

    return res.json({
      source: hadDbSuccess || totalSyncedUsers > 0 ? 'supabase' : 'local_fallback',
      seasonKey: CURRENT_LEAGUE_SEASON_KEY,
      rollingWindowDays: LEAGUE_ROLLING_WINDOW_DAYS,
      currentUserTier: userTier,
      previousTier,
      movement,
      requestedTier: activeTier,
      currentUserRank: myRow?.rank ?? null,
      currentUserScore: dbMe?.leagueScore ?? myRow?.leagueScore ?? 0,
      inactivityStatus: dbMe?.inactivityStatus ?? inactivity.inactivityStatus,
      inactivityDays: dbMe?.inactivityDays ?? inactivity.inactivityDays,
      inactivityWarning: inactivity.warningMessage,
      decayMultiplier: dbMe?.decayMultiplier ?? inactivity.decayMultiplier,
      rolling14d: dbMe
        ? {
            xp: dbMe.rolling14dXp,
            solved: dbMe.rolling14dSolved,
            correct: dbMe.rolling14dCorrect,
            accuracyPercent: dbMe.rolling14dAccuracy,
            activeDays: dbMe.rolling14dActiveDays,
            cbtMocks: dbMe.rolling14dCbtMocks,
          }
        : null,
      scoreFormula: LEAGUE_SCORE_WEIGHTS,
      leagueRules: LEAGUE_THRESHOLDS,
      standings,
      allTiers,
    });
  } catch {
    const activeTier: PlacedLeagueTier = requestedTier || 'novice';
    const emptyTiers = {
      novice: [],
      challenger: [],
      contender: [],
      master: [],
      legend: [],
    };
    return res.json({
      source: 'local_fallback',
      seasonKey: CURRENT_LEAGUE_SEASON_KEY,
      rollingWindowDays: LEAGUE_ROLLING_WINDOW_DAYS,
      currentUserTier: 'unranked',
      previousTier: 'unranked',
      movement: 'stayed',
      requestedTier: activeTier,
      currentUserRank: null,
      currentUserScore: 0,
      inactivityStatus: 'active',
      inactivityDays: 0,
      inactivityWarning: null,
      decayMultiplier: 1.0,
      rolling14d: null,
      scoreFormula: LEAGUE_SCORE_WEIGHTS,
      leagueRules: LEAGUE_THRESHOLDS,
      standings: [],
      allTiers: emptyTiers,
    });
  }
}

router.get('/league', requireAuth, handleGetLeague);
router.get('/leagues', requireAuth, handleGetLeague);

router.post('/cron/refresh-inactivity', async (req, res) => {
  const auth = verifyInternalJobToken({
    authorization: typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
    jobTokenHeader:
      typeof req.headers['x-sabi-job-token'] === 'string' ? req.headers['x-sabi-job-token'] : undefined,
    signalSecretHeader:
      typeof req.headers['x-sabi-signal-secret'] === 'string'
        ? req.headers['x-sabi-signal-secret']
        : undefined,
  });

  if (!auth.configured) {
    return res.status(503).json({ error: 'Internal cron job token is not configured.' });
  }
  if (!auth.authorized) {
    return res.status(401).json({ error: 'Unauthorized internal job request.' });
  }

  const rawBody =
    req.body && typeof req.body === 'object' && Object.keys(req.body as Record<string, unknown>).length > 0
      ? req.body
      : undefined;
  const parsed = cronRefreshInactivitySchema.safeParse(rawBody);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid inactivity refresh request parameters.' });
  }

  const seasonKey = parsed.data?.seasonKey || CURRENT_LEAGUE_SEASON_KEY;
  const todayWat = parsed.data?.todayWat || getLagosIsoDate();
  const result = await runRefreshStaleLeagueInactivity(seasonKey, todayWat);
  if (!result.ok) {
    return res.status(503).json({ error: 'League inactivity refresh is temporarily unavailable.' });
  }

  return res.json({
    ok: true,
    seasonKey,
    todayWat,
    updatedCount: result.updatedCount,
    executedAt: new Date().toISOString(),
  });
});

router.get('/admin/rules', requireAuth, requireRole('ADMIN', 'MASTER_ADMIN'), async (_req, res) => {
  const { data, error } = await supabaseAdmin
    .from('gamification_rules')
    .select('event_key, description, xp_delta, max_awards_per_day, is_active, updated_at')
    .order('event_key');
  if (error) return res.status(503).json({ error: 'Gamification rules are temporarily unavailable.' });
  return res.json({ rules: data || [] });
});

router.put(
  '/admin/rules/:eventKey',
  requireAuth,
  requireRole('ADMIN', 'MASTER_ADMIN'),
  validateBody(ruleSchema),
  async (req, res) => {
    const eventKey = String(req.params.eventKey || '').trim();
    if (!/^[a-z0-9][a-z0-9_.-]{1,79}$/.test(eventKey)) {
      return res.status(400).json({ error: 'Invalid gamification event key.' });
    }
    const userId = (req as AuthenticatedRequest).user?.id;
    const input = req.body as z.infer<typeof ruleSchema>;
    const { data, error } = await supabaseAdmin
      .from('gamification_rules')
      .upsert(
        {
          event_key: eventKey,
          description: input.description,
          xp_delta: input.xpDelta,
          max_awards_per_day: input.maxAwardsPerDay,
          is_active: input.isActive,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'event_key' }
      )
      .select('event_key, description, xp_delta, max_awards_per_day, is_active, updated_at')
      .single();
    if (error) return res.status(503).json({ error: 'Gamification rule could not be saved.' });
    const { error: auditError } = await supabaseAdmin.from('audit_logs').insert({
      actor_user_id: userId,
      actor_role: (req as AuthenticatedRequest).role || 'ADMIN',
      action: 'gamification_rule.updated',
      resource_type: 'gamification_rules',
      resource_id: eventKey,
      metadata: {
        xp_delta: input.xpDelta,
        max_awards_per_day: input.maxAwardsPerDay,
        is_active: input.isActive,
      },
    });
    if (auditError) console.error('[SABI GAMIFICATION] Rule audit failed:', auditError.message);
    return res.json({ rule: data });
  }
);

export default router;
