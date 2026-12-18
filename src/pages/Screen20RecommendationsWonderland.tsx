import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  CalendarClock,
  ChevronLeft,
  SlidersHorizontal,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { SabiAppChrome } from '../components/common/SabiAppChrome';
import { getWonderlandDashboardState } from '../utils/wonderlandStudentState';
import {
  SUBJECT_COVERAGE_MIN_UNLOCK_ATTEMPTS,
  SUBJECT_COVERAGE_MIN_UNLOCK_DAYS,
  buildPostLoginAdaptiveQueue,
} from '../utils/dailyFailurePlan';
import { loadMistakesVault } from '../utils/cbtAndCustomEngine';
import {
  getCachedLearningBoostSnapshot,
  refreshLearningBoostFromServer,
  type UnifiedBoostSnapshot,
} from '../utils/learningBoostClient';
import {
  TWIN_TIER_META,
  classifyMasteryStage,
  resolveAdaptiveTargetTier,
} from '../utils/adaptiveTwinEngine';

interface StudyQueueBlock {
  id: string;
  tag: string;
  tierLabel: string;
  title: string;
  evidence: string;
  minutes: number;
  path: string;
  cta: string;
  isDueReview?: boolean;
  isCoverageBalance?: boolean;
}

/**
 * SCREEN 20 (`/recommendations`): WEAK AREAS, SPACED REPETITION & STUDY PLAN
 * Unified with backend Boost engines (`/api/learning/recommendations`, `/study-plan`,
 * and `/score-prediction`) plus honest Bayesian local calibration fallback.
 */
