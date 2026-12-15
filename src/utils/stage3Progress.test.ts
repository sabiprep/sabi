import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getMultiTierLeagueSnapshot,
  getSubjectRatingsSnapshot,
} from './progressInsightsEngine';
import {
  getRealUserProgress,
  recordStudyActivity,
  saveRealUserProgress,
} from './userProgressStore';
import { recordMistakeInVault } from './cbtAndCustomEngine';
import { getWonderlandDashboardState } from './wonderlandStudentState';

const FORBIDDEN_FAKE_PEER_NAMES = [
  'Bola',
  'Ibrahim',
  'Chisom',
  'Emeka',
  'Chidi',
  'Tope',
  'Hauwa',
  'Amina',
  'Damilola',
  'Uche',
  'Ngozi',
];

describe('Stage 3 / Stage B Progress Hub — Real Leagues & Honest Bayesian Calibration', () => {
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

  it('starts brand-new users Unranked with zero hardcoded fake league peers', () => {
    const league = getMultiTierLeagueSnapshot();
    expect(league.currentTier).toBe('unranked');
    expect(league.isPlaced).toBe(false);
    expect(league.currentRank).toBeNull();
    expect(league.tables.novice).toEqual([]);
    expect(league.tables.challenger).toEqual([]);
    expect(league.tables.contender).toEqual([]);
    expect(league.tables.master).toEqual([]);
    expect(league.tables.legend).toEqual([]);

    const dash = getWonderlandDashboardState();
    expect(dash.leagueRows).toEqual([]);
  });

  it('places user into Novice on first activity, climbs through Challenger -> Master -> Legend by performance score, and avoids fake bots', () => {
    recordStudyActivity({
      subject: 'Chemistry',
      topic: 'Periodic table trends',
      isCorrect: true,
      mode: 'smart',
      elapsedSeconds: 30,
    });

    const noviceSnap = getMultiTierLeagueSnapshot();
    expect(noviceSnap.currentTier).toBe('novice');
    expect(noviceSnap.movement).toBe('entered');
    expect(noviceSnap.currentRank).toBe(1);
    expect(noviceSnap.tables.novice).toHaveLength(1);
    expect(noviceSnap.tables.novice[0].isCurrentUser).toBe(true);

    // Ensure no hardcoded fake peer names appear anywhere in dashboard or league tables
    const dash = getWonderlandDashboardState();
    const allRenderedNames = [
      ...dash.leagueRows.map(r => r.name),
      ...noviceSnap.tables.novice.map(r => r.name),
      ...noviceSnap.tables.challenger.map(r => r.name),
      ...noviceSnap.tables.contender.map(r => r.name),
      ...noviceSnap.tables.master.map(r => r.name),
      ...noviceSnap.tables.legend.map(r => r.name),
    ];
    for (const fakeName of FORBIDDEN_FAKE_PEER_NAMES) {
      expect(allRenderedNames.some(n => n.includes(fakeName))).toBe(false);
    }

    // Remote Supabase standings pass through cleanly with zones intact
    const remoteSnap = getMultiTierLeagueSnapshot({
      syncSource: 'supabase',
      remoteTables: {
        novice: [
          { rank: 1, name: 'RealScholar1', initial: 'R', avatarBg: '#2563EB', leagueScore: 180, xp: 300, zone: 'promote' },
          { rank: 2, name: 'Scholar (You)', initial: 'S', avatarBg: '#711AE3', leagueScore: noviceSnap.leagueScore, xp: noviceSnap.xpBalance, isCurrentUser: true, zone: 'safe' },
        ],
      },
    });
    expect(remoteSnap.syncSource).toBe('supabase');
    expect(remoteSnap.tables.novice).toHaveLength(2);
    expect(remoteSnap.currentRank).toBe(2);

    // Boost verified solved answers + 2 consistent weeks (>= 5 study days/wk) + >= 85% accuracy -> promote Novice -> Master
    const cur = getRealUserProgress();
    const todayIso = new Date().toISOString().slice(0, 10);
    const twoWeekLog: Record<string, any> = { ...cur.dailyActivityLog };
    const [ty, tm, td] = todayIso.split('-').map(Number);
    const todayUtc = new Date(Date.UTC(ty, tm - 1, td));
    const jsDay = todayUtc.getUTCDay();
    const currentWeekMondayOffset = jsDay === 0 ? -6 : 1 - jsDay;
    const currentWeekMonday = new Date(todayUtc.getTime());
    currentWeekMonday.setUTCDate(todayUtc.getUTCDate() + currentWeekMondayOffset);

    for (let wk = 1; wk <= 2; wk += 1) {
      for (let dOffset = 0; dOffset < 5; dOffset += 1) {
        const dt = new Date(currentWeekMonday.getTime());
        dt.setUTCDate(currentWeekMonday.getUTCDate() - wk * 7 + dOffset);
        const iso = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(
          2,
          '0'
        )}-${String(dt.getUTCDate()).padStart(2, '0')}`;
        twoWeekLog[iso] = {
          date: iso,
          questionsPracticed: 10,
          correctCount: 9,
          levelsAttempted: 1,
          flawlessLevelsCleared: 0,
          subjectsPracticed: ['Chemistry'],
          xpEarned: 15,
          studySeconds: 600,
        };
      }
    }
    saveRealUserProgress({
      ...cur,
      streakDays: 10,
      longestStreak: 10,
      totalXp: 900,
      subjectStats: { Chemistry: { solved: 70, correct: 60, rating: 86 } },
      dailyActivityLog: twoWeekLog,
    });
    const masterSnap = getMultiTierLeagueSnapshot();
    expect(masterSnap.currentTier).toBe('master');
    expect(masterSnap.movement).toBe('promoted');

    // Add 3rd consistent week and push Rolling 14-Day solved/XP higher so score >= 1,650 -> Legend
    const threeWeekLog: Record<string, any> = { ...twoWeekLog };
    for (let dOffset = 0; dOffset < 5; dOffset += 1) {
      const dt = new Date(currentWeekMonday.getTime());
      dt.setUTCDate(currentWeekMonday.getUTCDate() - 3 * 7 + dOffset);
      const iso = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(
        2,
        '0'
      )}-${String(dt.getUTCDate()).padStart(2, '0')}`;
      threeWeekLog[iso] = {
        date: iso,
        questionsPracticed: 10,
        correctCount: 9,
        levelsAttempted: 1,
        flawlessLevelsCleared: 0,
        subjectsPracticed: ['Chemistry'],
        xpEarned: 15,
        studySeconds: 600,
      };
    }
    for (let dOffset = 0; dOffset < 5; dOffset += 1) {
      const dt = new Date(currentWeekMonday.getTime());
      dt.setUTCDate(currentWeekMonday.getUTCDate() - 7 + dOffset);
      const iso = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(
        2,
        '0'
      )}-${String(dt.getUTCDate()).padStart(2, '0')}`;
      threeWeekLog[iso] = {
        date: iso,
        questionsPracticed: 18,
        correctCount: 16,
        levelsAttempted: 2,
        flawlessLevelsCleared: 0,
        subjectsPracticed: ['Chemistry'],
        xpEarned: 95,
        studySeconds: 10800,
      };
    }
    saveRealUserProgress({
      ...getRealUserProgress(),
      streakDays: 15,
      longestStreak: 15,
      totalXp: 1400,
      subjectStats: { Chemistry: { solved: 140, correct: 122, rating: 87 } },
      dailyActivityLog: threeWeekLog,
    });
    const legendSnap = getMultiTierLeagueSnapshot();
    expect(legendSnap.currentTier).toBe('legend');
    expect(legendSnap.movement).toBe('promoted');

    // Drop Rolling 14-Day accuracy below Legend floor (65%) while keeping >= 55% Master floor -> demoted back down to Master
    const lowAccLog: Record<string, any> = { ...threeWeekLog };
    for (let dOffset = 0; dOffset < 5; dOffset += 1) {
      const dt = new Date(currentWeekMonday.getTime());
      dt.setUTCDate(currentWeekMonday.getUTCDate() - 7 + dOffset);
      const iso = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(
        2,
        '0'
      )}-${String(dt.getUTCDate()).padStart(2, '0')}`;
      lowAccLog[iso] = {
        date: iso,
        questionsPracticed: 40,
        correctCount: 22,
        levelsAttempted: 2,
        flawlessLevelsCleared: 0,
        subjectsPracticed: ['Chemistry'],
        xpEarned: 95,
        studySeconds: 10800,
      };
    }
    saveRealUserProgress({
      ...getRealUserProgress(),
      subjectStats: { Chemistry: { solved: 200, correct: 120, rating: 60 } },
      dailyActivityLog: lowAccLog,
    });
    const demotedSnap = getMultiTierLeagueSnapshot();
    expect(demotedSnap.currentTier).toBe('master');
    expect(demotedSnap.movement).toBe('demoted');
  });

  it('calibrates subject performance with empirical accuracy (no inflation) before unlocking after 15+ Qs and 5 qualifying days', () => {
    // Chemistry: 1 right on Atomic Structure, 2 wrong on Electrolysis (3 Qs total -> Calibrating)
    recordStudyActivity({
      subject: 'Chemistry',
      topic: 'Atomic Structure',
      isCorrect: true,
      mode: 'smart',
      elapsedSeconds: 20,
    });
    recordStudyActivity({
      subject: 'Chemistry',
      topic: 'Electrolysis',
      isCorrect: false,
      mode: 'smart',
      elapsedSeconds: 25,
    });
    recordStudyActivity({
      subject: 'Chemistry',
      topic: 'Electrolysis',
      isCorrect: false,
      mode: 'smart',
      elapsedSeconds: 25,
    });
    recordMistakeInVault(
      {
        id: 'chem-elec-1',
        subjectCanonical: 'Chemistry',
        subjectLabel: 'Chemistry',
        topicLabel: 'Electrolysis',
        question: 'Which ion is discharged first at the anode in dilute NaCl?',
        options: { A: 'Cl-', B: 'OH-', C: 'Na+', D: 'H+' },
        answer: 'B',
        explanationShort: 'OH- is lower in the electrochemical series.',
        explanationFull: 'OH- is lower in the electrochemical series.',
        explanationPidgin: 'OH- go discharge first.',
      },
      'A'
    );

    const calibRatings = getSubjectRatingsSnapshot();
    const calibChem = calibRatings.subjects.find(s => s.subject.canonicalName === 'Chemistry');
    expect(calibChem).toBeDefined();
    expect(calibChem!.subject.masteryStage).toBe('calibrating');
    // Unified Beta(5,5): (1 + 5) / (3 + 10) = 46%, empirical rawAccuracy = 33%
    expect(calibChem!.subject.percent).toBe(46);
    expect(calibChem!.subject.rawAccuracy).toBe(33);
    expect(calibChem!.readinessLabel).toBe('Calibrating');
    expect(calibChem!.primaryWeakTopic).toBe('Electrolysis');
    expect(calibChem!.topics[0].topicLabel).toBe('Electrolysis');
    expect(calibChem!.topics[0].status).toBe('critical');
    expect(calibChem!.mistakes.length).toBe(1);
    expect(calibChem!.aiSummary).toContain('Electrolysis');

    // Solve 12 more missed Electrolysis questions across 5 qualifying practice days (15 Qs + 5 days -> Assessed)
    for (let i = 0; i < 12; i += 1) {
      recordStudyActivity({
        subject: 'Chemistry',
        topic: 'Electrolysis',
        isCorrect: false,
        mode: 'smart',
        elapsedSeconds: 20,
      });
    }
    const after15 = getRealUserProgress();
    const fiveDayLog: Record<string, any> = { ...after15.dailyActivityLog };
    for (let i = 1; i <= 4; i += 1) {
      fiveDayLog[`2026-10-0${i}`] = {
        date: `2026-10-0${i}`,
        questionsPracticed: 3,
        correctCount: 0,
        levelsAttempted: 1,
        flawlessLevelsCleared: 0,
        subjectsPracticed: ['Chemistry'],
        xpEarned: 10,
        studySeconds: 180,
      };
    }
    saveRealUserProgress(
      { ...after15, streakDays: 5, longestStreak: 5, dailyActivityLog: fiveDayLog },
      { skipRemoteSync: true }
    );

    const assessedRatings = getSubjectRatingsSnapshot();
    const assessedChem = assessedRatings.subjects.find(s => s.subject.canonicalName === 'Chemistry');
    expect(assessedChem!.subject.masteryStage).toBe('assessed');
    // Unified Beta(5,5): (1 + 5) / (15 + 10) = 24%, empirical rawAccuracy = 7%
    expect(assessedChem!.subject.percent).toBe(24);
    expect(assessedChem!.subject.rawAccuracy).toBe(7);
    expect(assessedChem!.readinessLabel).toBe('Needs Urgent Focus');
  });
});
