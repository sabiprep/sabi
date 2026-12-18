import { getShortSubjectLabel } from '../data/curatedStarterQuestions';
import { toSubjectSlug } from './questionFingerprinting';
import { CANONICAL_TOPIC_DEFINITIONS, topicsMatch } from './topicAliasMapper';
import {
  getEvidenceGateState,
  getRealUserProgress,
  getSubjectActiveDaysCount,
  isTopicGraduated,
  type TopicProgressStat,
  type UserRealProgress,
} from './userProgressStore';
import {
  SCORE_PREDICTION_MIN_ATTEMPTS_PER_SUBJECT,
  SCORE_PREDICTION_MIN_SUBJECT_DAYS,
  SCORE_PREDICTION_REQUIRED_PRACTICE_DAYS,
} from '../../shared/scorePrediction';
import { scheduleStudyVaultCloudSync } from './studyVaultSync';
import { readScopedItem, writeScopedItem } from './accountStorage';

export type AdaptiveQueueStage = 'failure_recovery' | 'spaced_review' | 'syllabus_advance';

export const SUBJECT_COVERAGE_MIN_CRAM_ATTEMPTS = 20;
export const SUBJECT_COVERAGE_MIN_UNLOCK_ATTEMPTS = SCORE_PREDICTION_MIN_ATTEMPTS_PER_SUBJECT;
export const SUBJECT_COVERAGE_MIN_UNLOCK_DAYS = SCORE_PREDICTION_MIN_SUBJECT_DAYS;
export const EVIDENCE_GATE_REQUIRED_DAYS = SCORE_PREDICTION_REQUIRED_PRACTICE_DAYS;
export const PARTIAL_SESSION_COOLDOWN_MIN_ANSWERS = 5;

export interface SubjectCoverageGuardItem {
  subjectCanonical: string;
  subjectLabel: string;
  attempts: number;
  activeDays: number;
}

export interface SubjectCoverageGuardStatus {
  active: boolean;
  isEvidenceGateWindow: boolean;
  activePracticeDays: number;
  requiredPracticeDays: number;
  crammedSubjects: string[];
  unassessedSubjects: SubjectCoverageGuardItem[];
  recommendedSubject: string | null;
  recommendedSubjectLabel: string | null;
  message: string | null;
}

export interface DailyFailureDrillPlan {
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  evidence: string;
  missedCount: number;
  weakTopicsCount: number;
  estimatedMinutes: number;
  isFailureDriven: boolean;
  queueStage: AdaptiveQueueStage;
  isSpacedReviewDue: boolean;
  graduatedCount: number;
  totalSyllabusCount: number;
  coverageGuardActive?: boolean;
  coverageGuardMessage?: string | null;
}

export interface AdaptiveQueueEntry {
  stage: AdaptiveQueueStage;
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  evidence: string;
  accuracyPercent?: number;
  missedCount?: number;
  solvedCount?: number;
  intervalDays?: number;
}

export interface PostLoginAdaptiveQueueResult {
  failureTopics: AdaptiveQueueEntry[];
  dueGraduatedReviews: AdaptiveQueueEntry[];
  syllabusQueue: AdaptiveQueueEntry[];
  graduatedTopics: { subjectCanonical: string; topicLabel: string; intervalDays: number }[];
  graduatedCount: number;
  totalSyllabusCount: number;
  activeMistakesCount: number;
  coverageGuard: SubjectCoverageGuardStatus;
  priorityStage: AdaptiveQueueStage | 'coverage_balance';
}

export interface DiagnosticBaselineResult {
  completedAt: string;
  overallPercent: number;
  subjectMastery: Record<string, number>;
  weakestSubjectCanonical: string;
  weakestSubjectLabel: string;
  totalQuestions: number;
  correctCount: number;
}

const MISTAKES_VAULT_KEY = 'sabi_mistakes_vault_v1';
const DIAGNOSTIC_RESULT_KEY = 'sabi_diagnostic_baseline_v1';
export const TOPIC_COOLDOWN_KEY = 'sabi_topic_cooldown_v1';
export const TOPIC_COOLDOWN_MS = 24 * 60 * 60 * 1000;

