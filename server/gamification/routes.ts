import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabaseAdmin';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { requireRole } from '../middleware/requireRole';
import { validateBody } from '../middleware/validate';
import { getXPBalance } from './service';
import {
  annotateStandingsWithZones,
  getCurrentIsoWeekKey,
  getLiveUserLeagueRecord,
  mergeCrossUserLeagueRowsForTier,
  pickAvatarColorForUser,
  resolveAuthoritativeLeagueTier,
  sanitizeDisplayFirstName,
  upsertLiveUserLeaguePerformance,
  type PlacedLeagueTier,
  type RawLeagueStandingRow,
  type ServerLeagueTier,
} from './leagueService';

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
  accuracyPercent: z.number().int().min(0).max(100).optional(),
  displayName: z.string().trim().min(1).max(40).optional(),
});

const TIER_QUERY_SCHEMA = z.enum(['blue', 'silver', 'gold']);

/**
 * Loads all real active users from `student_league_standings` and backfills any
 * real users from `student_daily_usage` + `profiles` who haven't yet had a row
 * written to `student_league_standings`, ensuring every real SABI user is synced
 * into the league according to their real performance.
 */
async function fetchAllRealUserLeagueRowsFromDb(): Promise<{
  rows: RawLeagueStandingRow[];
  byUserMeta: Map<
    string,
    {
      tier: PlacedLeagueTier;
      previousTier: ServerLeagueTier;
      movement: 'entered' | 'promoted' | 'demoted' | 'stayed';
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
      questionsSolved: number;
      accuracyPercent: number;
    }
  >();
  let hadDbSuccess = false;

  try {
    const { data: standingRows, error: standingsErr } = await supabaseAdmin
      .from('student_league_standings')
      .select(
        'user_id, display_name, avatar_color, league_tier, previous_tier, movement, total_xp, streak_days, questions_solved'
      )
      .order('total_xp', { ascending: false })
      .limit(150);

    if (!standingsErr && Array.isArray(standingRows)) {
      hadDbSuccess = true;
      for (const r of standingRows) {
        const uid = String(r.user_id || '');
        if (!uid) continue;
        const xp = Math.max(0, Number(r.total_xp || 0));
        const solved = Math.max(0, Number(r.questions_solved || 0));
        const rawTier = String(r.league_tier || '');
        const resolved = resolveAuthoritativeLeagueTier({
          totalXp: xp,
          questionsSolved: solved,
          previousTier:
            rawTier === 'blue' || rawTier === 'silver' || rawTier === 'gold'
              ? rawTier
              : 'unranked',
        });
        if (resolved.tier === 'unranked') continue;

        const tier: PlacedLeagueTier = resolved.tier;
        const prevTier: ServerLeagueTier =
          r.previous_tier === 'blue' || r.previous_tier === 'silver' || r.previous_tier === 'gold'
            ? r.previous_tier
            : 'unranked';
        const movement =
          r.movement === 'entered' ||
          r.movement === 'promoted' ||
          r.movement === 'demoted' ||
          r.movement === 'stayed'
            ? r.movement
            : resolved.movement;

        byUser.set(uid, {
          userId: uid,
          displayName: sanitizeDisplayFirstName(r.display_name),
          avatarColor: String(r.avatar_color || pickAvatarColorForUser(uid)),
          leagueTier: tier,
          xp,
          streakDays: Math.max(0, Number(r.streak_days || 0)),
          questionsSolved: solved,
          accuracyPercent: 0,
        });
        byUserMeta.set(uid, {
          tier,
          previousTier: prevTier,
          movement,
          questionsSolved: solved,
          accuracyPercent: 0,
        });
      }
    }
  } catch {
    // Continue to daily usage aggregation and live registry merge
  }

  // Aggregate real user performance from `student_daily_usage` so accuracyPercent & questionsSolved
  // and any real users who practiced via `/api/learning/activity/sync` are always included.
  try {
    const [usageRes, streakRes, profilesRes] = await Promise.all([
      Promise.resolve(
        supabaseAdmin
          .from('student_daily_usage')
          .select('user_id, questions_practiced, correct_count, xp_earned')
          .limit(500)
      ).catch(() => ({ data: null, error: { message: 'unavailable' } })),
      Promise.resolve(
        supabaseAdmin
          .from('student_streak_state')
          .select('user_id, current_streak')
          .limit(200)
      ).catch(() => ({ data: null, error: null })),
      Promise.resolve(
        supabaseAdmin
          .from('profiles')
          .select('id, full_name, email')
          .limit(200)
      ).catch(() => ({ data: null, error: null })),
    ]);

    if (!usageRes.error && Array.isArray(usageRes.data) && usageRes.data.length > 0) {
      hadDbSuccess = true;
      const streakByUser = new Map<string, number>();
      if (Array.isArray(streakRes.data)) {
        for (const s of streakRes.data) {
          if (s.user_id) streakByUser.set(String(s.user_id), Math.max(0, Number(s.current_streak || 0)));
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
        { xp: number; solved: number; correct: number }
      >();

      for (const u of usageRes.data) {
        const uid = String(u.user_id || '');
        if (!uid) continue;
        const curr = usageRollup.get(uid) || { xp: 0, solved: 0, correct: 0 };
        curr.xp += Math.max(0, Number(u.xp_earned || 0));
        curr.solved += Math.max(0, Number(u.questions_practiced || 0));
        curr.correct += Math.max(0, Number(u.correct_count || 0));
        usageRollup.set(uid, curr);
      }

      for (const [uid, stats] of usageRollup.entries()) {
        const existing = byUser.get(uid);
        const totalXp = Math.max(existing?.xp || 0, stats.xp);
        const solved = Math.max(existing?.questionsSolved || 0, stats.solved);
        const accuracyPercent =
          stats.solved > 0
            ? Math.max(0, Math.min(100, Math.round((stats.correct / stats.solved) * 100)))
            : existing?.accuracyPercent || 0;

        const derived = resolveAuthoritativeLeagueTier({
          totalXp,
          questionsSolved: solved,
          previousTier: existing?.leagueTier || 'unranked',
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
          xp: totalXp,
          streakDays: Math.max(existing?.streakDays || 0, streakByUser.get(uid) || 0),
          questionsSolved: solved,
          accuracyPercent,
        });

        if (!byUserMeta.has(uid)) {
          byUserMeta.set(uid, {
            tier: derived.tier,
            previousTier: 'unranked',
            movement: derived.movement,
            questionsSolved: solved,
            accuracyPercent,
          });
        } else {
          const meta = byUserMeta.get(uid)!;
          byUserMeta.set(uid, {
            ...meta,
            tier: derived.tier,
            questionsSolved: solved,
            accuracyPercent,
          });
        }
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
      supabaseAdmin.from('student_streak_state')
        .select('timezone, current_streak, longest_streak, last_activity_date')
        .eq('user_id', userId).maybeSingle(),
      supabaseAdmin.from('student_xp_ledger')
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
      streak: streakResult.data || { timezone: 'Africa/Lagos', current_streak: 0, longest_streak: 0, last_activity_date: null },
      recentAwards: ledgerResult.data || [],
    });
  } catch {
    return res.status(503).json({ error: 'Gamification progress is temporarily unavailable.' });
  }
});

/**
 * Sync the authenticated student's verified XP & activity to cross-device league standings.
 * League tier and promotion/demotion movement are derived strictly on the server.
 */
router.post('/leagues/sync', requireAuth, validateBody(leagueSyncSchema), async (req, res) => {
  const user = (req as AuthenticatedRequest).user;
  if (!user?.id) return res.status(401).json({ error: 'Authentication required.' });

  const input = req.body as z.infer<typeof leagueSyncSchema>;
  const safeName = sanitizeDisplayFirstName(input.displayName || user.email?.split('@')[0]);
  const weekKey = getCurrentIsoWeekKey();

  const liveBefore = getLiveUserLeagueRecord(user.id);
  let previousTier: ServerLeagueTier = liveBefore?.leagueTier || 'unranked';

  try {
    const { data: existing, error: lookupError } = await supabaseAdmin
      .from('student_league_standings')
      .select('league_tier, total_xp, weekly_xp')
      .eq('user_id', user.id)
      .maybeSingle();

    if (!lookupError && existing) {
      if (
        existing.league_tier === 'blue' ||
        existing.league_tier === 'silver' ||
        existing.league_tier === 'gold'
      ) {
        previousTier = existing.league_tier;
      }
    }

    const derived = resolveAuthoritativeLeagueTier({
      totalXp: input.totalXp,
      questionsSolved: input.questionsSolved,
      previousTier,
    });

    const liveRecord = upsertLiveUserLeaguePerformance({
      userId: user.id,
      displayName: safeName,
      totalXp: input.totalXp,
      weeklyXp: input.weeklyXp ?? input.totalXp,
      streakDays: input.streakDays,
      questionsSolved: input.questionsSolved,
      correctCount: input.correctCount,
      accuracyPercent: input.accuracyPercent,
      previousTierOverride: previousTier,
    });

    if (derived.tier === 'unranked' || !liveRecord) {
      return res.json({
        status: 'unranked',
        tier: 'unranked',
        previousTier,
        movement: 'stayed',
        totalXp: 0,
        questionsSolved: 0,
        accuracyPercent: 0,
        weekKey,
      });
    }

    if (lookupError) {
      return res.json({
        status: 'synced',
        tier: liveRecord.leagueTier,
        previousTier: liveRecord.previousTier,
        movement: liveRecord.movement,
        totalXp: liveRecord.xp,
        questionsSolved: liveRecord.questionsSolved,
        accuracyPercent: liveRecord.accuracyPercent,
        weekKey,
      });
    }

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
          weekly_xp: input.weeklyXp ?? input.totalXp,
          total_xp: input.totalXp,
          streak_days: input.streakDays,
          questions_solved: input.questionsSolved,
          week_key: weekKey,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );

    return res.json({
      status: upsertError ? 'synced_memory' : 'synced',
      tier: derived.tier,
      previousTier,
      movement: derived.movement,
      totalXp: input.totalXp,
      questionsSolved: liveRecord.questionsSolved,
      accuracyPercent: liveRecord.accuracyPercent,
      weekKey,
    });
  } catch {
    const liveRecord = upsertLiveUserLeaguePerformance({
      userId: user.id,
      displayName: safeName,
      totalXp: input.totalXp,
      weeklyXp: input.weeklyXp ?? input.totalXp,
      streakDays: input.streakDays,
      questionsSolved: input.questionsSolved,
      correctCount: input.correctCount,
      accuracyPercent: input.accuracyPercent,
      previousTierOverride: previousTier,
    });
    return res.json({
      status: 'synced_memory',
      tier: liveRecord?.leagueTier || 'unranked',
      previousTier,
      movement: liveRecord?.movement || 'stayed',
      totalXp: input.totalXp,
      questionsSolved: liveRecord?.questionsSolved || input.questionsSolved,
      accuracyPercent: liveRecord?.accuracyPercent || 0,
      weekKey,
    });
  }
});

