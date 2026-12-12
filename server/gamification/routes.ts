import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabaseAdmin';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { requireRole } from '../middleware/requireRole';
import { validateBody } from '../middleware/validate';
import { getXPBalance } from './service';
import {
  annotateStandingsWithZones,
  computeLeagueMetricsFromUsageRows,
  computePerformanceWeightedLeagueScore,
  getCurrentIsoWeekKey,
  getLiveUserLeagueRecord,
  LEAGUE_SCORE_WEIGHTS,
  LEAGUE_THRESHOLDS,
  mergeCrossUserLeagueRowsForTier,
  normalizeLeagueTier,
  normalizePlacedLeagueTier,
  pickAvatarColorForUser,
  PLACED_LEAGUE_TIERS,
  resolveAuthoritativeLeagueTier,
  sanitizeDisplayFirstName,
  upsertLiveUserLeaguePerformance,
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
  totalXp: z.number().int().min(0).max(500000),
  weeklyXp: z.number().int().min(0).max(100000).optional(),
  streakDays: z.number().int().min(0).max(3650),
  questionsSolved: z.number().int().min(0).max(200000),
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

/**
 * Loads all real active users from `student_league_standings`, `student_daily_usage`,
 * `student_streak_state`, and `profiles`, ranking every real SABI user across the 5 tiers
 * (Novice -> Challenger -> Contender -> Master -> Legend) using Performance-Weighted League Score.
 */
async function fetchAllRealUserLeagueRowsFromDb(): Promise<{
  rows: RawLeagueStandingRow[];
  byUserMeta: Map<
    string,
    {
      tier: PlacedLeagueTier;
      previousTier: ServerLeagueTier;
      movement: 'entered' | 'promoted' | 'demoted' | 'stayed';
      leagueScore: number;
      questionsSolved: number;
      accuracyPercent: number;
    }
  >;
  hadDbSuccess: boolean;
}> {
  const byUser = new Map<string, RawLeagueStandingRow>();
  const byUserMeta = new Map<
    string,
    {
      tier: PlacedLeagueTier;
      previousTier: ServerLeagueTier;
      movement: 'entered' | 'promoted' | 'demoted' | 'stayed';
      leagueScore: number;
      questionsSolved: number;
      accuracyPercent: number;
    }
  >();
  let hadDbSuccess = false;

  try {
    const standingsRes = await Promise.resolve(
      supabaseAdmin
        .from('student_league_standings')
        .select('*')
        .order('total_xp', { ascending: false })
        .limit(250)
    ).catch(() => ({ data: null, error: { message: 'unavailable' } }));

    if (!standingsRes.error && Array.isArray(standingsRes.data)) {
      hadDbSuccess = true;
      for (const r of standingsRes.data as Array<Record<string, unknown>>) {
        const uid = String(r.user_id || '');
        if (!uid) continue;
        const xp = Math.max(0, Number(r.total_xp || 0));
        const solved = Math.max(0, Number(r.questions_solved || 0));
        const correct = Math.max(0, Number(r.correct_count || 0));
        const sessions = Math.max(0, Number(r.sessions_completed || 0));
        const streakDays = Math.max(0, Number(r.streak_days || 0));
        const consistentWeeks = Math.max(0, Number(r.consistent_weeks || 0));
        const activeDaysCount = Math.max(0, Number(r.active_days_count || (solved > 0 ? 1 : 0)));
        const accuracyPercent =
          typeof r.accuracy_percent === 'number'
            ? Math.max(0, Math.min(100, Math.round(r.accuracy_percent)))
            : solved > 0
            ? Math.max(0, Math.min(100, Math.round((correct / solved) * 100)))
            : 0;
        const storedScore = typeof r.league_score === 'number' ? Math.max(0, r.league_score) : undefined;
        const prevFromDb = normalizeLeagueTier(
          typeof r.league_tier === 'string' ? r.league_tier : null
        );

        const resolved = resolveAuthoritativeLeagueTier({
          totalXp: xp,
          questionsSolved: solved,
          correctCount: correct,
          sessionsCompleted: sessions,
          streakDays,
          consistentWeeks,
          activeDaysCount,
          accuracyPercent,
          leagueScore: storedScore && storedScore > 0 ? storedScore : undefined,
          previousTier: prevFromDb,
        });
        if (resolved.tier === 'unranked') continue;

        const tier: PlacedLeagueTier = resolved.tier;
        const prevTier = normalizeLeagueTier(
          typeof r.previous_tier === 'string' ? r.previous_tier : null
        );
        const rawMov = String(r.movement || '');
        const movement =
          rawMov === 'entered' ||
          rawMov === 'promoted' ||
          rawMov === 'demoted' ||
          rawMov === 'stayed'
            ? rawMov
            : resolved.movement;

        byUser.set(uid, {
          userId: uid,
          displayName: sanitizeDisplayFirstName(
            typeof r.display_name === 'string' ? r.display_name : null
          ),
          avatarColor: String(r.avatar_color || pickAvatarColorForUser(uid)),
          leagueTier: tier,
          leagueScore: resolved.leagueScore,
          xp,
          streakDays,
          questionsSolved: solved,
          correctCount: correct,
          sessionsCompleted: sessions,
          accuracyPercent,
          consistentWeeks,
          activeDaysCount,
          daysSinceLastActive: 0,
        });
        byUserMeta.set(uid, {
          tier,
          previousTier: prevTier,
          movement,
          leagueScore: resolved.leagueScore,
          questionsSolved: solved,
          accuracyPercent,
        });
      }
    }
  } catch {
    // Continue to daily usage aggregation and live registry merge
  }

  // Aggregate real user performance from `student_daily_usage` so accuracyPercent,
  // verified correct answers, sessionsCompleted, consistentWeeks, and leagueScore stay authoritative.
  try {
    const [usageRes, streakRes, profilesRes] = await Promise.all([
      Promise.resolve(
        supabaseAdmin
          .from('student_daily_usage')
          .select(
            'user_id, activity_date, questions_practiced, correct_count, xp_earned, study_seconds, sessions_completed'
          )
          .limit(2000)
      ).catch(() => ({ data: null, error: { message: 'unavailable' } })),
      Promise.resolve(
        supabaseAdmin
          .from('student_streak_state')
          .select('user_id, current_streak')
          .limit(300)
      ).catch(() => ({ data: null, error: null })),
      Promise.resolve(
        supabaseAdmin
          .from('profiles')
          .select('id, full_name, email')
          .limit(300)
      ).catch(() => ({ data: null, error: null })),
    ]);

    if (!usageRes.error && Array.isArray(usageRes.data) && usageRes.data.length > 0) {
      hadDbSuccess = true;
      const todayWat = getLagosIsoDate();
      const streakByUser = new Map<string, number>();
      if (Array.isArray(streakRes.data)) {
        for (const s of streakRes.data) {
          if (s.user_id) {
            streakByUser.set(String(s.user_id), Math.max(0, Number(s.current_streak || 0)));
          }
        }
      }

      const nameByUser = new Map<string, string>();
      if (Array.isArray(profilesRes.data)) {
        for (const p of profilesRes.data) {
          const uid = String(p.id || '');
          if (!uid) continue;
          const rawName = p.full_name || (typeof p.email === 'string' ? p.email.split('@')[0] : '');
          if (rawName) {
            nameByUser.set(uid, sanitizeDisplayFirstName(rawName));
          }
        }
      }

      const usageRollup = new Map<
        string,
        {
          xp: number;
          rows: Array<{
            activityDate: string;
            questionsPracticed: number;
            correctCount: number;
            studySeconds: number;
            sessionsCompleted: number;
          }>;
        }
      >();

      for (const u of usageRes.data) {
        const uid = String(u.user_id || '');
        if (!uid) continue;
        const curr = usageRollup.get(uid) || { xp: 0, rows: [] };
        curr.xp += Math.max(0, Number(u.xp_earned || 0));
        curr.rows.push({
          activityDate: String(u.activity_date || ''),
          questionsPracticed: Math.max(0, Number(u.questions_practiced || 0)),
          correctCount: Math.max(0, Number(u.correct_count || 0)),
          studySeconds: Math.max(0, Number(u.study_seconds || 0)),
          sessionsCompleted: Math.max(0, Number(u.sessions_completed || 0)),
        });
        usageRollup.set(uid, curr);
      }

      for (const [uid, stats] of usageRollup.entries()) {
        const existing = byUser.get(uid);
        const metrics = computeLeagueMetricsFromUsageRows(stats.rows, todayWat);
        const totalXp = Math.max(existing?.xp || 0, stats.xp);
        const solved = Math.max(existing?.questionsSolved || 0, metrics.totalSolved);
        const correct = Math.max(existing?.correctCount || 0, metrics.totalCorrect);
        const sessions = Math.max(existing?.sessionsCompleted || 0, metrics.totalSessionsCompleted);
        const streakDays = Math.max(existing?.streakDays || 0, streakByUser.get(uid) || 0);
        const consistentWeeks = Math.max(existing?.consistentWeeks || 0, metrics.consistentWeeks);
        const activeDaysCount = Math.max(existing?.activeDaysCount || 0, metrics.activeDaysCount);
        const accuracyPercent =
          metrics.totalSolved > 0 ? metrics.accuracyPercent : existing?.accuracyPercent || 0;

        const leagueScore = computePerformanceWeightedLeagueScore({
          correctCount: correct,
          questionsSolved: solved,
          accuracyPercent,
          sessionsCompleted: sessions,
          streakDays,
          consistentWeeks,
          activeDaysCount,
          totalXp,
        });

        const derived = resolveAuthoritativeLeagueTier({
          totalXp,
          questionsSolved: solved,
          correctCount: correct,
          sessionsCompleted: sessions,
          streakDays,
          activeDaysCount,
          leagueScore,
          previousTier: existing?.leagueTier || 'unranked',
          consistentWeeks,
          accuracyPercent,
          daysSinceLastActive: metrics.daysSinceLastActive,
        });
        if (derived.tier === 'unranked') continue;

        const displayName =
          existing && existing.displayName !== 'Scholar'
            ? existing.displayName
            : nameByUser.get(uid) || existing?.displayName || 'Scholar';

        byUser.set(uid, {
          userId: uid,
          displayName,
          avatarColor: existing?.avatarColor || pickAvatarColorForUser(uid),
          leagueTier: derived.tier,
          leagueScore: derived.leagueScore,
          xp: totalXp,
          streakDays,
          questionsSolved: solved,
          correctCount: correct,
          sessionsCompleted: sessions,
          accuracyPercent,
          consistentWeeks,
          activeDaysCount,
          daysSinceLastActive: metrics.daysSinceLastActive,
        });

        const prevMeta = byUserMeta.get(uid);
        byUserMeta.set(uid, {
          tier: derived.tier,
          previousTier: prevMeta?.previousTier || existing?.leagueTier || 'unranked',
          movement: derived.movement,
          leagueScore: derived.leagueScore,
          questionsSolved: solved,
          accuracyPercent,
        });
      }
    }
  } catch {
    // Ignore optional rollup errors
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
 * Sync the authenticated student's verified performance snapshot into cross-user standings.
 * Exposed at both `/api/gamification/league/sync` and `/api/gamification/leagues/sync`.
 */
async function handleLeagueSync(req: Request, res: Response) {
  const user = (req as AuthenticatedRequest).user;
  if (!user?.id) return res.status(401).json({ error: 'Authentication required.' });

  const input = req.body as z.infer<typeof leagueSyncSchema>;
  const safeName = sanitizeDisplayFirstName(input.displayName || user.email?.split('@')[0]);
  const weekKey = getCurrentIsoWeekKey();

  const liveBefore = getLiveUserLeagueRecord(user.id);
  let previousTier: ServerLeagueTier = liveBefore?.leagueTier || 'unranked';

  try {
    const [existingRes, usageRes, streakRes, ledgerBalance] = await Promise.all([
      Promise.resolve(
        supabaseAdmin
          .from('student_league_standings')
          .select('league_tier, total_xp, weekly_xp')
          .eq('user_id', user.id)
          .maybeSingle()
      ).catch(() => ({ data: null, error: { message: 'unavailable' } })),
      Promise.resolve(
        supabaseAdmin
          .from('student_daily_usage')
          .select('activity_date, questions_practiced, correct_count, xp_earned, study_seconds, sessions_completed')
          .eq('user_id', user.id)
          .order('activity_date', { ascending: false })
          .limit(180)
      ).catch(() => ({ data: null, error: { message: 'unavailable' } })),
      Promise.resolve(
        supabaseAdmin
          .from('student_streak_state')
          .select('current_streak')
          .eq('user_id', user.id)
          .maybeSingle()
      ).catch(() => ({ data: null, error: null })),
      Promise.resolve(getXPBalance(supabaseAdmin, user.id)).catch(() => 0),
    ]);

    const existing = existingRes?.data as Record<string, any> | null;
    const lookupError = existingRes?.error || null;

    if (!lookupError && existing?.league_tier) {
      const normalizedDbTier = normalizeLeagueTier(String(existing.league_tier));
      if (normalizedDbTier !== 'unranked') {
        previousTier = normalizedDbTier;
      }
    }

    const usageRows =
      !usageRes?.error && Array.isArray(usageRes?.data)
        ? (usageRes.data as Array<Record<string, any>>)
        : [];
    const verifiedLedgerXp = Math.max(0, Number(ledgerBalance || 0));
    const hasAuthoritativeServerLedger = usageRows.length > 0 || verifiedLedgerXp > 0;

    let effectiveTotalXp = input.totalXp;
    let effectiveWeeklyXp = Math.min(input.totalXp, input.weeklyXp ?? input.totalXp);
    let effectiveQuestionsSolved = input.questionsSolved;
    let effectiveCorrectCount = Math.min(
      effectiveQuestionsSolved,
      Math.max(0, input.correctCount ?? 0)
    );
    let effectiveSessionsCompleted = Math.max(0, input.sessionsCompleted ?? 0);
    let effectiveAccuracyPercent =
      effectiveQuestionsSolved > 0
        ? Math.max(
            0,
            Math.min(
              100,
              Math.round((effectiveCorrectCount / Math.max(1, effectiveQuestionsSolved)) * 100)
            )
          )
        : 0;
    let effectiveConsistentWeeks = Math.max(0, input.consistentWeeks ?? 0);
    let effectiveActiveDaysCount = Math.max(0, input.activeDaysCount ?? 0);
    let effectiveDaysSinceLastActive = Math.max(0, input.daysSinceLastActive ?? 0);
    let effectiveStreakDays = input.streakDays;

    if (hasAuthoritativeServerLedger) {
      const todayWat = getLagosIsoDate();
      const metrics = computeLeagueMetricsFromUsageRows(
        usageRows.map((u) => ({
          activityDate: String(u.activity_date || ''),
          questionsPracticed: Math.max(0, Number(u.questions_practiced || 0)),
          correctCount: Math.max(0, Number(u.correct_count || 0)),
          studySeconds: Math.max(0, Number(u.study_seconds || 0)),
          sessionsCompleted: Math.max(0, Number(u.sessions_completed || 0)),
        })),
        todayWat
      );
      const usageTotalXp = usageRows.reduce(
        (sum, u) => sum + Math.max(0, Number(u.xp_earned || 0)),
        0
      );
      effectiveTotalXp = Math.max(usageTotalXp, verifiedLedgerXp);
      effectiveWeeklyXp = effectiveTotalXp;
      effectiveQuestionsSolved = metrics.totalSolved;
      effectiveCorrectCount = metrics.totalCorrect;
      effectiveSessionsCompleted = metrics.totalSessionsCompleted;
      effectiveAccuracyPercent = metrics.accuracyPercent;
      effectiveConsistentWeeks = metrics.consistentWeeks;
      effectiveActiveDaysCount = metrics.activeDaysCount;
      effectiveDaysSinceLastActive = metrics.daysSinceLastActive;
      effectiveStreakDays = Math.max(0, Number(streakRes?.data?.current_streak || 0));
    }

    const derived = resolveAuthoritativeLeagueTier({
      totalXp: effectiveTotalXp,
      questionsSolved: effectiveQuestionsSolved,
      correctCount: effectiveCorrectCount,
      sessionsCompleted: effectiveSessionsCompleted,
      streakDays: effectiveStreakDays,
      activeDaysCount: effectiveActiveDaysCount,
      previousTier,
      consistentWeeks: effectiveConsistentWeeks,
      accuracyPercent: effectiveAccuracyPercent,
      daysSinceLastActive: effectiveDaysSinceLastActive,
    });

    const liveRecord = upsertLiveUserLeaguePerformance({
      userId: user.id,
      displayName: safeName,
      totalXp: effectiveTotalXp,
      weeklyXp: effectiveWeeklyXp,
      streakDays: effectiveStreakDays,
      questionsSolved: effectiveQuestionsSolved,
      correctCount: effectiveCorrectCount,
      sessionsCompleted: effectiveSessionsCompleted,
      accuracyPercent: effectiveAccuracyPercent,
      consistentWeeks: effectiveConsistentWeeks,
      activeDaysCount: effectiveActiveDaysCount,
      daysSinceLastActive: effectiveDaysSinceLastActive,
      previousTierOverride: previousTier,
    });

    if (derived.tier === 'unranked' || !liveRecord) {
      return res.json({
        status: 'unranked',
        tier: 'unranked',
        previousTier,
        movement: 'stayed',
        leagueScore: 0,
        totalXp: 0,
        questionsSolved: 0,
        accuracyPercent: 0,
        consistentWeeks: 0,
        daysSinceLastActive: 0,
        weekKey,
      });
    }

    if (lookupError) {
      return res.json({
        status: 'synced',
        tier: liveRecord.leagueTier,
        previousTier: liveRecord.previousTier,
        movement: liveRecord.movement,
        leagueScore: liveRecord.leagueScore,
        totalXp: liveRecord.xp,
        questionsSolved: liveRecord.questionsSolved,
        accuracyPercent: liveRecord.accuracyPercent,
        consistentWeeks: liveRecord.consistentWeeks,
        daysSinceLastActive: liveRecord.daysSinceLastActive,
        weekKey,
      });
    }

    const nowIso = new Date().toISOString();
    const { error: upsertError } = await supabaseAdmin
      .from('student_league_standings')
      .upsert(
        {
          user_id: user.id,
          display_name: safeName,
          avatar_color: liveRecord.avatarColor,
          league_tier: derived.tier,
          previous_tier: previousTier,
          movement: derived.movement,
          league_score: liveRecord.leagueScore,
          correct_count: liveRecord.correctCount,
          accuracy_percent: liveRecord.accuracyPercent,
          sessions_completed: liveRecord.sessionsCompleted,
          active_days_count: liveRecord.activeDaysCount,
          consistent_weeks: liveRecord.consistentWeeks,
          weekly_xp: liveRecord.weeklyXp,
          total_xp: liveRecord.xp,
          streak_days: liveRecord.streakDays,
          questions_solved: liveRecord.questionsSolved,
          week_key: weekKey,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      );

    return res.json({
      status: upsertError ? 'synced_memory' : 'synced',
      tier: derived.tier,
      previousTier,
      movement: derived.movement,
      leagueScore: liveRecord.leagueScore,
      totalXp: liveRecord.xp,
      questionsSolved: liveRecord.questionsSolved,
      accuracyPercent: liveRecord.accuracyPercent,
      consistentWeeks: liveRecord.consistentWeeks,
      daysSinceLastActive: liveRecord.daysSinceLastActive,
      weekKey,
    });
  } catch {
    const liveRecord = upsertLiveUserLeaguePerformance({
      userId: user.id,
      displayName: safeName,
      totalXp: input.totalXp,
      weeklyXp: Math.min(input.totalXp, input.weeklyXp ?? input.totalXp),
      streakDays: input.streakDays,
      questionsSolved: input.questionsSolved,
      correctCount: input.correctCount,
      sessionsCompleted: input.sessionsCompleted,
      accuracyPercent: input.accuracyPercent,
      consistentWeeks: input.consistentWeeks,
      activeDaysCount: input.activeDaysCount,
      daysSinceLastActive: input.daysSinceLastActive,
      previousTierOverride: previousTier,
    });
    return res.json({
      status: 'synced_memory',
      tier: liveRecord?.leagueTier || 'unranked',
      previousTier,
      movement: liveRecord?.movement || 'stayed',
      leagueScore: liveRecord?.leagueScore || 0,
      totalXp: liveRecord?.xp ?? input.totalXp,
      questionsSolved: liveRecord?.questionsSolved || input.questionsSolved,
      accuracyPercent: liveRecord?.accuracyPercent || 0,
      consistentWeeks: liveRecord?.consistentWeeks || 0,
      daysSinceLastActive: liveRecord?.daysSinceLastActive || 0,
      weekKey,
    });
  }
}

router.post('/league/sync', requireAuth, validateBody(leagueSyncSchema), handleLeagueSync);
router.post('/leagues/sync', requireAuth, validateBody(leagueSyncSchema), handleLeagueSync);

/**
 * Fetch cross-user league standings across all 5 divisions
 * (Novice -> Challenger -> Contender -> Master -> Legend), ranked by Performance-Weighted League Score.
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
    const { rows: dbRows, byUserMeta, hadDbSuccess } = await fetchAllRealUserLeagueRowsFromDb();
    const liveMe = getLiveUserLeagueRecord(userId);
    const dbMe = byUserMeta.get(userId);

    const userTier: ServerLeagueTier = liveMe?.leagueTier || dbMe?.tier || 'unranked';
    const previousTier: ServerLeagueTier = liveMe?.previousTier || dbMe?.previousTier || 'unranked';
    const movement = liveMe?.movement || dbMe?.movement || 'stayed';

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
      (userTier !== 'unranked' ? allTiers[userTier].find(r => r.isCurrentUser) : null) ||
      standings.find(r => r.isCurrentUser) ||
      null;

    const totalSyncedUsers = PLACED_LEAGUE_TIERS.reduce(
      (sum, t) => sum + allTiers[t].length,
      0
    );

    return res.json({
      source: hadDbSuccess || totalSyncedUsers > 0 ? 'supabase' : 'local_fallback',
      currentUserTier: userTier,
      previousTier,
      movement,
      requestedTier: activeTier,
      currentUserRank: myRow?.rank ?? null,
      currentUserScore: liveMe?.leagueScore ?? dbMe?.leagueScore ?? myRow?.leagueScore ?? 0,
      scoreFormula: LEAGUE_SCORE_WEIGHTS,
      leagueRules: LEAGUE_THRESHOLDS,
      standings,
      allTiers,
    });
  } catch {
    const liveMe = getLiveUserLeagueRecord(userId);
    const activeTier: PlacedLeagueTier = requestedTier || liveMe?.leagueTier || 'novice';
    const allTiers = {
      novice: annotateStandingsWithZones(mergeCrossUserLeagueRowsForTier('novice', []), 'novice', userId),
      challenger: annotateStandingsWithZones(
        mergeCrossUserLeagueRowsForTier('challenger', []),
        'challenger',
        userId
      ),
      contender: annotateStandingsWithZones(
        mergeCrossUserLeagueRowsForTier('contender', []),
        'contender',
        userId
      ),
      master: annotateStandingsWithZones(mergeCrossUserLeagueRowsForTier('master', []), 'master', userId),
      legend: annotateStandingsWithZones(mergeCrossUserLeagueRowsForTier('legend', []), 'legend', userId),
    };
    const standings = allTiers[activeTier];
    const myRow = standings.find(r => r.isCurrentUser) || null;
    const totalSyncedUsers = PLACED_LEAGUE_TIERS.reduce(
      (sum, t) => sum + allTiers[t].length,
      0
    );

    return res.json({
      source: totalSyncedUsers > 0 ? 'supabase' : 'local_fallback',
      currentUserTier: liveMe?.leagueTier || 'unranked',
      previousTier: liveMe?.previousTier || 'unranked',
      movement: liveMe?.movement || 'stayed',
      requestedTier: activeTier,
      currentUserRank: myRow?.rank ?? null,
      currentUserScore: liveMe?.leagueScore ?? myRow?.leagueScore ?? 0,
      scoreFormula: LEAGUE_SCORE_WEIGHTS,
      leagueRules: LEAGUE_THRESHOLDS,
      standings,
      allTiers,
    });
  }
}

router.get('/league', requireAuth, handleGetLeague);
router.get('/leagues', requireAuth, handleGetLeague);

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