export function Screen20RecommendationsWonderland() {
  const navigate = useNavigate();
  const [progressRev, setProgressRev] = useState(0);

  useEffect(() => {
    const onUpdated = () => setProgressRev((r) => r + 1);
    window.addEventListener('sabi-progress-updated', onUpdated);
    return () => window.removeEventListener('sabi-progress-updated', onUpdated);
  }, []);

  const data = useMemo(() => getWonderlandDashboardState(), [progressRev]);
  const mistakes = useMemo(() => loadMistakesVault(), [progressRev]);
  const chosenSubjects = useMemo(
    () => data.subjects.map((s) => s.canonicalName),
    [data.subjects]
  );
  const chosenSubjectsKey = chosenSubjects.join('|');

  const [boost, setBoost] = useState<UnifiedBoostSnapshot>(() =>
    getCachedLearningBoostSnapshot(chosenSubjects)
  );

  useEffect(() => {
    setBoost(getCachedLearningBoostSnapshot(chosenSubjects));
    let active = true;
    void refreshLearningBoostFromServer(chosenSubjects).then((fresh) => {
      if (active) setBoost(fresh);
    });
    return () => {
      active = false;
    };
  }, [chosenSubjectsKey, progressRev]);

  const rankedSubjects = useMemo(() => {
    return [...data.subjects]
      .map((subj) => {
        const posture = boost.subjectPostures[subj.canonicalName];
        const fallbackTier = resolveAdaptiveTargetTier({
          subjectCanonical: subj.canonicalName,
        });
        const targetTier = posture?.targetTier || fallbackTier.targetTier;
        const tierLabel = posture?.tierLabel || TWIN_TIER_META[targetTier].label;
        const effectivePercent =
          posture && posture.attempted > subj.attempts
            ? posture.smoothedPercent
            : subj.percent;
        const effectiveAttempts = Math.max(subj.attempts, posture?.attempted || 0);
        const subjectActiveDays = Math.max(subj.activeDays ?? 0, posture?.activeDays ?? 0);
        const globalActiveDays = Math.max(
          data.activePracticeDays,
          boost.scorePrediction.activePracticeDays || 0
        );
        const effectiveStage =
          effectiveAttempts === 0
            ? 'unassessed'
            : posture && posture.attempted >= subj.attempts && posture.masteryStage
            ? posture.masteryStage
            : subj.hasRealData
            ? subj.masteryStage
            : classifyMasteryStage(effectiveAttempts, false, globalActiveDays, subjectActiveDays);

        return {
          ...subj,
          percent: effectivePercent,
          attempts: effectiveAttempts,
          masteryStage: effectiveStage,
          targetTier,
          tierLabel,
        };
      })
      .sort((a, b) => a.percent - b.percent);
  }, [boost.scorePrediction.activePracticeDays, boost.subjectPostures, data.activePracticeDays, data.subjects]);

  const adaptiveQueue = useMemo(
    () => buildPostLoginAdaptiveQueue(chosenSubjects),
    [chosenSubjects, progressRev]
  );

  const studyPlanBlocks = useMemo<StudyQueueBlock[]>(() => {
    const blocks: StudyQueueBlock[] = [];
    const usedTopics = new Set<string>();
    const guard = adaptiveQueue.coverageGuard;

    // 0. Day 1–5 Balanced Subject Coverage Guard: unlock under-assessed subjects FIRST
    // before returning to failure drills in already-crammed subjects.
    if (guard.active && guard.unassessedSubjects.length > 0) {
      for (const unassessed of guard.unassessedSubjects) {
        if (blocks.length >= 2) break;
        const syllabusMatch = adaptiveQueue.syllabusQueue.find(
          (entry) =>
            entry.subjectCanonical.toLowerCase() === unassessed.subjectCanonical.toLowerCase()
        );
        const topicLabel = syllabusMatch?.topicLabel || 'Core Foundations';
        const key = `${unassessed.subjectCanonical.toLowerCase()}::${topicLabel.toLowerCase()}`;
        if (usedTopics.has(key)) continue;
        usedTopics.add(key);

        const subjObj = rankedSubjects.find(
          (s) => s.canonicalName.toLowerCase() === unassessed.subjectCanonical.toLowerCase()
        );
        const targetTier = subjObj?.targetTier || 'twin2';
        const tierLabel = subjObj?.tierLabel || TWIN_TIER_META.twin2.label;

        blocks.push({
          id: `balance-${blocks.length + 1}`,
          tag: `DAY ${guard.activePracticeDays}/${guard.requiredPracticeDays} BALANCE CHECK`,
          tierLabel,
          title: `${unassessed.subjectLabel}: ${topicLabel}`,
          evidence: `${unassessed.attempts}/${SUBJECT_COVERAGE_MIN_UNLOCK_ATTEMPTS} Qs · ${unassessed.activeDays}/${SUBJECT_COVERAGE_MIN_UNLOCK_DAYS}d — unlock before revisiting crammed-subject failures`,
          minutes: 8,
          path: `/practice/session?pace=smart&scope=single&focus=${encodeURIComponent(
            unassessed.subjectCanonical
          )}&topic=${encodeURIComponent(topicLabel)}&topicLock=1&count=15&tier=${targetTier}&fresh=1`,
          cta: `Unlock ${unassessed.subjectLabel}`,
          isCoverageBalance: true,
        });
      }
    }

    // 1. Failure-First: Active missed / weak topics (queued after balance during Days 1–5 guard)
    const crammedSet = new Set(guard.crammedSubjects.map((s) => s.toLowerCase()));
    const sortedFailures = guard.active
      ? [...adaptiveQueue.failureTopics].sort((a, b) => {
          const aCram = crammedSet.has(a.subjectCanonical.toLowerCase()) ? 1 : 0;
          const bCram = crammedSet.has(b.subjectCanonical.toLowerCase()) ? 1 : 0;
          return aCram - bCram;
        })
      : adaptiveQueue.failureTopics;

    for (const failure of sortedFailures.slice(0, 2)) {
      if (blocks.length >= 3) break;
      const key = `${failure.subjectCanonical.toLowerCase()}::${failure.topicLabel.toLowerCase()}`;
      if (usedTopics.has(key)) continue;
      usedTopics.add(key);

      const postureTier =
        boost.subjectPostures[failure.subjectCanonical]?.targetTier ||
        resolveAdaptiveTargetTier({ subjectCanonical: failure.subjectCanonical }).targetTier;
      const tierLabel = TWIN_TIER_META[postureTier].label;
      const deferredByBalance =
        guard.active && crammedSet.has(failure.subjectCanonical.toLowerCase());

      blocks.push({
        id: `fail-${blocks.length + 1}`,
        tag: deferredByBalance
          ? 'QUEUED AFTER BALANCE · SAVED FAILURE'
          : `PRIORITY #${blocks.length + 1} · FAILURE FIX`,
        tierLabel,
        title: `${failure.subjectLabel}: ${failure.topicLabel}`,
        evidence: failure.evidence,
        minutes: 10,
        path: `/practice/session?pace=smart&scope=single&mode=daily-failure&focus=${encodeURIComponent(
          failure.subjectCanonical
        )}&topic=${encodeURIComponent(failure.topicLabel)}&topicLock=1&count=15&tier=${postureTier}&fresh=1`,
        cta: 'Fix Topic',
      });
    }

    const sortedFocus = guard.active
      ? [...boost.focusTopics].sort((a, b) => {
          const aCram = crammedSet.has(a.subject.toLowerCase()) ? 1 : 0;
          const bCram = crammedSet.has(b.subject.toLowerCase()) ? 1 : 0;
          return aCram - bCram;
        })
      : boost.focusTopics;

    for (const focus of sortedFocus) {
      if (blocks.length >= 3) break;
      const key = `${focus.subject.toLowerCase()}::${focus.topic.toLowerCase()}`;
      if (usedTopics.has(key)) continue;
      usedTopics.add(key);

      const subjDisplay =
        data.subjects.find((s) => s.canonicalName.toLowerCase() === focus.subject.toLowerCase())
          ?.displayLabel || focus.subject;
      const deferredByBalance = guard.active && crammedSet.has(focus.subject.toLowerCase());

      blocks.push({
        id: `focus-${blocks.length + 1}`,
        tag: deferredByBalance
          ? 'QUEUED AFTER BALANCE · WEAK TOPIC'
          : `PRIORITY #${blocks.length + 1} · WEAK TOPIC`,
        tierLabel: focus.tierLabel,
        title: `${subjDisplay}: ${focus.topic}`,
        evidence: `Topic mastery ${focus.masteryScore}% across ${focus.attemptedCount} attempt${
          focus.attemptedCount === 1 ? '' : 's'
        } — targeted drill recommended`,
        minutes: 10,
        path: `/practice/session?pace=smart&scope=single&mode=daily-failure&focus=${encodeURIComponent(
          focus.subject
        )}&topic=${encodeURIComponent(focus.topic)}&topicLock=1&count=15&tier=${focus.targetTier}&fresh=1`,
        cta: 'Drill Topic',
      });
    }

    // 2. Due SM-2 Spaced Reviews (graduated topics scheduled for recall today)
    for (const review of boost.dueReviews.slice(0, 2)) {
      if (blocks.length >= 3) break;
      const key = `${review.subject.toLowerCase()}::${review.topic.toLowerCase()}`;
      if (usedTopics.has(key)) continue;
      usedTopics.add(key);

      const subjDisplay =
        data.subjects.find((s) => s.canonicalName.toLowerCase() === review.subject.toLowerCase())
          ?.displayLabel || review.subject;

      blocks.push({
        id: `due-${blocks.length + 1}`,
        tag: `SPACED REVIEW DUE · ${review.intervalDays}D CYCLE`,
        tierLabel: review.tierLabel,
        title: `${subjDisplay}: ${review.topic}`,
        evidence: `${review.reason} (Mastery ${review.masteryScore}%)`,
        minutes: 8,
        path: `/practice/session?pace=smart&scope=single&focus=${encodeURIComponent(
          review.subject
        )}&topic=${encodeURIComponent(review.topic)}&topicLock=1&count=15&tier=${review.targetTier}&fresh=1`,
        cta: 'Review Now',
        isDueReview: true,
      });
    }

    // 3. Advance smoothly into unattempted general JAMB syllabus topics across the 4 subjects
    for (const nextItem of adaptiveQueue.syllabusQueue) {
      if (blocks.length >= 3) break;
      const key = `${nextItem.subjectCanonical.toLowerCase()}::${nextItem.topicLabel.toLowerCase()}`;
      if (usedTopics.has(key)) continue;
      usedTopics.add(key);

      const subjObj = rankedSubjects.find(
        (s) => s.canonicalName.toLowerCase() === nextItem.subjectCanonical.toLowerCase()
      );
      const targetTier = subjObj?.targetTier || 'twin2';
      const tierLabel = subjObj?.tierLabel || TWIN_TIER_META.twin2.label;

      blocks.push({
        id: `syllabus-${blocks.length + 1}`,
        tag:
          adaptiveQueue.graduatedCount > 0
            ? `SYLLABUS ADVANCE · ${adaptiveQueue.graduatedCount} MASTERED`
            : `PRIORITY #${blocks.length + 1} · SYLLABUS TOPIC`,
        tierLabel,
        title: `${nextItem.subjectLabel}: ${nextItem.topicLabel}`,
        evidence: nextItem.evidence,
        minutes: 8,
        path: `/practice/session?pace=smart&scope=single&focus=${encodeURIComponent(
          nextItem.subjectCanonical
        )}&topic=${encodeURIComponent(nextItem.topicLabel)}&topicLock=1&count=15&tier=${targetTier}&fresh=1`,
        cta: 'Start Syllabus Drill',
      });
    }

    return blocks;
  }, [adaptiveQueue, boost.dueReviews, boost.focusTopics, boost.subjectPostures, data.subjects, rankedSubjects]);

  const totalMinutes = studyPlanBlocks.reduce((s, b) => s + b.minutes, 0);

  return (
    <SabiAppChrome
      activeTab="progress"
      backdropVariant="progress"
      streakDays={data.streakDays}
      xpBalance={data.xpBalance}
    >
      <main className="w-full max-w-[1200px] mx-auto px-3.5 sm:px-5 lg:px-8 pt-3 sm:pt-5 lg:pt-6 pb-6">
        <header className="flex items-center justify-between gap-3 mb-3.5 sm:mb-5">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/home')}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-[0.875rem] bg-white text-[#260559] flex items-center justify-center shrink-0 cursor-pointer"
              style={{ boxShadow: '0 3px 0 #E2C700' }}
            >
              <ChevronLeft size={21} strokeWidth={2.7} />
            </button>
            <div className="min-w-0">
              <h1
                className="text-[1.45rem] sm:text-[2rem] font-bold text-[#260559] leading-tight truncate"
                style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
              >
                Weak Areas & Study Plan
              </h1>
              <p className="text-[0.8125rem] font-semibold text-[#3C2263]">
                Priority topics & spaced review queue.
              </p>
            </div>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
          {/* LEFT (7/12): Today's Recalculating Study Plan */}
          <div className="lg:col-span-7 space-y-3.5">
            <section
              className="rounded-[24px] bg-[#2A085E] p-4 sm:p-5 text-white flex items-center justify-between gap-3"
              style={{ boxShadow: '0 5px 0 #170338' }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-[15px] bg-[#FFE824] text-[#260559] flex items-center justify-center shrink-0">
                  <Target size={24} strokeWidth={2.5} />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#FFE51E]">
                    {boost.dueReviewCount > 0
                      ? `${boost.dueReviewCount} SPACED REVIEW${boost.dueReviewCount === 1 ? '' : 'S'} DUE · ~${totalMinutes} MIN`
                      : `TODAY’S STUDY QUEUE · ~${totalMinutes} MIN`}
                  </div>
                  <div className="text-[16.5px] sm:text-[18px] font-extrabold text-white truncate">
                    {studyPlanBlocks[0]?.title ||
                      `Focus on ${rankedSubjects[0].displayLabel} & ${rankedSubjects[1]?.displayLabel}`}
                  </div>
                  <div className="text-[12px] font-bold text-[#D9C7FF] truncate">
                    Adaptive Posture: {boost.overallTierLabel}
                    {!data.isEvidenceUnlocked
                      ? ` · Evidence Day ${data.activePracticeDays}/${data.requiredPracticeDays}`
                      : boost.scorePrediction.status === 'ready' &&
                        boost.scorePrediction.predictedScore !== null
                      ? ` · UTME Est. ~${boost.scorePrediction.predictedScore}/400`
                      : ` · ${boost.scorePrediction.readySubjectsCount}/4 subjects calibrated`}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate('/settings/practice')}
                className="px-3.5 py-2 rounded-[13px] bg-white/14 hover:bg-white/22 text-[#FFE51E] text-[12px] font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <SlidersHorizontal size={14} />
                <span>Tune AI</span>
              </button>
            </section>

            {adaptiveQueue.coverageGuard.active && adaptiveQueue.coverageGuard.message && (
              <div
                data-testid="recommendations-coverage-guard-banner"
                className="rounded-[20px] bg-[#F5F3FF] border border-[#C4B5FD] px-4 py-3 text-[#2E1065]"
              >
                <div className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#6D28D9]">
                  Day {adaptiveQueue.coverageGuard.activePracticeDays}/
                  {adaptiveQueue.coverageGuard.requiredPracticeDays} Balanced Subject Coverage
                </div>
                <p className="mt-1 text-[13px] font-bold leading-snug text-[#3B0764]">
                  {adaptiveQueue.coverageGuard.message} Your missed questions remain safely saved
                  and queued right after you unlock these subjects.
                </p>
              </div>
            )}

            {studyPlanBlocks.map((block) => (
              <section
                key={block.id}
                className={`bg-white rounded-[22px] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  block.isCoverageBalance
                    ? 'border-2 border-[#7C3AED]'
                    : block.isDueReview
                    ? 'border-2 border-[#FF7A00]'
                    : ''
                }`}
                style={{ boxShadow: '0 4px 0 #E2C700' }}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold uppercase tracking-wider ${
                        block.isCoverageBalance
                          ? 'bg-[#EDE9FE] text-[#6D28D9]'
                          : block.isDueReview
                          ? 'bg-[#FFF0E0] text-[#C2410C]'
                          : 'bg-[#EFE6FF] text-[#6C19E5]'
                      }`}
                    >
                      {block.tag}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-[#F3EEFF] text-[#260559] text-[10.5px] font-extrabold uppercase tracking-wide">
                      {block.tierLabel} Level
                    </span>
                    <span className="text-[12px] font-bold text-[#6E5C91]">
                      ~{block.minutes} min
                    </span>
                  </div>
                  <h2 className="text-[17px] sm:text-[18px] font-extrabold text-[#260559]">
                    {block.title}
                  </h2>
                  <p className="mt-0.5 text-[13px] font-semibold text-[#5A467A]">
                    {block.evidence}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => navigate(block.path)}
                  className="px-5 py-3 rounded-[16px] bg-[#6C19E5] hover:brightness-105 text-white font-bold text-[14px] uppercase tracking-wide inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                  style={{
                    fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                    boxShadow: '0 4px 0 #46099E',
                  }}
                >
                  <span>{block.cta}</span>
                  <ArrowRight size={16} />
                </button>
              </section>
            ))}

            {boost.studyPlanDays.length > 0 && (
              <section
                className="bg-white rounded-[22px] p-4 sm:p-5"
                style={{ boxShadow: '0 4px 0 #E2C700' }}
              >
                <div className="flex items-center gap-2 mb-2.5">
                  <CalendarClock size={16} className="text-[#6C19E5]" />
                  <h2 className="text-[15.5px] font-extrabold text-[#260559]">
                    5-Day SM-2 Study Schedule
                  </h2>
                </div>
                {boost.studyPlanSummary && (
                  <p className="text-[12.5px] font-semibold text-[#5A467A] mb-3">
                    {boost.studyPlanSummary}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {boost.studyPlanDays.slice(0, 3).map((d) => {
                    const primary = d.actions[0];
                    return (
                      <div
                        key={d.day}
                        className="rounded-[16px] bg-[#FAF7FF] border border-[#E9DFFE] p-3"
                      >
                        <div className="text-[11px] font-extrabold uppercase text-[#6C19E5]">
                          Day {d.day}
                        </div>
                        <div className="text-[13.5px] font-extrabold text-[#260559] truncate mt-0.5">
                          {primary ? `${primary.subject}` : 'Balanced mix'}
                        </div>
                        <div className="text-[12px] font-semibold text-[#5A467A] truncate">
                          {primary ? primary.topic : 'Keep steady daily pace'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>

          {/* RIGHT (5/12): UTME Projection, Weakness Ladder + Mistakes Link */}
          <div className="lg:col-span-5 space-y-4">
            <section
              className="bg-white rounded-[24px] p-4 sm:p-5"
              style={{ boxShadow: '0 4px 0 #E2C700' }}
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-1.5 text-[12px] font-extrabold text-[#6C19E5] uppercase">
                  <Sparkles size={14} />
                  <span>UTME Score Projection</span>
                </div>
                <span className="text-[11px] font-extrabold uppercase text-[#5A467A]">
                  {!data.isEvidenceUnlocked
                    ? `Day ${data.activePracticeDays}/${data.requiredPracticeDays} Evidence Gate`
                    : `${boost.scorePrediction.confidence} confidence`}
                </span>
              </div>
              {data.isEvidenceUnlocked &&
              boost.scorePrediction.status === 'ready' &&
              boost.scorePrediction.predictedScore !== null ? (
                <div>
                  <div className="flex items-baseline gap-2">
                    <span
                      className="text-[2rem] font-bold text-[#260559] tabular-nums leading-none"
                      style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                    >
                      {boost.scorePrediction.predictedScore}
                    </span>
                    <span className="text-[14px] font-extrabold text-[#6E5C91]">
                      / 400 ({boost.scorePrediction.lowerBound}–{boost.scorePrediction.upperBound})
                    </span>
                  </div>
                  <p className="mt-1.5 text-[12px] font-semibold text-[#5A467A]">
                    {boost.scorePrediction.message}
                  </p>
                </div>
              ) : !data.isEvidenceUnlocked ? (
                <div>
                  <div className="text-[15.5px] font-extrabold text-[#260559] mb-1.5">
                    Unlocks after {data.requiredPracticeDays} active days ({data.evidenceDaysRemaining} day
                    {data.evidenceDaysRemaining === 1 ? '' : 's'} remaining)
                  </div>
                  <div className="grid grid-cols-5 gap-1.5 mb-2">
                    {Array.from({ length: data.requiredPracticeDays }, (_, idx) => {
                      const dayNum = idx + 1;
                      const isDone = dayNum <= data.activePracticeDays;
                      return (
                        <div
                          key={dayNum}
                          className={`h-2 rounded-full ${
                            isDone ? 'bg-[#6C19E5]' : 'bg-[#E5DCF5]'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <p className="text-[12.5px] font-semibold text-[#5A467A]">
                    {data.evidencePromptMessage}
                  </p>
                </div>
              ) : (
                <div>
                  <div className="text-[15.5px] font-extrabold text-[#260559]">
                    {boost.scorePrediction.readySubjectsCount}/4 UTME subjects ready
                  </div>
                  <p className="mt-1 text-[12.5px] font-semibold text-[#5A467A]">
                    {boost.scorePrediction.message}
                  </p>
                </div>
              )}
            </section>

            <section
              className="bg-white rounded-[24px] p-4 sm:p-5"
              style={{ boxShadow: '0 4px 0 #E2C700' }}
            >
              <div className="flex items-center justify-between mb-3.5">
                <h2 className="text-[17px] font-extrabold text-[#260559]">
                  Weakness Priority Order
                </h2>
                <span className="text-[11.5px] font-bold text-[#6E5C91]">
                  Lowest first
                </span>
              </div>

              <div className="space-y-3">
                {rankedSubjects.map((subj, idx) => {
                  const pctDisplay =
                    subj.masteryStage === 'unassessed'
                      ? '— · New'
                      : !data.isEvidenceUnlocked
                      ? `Day ${data.activePracticeDays}/${data.requiredPracticeDays} · ${subj.attempts} solved`
                      : subj.masteryStage === 'calibrating'
                      ? `~${subj.percent}% · Calib. ${subj.attempts}/${subj.calibrationTarget || 15}`
                      : `${subj.percent}%`;

                  return (
                    <div key={subj.canonicalName} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[14px] font-extrabold text-[#260559]">
                        <span className="flex items-center gap-2 min-w-0 truncate">
                          {idx === 0 && (
                            <AlertTriangle size={15} className="text-[#EA580C] shrink-0" />
                          )}
                          <span className="truncate">{subj.displayLabel}</span>
                          <span className="px-2 py-0.5 rounded-full bg-[#F3EEFF] text-[#6C19E5] text-[10px] font-extrabold uppercase shrink-0">
                            {subj.tierLabel}
                          </span>
                        </span>
                        <span className="tabular-nums shrink-0" style={{ color: subj.textColor }}>
                          {pctDisplay}
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-[#F1ECFA] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${
                              subj.masteryStage === 'unassessed'
                                ? 0
                                : data.isEvidenceUnlocked
                                ? subj.percent
                                : Math.round(
                                    (data.activePracticeDays / data.requiredPracticeDays) * 100
                                  )
                            }%`,
                            backgroundColor: subj.ringColor,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section
              className="bg-white rounded-[22px] p-4 sm:p-5 flex items-center justify-between gap-3"
              style={{ boxShadow: '0 4px 0 #E2C700' }}
            >
              <div>
                <div className="flex items-center gap-1.5 text-[12px] font-extrabold text-[#6C19E5] uppercase">
                  <Bookmark size={14} />
                  <span>Mistakes Vault</span>
                </div>
                <div className="mt-0.5 text-[16px] font-extrabold text-[#260559]">
                  {mistakes.length} missed question{mistakes.length === 1 ? '' : 's'} logged
                </div>
                <p className="text-[12.5px] font-semibold text-[#5A467A]">
                  Re-drill questions you missed.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/mistakes')}
                className="px-4 py-2.5 rounded-[14px] bg-[#FFE824] text-[#260559] font-extrabold text-[13px] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                style={{ boxShadow: '0 3px 0 #D6B500' }}
              >
                <Zap size={14} className="text-[#6C19E5] fill-[#6C19E5]" />
                <span>Open</span>
              </button>
            </section>
          </div>
        </div>
      </main>
    </SabiAppChrome>
  );
}
