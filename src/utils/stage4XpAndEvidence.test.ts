import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DAILY_LOGIN_XP,
  MINI_ACTIVITY_DAILY_XP_CAP,
  THREE_HOUR_MAX_XP,
  THREE_HOUR_MIN_XP,
  THREE_HOUR_POOR_XP_CAP,
  THREE_HOUR_STUDY_SECONDS,
  WEEKLY_CONSISTENCY_XP,
  claimDailyLoginXp,
  computeThreeHourPerformanceXp,
  getEvidenceGateState,
  getIsoWeekKeyForDate,
  getRealUserProgress,
  getTodayIsoDate,
  isQualifyingStudyDayEntry,
  recordActiveStudySeconds,
  recordSessionDurationBonus,
  recordStudyActivity,
  saveRealUserProgress,
} from './userProgressStore';
import { STUDY_IDLE_THRESHOLD_MS, isActiveStudyTickEligible } from './studyTimeTracker';
import { getMultiTierLeagueSnapshot } from './progressInsightsEngine';

describe('Stage 4 — School-System XP Ledger, 3h Active Study Timer, 5-Day Gate & Leagues', () => {
  const storage = new Map<string, string>();

  beforeEach(() => {
    storage.clear();
    const mockStorage = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
      clear: () => storage.clear(),
    };
    vi.stubGlobal('window', {
      dispatchEvent: vi.fn(),
      localStorage: mockStorage,
    });
    vi.stubGlobal('localStorage', mockStorage);
  });

  it('pauses active study timer when hidden or idle >= 90s', () => {
    expect(
      isActiveStudyTickEligible({
        isPageVisible: true,
        nowMs: 100_000,
        lastInteractionMs: 50_000,
      })
    ).toBe(true);

    expect(
      isActiveStudyTickEligible({
        isPageVisible: false,
        nowMs: 100_000,
        lastInteractionMs: 99_000,
      })
    ).toBe(false);

    expect(
      isActiveStudyTickEligible({
        isPageVisible: true,
        nowMs: 200_000,
        lastInteractionMs: 200_000 - STUDY_IDLE_THRESHOLD_MS,
      })
    ).toBe(false);
  });

  it('logs daily check-in idempotently once per day with 0 free login XP and zero streak/evidence inflation', () => {
    const first = claimDailyLoginXp();
    expect(DAILY_LOGIN_XP).toBe(0);
    expect(first.awarded).toBe(false);
    expect(first.xpAwarded).toBe(0);
    expect(first.progress.totalXp).toBe(0);
    expect(first.progress.streakDays).toBe(0);
    expect(first.progress.lastActiveDate).toBeNull();

    const gate = getEvidenceGateState(first.progress);
    expect(gate.activePracticeDays).toBe(0);
    expect(gate.isEvidenceUnlocked).toBe(false);

    // Second call same day remains idempotent
    const second = claimDailyLoginXp();
    expect(second.awarded).toBe(false);
    expect(second.xpAwarded).toBe(0);
    expect(second.progress.totalXp).toBe(0);
  });

  it('caps mini-activities <= 15 XP/day under 3h and avoids double-counting when skipStudySeconds is true', () => {
    for (let i = 0; i < 6; i += 1) {
      recordStudyActivity({
        subject: 'Chemistry',
        topic: 'Periodic Table',
        isCorrect: true,
        mode: 'smart',
        elapsedSeconds: 30,
        skipStudySeconds: true,
      });
    }

    const p = getRealUserProgress();
    expect(p.dailyMiniXp).toBeLessThanOrEqual(MINI_ACTIVITY_DAILY_XP_CAP);
    expect(p.totalStudySeconds).toBe(0);

    recordSessionDurationBonus({
      mode: 'smart',
      durationSeconds: 180,
      completionBonusXp: 40,
      skipStudySeconds: true,
    });
    expect(getRealUserProgress().dailyMiniXp).toBeLessThanOrEqual(MINI_ACTIVITY_DAILY_XP_CAP);
    expect(getRealUserProgress().totalStudySeconds).toBe(0);
  });

  it('awards 3-hour study performance tiers (<= 30 XP if poor < 50%, 50–100 XP if solid >= 50%)', () => {
    expect(computeThreeHourPerformanceXp(THREE_HOUR_STUDY_SECONDS - 1, 20, 20)).toBe(0);
    expect(computeThreeHourPerformanceXp(THREE_HOUR_STUDY_SECONDS, 20, 6)).toBeLessThanOrEqual(
      THREE_HOUR_POOR_XP_CAP
    );
    const strongXp = computeThreeHourPerformanceXp(THREE_HOUR_STUDY_SECONDS, 20, 17);
    expect(strongXp).toBeGreaterThanOrEqual(THREE_HOUR_MIN_XP);
    expect(strongXp).toBeLessThanOrEqual(THREE_HOUR_MAX_XP);

    // Record poor accuracy attempts first, then push timer past 3 hours in chunks (max 300s/flush)
    for (let i = 0; i < 5; i += 1) {
      recordStudyActivity({
        subject: 'Physics',
        topic: 'Waves',
        isCorrect: i === 0, // 20% accuracy (< 50%)
        mode: 'smart',
        elapsedSeconds: 20,
        skipStudySeconds: true,
      });
    }
    const baseXpBefore3h = getRealUserProgress().totalXp;
    let res = getRealUserProgress();
    for (let s = 0; s < THREE_HOUR_STUDY_SECONDS; s += 300) {
      res = recordActiveStudySeconds(300, 'smart');
    }
    expect(res.dailyStudySeconds).toBeGreaterThanOrEqual(THREE_HOUR_STUDY_SECONDS);
    expect(res.daily3hRewardClaimedXp).toBeGreaterThan(0);
    expect(res.daily3hRewardClaimedXp).toBeLessThanOrEqual(THREE_HOUR_POOR_XP_CAP);
    expect(res.totalXp - baseXpBefore3h).toBe(res.daily3hRewardClaimedXp);
  });

  it('awards +50 XP weekly consistency bonus once 5 qualifying study days accumulate in the same week', () => {
    const today = getTodayIsoDate();
    const [y, m, d] = today.split('-').map(Number);
    const anchor = new Date(Date.UTC(y, m - 1, d));
    const dayNum = anchor.getUTCDay() || 7; // 1=Mon..7=Sun
    const monday = new Date(anchor.getTime());
    monday.setUTCDate(anchor.getUTCDate() - (dayNum - 1));

    const seededLog: Record<string, any> = {};
    let countAdded = 0;
    for (let offset = 0; offset < 7 && countAdded < 4; offset += 1) {
      const dt = new Date(monday.getTime());
      dt.setUTCDate(monday.getUTCDate() + offset);
      const iso = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
        dt.getUTCDate()
      ).padStart(2, '0')}`;
      if (iso === today) continue;
      seededLog[iso] = {
        date: iso,
        questionsPracticed: 5,
        correctCount: 4,
        levelsAttempted: 1,
        flawlessLevelsCleared: 0,
        subjectsPracticed: ['Chemistry'],
        xpEarned: 15,
        studySeconds: 600,
      };
      expect(isQualifyingStudyDayEntry(seededLog[iso])).toBe(true);
      countAdded += 1;
    }

    const base = getRealUserProgress();
    saveRealUserProgress({ ...base, dailyActivityLog: seededLog });

    const xpBeforeFifthDay = getRealUserProgress().totalXp;

    // Today becomes the 5th qualifying day in the current ISO week -> weekly consistency +50 XP unlocks immediately!
    recordStudyActivity({
      subject: 'Chemistry',
      topic: 'Stoichiometry',
      isCorrect: true,
      mode: 'smart',
      elapsedSeconds: 20,
      skipStudySeconds: true,
    });
    const afterHeartbeat = recordActiveStudySeconds(65, 'smart');
    const currentWeekKey = getIsoWeekKeyForDate(today);
    expect(afterHeartbeat.weeklyConsistencyClaimedWeeks).toContain(currentWeekKey);
    // Mini XP from 1 Q (<= 15) + Weekly Consistency (+50)
    expect(afterHeartbeat.totalXp - xpBeforeFifthDay).toBeGreaterThanOrEqual(WEEKLY_CONSISTENCY_XP);
    // Calling another heartbeat same week must NOT double-award +50 XP
    const xpAfterOnce = afterHeartbeat.totalXp;
    const afterSecondHeartbeat = recordActiveStudySeconds(65, 'smart');
    expect(afterSecondHeartbeat.totalXp).toBe(xpAfterOnce);
  });

  it('requires 5 real qualifying study days (not login-only days) before unlocking the 5-day evidence gate', () => {
    const base = getRealUserProgress();
    const dailyActivityLog: Record<string, any> = {};
    for (let i = 1; i <= 4; i += 1) {
      dailyActivityLog[`2026-11-0${i}`] = {
        date: `2026-11-0${i}`,
        questionsPracticed: 4,
        correctCount: 3,
        levelsAttempted: 1,
        flawlessLevelsCleared: 0,
        subjectsPracticed: ['Biology'],
        xpEarned: 12,
        studySeconds: 300,
      };
    }
    // Login-only day must NOT count toward the 5-day evidence gate
    dailyActivityLog['2026-11-05'] = {
      date: '2026-11-05',
      questionsPracticed: 0,
      correctCount: 0,
      levelsAttempted: 0,
      flawlessLevelsCleared: 0,
      subjectsPracticed: [],
      xpEarned: 10,
      studySeconds: 0,
      loginXpAwarded: true,
    };
    const day4 = saveRealUserProgress({ ...base, dailyActivityLog });
    expect(getEvidenceGateState(day4).activePracticeDays).toBe(4);
    expect(getEvidenceGateState(day4).isEvidenceUnlocked).toBe(false);

    // 5th real qualifying day unlocks evidence gate
    dailyActivityLog['2026-11-06'] = {
      date: '2026-11-06',
      questionsPracticed: 3,
      correctCount: 2,
      levelsAttempted: 0,
      flawlessLevelsCleared: 0,
      subjectsPracticed: ['Biology'],
      xpEarned: 10,
      studySeconds: 180,
    };
    const day5 = saveRealUserProgress({ ...base, dailyActivityLog });
    expect(getEvidenceGateState(day5).activePracticeDays).toBe(5);
    expect(getEvidenceGateState(day5).isEvidenceUnlocked).toBe(true);
  });

  it('enforces multi-week consistency and accuracy % before promoting Challenger -> Contender in League Snapshot', () => {
    const base = getRealUserProgress();
    // High score (550+) and good accuracy (75%), but 0 consistent weeks -> stays in Challenger with explicit block reason
    saveRealUserProgress({
      ...base,
      totalXp: 600,
      subjectStats: { Chemistry: { solved: 50, correct: 45, rating: 90 } },
      dailyActivityLog: {
        [getTodayIsoDate()]: {
          date: getTodayIsoDate(),
          questionsPracticed: 50,
          correctCount: 45,
          levelsAttempted: 4,
          flawlessLevelsCleared: 0,
          subjectsPracticed: ['Chemistry'],
          xpEarned: 95,
          studySeconds: 10800,
        },
      },
    });

    const snap = getMultiTierLeagueSnapshot();
    expect(snap.currentTier).toBe('challenger');
    expect(snap.scoreToNextTier).toBe(0);
    expect(snap.promotionBlockReason).toContain('consistent week');
  });
});