interface StoredMistakeLite {
  questionId: string;
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  missedCount: number;
  lastMissedAt?: string;
}

function buildCooldownKey(subjectCanonical: string, topicLabel: string): string {
  return `${subjectCanonical.trim().toLowerCase()}::${topicLabel.trim().toLowerCase()}`;
}

function readActiveTopicCooldownMap(nowMs: number = Date.now()): Record<string, number> {
  try {
    const raw = readScopedItem(TOPIC_COOLDOWN_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const active: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const ts = Number(v);
      if (Number.isFinite(ts) && ts > 0 && nowMs - ts < TOPIC_COOLDOWN_MS && nowMs >= ts - 60_000) {
        active[k] = ts;
      }
    }
    return active;
  } catch {
    return {};
  }
}

export function recordTopicPracticeCooldown(
  subjectCanonical: string,
  topicLabel: string,
  nowMs: number = Date.now()
): void {
  const cleanSubj = String(subjectCanonical || '').trim();
  const cleanTopic = String(topicLabel || '').trim();
  if (!cleanSubj || !cleanTopic) return;
  try {
    const active = readActiveTopicCooldownMap(nowMs);
    active[buildCooldownKey(cleanSubj, cleanTopic)] = nowMs;
    const trimmedEntries = Object.entries(active)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 100);
    writeScopedItem(TOPIC_COOLDOWN_KEY, JSON.stringify(Object.fromEntries(trimmedEntries)));
  } catch {
    // ignore storage errors
  }
}

export interface SessionTopicAnswerLite {
  subject?: string;
  subjectCanonical?: string;
  topic?: string;
  topicLabel?: string;
}

/**
 * Applies anti-stall topic cooldown when a student answers at least `minAnswers`
 * questions (including early exit from a partial Smart Practice session).
 */
export function recordSessionTopicCooldownsIfEligible(
  records: readonly SessionTopicAnswerLite[],
  minAnswers: number = PARTIAL_SESSION_COOLDOWN_MIN_ANSWERS,
  nowMs: number = Date.now()
): number {
  if (!Array.isArray(records) || records.length < minAnswers) return 0;
  const seen = new Set<string>();
  let recordedCount = 0;
  for (const rec of records) {
    const subj = String(rec?.subjectCanonical || rec?.subject || '').trim();
    const topic = String(rec?.topicLabel || rec?.topic || '').trim();
    if (!subj || !topic) continue;
    const key = buildCooldownKey(subj, topic);
    if (seen.has(key)) continue;
    seen.add(key);
    recordTopicPracticeCooldown(subj, topic, nowMs);
    recordedCount += 1;
  }
  return recordedCount;
}

/**
 * Evaluates Day 1–5 balanced subject coverage during the Evidence Gate window.
 * Triggers when at least one subject has >= 20 attempts while another registered
 * subject still has < 10 attempts or < 2 active practice days.
 */
