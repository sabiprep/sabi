import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  Crown,
  Flame,
  Medal,
  Shield,
  TrendingDown,
  TrendingUp,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { SabiAppChrome } from '../components/common/SabiAppChrome';
import {
  getWonderlandDashboardState,
  type LeagueRow,
} from '../utils/wonderlandStudentState';
import {
  LEAGUE_TIER_META,
  PLACED_LEAGUE_TIERS,
  getMultiTierLeagueSnapshot,
  loadCachedRemoteLeagueTables,
  syncGamificationSnapshot,
  type PlacedLeagueTier,
} from '../utils/progressInsightsEngine';
import { sound } from '../utils/soundEffects';

const TIER_LIST: readonly PlacedLeagueTier[] = PLACED_LEAGUE_TIERS;

const TIER_SHORT_REQUIREMENTS: Record<PlacedLeagueTier, string> = {
  novice: 'Starter',
  challenger: '220+ pts · 45%',
  contender: '550+ pts · 1w',
  master: '1,000+ pts · 2w',
  legend: '1,650+ pts · 3w',
};

/**
 * SCREEN 7B (`/progress/league`): MY LEAGUE AWARDS & 5-TIER PERFORMANCE STANDINGS
 * Features:
 *  - Starts Unranked until the student logs real practice activity
 *  - 5 progressive divisions: Novice -> Challenger -> Contender -> Master -> Legend
 *  - Ranked strictly by Performance-Weighted League Score (verified correct answers, accuracy quality, session completions, consistency)
 *  - Automatic background sync via `/api/gamification/league` when signed in
 */
