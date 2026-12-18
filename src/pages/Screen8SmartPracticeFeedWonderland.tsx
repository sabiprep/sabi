import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Flag,
  Flame,
  Lightbulb,
  MessageCircle,
  Share2,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import confetti from 'canvas-confetti';
import { preloadQuestionBankSubjects } from '../data/clientQuestionBank';
import { getWonderlandDashboardState } from '../utils/wonderlandStudentState';
import {
  recordSessionTopicCooldownsIfEligible,
  recordTopicPracticeCooldown,
} from '../utils/dailyFailurePlan';
import {
  buildSmartPracticeBatchSlots,
  buildSmartPracticeDeck,
  buildSmartPracticeResult,
  buildSmartPracticeSessionSignature,
  clearActiveSmartPracticeSession,
  clearAiPreparedSmartPracticeDirectory,
  flushActiveSmartPracticeSession,
  getComboState,
  loadActiveSmartPracticeSession,
  mergeLiveQuestionsIntoDeck,
  normalizePracticeFeedQuestion,
  normalizeTopicDrillCount,
  peekAiPreparedSmartPracticeDirectory,
  resolveActivityDrivenScope,
  resolveSmartPracticeNavBounds,
  sanitizeReturnToRoute,
  saveActiveSmartPracticeSession,
  saveSmartPracticeResult,
  type PracticeAnswerRecord,
  type PracticeDeckMode,
  type PracticeFeedQuestion,
  type PracticeScope,
  type SmartPracticePace,
  type TopicDrillQuestionCount,
} from '../utils/smartPracticeSession';
import { recordSmartPracticeSolutions } from '../utils/sessionSolutionsStore';
import {
  fetchLiveQuestionFeed,
  flushOfflineActivityQueue,
} from '../utils/activitySyncEngine';
import { syncGamificationSnapshot } from '../utils/progressInsightsEngine';
import {
  hydrateSavedSnapshotsFromServer,
  loadSavedQuestionSnapshots,
  normalizeCanonicalQuestionId,
  toggleQuestionSnapshot,
  type QuestionSnapshotRecord,
} from '../utils/questionSnapshotStore';
import { QuestionShareSheet } from '../components/common/QuestionShareSheet';
import { ReportQuestionModal } from '../components/common/ReportQuestionModal';
import {
  QuestionExplanationText,
  QuestionOptionText,
  QuestionStemView,
} from '../components/common/QuestionContentRenderer';
import { AiRichText } from '../components/common/AiRichText';
import {
  requestAnswerDiagnosis,
  requestLiveAiDrill,
  requestSocraticHint,
  requestTopicDrillBatch,
  type AnswerDiagnosisResponse,
  type AssistantQuestionHandoff,
  type SocraticHintResponse,
} from '../utils/sabiAiTutorClient';
import {
  buildAiTuneDirective,
  loadPracticeAiConfig,
} from '../utils/sabiAiPracticeConfig';
import {
  adaptUpcomingQueue,
  getAdaptiveQuestionBadge,
  getRecentSeenQuestionIds,
  getSeenQuestionMemory,
  recordSeenQuestion,
  resolveAdaptiveTargetTier,
  type AdaptiveTwinTier,
} from '../utils/adaptiveTwinEngine';
import { recordMistakeInVault } from '../utils/cbtAndCustomEngine';
import { getRealUserProgress, recordStudyActivity } from '../utils/userProgressStore';
import { useActiveStudyTimer } from '../utils/studyTimeTracker';
import { sound } from '../utils/soundEffects';
import { registerHardwareBackGuard } from '../utils/capacitorBridge';

const OPTIONS: ('A' | 'B' | 'C' | 'D')[] = ['A', 'B', 'C', 'D'];
const CHECKPOINT_INTERVAL = 10;
const TOPIC_DRILL_COUNTS: TopicDrillQuestionCount[] = [15, 20, 30];

/**
 * SCREEN 8 (`/practice/session`): SMART PRACTICE FEED (BLITZ & GUIDED) + CHECKPOINT
 * Implements Uploaded Screens:
 *  - `03 · Smart Practice — Blitz feed (tap an answer, then swipe)`
 *  - `04 · Blitz — Correct answer (x3 combo + "You have..." toast)`
 *  - `05 · Blitz — Checkpoint (keep going or finish)`
 * Full-bleed edge-to-edge on mobile/Android APK, spacious responsive arena on desktop WebApp.
 * Strictly NO countdown timer and NO speed reward (per SABI Master Spec).
 */