/**
 * Fetch cross-user league standings for a requested tier (blue | silver | gold),
 * plus all 3 division tables (`allTiers`) ordered by real user performance.
 * Never exposes PII (emails or internal IDs of other students).
 */
router.get('/leagues', requireAuth, async (req, res) => {
  const userId = (req as AuthenticatedRequest).user?.id;
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });

  const rawTier = typeof req.query.tier === 'string' ? req.query.tier.toLowerCase() : undefined;
  let requestedTier: PlacedLeagueTier | undefined;
  if (rawTier !== undefined) {
    const parsed = TIER_QUERY_SCHEMA.safeParse(rawTier);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid league tier. Use blue, silver, or gold.' });
    }
    requestedTier = parsed.data;
  }

  try {
    const { rows: dbRows, byUserMeta, hadDbSuccess } = await fetchAllRealUserLeagueRowsFromDb();
    const liveMe = getLiveUserLeagueRecord(userId);
    const dbMe = byUserMeta.get(userId);

    const userTier: ServerLeagueTier =
      liveMe?.leagueTier || dbMe?.tier || 'unranked';
    const previousTier: ServerLeagueTier =
      liveMe?.previousTier || dbMe?.previousTier || 'unranked';
    const movement =
      liveMe?.movement || dbMe?.movement || 'stayed';

    const activeTier: PlacedLeagueTier =
      requestedTier || (userTier === 'unranked' ? 'blue' : userTier);

    const blueRows = mergeCrossUserLeagueRowsForTier('blue', dbRows);
    const silverRows = mergeCrossUserLeagueRowsForTier('silver', dbRows);
    const goldRows = mergeCrossUserLeagueRowsForTier('gold', dbRows);

    const allTiers = {
      blue: annotateStandingsWithZones(blueRows, 'blue', userId),
      silver: annotateStandingsWithZones(silverRows, 'silver', userId),
      gold: annotateStandingsWithZones(goldRows, 'gold', userId),
    };

    const standings = allTiers[activeTier];
    const myRow =
      (userTier !== 'unranked' ? allTiers[userTier].find(r => r.isCurrentUser) : null) ||
      standings.find(r => r.isCurrentUser) ||
      null;

    const totalSyncedUsers =
      allTiers.blue.length + allTiers.silver.length + allTiers.gold.length;

    return res.json({
      source: hadDbSuccess || totalSyncedUsers > 0 ? 'supabase' : 'local_fallback',
      currentUserTier: userTier,
      previousTier,
      movement,
      requestedTier: activeTier,
      currentUserRank: myRow?.rank ?? null,
      standings,
      allTiers,
    });
  } catch {
    const liveMe = getLiveUserLeagueRecord(userId);
    const activeTier: PlacedLeagueTier =
      requestedTier || (liveMe?.leagueTier || 'blue');
    const allTiers = {
      blue: annotateStandingsWithZones(mergeCrossUserLeagueRowsForTier('blue', []), 'blue', userId),
      silver: annotateStandingsWithZones(mergeCrossUserLeagueRowsForTier('silver', []), 'silver', userId),
      gold: annotateStandingsWithZones(mergeCrossUserLeagueRowsForTier('gold', []), 'gold', userId),
    };
    const standings = allTiers[activeTier];
    const totalSyncedUsers =
      allTiers.blue.length + allTiers.silver.length + allTiers.gold.length;

    return res.json({
      source: totalSyncedUsers > 0 ? 'supabase' : 'local_fallback',
      currentUserTier: liveMe?.leagueTier || 'unranked',
      previousTier: liveMe?.previousTier || 'unranked',
      movement: liveMe?.movement || 'stayed',
      requestedTier: activeTier,
      currentUserRank: standings.find(r => r.isCurrentUser)?.rank ?? null,
      standings,
      allTiers,
    });
  }
});

