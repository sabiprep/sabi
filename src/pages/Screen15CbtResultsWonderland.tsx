import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Flag,
  MessageCircle,
  RotateCcw,
  Share2,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { SabiAppChrome, SabiMenuTriggerButton } from '../components/common/SabiAppChrome';
import { QuestionShareSheet } from '../components/common/QuestionShareSheet';
import { ReportQuestionModal } from '../components/common/ReportQuestionModal';
import { AiRichText } from '../components/common/AiRichText';
import {
  QuestionExplanationText,
  QuestionOptionText,
  QuestionStemView,
} from '../components/common/QuestionContentRenderer';
import {
  requestAnswerDiagnosis,
  requestStudyPlanCoach,
  type AnswerDiagnosisResponse,
  type AssistantQuestionHandoff,
  type StudyPlanCoachResponse,
} from '../utils/sabiAiTutorClient';
import { getWonderlandDashboardState } from '../utils/wonderlandStudentState';
import {
  loadLastCbtMockResult,
  type CbtMockResult,
} from '../utils/cbtAndCustomEngine';
import {
  hydrateSavedSnapshotsFromServer,
  loadSavedQuestionSnapshots,
  normalizeCanonicalQuestionId,
  toggleQuestionSnapshot,
  type QuestionSnapshotRecord,
} from '../utils/questionSnapshotStore';
import { recordCbtResultSolutions } from '../utils/sessionSolutionsStore';

type ReviewFilter = 'all' | 'missed' | 'correct' | 'flagged';

/**
 * SCREEN 15 (`/cbt/results`): CBT EXAM RESULTS & FULL SCRIPT REVIEW
 * Displays scaled /400 mock estimate (explicitly not an official JAMB result),
 * 4-subject breakdown, and interactive script review with explanations & Naija Pidgin.
 */