export function evaluateSubjectCoverageBalance(
  chosenSubjects: string[],
  progressOverride?: UserRealProgress
): SubjectCoverageGuardStatus {
  const validSubjects =
    chosenSubjects.length > 0
      ? chosenSubjects
      : ['English Language', 'Mathematics', 'Physics', 'Chemistry'];
  const progress = progressOverride || getRealUserProgress();
  const evidenceGate = getEvidenceGateState(progress);
  const isEvidenceGateWindow = evidenceGate.activePracticeDays < EVIDENCE_GATE_REQUIRED_DAYS;

  const subjectStats: SubjectCoverageGuardItem[] = validSubjects.map((subj) => ({
    subjectCanonical: subj,
    subjectLabel: getShortSubjectLabel(subj),
    attempts: Math.max(0, progress.subjectStats?.[subj]?.solved || 0),
    activeDays: getSubjectActiveDaysCount(subj, progress),
  }));

  const crammedSubjects = subjectStats
    .filter((s) => s.attempts >= SUBJECT_COVERAGE_MIN_CRAM_ATTEMPTS)
    .map((s) => s.subjectCanonical);

  const { subjectConfidence, prioritySubjects } = readOnboardingPreferencesLite();

  const unassessedSubjects = subjectStats
    .filter(
      (s) =>
        s.attempts < SUBJECT_COVERAGE_MIN_UNLOCK_ATTEMPTS ||
        s.activeDays < SUBJECT_COVERAGE_MIN_UNLOCK_DAYS
    )
    .sort((a, b) => {
      if (a.attempts !== b.attempts) return a.attempts - b.attempts;
      if (a.activeDays !== b.activeDays) return a.activeDays - b.activeDays;
      const aConf =
        typeof subjectConfidence[a.subjectCanonical] === 'number'
          ? subjectConfidence[a.subjectCanonical]
          : 3;
      const bConf =
        typeof subjectConfidence[b.subjectCanonical] === 'number'
          ? subjectConfidence[b.subjectCanonical]
          : 3;
      if (aConf !== bConf) return aConf - bConf;
      const aPri = prioritySubjects.has(a.subjectCanonical.toLowerCase()) ? 0 : 1;
      const bPri = prioritySubjects.has(b.subjectCanonical.toLowerCase()) ? 0 : 1;
      return aPri - bPri;
    });

  const active =
    isEvidenceGateWindow && crammedSubjects.length >= 1 && unassessedSubjects.length >= 1;
  const topUnassessed = unassessedSubjects[0] || null;
  const message = active && topUnassessed
    ? `Day ${evidenceGate.activePracticeDays}/${EVIDENCE_GATE_REQUIRED_DAYS} balance check: Unlock ${
        unassessedSubjects.map((s) => s.subjectLabel).join(', ')
      } (${topUnassessed.attempts}/${SUBJECT_COVERAGE_MIN_UNLOCK_ATTEMPTS} Qs · ${topUnassessed.activeDays}/${SUBJECT_COVERAGE_MIN_UNLOCK_DAYS}d) before drilling failures in already-tested subjects.`
    : null;

  return {
    active,
    isEvidenceGateWindow,
    activePracticeDays: evidenceGate.activePracticeDays,
    requiredPracticeDays: EVIDENCE_GATE_REQUIRED_DAYS,
    crammedSubjects,
    unassessedSubjects,
    recommendedSubject: active ? topUnassessed?.subjectCanonical || null : null,
    recommendedSubjectLabel: active ? topUnassessed?.subjectLabel || null : null,
    message,
  };
}

export function isTopicInCooldown(
  subjectCanonical: string,
  topicLabel: string,
  nowMs: number = Date.now()
): boolean {
  const cleanSubj = String(subjectCanonical || '').trim().toLowerCase();
  const cleanTopic = String(topicLabel || '').trim().toLowerCase();
  if (!cleanSubj || !cleanTopic) return false;
  const active = readActiveTopicCooldownMap(nowMs);
  const exactKey = `${cleanSubj}::${cleanTopic}`;
  if (typeof active[exactKey] === 'number' && nowMs - active[exactKey] < TOPIC_COOLDOWN_MS) {
    return true;
  }
  for (const [key, ts] of Object.entries(active)) {
    if (nowMs - ts >= TOPIC_COOLDOWN_MS) continue;
    const sepIdx = key.indexOf('::');
    if (sepIdx <= 0) continue;
    const storedSubj = key.slice(0, sepIdx);
    const storedTopic = key.slice(sepIdx + 2);
    if (storedSubj === cleanSubj && topicsMatch(subjectCanonical, storedTopic, topicLabel)) {
      return true;
    }
  }
  return false;
}