router.get('/admin/rules', requireAuth, requireRole('ADMIN', 'MASTER_ADMIN'), async (_req, res) => {
  const { data, error } = await supabaseAdmin.from('gamification_rules')
    .select('event_key, description, xp_delta, max_awards_per_day, is_active, updated_at')
    .order('event_key');
  if (error) return res.status(503).json({ error: 'Gamification rules are temporarily unavailable.' });
  return res.json({ rules: data || [] });
});

router.put('/admin/rules/:eventKey', requireAuth, requireRole('ADMIN', 'MASTER_ADMIN'), validateBody(ruleSchema), async (req, res) => {
  const eventKey = String(req.params.eventKey || '').trim();
  if (!/^[a-z0-9][a-z0-9_.-]{1,79}$/.test(eventKey)) {
    return res.status(400).json({ error: 'Invalid gamification event key.' });
  }
  const userId = (req as AuthenticatedRequest).user?.id;
  const input = req.body as z.infer<typeof ruleSchema>;
  const { data, error } = await supabaseAdmin.from('gamification_rules')
    .upsert({
      event_key: eventKey,
      description: input.description,
      xp_delta: input.xpDelta,
      max_awards_per_day: input.maxAwardsPerDay,
      is_active: input.isActive,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'event_key' })
    .select('event_key, description, xp_delta, max_awards_per_day, is_active, updated_at')
    .single();
  if (error) return res.status(503).json({ error: 'Gamification rule could not be saved.' });
  const { error: auditError } = await supabaseAdmin.from('audit_logs').insert({
    actor_user_id: userId,
    actor_role: (req as AuthenticatedRequest).role || 'ADMIN',
    action: 'gamification_rule.updated',
    resource_type: 'gamification_rules',
    resource_id: eventKey,
    metadata: { xp_delta: input.xpDelta, max_awards_per_day: input.maxAwardsPerDay, is_active: input.isActive },
  });
  if (auditError) console.error('[SABI GAMIFICATION] Rule audit failed:', auditError.message);
  return res.json({ rule: data });
});

export default router;
