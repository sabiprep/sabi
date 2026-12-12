import { apiGetJson, getAccessToken } from './apiClient';
import {
  CALIBRATION_MIN_SOLVED,
  TWIN_TIER_META,
  computeBayesianSubjectMastery,
  resolveAdaptiveTargetTier,
  type AdaptiveDifficulty,
  type AdaptiveTwinTier,
  type MasteryStage,
} from './adaptiveTwinEngine';
import { buildScorePrediction } from '../../shared/scorePrediction';
import { buildPostLoginAdaptiveQueue, isTopicInCooldown } from './dailyFailurePlan';
import { topicsMatch } from './topicAliasMapper';
import {
  SUBJECT_EVIDENCE_MIN_ACTIVE_DAYS,
  SUBJECT_EVIDENCE_MIN_ATTEMPTS,
  getEvidenceGateState,
  getRealUserProgress,
  getSubjectActiveDaysCount,
  getWeightedSubjectTotals,
  isTopicGraduated,
} from './userProgressStore';
import { readScopedItem, writeScopedItem } from './accountStorage';

export const LEARNING_BOOST_CACHE_KEY = 'sabi_learning_boost_cache_v1';

export interface BoostDueReviewItem {
  subject: string;
  topic: string;
  masteryScore: number;
  attemptedCount: number;
  intervalDays: number;
  nextReviewAt: string | null;
  lastResult: string | null;
  reason: string;
  targetTier: AdaptiveTwinTier;
  targetDifficulty: AdaptiveDifficulty;
  tierLabel: string;
}

export interface BoostFocusTopicItem {
  subject: string;
  topic: string;
  masteryScore: number;
  attemptedCount: number;
  correctCount: number;
  lastResult: string | null;
  targetTier: AdaptiveTwinTier;
  tierLabel: string;
}

export interface BoostSubjectPosture {
  subject: string;
  attempted: number;
  correct: number;
  activeDays?: number;
  requiredDays?: number;
  smoothedPercent: number;
  masteryStage: MasteryStage;
  targetTier: AdaptiveTwinTier;
  targetDifficulty: AdaptiveDifficulty;
  tierLabel: string;
}

export interface BoostScorePredictionSummary {
  status: 'ready' | 'insufficient_data';
  predictedScore: number | null;
  lowerBound: number | null;
  upperBound: number | null;
  confidence: 'insufficient' | 'low' | 'medium' | 'high';
  readySubjectsCount: number;
  totalAttempts: number;
  activePracticeDays: number;
  requiredPracticeDays: number;
  evidenceGateUnlocked: boolean;
  message: string;
}

export interface BoostStudyPlanDay {
  day: number;
  actions: Array<{
    subject: string;
    topic: string;
    action: string;
    reason: string;
  }>;
}

export interface UnifiedBoostSnapshot {
  source: 'supabase' | 'local_fallback';
  syncedAt: string;
  dueReviewCount: number;
  dueReviews: BoostDueReviewItem[];
  focusTopics: BoostFocusTopicItem[];
  graduatedCount: number;
  graduatedTopics: Array<{ subject: string; topic: string; intervalDays: number }>;
  nextSyllabusTopic: { subject: string; topic: string; evidence: string } | null;
  subjectPostures: Record<string, BoostSubjectPosture>;
  overallTargetTier: AdaptiveTwinTier;
  overallTierLabel: string;
  studyPlanStatus: 'ready' | 'diagnostic_required';
  studyPlanSummary: string | null;
  studyPlanDays: BoostStudyPlanDay[];
  scorePrediction: BoostScorePredictionSummary;
  nextAction: {
    type: 'review' | 'practice' | 'diagnostic';
    subject?: string;
    topic?: string;
    message?: string;
  } | null;
}

function normalizeSubjectAlias(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (/^use of english$/i.test(trimmed)) return 'English Language';
  return trimmed;
}

function deriveTierFromSmoothedScore(
  smoothedPercent: number,
  attempted: number
): { targetTier: AdaptiveTwinTier; targetDifficulty: AdaptiveDifficulty; tierLabel: string } {
  if (attempted >= 3 && smoothedPercent < 48) {
    return {
      targetTier: 'twin1',
      targetDifficulty: 'easy',
      tierLabel: TWIN_TIER_META.twin1.label,
    };
  }
  if (attempted >= 5 && smoothedPercent >= 80) {
    return {
      targetTier: 'twin3',
      targetDifficulty: 'hard',
      tierLabel: TWIN_TIER_META.twin3.label,
    };
  }
  return {
    targetTier: 'twin2',
    targetDifficulty: 'medium',
    tierLabel: TWIN_TIER_META.twin2.label,
  };
}