function readOnboardingPreferencesLite(): {
  subjectConfidence: Record<string, number>;
  prioritySubjects: Set<string>;
} {
  try {
    const raw =
      readScopedItem('sabi_onboarding_v3_answers') ||
      readScopedItem('sabi_onboarding_wonderland_v3_draft') ||
      readScopedItem('sabi_onboarding_v2_answers');
    if (!raw) return { subjectConfidence: {}, prioritySubjects: new Set() };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const rawConf =
      parsed.subjectConfidence && typeof parsed.subjectConfidence === 'object'
        ? (parsed.subjectConfidence as Record<string, unknown>)
        : {};
    const subjectConfidence: Record<string, number> = {};
    for (const [subj, val] of Object.entries(rawConf)) {
      const n = Number(val);
      if (Number.isFinite(n) && n >= 1 && n <= 5) {
        subjectConfidence[subj] = n;
      }
    }
    const priorityList = Array.isArray(parsed.prioritySubjects)
      ? parsed.prioritySubjects
      : typeof parsed.prioritySubject === 'string' && parsed.prioritySubject.trim()
      ? [parsed.prioritySubject]
      : [];
    const prioritySubjects = new Set(
      priorityList
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim().toLowerCase())
    );
    return { subjectConfidence, prioritySubjects };
  } catch {
    return { subjectConfidence: {}, prioritySubjects: new Set() };
  }
}

function readMistakesVaultLite(): StoredMistakeLite[] {
  try {
    const raw = readScopedItem(MISTAKES_VAULT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredMistakeLite[]) : [];
  } catch {
    return [];
  }
}

export function getCanonicalSyllabusTopicsForSubject(subjectCanonical: string): string[] {
  const defs = CANONICAL_TOPIC_DEFINITIONS[toSubjectSlug(subjectCanonical)] || [];
  if (defs.length > 0) {
    return defs.map((d) => d.canonicalTopic);
  }
  return ['Core Foundations', 'High-Yield Past Questions', 'Problem Solving & Speed'];
}

function findMatchingTopicStat(
  subjectTopicsMap: Record<string, TopicProgressStat>,
  subjectCanonical: string,
  targetTopic: string
): { topicKey: string; stat: TopicProgressStat } | null {
  for (const [key, stat] of Object.entries(subjectTopicsMap)) {
    if (!stat) continue;
    if (key.toLowerCase() === targetTopic.toLowerCase() || topicsMatch(subjectCanonical, key, targetTopic)) {
      return { topicKey: key, stat };
    }
  }
  return null;
}

export function isTopicRecoveredAfterMiss(
  subjectCanonical: string,
  topicLabel: string,
  lastMissedAt?: string
): boolean {
  const progress = getRealUserProgress();
  const topicsMap = progress.topicStats[subjectCanonical] || {};
  const match = findMatchingTopicStat(topicsMap, subjectCanonical, topicLabel);
  if (!match) return false;
  if (!isTopicGraduated(match.stat)) return false;
  if (lastMissedAt && match.stat.graduatedAt && match.stat.graduatedAt < lastMissedAt) {
    return false;
  }
  return true;
}

export function saveDiagnosticBaseline(result: DiagnosticBaselineResult): void {
  try {
    writeScopedItem(DIAGNOSTIC_RESULT_KEY, JSON.stringify(result));
    scheduleStudyVaultCloudSync({ diagnosticBaseline: result });
  } catch {
    // ignore storage errors
  }
}

export function loadDiagnosticBaseline(): DiagnosticBaselineResult | null {
  try {
    const raw = readScopedItem(DIAGNOSTIC_RESULT_KEY);
    return raw ? (JSON.parse(raw) as DiagnosticBaselineResult) : null;
  } catch {
    return null;
  }
}

/**
 * Post-Login Closed-Loop Mastery Queue:
 * 1. Unrecovered Failure/Weak Topics FIRST (mistakes vault + low-accuracy ungraduated topics)
 * 2. Graduated Topics Due for SM-2 Spaced Review SECOND (graduates move out of the failure blocker!)
 * 3. Unattempted General JAMB Syllabus Topics THIRD across the student's 4 subjects
 */
