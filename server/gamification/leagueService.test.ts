import { describe, expect, it } from 'vitest';
import {
  annotateStandingsWithZones,
  computePerformanceWeightedLeagueScore,
  normalizeLeagueTier,
  resolveAuthoritativeLeagueTier,
  sanitizeDisplayFirstName,
} from './leagueService';

describe('Server League Service — 5-Tier Performance Scoring, Promotion/Demotion & Privacy', () => {
  it('keeps users unranked with zero XP, zero questions solved, and zero sessions completed', () => {
    const res = resolveAuthoritativeLeagueTier({
      totalXp: 0,
      questionsSolved: 0,
      sessionsCompleted: 0,
      previousTier: 'unranked',
    });
    expect(res.tier).toBe('unranked');
    expect(res.movement).toBe('stayed');
    expect(res.leagueScore).toBe(0);
  });

  it('rewards verified accuracy, completed sessions, and consistency over raw click grinding', () => {
    const clickGrinderScore = computePerformanceWeightedLeagueScore({
      correctCount: 0,
      questionsSolved: 120,
      accuracyPercent: 0,
      sessionsCompleted: 0,
      streakDays: 1,
      consistentWeeks: 0,
      activeDaysCount: 1,
      totalXp: 500,
    });
    const accurateScholarScore = computePerformanceWeightedLeagueScore({
      correctCount: 30,
      questionsSolved: 35,
      accuracyPercent: 86,
      sessionsCompleted: 3,
      streakDays: 3,
      consistentWeeks: 0,
      activeDaysCount: 3,
      totalXp: 90,
    });
    expect(accurateScholarScore).toBeGreaterThan(clickGrinderScore * 10);
  });

  it('promotes Unranked -> Novice -> Challenger -> Contender -> Master -> Legend and demotes on inactivity or poor accuracy', () => {
    expect(normalizeLeagueTier('blue')).toBe('novice');
    expect(normalizeLeagueTier('silver')).toBe('contender');
    expect(normalizeLeagueTier('gold')).toBe('legend');

    const enterNovice = resolveAuthoritativeLeagueTier({
      totalXp: 25,
      questionsSolved: 5,
      correctCount: 4,
      sessionsCompleted: 1,
      previousTier: 'unranked',
    });
    expect(enterNovice.tier).toBe('novice');
    expect(enterNovice.movement).toBe('entered');

    // Score >= 220 with >= 45% accuracy promotes Novice -> Challenger
    const promoteChallenger = resolveAuthoritativeLeagueTier({
      totalXp: 150,
      questionsSolved: 24,
      correctCount: 20,
      accuracyPercent: 83,
      sessionsCompleted: 2,
      streakDays: 2,
      activeDaysCount: 2,
      previousTier: 'novice',
    });
    expect(promoteChallenger.tier).toBe('challenger');
    expect(promoteChallenger.movement).toBe('promoted');

    // High score without 1 consistent week stays in Challenger
    const blockedContender = resolveAuthoritativeLeagueTier({
      totalXp: 400,
      questionsSolved: 60,
      correctCount: 50,
      accuracyPercent: 83,
      sessionsCompleted: 4,
      streakDays: 4,
      consistentWeeks: 0,
      activeDaysCount: 4,
      previousTier: 'challenger',
    });
    expect(blockedContender.tier).toBe('challenger');
    expect(blockedContender.movement).toBe('stayed');

    // 1 consistent week + 550+ score + >= 55% accuracy promotes Challenger -> Contender
    const promoteContender = resolveAuthoritativeLeagueTier({
      totalXp: 500,
      questionsSolved: 60,
      correctCount: 50,
      accuracyPercent: 83,
      sessionsCompleted: 4,
      streakDays: 5,
      consistentWeeks: 1,
      activeDaysCount: 5,
      previousTier: 'challenger',
    });
    expect(promoteContender.tier).toBe('contender');
    expect(promoteContender.movement).toBe('promoted');

    // 2 consistent weeks + 1,000+ score + >= 65% accuracy promotes Contender -> Master
    const promoteMaster = resolveAuthoritativeLeagueTier({
      totalXp: 900,
      questionsSolved: 100,
      correctCount: 82,
      accuracyPercent: 82,
      sessionsCompleted: 6,
      streakDays: 10,
      consistentWeeks: 2,
      activeDaysCount: 10,
      previousTier: 'contender',
    });
    expect(promoteMaster.tier).toBe('master');
    expect(promoteMaster.movement).toBe('promoted');

    // 3 consistent weeks + 1,650+ score + >= 75% accuracy promotes Master -> Legend
    const promoteLegend = resolveAuthoritativeLeagueTier({
      totalXp: 1400,
      questionsSolved: 140,
      correctCount: 120,
      accuracyPercent: 86,
      sessionsCompleted: 10,
      streakDays: 15,
      consistentWeeks: 3,
      activeDaysCount: 15,
      previousTier: 'master',
    });
    expect(promoteLegend.tier).toBe('legend');
    expect(promoteLegend.movement).toBe('promoted');

    // 14+ days inactive demotes Legend -> Master
    const inactiveDemote = resolveAuthoritativeLeagueTier({
      totalXp: 1400,
      questionsSolved: 140,
      correctCount: 120,
      accuracyPercent: 86,
      sessionsCompleted: 10,
      streakDays: 15,
      consistentWeeks: 3,
      activeDaysCount: 15,
      daysSinceLastActive: 14,
      previousTier: 'legend',
    });
    expect(inactiveDemote.tier).toBe('master');
    expect(inactiveDemote.movement).toBe('demoted');

    // Poor Legend accuracy (< 65% with >= 10 solved, still >= 55% Master floor) demotes Legend -> Master
    const poorAccuracyLegendDemote = resolveAuthoritativeLeagueTier({
      totalXp: 1400,
      questionsSolved: 30,
      correctCount: 18,
      accuracyPercent: 60,
      sessionsCompleted: 10,
      streakDays: 15,
      consistentWeeks: 3,
      activeDaysCount: 15,
      leagueScore: 1700,
      daysSinceLastActive: 0,
      previousTier: 'legend',
    });
    expect(poorAccuracyLegendDemote.tier).toBe('master');
    expect(poorAccuracyLegendDemote.movement).toBe('demoted');
  });

  it('sanitizes display names, sorts by Performance-Weighted Score, and never leaks peer userIds', () => {
    expect(sanitizeDisplayFirstName('Ada<script>alert(1)</script> Okafor')).toBe('Ada');
    expect(sanitizeDisplayFirstName('Candidate')).toBe('Scholar');

    const rows = annotateStandingsWithZones(
      [
        {
          userId: 'u-1',
          displayName: 'Chidi',
          avatarColor: '#05A85C',
          leagueTier: 'contender',
          xp: 900,
          streakDays: 5,
          questionsSolved: 80,
          correctCount: 72,
          sessionsCompleted: 6,
          accuracyPercent: 90,
          consistentWeeks: 2,
          activeDaysCount: 10,
        },
        {
          userId: 'u-2',
          displayName: 'Fatima',
          avatarColor: '#FF7A00',
          leagueTier: 'contender',
          xp: 850,
          streakDays: 4,
          questionsSolved: 70,
          correctCount: 60,
          sessionsCompleted: 5,
          accuracyPercent: 86,
          consistentWeeks: 1,
          activeDaysCount: 7,
        },
        {
          userId: 'u-me',
          displayName: 'Tobi',
          avatarColor: '#711AE3',
          leagueTier: 'contender',
          xp: 700,
          streakDays: 3,
          questionsSolved: 60,
          correctCount: 48,
          sessionsCompleted: 4,
          accuracyPercent: 80,
          consistentWeeks: 1,
          activeDaysCount: 5,
        },
        {
          userId: 'u-4',
          displayName: 'Musa',
          avatarColor: '#2563EB',
          leagueTier: 'contender',
          xp: 600,
          streakDays: 1,
          questionsSolved: 50,
          correctCount: 30,
          sessionsCompleted: 2,
          accuracyPercent: 60,
          consistentWeeks: 1,
          activeDaysCount: 5,
        },
      ],
      'contender',
      'u-me'
    );

    expect(rows[0].rank).toBe(1);
    expect(rows[0].userId).toBe('peer_1');
    expect(rows[0].leagueScore).toBeGreaterThan(rows[1].leagueScore);
    expect(rows[0].zone).toBe('promote');
    const me = rows.find(r => r.isCurrentUser);
    expect(me?.displayName).toBe('Tobi (You)');
    expect(me?.userId).toBe('u-me');
    expect(rows[rows.length - 1].zone).toBe('demote');
  });
});