/**
 * Builds an honest local fallback Boost snapshot using real local mastery & topic accuracy
 * so Screen5 & Screen20 remain responsive offline or while signed out.
 */
export function buildLocalBoostSnapshot(chosenSubjects: string[]): UnifiedBoostSnapshot {
  const progress = getRealUserProgress();
  const evidenceGate = getEvidenceGateState(progress);
  const subjects =
    chosenSubjects.length > 0
      ? chosenSubjects
      : ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

  const adaptiveQueue = buildPostLoginAdaptiveQueue(subjects);
  const subjectPostures: Record<string, BoostSubjectPosture> = {};
  const focusCandidates: BoostFocusTopicItem[] = [];
  let totalSolved = 0;
  let totalCorrect = 0;
  let totalWeightedAttempted = 0;
  let totalWeightedCorrect = 0;
  const weightedBySubject: Record<
    string,
    { activeDays: number; weightedAttempted: number; weightedCorrect: number }
  > = {};

  for (const subj of subjects) {
    const stat = progress.subjectStats[subj] || { solved: 0, correct: 0 };
    const solved = stat.solved || 0;
    const correct = stat.correct || 0;
    const subjectActiveDays = getSubjectActiveDaysCount(subj, progress);
    const weightedTotals = getWeightedSubjectTotals(subj, progress);
    totalSolved += solved;
    totalCorrect += correct;
    totalWeightedAttempted += weightedTotals.weightedAttempted;
    totalWeightedCorrect += weightedTotals.weightedCorrect;
    weightedBySubject[subj] = {
      activeDays: subjectActiveDays,
      weightedAttempted: weightedTotals.weightedAttempted,
      weightedCorrect: weightedTotals.weightedCorrect,
    };

    const bayesian = computeBayesianSubjectMastery(
      correct,
      solved,
      undefined,
      evidenceGate.activePracticeDays,
      subjectActiveDays,
      weightedTotals
    );
    const tierRes = resolveAdaptiveTargetTier({ subjectCanonical: subj, progress });

    subjectPostures[subj] = {
      subject: subj,
      attempted: solved,
      correct,
      activeDays: subjectActiveDays,
      requiredDays: SUBJECT_EVIDENCE_MIN_ACTIVE_DAYS,
      smoothedPercent: bayesian.smoothedPercent,
      masteryStage: bayesian.masteryStage,
      targetTier: tierRes.targetTier,
      targetDifficulty: tierRes.targetDifficulty,
      tierLabel: TWIN_TIER_META[tierRes.targetTier].label,
    };

    const topicMap = progress.topicStats[subj] || {};
    for (const [topic, tStat] of Object.entries(topicMap)) {
      if ((tStat.solved || 0) < 2) continue;
      if (isTopicGraduated(tStat)) continue;
      const empiricalPct = Math.round(((tStat.correct || 0) / Math.max(1, tStat.solved || 0)) * 100);
      const lastWasIncorrect = Boolean(tStat.lastMissedAt && tStat.lastMissedAt >= tStat.lastPracticedAt);
      if (empiricalPct < 75 || lastWasIncorrect) {
        const tier = deriveTierFromSmoothedScore(empiricalPct, tStat.solved || 0);
        focusCandidates.push({
          subject: subj,
          topic,
          masteryScore: empiricalPct,
          attemptedCount: tStat.solved || 0,
          correctCount: tStat.correct || 0,
          lastResult: lastWasIncorrect ? 'incorrect' : 'correct',
          targetTier: tier.targetTier,
          tierLabel: tier.tierLabel,
        });
      }
    }
  }

  focusCandidates.sort((a, b) => {
    const aCooled = isTopicInCooldown(a.subject, a.topic) ? 1 : 0;
    const bCooled = isTopicInCooldown(b.subject, b.topic) ? 1 : 0;
    if (aCooled !== bCooled) return aCooled - bCooled;
    return a.masteryScore - b.masteryScore;
  });

  const localDueReviews: BoostDueReviewItem[] = adaptiveQueue.dueGraduatedReviews.map((item) => {
    const scorePct = item.accuracyPercent ?? 80;
    const attempts = item.solvedCount ?? 3;
    const tier = deriveTierFromSmoothedScore(scorePct, attempts);
    return {
      subject: item.subjectCanonical,
      topic: item.topicLabel,
      masteryScore: scorePct,
      attemptedCount: attempts,
      intervalDays: item.intervalDays || 1,
      nextReviewAt: null,
      lastResult: 'correct',
      reason: item.evidence,
      targetTier: tier.targetTier,
      targetDifficulty: tier.targetDifficulty,
      tierLabel: tier.tierLabel,
    };
  });

  const overallBayesian = computeBayesianSubjectMastery(
    totalCorrect,
    totalSolved,
    undefined,
    evidenceGate.activePracticeDays,
    evidenceGate.activePracticeDays,
    {
      weightedAttempted: totalWeightedAttempted,
      weightedCorrect: totalWeightedCorrect,
    }
  );
  const overallTier = deriveTierFromSmoothedScore(overallBayesian.smoothedPercent, totalSolved);

  const unifiedPrediction = buildScorePrediction(
    subjects.map((subj) => ({
      subject: subj,
      attempted: subjectPostures[subj]?.attempted || 0,
      correct: subjectPostures[subj]?.correct || 0,
      activeDays: weightedBySubject[subj]?.activeDays ?? 0,
      weightedAttempted: weightedBySubject[subj]?.weightedAttempted,
      weightedCorrect: weightedBySubject[subj]?.weightedCorrect,
    })),
    {
      activePracticeDays: evidenceGate.activePracticeDays,
      requiredPracticeDays: evidenceGate.requiredPracticeDays,
    }
  );
  const enoughForScore = unifiedPrediction.status === 'ready';
  const readySubjectsCount = unifiedPrediction.readySubjectsCount;

  const topFocus = focusCandidates[0] || null;
  const topDue = localDueReviews[0] || null;
  const firstSyllabus = adaptiveQueue.syllabusQueue[0]
    ? {
        subject: adaptiveQueue.syllabusQueue[0].subjectCanonical,
        topic: adaptiveQueue.syllabusQueue[0].topicLabel,
        evidence: adaptiveQueue.syllabusQueue[0].evidence,
      }
    : null;

  return {
    source: 'local_fallback',
    syncedAt: new Date().toISOString(),
    dueReviewCount: localDueReviews.length,
    dueReviews: localDueReviews,
    focusTopics: focusCandidates.slice(0, 5),
    graduatedCount: adaptiveQueue.graduatedCount,
    graduatedTopics: adaptiveQueue.graduatedTopics.map((g) => ({
      subject: g.subjectCanonical,
      topic: g.topicLabel,
      intervalDays: g.intervalDays,
    })),
    nextSyllabusTopic: firstSyllabus,
    subjectPostures,
    overallTargetTier: overallTier.targetTier,
    overallTierLabel: overallTier.tierLabel,
    studyPlanStatus:
      focusCandidates.length > 0 || localDueReviews.length > 0 ? 'ready' : 'diagnostic_required',
    studyPlanSummary:
      focusCandidates.length > 0
        ? `Prioritizing ${focusCandidates.length} unrecovered weak topic${
            focusCandidates.length === 1 ? '' : 's'
          } first.`
        : localDueReviews.length > 0
        ? `${localDueReviews.length} graduated topic review${
            localDueReviews.length === 1 ? '' : 's'
          } due today.`
        : firstSyllabus
        ? `Advancing into ${firstSyllabus.subject}: ${firstSyllabus.topic}.`
        : null,
    studyPlanDays: [],
    scorePrediction: {
      status: unifiedPrediction.status,
      predictedScore: unifiedPrediction.predictedScore,
      lowerBound: unifiedPrediction.lowerBound,
      upperBound: unifiedPrediction.upperBound,
      confidence: unifiedPrediction.confidence,
      readySubjectsCount,
      totalAttempts: unifiedPrediction.totalAttempts,
      activePracticeDays: unifiedPrediction.activePracticeDays,
      requiredPracticeDays: unifiedPrediction.requiredPracticeDays,
      evidenceGateUnlocked: unifiedPrediction.evidenceGateUnlocked,
      message: !unifiedPrediction.evidenceGateUnlocked
        ? evidenceGate.promptMessage
        : enoughForScore
        ? 'Estimated UTME projection from your 5+ days of verified subject accuracy.'
        : `5-Day Evidence Unlocked! Practise ${Math.max(0, 4 - readySubjectsCount)} more subject${
            Math.max(0, 4 - readySubjectsCount) === 1 ? '' : 's'
          } (min ${SUBJECT_EVIDENCE_MIN_ATTEMPTS} Qs & ${SUBJECT_EVIDENCE_MIN_ACTIVE_DAYS} active days each, ${CALIBRATION_MIN_SOLVED} Qs calibration target) for 0–400 projection.`,
    },
    nextAction: topFocus
      ? { type: 'practice', subject: topFocus.subject, topic: topFocus.topic }
      : topDue
      ? { type: 'review', subject: topDue.subject, topic: topDue.topic, message: topDue.reason }
      : firstSyllabus
      ? {
          type: 'practice',
          subject: firstSyllabus.subject,
          topic: firstSyllabus.topic,
          message: firstSyllabus.evidence,
        }
      : { type: 'diagnostic', message: 'Practise across your 4 subjects to unlock your full boost plan.' },
  };
}

