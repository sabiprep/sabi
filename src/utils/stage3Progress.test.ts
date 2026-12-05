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
    expect(league.tables.blue).toEqual([]);
    expect(league.tables.silver).toEqual([]);
    expect(league.tables.gold).toEqual([]);

    const dash = getWonderlandDashboardState();
    expect(dash.leagueRows).toEqual([]);
  });

  it('places user into Blue on first activity, shows only real user offline, and renders remote Supabase peers without fake bots', () => {
    recordStudyActivity({
      subject: 'Chemistry',
      topic: 'Periodic table trends',
      isCorrect: true,
      mode: 'smart',
      elapsedSeconds: 30,
    });

    const blueSnap = getMultiTierLeagueSnapshot();
    expect(blueSnap.currentTier).toBe('blue');
    expect(blueSnap.movement).toBe('entered');
    expect(blueSnap.currentRank).toBe(1);
    expect(blueSnap.tables.blue).toHaveLength(1);
    expect(blueSnap.tables.blue[0].isCurrentUser).toBe(true);

    // Ensure no hardcoded fake peer names appear anywhere in dashboard or league tables
    const dash = getWonderlandDashboardState();
    const allRenderedNames = [
      ...dash.leagueRows.map(r => r.name),
      ...blueSnap.tables.blue.map(r => r.name),
      ...blueSnap.tables.silver.map(r => r.name),
      ...blueSnap.tables.gold.map(r => r.name),
    ];
    for (const fakeName of FORBIDDEN_FAKE_PEER_NAMES) {
      expect(allRenderedNames.some(n => n.includes(fakeName))).toBe(false);
    }

    // Remote Supabase standings pass through cleanly with zones intact
    const remoteSnap = getMultiTierLeagueSnapshot({
      syncSource: 'supabase',
      remoteTables: {
        blue: [
          { rank: 1, name: 'RealScholar1', initial: 'R', avatarBg: '#2563EB', xp: 300, zone: 'promote' },
          { rank: 2, name: 'Scholar (You)', initial: 'S', avatarBg: '#711AE3', xp: blueSnap.xpBalance, isCurrentUser: true, zone: 'safe' },
        ],
      },
    });
    expect(remoteSnap.syncSource).toBe('supabase');
    expect(remoteSnap.tables.blue).toHaveLength(2);
    expect(remoteSnap.currentRank).toBe(2);

    // Boost real XP + 3 consistent weeks (>= 5 study days/wk) + >= 75% accuracy to promote Blue -> Silver -> Gold
    const cur = getRealUserProgress();
    const todayIso = new Date().toISOString().slice(0, 10);
    const consistentLog: Record<string, any> = { ...cur.dailyActivityLog };
    // Add 3 recent ISO weeks ending around today, 5 qualifying days per week (most recent = today)
    const [ty, tm, td] = todayIso.split('-').map(Number);
    const todayUtc = new Date(Date.UTC(ty, tm - 1, td));
    for (let wk = 0; wk < 3; wk += 1) {
      for (let dOffset = 0; dOffset < 5; dOffset += 1) {
        const dt = new Date(todayUtc.getTime());
        dt.setUTCDate(todayUtc.getUTCDate() - (wk * 7 + dOffset));
        const iso = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(
          2,
          '0'
        )}-${String(dt.getUTCDate()).padStart(2, '0')}`;
        consistentLog[iso] = {
          date: iso,
          questionsPracticed: 10,
          correctCount: 8,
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
      totalXp: 600,
      subjectStats: { Chemistry: { solved: 50, correct: 40, rating: 80 } },
      dailyActivityLog: consistentLog,
    });
    const silverSnap = getMultiTierLeagueSnapshot();
    expect(silverSnap.currentTier).toBe('silver');
    expect(silverSnap.movement).toBe('promoted');

    // Boost real XP to promote into Gold
    saveRealUserProgress({ ...getRealUserProgress(), totalXp: 1400 });
    const goldSnap = getMultiTierLeagueSnapshot();
    expect(goldSnap.currentTier).toBe('gold');
    expect(goldSnap.movement).toBe('promoted');

    // Simulate XP drop below Gold floor (1,050) -> demoted back down to Silver
    saveRealUserProgress({ ...getRealUserProgress(), totalXp: 700 });
    const demotedSnap = getMultiTierLeagueSnapshot();
    expect(demotedSnap.currentTier).toBe('silver');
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
    // Empirical accuracy: 1 / 3 = 33% (zero (+5)/(+10) Bayesian inflation)
    expect(calibChem!.subject.percent).toBe(33);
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
    // Empirical: 1 / 15 = 7%
    expect(assessedChem!.subject.percent).toBe(7);
    expect(assessedChem!.readinessLabel).toBe('Needs Urgent Focus');
  });
});