export function Screen8SmartPracticeFeedWonderland() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const student = useMemo(() => getWonderlandDashboardState(), []);
  const [aiConfigRev, setAiConfigRev] = useState(0);
  useEffect(() => {
    const onConfigUpdated = () => setAiConfigRev((r) => r + 1);
    window.addEventListener('sabi-ai-config-updated', onConfigUpdated);
    return () => window.removeEventListener('sabi-ai-config-updated', onConfigUpdated);
  }, []);

  const aiConfig = useMemo(
    () => loadPracticeAiConfig(student.subjects.map((s) => s.canonicalName)),
    [student.subjects, aiConfigRev]
  );
  const aiDirective = useMemo(() => buildAiTuneDirective(aiConfig), [aiConfig]);

  // Blitz mode is temporarily disabled while being redesigned; all sessions run as Smart Practice ('guided')
  const pace: SmartPracticePace = 'guided' as SmartPracticePace;
  const rawExplicitScope = searchParams.get('scope');
  const deckMode: PracticeDeckMode =
    searchParams.get('mode') === 'daily-failure' ? 'daily-failure' : 'standard';
  const focusSubject =
    searchParams.get('focus') ||
    student.recommendedSubjectCanonical ||
    student.subjects[student.subjects.length - 1]?.canonicalName ||
    'Chemistry';
  const requestedTopic = searchParams.get('topic')?.trim() || undefined;
  const explicitTopicLock = searchParams.get('topicLock');
  const isTopicLocked = Boolean(
    requestedTopic &&
      (explicitTopicLock === '1' ||
        explicitTopicLock === 'true' ||
        (explicitTopicLock !== '0' &&
          explicitTopicLock !== 'false' &&
          rawExplicitScope !== 'merged'))
  );
  const rawRequestedTier = searchParams.get('tier');
  const requestedTier: AdaptiveTwinTier | undefined =
    rawRequestedTier === 'twin1' ||
    rawRequestedTier === 'twin2' ||
    rawRequestedTier === 'twin3'
      ? rawRequestedTier
      : undefined;

  const focusShortLabel =
    student.subjects.find(
      (s) => s.canonicalName.toLowerCase() === focusSubject.toLowerCase()
    )?.displayLabel || focusSubject;

  const chosenSubjects = useMemo(
    () => student.subjects.map((s) => s.canonicalName),
    [student.subjects]
  );

  const parsedSubjectsParam = useMemo(() => {
    const rawSubjectsParam = searchParams.get('subjects');
    if (!rawSubjectsParam) return [];
    return Array.from(
      new Set(
        rawSubjectsParam
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
  }, [searchParams]);

  const scope: PracticeScope = resolveActivityDrivenScope({
    explicitScope: rawExplicitScope,
    topic: requestedTopic,
    topicLock: isTopicLocked,
    mode: deckMode,
    selectedSubjectsCount:
      parsedSubjectsParam.length > 0 ? parsedSubjectsParam.length : undefined,
  });

  const selectedSessionSubjects = useMemo(() => {
    if (scope === 'single' || isTopicLocked) {
      return [focusSubject];
    }
    if (parsedSubjectsParam.length > 0) {
      return parsedSubjectsParam;
    }
    return chosenSubjects;
  }, [chosenSubjects, focusSubject, isTopicLocked, parsedSubjectsParam, scope]);

  const chosenSubjectsKey = selectedSessionSubjects.join('|');
  const rawReturnTo = searchParams.get('returnTo');
  const returnTo = useMemo(
    () => (rawReturnTo ? sanitizeReturnToRoute(rawReturnTo, '') : ''),
    [rawReturnTo]
  );

  const effectiveScope: PracticeScope =
    selectedSessionSubjects.length === 1 ? 'single' : scope;

  const countParam = searchParams.get('count');
  const [topicDrillCount, setTopicDrillCount] = useState<TopicDrillQuestionCount>(() =>
    normalizeTopicDrillCount(countParam, 15)
  );

  useEffect(() => {
    if (countParam) {
      setTopicDrillCount(normalizeTopicDrillCount(countParam, 15));
    }
  }, [countParam]);

  const sessionTargetCount = isTopicLocked ? topicDrillCount : CHECKPOINT_INTERVAL;

  const freshRequested = searchParams.get('fresh') === '1';
  const sessionSignature = useMemo(
    () =>
      buildSmartPracticeSessionSignature({
        scope: effectiveScope,
        mode: deckMode,
        focusSubject,
        preferredTopic: requestedTopic,
        topicLock: isTopicLocked,
        targetQuestionCount: isTopicLocked ? topicDrillCount : undefined,
        selectedSubjects: selectedSessionSubjects,
      }),
    [
      deckMode,
      effectiveScope,
      focusSubject,
      isTopicLocked,
      requestedTopic,
      selectedSessionSubjects,
      topicDrillCount,
    ]
  );

  const initialRestoredSession = useMemo(() => {
    if (freshRequested) {
      clearActiveSmartPracticeSession();
      return null;
    }
    return loadActiveSmartPracticeSession(sessionSignature);
    // Only evaluate initial snapshot on mount or signature change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionSignature]);

  useEffect(() => {
    if (!freshRequested) return;
    const cleaned = new URLSearchParams(searchParams);
    cleaned.delete('fresh');
    setSearchParams(cleaned, { replace: true });
  }, [freshRequested, searchParams, setSearchParams]);

  const restoredSessionRef = useRef<boolean>(Boolean(initialRestoredSession));
  const sessionCompletedRef = useRef<boolean>(false);
  const recordsRef = useRef<PracticeAnswerRecord[]>([]);
  const lastSignatureRef = useRef<string>(sessionSignature);
  const topicBatchRequestedKeyRef = useRef<string>('');
  const [topicBatchLoading, setTopicBatchLoading] = useState(false);

  // Keep volatile references outside hydration useEffect deps so URL cleanup (`fresh=1`) never cancels in-flight fetches
  const aiConfigRef = useRef(aiConfig);
  aiConfigRef.current = aiConfig;
  const aiDirectiveRef = useRef(aiDirective);
  aiDirectiveRef.current = aiDirective;
  const chosenSubjectsRef = useRef(chosenSubjects);
  chosenSubjectsRef.current = chosenSubjects;
  const selectedSessionSubjectsRef = useRef(selectedSessionSubjects);
  selectedSessionSubjectsRef.current = selectedSessionSubjects;
  const freshRequestedRef = useRef(freshRequested);
  freshRequestedRef.current = freshRequested;

  const peekedAiPreparedRef = useRef<PracticeFeedQuestion[] | null>(
    !initialRestoredSession?.deck?.length
      ? peekAiPreparedSmartPracticeDirectory(focusSubject, requestedTopic)
      : null
  );
  const aiPreparedPrefixCountRef = useRef<number>(
    peekedAiPreparedRef.current?.length ?? 0
  );

  const [adaptiveTier, setAdaptiveTier] = useState<AdaptiveTwinTier>(
    () =>
      initialRestoredSession?.adaptiveTier ||
      resolveAdaptiveTargetTier({
        subjectCanonical: focusSubject,
        topicLabel: requestedTopic,
        currentTier: requestedTier,
        difficultyPosture: aiConfig.difficultyPosture,
      }).targetTier
  );
  const adaptiveTierRef = useRef<AdaptiveTwinTier>(adaptiveTier);
  adaptiveTierRef.current = adaptiveTier;

  const [deck, setDeck] = useState<PracticeFeedQuestion[]>(() => {
    if (initialRestoredSession?.deck?.length) {
      return initialRestoredSession.deck;
    }
    return buildSmartPracticeDeck(focusSubject, chosenSubjects, {
      scope: effectiveScope,
      mode: deckMode,
      preferredTopic: requestedTopic,
      topicLock: isTopicLocked,
      questionTarget: isTopicLocked ? topicDrillCount : 40,
      selectedSubjects: selectedSessionSubjects,
      aiConfig,
      preservePreparedDirectory: true,
      targetTier: resolveAdaptiveTargetTier({
        subjectCanonical: focusSubject,
        topicLabel: requestedTopic,
        currentTier: requestedTier,
        difficultyPosture: aiConfig.difficultyPosture,
      }).targetTier,
    });
  });

  const [sessionStartMs, setSessionStartMs] = useState<number>(
    () => initialRestoredSession?.sessionStartMs ?? Date.now()
  );
  const [questionStartMs, setQuestionStartMs] = useState<number>(() => Date.now());
  const [currentIndex, setCurrentIndex] = useState<number>(
    () => initialRestoredSession?.currentIndex ?? 0
  );
  const currentIndexRef = useRef(0);
  currentIndexRef.current = currentIndex;

  const [frontierIndex, setFrontierIndex] = useState<number>(
    () => initialRestoredSession?.frontierIndex ?? 0
  );
  const frontierIndexRef = useRef(0);
  frontierIndexRef.current = frontierIndex;

  const [records, setRecords] = useState<PracticeAnswerRecord[]>(
    () => initialRestoredSession?.records ?? []
  );
  const recordsCountRef = useRef(0);
  recordsCountRef.current = records.length;

  useEffect(() => {
    const signatureChanged = lastSignatureRef.current !== sessionSignature;
    lastSignatureRef.current = sessionSignature;

    const currentAiConfig = aiConfigRef.current;
    const currentAiDirective = aiDirectiveRef.current;
    const currentChosenSubjects = chosenSubjectsRef.current;
    const currentSelectedSubjects = selectedSessionSubjectsRef.current;

    const initialTier = resolveAdaptiveTargetTier({
      subjectCanonical: focusSubject,
      topicLabel: requestedTopic,
      currentTier: requestedTier,
      difficultyPosture: currentAiConfig.difficultyPosture,
    }).targetTier;

    const deckGuard = {
      scope: effectiveScope,
      focusSubject,
      topicLock: isTopicLocked,
      preferredTopic: requestedTopic,
      allowedSubjects: currentSelectedSubjects,
    };

    if (signatureChanged) {
      const candidateRestored = freshRequestedRef.current
        ? null
        : loadActiveSmartPracticeSession(sessionSignature);
      if (candidateRestored) {
        restoredSessionRef.current = true;
        aiPreparedPrefixCountRef.current = 0;
        setDeck(candidateRestored.deck);
        setRecords(candidateRestored.records);
        setCurrentIndex(candidateRestored.currentIndex);
        setFrontierIndex(candidateRestored.frontierIndex);
        setCurrentStreak(candidateRestored.currentStreak);
        setBestStreak(candidateRestored.bestStreak);
        setSessionXp(candidateRestored.sessionXp);
        setAdaptiveTier(candidateRestored.adaptiveTier);
        adaptiveTierRef.current = candidateRestored.adaptiveTier;
      } else {
        restoredSessionRef.current = false;
        const peeked = peekAiPreparedSmartPracticeDirectory(focusSubject, requestedTopic);
        aiPreparedPrefixCountRef.current = peeked?.length ?? 0;
        setAdaptiveTier(initialTier);
        adaptiveTierRef.current = initialTier;
        setRecords([]);
        setCurrentIndex(0);
        setFrontierIndex(0);
        setCurrentStreak(0);
        setBestStreak(0);
        setSessionXp(0);
        setSessionStartMs(Date.now());
        setDeck(
          buildSmartPracticeDeck(focusSubject, currentChosenSubjects, {
            scope: effectiveScope,
            mode: deckMode,
            preferredTopic: requestedTopic,
            topicLock: isTopicLocked,
            questionTarget: isTopicLocked ? topicDrillCount : 40,
            selectedSubjects: currentSelectedSubjects,
            aiConfig: currentAiConfig,
            preservePreparedDirectory: true,
            targetTier: initialTier,
          })
        );
      }
    } else if (
      !restoredSessionRef.current &&
      recordsCountRef.current === 0 &&
      currentIndexRef.current === 0 &&
      aiPreparedPrefixCountRef.current === 0
    ) {
      setAdaptiveTier(initialTier);
      adaptiveTierRef.current = initialTier;
      setDeck((prev) =>
        prev.length > 0
          ? prev
          : buildSmartPracticeDeck(focusSubject, currentChosenSubjects, {
              scope: effectiveScope,
              mode: deckMode,
              preferredTopic: requestedTopic,
              topicLock: isTopicLocked,
              questionTarget: isTopicLocked ? topicDrillCount : 40,
              selectedSubjects: currentSelectedSubjects,
              aiConfig: currentAiConfig,
              preservePreparedDirectory: true,
              targetTier: initialTier,
            })
      );
    }

    let active = true;
    const subjectsToHydrate =
      effectiveScope === 'single' ? [focusSubject] : currentSelectedSubjects;

    const topUpTopicWithAiIfNeeded = async (
      currentCount: number,
      currentPool: PracticeFeedQuestion[]
    ) => {
      if (!active || !isTopicLocked || !requestedTopic) return;
      if (currentCount >= topicDrillCount) return;
      const batchKey = `${sessionSignature}::${topicDrillCount}`;
      if (topicBatchRequestedKeyRef.current === batchKey) return;
      topicBatchRequestedKeyRef.current = batchKey;
      setTopicBatchLoading(true);
      try {
        const res = await requestTopicDrillBatch({
          mode: 'smart',
          subject: focusSubject,
          topic: requestedTopic,
          count: topicDrillCount,
          targetTier: adaptiveTierRef.current,
          excludeIds: currentPool.map((q) => q.id),
          excludeQuestions: currentPool.slice(0, 20).map((q) => q.question),
          language:
            aiConfigRef.current.explanationStyle === 'pidgin_friendly' ? 'pidgin' : 'english',
          aiTune: currentAiDirective,
        });
        if (!active || !res.ok || !res.data?.questions?.length) return;
        const converted: PracticeFeedQuestion[] = res.data.questions.map((q) =>
          normalizePracticeFeedQuestion({
            id: q.id,
            subjectCanonical: focusSubject,
            subjectLabel: focusShortLabel,
            topicLabel: requestedTopic,
            year: q.year,
            section: q.section || null,
            mediaType: q.mediaType || 'none',
            mediaPayload: q.mediaPayload || null,
            question: q.question,
            options: q.options,
            answer: q.answer,
            explanationShort: q.explanationShort || q.explanation,
            explanationFull: q.explanationFull || q.explanation,
            explanationPidgin: q.explanationPidgin || q.explanation,
            difficulty: q.difficulty,
            variant: q.variant,
            parentQuestionId: q.parentId || null,
          })
        );
        const lockFrontier = Math.max(
          currentIndexRef.current,
          frontierIndexRef.current,
          aiPreparedPrefixCountRef.current > 0 ? aiPreparedPrefixCountRef.current - 1 : 0
        );
        setDeck((prev) =>
          mergeLiveQuestionsIntoDeck(
            prev,
            converted,
            prev.length === 0 ? -1 : lockFrontier,
            adaptiveTierRef.current,
            deckGuard
          )
        );
      } finally {
        if (active) setTopicBatchLoading(false);
      }
    };

    void preloadQuestionBankSubjects(subjectsToHydrate).then(() => {
      if (!active) return;
      const hydratedDeck = buildSmartPracticeDeck(focusSubject, currentChosenSubjects, {
        scope: effectiveScope,
        mode: deckMode,
        preferredTopic: requestedTopic,
        topicLock: isTopicLocked,
        questionTarget: isTopicLocked ? topicDrillCount : 40,
        selectedSubjects: currentSelectedSubjects,
        aiConfig: aiConfigRef.current,
        preservePreparedDirectory: true,
        targetTier: adaptiveTierRef.current,
      });
      clearAiPreparedSmartPracticeDirectory();

      const hasAiPreparedPrefix = aiPreparedPrefixCountRef.current > 0;
      const lockFrontier = Math.max(
        currentIndexRef.current,
        frontierIndexRef.current,
        hasAiPreparedPrefix ? aiPreparedPrefixCountRef.current - 1 : 0
      );
      if (
        !hasAiPreparedPrefix &&
        !restoredSessionRef.current &&
        recordsCountRef.current === 0 &&
        lockFrontier === 0
      ) {
        setDeck(hydratedDeck);
      } else {
        setDeck((prev) =>
          mergeLiveQuestionsIntoDeck(
            prev,
            hydratedDeck,
            prev.length === 0 ? -1 : lockFrontier,
            adaptiveTierRef.current,
            deckGuard
          )
        );
      }

      void fetchLiveQuestionFeed({
        subjects: currentSelectedSubjects,
        focusSubject,
        scope: effectiveScope,
        limit: isTopicLocked ? Math.max(30, topicDrillCount) : 40,
        pool: 'twin',
        targetTier: initialTier,
        topic: requestedTopic,
        topicLock: isTopicLocked,
        excludeIds: getRecentSeenQuestionIds(80),
      }).then((res) => {
        if (!active) return;
        const effectiveTier = res.adaptiveMeta?.targetTier || initialTier;
        if (!requestedTier && res.adaptiveMeta?.targetTier) {
          setAdaptiveTier(effectiveTier);
          adaptiveTierRef.current = effectiveTier;
        }
        const liveQuestions = (res.questions || []).map((q) =>
          normalizePracticeFeedQuestion(q)
        );
        let combinedLength = hydratedDeck.length;
        if (liveQuestions.length > 0) {
          const curFrontier = Math.max(
            currentIndexRef.current,
            frontierIndexRef.current,
            aiPreparedPrefixCountRef.current > 0 ? aiPreparedPrefixCountRef.current - 1 : 0
          );
          setDeck((prev) => {
            const merged = mergeLiveQuestionsIntoDeck(
              prev,
              liveQuestions,
              prev.length === 0 ? -1 : curFrontier,
              effectiveTier,
              deckGuard
            );
            combinedLength = merged.length;
            return merged;
          });
          combinedLength = Math.max(
            combinedLength,
            hydratedDeck.length + liveQuestions.length,
            aiPreparedPrefixCountRef.current
          );
        }
        if (isTopicLocked && requestedTopic && combinedLength < topicDrillCount) {
          void topUpTopicWithAiIfNeeded(combinedLength, [...hydratedDeck, ...liveQuestions]);
        }
      });
    });

    return () => {
      active = false;
    };
  }, [
    chosenSubjectsKey,
    deckMode,
    effectiveScope,
    focusShortLabel,
    focusSubject,
    isTopicLocked,
    requestedTier,
    requestedTopic,
    sessionSignature,
    topicDrillCount,
  ]);
  const [currentStreak, setCurrentStreak] = useState(
    () => initialRestoredSession?.currentStreak ?? 0
  );
  const [bestStreak, setBestStreak] = useState(
    () => initialRestoredSession?.bestStreak ?? 0
  );
  const [sessionXp, setSessionXp] = useState(
    () => initialRestoredSession?.sessionXp ?? 0
  );
  const [comboUpBanner, setComboUpBanner] = useState<number | null>(null);
  const [showCheckpoint, setShowCheckpoint] = useState(false);

  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [usePidgin, setUsePidgin] = useState(
    () => initialRestoredSession?.usePidgin ?? aiConfig.explanationStyle === 'pidgin_friendly'
  );

  // Side rail states (Save Snapshot / Report / Share Snapshot Sheet)
  const [savedSnapshots, setSavedSnapshots] = useState<QuestionSnapshotRecord[]>(() =>
    loadSavedQuestionSnapshots()
  );
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [actionToast, setActionToast] = useState<{
    message: string;
    showVaultLink?: boolean;
  } | null>(null);

  // Stage 5 & 7: Per-question cached Socratic Hint & Wrong-Option AI Diagnosis state
  const [hintLoading, setHintLoading] = useState(false);
  const [hintsByQuestionId, setHintsByQuestionId] = useState<
    Record<string, SocraticHintResponse>
  >(() => (initialRestoredSession?.hintsByQuestionId as Record<string, SocraticHintResponse>) ?? {});
  const [hintError, setHintError] = useState<string | null>(null);
  const [diagnosisLoading, setDiagnosisLoading] = useState(false);
  const [diagnosesByQuestionId, setDiagnosesByQuestionId] = useState<
    Record<string, AnswerDiagnosisResponse>
  >(
    () =>
      (initialRestoredSession?.diagnosesByQuestionId as Record<string, AnswerDiagnosisResponse>) ??
      {}
  );
  const [diagnosisError, setDiagnosisError] = useState<string | null>(null);

  // Persist active Smart Practice session across refreshes, Ask SABI Chat visits, and app resumes
  useEffect(() => {
    if (sessionCompletedRef.current || !deck.length) return;
    saveActiveSmartPracticeSession({
      version: 1,
      sessionSignature,
      pace,
      scope: effectiveScope,
      mode: deckMode,
      focusSubject,
      preferredTopic: requestedTopic,
      topicLock: isTopicLocked,
      targetQuestionCount: isTopicLocked ? topicDrillCount : undefined,
      selectedSubjects: selectedSessionSubjects,
      sessionStartMs,
      currentIndex,
      frontierIndex,
      deck,
      records,
      hintsByQuestionId,
      diagnosesByQuestionId,
      currentStreak,
      bestStreak,
      sessionXp,
      adaptiveTier,
      usePidgin,
      updatedAt: Date.now(),
    });
  }, [
    adaptiveTier,
    bestStreak,
    currentIndex,
    currentStreak,
    deck,
    deckMode,
    diagnosesByQuestionId,
    effectiveScope,
    focusSubject,
    frontierIndex,
    hintsByQuestionId,
    isTopicLocked,
    pace,
    records,
    requestedTopic,
    selectedSessionSubjects,
    sessionSignature,
    sessionStartMs,
    sessionXp,
    topicDrillCount,
    usePidgin,
  ]);

  useEffect(() => {
    recordsRef.current = records;
  }, [records]);

  useEffect(() => {
    return () => {
      if (!sessionCompletedRef.current) {
        recordSessionTopicCooldownsIfEligible(recordsRef.current);
        flushActiveSmartPracticeSession();
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    void hydrateSavedSnapshotsFromServer().then((res) => {
      if (active) setSavedSnapshots(res.snapshots);
    });
    return () => {
      active = false;
    };
  }, []);

  const currentQuestion = deck.length > 0 ? deck[currentIndex % deck.length] : null;
  const currentRecord = useMemo(() => {
    if (!currentQuestion) return null;
    const indexed = records[currentIndex];
    if (indexed && indexed.questionId === currentQuestion.id) {
      return indexed;
    }
    return records.find((r) => r.questionId === currentQuestion.id) || null;
  }, [currentIndex, currentQuestion, records]);
  const selectedOption = currentRecord?.selectedOption ?? null;
  const activeHint = currentQuestion ? (hintsByQuestionId[currentQuestion.id] ?? null) : null;
  const activeDiagnosis = currentQuestion
    ? (diagnosesByQuestionId[currentQuestion.id] ?? null)
    : null;
  const isAnswered = selectedOption !== null;
  const isCorrect = Boolean(currentQuestion && isAnswered && selectedOption === currentQuestion.answer);
  const isReviewingPrevious = currentIndex < frontierIndex;
  const effectiveTargetCount =
    !topicBatchLoading && deck.length > 0
      ? Math.min(sessionTargetCount, Math.max(deck.length, records.length))
      : sessionTargetCount;

  const navBounds = useMemo(
    () =>
      resolveSmartPracticeNavBounds({
        currentIndex,
        frontierIndex,
        totalQuestions: deck.length,
        answeredCount: records.length,
        isCurrentAnswered: isAnswered,
        checkpointInterval: effectiveTargetCount,
        isLoadingMoreQuestions: topicBatchLoading,
      }),
    [
      currentIndex,
      deck.length,
      effectiveTargetCount,
      frontierIndex,
      isAnswered,
      records.length,
      topicBatchLoading,
    ]
  );
  const combo = getComboState(currentStreak);

  useActiveStudyTimer(
    'smart',
    Boolean(currentQuestion) && !showCheckpoint && !showExitConfirm && !sessionCompletedRef.current
  );

  // Sync native Android StatusBar color: Midnight Purple on feed, SABI Yellow on Checkpoint
  useEffect(() => {
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
      if (showCheckpoint) {
        StatusBar.setBackgroundColor({ color: '#FFE824' }).catch(() => {});
        StatusBar.setStyle({ style: Style.Light }).catch(() => {});
      } else {
        StatusBar.setBackgroundColor({ color: '#1E0342' }).catch(() => {});
        StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
      }
    }
  }, [showCheckpoint]);

  // Android hardware back-button protection during live Smart Practice
  useEffect(() => {
    return registerHardwareBackGuard(() => {
      if (shareSheetOpen) {
        setShareSheetOpen(false);
        return true;
      }
      if (reportModalOpen) {
        setReportModalOpen(false);
        return true;
      }
      if (showCheckpoint) {
        setShowCheckpoint(false);
        return true;
      }
      if (showExitConfirm) {
        setShowExitConfirm(false);
        return true;
      }
      if (!sessionCompletedRef.current && deck.length > 0) {
        setShowExitConfirm(true);
        return true;
      }
      return false;
    });
  }, [deck.length, reportModalOpen, shareSheetOpen, showCheckpoint, showExitConfirm]);

  const showQuickNotice = (message: string, showVaultLink = false) => {
    setActionToast({ message, showVaultLink });
    window.setTimeout(() => {
      setActionToast((prev) => (prev?.message === message ? null : prev));
    }, showVaultLink ? 3800 : 2400);
  };

  const finishAndOpenResults = useCallback(
    (finalRecords: PracticeAnswerRecord[]) => {
      sessionCompletedRef.current = true;
      clearActiveSmartPracticeSession();
      const result = buildSmartPracticeResult({
        pace,
        firstName: student.firstName,
        records: finalRecords,
        startedAtMs: sessionStartMs,
      });
      for (const topicRow of result.topics) {
        recordTopicPracticeCooldown(topicRow.subjectCanonical, topicRow.topicLabel);
      }
      saveSmartPracticeResult(result);
      const solutionRecord = recordSmartPracticeSolutions({
        pace,
        deck,
        records: finalRecords,
        durationMinutes: result.durationMinutes,
        completedAt: result.completedAt,
      });
      void flushOfflineActivityQueue();
      void syncGamificationSnapshot();
      const resultsParams = new URLSearchParams();
      if (returnTo) {
        resultsParams.set('returnTo', returnTo);
      }
      const resultsRoute = resultsParams.toString()
        ? `/practice/results?${resultsParams.toString()}`
        : '/practice/results';
      navigate(resultsRoute, {
        replace: true,
        state: {
          result,
          solutionSessionId: solutionRecord.sessionId,
          ...(returnTo ? { returnTo } : {}),
        },
      });
    },
    [deck, navigate, pace, returnTo, sessionStartMs, student.firstName]
  );

  const handleSelectOption = useCallback(
    (opt: 'A' | 'B' | 'C' | 'D') => {
      if (!currentQuestion || isAnswered || showCheckpoint || currentRecord) return;

      const elapsedSeconds = Math.max(
        2,
        Math.round((Date.now() - questionStartMs) / 1000)
      );
      const answeredCorrectly = opt === currentQuestion.answer;
      const prevCombo = getComboState(currentStreak);
      const nextStreak = answeredCorrectly ? currentStreak + 1 : 0;
      const nextCombo = getComboState(nextStreak);

      try {
        if (answeredCorrectly) {
          sound.playSuccess();
        } else {
          sound.playTap();
        }
      } catch {
        // ignore audio errors
      }

      const prevTotalXp = getRealUserProgress().totalXp;
      recordSeenQuestion(currentQuestion.id, currentQuestion.contentHash);
      const updatedProgress = recordStudyActivity({
        questionId: currentQuestion.id,
        subject: currentQuestion.subjectCanonical,
        topic: currentQuestion.topicLabel,
        selectedOption: opt,
        isCorrect: answeredCorrectly,
        mode: pace === 'blitz' ? 'blitz' : 'smart',
        variant: currentQuestion.variant,
        difficulty: currentQuestion.difficulty,
        elapsedSeconds,
        comboMultiplier: nextCombo.multiplier,
        skipStudySeconds: true,
      });
      const earnedXp = Math.max(0, updatedProgress.totalXp - prevTotalXp);

      setCurrentStreak(nextStreak);
      setBestStreak(prev => Math.max(prev, nextStreak));
      setSessionXp(prev => prev + earnedXp);

      if (answeredCorrectly && nextCombo.multiplier > prevCombo.multiplier) {
        setComboUpBanner(nextCombo.multiplier);
      } else if (answeredCorrectly && nextCombo.multiplier >= 2) {
        setComboUpBanner(nextCombo.multiplier);
      } else {
        setComboUpBanner(null);
      }

      const record: PracticeAnswerRecord = {
        questionId: currentQuestion.id,
        subjectCanonical: currentQuestion.subjectCanonical,
        subjectLabel: currentQuestion.subjectLabel,
        topicLabel: currentQuestion.topicLabel,
        selectedOption: opt,
        isCorrect: answeredCorrectly,
        xpEarned: earnedXp,
        elapsedSeconds,
      };
      if (!answeredCorrectly) {
        recordMistakeInVault(currentQuestion, opt);
      }

      // Real-time adaptive twin tier adjustment & dynamic upcoming queue re-ordering
      const nextAdaptive = resolveAdaptiveTargetTier({
        subjectCanonical: currentQuestion.subjectCanonical,
        topicLabel: currentQuestion.topicLabel,
        recentStreak: nextStreak,
        lastWasCorrect: answeredCorrectly,
        currentTier: adaptiveTierRef.current,
        difficultyPosture: aiConfig.difficultyPosture,
      });
      setAdaptiveTier(nextAdaptive.targetTier);
      adaptiveTierRef.current = nextAdaptive.targetTier;
      const lockFrontier = Math.max(currentIndexRef.current, frontierIndexRef.current);
      setDeck((prev) =>
        adaptUpcomingQueue(prev, lockFrontier, {
          targetTier: nextAdaptive.targetTier,
          seen: getSeenQuestionMemory(),
          activePassageGroupId: currentQuestion.passageGroupId,
        })
      );

      setRecords(prev => {
        if (prev.some((r) => r.questionId === currentQuestion.id)) {
          return prev;
        }
        return [...prev, record];
      });
    },
    [
      aiConfig.difficultyPosture,
      currentQuestion,
      currentRecord,
      currentStreak,
      isAnswered,
      pace,
      questionStartMs,
      showCheckpoint,
    ]
  );

  const handleJumpToQuestion = useCallback(
    (targetIndex: number) => {
      if (showCheckpoint) return;
      if (
        targetIndex < 0 ||
        targetIndex >= deck.length ||
        targetIndex > navBounds.maxReachableIndex
      ) {
        return;
      }
      if (targetIndex === currentIndex) return;

      try {
        sound.playTap();
      } catch {
        // ignore
      }

      setComboUpBanner(null);
      setHintError(null);
      setDiagnosisError(null);
      setCurrentIndex(targetIndex);
      setQuestionStartMs(Date.now());
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [currentIndex, deck.length, navBounds.maxReachableIndex, showCheckpoint]
  );

  const handleGoPrevious = useCallback(() => {
    if (!navBounds.canGoPrevious || showCheckpoint) return;
    handleJumpToQuestion(currentIndex - 1);
  }, [currentIndex, handleJumpToQuestion, navBounds.canGoPrevious, showCheckpoint]);

  const handleAdvance = useCallback(() => {
    if (!navBounds.canGoNext || showCheckpoint) return;

    try {
      sound.playTap();
    } catch {
      // ignore
    }

    // If reviewing an earlier answered question, move forward smoothly without completing early
    if (currentIndex < navBounds.maxReachableIndex) {
      setComboUpBanner(null);
      setHintError(null);
      setDiagnosisError(null);
      setCurrentIndex(currentIndex + 1);
      setQuestionStartMs(Date.now());
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    const totalAnswered = records.length;
    const reachedEndOfAvailableDeck =
      !topicBatchLoading && deck.length > 0 && currentIndex >= deck.length - 1;

    // Guided session completes cleanly after target count or when all available cards are finished
    if (
      pace === 'guided' &&
      (totalAnswered >= effectiveTargetCount || reachedEndOfAvailableDeck)
    ) {
      finishAndOpenResults(records);
      return;
    }

    // Blitz triggers the celebratory Checkpoint every 10 questions (Screen 05)
    if (pace === 'blitz' && totalAnswered > 0 && totalAnswered % CHECKPOINT_INTERVAL === 0) {
      setShowCheckpoint(true);
      void flushOfflineActivityQueue();
      try {
        confetti({ particleCount: 55, spread: 60, origin: { y: 0.45 } });
      } catch {
        // ignore
      }
      return;
    }

    const nextIdx = Math.min(Math.max(0, deck.length - 1), currentIndex + 1);
    setComboUpBanner(null);
    setHintError(null);
    setDiagnosisError(null);
    setFrontierIndex((prev) => Math.max(prev, nextIdx));
    setCurrentIndex(nextIdx);
    setQuestionStartMs(Date.now());
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [
    currentIndex,
    deck.length,
    effectiveTargetCount,
    finishAndOpenResults,
    navBounds.canGoNext,
    navBounds.maxReachableIndex,
    pace,
    records,
    showCheckpoint,
    topicBatchLoading,
  ]);

  const handleRequestHint = async () => {
    if (!currentQuestion || isAnswered || hintLoading || activeHint) return;
    const targetQuestionId = currentQuestion.id;
    setHintLoading(true);
    setHintError(null);
    const res = await requestSocraticHint({
      mode: 'smart',
      subject: currentQuestion.subjectCanonical,
      topic: currentQuestion.topicLabel,
      section: currentQuestion.section,
      question: currentQuestion.question,
      options: currentQuestion.options,
      language: usePidgin ? 'pidgin' : 'english',
      aiTune: aiDirective,
    });
    setHintLoading(false);
    if (res.ok) {
      setHintsByQuestionId((prev) => ({
        ...prev,
        [targetQuestionId]: res.data,
      }));
    } else {
      setHintError(res.message);
    }
  };

  const handleRequestDiagnosis = async () => {
    if (!currentQuestion || !isAnswered || diagnosisLoading) return;
    const targetQuestionId = currentQuestion.id;
    setDiagnosisLoading(true);
    setDiagnosisError(null);
    const res = await requestAnswerDiagnosis({
      mode: 'smart',
      subject: currentQuestion.subjectCanonical,
      topic: currentQuestion.topicLabel,
      section: currentQuestion.section,
      question: currentQuestion.question,
      options: currentQuestion.options,
      correctOption: currentQuestion.answer,
      selectedOption,
      storedExplanation: currentQuestion.explanationFull,
      language: usePidgin ? 'pidgin' : 'english',
      depth: aiConfig.explanationStyle === 'brief' ? 'short' : 'detailed',
      aiTune: aiDirective,
    });
    setDiagnosisLoading(false);
    if (res.ok) {
      setDiagnosesByQuestionId((prev) => ({
        ...prev,
        [targetQuestionId]: res.data,
      }));
    } else {
      setDiagnosisError(res.message);
    }
  };

  const handleTwinTierHandoff = async (targetTier: AdaptiveTwinTier) => {
    if (!currentQuestion || !isAnswered) return;
    setAdaptiveTier(targetTier);
    adaptiveTierRef.current = targetTier;

    showQuickNotice(
      targetTier === 'twin1'
        ? `Preparing Easier Twin in ${currentQuestion.subjectLabel} · ${currentQuestion.topicLabel}...`
        : `Preparing Harder Twin in ${currentQuestion.subjectLabel} · ${currentQuestion.topicLabel}...`
    );

    const anchorSubject = currentQuestion.subjectCanonical;
    const anchorTopic =
      isTopicLocked && requestedTopic ? requestedTopic : currentQuestion.topicLabel;

    const drillRes = await requestLiveAiDrill({
      mode: 'smart',
      subject: anchorSubject,
      topic: anchorTopic,
      topicLock: true,
      targetTier,
      parentQuestion: {
        id: currentQuestion.id,
        subject: anchorSubject,
        topic: anchorTopic,
        section: currentQuestion.section,
        question: currentQuestion.question,
        options: currentQuestion.options,
        answer: currentQuestion.answer,
        explanation: currentQuestion.explanationFull,
        explanationShort: currentQuestion.explanationShort,
        explanationPidgin: currentQuestion.explanationPidgin,
        difficulty: currentQuestion.difficulty,
        variant: currentQuestion.variant,
      },
      excludeIds: deck.slice(0, currentIndexRef.current + 1).map((q) => q.id),
      language: usePidgin ? 'pidgin' : 'english',
      aiTune: aiDirective,
    });

    if (drillRes.ok && drillRes.data?.question) {
      const q = drillRes.data.question;
      const injectedQuestion = normalizePracticeFeedQuestion({
        id: q.id,
        subjectCanonical: anchorSubject,
        subjectLabel: currentQuestion.subjectLabel,
        topicLabel: anchorTopic || q.topic,
        year: q.year,
        section: q.section || null,
        mediaType: q.mediaType || 'none',
        mediaPayload: q.mediaPayload || null,
        question: q.question,
        options: q.options,
        answer: q.answer,
        explanationShort: q.explanationShort || q.explanation,
        explanationFull: q.explanationFull || q.explanation,
        explanationPidgin: q.explanationPidgin || q.explanation,
        difficulty: q.difficulty,
        variant: q.variant,
        parentQuestionId: q.parentId || currentQuestion.id,
      });

      setDeck((prev) => {
        const idx = currentIndexRef.current;
        const uniqueQuestion = prev.some((item) => item.id === injectedQuestion.id)
          ? { ...injectedQuestion, id: `${injectedQuestion.id}-${Date.now()}` }
          : injectedQuestion;
        const nextDeck = [...prev];
        nextDeck.splice(idx + 1, 0, uniqueQuestion);
        return nextDeck;
      });

      showQuickNotice(
        drillRes.data.source === 'sabi_ai_live'
          ? `Live SABI AI ${targetTier === 'twin1' ? 'Easier' : 'Harder'} Twin ready — locked to ${anchorTopic}`
          : `Verified ${targetTier === 'twin1' ? 'Easier' : 'Harder'} Twin loaded — locked to ${anchorTopic}`
      );
    } else {
      setDeck((prev) =>
        adaptUpcomingQueue(prev, currentIndexRef.current, {
          targetTier,
          seen: getSeenQuestionMemory(),
          activePassageGroupId: null,
        })
      );
    }

    handleAdvance();
  };

  const handleSelectTopicCount = (nextCount: TopicDrillQuestionCount) => {
    if (!isTopicLocked || nextCount === topicDrillCount) return;
    if (records.length >= nextCount) {
      showQuickNotice(`Already answered ${records.length} questions — pick ${nextCount === 15 ? '20 or 30' : '30'}Q or finish now.`);
      return;
    }
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    setTopicDrillCount(nextCount);
    const updated = new URLSearchParams(searchParams);
    updated.set('count', String(nextCount));
    setSearchParams(updated, { replace: true });
  };

  const handleOpenInSabiChat = () => {
    if (!currentQuestion) return;
    const handoffQuestion: AssistantQuestionHandoff = {
      questionId: currentQuestion.id,
      subject: currentQuestion.subjectCanonical,
      topic: currentQuestion.topicLabel,
      question: currentQuestion.question,
      options: currentQuestion.options,
      correctOption: currentQuestion.answer,
      selectedOption,
      section: currentQuestion.section,
      sourceMode: 'smart',
    };
    navigate(
      `/assistant?subject=${encodeURIComponent(currentQuestion.subjectCanonical)}&topic=${encodeURIComponent(currentQuestion.topicLabel)}`,
      { state: { handoffQuestion } }
    );
  };

  const handleContinueFromCheckpoint = () => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    const nextIdx = Math.min(Math.max(0, deck.length - 1), currentIndex + 1);
    setShowCheckpoint(false);
    setComboUpBanner(null);
    setHintError(null);
    setDiagnosisError(null);
    setFrontierIndex((prev) => Math.max(prev, nextIdx));
    setCurrentIndex(nextIdx);
    setQuestionStartMs(Date.now());
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Keyboard shortcuts on Desktop WebApp:
  // - A/B/C/D or 1-4 to pick an answer
  // - ArrowLeft / ArrowRight for Previous / Next question
  // - Never hijack ArrowDown or Space so natural scrolling through long passages & solutions always works!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showCheckpoint || showExitConfirm || shareSheetOpen || reportModalOpen) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const key = e.key.toLowerCase();
      if (!isAnswered) {
        if (key === 'a' || key === '1') {
          handleSelectOption('A');
          return;
        }
        if (key === 'b' || key === '2') {
          handleSelectOption('B');
          return;
        }
        if (key === 'c' || key === '3') {
          handleSelectOption('C');
          return;
        }
        if (key === 'd' || key === '4') {
          handleSelectOption('D');
          return;
        }
      }

      if (key === 'arrowleft' && navBounds.canGoPrevious) {
        e.preventDefault();
        handleGoPrevious();
      } else if (key === 'arrowright' && navBounds.canGoNext) {
        e.preventDefault();
        handleAdvance();
      } else if (key === 'enter' && navBounds.canGoNext && tag !== 'BUTTON' && tag !== 'A') {
        e.preventDefault();
        handleAdvance();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleAdvance,
    handleGoPrevious,
    handleSelectOption,
    isAnswered,
    navBounds.canGoNext,
    navBounds.canGoPrevious,
    reportModalOpen,
    shareSheetOpen,
    showCheckpoint,
    showExitConfirm,
  ]);

  const handleToggleSave = () => {
    if (!currentQuestion) return;
    const result = toggleQuestionSnapshot({
      question: currentQuestion,
      mode: pace === 'blitz' ? 'blitz' : 'smart',
      wasAnswered: isAnswered,
      selectedOption,
      isCorrect: isAnswered ? isCorrect : null,
      explanationStyle: usePidgin ? 'pidgin' : 'english',
    });
    setSavedSnapshots(result.all);

    if (result.action === 'updated') {
      showQuickNotice('Snapshot updated with your answer & explanation!', true);
    } else if (result.action === 'saved') {
      showQuickNotice(
        isAnswered
          ? 'Answered snapshot saved to your Vault!'
          : 'Unanswered snapshot saved to try later!',
        true
      );
    } else {
      showQuickNotice('Snapshot removed from Saved Vault');
    }
  };

  const handleReportQuestion = () => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    setReportModalOpen(true);
  };

  const handleShareQuestion = () => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    setShareSheetOpen(true);
  };

  // Interactive 10-question batch progress slots (supports clicking any answered/frontier question)
  const batchSlots = useMemo(
    () =>
      buildSmartPracticeBatchSlots({
        currentIndex,
        frontierIndex,
        records,
        interval: CHECKPOINT_INTERVAL,
      }).filter((slot) => slot.questionNumber <= sessionTargetCount),
    [currentIndex, frontierIndex, records, sessionTargetCount]
  );

  // Top Performance Toast (when answered correctly with momentum on the frontier card)
  const recentWindow = records.slice(-7);
  const recentCorrect = recentWindow.filter(r => r.isCorrect).length;
  const avgSeconds =
    recentWindow.length > 0
      ? Math.max(
          4,
          Math.round(
            recentWindow.reduce((s, r) => s + r.elapsedSeconds, 0) / recentWindow.length
          )
        )
      : 9;
  const showPerformanceToast =
    !isReviewingPrevious && isAnswered && isCorrect && recentWindow.length >= 2;
  const currentCanonicalId = currentQuestion
    ? normalizeCanonicalQuestionId(currentQuestion.id)
    : '';
  const isSaved = Boolean(
    currentQuestion &&
      savedSnapshots.some(
        (s) => s.canonicalQuestionId === currentCanonicalId || s.questionId === currentQuestion.id
      )
  );

  // =========================================================================
  // SCREEN 05: BLITZ CHECKPOINT (EVERY 10 QUESTIONS)
  // Matches `05___Blitz___Checkpoint_keep_going_or_finish_a34d5e8d.png` 1:1
  // =========================================================================
  if (showCheckpoint) {
    const batchRecords = records.slice(-CHECKPOINT_INTERVAL);
    const batchCorrect = batchRecords.filter(r => r.isCorrect).length;
    const totalCorrect = records.filter(r => r.isCorrect).length;
    const totalAnswered = records.length;

    return (
      <div
        className="relative min-h-[100dvh] w-full overflow-x-clip bg-[#FFE824] text-[#260559] flex flex-col select-none pt-safe pb-safe"
        style={{
          fontFamily: "'Plus Jakarta Sans', sans-serif",
          background: 'linear-gradient(180deg, #FFEC2E 0%, #FFE61E 60%, #FFE014 100%)',
        }}
      >
        {/* Decorative Wonderland Corner Orbs */}
        <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
          <div
            className="absolute -top-[58px] -left-[58px] w-[190px] h-[190px] sm:w-[230px] sm:h-[230px] rounded-full"
            style={{ background: 'linear-gradient(145deg, #7C22F2 0%, #6D18E3 100%)' }}
          />
          <div
            className="absolute top-[74px] right-[38px] sm:right-[72px] w-7 h-7 rounded-full"
            style={{ background: 'linear-gradient(145deg, #FFA526 0%, #F57C00 100%)' }}
          />
          <div
            className="absolute -right-[48px] -bottom-[68px] w-[220px] h-[220px] sm:w-[270px] sm:h-[270px] rounded-full"
            style={{ background: 'linear-gradient(145deg, #FFA71A 0%, #FB8C00 100%)' }}
          />
        </div>

        <main className="relative z-10 flex-1 w-full max-w-[680px] mx-auto px-4 sm:px-6 pt-6 sm:pt-12 pb-5 sm:pb-8 flex flex-col justify-between">
          {/* Center Hero + Stats */}
          <div className="flex flex-col items-center text-center my-auto py-4">
            {/* Tilted 3D Purple Lightning Badge + Geometric Accent Ring */}
            <div className="relative mb-6 sm:mb-7">
              <div
                className="w-[116px] h-[116px] sm:w-[130px] sm:h-[130px] rounded-[28px] bg-[#711AE3] flex items-center justify-center -rotate-6"
                style={{ boxShadow: '0 8px 0 #46099E, 0 18px 32px rgba(70, 9, 158, 0.25)' }}
              >
                <Zap
                  size={56}
                  className="text-[#FFE51E] fill-[#FFE51E] rotate-6"
                  strokeWidth={1.8}
                />
              </div>
              <span
                className="w-6 h-6 rounded-full border-[4px] border-[#711AE3] absolute -right-7 bottom-3"
                aria-hidden="true"
              />
            </div>

            <h1
              className="text-[34px] sm:text-[42px] font-bold text-[#260559] leading-[1.1] tracking-[-0.01em]"
              style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
            >
              {totalAnswered} questions down!
            </h1>

            <p className="mt-2.5 text-[15.5px] sm:text-[17px] font-semibold text-[#2E1359] max-w-[380px] leading-snug">
              Na so! Your daily goal is done and your streak is safe.
            </p>

            {/* 3 White Tactile Metric Cards */}
            <div className="w-full grid grid-cols-3 gap-3 sm:gap-4 mt-7">
              <div
                className="bg-white rounded-[22px] py-4 px-2.5 sm:py-5 text-center"
                style={{ boxShadow: '0 4px 0 #E2C700' }}
              >
                <div
                  className="text-[26px] sm:text-[32px] font-bold text-[#059669] leading-none tabular-nums"
                  style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                >
                  {totalAnswered === CHECKPOINT_INTERVAL ? batchCorrect : totalCorrect}/
                  {totalAnswered}
                </div>
                <div className="mt-1.5 text-[13px] sm:text-[14px] font-bold text-[#5A467A]">
                  Correct
                </div>
              </div>

              <div
                className="bg-white rounded-[22px] py-4 px-2.5 sm:py-5 text-center"
                style={{ boxShadow: '0 4px 0 #E2C700' }}
              >
                <div
                  className="text-[26px] sm:text-[32px] font-bold text-[#6C19E5] leading-none tabular-nums"
                  style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                >
                  +{sessionXp}
                </div>
                <div className="mt-1.5 text-[13px] sm:text-[14px] font-bold text-[#5A467A]">
                  XP earned
                </div>
              </div>

              <div
                className="bg-white rounded-[22px] py-4 px-2.5 sm:py-5 text-center"
                style={{ boxShadow: '0 4px 0 #E2C700' }}
              >
                <div
                  className="text-[26px] sm:text-[32px] font-bold text-[#C2410C] leading-none tabular-nums"
                  style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                >
                  {bestStreak}
                </div>
                <div className="mt-1.5 text-[13px] sm:text-[14px] font-bold text-[#5A467A]">
                  Best streak
                </div>
              </div>
            </div>

            {/* Wellbeing Break Tip Banner */}
            <div
              className="w-full mt-4 bg-white rounded-[20px] px-4 py-3.5 sm:px-5 sm:py-4 flex items-center gap-3.5 text-left"
              style={{ boxShadow: '0 4px 0 #E2C700' }}
            >
              <div className="w-11 h-11 rounded-full bg-[#D8F8E8] text-[#059669] flex items-center justify-center shrink-0">
                <Activity size={21} strokeWidth={2.5} />
              </div>
              <p className="text-[14px] sm:text-[15px] font-semibold text-[#2E1359] leading-snug">
                You’ve been going for a while. A short break helps what you learned stick.
              </p>
            </div>
          </div>

          {/* Bottom Full-Width Tactile Action Buttons */}
          <footer className="w-full space-y-3 pt-4">
            <button
              type="button"
              onClick={handleContinueFromCheckpoint}
              className="w-full py-4 px-6 rounded-[20px] bg-[#6C19E5] hover:brightness-105 text-white font-bold text-[18px] sm:text-[19px] tracking-[0.05em] uppercase transition-transform duration-100 active:translate-y-[2px] cursor-pointer"
              style={{
                fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                boxShadow: '0 5px 0 #46099E',
              }}
            >
              KEEP GOING
            </button>

            <button
              type="button"
              onClick={() => finishAndOpenResults(records)}
              className="w-full py-4 px-6 rounded-[20px] bg-white hover:bg-[#FFFDF4] text-[#260559] font-extrabold text-[16.5px] sm:text-[17.5px] transition-transform duration-100 active:translate-y-[1.5px] cursor-pointer"
              style={{ boxShadow: '0 4px 0 #E2C700' }}
            >
              Finish and see results
            </button>
          </footer>
        </main>
      </div>
    );
  }

  // =========================================================================
  // SCREENS 03 & 04: DARK-PURPLE IMMERSIVE BLITZ / GUIDED FEED
  // Matches `03___Smart_Practice___Blitz_feed` & `04___Blitz___Correct_answer`
  // =========================================================================
  return (
    <div
      className="relative min-h-[100dvh] w-full overflow-x-clip bg-[#1E0342] text-white flex flex-col pt-safe"
      style={{
        fontFamily: "'Plus Jakarta Sans', sans-serif",
        background: 'linear-gradient(180deg, #21044A 0%, #1C033E 55%, #160233 100%)',
      }}
    >
      {/* Subtle Dark-Purple Ambient Shapes */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div
          className="absolute top-[190px] -right-[70px] w-[260px] h-[260px] sm:w-[340px] sm:h-[340px] rounded-full"
          style={{ background: 'rgba(92, 26, 184, 0.24)' }}
        />
        <div
          className="absolute -left-[68px] bottom-[170px] w-[190px] h-[190px] sm:w-[230px] sm:h-[230px] rounded-full"
          style={{ border: '22px solid rgba(92, 26, 184, 0.22)' }}
        />
      </div>

      {/* Main Content Area — Full-width on Mobile, Centered Generous Arena on Desktop */}
      <div className="relative z-10 flex-1 w-full max-w-[900px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-2.5 sm:pt-5 flex flex-col">
        {/* 1. TOP BAR: Close X | Mode Pill | Yellow XP Pill */}
        <header className="flex items-center justify-between gap-2 mb-3 sm:mb-4">
          <button
            type="button"
            onClick={() => {
              if (records.length > 0) {
                setShowExitConfirm(true);
              } else if (returnTo) {
                navigate(returnTo);
              } else if (deckMode === 'daily-failure' || isTopicLocked) {
                navigate('/home');
              } else {
                navigate(
                  `/practice/setup?pace=${
                    pace === 'blitz' ? 'blitz' : 'smart'
                  }&scope=${effectiveScope}&focus=${encodeURIComponent(focusSubject)}`
                );
              }
            }}
            aria-label="Exit practice session"
            className="w-10 h-10 sm:w-11 sm:h-11 rounded-[0.875rem] bg-[#320D68] hover:bg-[#3F1380] text-white flex items-center justify-center transition-transform active:scale-95 cursor-pointer shrink-0"
          >
            <X size={20} strokeWidth={2.6} />
          </button>

          {/* Center Mode Pill */}
          <div className="px-3.5 sm:px-4 py-2 rounded-full bg-[#2C0A5C] border border-white/10 flex items-center gap-1.5 text-[12.5px] sm:text-[14px] font-extrabold whitespace-nowrap max-w-[66vw] overflow-hidden">
            <span className="text-[#DCD0F5] truncate">
              {isTopicLocked && requestedTopic
                ? 'Topic Drill'
                : deckMode === 'daily-failure'
                ? 'Daily Drill'
                : 'Practice Hub'}
            </span>
            <span className="text-[#9E84CC]" aria-hidden="true">
              •
            </span>
            {pace === 'blitz' ? (
              <span className="inline-flex items-center gap-1 text-[#FFE51E] shrink-0">
                <Zap size={13} className="fill-[#FFE51E] text-[#FFE51E]" />
                <span>Blitz</span>
              </span>
            ) : (
              <span className="text-[#FFE51E] shrink-0">Smart Practice</span>
            )}
            <span className="hidden sm:inline text-[#9E84CC]" aria-hidden="true">
              •
            </span>
            <span className="hidden sm:inline text-[#C9B5F5] truncate">
              {effectiveScope === 'single'
                ? isTopicLocked && requestedTopic
                  ? `${focusShortLabel} · ${requestedTopic}`
                  : focusShortLabel
                : `${selectedSessionSubjects.length} Subjects`}
            </span>
          </div>

          {/* Right Session XP Yellow Pill */}
          <button
            type="button"
            onClick={() => {
              if (records.length > 0) setShowExitConfirm(true);
            }}
            aria-label={`${sessionXp} XP earned this session`}
            className="px-3.5 py-2 rounded-full bg-[#FFE51E] text-[#260559] font-extrabold text-[14.5px] sm:text-[15px] tabular-nums inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            style={{ boxShadow: '0 3px 0 #C7AD00' }}
          >
            <Zap size={15} className="fill-[#711AE3] text-[#711AE3] shrink-0" />
            <span>{sessionXp}</span>
          </button>
        </header>

        {/* 2. COMPACT COMBO STRIP (No bulky 10-question navigation grid) */}
        <section className="mb-3 sm:mb-4 space-y-2.5">
          <div className="w-full rounded-[18px] bg-[#290957] border-[1.5px] border-[#E08A1E]/85 px-3.5 py-2.5 sm:px-4 sm:py-3 space-y-2">
            {/* Multiplier Badge + 3-Segment Combo Bar + Optional 15/20/30 Topic Selector + Done Counter */}
            <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap">
              <span className="px-3 py-1 rounded-full bg-[#FF9500] text-[#260559] font-extrabold text-[13px] tabular-nums leading-none shrink-0">
                x{combo.multiplier}
              </span>
              <div className="flex-1 min-w-[90px] grid grid-cols-3 gap-2">
                {[1, 2, 3].map(seg => (
                  <div
                    key={seg}
                    className={`h-[7px] rounded-full transition-colors duration-200 ${
                      seg <= combo.filledSegments ? 'bg-[#FF9F1C]' : 'bg-[#421B7E]'
                    }`}
                  />
                ))}
              </div>
              {isTopicLocked && (
                <div
                  className="inline-flex items-center gap-1 p-0.5 rounded-full bg-[#3A1475] border border-white/10 shrink-0"
                  aria-label="Select topic drill length"
                >
                  {TOPIC_DRILL_COUNTS.map((cnt) => {
                    const activeCount = topicDrillCount === cnt;
                    const disabledCount = records.length >= cnt;
                    return (
                      <button
                        key={cnt}
                        type="button"
                        disabled={disabledCount}
                        onClick={() => handleSelectTopicCount(cnt)}
                        className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold tabular-nums transition-colors ${
                          activeCount
                            ? 'bg-[#FFE51E] text-[#260559]'
                            : disabledCount
                            ? 'text-[#7F67AC] cursor-not-allowed'
                            : 'text-[#E3D5FC] hover:text-white cursor-pointer'
                        }`}
                      >
                        {cnt}Q
                      </button>
                    );
                  })}
                </div>
              )}
              <span className="text-[11.5px] font-extrabold text-[#DCD0F5] tabular-nums shrink-0">
                {records.length}/{effectiveTargetCount} done
              </span>
            </div>

            {isTopicLocked && requestedTopic && (
              <div className="flex items-center justify-between gap-2 text-[11.5px] font-bold text-[#E6D9FC]">
                <span className="truncate">
                  Topic Lock: <strong className="text-[#FFE51E]">{focusShortLabel} · {requestedTopic}</strong>
                </span>
                {topicBatchLoading && (
                  <span className="text-[#FFE51E] shrink-0">
                    Generating verified AI items...
                  </span>
                )}
              </div>
            )}
          </div>

          {showPerformanceToast && (
            <div
              className="w-full rounded-[22px] bg-white px-4 py-3 sm:px-5 sm:py-3.5 text-[#260559] flex items-center gap-3.5 animate-[fadeIn_160ms_ease-out]"
              style={{ boxShadow: '0 4px 0 #7E2DF5' }}
            >
              <div className="w-[42px] h-[42px] rounded-[13px] bg-[#7C22F2] text-white flex items-center justify-center shrink-0">
                <Zap size={22} className="fill-white text-white" />
              </div>
              <div className="min-w-0">
                <div className="text-[16px] sm:text-[17px] font-extrabold text-[#260559] leading-tight">
                  {recentCorrect === recentWindow.length ? 'Sharp and fast!' : 'Good momentum!'}
                </div>
                <p className="mt-0.5 text-[13px] sm:text-[13.5px] font-semibold text-[#4A356E] leading-snug">
                  You have answered {recentCorrect} of your last {recentWindow.length} correctly,
                  about {avgSeconds}s each. You dey fly!
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Quick Side-Action Toast (Save / Report / Share) */}
        {actionToast && (
          <div className="mb-3 px-4 py-2 rounded-full bg-[#3A1478] border border-white/15 text-xs font-bold text-[#FFE51E] self-start inline-flex items-center gap-2.5 flex-wrap">
            <span>{actionToast.message}</span>
            {actionToast.showVaultLink && (
              <button
                type="button"
                onClick={() => navigate('/mistakes?tab=saved')}
                className="px-2.5 py-0.5 rounded-full bg-[#FFE51E] text-[#260559] font-extrabold text-[11px] cursor-pointer"
              >
                View Vault →
              </button>
            )}
          </div>
        )}

        {!currentQuestion ? (
          <section className="flex-1 flex items-center justify-center py-12">
            <div className="w-full max-w-[460px] rounded-[24px] bg-[#290957] border border-white/15 p-6 text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-[15px] bg-[#FFE51E] text-[#260559] flex items-center justify-center">
                <Sparkles size={22} />
              </div>
              <h2
                className="text-[20px] font-bold text-white"
                style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
              >
                {topicBatchLoading
                  ? `Preparing ${topicDrillCount} verified ${requestedTopic || focusShortLabel} questions...`
                  : `Loading ${focusShortLabel} Smart Practice...`}
              </h2>
              <p className="text-[13.5px] font-semibold text-[#D6C7EE]">
                SABI is verifying authentic questions and AI KaTeX items strictly for{' '}
                {requestedTopic || focusShortLabel}.
              </p>
            </div>
          </section>
        ) : (
        <>
        {/* 3. SUBJECT PILL + ADAPTIVE BADGE + TOPIC + COMPACT CURRENT QUESTION NUMBER CARD */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center flex-wrap gap-2 min-w-0">
            <span className="px-3.5 py-1 rounded-full bg-[#FFE51E] text-[#260559] font-extrabold text-[12.5px] sm:text-[13px] tracking-tight whitespace-nowrap">
              {currentQuestion.subjectLabel}
            </span>
            {(() => {
              const badge = getAdaptiveQuestionBadge(currentQuestion, adaptiveTier);
              const toneClass =
                badge.tier === 'twin3'
                  ? 'bg-[#6C19E5]/45 text-[#E9D5FF] border-[#A855F7]/40'
                  : badge.tier === 'twin1'
                  ? 'bg-[#059669]/25 text-[#A7F3D0] border-[#10B981]/35'
                  : 'bg-[#FFE824]/18 text-[#FFE824] border-[#FFE824]/35';
              return (
                <span
                  className={`px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold tracking-tight whitespace-nowrap ${toneClass}`}
                >
                  {badge.label}
                </span>
              );
            })()}
            <span className="text-[13.5px] sm:text-[14.5px] font-bold text-[#C8B5EA] truncate">
              {currentQuestion.topicLabel}
            </span>
          </div>

          {/* Compact Current Question Number Card */}
          <div
            data-testid="current-question-number-card"
            aria-label={`Current question ${currentIndex + 1} of ${effectiveTargetCount}`}
            className="px-3 py-1.5 rounded-[12px] bg-[#2D0B61] border border-[#FFE51E]/45 text-[#FFE51E] font-extrabold text-[12.5px] sm:text-[13px] tabular-nums inline-flex items-center gap-1 shrink-0"
            style={{
              boxShadow: '0 2px 0 #14022E',
              minWidth: `${Math.max(48, batchSlots.length > 0 ? 54 : 48)}px`,
            }}
          >
            <span>Q{currentIndex + 1}</span>
            <span className="text-[#A88FD6] font-bold">/ {effectiveTargetCount}</span>
          </div>
        </div>

        {/* 4. FULL-WIDTH QUESTION STEM + OPTIONS WITH BESIDE-OPTIONS ACTION RAIL */}
        <section className="flex-1 flex flex-col">
          {/* Question Stem takes 100% full width regardless of question size or diagram */}
          <div
            className="w-full text-[22px] sm:text-[26px] lg:text-[28px] font-bold text-white leading-[1.35] mb-4 sm:mb-5 whitespace-pre-line"
            style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
          >
            <QuestionStemView
              question={currentQuestion.question}
              section={currentQuestion.section}
              imageUrl={currentQuestion.imageUrl}
              mediaType={currentQuestion.mediaType}
              mediaPayload={currentQuestion.mediaPayload}
              appearedYears={currentQuestion.appearedYears}
              theme="dark"
            />
          </div>

          {/* Options Container + Beside-Options Vertical Action Rail (Save / Report / Share) */}
          <div className="flex items-center gap-2.5 sm:gap-3.5">
            <div
              data-testid="question-stem-options-container"
              className="flex-1 min-w-0 space-y-3"
            >
              {OPTIONS.map(letter => {
                const text = currentQuestion.options[letter];
                const isThisCorrect = letter === currentQuestion.answer;
                const isThisSelected = selectedOption === letter;

                let cardBg = 'bg-white text-[#260559] hover:bg-[#FCF9FF]';
                let cardShadow = '0 4px 0 #B69CE8';
                let badgeClass = 'bg-[#F1E8FF] text-[#6C19E5]';

                if (isAnswered) {
                  if (isThisCorrect) {
                    cardBg = 'bg-[#10B968] text-white';
                    cardShadow = '0 4px 0 #088247';
                    badgeClass = 'bg-white text-[#088247]';
                  } else if (isThisSelected && !isThisCorrect) {
                    cardBg = 'bg-[#E5484D] text-white';
                    cardShadow = '0 4px 0 #A82328';
                    badgeClass = 'bg-white text-[#A82328]';
                  } else {
                    cardBg = 'bg-white/45 text-[#260559]/75';
                    cardShadow = '0 3px 0 rgba(182, 156, 232, 0.35)';
                    badgeClass = 'bg-[#260559]/12 text-[#260559]/70';
                  }
                }

                return (
                  <button
                    key={letter}
                    type="button"
                    disabled={isAnswered}
                    onClick={() => handleSelectOption(letter)}
                    className={`w-full rounded-[19px] px-3.5 sm:px-4 py-3.5 sm:py-4 min-h-[60px] flex items-center justify-between gap-3 text-left transition-all duration-150 touch-manipulation ${
                      !isAnswered ? 'active:translate-y-[1.5px] cursor-pointer' : 'cursor-default'
                    } ${cardBg}`}
                    style={{ boxShadow: cardShadow, touchAction: 'manipulation' }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-8.5 h-8.5 rounded-[11px] flex items-center justify-center font-extrabold text-[15px] shrink-0 ${badgeClass}`}
                      >
                        {letter}
                      </span>
                      <span className="text-[17px] sm:text-[18.5px] font-extrabold leading-[1.4]">
                        <QuestionOptionText text={text} />
                      </span>
                    </div>

                    {isAnswered && isThisCorrect && (
                      <Check size={22} strokeWidth={3} className="text-white shrink-0" />
                    )}
                    {isAnswered && isThisSelected && !isThisCorrect && (
                      <X size={22} strokeWidth={3} className="text-white shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Vertical Save / Report / Share Action Rail positioned right beside the options */}
            <div
              role="toolbar"
              aria-label="Question actions"
              data-testid="question-actions-bar"
              className="flex flex-col items-center justify-center gap-2.5 shrink-0 self-center pt-1"
            >
              <button
                type="button"
                onClick={handleToggleSave}
                className={`w-[52px] sm:w-[56px] min-h-[54px] rounded-[15px] py-2 px-1.5 flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  isSaved
                    ? 'bg-[#FFE51E] text-[#260559]'
                    : 'bg-[#310E67] text-white hover:bg-[#411784]'
                }`}
                style={{ boxShadow: isSaved ? '0 3px 0 #C7AD00' : '0 3px 0 #1A043B' }}
                aria-label={isSaved ? 'Remove saved question' : 'Save question'}
              >
                <Bookmark size={17} className={isSaved ? 'fill-[#260559]' : ''} />
                <span className="text-[10.5px] font-extrabold leading-none">
                  {isSaved ? 'Saved' : 'Save'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleReportQuestion}
                className="w-[52px] sm:w-[56px] min-h-[54px] rounded-[15px] py-2 px-1.5 bg-[#310E67] hover:bg-[#411784] text-white flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer"
                style={{ boxShadow: '0 3px 0 #1A043B' }}
                aria-label="Report question"
              >
                <Flag size={17} />
                <span className="text-[10.5px] font-extrabold leading-none">Report</span>
              </button>

              <button
                type="button"
                onClick={() => void handleShareQuestion()}
                className="w-[52px] sm:w-[56px] min-h-[54px] rounded-[15px] py-2 px-1.5 bg-[#310E67] hover:bg-[#411784] text-white flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer"
                style={{ boxShadow: '0 3px 0 #1A043B' }}
                aria-label="Share question"
              >
                <Share2 size={17} />
                <span className="text-[10.5px] font-extrabold leading-none">Share</span>
              </button>
            </div>
          </div>

          {/* 5. PRE-ANSWER SOCRATIC HINT + BOTTOM PROMPT */}
          {!isAnswered && (
            <div className="mt-4 space-y-3 pb-safe-footer">
              <div className="flex items-center justify-center">
                {!activeHint && (
                  <button
                    type="button"
                    disabled={hintLoading}
                    onClick={() => void handleRequestHint()}
                    className="px-4 py-2 rounded-full bg-[#36126D] hover:bg-[#461A8C] border border-[#FFE51E]/40 text-[#FFE51E] text-[13.5px] font-extrabold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <Lightbulb size={15} />
                    <span>{hintLoading ? 'Getting Socratic hint...' : 'Need a Hint? (No spoilers)'}</span>
                  </button>
                )}
              </div>

              {hintError && (
                <div className="rounded-[16px] bg-[#36126D]/90 border border-white/15 px-3.5 py-2.5 text-[13.5px] font-semibold text-[#F5D0FE] text-center">
                  {hintError}
                </div>
              )}

              {activeHint && (
                <div className="rounded-[18px] bg-[#2D0C60] border border-[#FFE51E]/45 px-4 py-3 text-left space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-extrabold uppercase tracking-wider text-[#FFE51E]">
                      <Lightbulb size={14} />
                      <span>SABI Hint · {activeHint.keyConcept}</span>
                    </span>
                  </div>
                  <AiRichText
                    text={activeHint.hint}
                    className="space-y-1 text-[16px] sm:text-[17px] font-semibold text-white leading-relaxed"
                    bulletClassName="bg-[#FFE51E]"
                    headingClassName="text-[16.5px] font-extrabold text-[#FFE51E]"
                  />
                  {activeHint.formulaOrRule && (
                    <div className="pt-1 text-[15px] sm:text-[16px] font-bold text-[#E9D5FF]">
                      <AiRichText
                        text={`Rule / Formula: ${activeHint.formulaOrRule}`}
                        className="text-[15px] sm:text-[16px] font-bold text-[#E9D5FF]"
                        bulletClassName="bg-[#FFE51E]"
                      />
                    </div>
                  )}
                </div>
              )}

              <p className="pt-1 text-center text-[14px] font-bold text-[#B39AD9] tracking-wide">
                Tap an option to lock your answer and unlock the full solution
              </p>
            </div>
          )}
        </section>
        </>
        )}
      </div>

      {/* =================================================================== */}
      {/* 6. BOTTOM FEEDBACK SHEET (Docked Full-Width Mint/Rose — Scroll-Safe) */}
      {/* =================================================================== */}
      {isAnswered && currentQuestion && (
        <div
          className={`relative z-20 w-full mt-4 rounded-t-[28px] px-4 sm:px-6 pt-5 pb-safe-footer text-[#1D0547] shadow-[0_-10px_30px_rgba(12,2,28,0.45)] ${
            isCorrect ? 'bg-[#B7F7D4]' : 'bg-[#FFD9DC]'
          }`}
        >
          <div className="w-full max-w-[840px] mx-auto">
            {/* Headline + XP Pill */}
            <div className="flex items-center justify-between gap-3 mb-3">
              <h2
                className="text-[22px] sm:text-[25px] font-bold text-[#1D0547] leading-tight"
                style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
              >
                {isCorrect ? 'Correct! You sabi am!' : 'Not quite — check why'}
              </h2>

              <span className="px-3.5 py-1.5 rounded-full bg-[#260559] text-[#FFE51E] font-extrabold text-[14px] tabular-nums whitespace-nowrap shrink-0">
                {isCorrect ? `+${currentRecord?.xpEarned ?? combo.xpPerCorrect} XP` : 'Learn & go'}
              </span>
            </div>

            {/* Dark-Purple Combo Up Banner (Matches Screen 04) */}
            {isCorrect && comboUpBanner && comboUpBanner >= 2 && (
              <div className="mb-3 rounded-[16px] bg-[#2A085E] px-4 py-3 flex items-center justify-between gap-3 text-[#FFE51E]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Flame size={18} className="text-[#FF7A00] fill-[#FF7A00] shrink-0" />
                  <span className="text-[13.5px] sm:text-[14.5px] font-extrabold leading-snug">
                    Combo up! Every correct answer now pays x
                  </span>
                </div>
                <span className="text-[18px] font-extrabold tabular-nums shrink-0">
                  {comboUpBanner}×
                </span>
              </div>
            )}

            {/* Combo Sub-Line */}
            {isCorrect && (
              <div className="text-[13.5px] sm:text-[14px] font-extrabold text-[#1D0547] mb-1.5">
                x{combo.multiplier} combo · {combo.xpPerCorrect} XP per correct answer
              </div>
            )}

            {/* Concise or Full Explanation (with Pidgin & AI Studio Tune brief respect) */}
            <div className="text-[16.5px] sm:text-[17.5px] font-semibold text-[#240B52] leading-[1.55]">
              <QuestionExplanationText
                text={
                  usePidgin
                    ? currentQuestion.explanationPidgin
                    : aiConfig.explanationStyle === 'brief'
                    ? currentQuestion.explanationShort
                    : pace === 'guided'
                    ? currentQuestion.explanationFull
                    : currentQuestion.explanationShort
                }
              />
            </div>

            {(pace === 'guided' || aiConfig.explanationStyle === 'pidgin_friendly') && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setUsePidgin(prev => !prev)}
                  className="px-3 py-1.5 rounded-[12px] bg-white/75 hover:bg-white text-[#5B14C9] text-[12px] font-extrabold cursor-pointer"
                >
                  {usePidgin ? 'Standard English' : 'Naija Pidgin'}
                </button>

                <button
                  type="button"
                  disabled={diagnosisLoading}
                  onClick={() => void handleRequestDiagnosis()}
                  className="px-3 py-1.5 rounded-[12px] bg-[#6C19E5] hover:brightness-105 disabled:opacity-60 text-white text-[12px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles size={13} />
                  <span>
                    {diagnosisLoading
                      ? 'Analyzing...'
                      : !isCorrect && selectedOption
                      ? `Why was ${selectedOption} wrong? (AI)`
                      : 'AI Step-by-Step'}
                  </span>
                </button>

                {!isCorrect ? (
                  <button
                    type="button"
                    onClick={() => handleTwinTierHandoff('twin1')}
                    className="px-3 py-1.5 rounded-[12px] bg-[#260559] hover:bg-[#3A0E7D] text-[#FFE51E] text-[12px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <TrendingDown size={13} />
                    <span>Try Easier Twin</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleTwinTierHandoff('twin3')}
                    className="px-3 py-1.5 rounded-[12px] bg-[#260559] hover:bg-[#3A0E7D] text-[#FFE51E] text-[12px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <TrendingUp size={13} />
                    <span>Step Up: Harder Twin</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleOpenInSabiChat}
                  className="px-3 py-1.5 rounded-[12px] bg-white/80 hover:bg-white text-[#260559] text-[12px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <MessageCircle size={13} />
                  <span>Ask SABI Chat</span>
                </button>
              </div>
            )}

            {diagnosisError && (
              <div className="mt-2.5 rounded-[14px] bg-white/80 border border-[#6C19E5]/20 px-3.5 py-2 text-[12.5px] font-bold text-[#4A356E]">
                {diagnosisError}
              </div>
            )}

            {activeDiagnosis && (
              <div className="mt-3 rounded-[18px] bg-white/95 border border-[#6C19E5]/25 p-3.5 space-y-2 text-[#260559]">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#6C19E5]">
                    <Sparkles size={13} />
                    <span>SABI AI Diagnosis</span>
                  </span>
                </div>
                <AiRichText
                  text={activeDiagnosis.diagnosis}
                  className="text-[16px] sm:text-[17px] font-extrabold text-[#260559] leading-snug [&_.katex]:text-[1.06em]"
                />
                {activeDiagnosis.whySelectedFailed && (
                  <div className="rounded-[12px] bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-[15px] sm:text-[16px] font-semibold text-[#991B1B]">
                    <AiRichText
                      text={`**Why Option ${selectedOption} missed:** ${activeDiagnosis.whySelectedFailed}`}
                      className="text-[15px] sm:text-[16px] font-semibold text-[#991B1B] leading-relaxed [&_.katex]:text-[1.06em]"
                      bulletClassName="bg-[#DC2626]"
                    />
                  </div>
                )}
                <AiRichText
                  text={activeDiagnosis.stepByStep}
                  className="space-y-2 text-[16px] sm:text-[17px] font-semibold text-[#2E1359] leading-relaxed [&_.katex]:text-[1.06em]"
                />
                {activeDiagnosis.jambExamTip && (
                  <div className="rounded-[12px] bg-[#F5F0FF] px-3.5 py-2.5 text-[15px] sm:text-[16px] font-bold text-[#5B14C9]">
                    <AiRichText
                      text={`**JAMB Tip:** ${activeDiagnosis.jambExamTip}`}
                      className="text-[15px] sm:text-[16px] font-bold text-[#5B14C9] leading-relaxed [&_.katex]:text-[1.06em]"
                    />
                  </div>
                )}
              </div>
            )}

            {/* BIDIRECTIONAL NAVIGATION FOOTER (Scroll-safe Prev / Next buttons) */}
            <div className="mt-5 pt-3 border-t border-black/10 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!navBounds.canGoPrevious}
                onClick={handleGoPrevious}
                className="py-3.5 px-4 rounded-[16px] bg-white/85 hover:bg-white disabled:opacity-40 text-[#260559] font-extrabold text-[14px] flex items-center justify-center gap-1.5 transition-all active:translate-y-[1px] cursor-pointer disabled:cursor-not-allowed touch-manipulation"
                style={{
                  boxShadow: navBounds.canGoPrevious ? '0 3.5px 0 rgba(38,5,89,0.22)' : 'none',
                  touchAction: 'manipulation',
                }}
              >
                <ChevronLeft size={18} strokeWidth={2.8} />
                <span>
                  {navBounds.canGoPrevious ? `Previous (Q${currentIndex})` : 'Previous'}
                </span>
              </button>

              <button
                type="button"
                disabled={!navBounds.canGoNext}
                onClick={handleAdvance}
                className="py-3.5 px-4 rounded-[16px] bg-[#6C19E5] hover:brightness-105 disabled:opacity-45 text-white font-bold text-[14.5px] uppercase tracking-wide flex items-center justify-center gap-1.5 transition-all active:translate-y-[1px] cursor-pointer touch-manipulation"
                style={{
                  fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                  boxShadow: '0 4px 0 #46099E',
                  touchAction: 'manipulation',
                }}
              >
                <span>
                  {navBounds.willFinishSessionOnNext
                    ? 'See Results'
                    : currentIndex < navBounds.maxReachableIndex
                    ? `Next (Q${currentIndex + 2})`
                    : 'Next Question'}
                </span>
                <ChevronRight size={18} strokeWidth={2.8} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* EXIT / FINISH EARLY SHEET (Allows seeing Screen 06 Results anytime) */}
      {/* =================================================================== */}
      {showExitConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Finish practice session"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs px-4"
          onClick={() => setShowExitConfirm(false)}
        >
          <div
            className="w-full max-w-[400px] rounded-[26px] bg-white p-5 sm:p-6 text-[#260559]"
            style={{ boxShadow: '0 6px 0 #E2C700' }}
            onClick={e => e.stopPropagation()}
          >
            <h3
              className="text-[22px] font-bold text-[#260559] mb-1.5"
              style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
            >
              Wrap up this session?
            </h3>
            <p className="text-[14px] font-semibold text-[#4F3B73] leading-relaxed mb-5">
              You’ve answered {records.length} question{records.length === 1 ? '' : 's'} and
              earned +{sessionXp} XP. You can finish now and see your Coach breakdown, or keep
              going.
            </p>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => finishAndOpenResults(records)}
                className="w-full py-3.5 rounded-[16px] bg-[#6C19E5] hover:brightness-105 text-white font-bold text-[15.5px] uppercase tracking-wide cursor-pointer"
                style={{
                  fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                  boxShadow: '0 4px 0 #46099E',
                }}
              >
                Finish and see results
              </button>

              <button
                type="button"
                onClick={() => setShowExitConfirm(false)}
                className="w-full py-3 rounded-[16px] bg-[#F3EEFD] hover:bg-[#EAE0FC] text-[#260559] font-extrabold text-[14.5px] cursor-pointer"
              >
                Keep practising
              </button>

              <button
                type="button"
                onClick={() => {
                  recordSessionTopicCooldownsIfEligible(recordsRef.current);
                  sessionCompletedRef.current = true;
                  clearActiveSmartPracticeSession();
                  navigate(returnTo || '/home');
                }}
                className="w-full py-2 text-[13px] font-bold text-[#6E5C91] hover:text-[#260559] cursor-pointer"
              >
                {returnTo === '/assistant'
                  ? 'Exit back to SABI AI without saving'
                  : 'Exit to Home without saving'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* STANDARD SHARE SNAPSHOT SHEET (PNG Card + Public Question Link)     */}
      {/* =================================================================== */}
      {currentQuestion && (
        <>
          <QuestionShareSheet
            open={shareSheetOpen}
            onClose={() => setShareSheetOpen(false)}
            question={currentQuestion}
            mode={pace === 'blitz' ? 'blitz' : 'smart'}
            wasAnswered={isAnswered}
            selectedOption={selectedOption}
            usePidgin={usePidgin}
          />

          <ReportQuestionModal
            open={reportModalOpen}
            questionId={currentQuestion.id}
            subjectLabel={currentQuestion.subjectLabel}
            onClose={() => setReportModalOpen(false)}
            onReported={(res) => showQuickNotice(res.message)}
          />
        </>
      )}
    </div>
  );
}