export function getCachedLearningBoostSnapshot(chosenSubjects: string[]): UnifiedBoostSnapshot {
  const local = buildLocalBoostSnapshot(chosenSubjects);
  if (typeof window === 'undefined') return local;

  try {
    const raw = readScopedItem(LEARNING_BOOST_CACHE_KEY);
    if (!raw) return local;
    const cached = JSON.parse(raw) as UnifiedBoostSnapshot;
    if (!cached || cached.source !== 'supabase') return local;

    const cachedScoreReady =
      cached.scorePrediction?.status === 'ready' &&
      cached.scorePrediction?.evidenceGateUnlocked === true &&
      Number(cached.scorePrediction?.activePracticeDays ?? 0) >=
        Number(cached.scorePrediction?.requiredPracticeDays ?? 5);

    return {
      ...local,
      ...cached,
      subjectPostures: {
        ...local.subjectPostures,
        ...cached.subjectPostures,
      },
      scorePrediction: cachedScoreReady
        ? cached.scorePrediction
        : local.scorePrediction.status === 'ready'
        ? local.scorePrediction
        : !local.scorePrediction.evidenceGateUnlocked &&
          cached.scorePrediction?.evidenceGateUnlocked !== true
        ? local.scorePrediction
        : cached.scorePrediction || local.scorePrediction,
    };
  } catch {
    return local;
  }
}