export function buildPostLoginAdaptiveQueue(
  chosenSubjects: string[],
  nowIso: string = new Date().toISOString()
): PostLoginAdaptiveQueueResult {
  const validSubjects =
    chosenSubjects.length > 0
      ? chosenSubjects
      : ['English Language', 'Mathematics', 'Physics', 'Chemistry'];
  const progress = getRealUserProgress();
  const mistakes = readMistakesVaultLite();

  const weakTopics: {
    subjectCanonical: string;
    topicLabel: string;
    accuracy: number;
    missed: number;
    solved: number;
  }[] = [];

  const dueGraduatedReviews: AdaptiveQueueEntry[] = [];
  const graduatedTopics: { subjectCanonical: string; topicLabel: string; intervalDays: number }[] = [];

  for (const subj of validSubjects) {
    const topicsMap = progress.topicStats[subj] || {};
    for (const [topicLabel, stat] of Object.entries(topicsMap)) {
      if (!stat || stat.solved <= 0) continue;
      const graduated = isTopicGraduated(stat);
      if (graduated) {
        const intervalDays = Math.max(1, stat.intervalDays || 1);
        graduatedTopics.push({
          subjectCanonical: subj,
          topicLabel,
          intervalDays,
        });
        if (stat.nextReviewAt && stat.nextReviewAt <= nowIso) {
          const subjLabel = getShortSubjectLabel(subj);
          const accuracy = Math.round((stat.correct / stat.solved) * 100);
          dueGraduatedReviews.push({
            stage: 'spaced_review',
            subjectCanonical: subj,
            subjectLabel: subjLabel,
            topicLabel,
            evidence: `${subjLabel} · Graduated review due (${intervalDays}d cycle · ${accuracy}% accuracy)`,
            accuracyPercent: accuracy,
            solvedCount: stat.solved,
            intervalDays,
          });
        }
        continue;
      }

      const accuracy = Math.round((stat.correct / stat.solved) * 100);
      const missed = Math.max(0, stat.solved - stat.correct);
      if (accuracy < 75 || missed > 0) {
        weakTopics.push({
          subjectCanonical: subj,
          topicLabel,
          accuracy,
          missed,
          solved: stat.solved,
        });
      }
    }
  }
  weakTopics.sort((a, b) => a.accuracy - b.accuracy || b.missed - a.missed);

  // Filter out vault mistakes for topics that have already proven recovery & graduated after the miss
  const relevantMistakes = mistakes
    .filter((m) =>
      validSubjects.some((s) => s.toLowerCase() === m.subjectCanonical.toLowerCase())
    )
    .filter((m) => {
      const canonicalSubj =
        validSubjects.find((s) => s.toLowerCase() === m.subjectCanonical.toLowerCase()) ||
        m.subjectCanonical;
      return !isTopicRecoveredAfterMiss(
        canonicalSubj,
        m.topicLabel || 'Core Syllabus',
        m.lastMissedAt
      );
    })
    .sort((a, b) => b.missedCount - a.missedCount);

  const failureTopics: AdaptiveQueueEntry[] = [];
  const seenFailureKeys = new Set<string>();

  for (const m of relevantMistakes) {
    const canonicalSubj =
      validSubjects.find((s) => s.toLowerCase() === m.subjectCanonical.toLowerCase()) ||
      m.subjectCanonical;
    const topicLabel = m.topicLabel || 'Missed questions recovery';
    const key = `${canonicalSubj.toLowerCase()}::${topicLabel.toLowerCase()}`;
    if (seenFailureKeys.has(key)) continue;
    seenFailureKeys.add(key);
    const subjLabel = getShortSubjectLabel(canonicalSubj);
    const subjectMistakes = relevantMistakes.filter(
      (x) => x.subjectCanonical.toLowerCase() === canonicalSubj.toLowerCase()
    );
    failureTopics.push({
      stage: 'failure_recovery',
      subjectCanonical: canonicalSubj,
      subjectLabel: subjLabel,
      topicLabel,
      evidence: `${subjLabel} · ${subjectMistakes.length} missed question${
        subjectMistakes.length === 1 ? '' : 's'
      } queued for today's fix`,
      missedCount: subjectMistakes.length,
    });
  }

  for (const weak of weakTopics) {
    const duplicate = failureTopics.some(
      (f) =>
        f.subjectCanonical.toLowerCase() === weak.subjectCanonical.toLowerCase() &&
        topicsMatch(weak.subjectCanonical, f.topicLabel, weak.topicLabel)
    );
    if (duplicate) continue;
    const subjLabel = getShortSubjectLabel(weak.subjectCanonical);
    failureTopics.push({
      stage: 'failure_recovery',
      subjectCanonical: weak.subjectCanonical,
      subjectLabel: subjLabel,
      topicLabel: weak.topicLabel,
      evidence: `${subjLabel} · ${weak.accuracy}% accuracy across ${weak.solved} attempt${
        weak.solved === 1 ? '' : 's'
      }`,
      accuracyPercent: weak.accuracy,
      missedCount: weak.missed,
      solvedCount: weak.solved,
    });
  }

  // Build Syllabus Advancement queue (round-robin across subjects sorted by fewest attempts,
  // then lowest onboarding confidence, then priority subjects)
  const { subjectConfidence, prioritySubjects } = readOnboardingPreferencesLite();
  const subjectsByExposure = [...validSubjects].sort((a, b) => {
    const aSolved = progress.subjectStats[a]?.solved || 0;
    const bSolved = progress.subjectStats[b]?.solved || 0;
    if (aSolved !== bSolved) return aSolved - bSolved;
    const aConf = typeof subjectConfidence[a] === 'number' ? subjectConfidence[a] : 3;
    const bConf = typeof subjectConfidence[b] === 'number' ? subjectConfidence[b] : 3;
    if (aConf !== bConf) return aConf - bConf;
    const aPri = prioritySubjects.has(a.toLowerCase()) ? 0 : 1;
    const bPri = prioritySubjects.has(b.toLowerCase()) ? 0 : 1;
    return aPri - bPri;
  });

  const subjectSyllabusPools = subjectsByExposure.map((subj) => {
    const allTopics = getCanonicalSyllabusTopicsForSubject(subj);
    const topicsMap = progress.topicStats[subj] || {};
    const unattempted = allTopics.filter((topic) => !findMatchingTopicStat(topicsMap, subj, topic));
    return {
      subjectCanonical: subj,
      allTopics,
      unattempted,
    };
  });

  const totalSyllabusCount = subjectSyllabusPools.reduce((sum, p) => sum + p.allTopics.length, 0);
  const graduatedCount = graduatedTopics.length;
  const syllabusQueue: AdaptiveQueueEntry[] = [];
  const maxPoolLen = Math.max(1, ...subjectSyllabusPools.map((p) => p.unattempted.length));

  for (let idx = 0; idx < maxPoolLen; idx++) {
    for (const pool of subjectSyllabusPools) {
      const topicLabel = pool.unattempted[idx];
      if (!topicLabel) continue;
      const subjLabel = getShortSubjectLabel(pool.subjectCanonical);
      syllabusQueue.push({
        stage: 'syllabus_advance',
        subjectCanonical: pool.subjectCanonical,
        subjectLabel: subjLabel,
        topicLabel,
        evidence:
          graduatedCount > 0
            ? `${subjLabel} · Next JAMB syllabus topic (${graduatedCount}/${totalSyllabusCount} mastered)`
            : `${subjLabel} · Syllabus baseline topic ready for practice`,
      });
    }
  }

  // If every canonical topic across all 4 subjects has been attempted & graduated with none due yet,
  // rotate cleanly by oldest practiced topic so the student still gets productive advancement.
  if (syllabusQueue.length === 0) {
    const practicedPairs: { subj: string; topic: string; lastPracticedAt: string }[] = [];
    for (const subj of subjectsByExposure) {
      const allTopics = getCanonicalSyllabusTopicsForSubject(subj);
      const topicsMap = progress.topicStats[subj] || {};
      for (const topic of allTopics) {
        const match = findMatchingTopicStat(topicsMap, subj, topic);
        practicedPairs.push({
          subj,
          topic,
          lastPracticedAt: match?.stat.lastPracticedAt || '',
        });
      }
    }
    practicedPairs.sort((a, b) => a.lastPracticedAt.localeCompare(b.lastPracticedAt));
    for (const item of practicedPairs.slice(0, 6)) {
      const subjLabel = getShortSubjectLabel(item.subj);
      syllabusQueue.push({
        stage: 'syllabus_advance',
        subjectCanonical: item.subj,
        subjectLabel: subjLabel,
        topicLabel: item.topic,
        evidence: `${subjLabel} · Syllabus reinforcement (${graduatedCount} topics mastered)`,
      });
    }
  }

  const nowMs = Date.parse(nowIso) || Date.now();
  const prioritizeNonCooled = (entries: AdaptiveQueueEntry[]): AdaptiveQueueEntry[] => {
    if (entries.length <= 1) return entries;
    const fresh: AdaptiveQueueEntry[] = [];
    const cooled: AdaptiveQueueEntry[] = [];
    for (const entry of entries) {
      if (isTopicInCooldown(entry.subjectCanonical, entry.topicLabel, nowMs)) {
        cooled.push(entry);
      } else {
        fresh.push(entry);
      }
    }
    return [...fresh, ...cooled];
  };

  const coverageGuard = evaluateSubjectCoverageBalance(validSubjects, progress);
  const prioritizedSyllabusQueue = prioritizeNonCooled(syllabusQueue);
  if (coverageGuard.active && coverageGuard.unassessedSubjects.length > 0) {
    const unassessedOrder = new Map(
      coverageGuard.unassessedSubjects.map((s, idx) => [s.subjectCanonical.toLowerCase(), idx])
    );
    prioritizedSyllabusQueue.sort((a, b) => {
      const aCooled = isTopicInCooldown(a.subjectCanonical, a.topicLabel, nowMs) ? 1 : 0;
      const bCooled = isTopicInCooldown(b.subjectCanonical, b.topicLabel, nowMs) ? 1 : 0;
      if (aCooled !== bCooled) return aCooled - bCooled;
      const aRank = unassessedOrder.has(a.subjectCanonical.toLowerCase())
        ? (unassessedOrder.get(a.subjectCanonical.toLowerCase()) as number)
        : 999;
      const bRank = unassessedOrder.has(b.subjectCanonical.toLowerCase())
        ? (unassessedOrder.get(b.subjectCanonical.toLowerCase()) as number)
        : 999;
      return aRank - bRank;
    });
  }

  const orderedFailures = prioritizeNonCooled(failureTopics);
  const orderedDueReviews = prioritizeNonCooled(dueGraduatedReviews);
  const priorityStage: AdaptiveQueueStage | 'coverage_balance' = coverageGuard.active
    ? 'coverage_balance'
    : orderedFailures.length > 0
    ? 'failure_recovery'
    : orderedDueReviews.length > 0
    ? 'spaced_review'
    : 'syllabus_advance';

  return {
    failureTopics: orderedFailures,
    dueGraduatedReviews: orderedDueReviews,
    syllabusQueue: prioritizedSyllabusQueue,
    graduatedTopics,
    graduatedCount,
    totalSyllabusCount,
    activeMistakesCount: relevantMistakes.length,
    coverageGuard,
    priorityStage,
  };
}

