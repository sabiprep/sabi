import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock,
  Flag,
  Grid2X2,
  Lightbulb,
  MessageCircle,
  Share2,
  Sparkles,
  Target,
  X,
  XCircle,
} from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { sanitizeReturnToRoute } from '../utils/smartPracticeSession';
import { SabiAppChrome } from '../components/common/SabiAppChrome';
import { QuestionShareSheet } from '../components/common/QuestionShareSheet';
import { ReportQuestionModal } from '../components/common/ReportQuestionModal';
import { AiRichText } from '../components/common/AiRichText';
import {
  QuestionExplanationText,
  QuestionOptionText,
  QuestionStemView,
} from '../components/common/QuestionContentRenderer';
import {
  hydrateSavedSnapshotsFromServer,
  loadSavedQuestionSnapshots,
  normalizeCanonicalQuestionId,
  toggleQuestionSnapshot,
  type QuestionSnapshotRecord,
} from '../utils/questionSnapshotStore';
import {
  requestAnswerDiagnosis,
  type AnswerDiagnosisResponse,
  type AssistantQuestionHandoff,
} from '../utils/sabiAiTutorClient';
import { loadPracticeAiConfig } from '../utils/sabiAiPracticeConfig';
import {
  resolveActiveSessionSolutionRecord,
  type SessionSolutionItem,
  type SessionSolutionMode,
  type SolutionStatusFilter,
} from '../utils/sessionSolutionsStore';
import { getWonderlandDashboardState } from '../utils/wonderlandStudentState';
import { sound } from '../utils/soundEffects';

const OPTION_KEYS: ('A' | 'B' | 'C' | 'D')[] = ['A', 'B', 'C', 'D'];

function getModeBadgeLabel(mode: SessionSolutionMode): string {
  switch (mode) {
    case 'cbt':
      return 'CBT Exam Simulator';
    case 'custom':
      return 'Custom Practice';
    case 'blitz':
      return 'Blitz Speed Drill';
    case 'smart':
    default:
      return 'Smart Practice';
  }
}

function getReturnRouteForMode(
  mode: SessionSolutionMode,
  fromParam: string | null,
  returnToParam?: string | null
): {
  label: string;
  route: string;
} {
  const safeReturnTo = returnToParam ? sanitizeReturnToRoute(returnToParam, '') : '';
  if (fromParam === 'cbt' || mode === 'cbt') {
    return { label: 'CBT Results', route: '/cbt/results' };
  }
  if (fromParam === 'custom' || mode === 'custom') {
    return { label: 'Custom Practice', route: '/practice/custom' };
  }
  const resultsRoute = safeReturnTo
    ? `/practice/results?returnTo=${encodeURIComponent(safeReturnTo)}`
    : '/practice/results';
  if (fromParam === 'smart' || fromParam === 'blitz') {
    return { label: 'Practice Results', route: resultsRoute };
  }
  return { label: 'Practice Results', route: resultsRoute };
}

/**
 * SCREEN 25 (`/solutions`): DEDICATED MAIN SOLUTIONS EXPLORER
 * Unified step-by-step solutions screen for Smart Practice, Custom Practice, and CBT Simulator.
 * Features:
 * 1. Top Subject Navigation Tabs (`All Subjects`, `English`, `Maths`, `Physics`, `Chemistry`, etc.)
 * 2. Quick Status Filters (`All`, `Missed`, `Correct`, `Skipped / Flagged`)
 * 3. Interactive 1..N Color-Coded Numbered Question Grid (Green = Correct, Red = Missed, Amber = Unanswered/Flagged, Purple Ring = Active)
 * 4. Built-in Structured Step-by-Step Solution Breakdown (Core Concept -> Step 1..N Derivation -> Distractor Trap Analysis -> JAMB Exam Tip) with instant Standard English / Naija Pidgin toggle.
 */