export function saveLearningBoostCache(snapshot: UnifiedBoostSnapshot): void {
  try {
    writeScopedItem(LEARNING_BOOST_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Fetches authoritative SM-2 spaced repetition due reviews, adaptive difficulty postures,
 * multi-day study plan, and UTME 0-400 score prediction from the backend Boost engines.
 */
export async function refreshLearningBoostFromServer(
  chosenSubjects: string[]
): Promise<UnifiedBoostSnapshot> {
  const base = getCachedLearningBoostSnapshot(chosenSubjects);
  if (typeof window === 'undefined') return base;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return base;

  const token = await getAccessToken();
  if (!token) return base;

  const [recRes, planRes, scoreRes] = await Promise.allSettled([
    apiGetJson<any>('/api/learning/recommendations'),
    apiGetJson<any>('/api/learning/study-plan?days=5'),
    apiGetJson<any>('/api/learning/score-prediction'),
  ]);

  const rec = recRes.status === 'fulfilled' && recRes.value.ok ? recRes.value.data : null;
  const plan = planRes.status === 'fulfilled' && planRes.value.ok ? planRes.value.data : null;
  const score = scoreRes.status === 'fulfilled' && scoreRes.value.ok ? scoreRes.value.data : null;

  if (!rec && !plan && !score) {
    return base;
  }

  const nextPostures = { ...base.subjectPostures };
  if (Array.isArray(rec?.subjectPostures)) {
    for (const sp of rec.subjectPostures) {
      const subj = normalizeSubjectAlias(sp.subject);
      const localAttempted = nextPostures[subj]?.attempted || 0;
      const serverAttempted = Number(sp.attempted || 0);
      if (serverAttempted >= localAttempted) {
        const tier =
          sp.targetTier === 'twin1' || sp.targetTier === 'twin2' || sp.targetTier === 'twin3'
            ? sp.targetTier
            : deriveTierFromSmoothedScore(Number(sp.smoothedPercent || 0), serverAttempted).targetTier;
        nextPostures[subj] = {
          subject: subj,
          attempted: serverAttempted,
          correct: Number(sp.correct || 0),
          activeDays:
            typeof sp.activeDays === 'number' ? sp.activeDays : nextPostures[subj]?.activeDays,
          requiredDays:
            typeof sp.requiredDays === 'number'
              ? sp.requiredDays
              : nextPostures[subj]?.requiredDays ?? SUBJECT_EVIDENCE_MIN_ACTIVE_DAYS,
          smoothedPercent: Number(sp.smoothedPercent || 0),
          masteryStage: sp.masteryStage || (serverAttempted === 0 ? 'unassessed' : serverAttempted < 15 ? 'calibrating' : 'assessed'),
          targetTier: tier,
          targetDifficulty: sp.targetDifficulty || TWIN_TIER_META[tier].difficulty,
          tierLabel: sp.tierLabel || TWIN_TIER_META[tier].label,
        };
      }
    }
  }

  const dueReviews: BoostDueReviewItem[] = Array.isArray(rec?.reviewPlan)
    ? rec.reviewPlan.map((item: any) => {
        const scorePct = Number(item.masteryScore ?? 50);
        const attempts = Number(item.attemptedCount ?? 2);
        const tier =
          item.targetTier === 'twin1' || item.targetTier === 'twin2' || item.targetTier === 'twin3'
            ? item.targetTier
            : deriveTierFromSmoothedScore(scorePct, attempts).targetTier;
        return {
          subject: normalizeSubjectAlias(item.subject),
          topic: String(item.topic || 'Core Syllabus'),
          masteryScore: Math.round(scorePct),
          attemptedCount: attempts,
          intervalDays: Number(item.intervalDays || 1),
          nextReviewAt: item.nextReviewAt || null,
          lastResult: item.lastResult || null,
          reason: String(item.reason || 'Due for spaced review.'),
          targetTier: tier,
          targetDifficulty: TWIN_TIER_META[tier].difficulty,
          tierLabel: TWIN_TIER_META[tier].label,
        };
      })
    : base.dueReviews;

  const progressForMerge = getRealUserProgress();
  const focusTopics: BoostFocusTopicItem[] = Array.isArray(rec?.focusTopics) && rec.focusTopics.length > 0
    ? rec.focusTopics
        .map((item: any) => {
          const scorePct = Math.round(Number(item.mastery_score ?? 50));
          const attempts = Number(item.attempted_count || 0);
          const derived = deriveTierFromSmoothedScore(scorePct, attempts);
          return {
            subject: normalizeSubjectAlias(item.subject),
            topic: String(item.topic || 'Core Syllabus'),
            masteryScore: scorePct,
            attemptedCount: attempts,
            correctCount: Number(item.correct_count || 0),
            lastResult: item.last_result || null,
            targetTier: derived.targetTier,
            tierLabel: derived.tierLabel,
          };
        })
        .filter((ft: BoostFocusTopicItem) => {
          const subjectTopics = progressForMerge.topicStats[ft.subject];
          if (!subjectTopics) return true;
          const exactStat = subjectTopics[ft.topic];
          if (exactStat && isTopicGraduated(exactStat)) return false;
          for (const [existingTopic, stat] of Object.entries(subjectTopics)) {
            if (isTopicGraduated(stat) && topicsMatch(ft.subject, existingTopic, ft.topic)) {
              return false;
            }
          }
          return true;
        })
    : base.focusTopics;

  let scorePrediction = base.scorePrediction;
  if (score && typeof score.status === 'string') {
    const readyCount = Array.isArray(score.subjects)
      ? score.subjects.filter((s: any) => Boolean(s.ready)).length
      : base.scorePrediction.readySubjectsCount;
    const serverActiveDays =
      typeof score.activePracticeDays === 'number'
        ? score.activePracticeDays
        : base.scorePrediction.activePracticeDays;
    const serverRequiredDays =
      typeof score.requiredPracticeDays === 'number'
        ? score.requiredPracticeDays
        : base.scorePrediction.requiredPracticeDays;
    const serverEvidenceUnlocked =
      typeof score.evidenceGateUnlocked === 'boolean'
        ? score.evidenceGateUnlocked
        : score.status === 'ready' || base.scorePrediction.evidenceGateUnlocked;
    const effectiveReady = score.status === 'ready' && serverEvidenceUnlocked;

    scorePrediction = {
      status: effectiveReady ? 'ready' : 'insufficient_data',
      predictedScore:
        effectiveReady && typeof score.predictedScore === 'number' ? score.predictedScore : null,
      lowerBound:
        effectiveReady && typeof score.scoreRange?.lower === 'number'
          ? score.scoreRange.lower
          : null,
      upperBound:
        effectiveReady && typeof score.scoreRange?.upper === 'number'
          ? score.scoreRange.upper
          : null,
      confidence: effectiveReady ? score.confidence || 'low' : 'insufficient',
      readySubjectsCount: readyCount,
      totalAttempts: Math.max(
        base.scorePrediction.totalAttempts,
        Number(score.totalAttempts || 0)
      ),
      activePracticeDays: serverActiveDays,
      requiredPracticeDays: serverRequiredDays,
      evidenceGateUnlocked: serverEvidenceUnlocked,
      message: String(score.message || base.scorePrediction.message),
    };
  }

  const overallTier: AdaptiveTwinTier =
    rec?.overallTargetTier === 'twin1' ||
    rec?.overallTargetTier === 'twin2' ||
    rec?.overallTargetTier === 'twin3'
      ? rec.overallTargetTier
      : base.overallTargetTier;

  const serverGraduatedTopics = Array.isArray(rec?.graduatedTopics)
    ? rec.graduatedTopics.map((g: any) => ({
        subject: normalizeSubjectAlias(g.subject),
        topic: String(g.topic || ''),
        intervalDays: Number(g.intervalDays || 1),
      }))
    : [];
  const mergedGraduatedCount = Math.max(
    base.graduatedCount,
    typeof rec?.graduatedCount === 'number' ? rec.graduatedCount : 0,
    serverGraduatedTopics.length
  );

  const resolvedNextAction =
    focusTopics.length > 0
      ? {
          type: 'practice' as const,
          subject: focusTopics[0].subject,
          topic: focusTopics[0].topic,
          message: `Unrecovered weak topic (${focusTopics[0].masteryScore}%)`,
        }
      : dueReviews.length > 0
      ? {
          type: 'review' as const,
          subject: dueReviews[0].subject,
          topic: dueReviews[0].topic,
          message: dueReviews[0].reason,
        }
      : base.nextSyllabusTopic
      ? {
          type: 'practice' as const,
          subject: base.nextSyllabusTopic.subject,
          topic: base.nextSyllabusTopic.topic,
          message: base.nextSyllabusTopic.evidence,
        }
      : rec?.nextAction
      ? {
          type: rec.nextAction.type,
          subject: rec.nextAction.subject ? normalizeSubjectAlias(rec.nextAction.subject) : undefined,
          topic: rec.nextAction.topic,
          message: rec.nextAction.message,
        }
      : base.nextAction;

  const unified: UnifiedBoostSnapshot = {
    source: rec ? 'supabase' : base.source,
    syncedAt: new Date().toISOString(),
    dueReviewCount: typeof rec?.dueReviewCount === 'number' ? rec.dueReviewCount : dueReviews.length,
    dueReviews,
    focusTopics,
    graduatedCount: mergedGraduatedCount,
    graduatedTopics:
      serverGraduatedTopics.length >= base.graduatedTopics.length
        ? serverGraduatedTopics
        : base.graduatedTopics,
    nextSyllabusTopic: base.nextSyllabusTopic,
    subjectPostures: nextPostures,
    overallTargetTier: overallTier,
    overallTierLabel: TWIN_TIER_META[overallTier].label,
    studyPlanStatus: plan?.status === 'ready' ? 'ready' : base.studyPlanStatus,
    studyPlanSummary: typeof plan?.summary === 'string' ? plan.summary : base.studyPlanSummary,
    studyPlanDays: Array.isArray(plan?.days) ? plan.days : base.studyPlanDays,
    scorePrediction,
    nextAction: resolvedNextAction,
  };

  if (unified.source === 'supabase') {
    saveLearningBoostCache(unified);
  }
  return unified;
}