export function Screen15CbtResultsWonderland() {
  const navigate = useNavigate();
  const location = useLocation();
  const student = useMemo(() => getWonderlandDashboardState(), []);

  const stateResult = (location.state as { result?: CbtMockResult } | null)?.result;
  const result = useMemo(
    () => stateResult || loadLastCbtMockResult(),
    [stateResult]
  );

  const [filter, setFilter] = useState<ReviewFilter>('missed');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [pidginMode, setPidginMode] = useState(false);
  const [savedSnapshots, setSavedSnapshots] = useState<QuestionSnapshotRecord[]>(() =>
    loadSavedQuestionSnapshots()
  );
  const [snapshotNotice, setSnapshotNotice] = useState<string | null>(null);
  const [shareItem, setShareItem] = useState<CbtMockResult['reviewItems'][number] | null>(null);
  const [reportTarget, setReportTarget] = useState<{ id: string; subjectLabel: string } | null>(null);
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachPlan, setCoachPlan] = useState<StudyPlanCoachResponse | null>(null);
  const [coachError, setCoachError] = useState<string | null>(null);
  const [itemDiagnosisMap, setItemDiagnosisMap] = useState<
    Record<string, { loading?: boolean; data?: AnswerDiagnosisResponse; error?: string }>
  >({});

  useEffect(() => {
    let active = true;
    void hydrateSavedSnapshotsFromServer().then((res) => {
      if (active) setSavedSnapshots(res.snapshots);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (result && result.reviewItems?.length > 0) {
      recordCbtResultSolutions(result);
    }
  }, [result]);

  const handleOpenDedicatedSolutions = (options?: {
    filter?: 'all' | 'missed' | 'correct' | 'flagged';
    subject?: string;
    questionNumber?: number;
  }) => {
    if (!result) return;
    const sessionId = result.id.startsWith('cbt-') ? result.id : `cbt-${result.id}`;
    const params = new URLSearchParams({
      mode: 'cbt',
      from: 'cbt',
      sessionId,
    });
    if (options?.filter) params.set('filter', options.filter);
    if (options?.subject) params.set('subject', options.subject);
    if (options?.questionNumber) params.set('q', String(options.questionNumber));
    navigate(`/solutions?${params.toString()}`);
  };

  const isQuestionSaved = (questionId: string) => {
    const canonical = normalizeCanonicalQuestionId(questionId);
    return savedSnapshots.some(
      (s) => s.canonicalQuestionId === canonical || s.questionId === questionId
    );
  };

  const handleToggleCbtSnapshot = (item: CbtMockResult['reviewItems'][number]) => {
    const res = toggleQuestionSnapshot({
      question: item.question,
      mode: 'cbt',
      wasAnswered: Boolean(item.selectedOption),
      selectedOption: item.selectedOption,
      isCorrect: item.selectedOption ? item.isCorrect : null,
      explanationStyle: pidginMode ? 'pidgin' : 'english',
    });
    setSavedSnapshots(res.all);
    const msg =
      res.action === 'removed'
        ? 'Snapshot removed from Vault'
        : 'CBT question snapshot saved to Vault!';
    setSnapshotNotice(msg);
    window.setTimeout(() => {
      setSnapshotNotice((prev) => (prev === msg ? null : prev));
    }, 2800);
  };

  if (!result) {
    return (
      <SabiAppChrome
        activeTab="cbt"
        backdropVariant="home"
        streakDays={student.streakDays}
        xpBalance={student.xpBalance}
      >
        <main className="w-full max-w-[780px] mx-auto px-4 py-10 text-center">
          <div
            className="bg-white rounded-[26px] p-6 sm:p-8"
            style={{ boxShadow: '0 4px 0 #E2C700' }}
          >
            <h1
              className="text-[26px] font-bold text-[#260559]"
              style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
            >
              No CBT result found yet
            </h1>
            <p className="mt-2 text-[14.5px] font-semibold text-[#5A467A]">
              Complete a Quick 40-Q or Full 180-Q CBT Mock to unlock your breakdown and script
              review.
            </p>
            <button
              type="button"
              onClick={() => navigate('/cbt')}
              className="mt-5 px-6 py-3.5 rounded-[18px] bg-[#6C19E5] text-white font-bold uppercase tracking-wide cursor-pointer"
              style={{
                fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                boxShadow: '0 4px 0 #46099E',
              }}
            >
              Go to CBT Simulator
            </button>
          </div>
        </main>
      </SabiAppChrome>
    );
  }

  const minsUsed = Math.max(1, Math.round(result.durationUsedSeconds / 60));

  const handleRequestCbtCoach = async () => {
    if (coachLoading) return;
    setCoachLoading(true);
    setCoachError(null);
    const missedTopicCounts = new Map<string, number>();
    for (const item of result.reviewItems) {
      if (!item.isCorrect && item.question.topicLabel) {
        const key = `${item.question.subjectLabel}: ${item.question.topicLabel}`;
        missedTopicCounts.set(key, (missedTopicCounts.get(key) || 0) + 1);
      }
    }
    const topMissedTopics = Array.from(missedTopicCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label]) => label);

    const res = await requestStudyPlanCoach({
      firstName: student.firstName,
      chosenSubjects: student.subjects.map((s) => s.canonicalName),
      masterySnapshots: student.subjects.map((s) => ({
        subject: s.canonicalName,
        status: s.masteryStage,
        accuracyPercent: s.hasRealData ? s.percent : null,
        attemptedCount: s.attempts,
      })),
      dailyMinutes: student.dailyStudyMinutes || 30,
      focusSubject: result.weakestSubjectCanonical,
      explanationStyle: pidginMode ? 'pidgin_friendly' : 'step_by_step',
      cbtSummary: {
        title: result.title,
        scaledUtme400: result.scaledUtme400,
        accuracyPercent: result.accuracyPercent,
        correctCount: result.correctCount,
        totalQuestions: result.totalQuestions,
        durationUsedMinutes: minsUsed,
        subjectBreakdown: result.subjectScores.map((s) => ({
          subject: s.subjectCanonical,
          scaledScore100: s.scaledScore100,
          correct: s.correct,
          total: s.total,
        })),
        missedTopics: topMissedTopics,
      },
    });
    setCoachLoading(false);
    if (res.ok) {
      setCoachPlan(res.data);
    } else {
      setCoachError(res.message);
    }
  };

  const handleDiagnoseReviewItem = async (item: CbtMockResult['reviewItems'][number]) => {
    const qid = item.question.id;
    setItemDiagnosisMap((prev) => ({ ...prev, [qid]: { loading: true } }));
    const res = await requestAnswerDiagnosis({
      mode: 'cbt_review',
      subject: item.question.subjectCanonical,
      topic: item.question.topicLabel,
      section: item.question.section,
      question: item.question.question,
      options: item.question.options,
      correctOption: item.question.answer,
      selectedOption: item.selectedOption,
      storedExplanation: item.question.explanationFull,
      language: pidginMode ? 'pidgin' : 'english',
      depth: 'detailed',
    });
    if (res.ok) {
      setItemDiagnosisMap((prev) => ({ ...prev, [qid]: { data: res.data } }));
    } else {
      setItemDiagnosisMap((prev) => ({ ...prev, [qid]: { error: res.message } }));
    }
  };

  const handleAskSabiForReviewItem = (item: CbtMockResult['reviewItems'][number]) => {
    const handoffQuestion: AssistantQuestionHandoff = {
      questionId: item.question.id,
      subject: item.question.subjectCanonical,
      topic: item.question.topicLabel,
      question: item.question.question,
      options: item.question.options,
      correctOption: item.question.answer,
      selectedOption: item.selectedOption,
      section: item.question.section,
      sourceMode: 'cbt_review',
    };
    navigate(
      `/assistant?subject=${encodeURIComponent(item.question.subjectCanonical)}&topic=${encodeURIComponent(item.question.topicLabel)}`,
      { state: { handoffQuestion } }
    );
  };

  const filteredReview = result.reviewItems.filter(item => {
    if (filter === 'missed') return !item.isCorrect;
    if (filter === 'correct') return item.isCorrect;
    if (filter === 'flagged') return item.isFlagged;
    return true;
  });

  return (
    <SabiAppChrome
      activeTab="cbt"
      backdropVariant="progress"
      streakDays={student.streakDays}
      xpBalance={student.xpBalance}
    >
      <main className="w-full max-w-[1200px] mx-auto px-3.5 sm:px-5 lg:px-8 pt-3 sm:pt-5 lg:pt-6 pb-6">
        {/* TOP BAR */}
        <header className="flex items-center justify-between gap-3 mb-4">
          <button
            type="button"
            onClick={() => navigate('/cbt')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-[14px] bg-white text-[#260559] font-extrabold text-[13.5px] cursor-pointer"
            style={{ boxShadow: '0 3px 0 #E2C700' }}
          >
            <ChevronLeft size={18} strokeWidth={2.7} />
            <span>CBT Hub</span>
          </button>
          <SabiMenuTriggerButton />
        </header>

        {/* HERO SCORE BANNER */}
        <section
          className="rounded-[26px] bg-[#2A085E] p-5 sm:p-7 text-white mb-5"
          style={{ boxShadow: '0 6px 0 #170338' }}
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <span className="inline-block px-3 py-1 rounded-full bg-white/14 text-[#FFE51E] text-[11px] font-extrabold uppercase tracking-wider">
                {result.title}
              </span>
              <h1
                className="mt-2 text-[34px] sm:text-[44px] font-bold text-[#FFE51E] leading-none tabular-nums"
                style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
              >
                {result.scaledUtme400} <span className="text-[20px] text-white/80">/ 400</span>
              </h1>
              <p className="mt-1.5 text-[13px] sm:text-[14px] font-semibold text-[#D9C7FA]">
                Mock performance estimate (not an official JAMB score) · {result.correctCount}/
                {result.totalQuestions} correct ({result.accuracyPercent}%) · {minsUsed} min used
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => handleOpenDedicatedSolutions({ filter: 'all' })}
                className="px-5 py-3 rounded-[16px] bg-[#FFE824] hover:brightness-105 text-[#260559] font-extrabold text-[14px] uppercase tracking-wide inline-flex items-center gap-2 cursor-pointer"
                style={{
                  fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                  boxShadow: '0 4px 0 #C7AD00',
                }}
              >
                <BookOpen size={17} />
                <span>Step-by-Step Solutions (1–{result.totalQuestions})</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  navigate(
                    `/practice/setup?pace=smart&scope=single&focus=${encodeURIComponent(
                      result.weakestSubjectCanonical
                    )}`
                  )
                }
                className="px-4 py-3 rounded-[16px] bg-white text-[#260559] font-extrabold text-[14px] uppercase tracking-wide inline-flex items-center gap-2 cursor-pointer"
                style={{
                  fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                  boxShadow: '0 4px 0 #C7AD00',
                }}
              >
                <span>Fix {result.weakestSubjectLabel}</span>
                <ArrowRight size={17} />
              </button>

              <button
                type="button"
                onClick={() => {
                  const params = new URLSearchParams({
                    preset: result.preset,
                    source: result.sourceMode === 'year' ? 'year' : 'shuffle',
                  });
                  if (result.sourceMode === 'year' && result.selectedYear) {
                    params.set('year', String(result.selectedYear));
                  }
                  navigate(`/cbt/exam?${params.toString()}`);
                }}
                className="px-4 py-3 rounded-[16px] bg-white/14 hover:bg-white/22 text-white font-extrabold text-[14px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw size={16} />
                <span>Retake Mock</span>
              </button>
            </div>
          </div>

          {/* 4-Subject Score Strip */}
          <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {result.subjectScores.map(subj => (
              <div
                key={subj.subjectCanonical}
                className="rounded-[16px] bg-white/10 border border-white/10 px-3.5 py-3"
              >
                <div className="text-[12px] font-bold text-[#DCD0F5] truncate">
                  {subj.subjectLabel}
                </div>
                <div
                  className="mt-1 text-[22px] font-bold text-white tabular-nums leading-none"
                  style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                >
                  {subj.scaledScore100}
                  <span className="text-[12px] text-[#FFE51E] font-extrabold">/100</span>
                </div>
                <div className="mt-1 text-[11.5px] font-semibold text-[#C8B5EA] tabular-nums">
                  {subj.correct}/{subj.total} correct
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* POST-CBT SABI AI EXAM COACH */}
        <section
          className="bg-white rounded-[24px] p-4 sm:p-5 mb-5"
          style={{ boxShadow: '0 4px 0 #E2C700' }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#6C19E5]">
                <Sparkles size={13} />
                <span>Post-Mock Exam Coach</span>
              </div>
              <h2 className="mt-0.5 text-[18px] sm:text-[20px] font-extrabold text-[#260559]">
                {coachPlan ? coachPlan.headline : 'Get your personalized recovery plan'}
              </h2>
              {!coachPlan && (
                <p className="text-[13px] font-semibold text-[#5A467A]">
                  SABI AI analyzes your 4-subject mock breakdown and missed topics to map your next
                  3 drills.
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={coachLoading}
              onClick={() => void handleRequestCbtCoach()}
              className="self-start sm:self-auto px-4 py-2.5 rounded-[14px] bg-[#6C19E5] hover:brightness-105 disabled:opacity-60 text-white text-[13px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              style={{ boxShadow: '0 3px 0 #46099E' }}
            >
              <Sparkles size={14} />
              <span>
                {coachLoading
                  ? 'Building plan...'
                  : coachPlan
                  ? 'Refresh AI Plan'
                  : 'Coach Me on This CBT'}
              </span>
            </button>
          </div>

          {coachError && (
            <div className="mt-3 rounded-[14px] bg-[#FAF7FF] border border-[#E6D9FC] px-3.5 py-2.5 text-[13px] font-bold text-[#5A467A]">
              {coachError}
            </div>
          )}

          {coachPlan && (
            <div className="mt-3.5 pt-3.5 border-t border-[#EFE8FA] space-y-3">
              <AiRichText
                text={coachPlan.coachSummary}
                className="text-[14px] font-semibold text-[#260559] leading-relaxed"
              />
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {coachPlan.actionSteps.map((step, idx) => (
                  <div
                    key={idx}
                    className="rounded-[14px] bg-[#F8F4FF] border border-[#E8DDFB] p-3 text-[13px] font-bold text-[#2E1359]"
                  >
                    <span className="inline-block mb-1 text-[10.5px] font-extrabold uppercase tracking-wider text-[#6C19E5]">
                      Step {idx + 1}
                    </span>
                    <p className="leading-snug">{step}</p>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] font-bold text-[#5A467A]">
                <span>{coachPlan.examReadinessNote}</span>
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      `/practice/setup?pace=smart&scope=single&focus=${encodeURIComponent(
                        coachPlan.prioritySubject
                      )}`
                    )
                  }
                  className="text-[#6C19E5] font-extrabold underline underline-offset-4 cursor-pointer"
                >
                  Drill {coachPlan.prioritySubject} ({coachPlan.priorityTopic}) →
                </button>
              </div>
            </div>
          )}
        </section>

        {/* FULL SCRIPT REVIEW SECTION */}
        <section
          className="bg-white rounded-[24px] p-4 sm:p-6"
          style={{ boxShadow: '0 4px 0 #E2C700' }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-[19px] sm:text-[21px] font-extrabold text-[#260559]">
                Script Review & Worked Solutions
              </h2>
              <p className="text-[13px] font-semibold text-[#5A467A]">
                Tap any question to inspect why the correct option works.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleOpenDedicatedSolutions({ filter })}
                className="px-3.5 py-1.5 rounded-full bg-[#2A085E] text-[#FFE51E] text-[12px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <BookOpen size={13} />
                <span>Open Subject & 1–{result.totalQuestions} Grid</span>
              </button>
              <button
                type="button"
                onClick={() => setPidginMode(prev => !prev)}
                className={`px-3.5 py-1.5 rounded-full text-[12px] font-extrabold cursor-pointer ${
                  pidginMode
                    ? 'bg-[#6C19E5] text-white'
                    : 'bg-[#F3EEFD] text-[#6C19E5]'
                }`}
              >
                {pidginMode ? 'Naija Pidgin: ON' : 'Switch to Naija Pidgin'}
              </button>
            </div>
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap gap-2 mb-4">
            {(
              [
                { id: 'missed', label: `Missed (${result.reviewItems.filter(r => !r.isCorrect).length})` },
                { id: 'all', label: `All (${result.reviewItems.length})` },
                { id: 'correct', label: `Correct (${result.reviewItems.filter(r => r.isCorrect).length})` },
                { id: 'flagged', label: `Flagged (${result.reviewItems.filter(r => r.isFlagged).length})` },
              ] as { id: ReviewFilter; label: string }[]
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3.5 py-2 rounded-full text-[13px] font-extrabold cursor-pointer transition-colors ${
                  filter === tab.id
                    ? 'bg-[#2A085E] text-[#FFE51E]'
                    : 'bg-[#F5F0FF] text-[#4A356E] hover:bg-[#EAE0FC]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {snapshotNotice && (
            <div className="mb-3 px-4 py-2 rounded-full bg-[#2A085E] text-[#FFE51E] text-[12px] font-bold inline-flex items-center gap-2.5">
              <span>{snapshotNotice}</span>
              <button
                type="button"
                onClick={() => navigate('/mistakes?tab=saved')}
                className="px-2.5 py-0.5 rounded-full bg-[#FFE51E] text-[#260559] font-extrabold text-[11px] cursor-pointer"
              >
                View Vault →
              </button>
            </div>
          )}

          {/* Review Cards */}
          {filteredReview.length === 0 ? (
            <div className="rounded-[18px] bg-[#FAF7FF] p-6 text-center text-[14px] font-bold text-[#5A467A]">
              No questions match this filter.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredReview.slice(0, 60).map(item => {
                const isOpen = expandedId === item.question.id;
                return (
                  <div
                    key={item.question.id}
                    className={`rounded-[18px] border-[1.5px] p-4 transition-colors ${
                      item.isCorrect
                        ? 'border-[#A7F3D0] bg-[#F7FEF9]'
                        : 'border-[#FECACA] bg-[#FFF8F8]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedId(isOpen ? null : item.question.id)
                      }
                      className="w-full text-left flex items-start justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center flex-wrap gap-2 mb-1">
                          {item.isCorrect ? (
                            <CheckCircle2 size={16} className="text-[#059669] shrink-0" />
                          ) : (
                            <XCircle size={16} className="text-[#DC2626] shrink-0" />
                          )}
                          <span className="text-[11.5px] font-extrabold uppercase tracking-wider text-[#6C19E5]">
                            {item.question.subjectLabel} · Q{item.question.examIndex + 1}
                          </span>
                          {item.isFlagged && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#EA580C]">
                              <Flag size={11} /> Flagged
                            </span>
                          )}
                        </div>
                        <div className="text-[14.5px] sm:text-[15.5px] font-extrabold text-[#260559] leading-snug">
                          <QuestionStemView
                            question={item.question.question}
                            section={item.question.section}
                            imageUrl={item.question.imageUrl}
                            mediaType={item.question.mediaType}
                            mediaPayload={item.question.mediaPayload}
                            appearedYears={item.question.appearedYears}
                            theme="light"
                            compact
                          />
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-3 text-[12.5px] font-bold">
                          <span className={item.isCorrect ? 'text-[#059669]' : 'text-[#DC2626]'}>
                            Your answer: {item.selectedOption || 'Skipped'}
                          </span>
                          <span className="text-[#059669]">
                            Correct: {item.question.answer} (
                            <QuestionOptionText
                              text={item.question.options[item.question.answer]}
                            />
                            )
                          </span>
                        </div>
                      </div>
                      <span className="text-[#5A467A] shrink-0 mt-1">
                        {isOpen ? <ChevronUp size={19} /> : <ChevronDown size={19} />}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="mt-3 pt-3 border-t border-black/10 space-y-3 text-[13.5px] font-semibold text-[#2E1359] leading-relaxed">
                        <div>
                          <QuestionExplanationText
                            text={
                              pidginMode
                                ? item.question.explanationPidgin
                                : item.question.explanationFull
                            }
                          />
                        </div>
                        {itemDiagnosisMap[item.question.id]?.error && (
                          <div className="rounded-[12px] bg-[#FAF7FF] border border-[#E6D9FC] px-3 py-2 text-[12.5px] font-bold text-[#5A467A]">
                            {itemDiagnosisMap[item.question.id]?.error}
                          </div>
                        )}

                        {itemDiagnosisMap[item.question.id]?.data && (
                          <div className="rounded-[14px] bg-white border border-[#6C19E5]/25 p-3 space-y-2">
                            <div className="inline-flex items-center gap-1 text-[11px] font-extrabold uppercase tracking-wider text-[#6C19E5]">
                              <Sparkles size={12} />
                              <span>SABI AI Diagnosis</span>
                            </div>
                            <AiRichText
                              text={itemDiagnosisMap[item.question.id]!.data!.diagnosis}
                              className="text-[13px] font-extrabold text-[#260559]"
                            />
                            {itemDiagnosisMap[item.question.id]!.data!.whySelectedFailed && (
                              <div className="rounded-[10px] bg-[#FFF1F2] px-2.5 py-1.5 text-[12.5px] font-semibold text-[#9F1239]">
                                <AiRichText
                                  text={`**Why ${item.selectedOption} missed:** ${itemDiagnosisMap[item.question.id]!.data!.whySelectedFailed}`}
                                  className="text-[12.5px] font-semibold text-[#9F1239]"
                                />
                              </div>
                            )}
                            <AiRichText
                              text={itemDiagnosisMap[item.question.id]!.data!.stepByStep}
                              className="space-y-1 text-[13px] font-semibold text-[#2E1359]"
                            />
                            {itemDiagnosisMap[item.question.id]!.data!.jambExamTip && (
                              <div className="rounded-[10px] bg-[#F5F0FF] px-2.5 py-1.5 text-[12px] font-bold text-[#5B14C9]">
                                <AiRichText
                                  text={`**JAMB Tip:** ${itemDiagnosisMap[item.question.id]!.data!.jambExamTip}`}
                                  className="text-[12px] font-bold text-[#5B14C9]"
                                />
                              </div>
                            )}
                          </div>
                        )}

                        <div className="flex items-center gap-2 flex-wrap pt-1">
                          <button
                            type="button"
                            disabled={itemDiagnosisMap[item.question.id]?.loading}
                            onClick={() => void handleDiagnoseReviewItem(item)}
                            className="px-3 py-1.5 rounded-[11px] bg-[#6C19E5] hover:brightness-105 disabled:opacity-60 text-white text-[12px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Sparkles size={13} />
                            <span>
                              {itemDiagnosisMap[item.question.id]?.loading
                                ? 'Analyzing...'
                                : !item.isCorrect && item.selectedOption
                                ? `Why was ${item.selectedOption} wrong? (AI)`
                                : 'AI Breakdown'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAskSabiForReviewItem(item)}
                            className="px-3 py-1.5 rounded-[11px] bg-[#2A085E] text-[#FFE51E] text-[12px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <MessageCircle size={13} />
                            <span>Ask SABI Chat</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleCbtSnapshot(item)}
                            className={`px-3 py-1.5 rounded-[11px] text-[12px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                              isQuestionSaved(item.question.id)
                                ? 'bg-[#2A085E] text-[#FFE51E]'
                                : 'bg-white text-[#260559] border border-[#DFCFFA]'
                            }`}
                          >
                            <Bookmark
                              size={13}
                              className={
                                isQuestionSaved(item.question.id) ? 'fill-[#FFE51E]' : ''
                              }
                            />
                            <span>
                              {isQuestionSaved(item.question.id)
                                ? 'Saved Snapshot'
                                : 'Save Snapshot'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShareItem(item)}
                            className="px-3 py-1.5 rounded-[11px] bg-[#EFE6FF] text-[#6C19E5] text-[12px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Share2 size={13} />
                            <span>Share Snapshot</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setReportTarget({
                                id: item.question.id,
                                subjectLabel: item.question.subjectLabel,
                              })
                            }
                            className="px-3 py-1.5 rounded-[11px] bg-[#FFF1F2] text-[#BE123C] text-[12px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Flag size={13} />
                            <span>Report Issue</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {shareItem && (
          <QuestionShareSheet
            open={Boolean(shareItem)}
            onClose={() => setShareItem(null)}
            question={shareItem.question}
            mode="cbt"
            wasAnswered={Boolean(shareItem.selectedOption)}
            selectedOption={shareItem.selectedOption}
            usePidgin={pidginMode}
          />
        )}

        {reportTarget && (
          <ReportQuestionModal
            open={Boolean(reportTarget)}
            questionId={reportTarget.id}
            subjectLabel={reportTarget.subjectLabel}
            onClose={() => setReportTarget(null)}
            onReported={(res) => {
              setSnapshotNotice(res.message);
              window.setTimeout(() => setSnapshotNotice(null), 2600);
            }}
          />
        )}
      </main>
    </SabiAppChrome>
  );
}