/**
 * Lightweight, zero-question-bank calculation of the student's Daily Adaptive Drill Plan:
 * Unrecovered Failure-First -> Due Graduated Spaced Review -> Next Unattempted JAMB Syllabus Topic.
 */
export function getDailyFailureDrillPlan(chosenSubjects: string[]): DailyFailureDrillPlan {
  const validSubjects =
    chosenSubjects.length > 0
      ? chosenSubjects
      : ['English Language', 'Mathematics', 'Physics', 'Chemistry'];
  const queue = buildPostLoginAdaptiveQueue(validSubjects);
  const weakTopicsCount = queue.failureTopics.filter((f) => typeof f.accuracyPercent === 'number').length;

  // Day 1–5 Balanced Subject Coverage Guard: prompt students to unlock unassessed subjects
  // before returning to failure recovery in already-crammed subjects.
  if (queue.coverageGuard.active && queue.coverageGuard.recommendedSubject) {
    const recSubj = queue.coverageGuard.recommendedSubject;
    const recLabel = queue.coverageGuard.recommendedSubjectLabel || getShortSubjectLabel(recSubj);
    const matchingEntry =
      queue.syllabusQueue.find(
        (entry) => entry.subjectCanonical.toLowerCase() === recSubj.toLowerCase()
      ) || queue.syllabusQueue[0];
    return {
      subjectCanonical: recSubj,
      subjectLabel: recLabel,
      topicLabel: matchingEntry?.topicLabel || getCanonicalSyllabusTopicsForSubject(recSubj)[0],
      evidence:
        queue.coverageGuard.message ||
        `${recLabel} · Unlock balanced 5-day coverage before revisiting past failures`,
      missedCount: queue.activeMistakesCount,
      weakTopicsCount,
      estimatedMinutes: 6,
      isFailureDriven: false,
      queueStage: 'syllabus_advance',
      isSpacedReviewDue: false,
      graduatedCount: queue.graduatedCount,
      totalSyllabusCount: queue.totalSyllabusCount,
      coverageGuardActive: true,
      coverageGuardMessage: queue.coverageGuard.message,
    };
  }

  // Stage 1: Failure-first (active missed questions or ungraduated weak topics)
  if (queue.failureTopics.length > 0) {
    const top = queue.failureTopics[0];
    return {
      subjectCanonical: top.subjectCanonical,
      subjectLabel: top.subjectLabel,
      topicLabel: top.topicLabel,
      evidence: top.evidence,
      missedCount: queue.activeMistakesCount,
      weakTopicsCount,
      estimatedMinutes: Math.max(5, Math.min(12, Math.max(1, queue.activeMistakesCount) + 4)),
      isFailureDriven: true,
      queueStage: 'failure_recovery',
      isSpacedReviewDue: false,
      graduatedCount: queue.graduatedCount,
      totalSyllabusCount: queue.totalSyllabusCount,
    };
  }

  // Stage 2: Graduated topic is now due for SM-2 spaced repetition review
  if (queue.dueGraduatedReviews.length > 0) {
    const due = queue.dueGraduatedReviews[0];
    return {
      subjectCanonical: due.subjectCanonical,
      subjectLabel: due.subjectLabel,
      topicLabel: due.topicLabel,
      evidence: due.evidence,
      missedCount: 0,
      weakTopicsCount: 0,
      estimatedMinutes: 7,
      isFailureDriven: false,
      queueStage: 'spaced_review',
      isSpacedReviewDue: true,
      graduatedCount: queue.graduatedCount,
      totalSyllabusCount: queue.totalSyllabusCount,
    };
  }

  // Stage 3: Smooth advancement into next unattempted general JAMB syllabus topic
  const nextSyllabus = queue.syllabusQueue[0];
  const fallbackSubj = nextSyllabus?.subjectCanonical || validSubjects[validSubjects.length - 1] || 'Chemistry';
  const fallbackLabel = nextSyllabus?.subjectLabel || getShortSubjectLabel(fallbackSubj);
  return {
    subjectCanonical: fallbackSubj,
    subjectLabel: fallbackLabel,
    topicLabel: nextSyllabus?.topicLabel || getCanonicalSyllabusTopicsForSubject(fallbackSubj)[0],
    evidence:
      nextSyllabus?.evidence ||
      `${fallbackLabel} · SABI builds your daily fix queue from your answers`,
    missedCount: 0,
    weakTopicsCount: 0,
    estimatedMinutes: 6,
    isFailureDriven: false,
    queueStage: 'syllabus_advance',
    isSpacedReviewDue: false,
    graduatedCount: queue.graduatedCount,
    totalSyllabusCount: queue.totalSyllabusCount,
  };
}