export function Screen25SolutionsWonderland() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const student = useMemo(() => getWonderlandDashboardState(), []);
  const mySubjects = useMemo(
    () => student.subjects.map((s) => s.canonicalName),
    [student.subjects]
  );
  const aiConfig = useMemo(() => loadPracticeAiConfig(mySubjects), [mySubjects]);

  const querySessionId = searchParams.get('sessionId');
  const queryMode = searchParams.get('mode') as SessionSolutionMode | null;
  const queryFrom = searchParams.get('from');
  const rawReturnTo =
    searchParams.get('returnTo') ||
    (location.state as { returnTo?: string } | null)?.returnTo ||
    '';
  const queryReturnTo = rawReturnTo ? sanitizeReturnToRoute(rawReturnTo, '') : '';
  const initialSubjectParam = searchParams.get('subject') || 'ALL';
  const initialFilterParam = (searchParams.get('filter') as SolutionStatusFilter | null) || 'all';
  const initialQuestionNumber = Number(searchParams.get('q') || '1');

  const { activeRecord: resolvedRecord, allRecords } = useMemo(
    () =>
      resolveActiveSessionSolutionRecord({
        sessionId: querySessionId,
        mode: queryMode,
      }),
    [queryMode, querySessionId]
  );

  const [selectedSessionId, setSelectedSessionId] = useState<string>(resolvedRecord.sessionId);
  const activeRecord = useMemo(
    () => allRecords.find((r) => r.sessionId === selectedSessionId) || resolvedRecord,
    [allRecords, resolvedRecord, selectedSessionId]
  );

  const [selectedSubject, setSelectedSubject] = useState<string>(() => {
    if (
      initialSubjectParam !== 'ALL' &&
      resolvedRecord.subjectTabs.some(
        (t) => t.subjectCanonical.toLowerCase() === initialSubjectParam.toLowerCase()
      )
    ) {
      const matched = resolvedRecord.subjectTabs.find(
        (t) => t.subjectCanonical.toLowerCase() === initialSubjectParam.toLowerCase()
      );
      return matched ? matched.subjectCanonical : 'ALL';
    }
    return 'ALL';
  });

  const [statusFilter, setStatusFilter] = useState<SolutionStatusFilter>(() =>
    ['all', 'missed', 'correct', 'unanswered', 'flagged'].includes(initialFilterParam)
      ? initialFilterParam
      : 'all'
  );

  const [activeQuestionNumber, setActiveQuestionNumber] = useState<number>(() =>
    Number.isFinite(initialQuestionNumber) && initialQuestionNumber >= 1
      ? initialQuestionNumber
      : 1
  );

  const [pidginMode, setPidginMode] = useState<boolean>(
    () => aiConfig.explanationStyle === 'pidgin_friendly'
  );
  const [gridExpanded, setGridExpanded] = useState<boolean>(false);
  const [savedSnapshots, setSavedSnapshots] = useState<QuestionSnapshotRecord[]>(() =>
    loadSavedQuestionSnapshots()
  );
  const [toastNotice, setToastNotice] = useState<string | null>(null);
  const [shareItem, setShareItem] = useState<SessionSolutionItem | null>(null);
  const [reportTarget, setReportTarget] = useState<{ id: string; subjectLabel: string } | null>(
    null
  );
  const [diagnosisMap, setDiagnosisMap] = useState<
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

  // Keep selectedSessionId synced if query param changes
  useEffect(() => {
    setSelectedSessionId(resolvedRecord.sessionId);
  }, [resolvedRecord.sessionId]);

  // Items scoped by the active Subject Tab
  const subjectScopedItems = useMemo(() => {
    if (selectedSubject === 'ALL') return activeRecord.items;
    return activeRecord.items.filter(
      (item) => item.subjectCanonical.toLowerCase() === selectedSubject.toLowerCase()
    );
  }, [activeRecord.items, selectedSubject]);

  // Filter counts within the selected subject
  const filterCounts = useMemo(() => {
    const all = subjectScopedItems.length;
    const missed = subjectScopedItems.filter(
      (i) => !i.isCorrect && i.selectedOption !== null
    ).length;
    const correct = subjectScopedItems.filter((i) => i.isCorrect).length;
    const unanswered = subjectScopedItems.filter((i) => i.selectedOption === null).length;
    const flagged = subjectScopedItems.filter((i) => i.isFlagged).length;
    return { all, missed, correct, unanswered, flagged };
  }, [subjectScopedItems]);

  // Items matching both Subject Tab and Status Filter
  const filteredItems = useMemo(() => {
    return subjectScopedItems.filter((item) => {
      if (statusFilter === 'missed') {
        return !item.isCorrect;
      }
      if (statusFilter === 'correct') {
        return item.isCorrect;
      }
      if (statusFilter === 'unanswered') {
        return item.selectedOption === null;
      }
      if (statusFilter === 'flagged') {
        return item.isFlagged;
      }
      return true;
    });
  }, [statusFilter, subjectScopedItems]);

  // Ensure activeQuestionNumber points to a valid item in filteredItems (or fallback to first in filteredItems)
  const currentItem: SessionSolutionItem | null = useMemo(() => {
    if (filteredItems.length === 0) return null;
    const exact = filteredItems.find((i) => i.number === activeQuestionNumber);
    return exact || filteredItems[0];
  }, [activeQuestionNumber, filteredItems]);

  const currentFilteredIndex = useMemo(() => {
    if (!currentItem) return -1;
    return filteredItems.findIndex((i) => i.number === currentItem.number);
  }, [currentItem, filteredItems]);

  const selectQuestionNumber = useCallback(
    (qNumber: number) => {
      try {
        sound.playTap();
      } catch {
        // ignore
      }
      setActiveQuestionNumber(qNumber);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set('q', String(qNumber));
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  const handlePrevQuestion = useCallback(() => {
    if (currentFilteredIndex <= 0) return;
    const prevItem = filteredItems[currentFilteredIndex - 1];
    if (prevItem) selectQuestionNumber(prevItem.number);
  }, [currentFilteredIndex, filteredItems, selectQuestionNumber]);

  const handleNextQuestion = useCallback(() => {
    if (currentFilteredIndex < 0 || currentFilteredIndex >= filteredItems.length - 1) return;
    const nextItem = filteredItems[currentFilteredIndex + 1];
    if (nextItem) selectQuestionNumber(nextItem.number);
  }, [currentFilteredIndex, filteredItems, selectQuestionNumber]);

  // Keyboard navigation: Left/Right arrows step through questions, P toggles Pidgin
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (shareItem || reportTarget) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrevQuestion();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNextQuestion();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNextQuestion, handlePrevQuestion, reportTarget, shareItem]);

  const isQuestionSaved = (questionId: string) => {
    const canonical = normalizeCanonicalQuestionId(questionId);
    return savedSnapshots.some(
      (s) => s.canonicalQuestionId === canonical || s.questionId === questionId
    );
  };

  const handleToggleVaultSnapshot = (item: SessionSolutionItem) => {
    const snapshotMode =
      activeRecord.mode === 'cbt'
        ? 'cbt'
        : activeRecord.mode === 'custom'
        ? 'custom'
        : activeRecord.mode === 'blitz'
        ? 'blitz'
        : 'smart';

    const res = toggleQuestionSnapshot({
      question: {
        id: item.questionId,
        subjectCanonical: item.subjectCanonical,
        subjectLabel: item.subjectLabel,
        topicLabel: item.topicLabel,
        year: item.year,
        section: item.section,
        imageUrl: item.imageUrl,
        mediaType: item.mediaType,
        mediaPayload: item.mediaPayload,
        appearedYears: item.appearedYears,
        question: item.question,
        options: item.options,
        answer: item.correctOption,
        explanationShort: item.explanationShort,
        explanationFull: item.explanationFull,
        explanationPidgin: item.explanationPidgin,
      },
      mode: snapshotMode,
      wasAnswered: item.selectedOption !== null,
      selectedOption: item.selectedOption,
      isCorrect: item.selectedOption !== null ? item.isCorrect : null,
      explanationStyle: pidginMode ? 'pidgin' : 'english',
    });
    setSavedSnapshots(res.all);
    const msg =
      res.action === 'removed'
        ? 'Question removed from Saved Vault'
        : 'Worked solution saved to your Vault!';
    setToastNotice(msg);
    window.setTimeout(() => {
      setToastNotice((prev) => (prev === msg ? null : prev));
    }, 2800);
  };

  const handleRequestLiveAiDiagnosis = async (item: SessionSolutionItem) => {
    const key = `${activeRecord.sessionId}-${item.number}`;
    if (diagnosisMap[key]?.loading) return;
    setDiagnosisMap((prev) => ({ ...prev, [key]: { loading: true } }));

    const res = await requestAnswerDiagnosis({
      mode: activeRecord.mode === 'cbt' ? 'cbt_review' : activeRecord.mode === 'custom' ? 'custom' : 'smart',
      subject: item.subjectCanonical,
      topic: item.topicLabel,
      section: item.section,
      question: item.question,
      options: item.options,
      correctOption: item.correctOption,
      selectedOption: item.selectedOption,
      storedExplanation: item.explanationFull,
      language: pidginMode ? 'pidgin' : 'english',
      depth: 'detailed',
    });

    if (res.ok) {
      setDiagnosisMap((prev) => ({ ...prev, [key]: { data: res.data } }));
    } else {
      setDiagnosisMap((prev) => ({ ...prev, [key]: { error: res.message } }));
    }
  };

  const handleAskSabiChat = (item: SessionSolutionItem) => {
    const handoffQuestion: AssistantQuestionHandoff = {
      questionId: item.questionId,
      subject: item.subjectCanonical,
      topic: item.topicLabel,
      question: item.question,
      options: item.options,
      correctOption: item.correctOption,
      selectedOption: item.selectedOption,
      section: item.section,
      sourceMode:
        activeRecord.mode === 'cbt'
          ? 'cbt_review'
          : activeRecord.mode === 'custom'
          ? 'custom'
          : 'smart',
    };
    navigate(
      `/assistant?subject=${encodeURIComponent(item.subjectCanonical)}&topic=${encodeURIComponent(item.topicLabel)}`,
      { state: { handoffQuestion } }
    );
  };

  const handlePracticeTopicNow = (item: SessionSolutionItem) => {
    const params = new URLSearchParams({
      pace: 'smart',
      scope: 'single',
      focus: item.subjectCanonical,
      topic: item.topicLabel,
      topicLock: '1',
      count: '15',
      fresh: '1',
    });
    if (queryReturnTo) {
      params.set('returnTo', queryReturnTo);
    }
    navigate(`/practice/session?${params.toString()}`);
  };

  const backTarget = getReturnRouteForMode(activeRecord.mode, queryFrom, queryReturnTo);

  // Number grid collapse logic for large 180-Q CBT sessions on mobile
  const shouldTruncateGrid = !gridExpanded && filteredItems.length > 36;
  const visibleGridItems = useMemo(() => {
    if (!shouldTruncateGrid) return filteredItems;
    const activeIdx = Math.max(0, currentFilteredIndex);
    const windowStart = Math.max(0, Math.min(activeIdx - 12, filteredItems.length - 36));
    return filteredItems.slice(windowStart, windowStart + 36);
  }, [currentFilteredIndex, filteredItems, shouldTruncateGrid]);

  const activeDiagnosisEntry = currentItem
    ? diagnosisMap[`${activeRecord.sessionId}-${currentItem.number}`]
    : undefined;

  return (
    <SabiAppChrome
      activeTab="practice"
      backdropVariant="progress"
      streakDays={student.streakDays}
      xpBalance={student.xpBalance}
    >
      <main className="w-full max-w-[1200px] mx-auto px-3.5 sm:px-5 lg:px-8 pt-3 sm:pt-5 lg:pt-6 pb-10 select-none">
        {/* 1. TOP NAVIGATION & SESSION SWITCHER BAR */}
        <header className="flex flex-wrap items-center justify-between gap-2.5 mb-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate(backTarget.route)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-[14px] bg-white text-[#260559] font-extrabold text-[13.5px] cursor-pointer transition-transform active:translate-y-[1px]"
              style={{ boxShadow: '0 3px 0 #E2C700' }}
            >
              <ChevronLeft size={18} strokeWidth={2.7} />
              <span>{backTarget.label}</span>
            </button>

            <span className="px-3.5 py-2 rounded-full bg-[#2A085E] text-[#FFE51E] text-[12.5px] sm:text-[13px] font-extrabold">
              {getModeBadgeLabel(activeRecord.mode)} · Step-by-Step Solutions
            </span>
          </div>

          {allRecords.length > 1 && (
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 bg-white rounded-[14px] px-3 py-2 text-[12.5px] font-extrabold text-[#260559]" style={{ boxShadow: '0 3px 0 #E2C700' }}>
                <span className="text-[#6C19E5] hidden sm:inline">Session:</span>
                <select
                  aria-label="Switch solution session"
                  value={activeRecord.sessionId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedSessionId(nextId);
                    setSelectedSubject('ALL');
                    setStatusFilter('all');
                    setActiveQuestionNumber(1);
                  }}
                  className="bg-transparent font-extrabold text-[#260559] outline-none cursor-pointer max-w-[210px] sm:max-w-[280px] truncate"
                >
                  {allRecords.map((rec) => (
                    <option key={rec.sessionId} value={rec.sessionId}>
                      {rec.title} ({rec.correctCount}/{rec.totalQuestions} · {rec.accuracyPercent}%)
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </header>

        {/* 2. HERO SESSION SCORE & LANGUAGE BAR */}
        <section
          className="rounded-[24px] bg-[#2A085E] p-4 sm:p-6 text-white mb-4"
          style={{ boxShadow: '0 5px 0 #170338' }}
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center flex-wrap gap-2">
                <span className="px-3 py-1 rounded-full bg-[#FFE824] text-[#260559] text-[11px] font-extrabold uppercase tracking-wider">
                  SOLUTIONS STUDIO
                </span>
                <span className="text-[12.5px] font-bold text-[#D9C7FA]">
                  {activeRecord.title}
                </span>
              </div>
              <h1
                className="mt-1.5 text-[24px] sm:text-[31px] font-bold text-white leading-tight"
                style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
              >
                {activeRecord.correctCount} of {activeRecord.totalQuestions} Correct ({activeRecord.accuracyPercent}%)
                {typeof activeRecord.scaledUtme400 === 'number' && (
                  <span className="ml-2.5 text-[#FFE51E]">
                    · {activeRecord.scaledUtme400}/400 Mock Score
                  </span>
                )}
              </h1>
              <p className="mt-1 text-[13px] font-semibold text-[#D3C0F8]">
                Switch subjects below or tap any question number (1–{activeRecord.totalQuestions}) for its worked step-by-step breakdown.
              </p>
            </div>

            {/* Instant English / Naija Pidgin Toggle + Summary Counters */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex rounded-[14px] bg-white/12 p-1">
                <button
                  type="button"
                  onClick={() => setPidginMode(false)}
                  className={`px-3 py-1.5 rounded-[10px] text-[12px] font-extrabold transition-colors cursor-pointer ${
                    !pidginMode
                      ? 'bg-[#FFE824] text-[#260559]'
                      : 'text-white/85 hover:text-white'
                  }`}
                >
                  Standard English
                </button>
                <button
                  type="button"
                  onClick={() => setPidginMode(true)}
                  className={`px-3 py-1.5 rounded-[10px] text-[12px] font-extrabold transition-colors cursor-pointer ${
                    pidginMode
                      ? 'bg-[#FFE824] text-[#260559]'
                      : 'text-white/85 hover:text-white'
                  }`}
                >
                  Naija Pidgin
                </button>
              </div>
            </div>
          </div>

          {/* 3. SUBJECT NAVIGATION TABS */}
          <div className="mt-4 pt-3.5 border-t border-white/12 flex items-center gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => {
                setSelectedSubject('ALL');
                const first = activeRecord.items[0];
                if (first) setActiveQuestionNumber(first.number);
              }}
              className={`px-3.5 py-2 rounded-full text-[12.5px] sm:text-[13.5px] font-extrabold whitespace-nowrap inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0 ${
                selectedSubject === 'ALL'
                  ? 'bg-[#FFE824] text-[#260559]'
                  : 'bg-white/12 text-[#E9DDFB] hover:bg-white/20'
              }`}
            >
              <span>All Subjects</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[11px] tabular-nums ${
                  selectedSubject === 'ALL'
                    ? 'bg-[#260559]/15 text-[#260559]'
                    : 'bg-white/14 text-[#FFE51E]'
                }`}
              >
                {activeRecord.correctCount}/{activeRecord.totalQuestions}
              </span>
            </button>

            {activeRecord.subjectTabs.map((tab) => {
              const isSelected =
                selectedSubject.toLowerCase() === tab.subjectCanonical.toLowerCase();
              return (
                <button
                  key={tab.subjectCanonical}
                  type="button"
                  onClick={() => {
                    setSelectedSubject(tab.subjectCanonical);
                    const firstInSubj = activeRecord.items.find(
                      (i) =>
                        i.subjectCanonical.toLowerCase() ===
                        tab.subjectCanonical.toLowerCase()
                    );
                    if (firstInSubj) setActiveQuestionNumber(firstInSubj.number);
                  }}
                  className={`px-3.5 py-2 rounded-full text-[12.5px] sm:text-[13.5px] font-extrabold whitespace-nowrap inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0 ${
                    isSelected
                      ? 'bg-[#FFE824] text-[#260559]'
                      : 'bg-white/12 text-[#E9DDFB] hover:bg-white/20'
                  }`}
                >
                  <span>{tab.subjectLabel}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[11px] tabular-nums ${
                      isSelected
                        ? 'bg-[#260559]/15 text-[#260559]'
                        : 'bg-white/14 text-[#FFE51E]'
                    }`}
                  >
                    {tab.correct}/{tab.total}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 4. MAIN WORKSPACE: LEFT/TOP NUMBERED NAVIGATOR + RIGHT STEP-BY-STEP SOLUTION VIEW */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
          {/* LEFT COLUMN (4 cols on desktop): STATUS FILTERS + NUMBERED QUESTION GRID (1..N) */}
          <aside
            className="lg:col-span-4 bg-white rounded-[24px] p-4 sm:p-5 lg:sticky lg:top-[20px]"
            style={{ boxShadow: '0 4px 0 #E2C700' }}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-1.5 text-[15px] font-extrabold text-[#260559]">
                <Grid2X2 size={17} className="text-[#6C19E5]" />
                <span>Question Numbers</span>
              </div>
              <span className="text-[12px] font-bold text-[#5A467A] tabular-nums">
                {filteredItems.length} shown
              </span>
            </div>

            {/* Status Filter Pills */}
            <div className="flex flex-wrap gap-1.5 mb-3.5">
              {(
                [
                  { id: 'all', label: `All (${filterCounts.all})` },
                  {
                    id: 'missed',
                    label: `Missed (${filterCounts.missed + filterCounts.unanswered})`,
                  },
                  { id: 'correct', label: `Correct (${filterCounts.correct})` },
                  ...(filterCounts.unanswered > 0
                    ? [{ id: 'unanswered', label: `Skipped (${filterCounts.unanswered})` }]
                    : []),
                  ...(filterCounts.flagged > 0
                    ? [{ id: 'flagged', label: `Flagged (${filterCounts.flagged})` }]
                    : []),
                ] as { id: SolutionStatusFilter; label: string }[]
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStatusFilter(pill.id)}
                  className={`px-3 py-1.5 rounded-full text-[12px] font-extrabold transition-colors cursor-pointer ${
                    statusFilter === pill.id
                      ? 'bg-[#2A085E] text-[#FFE51E]'
                      : 'bg-[#F4EFFC] text-[#4A356E] hover:bg-[#E7DCFA]'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            {/* Interactive 1..N Numbered Grid */}
            {filteredItems.length === 0 ? (
              <div className="rounded-[16px] bg-[#FAF7FF] p-4 text-center text-[13px] font-bold text-[#5A467A]">
                No questions match this filter. Switch filter to "All" to view every question.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-6 sm:grid-cols-8 lg:grid-cols-6 gap-1.5 max-h-[320px] overflow-y-auto pr-0.5 py-0.5">
                  {visibleGridItems.map((item) => {
                    const isActive = currentItem?.number === item.number;
                    const isUnanswered = item.selectedOption === null;

                    let pillClass = '';
                    if (item.isCorrect) {
                      pillClass = 'bg-[#10B968] text-white';
                    } else if (isUnanswered || item.isFlagged) {
                      pillClass = 'bg-[#F59E0B] text-white';
                    } else {
                      pillClass = 'bg-[#E5484D] text-white';
                    }

                    if (isActive) {
                      pillClass += ' ring-3 ring-[#260559] scale-[1.06] font-black';
                    } else {
                      pillClass += ' opacity-90 hover:opacity-100';
                    }

                    return (
                      <button
                        key={item.number}
                        type="button"
                        onClick={() => selectQuestionNumber(item.number)}
                        aria-label={`Jump to Question ${item.number}`}
                        className={`h-10 rounded-[11px] text-[13px] font-extrabold tabular-nums flex items-center justify-center transition-all cursor-pointer ${pillClass}`}
                      >
                        {item.number}
                      </button>
                    );
                  })}
                </div>

                {filteredItems.length > 36 && (
                  <button
                    type="button"
                    onClick={() => setGridExpanded((prev) => !prev)}
                    className="mt-2.5 w-full py-2 rounded-[12px] bg-[#F4EFFC] hover:bg-[#EAE0FC] text-[#6C19E5] text-[12px] font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <span>
                      {gridExpanded
                        ? 'Collapse number grid'
                        : `Show all ${filteredItems.length} question numbers`}
                    </span>
                    {gridExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </button>
                )}
              </>
            )}

            {/* Color Legend */}
            <div className="mt-3.5 pt-3 border-t border-[#EFE8FA] grid grid-cols-3 gap-2 text-[11px] font-extrabold text-[#5A467A]">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#10B968] shrink-0" />
                <span>Correct</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#E5484D] shrink-0" />
                <span>Missed</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#F59E0B] shrink-0" />
                <span>Skipped/Flag</span>
              </div>
            </div>
          </aside>

          {/* RIGHT COLUMN (8 cols on desktop): STEP-BY-STEP WORKED SOLUTION CARD */}
          <section className="lg:col-span-8 space-y-4">
            {toastNotice && (
              <div className="px-4 py-2.5 rounded-full bg-[#2A085E] text-[#FFE51E] text-[12.5px] font-extrabold inline-flex items-center gap-2.5">
                <span>{toastNotice}</span>
                <button
                  type="button"
                  onClick={() => navigate('/mistakes?tab=saved')}
                  className="px-2.5 py-0.5 rounded-full bg-[#FFE51E] text-[#260559] text-[11px] font-extrabold cursor-pointer"
                >
                  Open Vault →
                </button>
              </div>
            )}

            {!currentItem ? (
              <div
                className="bg-white rounded-[24px] p-6 sm:p-8 text-center"
                style={{ boxShadow: '0 4px 0 #E2C700' }}
              >
                <h2 className="text-[20px] font-extrabold text-[#260559]">
                  No questions under this filter
                </h2>
                <p className="mt-1.5 text-[14px] font-semibold text-[#5A467A]">
                  Tap "All" in the filter bar to inspect every question in this session.
                </p>
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className="mt-4 px-5 py-2.5 rounded-[14px] bg-[#6C19E5] text-white font-extrabold text-[13.5px] cursor-pointer"
                >
                  Show All Questions
                </button>
              </div>
            ) : (
              <>
                {/* QUESTION + OPTIONS + VERDICT CARD */}
                <article
                  className="bg-white rounded-[26px] p-4 sm:p-6"
                  style={{ boxShadow: '0 4px 0 #E2C700' }}
                >
                  {/* Top Meta Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 mb-4 border-b border-[#EFE8FA]">
                    <div className="flex items-center flex-wrap gap-2">
                      <span
                        className="px-3 py-1 rounded-[10px] bg-[#2A085E] text-[#FFE51E] text-[13px] font-extrabold tabular-nums"
                        style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                      >
                        Question {currentItem.number} of {activeRecord.totalQuestions}
                      </span>
                      <span className="px-3 py-1 rounded-full bg-[#EFE6FF] text-[#6C19E5] text-[12px] font-extrabold">
                        {currentItem.subjectLabel}
                      </span>
                      <span className="px-3 py-1 rounded-full bg-[#F7F3FF] text-[#4A356E] text-[12px] font-bold">
                        {currentItem.topicLabel}
                      </span>
                      {currentItem.year && (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#FFF7D6] text-[#8A5A00] text-[11px] font-extrabold">
                          JAMB {currentItem.year}
                        </span>
                      )}
                    </div>

                    {/* Verdict Badge + Elapsed Seconds */}
                    <div className="flex items-center gap-2">
                      {typeof currentItem.elapsedSeconds === 'number' && (
                        <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[#5A467A] tabular-nums">
                          <Clock size={13} />
                          {currentItem.elapsedSeconds}s
                        </span>
                      )}
                      {currentItem.isCorrect ? (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#D8F8E8] text-[#065F46] text-[12px] font-extrabold">
                          <CheckCircle2 size={14} className="text-[#059669]" />
                          <span>Correct ({currentItem.selectedOption})</span>
                        </span>
                      ) : currentItem.selectedOption ? (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FEE2E2] text-[#991B1B] text-[12px] font-extrabold">
                          <XCircle size={14} className="text-[#DC2626]" />
                          <span>
                            Missed · Picked {currentItem.selectedOption} (Ans:{' '}
                            {currentItem.correctOption})
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FEF3C7] text-[#92400E] text-[12px] font-extrabold">
                          <Flag size={14} className="text-[#D97706]" />
                          <span>Unanswered (Ans: {currentItem.correctOption})</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Question Stem & Passage / Diagram */}
                  <div className="text-[20px] sm:text-[22.5px] lg:text-[24px] font-extrabold text-[#260559] leading-[1.45] mb-5 whitespace-pre-line">
                    <QuestionStemView
                      question={currentItem.question}
                      section={currentItem.section}
                      imageUrl={currentItem.imageUrl}
                      mediaType={currentItem.mediaType}
                      mediaPayload={currentItem.mediaPayload}
                      appearedYears={currentItem.appearedYears}
                      theme="light"
                    />
                  </div>

                  {/* 4 Options (A–D) with Clear Your Choice vs. Correct Option Comparison */}
                  <div className="space-y-2.5">
                    {OPTION_KEYS.map((letter) => {
                      const isCorrectOpt = letter === currentItem.correctOption;
                      const isSelectedOpt = letter === currentItem.selectedOption;

                      let rowClass =
                        'bg-[#F9F6FF] border-[#E8DDFB] text-[#260559]';
                      let letterBadgeClass =
                        'bg-white text-[#6C19E5] border border-[#DFCFFA]';

                      if (isCorrectOpt) {
                        rowClass =
                          'bg-[#ECFDF5] border-[#10B968] text-[#064E3B] ring-1 ring-[#10B968]';
                        letterBadgeClass = 'bg-[#10B968] text-white';
                      } else if (isSelectedOpt && !isCorrectOpt) {
                        rowClass =
                          'bg-[#FEF2F2] border-[#DC2626] text-[#7F1D1D] ring-1 ring-[#DC2626]';
                        letterBadgeClass = 'bg-[#DC2626] text-white';
                      }

                      return (
                        <div
                          key={letter}
                          className={`w-full rounded-[18px] border-[1.5px] px-3.5 sm:px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${rowClass}`}
                        >
                          <div className="flex items-start sm:items-center gap-3 min-w-0">
                            <span
                              className={`w-8.5 h-8.5 rounded-[11px] flex items-center justify-center font-extrabold text-[15px] shrink-0 ${letterBadgeClass}`}
                            >
                              {letter}
                            </span>
                            <div className="text-[16.5px] sm:text-[18px] font-bold leading-[1.4]">
                              <QuestionOptionText text={currentItem.options[letter]} />
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                            {isCorrectOpt && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#10B968] text-white text-[11px] font-extrabold uppercase tracking-wider">
                                <Check size={12} strokeWidth={3} />
                                <span>
                                  {isSelectedOpt ? 'Your Answer · Correct' : 'Correct Answer'}
                                </span>
                              </span>
                            )}
                            {isSelectedOpt && !isCorrectOpt && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E5484D] text-white text-[11px] font-extrabold uppercase tracking-wider">
                                <X size={12} strokeWidth={3} />
                                <span>Your Answer</span>
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </article>

                {/* BUILT-IN STEP-BY-STEP WORKED SOLUTION CARD */}
                <article
                  className="bg-white rounded-[26px] p-4 sm:p-6 space-y-4"
                  style={{ boxShadow: '0 4px 0 #E2C700' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EFE8FA]">
                    <div className="flex items-center gap-2">
                      <div className="w-9 h-9 rounded-[12px] bg-[#EFE6FF] text-[#6C19E5] flex items-center justify-center shrink-0">
                        <BookOpen size={18} />
                      </div>
                      <div>
                        <h2 className="text-[18.5px] sm:text-[21px] font-extrabold text-[#260559]">
                          Step-by-Step Worked Solution
                        </h2>
                        <p className="text-[13px] font-semibold text-[#5A467A]">
                          {pidginMode
                            ? 'Naija Pidgin Breakdown · Easy to grab fast'
                            : 'Standard JAMB Syllabus Derivation & Distractor Breakdown'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setPidginMode((prev) => !prev)}
                      className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-extrabold cursor-pointer transition-colors ${
                        pidginMode
                          ? 'bg-[#6C19E5] text-white'
                          : 'bg-[#F3EEFD] text-[#6C19E5] hover:bg-[#E6DAFC]'
                      }`}
                    >
                      {pidginMode ? 'Naija Pidgin: ON' : 'Switch to Naija Pidgin'}
                    </button>
                  </div>

                  {/* 1. Core Concept / Governing Rule */}
                  <div className="rounded-[18px] bg-[#F8F4FF] border border-[#E4D6FA] p-3.5 sm:p-4">
                    <div className="inline-flex items-center gap-1.5 text-[12px] font-extrabold uppercase tracking-wider text-[#6C19E5] mb-1.5">
                      <Lightbulb size={14} />
                      <span>
                        {pidginMode
                          ? '1. Main JAMB Rule & Concept'
                          : '1. Core JAMB Principle'}
                      </span>
                    </div>
                    <div className="text-[16px] sm:text-[17.5px] font-bold text-[#260559] leading-[1.6]">
                      <QuestionExplanationText
                        text={
                          pidginMode
                            ? currentItem.stepByStepBreakdown.pidginConceptPrinciple
                            : currentItem.stepByStepBreakdown.conceptPrinciple
                        }
                      />
                    </div>
                  </div>

                  {/* 2. Why Selected Choice Missed (If student missed or skipped) */}
                  {(pidginMode
                    ? currentItem.stepByStepBreakdown.pidginWhySelectedFailed
                    : currentItem.stepByStepBreakdown.whySelectedFailed) && (
                    <div className="rounded-[18px] bg-[#FEF2F2] border border-[#FECACA] p-3.5 sm:p-4">
                      <div className="inline-flex items-center gap-1.5 text-[12px] font-extrabold uppercase tracking-wider text-[#B91C1C] mb-1.5">
                        <Target size={14} />
                        <span>
                          {currentItem.selectedOption
                            ? `Why Option ${currentItem.selectedOption} Missed (JAMB Trap Analysis)`
                            : 'Unanswered Question Note'}
                        </span>
                      </div>
                      <div className="text-[16px] sm:text-[17px] font-bold text-[#7F1D1D] leading-[1.6]">
                        <QuestionExplanationText
                          text={
                            (pidginMode
                              ? currentItem.stepByStepBreakdown.pidginWhySelectedFailed
                              : currentItem.stepByStepBreakdown.whySelectedFailed) || ''
                          }
                        />
                      </div>
                    </div>
                  )}

                  {/* 3. Numbered Step-by-Step Working */}
                  <div className="space-y-2.5">
                    <div className="text-[13px] font-extrabold uppercase tracking-wider text-[#5A467A]">
                      {pidginMode
                        ? '2. Step-by-Step Working (How to Solve Am)'
                        : '2. Step-by-Step Working & Derivation'}
                    </div>
                    {(pidginMode
                      ? currentItem.stepByStepBreakdown.pidginSteps
                      : currentItem.stepByStepBreakdown.steps
                    ).map((stepText, idx) => (
                      <div
                        key={idx}
                        className="rounded-[16px] bg-[#FAF8FF] border border-[#EDE5FA] p-3.5 sm:p-4 flex items-start gap-3"
                      >
                        <span className="w-6.5 h-6.5 rounded-full bg-[#6C19E5] text-white text-[13px] font-extrabold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                          {idx + 1}
                        </span>
                        <div className="text-[16px] sm:text-[17.5px] font-semibold text-[#2E1359] leading-[1.6] min-w-0 flex-1">
                          <QuestionExplanationText text={stepText} />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Full Authoritative Explanation Summary */}
                  <div className="rounded-[18px] bg-[#ECFDF5] border border-[#A7F3D0] p-3.5 sm:p-4">
                    <div className="inline-flex items-center gap-1.5 text-[12px] font-extrabold uppercase tracking-wider text-[#047857] mb-1.5">
                      <CheckCircle2 size={14} />
                      <span>
                        {pidginMode
                          ? `Complete Worked Explanation (Answer: ${currentItem.correctOption})`
                          : `Complete Worked Solution (Verified Key: Option ${currentItem.correctOption})`}
                      </span>
                    </div>
                    <div className="text-[16px] sm:text-[17.5px] font-semibold text-[#064E3B] leading-[1.6]">
                      <QuestionExplanationText
                        text={
                          pidginMode
                            ? currentItem.explanationPidgin
                            : currentItem.explanationFull
                        }
                      />
                    </div>
                  </div>

                  {/* 4. Fast JAMB Exam Takeaway */}
                  <div className="rounded-[18px] bg-[#FFFBEB] border border-[#FDE68A] p-3.5 sm:p-4">
                    <div className="inline-flex items-center gap-1.5 text-[12px] font-extrabold uppercase tracking-wider text-[#B45309] mb-1.5">
                      <Sparkles size={14} />
                      <span>JAMB Exam Speed Takeaway</span>
                    </div>
                    <div className="text-[16px] sm:text-[17px] font-bold text-[#78350F] leading-[1.6]">
                      <QuestionExplanationText
                        text={
                          pidginMode
                            ? currentItem.stepByStepBreakdown.pidginExamTip
                            : currentItem.stepByStepBreakdown.examTip
                        }
                      />
                    </div>
                  </div>

                  {/* Optional Live SABI AI Deep Diagnosis Box */}
                  {activeDiagnosisEntry?.error && (
                    <div className="rounded-[14px] bg-[#FAF7FF] border border-[#E6D9FC] px-3.5 py-2.5 text-[14px] font-bold text-[#5A467A]">
                      {activeDiagnosisEntry.error}
                    </div>
                  )}

                  {activeDiagnosisEntry?.data && (
                    <div className="rounded-[18px] bg-[#F5F0FF] border-[1.5px] border-[#6C19E5]/30 p-4 space-y-2.5">
                      <div className="inline-flex items-center gap-1.5 text-[12.5px] font-extrabold uppercase tracking-wider text-[#6C19E5]">
                        <Sparkles size={14} />
                        <span>Live SABI AI Tutor Deep Breakdown</span>
                      </div>
                      <AiRichText
                        text={activeDiagnosisEntry.data.diagnosis}
                        className="text-[16.5px] sm:text-[18px] font-extrabold text-[#260559]"
                      />
                      {activeDiagnosisEntry.data.whySelectedFailed && (
                        <div className="rounded-[12px] bg-[#FEF2F2] px-3.5 py-2.5 text-[16px] sm:text-[17px] font-semibold text-[#991B1B]">
                          <AiRichText
                            text={`**Distractor Analysis:** ${activeDiagnosisEntry.data.whySelectedFailed}`}
                            className="text-[16px] sm:text-[17px] font-semibold text-[#991B1B]"
                          />
                        </div>
                      )}
                      <AiRichText
                        text={activeDiagnosisEntry.data.stepByStep}
                        className="space-y-1.5 text-[16.5px] sm:text-[18px] font-semibold text-[#2E1359]"
                      />
                    </div>
                  )}

                  {/* Action Buttons Bar */}
                  <div className="pt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={activeDiagnosisEntry?.loading}
                      onClick={() => void handleRequestLiveAiDiagnosis(currentItem)}
                      className="px-3.5 py-2 rounded-[12px] bg-[#6C19E5] hover:brightness-105 disabled:opacity-60 text-white text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                      style={{ boxShadow: '0 3px 0 #46099E' }}
                    >
                      <Sparkles size={14} />
                      <span>
                        {activeDiagnosisEntry?.loading
                          ? 'SABI AI Analyzing...'
                          : !currentItem.isCorrect && currentItem.selectedOption
                          ? `Deep AI Breakdown (Why ${currentItem.selectedOption} Failed)`
                          : 'Deep SABI AI Tutor Breakdown'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleAskSabiChat(currentItem)}
                      className="px-3.5 py-2 rounded-[12px] bg-[#2A085E] text-[#FFE51E] text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <MessageCircle size={14} />
                      <span>Ask SABI AI Chat</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePracticeTopicNow(currentItem)}
                      className="px-3.5 py-2 rounded-[12px] bg-[#FFE824] text-[#260559] text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Target size={14} />
                      <span>Drill {currentItem.topicLabel}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleVaultSnapshot(currentItem)}
                      className={`px-3.5 py-2 rounded-[12px] text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                        isQuestionSaved(currentItem.questionId)
                          ? 'bg-[#2A085E] text-[#FFE51E]'
                          : 'bg-[#F4EFFC] text-[#260559] hover:bg-[#E7DCFA]'
                      }`}
                    >
                      <Bookmark
                        size={14}
                        className={
                          isQuestionSaved(currentItem.questionId) ? 'fill-[#FFE51E]' : ''
                        }
                      />
                      <span>
                        {isQuestionSaved(currentItem.questionId)
                          ? 'Saved in Vault'
                          : 'Save to Vault'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShareItem(currentItem)}
                      className="px-3.5 py-2 rounded-[12px] bg-[#EFE6FF] text-[#6C19E5] text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Share2 size={14} />
                      <span>Share</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setReportTarget({
                          id: currentItem.questionId,
                          subjectLabel: currentItem.subjectLabel,
                        })
                      }
                      className="px-3.5 py-2 rounded-[12px] bg-[#FEF2F2] text-[#B91C1C] text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Flag size={14} />
                      <span>Report</span>
                    </button>
                  </div>
                </article>

                {/* BOTTOM PREVIOUS / NEXT QUESTION NAVIGATION BAR */}
                <div className="grid grid-cols-3 gap-2.5 items-center">
                  <button
                    type="button"
                    disabled={currentFilteredIndex <= 0}
                    onClick={handlePrevQuestion}
                    className="py-3.5 px-4 rounded-[18px] bg-white disabled:opacity-45 text-[#260559] font-extrabold text-[14px] sm:text-[15px] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                    style={{ boxShadow: '0 4px 0 #E2C700' }}
                  >
                    <ArrowLeft size={17} strokeWidth={2.7} />
                    <span>Prev Question</span>
                  </button>

                  <div
                    className="py-3 px-3 rounded-[18px] bg-[#2A085E] text-center text-white"
                    style={{ boxShadow: '0 4px 0 #170338' }}
                  >
                    <div className="text-[13px] sm:text-[14px] font-extrabold text-[#FFE51E] tabular-nums">
                      Q{currentItem.number} of {activeRecord.totalQuestions}
                    </div>
                    <div className="text-[11px] font-bold text-[#D9C7FA] truncate">
                      {currentItem.subjectLabel}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={
                      currentFilteredIndex < 0 ||
                      currentFilteredIndex >= filteredItems.length - 1
                    }
                    onClick={handleNextQuestion}
                    className="py-3.5 px-4 rounded-[18px] bg-[#6C19E5] hover:brightness-105 disabled:opacity-45 text-white font-extrabold text-[14px] sm:text-[15px] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                    style={{ boxShadow: '0 4px 0 #46099E' }}
                  >
                    <span>Next Question</span>
                    <ArrowRight size={17} strokeWidth={2.7} />
                  </button>
                </div>
              </>
            )}
          </section>
        </div>

        {shareItem && (
          <QuestionShareSheet
            open={Boolean(shareItem)}
            onClose={() => setShareItem(null)}
            question={{
              id: shareItem.questionId,
              subjectCanonical: shareItem.subjectCanonical,
              subjectLabel: shareItem.subjectLabel,
              topicLabel: shareItem.topicLabel,
              year: shareItem.year,
              section: shareItem.section,
              imageUrl: shareItem.imageUrl,
              mediaType: shareItem.mediaType,
              mediaPayload: shareItem.mediaPayload,
              appearedYears: shareItem.appearedYears,
              question: shareItem.question,
              options: shareItem.options,
              answer: shareItem.correctOption,
              explanationShort: shareItem.explanationShort,
              explanationFull: shareItem.explanationFull,
              explanationPidgin: shareItem.explanationPidgin,
            }}
            mode={
              activeRecord.mode === 'cbt'
                ? 'cbt'
                : activeRecord.mode === 'custom'
                ? 'custom'
                : activeRecord.mode === 'blitz'
                ? 'blitz'
                : 'smart'
            }
            wasAnswered={shareItem.selectedOption !== null}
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
              setToastNotice(res.message);
              window.setTimeout(() => setToastNotice(null), 2600);
            }}
          />
        )}
      </main>
    </SabiAppChrome>
  );
}