export function Screen7bLeagueWonderland() {
  const navigate = useNavigate();
  const [progressRev, setProgressRev] = useState(0);
  const [leagueRev, setLeagueRev] = useState(0);

  useEffect(() => {
    const onProgress = () => setProgressRev((r) => r + 1);
    const onLeague = () => setLeagueRev((r) => r + 1);
    window.addEventListener('sabi-progress-updated', onProgress);
    window.addEventListener('sabi-league-updated', onLeague);
    return () => {
      window.removeEventListener('sabi-progress-updated', onProgress);
      window.removeEventListener('sabi-league-updated', onLeague);
    };
  }, []);

  const dashboard = useMemo(() => getWonderlandDashboardState(), [progressRev, leagueRev]);
  const [remoteTables, setRemoteTables] = useState<Partial<Record<PlacedLeagueTier, LeagueRow[]>>>(
    () => loadCachedRemoteLeagueTables().tables
  );
  const [syncSource, setSyncSource] = useState<'local' | 'supabase'>(
    () => loadCachedRemoteLeagueTables().source
  );

  useEffect(() => {
    const cached = loadCachedRemoteLeagueTables();
    if (cached.source === 'supabase') {
      setRemoteTables((prev) => ({ ...prev, ...cached.tables }));
      setSyncSource('supabase');
    }
  }, [leagueRev]);

  const snapshot = useMemo(
    () => getMultiTierLeagueSnapshot({ remoteTables, syncSource }),
    [remoteTables, syncSource, progressRev, leagueRev]
  );

  const [selectedTier, setSelectedTier] = useState<PlacedLeagueTier>(() =>
    snapshot.currentTier === 'unranked' ? 'novice' : snapshot.currentTier
  );
  const [showGuideDrawer, setShowGuideDrawer] = useState(false);

  useEffect(() => {
    if (!showGuideDrawer) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowGuideDrawer(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGuideDrawer]);

  // Sync authenticated student's performance & pull live standings across all 5 divisions
  useEffect(() => {
    let active = true;
    syncGamificationSnapshot(selectedTier).then((res) => {
      if (!active) return;
      if (res.source === 'supabase') {
        if (res.allTiers && Object.keys(res.allTiers).length > 0) {
          setRemoteTables((prev) => ({ ...prev, ...res.allTiers }));
          setSyncSource('supabase');
        } else if (res.standings.length > 0) {
          setRemoteTables((prev) => ({ ...prev, [selectedTier]: res.standings }));
          setSyncSource('supabase');
        }
      }
    });
    return () => {
      active = false;
    };
  }, [selectedTier, progressRev]);

  const tierMeta = LEAGUE_TIER_META[selectedTier];
  const rows = snapshot.tables[selectedTier];
  const isViewingOwnTier = snapshot.currentTier === selectedTier;
  const promoteCutoffIndex = rows.findIndex((r) => r.zone !== 'promote');
  const firstDemoteIndex = rows.findIndex((r) => r.zone === 'demote');

  const renderTierIcon = (tierId: PlacedLeagueTier) => {
    if (tierId === 'legend') return <Crown size={18} strokeWidth={2.4} />;
    if (tierId === 'master') return <Award size={18} strokeWidth={2.4} />;
    if (tierId === 'contender') return <Medal size={18} strokeWidth={2.4} />;
    if (tierId === 'challenger') return <Flame size={18} strokeWidth={2.4} />;
    return <Trophy size={18} strokeWidth={2.4} />;
  };

  return (
    <SabiAppChrome
      activeTab="progress"
      backdropVariant="progress"
      streakDays={dashboard.streakDays}
      xpBalance={dashboard.xpBalance}
    >
      <main className="w-full max-w-[1200px] mx-auto px-3.5 sm:px-5 lg:px-8 pt-3 sm:pt-5 lg:pt-6 pb-5">
        {/* TOP BAR */}
        <header className="flex items-center justify-between gap-3 mb-3.5 sm:mb-5">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/progress')}
              aria-label="Back to Progress Hub"
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-[0.875rem] bg-white text-[#29065E] flex items-center justify-center transition-transform active:translate-y-[1px] cursor-pointer shrink-0"
              style={{ boxShadow: '0 3.5px 0 #E2C700' }}
            >
              <ChevronLeft size={21} strokeWidth={2.8} />
            </button>
            <div className="min-w-0">
              <h1
                className="text-[1.45rem] sm:text-[2rem] font-bold text-[#260559] leading-tight truncate"
                style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
              >
                League Standings
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              try {
                sound.playTap();
              } catch {
                // ignore
              }
              setShowGuideDrawer(true);
            }}
            aria-haspopup="dialog"
            aria-expanded={showGuideDrawer}
            className="px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-[14px] bg-white hover:bg-[#FAF7FF] text-[#260559] font-extrabold text-[12.5px] sm:text-[13.5px] inline-flex items-center gap-1.5 transition-transform active:translate-y-[1px] cursor-pointer shrink-0"
            style={{ boxShadow: '0 3.5px 0 #E2C700' }}
          >
            <BookOpen size={16} className="text-[#6C19E5]" strokeWidth={2.5} />
            <span>League Guide</span>
          </button>
        </header>

        {/* PROMOTION / DEMOTION MOVEMENT BANNER */}
        {snapshot.movement === 'promoted' && snapshot.currentTier !== 'unranked' && (
          <section
            className="mb-4 rounded-[20px] bg-[#059669] px-4 py-3.5 text-white flex items-center justify-between gap-3"
            style={{ boxShadow: '0 4px 0 #046C4E' }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <TrendingUp size={22} className="text-[#FFE824] shrink-0" />
              <div className="min-w-0">
                <div className="text-[14.5px] font-extrabold">
                  Promoted to {LEAGUE_TIER_META[snapshot.currentTier].name}!
                </div>
                <p className="text-[12.5px] font-semibold text-[#D1FAE5]">
                  Your verified accuracy, completed sessions, and consistency moved you up a division.
                </p>
              </div>
            </div>
          </section>
        )}

        {snapshot.movement === 'demoted' && snapshot.currentTier !== 'unranked' && (
          <section
            className="mb-4 rounded-[20px] bg-[#DC2626] px-4 py-3.5 text-white flex items-center justify-between gap-3"
            style={{ boxShadow: '0 4px 0 #991B1B' }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <TrendingDown size={22} className="text-[#FFE824] shrink-0" />
              <div className="min-w-0">
                <div className="text-[14.5px] font-extrabold">
                  Dropped to {LEAGUE_TIER_META[snapshot.currentTier].name}
                </div>
                <p className="text-[12.5px] font-semibold text-[#FEE2E2]">
                  Your performance score dipped below the division floor. Practise accurately today to earn promotion back!
                </p>
              </div>
            </div>
          </section>
        )}

        {/* UNRANKED CALLOUT FOR BRAND-NEW ACCOUNTS */}
        {!snapshot.isPlaced && (
          <section
            className="mb-5 rounded-[24px] bg-[#2A085E] px-5 py-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            style={{ boxShadow: '0 5px 0 #170338' }}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-[52px] h-[52px] rounded-[16px] bg-[#FFE824] text-[#260559] flex items-center justify-center shrink-0">
                <Trophy size={26} strokeWidth={2.4} />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-extrabold uppercase tracking-[0.07em] text-[#FFE51E]">
                  CURRENT STATUS · UNRANKED
                </div>
                <h2 className="text-[19px] sm:text-[21px] font-extrabold text-white leading-tight">
                  You’re not placed in a league yet
                </h2>
                <p className="mt-0.5 text-[13px] font-semibold text-[#D9C7FA]">
                  Complete any Smart Practice, Custom, or CBT session to enter Novice League and climb
                  through Challenger, Contender, Master, and Legend.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate('/practice/setup?pace=smart')}
              className="px-5 py-3 rounded-[16px] bg-[#FFE824] hover:brightness-105 text-[#260559] font-extrabold text-[14px] uppercase tracking-wide inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              style={{
                fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                boxShadow: '0 4px 0 #C7AD00',
              }}
            >
              <Zap size={16} className="fill-[#6C19E5] text-[#6C19E5]" />
              <span>Enter Novice League</span>
            </button>
          </section>
        )}

        {/* 5-TIER SWITCHER CARDS (NOVICE -> CHALLENGER -> CONTENDER -> MASTER -> LEGEND) */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3 mb-5">
          {TIER_LIST.map((tierId) => {
            const meta = LEAGUE_TIER_META[tierId];
            const isActive = selectedTier === tierId;
            const isUserHere = snapshot.currentTier === tierId;
            return (
              <button
                key={tierId}
                type="button"
                onClick={() => {
                  try {
                    sound.playTap();
                  } catch {
                    // ignore
                  }
                  setSelectedTier(tierId);
                }}
                aria-pressed={isActive}
                className={`relative rounded-[20px] p-3 sm:p-3.5 text-left transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[#2A085E] text-white ring-2 ring-[#6C19E5]'
                    : 'bg-white text-[#260559] hover:bg-[#FAF7FF]'
                }`}
                style={{
                  boxShadow: isActive ? '0 5px 0 #170338' : '0 4px 0 #E2C700',
                }}
              >
                {isUserHere && (
                  <span className="absolute -top-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-[#FFE824] text-[#260559] text-[10px] font-extrabold uppercase tracking-wider">
                    YOU
                  </span>
                )}
                <div className="flex items-center gap-2">
                  <div
                    className="w-8 h-8 rounded-[11px] flex items-center justify-center shrink-0"
                    style={{ backgroundColor: meta.badgeBg, color: meta.badgeText }}
                  >
                    {renderTierIcon(tierId)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13.5px] sm:text-[14.5px] font-extrabold leading-tight truncate">
                      {meta.shortLabel}
                    </div>
                    <div
                      className={`text-[10.5px] font-bold truncate ${
                        isActive ? 'text-[#D5C3F7]' : 'text-[#6E5C91]'
                      }`}
                    >
                      {TIER_SHORT_REQUIREMENTS[tierId]}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </section>

        {/* FULL-WIDTH STANDINGS TABLE */}
        <section
          className="bg-white rounded-[24px] overflow-hidden"
          style={{ boxShadow: '0 4px 0 #E2C700' }}
        >
          {/* Tier Banner Header */}
          <div
            className="px-5 py-4 sm:px-6 sm:py-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            style={{ backgroundColor: tierMeta.bannerBg }}
          >
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold uppercase tracking-[0.07em] text-white/85">
                {isViewingOwnTier ? 'YOUR ACTIVE DIVISION' : 'DIVISION STANDINGS'} ·{' '}
                {snapshot.daysLeftInWeek} DAYS LEFT
              </div>
              <h2
                className="text-[22px] sm:text-[26px] font-bold text-white leading-tight"
                style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
              >
                {tierMeta.name}
              </h2>
              <p className="text-[12.5px] sm:text-[13.5px] font-semibold text-white/90">
                {tierMeta.tagline}
              </p>
            </div>

            <div className="flex items-center gap-2.5 self-start sm:self-center shrink-0 flex-wrap">
              {snapshot.isPlaced && (
                <div className="px-3 py-2 rounded-[14px] bg-black/20 text-left">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-white/80">
                    League Score · Accuracy
                  </div>
                  <div className="text-[13.5px] font-extrabold text-white tabular-nums">
                    {snapshot.leagueScore.toLocaleString()} pts · {snapshot.accuracyPercent}%
                  </div>
                </div>
              )}

              {isViewingOwnTier && snapshot.currentRank && (
                <div className="px-3.5 py-2 rounded-[14px] bg-black/20 text-right shrink-0">
                  <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-white/80">
                    Your Rank
                  </div>
                  <div
                    className="text-[22px] font-bold text-[#FFE824] tabular-nums leading-none"
                    style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                  >
                    #{snapshot.currentRank}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Persisted 7d warning / 10d decay / 14d demotion strip */}
          {isViewingOwnTier && snapshot.inactivityStatus !== 'active' && snapshot.inactivityWarning && (
            <div
              className={`px-4 py-2.5 border-b text-[12px] font-extrabold flex items-center justify-between gap-2 flex-wrap ${
                snapshot.inactivityStatus === 'demoted_14d' || snapshot.inactivityStatus === 'decay_10d'
                  ? 'bg-[#FFF5F5] border-[#FECACA] text-[#991B1B]'
                  : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
              }`}
            >
              <span>{snapshot.inactivityWarning}</span>
              <button
                type="button"
                onClick={() => navigate('/practice/setup?pace=smart')}
                className="underline font-extrabold text-[#6C19E5] cursor-pointer shrink-0"
              >
                Practise Now
              </button>
            </div>
          )}

          {/* Promotion block hint if League Score met but consistency or accuracy pending */}
          {isViewingOwnTier && snapshot.promotionBlockReason && snapshot.scoreToNextTier === 0 && (
            <div className="px-4 py-2.5 bg-[#FFFBEB] border-b border-[#FDE68A] text-[12px] font-extrabold text-[#92400E] flex items-center justify-between gap-2 flex-wrap">
              <span>
                Next tier ({snapshot.nextTierName}): {snapshot.promotionBlockReason}.
              </span>
              <button
                type="button"
                onClick={() => setShowGuideDrawer(true)}
                className="underline font-extrabold text-[#6C19E5] cursor-pointer"
              >
                View League Guide
              </button>
            </div>
          )}

          {/* Honest transparency strip when viewing offline/unauthenticated division state */}
          {syncSource === 'local' && (
            <div className="px-4 py-2.5 bg-[#FAF5FF] border-b border-[#EDE4FD] text-[12px] font-bold text-[#5A467A] flex items-center justify-between gap-2 flex-wrap">
              <span>
                Showing your real offline score · Sign in online to sync live SABI scholar standings in{' '}
                {tierMeta.name}.
              </span>
            </div>
          )}

          {/* Standings Rows */}
          <div className="p-3.5 sm:p-5 space-y-2">
            {rows.length === 0 ? (
              <div className="rounded-[18px] bg-[#FAF8FF] border border-dashed border-[#D8C5FA] px-4 py-6 text-center">
                <div className="text-[15.5px] font-extrabold text-[#260559]">
                  No synced peers in {tierMeta.name} yet
                </div>
                <p className="mt-1 text-[13px] font-semibold text-[#5A467A] max-w-[480px] mx-auto leading-snug">
                  {selectedTier === 'novice'
                    ? 'Practise any JAMB question while signed in to place yourself in Novice League and compete with real scholars.'
                    : `Reach ${tierMeta.minScore.toLocaleString()}+ League Score${
                        tierMeta.minConsistentWeeks > 0
                          ? `, ${tierMeta.minConsistentWeeks} consistent week${tierMeta.minConsistentWeeks === 1 ? '' : 's'}`
                          : ''
                      }, and >= ${tierMeta.minAccuracyPercent}% accuracy while signed in to enter ${tierMeta.name}.`}
                </p>
              </div>
            ) : (
              rows.map((row, idx) => {
                const showPromotionLine =
                  tierMeta.promoteTarget !== null &&
                  promoteCutoffIndex > 0 &&
                  idx === promoteCutoffIndex;
                const showDemotionLine =
                  tierMeta.demoteTarget !== null &&
                  firstDemoteIndex > 0 &&
                  idx === firstDemoteIndex;
                const displayScore =
                  typeof row.leagueScore === 'number' && row.leagueScore > 0
                    ? row.leagueScore
                    : row.xp;

                return (
                  <React.Fragment key={`${selectedTier}-${row.rank}-${row.name}`}>
                    {showPromotionLine && (
                      <div className="py-1.5 flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-[#059669]">
                        <div className="flex-1 h-px bg-[#A7F3D0]" />
                        <span className="inline-flex items-center gap-1">
                          <ArrowUpRight size={13} />
                          Top {promoteCutoffIndex} promote to {tierMeta.promoteTarget}
                        </span>
                        <div className="flex-1 h-px bg-[#A7F3D0]" />
                      </div>
                    )}

                    {showDemotionLine && (
                      <div className="py-1.5 flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-[#DC2626]">
                        <div className="flex-1 h-px bg-[#FECACA]" />
                        <span className="inline-flex items-center gap-1">
                          <ArrowDownRight size={13} />
                          Demotion zone · drops to {tierMeta.demoteTarget}
                        </span>
                        <div className="flex-1 h-px bg-[#FECACA]" />
                      </div>
                    )}

                    <div
                      className={`flex items-center justify-between gap-3 px-3.5 py-3 rounded-[16px] transition-colors ${
                        row.isCurrentUser
                          ? 'bg-[#F3ECFF] ring-2 ring-[#6C19E5]'
                          : row.zone === 'demote'
                          ? 'bg-[#FFF5F5]'
                          : 'bg-[#FAF8FF]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-6 text-center text-[15.5px] font-extrabold tabular-nums shrink-0 ${
                            row.rank === 1
                              ? 'text-[#D97706]'
                              : row.rank === 2
                              ? 'text-[#6C19E5]'
                              : row.rank === 3
                              ? 'text-[#B45309]'
                              : 'text-[#5E4A80]'
                          }`}
                        >
                          {row.rank}
                        </span>
                        <div
                          className="w-[38px] h-[38px] rounded-full flex items-center justify-center text-white font-extrabold text-[14.5px] shrink-0"
                          style={{ backgroundColor: row.avatarBg }}
                        >
                          {row.initial}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[15px] sm:text-[16px] font-extrabold text-[#260559] truncate">
                            {row.name}
                          </div>
                          <div className="mt-0.5 flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] font-bold text-[#6E5C91]">
                            {typeof row.accuracyPercent === 'number' &&
                              (row.questionsSolved || 0) > 0 && (
                                <span className="text-[#4C1D95]">
                                  {row.accuracyPercent}% accuracy
                                </span>
                              )}
                            {typeof row.correctCount === 'number' && row.correctCount > 0 ? (
                              <span>
                                {row.correctCount.toLocaleString()}/{(row.questionsSolved || 0).toLocaleString()} right
                              </span>
                            ) : (
                              typeof row.questionsSolved === 'number' &&
                              row.questionsSolved > 0 && (
                                <span>{row.questionsSolved.toLocaleString()} solved</span>
                              )
                            )}
                            {typeof row.sessionsCompleted === 'number' && row.sessionsCompleted > 0 && (
                              <span>{row.sessionsCompleted} sessions</span>
                            )}
                            {typeof row.streakDays === 'number' && row.streakDays > 0 && (
                              <span>{row.streakDays}d streak</span>
                            )}
                            {typeof row.consistentWeeks === 'number' && row.consistentWeeks > 0 && (
                              <span>{row.consistentWeeks}w consistent</span>
                            )}
                            {row.zone === 'promote' && tierMeta.promoteTarget && (
                              <span className="text-[#059669]">
                                · Promoting to {tierMeta.promoteTarget}
                              </span>
                            )}
                            {row.zone === 'demote' && tierMeta.demoteTarget && (
                              <span className="text-[#DC2626]">
                                · At risk of dropping to {tierMeta.demoteTarget}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-[15px] sm:text-[16px] font-extrabold text-[#260559] tabular-nums whitespace-nowrap">
                          {displayScore.toLocaleString()} pts
                        </div>
                        <div className="text-[10.5px] font-bold text-[#6E5C91] tabular-nums whitespace-nowrap">
                          {row.xp.toLocaleString()} XP
                        </div>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })
            )}

            {rows.length === 1 && rows[0]?.isCurrentUser && (
              <div className="mt-2 rounded-[14px] bg-[#FAF8FF] border border-[#EDE4FD] px-3.5 py-2.5 text-[12px] font-semibold text-[#5A467A]">
                {syncSource === 'supabase'
                  ? `You're the first active scholar in ${tierMeta.name} this week — more SABI learners will appear here as they practise.`
                  : `Showing your solo ${tierMeta.name} standing offline. Connect online and sign in to match with other real SABI scholars.`}
              </div>
            )}
          </div>
        </section>
      </main>

      {/* TOGGLEABLE LEAGUE GUIDE DRAWER */}
      {showGuideDrawer && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#18033B]/55 backdrop-blur-[2px]"
          onClick={() => setShowGuideDrawer(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="league-guide-title"
            className="w-full max-w-[430px] h-full bg-white text-[#260559] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#2A085E] text-white flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Shield size={20} className="text-[#FFE824] shrink-0" />
                <h2
                  id="league-guide-title"
                  className="text-[18px] font-extrabold leading-tight truncate"
                  style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                >
                  5-Tier Performance League Guide
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideDrawer(false)}
                aria-label="Close League Guide"
                className="w-9 h-9 rounded-[12px] bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <X size={18} strokeWidth={2.6} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-[13px] font-semibold text-[#4A356E] flex-1">
              {/* Live Eligibility Checklist */}
              <section className="rounded-[18px] bg-[#FAF7FF] border border-[#E4D6FA] p-4 space-y-2.5">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#6C19E5]">
                  YOUR PERFORMANCE STANDING
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-[12.5px]">
                  <div className="rounded-[12px] bg-white px-3 py-2 border border-[#EDE4FD]">
                    <div className="text-[11px] text-[#6E5C91] font-bold">League Score</div>
                    <div className="text-[15px] font-extrabold text-[#260559] tabular-nums">
                      {snapshot.leagueScore.toLocaleString()} pts
                    </div>
                  </div>
                  <div className="rounded-[12px] bg-white px-3 py-2 border border-[#EDE4FD]">
                    <div className="text-[11px] text-[#6E5C91] font-bold">Consistent Weeks</div>
                    <div className="text-[15px] font-extrabold text-[#260559] tabular-nums">
                      {snapshot.consistentWeeks} wk ({snapshot.activeDaysThisWeek}/5 this wk)
                    </div>
                  </div>
                  <div className="rounded-[12px] bg-white px-3 py-2 border border-[#EDE4FD]">
                    <div className="text-[11px] text-[#6E5C91] font-bold">Overall Accuracy</div>
                    <div className="text-[15px] font-extrabold text-[#260559] tabular-nums">
                      {snapshot.accuracyPercent}%
                    </div>
                  </div>
                  <div className="rounded-[12px] bg-white px-3 py-2 border border-[#EDE4FD]">
                    <div className="text-[11px] text-[#6E5C91] font-bold">Sessions · Streak</div>
                    <div className="text-[15px] font-extrabold text-[#260559] tabular-nums">
                      {snapshot.sessionsCompleted} · {snapshot.streakDays}d
                    </div>
                  </div>
                </div>
                {snapshot.promotionBlockReason && (
                  <p className="text-[12px] font-bold text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-[10px] px-3 py-2">
                    {snapshot.promotionBlockReason}
                  </p>
                )}
              </section>

              {/* Performance Score Formula */}
              <section className="rounded-[15px] bg-[#F4EFFC] border border-[#D8C5FA] p-3.5 space-y-1.5">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#6C19E5]">
                  HOW LEAGUE SCORE IS CALCULATED (ROLLING 14 DAYS)
                </div>
                <ul className="list-disc pl-4 space-y-1 text-[12px] text-[#3C2263]">
                  <li>
                    <strong>Rolling 14-Day Verified XP × Accuracy</strong>: server-verified XP earned over the last 14 days scales directly with your verified accuracy.
                  </li>
                  <li>
                    <strong>Difficulty-weighted correct answers</strong>: +6 base pts per right answer weighted by tier (<strong>Easy / Twin 1 = 0.85×</strong>, <strong>Standard / Twin 2 = 1.0×</strong>, <strong>Hard / Twin 3 = 1.2×</strong>; wrong guesses earn 0).
                  </li>
                  <li>
                    <strong>Full CBT &amp; sessions</strong>: <strong>+45 pts</strong> per full CBT mock and <strong>+20 pts</strong> per completed session, plus up to <strong>+150 pts</strong> accuracy quality bonus.
                  </li>
                  <li>
                    <strong>Consistency gates</strong>: upper tiers require sustained weekly study (Contender 1+ wk, Master 2+ wks, Legend 3+ wks).
                  </li>
                </ul>
              </section>

              {/* 5-Tier Promotion Rules */}
              <section className="space-y-2.5">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#059669]">
                  5-TIER PROMOTION LADDER
                </div>
                {TIER_LIST.map((tierId, index) => {
                  const meta = LEAGUE_TIER_META[tierId];
                  return (
                    <div
                      key={tierId}
                      className="rounded-[15px] bg-[#FAF7FF] border border-[#E4D6FA] p-3"
                    >
                      <div className="font-extrabold text-[#260559] flex items-center gap-1.5">
                        <CheckCircle2 size={15} className="text-[#6C19E5]" />
                        <span>
                          {index + 1}. {meta.name}
                        </span>
                      </div>
                      <p className="mt-1 text-[12px] leading-snug text-[#4A356E]">
                        {tierId === 'novice'
                          ? 'Unlocks on your first completed session. Login-only days do not count as active study days.'
                          : `Requires ${meta.minScore.toLocaleString()}+ League Score${
                              meta.minConsistentWeeks > 0
                                ? `, ${meta.minConsistentWeeks}+ consistent week(s)`
                                : ''
                            }, and >= ${meta.minAccuracyPercent}% overall accuracy.`}
                      </p>
                    </div>
                  );
                })}
              </section>

              {/* Demotion Rules */}
              <section className="rounded-[15px] bg-[#FFF5F5] border border-[#FECACA] p-3.5 space-y-1.5">
                <div className="font-extrabold text-[#DC2626] flex items-center gap-1.5">
                  <ArrowDownRight size={15} />
                  <span>Inactivity Warnings, Decay &amp; Demotion</span>
                </div>
                <ul className="list-disc pl-4 space-y-1 text-[12px] text-[#7F1D1D]">
                  <li>
                    <strong>7 days inactive</strong> triggers a persisted warning to protect your standing.
                  </li>
                  <li>
                    <strong>10 days inactive</strong> applies a <strong>-15% Rolling 14-Day League Score decay</strong>.
                  </li>
                  <li>
                    <strong>14+ days inactive</strong> applies <strong>-30% decay</strong> and demotes you one division.
                  </li>
                  <li>
                    Falling below your division floor in <strong>accuracy</strong> (min 10 Qs) or <strong>League Score</strong> also drops you one tier.
                  </li>
                </ul>
              </section>

              {snapshot.nextTierName && (
                <div className="rounded-[16px] bg-[#2A085E] p-3.5 text-white">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#FFE51E]">
                    NEXT PROMOTION TARGET
                  </div>
                  <div className="mt-0.5 text-[15px] font-extrabold">
                    {snapshot.scoreToNextTier > 0
                      ? `${snapshot.scoreToNextTier.toLocaleString()} pts to ${snapshot.nextTierName}`
                      : snapshot.promotionBlockReason || `Eligible for ${snapshot.nextTierName}`}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowGuideDrawer(false);
                      navigate('/practice/setup?pace=smart');
                    }}
                    className="mt-2.5 w-full py-2.5 rounded-[12px] bg-[#FFE824] hover:brightness-105 text-[#260559] font-extrabold text-[13px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span>Earn League Score Now</span>
                    <ArrowRight size={14} strokeWidth={2.8} />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </SabiAppChrome>
  );
}
