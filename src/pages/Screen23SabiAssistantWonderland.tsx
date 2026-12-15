import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  BookOpen,
  Check,
  ChevronLeft,
  Clock,
  Copy,
  ExternalLink,
  Gem,
  Globe,
  History,
  Lock,
  Menu,
  MessageSquarePlus,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { SabiAppChrome } from '../components/common/SabiAppChrome';
import { SabiBrandEmblem } from '../components/common/SabiBrandEmblem';
import { AiRichText } from '../components/common/AiRichText';
import {
  QuestionExplanationText,
  QuestionOptionText,
  QuestionStemView,
} from '../components/common/QuestionContentRenderer';
import MathText from '../components/MathText';
import {
  buildAskSabiPromptFromHandoff,
  buildClientSyllabusChatReply,
  detectPracticeDirectoryIntent,
  prepareAssistantPracticeDirectory,
  requestLiveAiDrill,
  requestSabiAiChat,
  type AnswerLetter,
  type AssistantQuestionHandoff,
  type LiveAiDrillResponse,
} from '../utils/sabiAiTutorClient';
import {
  buildAssistantActionLaunchers,
  classifySabiChatIntent,
  type AssistantGroundingSource,
  type AssistantLauncherCard,
} from '../utils/sabiChatIntent';
import { isQuestionSaved, toggleQuestionSnapshot } from '../utils/questionSnapshotStore';
import {
  AUTOMATED_COACH_SESSION_ID,
  appendMessageToSession,
  buildLearnerCoachTelemetry,
  clearAssistantSessionMessages,
  consumeAssistantCredit,
  createAssistantSession,
  createQuestionHandoffSession,
  deleteAssistantSession,
  deleteAssistantSessions,
  ensureActiveAssistantSession,
  ensureAutomatedDailyCoachSession,
  getAssistantCreditState,
  hydrateAssistantSessionsFromServer,
  loadAssistantSessions,
  loadAssistantSettings,
  loadTopicMemory,
  saveAssistantSettings,
  saveTopicMemory,
  searchAssistantSessions,
  setActiveAssistantSessionId,
  shouldChargeAssistantCreditForResponse,
  toggleSaveAssistantSession,
  updateAssistantSessionContext,
  type AssistantChatMessage,
  type AssistantChatSession,
  type AssistantExplanationDepth,
  type AssistantLanguage,
  type AssistantPreparedPracticeDirectory,
} from '../utils/sabiAssistantStore';
import {
  ASSISTANT_SESSIONS_UPDATED_EVENT,
  STUDY_VAULT_UPDATED_EVENT,
} from '../utils/studyVaultSync';
import { getWonderlandDashboardState } from '../utils/wonderlandStudentState';
import { ALL_JAMB_SUBJECTS } from '../utils/cbtAndCustomEngine';
import { getShortSubjectLabel } from '../data/curatedStarterQuestions';
import {
  buildAiTuneDirective,
  getTopicsForSubject,
  loadPracticeAiConfig,
} from '../utils/sabiAiPracticeConfig';
import { inferSubjectAndTopicFromConversation } from '../utils/topicAliasMapper';
import {
  queueAiPreparedSmartPracticeDirectory,
  type TopicDrillQuestionCount,
} from '../utils/smartPracticeSession';
import { sound } from '../utils/soundEffects';

interface ChatErrorBanner {
  kind: 'auth' | 'credits' | 'server';
  message: string;
  retryPrompt?: string;
}

type DrawerTab = 'chats' | 'settings';

function formatShortTimestamp(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    return d.toLocaleDateString('en-NG', { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

function formatMessageTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('en-NG', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

/**
 * Renders assistant replies as structured KaTeX math, headings, bold text,
 * and numbered/bullet lists safely with pure React elements (no raw HTML injection).
 */
function SafeAssistantMessageBody({ text }: { text: string }) {
  return <AiRichText text={text} />;
}

/**
 * Screen 23 (`/assistant`): Clean, Distraction-Free SABI AI Chat Screen (Phase 8 Overhaul)
 * - Single compact top bar: Back icon (`<`), clean `SABI AI` title, `+` New Chat icon, and `☰` Menu Drawer icon.
 * - Menu Drawer holds Old Chats, Subject Focus, Language, Explanation Depth, Credits, and Smart Practice Topic Launcher.
 * - Clean message bubbles without cluttered metadata headers or prewritten text walls.
 * - Balanced auto-growing input composer that NEVER sends on Enter (Enter adds a new line; Send button submits)
 *   and adapts smoothly to mobile device keyboards.
 */
export function Screen23SabiAssistantWonderland() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialHandoff =
    (location.state as { handoffQuestion?: AssistantQuestionHandoff } | null)?.handoffQuestion ||
    null;
  const [handoffQuestion, setHandoffQuestion] = useState<AssistantQuestionHandoff | null>(
    initialHandoff
  );

  const dashboard = useMemo(() => getWonderlandDashboardState(), []);
  const [showAllAssistantSubjects, setShowAllAssistantSubjects] = useState(false);

  const querySubject = handoffQuestion?.subject || searchParams.get('subject') || '';
  const queryTopic = handoffQuestion?.topic || searchParams.get('topic') || '';

  const matchedQuerySubject = useMemo(() => {
    if (!querySubject) return '';
    const match = ALL_JAMB_SUBJECTS.find(
      (name) => name.toLowerCase() === querySubject.toLowerCase()
    );
    return match || '';
  }, [querySubject]);

  const [settings, setSettings] = useState(() => loadAssistantSettings());
  const [coachTelemetry, setCoachTelemetry] = useState(() => buildLearnerCoachTelemetry());
  const [sessionsState, setSessionsState] = useState<{
    sessions: AssistantChatSession[];
    activeId: string;
  }>(() => {
    const initial = ensureActiveAssistantSession({
      subject: matchedQuerySubject || loadAssistantSettings().defaultSubject,
      topic: queryTopic.trim() || undefined,
    });
    return {
      sessions: initial.sessions,
      activeId: initial.activeSession.id,
    };
  });

  const activeSession = useMemo(
    () =>
      sessionsState.sessions.find((s) => s.id === sessionsState.activeId) ||
      sessionsState.sessions[0],
    [sessionsState]
  );

  const [selectedSubject, setSelectedSubject] = useState<string>(
    () => matchedQuerySubject || activeSession?.subject || settings.defaultSubject || 'All Subjects'
  );
  const [activeTopic, setActiveTopic] = useState<string>(
    () => queryTopic.trim() || activeSession?.topic || ''
  );

  const subjectOptions = useMemo(() => {
    const base = [
      { canonicalName: 'All Subjects', displayLabel: 'All 4 Subjects', shortCode: 'ALL' },
      ...dashboard.subjects.map((s) => ({
        canonicalName: s.canonicalName,
        displayLabel: s.displayLabel,
        shortCode: s.shortCode,
      })),
    ];
    if (!showAllAssistantSubjects) {
      if (
        selectedSubject &&
        selectedSubject !== 'All Subjects' &&
        !base.some((b) => b.canonicalName.toLowerCase() === selectedSubject.toLowerCase())
      ) {
        base.push({
          canonicalName: selectedSubject,
          displayLabel: getShortSubjectLabel(selectedSubject),
          shortCode: selectedSubject.slice(0, 4).toUpperCase(),
        });
      }
      return base;
    }
    const seen = new Set(base.map((b) => b.canonicalName.toLowerCase()));
    const extras = ALL_JAMB_SUBJECTS.filter((name) => !seen.has(name.toLowerCase())).map((name) => ({
      canonicalName: name,
      displayLabel: getShortSubjectLabel(name),
      shortCode: name.slice(0, 4).toUpperCase(),
    }));
    return [...base, ...extras];
  }, [dashboard.subjects, showAllAssistantSubjects, selectedSubject]);

  // Slide-Over Assistant Menu Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('chats');
  const [chatFilter, setChatFilter] = useState<'all' | 'saved'>('all');
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedSessionIds, setSelectedSessionIds] = useState<string[]>([]);
  const [confirmClearCurrent, setConfirmClearCurrent] = useState(false);

  // Composer & network state
  const [creditState, setCreditState] = useState(() => getAssistantCreditState());
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [streamingPreviewText, setStreamingPreviewText] = useState('');
  const [errorBanner, setErrorBanner] = useState<ChatErrorBanner | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [webViewportHeight, setWebViewportHeight] = useState<number | null>(null);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const handledHandoffSigRef = useRef<string | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const pointerOriginRef = useRef<{ x: number; y: number } | null>(null);

  // Stage 2: Hydrate cloud-persisted SABI AI chat threads & settings on mount
  // so chats survive logout, cache clear, and Web <-> Android switches.
  useEffect(() => {
    let active = true;
    const syncLocalFromCloud = () => {
      if (!active) return;
      const refreshed = ensureActiveAssistantSession({
        subject: matchedQuerySubject || loadAssistantSettings().defaultSubject,
        topic: queryTopic.trim() || undefined,
      });
      setSessionsState((prev) => {
        const keepCurrentId = refreshed.sessions.some((s) => s.id === prev.activeId)
          ? prev.activeId
          : refreshed.activeSession.id;
        return {
          sessions: refreshed.sessions,
          activeId: keepCurrentId,
        };
      });
      setSettings(loadAssistantSettings());
    };

    void hydrateAssistantSessionsFromServer().then((merged) => {
      if (active && merged) {
        syncLocalFromCloud();
      }
    });

    const handleSessionsUpdated = () => {
      const latest = loadAssistantSessions();
      if (!active || latest.length === 0) return;
      setSessionsState((prev) => ({
        sessions: latest,
        activeId: latest.some((s) => s.id === prev.activeId) ? prev.activeId : latest[0].id,
      }));
    };
    const handleVaultUpdated = () => {
      if (active) {
        setSettings(loadAssistantSettings());
      }
    };

    window.addEventListener(ASSISTANT_SESSIONS_UPDATED_EVENT, handleSessionsUpdated);
    window.addEventListener(STUDY_VAULT_UPDATED_EVENT, handleVaultUpdated);
    return () => {
      active = false;
      window.removeEventListener(ASSISTANT_SESSIONS_UPDATED_EVENT, handleSessionsUpdated);
      window.removeEventListener(STUDY_VAULT_UPDATED_EVENT, handleVaultUpdated);
    };
  }, [matchedQuerySubject, queryTopic]);

  // Auto-create a fresh dedicated chat session whenever a question is shared to SABI AI,
  // persisting a full copy of the question + options A–D right inside the thread.
  useEffect(() => {
    const incoming =
      (location.state as { handoffQuestion?: AssistantQuestionHandoff } | null)?.handoffQuestion ||
      null;
    if (!incoming) return;

    const sig = `${incoming.questionId}::${incoming.selectedOption ?? 'none'}::${incoming.sourceMode}`;
    if (handledHandoffSigRef.current === sig) return;
    handledHandoffSigRef.current = sig;

    ensureAutomatedDailyCoachSession();
    const { sessions, session } = createQuestionHandoffSession(incoming);
    setSessionsState({ sessions, activeId: session.id });
    setSelectedSubject(incoming.subject || settings.defaultSubject || 'All Subjects');
    setActiveTopic(incoming.topic || '');
    setHandoffQuestion(incoming);
    setErrorBanner(null);
    setDrawerOpen(false);
    navigate(`${location.pathname}${location.search}`, { replace: true, state: {} });
  }, [location.pathname, location.search, location.state, navigate, settings.defaultSubject]);

  // Auto-balance textarea height (1 to 4 rows) without jumping or interfering with device keyboard
  const syncTextareaHeight = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(132, Math.max(44, el.scrollHeight));
    el.style.height = `${nextHeight}px`;
  }, []);

  useEffect(() => {
    syncTextareaHeight();
  }, [inputText, syncTextareaHeight]);

  // Track mobile virtual keyboard via visualViewport:
  // - On Android Native Capacitor APK: native adjustResize already handles layout cleanly; leave height untouched.
  // - On Mobile/Desktop WebApp browsers: clamp container to visualViewport.height when keyboard opens so input never overlaps.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const isNativeCapacitor =
      typeof Capacitor !== 'undefined' &&
      typeof Capacitor.isNativePlatform === 'function' &&
      Capacitor.isNativePlatform();

    const syncViewportMetrics = () => {
      const heightRatio = vv.height / Math.max(window.innerHeight, 1);
      const isKbActive = heightRatio < 0.85;
      setKeyboardOpen(isKbActive);

      if (!isNativeCapacitor) {
        const isMobileWeb = window.innerWidth < 1024;
        if (isMobileWeb && (isKbActive || vv.height < window.innerHeight - 60)) {
          setWebViewportHeight(Math.max(280, Math.round(vv.height)));
          if (window.scrollY !== 0) {
            window.scrollTo(0, 0);
          }
        } else {
          setWebViewportHeight(null);
        }
      }

      if (isKbActive) {
        window.requestAnimationFrame(() => {
          threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
        });
      }
    };

    syncViewportMetrics();
    vv.addEventListener('resize', syncViewportMetrics);
    vv.addEventListener('scroll', syncViewportMetrics);
    return () => {
      vv.removeEventListener('resize', syncViewportMetrics);
      vv.removeEventListener('scroll', syncViewportMetrics);
    };
  }, []);

  // Apply deep-linked ?subject=...&topic=...
  useEffect(() => {
    if (!matchedQuerySubject && !queryTopic.trim()) return;
    if ((location.state as { handoffQuestion?: AssistantQuestionHandoff } | null)?.handoffQuestion) {
      return;
    }
    const nextSubject = matchedQuerySubject || selectedSubject;
    const nextTopic = queryTopic.trim();
    setSelectedSubject(nextSubject);
    setActiveTopic(nextTopic);
    if (activeSession && activeSession.messages.length === 0) {
      const updated = updateAssistantSessionContext(activeSession.id, {
        subject: nextSubject,
        topic: nextTopic,
      });
      setSessionsState((prev) => ({ ...prev, sessions: updated }));
    }
  }, [matchedQuerySubject, queryTopic]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep live AI Credits & Proactive Coach Telemetry synced when progress updates or app resumes
  useEffect(() => {
    const syncCoachAndCredits = () => {
      setCreditState(getAssistantCreditState());
      setCoachTelemetry(buildLearnerCoachTelemetry());
      const coachSync = ensureAutomatedDailyCoachSession();
      if (coachSync.wasUpdated) {
        setSessionsState((prev) => ({
          ...prev,
          sessions: coachSync.sessions,
        }));
      }
    };
    window.addEventListener('sabi-progress-updated', syncCoachAndCredits);
    window.addEventListener('focus', syncCoachAndCredits);
    return () => {
      window.removeEventListener('sabi-progress-updated', syncCoachAndCredits);
      window.removeEventListener('focus', syncCoachAndCredits);
    };
  }, []);

  // Close drawer on Escape
  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectionMode(false);
        setSelectedSessionIds([]);
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  const activeMessages = activeSession?.messages || [];

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeMessages.length, isSending, activeSession?.id]);

  const filteredSessions = useMemo(() => {
    const searched = searchAssistantSessions(sessionsState.sessions, chatSearchQuery);
    if (chatFilter === 'saved') {
      return searched.filter((s) => Boolean(s.isSaved || s.isAutomatedCoach));
    }
    return searched;
  }, [sessionsState.sessions, chatSearchQuery, chatFilter]);

  const playTapSafe = () => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
  };

  const openAssistantDrawer = (tab: DrawerTab = 'chats') => {
    playTapSafe();
    setDrawerTab(tab);
    setPendingDeleteId(null);
    setSelectionMode(false);
    setSelectedSessionIds([]);
    setConfirmClearCurrent(false);
    setDrawerOpen(true);
  };

  const handleStartNewChat = (overrideSubject?: string, overrideTopic?: string) => {
    playTapSafe();
    const subject = overrideSubject || settings.defaultSubject || 'All Subjects';
    const created = createAssistantSession({ subject, topic: overrideTopic });
    const latest = ensureActiveAssistantSession().sessions;
    setSessionsState({ sessions: latest, activeId: created.id });
    setSelectedSubject(created.subject);
    setActiveTopic(created.topic || '');
    setHandoffQuestion(null);
    setErrorBanner(null);
    setSelectionMode(false);
    setSelectedSessionIds([]);
    setDrawerOpen(false);
    setSearchParams({});
  };

  const handleToggleSaveSession = (sessionId: string) => {
    playTapSafe();
    const updated = toggleSaveAssistantSession(sessionId);
    setSessionsState((prev) => ({ ...prev, sessions: updated }));
  };

  const handleRefreshCoachCheckIn = () => {
    playTapSafe();
    const latestTelemetry = buildLearnerCoachTelemetry();
    setCoachTelemetry(latestTelemetry);
    const { sessions, coachSession } = ensureAutomatedDailyCoachSession({
      language: settings.language,
      forceRefreshToday: true,
    });
    setActiveAssistantSessionId(coachSession.id);
    setSessionsState({ sessions, activeId: coachSession.id });
    setSelectedSubject(coachSession.subject || 'All Subjects');
    setActiveTopic(coachSession.topic || '');
    setHandoffQuestion(null);
    setErrorBanner(null);
    setDrawerOpen(false);
    setSearchParams({});
  };

  const handleSelectOldChat = (session: AssistantChatSession) => {
    playTapSafe();
    setActiveAssistantSessionId(session.id);
    setSessionsState((prev) => ({ ...prev, activeId: session.id }));
    setSelectedSubject(session.subject || 'All Subjects');
    setActiveTopic(session.topic || '');
    setHandoffQuestion(null);
    setErrorBanner(null);
    setSelectionMode(false);
    setSelectedSessionIds([]);
    setDrawerOpen(false);
    setSearchParams({});
  };

  const handleDeleteChat = (sessionId: string) => {
    playTapSafe();
    const remaining = deleteAssistantSession(sessionId);
    if (remaining.length === 0) {
      const fresh = createAssistantSession({ subject: settings.defaultSubject });
      setSessionsState({ sessions: [fresh], activeId: fresh.id });
      setSelectedSubject(fresh.subject);
      setActiveTopic('');
    } else {
      const nextActiveId =
        sessionId === sessionsState.activeId ? remaining[0].id : sessionsState.activeId;
      const nextActive = remaining.find((s) => s.id === nextActiveId) || remaining[0];
      setActiveAssistantSessionId(nextActive.id);
      setSessionsState({ sessions: remaining, activeId: nextActive.id });
      setSelectedSubject(nextActive.subject);
      setActiveTopic(nextActive.topic || '');
    }
    setPendingDeleteId(null);
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pointerOriginRef.current = null;
  };

  const toggleSessionSelection = (sessionId: string) => {
    if (sessionId === AUTOMATED_COACH_SESSION_ID) return;
    playTapSafe();
    setSelectedSessionIds((prev) =>
      prev.includes(sessionId) ? prev.filter((id) => id !== sessionId) : [...prev, sessionId]
    );
  };

  const handleMarkAllDeletableSessions = () => {
    playTapSafe();
    const deletableIds = filteredSessions
      .filter((s) => !s.isAutomatedCoach && s.id !== AUTOMATED_COACH_SESSION_ID)
      .map((s) => s.id);
    if (deletableIds.length > 0 && selectedSessionIds.length === deletableIds.length) {
      setSelectedSessionIds([]);
    } else {
      setSelectedSessionIds(deletableIds);
    }
  };

  const handleBulkDeleteSelected = () => {
    if (selectedSessionIds.length === 0) return;
    playTapSafe();
    const remaining = deleteAssistantSessions(selectedSessionIds);
    if (remaining.length === 0) {
      const fresh = createAssistantSession({ subject: settings.defaultSubject });
      setSessionsState({ sessions: [fresh], activeId: fresh.id });
      setSelectedSubject(fresh.subject);
      setActiveTopic('');
    } else {
      const currentStillExists = remaining.some((s) => s.id === sessionsState.activeId);
      const nextActive = currentStillExists
        ? remaining.find((s) => s.id === sessionsState.activeId)!
        : remaining[0];
      setActiveAssistantSessionId(nextActive.id);
      setSessionsState({ sessions: remaining, activeId: nextActive.id });
      setSelectedSubject(nextActive.subject);
      setActiveTopic(nextActive.topic || '');
    }
    setSelectedSessionIds([]);
    setSelectionMode(false);
    setPendingDeleteId(null);
  };

  const handleClearCurrentChat = () => {
    if (!activeSession) return;
    playTapSafe();
    const updated = clearAssistantSessionMessages(activeSession.id);
    setSessionsState((prev) => ({ ...prev, sessions: updated }));
    setConfirmClearCurrent(false);
    setErrorBanner(null);
    setDrawerOpen(false);
  };

  const handleLanguageChange = (language: AssistantLanguage) => {
    playTapSafe();
    setSettings(saveAssistantSettings({ language }));
    const coachSync = ensureAutomatedDailyCoachSession({ language });
    if (coachSync.wasUpdated) {
      setSessionsState((prev) => ({ ...prev, sessions: coachSync.sessions }));
    }
  };

  const handleDepthChange = (explanationDepth: AssistantExplanationDepth) => {
    playTapSafe();
    setSettings(saveAssistantSettings({ explanationDepth }));
  };

  const handleSubjectSelect = (canonicalName: string) => {
    playTapSafe();
    setSelectedSubject(canonicalName);
    setSettings(saveAssistantSettings({ defaultSubject: canonicalName }));
    const nextTopic = canonicalName === 'All Subjects' ? '' : activeTopic;
    setActiveTopic(nextTopic);
    if (activeSession) {
      const updated = updateAssistantSessionContext(activeSession.id, {
        subject: canonicalName,
        topic: nextTopic,
      });
      setSessionsState((prev) => ({ ...prev, sessions: updated }));
    }
    if (canonicalName === 'All Subjects') {
      setSearchParams({});
    } else {
      setSearchParams({ subject: canonicalName });
    }
  };

  const handleClearTopic = () => {
    setActiveTopic('');
    if (activeSession) {
      const updated = updateAssistantSessionContext(activeSession.id, { topic: '' });
      setSessionsState((prev) => ({ ...prev, sessions: updated }));
    }
    if (selectedSubject !== 'All Subjects') {
      setSearchParams({ subject: selectedSubject });
    } else {
      setSearchParams({});
    }
  };

  const [liveDrillResult, setLiveDrillResult] = useState<LiveAiDrillResponse | null>(null);
  const [liveDrillLoading, setLiveDrillLoading] = useState(false);
  const [liveDrillSelectedOption, setLiveDrillSelectedOption] = useState<AnswerLetter | null>(null);
  const [liveDrillSaved, setLiveDrillSaved] = useState(false);
  const [chatDrillCount, setChatDrillCount] = useState<TopicDrillQuestionCount>(15);
  const [inlineDirectoryAnswers, setInlineDirectoryAnswers] = useState<
    Record<string, AnswerLetter>
  >({});

  const aiPracticeConfig = useMemo(
    () => loadPracticeAiConfig(dashboard.subjects.map((s) => s.canonicalName)),
    [dashboard.subjects]
  );

  const conversationContext = useMemo(() => {
    const msgs = activeSession?.messages || [];
    const lastNonCoachUser = [...msgs]
      .reverse()
      .find((m) => m.role === 'user' && !m.isAutomatedCoachBriefing);
    const hasConversationSignal =
      selectedSubject !== 'All Subjects' ||
      Boolean(activeTopic) ||
      Boolean(lastNonCoachUser) ||
      msgs.some((m) => !m.isAutomatedCoachBriefing && m.subject && m.subject !== 'All Subjects');
    if (!hasConversationSignal) return null;
    return inferSubjectAndTopicFromConversation({
      selectedSubject,
      activeTopic,
      prompt: lastNonCoachUser?.text || '',
      recentMessages: msgs,
      chosenSubjects: dashboard.subjects.map((s) => s.canonicalName),
    });
  }, [activeSession?.messages, activeTopic, dashboard.subjects, selectedSubject]);

  const practiceLaunchSubject =
    selectedSubject !== 'All Subjects'
      ? selectedSubject
      : conversationContext?.subjectCanonical ||
        handoffQuestion?.subject ||
        aiPracticeConfig.focusSubjectCanonical ||
        dashboard.recommendedSubjectCanonical ||
        dashboard.subjects[0]?.canonicalName ||
        'English Language';

  const practiceLaunchTopic =
    activeTopic ||
    (conversationContext &&
    conversationContext.topicLabel &&
    conversationContext.topicLabel !== 'Core Syllabus'
      ? conversationContext.topicLabel
      : '') ||
    handoffQuestion?.topic ||
    (practiceLaunchSubject === aiPracticeConfig.focusSubjectCanonical
      ? aiPracticeConfig.focusTopics[0]
      : '') ||
    getTopicsForSubject(practiceLaunchSubject)[0] ||
    dashboard.recommendedTopic;

  const practiceLaunchSubjectLabel =
    subjectOptions.find(
      (s) => s.canonicalName.toLowerCase() === practiceLaunchSubject.toLowerCase()
    )?.displayLabel || practiceLaunchSubject;

  const handleOpenPreparedDirectoryInSmartPractice = (
    directory: AssistantPreparedPracticeDirectory,
    countOverride?: TopicDrillQuestionCount
  ) => {
    playTapSafe();
    setDrawerOpen(false);
    const targetCount = countOverride || directory.targetCount || chatDrillCount;
    queueAiPreparedSmartPracticeDirectory({
      subjectCanonical: directory.subjectCanonical,
      subjectLabel: directory.subjectLabel,
      topicLabel: directory.topicLabel,
      targetCount,
      questions: directory.questions.map((q) => ({
        id: q.id,
        subjectCanonical: q.subjectCanonical,
        subjectLabel: q.subjectLabel,
        topicLabel: q.topicLabel,
        year: q.year,
        difficulty: q.difficulty,
        question: q.question,
        options: { ...q.options },
        answer: q.answer,
        explanationShort: q.explanationShort,
        explanationFull: q.explanationFull,
        explanationPidgin: q.explanationPidgin,
      })),
    });

    const params = new URLSearchParams({
      pace: 'smart',
      scope: 'single',
      focus: directory.subjectCanonical,
      count: String(targetCount),
      returnTo: '/assistant',
      fresh: '1',
    });
    if (directory.topicLabel) {
      params.set('topic', directory.topicLabel);
      params.set('topicLock', '1');
    }
    navigate(`/practice/session?${params.toString()}`);
  };

  const handleLaunchSmartPracticeTopicDrill = (
    countOverride?: TopicDrillQuestionCount,
    topicOverride?: string,
    subjectOverride?: string
  ) => {
    playTapSafe();
    setDrawerOpen(false);
    const targetSubj = subjectOverride || practiceLaunchSubject;
    const targetTopic = (topicOverride || practiceLaunchTopic || '').trim();
    const targetCount = countOverride || chatDrillCount;
    const params = new URLSearchParams({
      pace: 'smart',
      scope: 'single',
      focus: targetSubj,
      count: String(targetCount),
      returnTo: '/assistant',
      fresh: '1',
    });
    if (targetTopic) {
      params.set('topic', targetTopic);
      params.set('topicLock', '1');
    }
    navigate(`/practice/session?${params.toString()}`);
  };

  const handleGenerateLiveDrill = async (targetTier: 'twin1' | 'twin2' | 'twin3' = 'twin2') => {
    if (liveDrillLoading) return;
    playTapSafe();
    setDrawerOpen(false);
    setLiveDrillLoading(true);
    setLiveDrillSelectedOption(null);

    const drillSubject = practiceLaunchSubject;
    const drillTopic =
      activeTopic ||
      (conversationContext &&
      conversationContext.topicLabel &&
      conversationContext.topicLabel !== 'Core Syllabus'
        ? conversationContext.topicLabel
        : undefined) ||
      handoffQuestion?.topic ||
      undefined;
    const currentAiTune = buildAiTuneDirective(
      loadPracticeAiConfig(dashboard.subjects.map((s) => s.canonicalName))
    );

    const res = await requestLiveAiDrill({
      mode: 'assistant',
      subject: drillSubject,
      topic: drillTopic,
      topicLock: Boolean(drillTopic),
      targetTier,
      excludeIds: liveDrillResult?.question?.id ? [liveDrillResult.question.id] : undefined,
      language: settings.language,
      aiTune: currentAiTune,
    });

    setLiveDrillLoading(false);
    if (res.ok && res.data?.question) {
      setLiveDrillResult(res.data);
      setLiveDrillSaved(isQuestionSaved(res.data.question.id));
    }
  };

  const handleSaveLiveDrillToVault = () => {
    if (!liveDrillResult?.question) return;
    playTapSafe();
    const q = liveDrillResult.question;
    const shortSubj =
      subjectOptions.find((s) => s.canonicalName.toLowerCase() === q.subject.toLowerCase())
        ?.displayLabel || q.subject;
    const outcome = toggleQuestionSnapshot({
      mode: 'smart',
      question: {
        id: q.id,
        subjectCanonical: q.subject,
        subjectLabel: shortSubj,
        topicLabel: q.topic,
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
      },
      wasAnswered: Boolean(liveDrillSelectedOption),
      selectedOption: liveDrillSelectedOption,
      isCorrect: liveDrillSelectedOption ? liveDrillSelectedOption === q.answer : null,
      explanationStyle: settings.language === 'pidgin' ? 'pidgin' : 'english',
    });
    setLiveDrillSaved(outcome.action !== 'removed');
  };

  const handleCopyMessage = async (msg: AssistantChatMessage) => {
    try {
      await navigator.clipboard?.writeText(msg.text);
      setCopiedMsgId(msg.id);
      window.setTimeout(() => {
        setCopiedMsgId((prev) => (prev === msg.id ? null : prev));
      }, 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const sendQuestion = async (
    rawQuestion: string,
    overrideSubject?: string,
    overrideTopic?: string
  ) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed || isSending) return;

    const latestCredits = getAssistantCreditState();
    setCreditState(latestCredits);

    if (!latestCredits.hasEnoughCredits) {
      setErrorBanner({
        kind: 'credits',
        message:
          'You have 0 AI Credits left. Top up with a Subscription plan or earn limited Assistance Diamonds (250 XP = +1 Diamond, up to 3/day) in Practice Hub.',
      });
      return;
    }

    const effectiveSubject = overrideSubject || selectedSubject;
    const effectiveTopic = overrideTopic ?? activeTopic;

    if (overrideSubject && overrideSubject !== selectedSubject) {
      setSelectedSubject(overrideSubject);
    }
    if (overrideTopic) {
      setActiveTopic(overrideTopic);
    }

    const ensured = activeSession || createAssistantSession({ subject: effectiveSubject });
    const sessionId = ensured.id;

    setErrorBanner(null);
    setDrawerOpen(false);
    playTapSafe();

    const userMsg: AssistantChatMessage = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      role: 'user',
      text: trimmed,
      subject: effectiveSubject,
      topic: effectiveTopic || undefined,
      createdAt: new Date().toISOString(),
    };

    const sessionsAfterUser = appendMessageToSession(sessionId, userMsg);
    setSessionsState({ sessions: sessionsAfterUser, activeId: sessionId });
    setInputText('');
    if (inputRef.current) {
      inputRef.current.style.height = '44px';
    }
    setIsSending(true);

    const updatedSession = sessionsAfterUser.find((s) => s.id === sessionId);
    const threadMessages = updatedSession?.messages || [userMsg];
    const scopeKey = `${effectiveSubject}::${effectiveTopic || 'general'}`;
    const rollingMemory = updatedSession?.topicMemory || loadTopicMemory(scopeKey);

    const payloadMessages = threadMessages.slice(-14).map((m) => ({
      role: m.role,
      content: m.text,
    }));

    const directoryIntent = detectPracticeDirectoryIntent(trimmed, threadMessages);
    const chosenSubjectsList = dashboard.subjects.map((s) => s.canonicalName);
    const resolvedTurnContext = inferSubjectAndTopicFromConversation({
      selectedSubject: effectiveSubject,
      activeTopic: effectiveTopic,
      prompt: trimmed,
      recentMessages: threadMessages,
      chosenSubjects: chosenSubjectsList,
    });
    const resolvedSubjectForTurn =
      effectiveSubject !== 'All Subjects'
        ? effectiveSubject
        : resolvedTurnContext.wasInferred
        ? resolvedTurnContext.subjectCanonical
        : effectiveSubject;
    const resolvedTopicForTurn =
      resolvedTurnContext.topicLabel !== 'Core Syllabus'
        ? resolvedTurnContext.topicLabel
        : effectiveTopic || undefined;

    const currentAiTune = buildAiTuneDirective(loadPracticeAiConfig(chosenSubjectsList));
    const liveTelemetry = buildLearnerCoachTelemetry();
    setCoachTelemetry(liveTelemetry);
    const isCoachThread = Boolean(
      updatedSession?.isAutomatedCoach || sessionId === AUTOMATED_COACH_SESSION_ID
    );
    setStreamingPreviewText('');

    const [result, preparedDirectory] = await Promise.all([
      requestSabiAiChat(
        {
          messages: payloadMessages,
          ...(resolvedSubjectForTurn && resolvedSubjectForTurn !== 'All Subjects'
            ? { subject: resolvedSubjectForTurn }
            : {}),
          ...(resolvedTopicForTurn ? { topic: resolvedTopicForTurn } : {}),
          language: settings.language,
          explanationPreference: settings.explanationDepth,
          stream: true,
          enableWebSearch: 'auto',
          ...(rollingMemory ? { topicMemory: rollingMemory } : {}),
          chosenSubjects: chosenSubjectsList,
          isAutomatedCoachThread: isCoachThread,
          masterySummary: dashboard.subjects.map((s) => ({
            subject: s.canonicalName,
            status: s.masteryStage,
            attemptedCount: s.attempts,
            accuracyPercent: s.hasRealData ? s.percent : null,
          })),
          learnerTelemetry: liveTelemetry as unknown as Record<string, unknown>,
        },
        {
          onDelta: (_delta, accumulated) => {
            setStreamingPreviewText(accumulated);
          },
          timeoutMs: 32000,
        }
      ),
      directoryIntent.wantsPracticeDirectory
        ? prepareAssistantPracticeDirectory({
            prompt: trimmed,
            subject: resolvedSubjectForTurn || effectiveSubject,
            topic: resolvedTopicForTurn,
            recentMessages: threadMessages,
            language: settings.language,
            count: directoryIntent.requestedCount,
            chosenSubjects: chosenSubjectsList,
            aiTune: currentAiTune,
          })
        : Promise.resolve(undefined),
    ]);

    setIsSending(false);
    setStreamingPreviewText('');

    let replyText =
      result.ok && typeof result.data?.reply === 'string' && result.data.reply.trim()
        ? result.data.reply.trim()
        : '';
    let memoryUpdate =
      result.ok &&
      typeof result.data?.topicMemoryUpdate === 'string' &&
      result.data.topicMemoryUpdate.trim()
        ? result.data.topicMemoryUpdate.trim()
        : undefined;

    const usedLiveAi = shouldChargeAssistantCreditForResponse(result);

    if (!replyText) {
      const priorAssistantMsg = [...threadMessages]
        .reverse()
        .find((m) => m.role === 'assistant');
      const fallback = buildClientSyllabusChatReply({
        question: trimmed,
        subject:
          preparedDirectory?.subjectCanonical || resolvedSubjectForTurn || effectiveSubject,
        topic: preparedDirectory?.topicLabel || resolvedTopicForTurn,
        language: settings.language,
        firstName: dashboard.firstName,
        hasPriorAssistantTurn: Boolean(priorAssistantMsg),
        priorAssistantText: priorAssistantMsg?.text,
        hasPreparedDirectory: Boolean(preparedDirectory && preparedDirectory.questions.length > 0),
        learnerTelemetry: liveTelemetry,
      });
      replyText = fallback.reply;
      memoryUpdate = fallback.topicMemoryUpdate;

      if (result.status === 401 || result.status === 403) {
        setErrorBanner({
          kind: 'auth',
          message:
            result.data?.error ||
            'Sign in to unlock live SABI AI tutoring — showing offline syllabus guide (no AI Credit charged).',
          retryPrompt: trimmed,
        });
      } else if (result.status === 402) {
        setErrorBanner({
          kind: 'credits',
          message:
            result.data?.error ||
            'Your AI Credit or daily tier quota is reached. Upgrade or earn Assistance Diamonds to continue live AI chat.',
          retryPrompt: trimmed,
        });
      } else {
        setErrorBanner({
          kind: 'server',
          message:
            result.data?.error ||
            'Live SABI AI could not be reached right now — showing offline syllabus guide (no AI Credit charged).',
          retryPrompt: trimmed,
        });
      }
    }

    const deduction = usedLiveAi ? consumeAssistantCredit() : null;
    if (usedLiveAi) {
      setCreditState(getAssistantCreditState());
    }

    if (memoryUpdate) {
      saveTopicMemory(scopeKey, memoryUpdate);
    }

    const finalMsgSubject =
      preparedDirectory?.subjectCanonical ||
      (result.data?.subject && result.data.subject !== 'All Subjects'
        ? result.data.subject
        : resolvedSubjectForTurn && resolvedSubjectForTurn !== 'All Subjects'
        ? resolvedSubjectForTurn
        : effectiveSubject);
    const finalMsgTopic =
      preparedDirectory?.topicLabel ||
      (result.data?.topic && result.data.topic !== 'Core Syllabus'
        ? result.data.topic
        : resolvedTopicForTurn);

    const groundingSources: AssistantGroundingSource[] = Array.isArray(result.data?.groundingSources)
      ? result.data!.groundingSources
      : [];
    const serverLaunchers = Array.isArray(result.data?.launcherCards)
      ? result.data!.launcherCards
      : [];
    const inferredIntent = classifySabiChatIntent(trimmed, threadMessages).intent;
    const launcherCards: AssistantLauncherCard[] =
      serverLaunchers.length > 0
        ? serverLaunchers
        : buildAssistantActionLaunchers({
            intent: inferredIntent,
            subject: finalMsgSubject,
            topic: finalMsgTopic,
            promptText: trimmed,
            isAutomatedCoach: isCoachThread,
          });

    const assistantMsg: AssistantChatMessage = {
      id: `assistant-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      role: 'assistant',
      text: replyText,
      subject: finalMsgSubject,
      topic: finalMsgTopic,
      createdAt: new Date().toISOString(),
      creditSource: usedLiveAi ? (deduction?.source || undefined) : 'free_fallback',
      ...(groundingSources.length > 0 ? { groundingSources } : {}),
      ...(launcherCards.length > 0 ? { launcherCards } : {}),
      ...(preparedDirectory && preparedDirectory.questions.length > 0
        ? { preparedDirectory }
        : {}),
    };

    const sessionsAfterAi = appendMessageToSession(sessionId, assistantMsg, memoryUpdate);
    setSessionsState({ sessions: sessionsAfterAi, activeId: sessionId });
  };

  const xpProgressPct = Math.min(
    100,
    Math.round((creditState.xpTowardNextDiamond / creditState.xpPerAssistanceDiamond) * 100)
  );

  const activeSubjectShort =
    subjectOptions.find((s) => s.canonicalName === selectedSubject)?.displayLabel ||
    selectedSubject;

  return (
    <SabiAppChrome
      activeTab="assistant"
      backdropVariant="home"
      hideMobileBottomNav
      hideStationedMenu
      fullViewport
      fullViewportHeightPx={webViewportHeight}
      streakDays={dashboard.streakDays}
      xpBalance={dashboard.xpBalance}
    >
      <div className="relative flex-1 min-h-0 flex flex-col h-full w-full overflow-hidden">
        {/* ================================================================= */}
        {/* 1. SINGLE MINIMAL TOP CHAT HEADER (ICON-CLEAN, ZERO STACKING)     */}
        {/* ================================================================= */}
        <header
          data-testid="assistant-minimal-top-bar"
          className="relative z-30 shrink-0 px-3 sm:px-6 lg:px-8 h-[56px] flex items-center bg-[#FFE824]/95 backdrop-blur-xs border-b border-[#E5CA00]/65"
        >
          <div className="w-full max-w-[960px] mx-auto flex items-center justify-between gap-2">
            {/* LEFT: Simple Back Icon Button */}
            <button
              type="button"
              onClick={() => navigate('/home')}
              aria-label="Back to Home"
              className="w-10 h-10 rounded-[14px] bg-white text-[#260559] flex items-center justify-center shrink-0 cursor-pointer active:translate-y-[1px]"
              style={{ boxShadow: '0 3px 0 #E2C700' }}
            >
              <ChevronLeft size={21} strokeWidth={2.7} />
            </button>

            {/* CENTER: Clean SABI AI Title + Compact Subject Context Pill */}
            <button
              type="button"
              onClick={() => openAssistantDrawer('settings')}
              aria-label="Open SABI AI subject and settings"
              className="flex items-center gap-2 min-w-0 px-3 py-1.5 rounded-[14px] bg-white/90 hover:bg-white text-[#260559] cursor-pointer transition-colors"
              style={{ boxShadow: '0 2.5px 0 #E2C700' }}
            >
              <span className="w-6 h-6 rounded-[8px] bg-[#6C19E5] text-[#FFE824] flex items-center justify-center shrink-0">
                <SabiBrandEmblem size={14} strokeWidth={2.5} />
              </span>
              <span
                className="text-[15.5px] sm:text-[16.5px] font-bold tracking-tight text-[#260559] whitespace-nowrap"
                style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
              >
                SABI AI
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[#EFE6FF] text-[#6C19E5] text-[11px] font-extrabold truncate max-w-[110px] sm:max-w-[160px]">
                {selectedSubject === 'All Subjects' ? 'All Subjects' : activeSubjectShort}
              </span>
            </button>

            {/* RIGHT: Clean Icon-Only Action Buttons (Save Chat, + New Chat & ☰ Drawer Menu) */}
            <div className="flex items-center gap-1.5 shrink-0">
              {activeSession && !activeSession.isAutomatedCoach && (
                <button
                  type="button"
                  onClick={() => handleToggleSaveSession(activeSession.id)}
                  aria-label={activeSession.isSaved ? 'Unsave this chat' : 'Save this chat'}
                  data-testid="assistant-save-chat-icon-btn"
                  title={activeSession.isSaved ? 'Saved Chat' : 'Save Chat'}
                  className={`w-10 h-10 rounded-[14px] flex items-center justify-center cursor-pointer active:translate-y-[1px] ${
                    activeSession.isSaved
                      ? 'bg-[#6C19E5] text-[#FFE824]'
                      : 'bg-white text-[#260559] hover:bg-[#FFFDF5]'
                  }`}
                  style={{
                    boxShadow: activeSession.isSaved ? '0 3px 0 #46099E' : '0 3px 0 #E2C700',
                  }}
                >
                  <Bookmark
                    size={18}
                    strokeWidth={2.5}
                    className={activeSession.isSaved ? 'fill-[#FFE824]' : ''}
                  />
                </button>
              )}

              <button
                type="button"
                onClick={() => handleStartNewChat()}
                aria-label="Start new chat"
                data-testid="assistant-new-chat-icon-btn"
                title="New Chat"
                className="w-10 h-10 rounded-[14px] bg-white text-[#260559] hover:bg-[#FFFDF5] flex items-center justify-center cursor-pointer active:translate-y-[1px]"
                style={{ boxShadow: '0 3px 0 #E2C700' }}
              >
                <MessageSquarePlus size={19} strokeWidth={2.5} />
              </button>

              <button
                type="button"
                onClick={() => openAssistantDrawer('chats')}
                aria-expanded={drawerOpen}
                aria-label="Open SABI Assistant chats and settings menu"
                data-testid="assistant-menu-drawer-btn"
                title="Chats & Settings"
                className="w-10 h-10 rounded-[14px] bg-[#2A085E] text-[#FFE824] flex items-center justify-center cursor-pointer active:translate-y-[1px]"
                style={{ boxShadow: '0 3px 0 #170338' }}
              >
                <Menu size={20} strokeWidth={2.7} />
              </button>
            </div>
          </div>
        </header>

        {/* ================================================================= */}
        {/* 2. SLIDE-OVER ASSISTANT MENU DRAWER (ALL TOOLS, CHATS & SETTINGS) */}
        {/* ================================================================= */}
        {drawerOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="SABI Assistant chats and settings"
            data-testid="assistant-menu-drawer"
            className="fixed inset-0 z-50 bg-[#170338]/65 backdrop-blur-xs flex justify-end"
            onClick={() => setDrawerOpen(false)}
          >
            <div
              className="relative w-full max-w-[370px] sm:max-w-[410px] h-full bg-[#FFE824] text-[#260559] flex flex-col overflow-hidden shadow-[-12px_0_36px_rgba(23,3,56,0.42)] pt-safe-header pb-safe-footer"
              style={{
                background: 'linear-gradient(180deg, #FFEC2E 0%, #FFE61E 100%)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Drawer Header */}
              <div className="px-4 pt-3 pb-3 flex items-center justify-between gap-2 border-b border-[#E5CA00]/60">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-[12px] bg-[#6C19E5] text-[#FFE824] flex items-center justify-center shrink-0 shadow-[0_3px_0_#46099E]">
                    <SabiBrandEmblem size={19} strokeWidth={2.4} />
                  </div>
                  <div className="min-w-0">
                    <h2
                      className="text-[17.5px] font-bold text-[#260559] leading-tight truncate"
                      style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                    >
                      SABI AI Menu
                    </h2>
                    <p className="text-[11.5px] font-bold text-[#4F3B73] truncate">
                      Saved chats, practice drills & AI settings
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close Assistant menu"
                  className="w-9 h-9 rounded-[12px] bg-white text-[#260559] flex items-center justify-center cursor-pointer shrink-0"
                  style={{ boxShadow: '0 3px 0 #E2C700' }}
                >
                  <X size={18} strokeWidth={2.7} />
                </button>
              </div>

              {/* Drawer Quick Icon Actions Row */}
              <div className="px-4 pt-3 pb-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleStartNewChat()}
                  className="py-2.5 px-3 rounded-[14px] bg-[#6C19E5] hover:brightness-105 text-white font-extrabold text-[13px] inline-flex items-center justify-center gap-1.5 cursor-pointer active:translate-y-[1px]"
                  style={{ boxShadow: '0 3.5px 0 #46099E' }}
                >
                  <MessageSquarePlus size={16} />
                  <span>New Chat</span>
                </button>

                <button
                  type="button"
                  disabled={liveDrillLoading}
                  onClick={() => void handleGenerateLiveDrill('twin2')}
                  className="py-2.5 px-3 rounded-[14px] bg-[#2A085E] hover:brightness-105 text-[#FFE824] font-extrabold text-[13px] inline-flex items-center justify-center gap-1.5 cursor-pointer active:translate-y-[1px]"
                  style={{ boxShadow: '0 3.5px 0 #170338' }}
                >
                  <Sparkles size={15} />
                  <span>{liveDrillLoading ? 'Loading...' : 'Quick AI Drill'}</span>
                </button>
              </div>

              {/* Smart Practice Directory Topic Launcher (Inside Drawer) */}
              <div className="px-4 pb-3">
                <div
                  className="rounded-[16px] bg-white p-3 space-y-2 border border-[#E5CA00]/60"
                  style={{ boxShadow: '0 3px 0 #E2C700' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-extrabold text-[#260559] truncate">
                      <Zap size={13} className="text-[#6C19E5] shrink-0" />
                      <span className="truncate">
                        Smart Practice: {practiceLaunchSubjectLabel}
                        {practiceLaunchTopic ? ` · ${practiceLaunchTopic}` : ''}
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1">
                      {([15, 20, 30] as TopicDrillQuestionCount[]).map((qty) => (
                        <button
                          key={qty}
                          type="button"
                          onClick={() => {
                            playTapSafe();
                            setChatDrillCount(qty);
                          }}
                          className={`px-2.5 py-1 rounded-[10px] text-[11.5px] font-extrabold tabular-nums cursor-pointer ${
                            chatDrillCount === qty
                              ? 'bg-[#2A085E] text-[#FFE824]'
                              : 'bg-[#F5F0FF] text-[#5A467A] hover:bg-[#EAE0FE]'
                          }`}
                        >
                          {qty}Q
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleLaunchSmartPracticeTopicDrill()}
                      className="px-3 py-1.5 rounded-[11px] bg-[#6C19E5] hover:brightness-105 text-white text-[12px] font-extrabold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <span>Start Drill</span>
                      <ArrowRight size={13} />
                    </button>
                  </div>
                </div>
              </div>

              {/* Tab Switcher: Chats vs Settings */}
              <div className="px-4 pb-3">
                <div className="grid grid-cols-2 gap-2 p-1 rounded-[15px] bg-[#2A085E]">
                  <button
                    type="button"
                    onClick={() => setDrawerTab('chats')}
                    className={`py-2 px-3 rounded-[11px] text-[12.5px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      drawerTab === 'chats'
                        ? 'bg-[#FFE824] text-[#260559]'
                        : 'text-[#DCD0F5] hover:text-white'
                    }`}
                  >
                    <History size={14} />
                    <span>Chats ({sessionsState.sessions.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawerTab('settings')}
                    className={`py-2 px-3 rounded-[11px] text-[12.5px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      drawerTab === 'settings'
                        ? 'bg-[#FFE824] text-[#260559]'
                        : 'text-[#DCD0F5] hover:text-white'
                    }`}
                  >
                    <SlidersHorizontal size={14} />
                    <span>Settings</span>
                  </button>
                </div>
              </div>

              {/* Scrollable Drawer Body */}
              <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-3">
                {drawerTab === 'chats' ? (
                  <>
                    {/* Live Performance & Official JAMB Countdown Coach Snapshot inside Drawer */}
                    <div
                      data-testid="assistant-drawer-coach-telemetry"
                      className="rounded-[18px] bg-[#2A085E] text-white p-3.5 space-y-2.5"
                      style={{ boxShadow: '0 3.5px 0 #170338' }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 rounded-full bg-[#FFE824] text-[#260559] text-[10.5px] font-extrabold uppercase tracking-wide">
                          {coachTelemetry.daysToJamb} Days to JAMB
                        </span>
                        <span className="text-[11px] font-bold text-[#D6C7EE]">
                          {coachTelemetry.overallAccuracyPercent}% acc · {coachTelemetry.activeMistakesCount} mistakes
                        </span>
                      </div>
                      <div className="text-[12.5px] font-semibold text-[#EAE1FA] leading-snug">
                        Today’s priority fix:{' '}
                        <strong className="text-[#FFE824]">
                          {coachTelemetry.prioritySubjectLabel} — {coachTelemetry.priorityTopicLabel}
                        </strong>
                      </div>
                      <button
                        type="button"
                        data-testid="assistant-refresh-coach-btn"
                        onClick={handleRefreshCoachCheckIn}
                        className="w-full py-2 px-3 rounded-[12px] bg-[#6C19E5] hover:brightness-105 text-white text-[12px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw size={13} />
                        <span>Update Daily Coach Check-In</span>
                      </button>
                    </div>

                    {/* All vs Saved Filter + Search Saved Chats */}
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setChatFilter('all')}
                          className={`py-1.5 px-2.5 rounded-[11px] text-[12px] font-extrabold cursor-pointer ${
                            chatFilter === 'all'
                              ? 'bg-[#2A085E] text-[#FFE824]'
                              : 'bg-white text-[#5A467A]'
                          }`}
                        >
                          All Chats ({sessionsState.sessions.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setChatFilter('saved')}
                          className={`py-1.5 px-2.5 rounded-[11px] text-[12px] font-extrabold cursor-pointer ${
                            chatFilter === 'saved'
                              ? 'bg-[#6C19E5] text-white'
                              : 'bg-white text-[#5A467A]'
                          }`}
                        >
                          Saved (
                          {
                            sessionsState.sessions.filter((s) =>
                              Boolean(s.isSaved || s.isAutomatedCoach)
                            ).length
                          }
                          )
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <Search
                            size={15}
                            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E5C91]"
                          />
                          <input
                            type="text"
                            value={chatSearchQuery}
                            onChange={(e) => setChatSearchQuery(e.target.value)}
                            placeholder="Search saved chats..."
                            className="w-full pl-9 pr-3.5 py-2.5 rounded-[14px] bg-white text-[13.5px] font-semibold text-[#260559] placeholder:text-[#8A77AE] focus:outline-none focus:ring-2 focus:ring-[#6C19E5]"
                            style={{ boxShadow: '0 3px 0 #E2C700' }}
                          />
                        </div>
                        {filteredSessions.some(
                          (s) => !s.isAutomatedCoach && s.id !== AUTOMATED_COACH_SESSION_ID
                        ) && (
                          <button
                            type="button"
                            data-testid="assistant-drawer-mark-toggle-btn"
                            onClick={() => {
                              playTapSafe();
                              setPendingDeleteId(null);
                              if (selectionMode) {
                                setSelectionMode(false);
                                setSelectedSessionIds([]);
                              } else {
                                setSelectionMode(true);
                              }
                            }}
                            className={`px-3 py-2.5 rounded-[14px] text-[12px] font-extrabold shrink-0 cursor-pointer ${
                              selectionMode
                                ? 'bg-[#2A085E] text-[#FFE824]'
                                : 'bg-white text-[#260559]'
                            }`}
                            style={{ boxShadow: '0 3px 0 #E2C700' }}
                          >
                            {selectionMode ? 'Cancel' : 'Mark'}
                          </button>
                        )}
                      </div>

                      {selectionMode && (
                        <div
                          data-testid="assistant-drawer-bulk-delete-bar"
                          className="rounded-[15px] bg-[#2A085E] text-white px-3 py-2.5 flex items-center justify-between gap-2"
                          style={{ boxShadow: '0 3px 0 #170338' }}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={handleMarkAllDeletableSessions}
                              className="px-2.5 py-1 rounded-[9px] bg-white/15 hover:bg-white/25 text-[#FFE824] text-[11px] font-extrabold cursor-pointer whitespace-nowrap"
                            >
                              {selectedSessionIds.length ===
                              filteredSessions.filter(
                                (s) => !s.isAutomatedCoach && s.id !== AUTOMATED_COACH_SESSION_ID
                              ).length
                                ? 'Unmark All'
                                : 'Mark All'}
                            </button>
                            <span className="text-[11.5px] font-bold text-[#DCD0F5] truncate tabular-nums">
                              {selectedSessionIds.length} marked
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={selectedSessionIds.length === 0}
                            data-testid="assistant-drawer-bulk-delete-btn"
                            onClick={handleBulkDeleteSelected}
                            className="px-3 py-1.5 rounded-[10px] bg-[#DC2626] disabled:opacity-40 text-white text-[11.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <Trash2 size={13} />
                            <span>Delete ({selectedSessionIds.length})</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Saved / Old Chats + Automated Daily Coach List */}
                    <div className="space-y-2">
                      {filteredSessions.length === 0 ? (
                        <div className="rounded-[18px] bg-white p-5 text-center text-[13px] font-bold text-[#5A467A]">
                          No matching chats found.
                        </div>
                      ) : (
                        filteredSessions.map((session) => {
                          const isCurrent = session.id === activeSession?.id;
                          const isCoachSession = Boolean(
                            session.isAutomatedCoach || session.id === AUTOMATED_COACH_SESSION_ID
                          );
                          const isConfirmingDelete = pendingDeleteId === session.id;
                          const isMarked = selectedSessionIds.includes(session.id);
                          return (
                            <div
                              key={session.id}
                              data-testid={
                                isCoachSession
                                  ? 'assistant-drawer-coach-session'
                                  : 'assistant-drawer-chat-session'
                              }
                              onPointerDown={(e) => {
                                if (isCoachSession || selectionMode) return;
                                pointerOriginRef.current = { x: e.clientX, y: e.clientY };
                                longPressTriggeredRef.current = false;
                                clearLongPressTimer();
                                longPressTimerRef.current = window.setTimeout(() => {
                                  longPressTriggeredRef.current = true;
                                  playTapSafe();
                                  setPendingDeleteId(null);
                                  setSelectionMode(true);
                                  setSelectedSessionIds([session.id]);
                                }, 420);
                              }}
                              onPointerMove={(e) => {
                                if (!pointerOriginRef.current || longPressTimerRef.current === null) return;
                                const dx = Math.abs(e.clientX - pointerOriginRef.current.x);
                                const dy = Math.abs(e.clientY - pointerOriginRef.current.y);
                                if (dx > 10 || dy > 10) {
                                  clearLongPressTimer();
                                }
                              }}
                              onPointerUp={clearLongPressTimer}
                              onPointerCancel={clearLongPressTimer}
                              onPointerLeave={clearLongPressTimer}
                              onContextMenu={(e) => {
                                if (!isCoachSession) {
                                  e.preventDefault();
                                  setPendingDeleteId(null);
                                  setSelectionMode(true);
                                  setSelectedSessionIds((prev) =>
                                    prev.includes(session.id) ? prev : [...prev, session.id]
                                  );
                                }
                              }}
                              className={`rounded-[18px] p-3 flex items-center justify-between gap-2 transition-colors select-none ${
                                selectionMode && isMarked
                                  ? 'bg-[#FEF2F2] text-[#260559] border-2 border-[#DC2626]'
                                  : isCurrent
                                  ? 'bg-[#2A085E] text-white'
                                  : isCoachSession
                                  ? 'bg-[#F8F3FF] text-[#260559] border-2 border-[#6C19E5]'
                                  : 'bg-white text-[#260559] hover:bg-[#FFFDF5]'
                              }`}
                              style={{
                                boxShadow: isCurrent ? '0 3.5px 0 #170338' : '0 3.5px 0 #E2C700',
                              }}
                            >
                              {selectionMode && !isCoachSession && (
                                <button
                                  type="button"
                                  aria-label={`Mark chat ${session.title}`}
                                  onClick={() => toggleSessionSelection(session.id)}
                                  className={`w-6 h-6 rounded-[8px] border-2 flex items-center justify-center shrink-0 cursor-pointer ${
                                    isMarked
                                      ? 'bg-[#DC2626] border-[#DC2626] text-white'
                                      : 'bg-white border-[#8A77AE] text-transparent'
                                  }`}
                                >
                                  <Check size={14} strokeWidth={3} />
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => {
                                  if (longPressTriggeredRef.current) {
                                    longPressTriggeredRef.current = false;
                                    return;
                                  }
                                  if (selectionMode && !isCoachSession) {
                                    toggleSessionSelection(session.id);
                                    return;
                                  }
                                  handleSelectOldChat(session);
                                }}
                                className="flex-1 min-w-0 text-left cursor-pointer"
                              >
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className={`text-[14px] font-extrabold truncate ${
                                      isCurrent && !(selectionMode && isMarked)
                                        ? 'text-[#FFE824]'
                                        : 'text-[#260559]'
                                    }`}
                                  >
                                    {session.title}
                                  </span>
                                  {isCoachSession && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-[#FFE824] text-[#260559] text-[9.5px] font-extrabold uppercase shrink-0">
                                      {session.awaitingUserReply ? 'Waiting Reply' : 'Auto Coach'}
                                    </span>
                                  )}
                                  {isCurrent && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-[#6C19E5] text-[#FFE824] text-[9.5px] font-extrabold uppercase shrink-0">
                                      Active
                                    </span>
                                  )}
                                </div>
                                <div
                                  className={`mt-1 flex items-center gap-2 text-[11.5px] font-bold ${
                                    isCurrent && !(selectionMode && isMarked)
                                      ? 'text-[#D6C7EE]'
                                      : 'text-[#6E5C91]'
                                  }`}
                                >
                                  <span className="truncate">{session.subject}</span>
                                  <span>·</span>
                                  <span>{session.messages.length} msgs</span>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-0.5 shrink-0">
                                    <Clock size={10} />
                                    {formatShortTimestamp(session.updatedAt)}
                                  </span>
                                </div>
                              </button>

                              {!isCoachSession && !selectionMode && (
                                <button
                                  type="button"
                                  onClick={() => handleToggleSaveSession(session.id)}
                                  aria-label={
                                    session.isSaved
                                      ? `Unsave chat ${session.title}`
                                      : `Save chat ${session.title}`
                                  }
                                  title={session.isSaved ? 'Saved' : 'Save chat'}
                                  className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 cursor-pointer ${
                                    session.isSaved
                                      ? isCurrent
                                        ? 'text-[#FFE824] bg-white/10'
                                        : 'text-[#6C19E5] bg-[#F3ECFF]'
                                      : isCurrent
                                      ? 'text-[#D6C7EE] hover:bg-white/10'
                                      : 'text-[#8A77AE] hover:bg-[#F3ECFF]'
                                  }`}
                                >
                                  <Bookmark
                                    size={14}
                                    className={session.isSaved ? 'fill-current' : ''}
                                  />
                                </button>
                              )}

                              {!isCoachSession &&
                                !selectionMode &&
                                (isConfirmingDelete ? (
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteChat(session.id)}
                                      className="px-2.5 py-1.5 rounded-[10px] bg-[#DC2626] text-white text-[11px] font-extrabold cursor-pointer"
                                    >
                                      Delete
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setPendingDeleteId(null)}
                                      className="px-2 py-1.5 rounded-[10px] bg-white/15 text-current text-[11px] font-bold cursor-pointer"
                                    >
                                      No
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setPendingDeleteId(session.id)}
                                    aria-label={`Delete chat ${session.title}`}
                                    className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 cursor-pointer ${
                                      isCurrent
                                        ? 'text-[#D6C7EE] hover:bg-white/10 hover:text-white'
                                        : 'text-[#8A77AE] hover:bg-[#FEF2F2] hover:text-[#DC2626]'
                                    }`}
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                ))}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    {/* Subject & Topic Focus Setting */}
                    <div
                      className="rounded-[20px] bg-white p-3.5 space-y-2.5"
                      style={{ boxShadow: '0 3.5px 0 #E2C700' }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-extrabold uppercase tracking-[0.06em] text-[#5A467A]">
                          Subject Focus
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setShowAllAssistantSubjects((prev) => !prev)}
                            className="text-[11px] font-extrabold text-[#6C19E5] hover:underline cursor-pointer"
                          >
                            {showAllAssistantSubjects ? 'My 4 subjects' : 'All 23 subjects'}
                          </button>
                          {activeTopic && (
                            <button
                              type="button"
                              onClick={handleClearTopic}
                              className="px-2 py-0.5 rounded-full bg-[#FFF0E0] text-[#C2410C] text-[10.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span className="truncate max-w-[120px]">{activeTopic}</span>
                              <X size={11} />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5 max-h-[168px] overflow-y-auto pr-0.5">
                        {subjectOptions.map((subj) => {
                          const isActive = selectedSubject === subj.canonicalName;
                          return (
                            <button
                              key={subj.canonicalName}
                              type="button"
                              onClick={() => handleSubjectSelect(subj.canonicalName)}
                              className={`px-3 py-1.5 rounded-[12px] text-[12.5px] font-extrabold cursor-pointer transition-colors ${
                                isActive
                                  ? 'bg-[#6C19E5] text-[#FFE824] shadow-[0_2.5px_0_#46099E]'
                                  : 'bg-[#F5F0FF] text-[#260559] hover:bg-[#EAE0FE]'
                              }`}
                            >
                              {subj.displayLabel}
                            </button>
                          );
                        })}
                      </div>

                      {selectedSubject !== 'All Subjects' && (
                        <div className="pt-2 border-t border-[#F0E8FC] space-y-1.5">
                          <div className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#5A467A]">
                            Topic Focus ({getShortSubjectLabel(selectedSubject)})
                          </div>
                          <div className="flex flex-wrap gap-1.5 max-h-[140px] overflow-y-auto pr-0.5">
                            {getTopicsForSubject(selectedSubject).map((topicName) => {
                              const isTopicActive =
                                activeTopic.trim().toLowerCase() === topicName.toLowerCase();
                              return (
                                <button
                                  key={topicName}
                                  type="button"
                                  onClick={() => {
                                    playTapSafe();
                                    const nextTopic = isTopicActive ? '' : topicName;
                                    setActiveTopic(nextTopic);
                                    if (activeSession) {
                                      const updated = updateAssistantSessionContext(activeSession.id, {
                                        subject: selectedSubject,
                                        topic: nextTopic,
                                      });
                                      setSessionsState((prev) => ({ ...prev, sessions: updated }));
                                    }
                                    setSearchParams(
                                      nextTopic
                                        ? { subject: selectedSubject, topic: nextTopic }
                                        : { subject: selectedSubject }
                                    );
                                  }}
                                  className={`px-2.5 py-1 rounded-[10px] text-[11.5px] font-bold cursor-pointer transition-colors ${
                                    isTopicActive
                                      ? 'bg-[#2A085E] text-[#FFE824]'
                                      : 'bg-[#FAF7FF] text-[#3C2263] hover:bg-[#EFE6FF]'
                                  }`}
                                >
                                  {topicName}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Language & Depth Toggles */}
                    <div
                      className="rounded-[20px] bg-white p-3.5 space-y-3"
                      style={{ boxShadow: '0 3.5px 0 #E2C700' }}
                    >
                      <div className="space-y-1.5">
                        <div className="text-[11.5px] font-extrabold uppercase tracking-[0.06em] text-[#5A467A]">
                          Teaching Language
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => handleLanguageChange('english')}
                            className={`py-2.5 px-3 rounded-[13px] text-[13px] font-extrabold cursor-pointer ${
                              settings.language === 'english'
                                ? 'bg-[#6C19E5] text-white shadow-[0_3px_0_#46099E]'
                                : 'bg-[#F5F0FF] text-[#260559]'
                            }`}
                          >
                            Standard English
                          </button>
                          <button
                            type="button"
                            onClick={() => handleLanguageChange('pidgin')}
                            className={`py-2.5 px-3 rounded-[13px] text-[13px] font-extrabold cursor-pointer ${
                              settings.language === 'pidgin'
                                ? 'bg-[#6C19E5] text-white shadow-[0_3px_0_#46099E]'
                                : 'bg-[#F5F0FF] text-[#260559]'
                            }`}
                          >
                            Naija Pidgin
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11.5px] font-extrabold uppercase tracking-[0.06em] text-[#5A467A]">
                          Explanation Style
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => handleDepthChange('detailed')}
                            className={`py-2.5 px-3 rounded-[13px] text-[13px] font-extrabold cursor-pointer ${
                              settings.explanationDepth === 'detailed'
                                ? 'bg-[#2A085E] text-[#FFE824]'
                                : 'bg-[#F5F0FF] text-[#260559]'
                            }`}
                          >
                            Step-by-step
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDepthChange('short')}
                            className={`py-2.5 px-3 rounded-[13px] text-[13px] font-extrabold cursor-pointer ${
                              settings.explanationDepth === 'short'
                                ? 'bg-[#2A085E] text-[#FFE824]'
                                : 'bg-[#F5F0FF] text-[#260559]'
                            }`}
                          >
                            Short & Direct
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* AI Credits Wallet Card */}
                    <div
                      className="rounded-[20px] bg-[#2A085E] text-white p-4 space-y-3"
                      style={{ boxShadow: '0 4px 0 #170338' }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[10.5px] font-extrabold uppercase tracking-[0.08em] text-[#C8B8E6]">
                            AI Credits Balance
                          </div>
                          <div
                            className="text-[22px] font-bold text-[#FFE824] leading-tight flex items-center gap-1.5 tabular-nums"
                            style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                          >
                            <Gem size={18} />
                            <span>
                              {creditState.freeOpenAiMode && creditState.totalCredits === 0
                                ? 'Free Open AI'
                                : `${creditState.totalCredits} Credits`}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setDrawerOpen(false);
                            navigate('/subscriptions');
                          }}
                          className="px-3.5 py-2 rounded-[12px] bg-[#FFE824] text-[#260559] font-extrabold text-[12px] cursor-pointer"
                        >
                          Plans
                        </button>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-bold text-[#EAE1FA]">
                          <span>Next Assistance Credit</span>
                          <span className="text-[#FFE824] tabular-nums">
                            {creditState.xpTowardNextDiamond}/{creditState.xpPerAssistanceDiamond} XP
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-white/15 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#FFE824]"
                            style={{ width: `${Math.max(4, xpProgressPct)}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Chat Maintenance & Connected Studio Links */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setDrawerOpen(false);
                          navigate('/settings/practice');
                        }}
                        className="py-2.5 px-3 rounded-[14px] bg-white text-[#260559] text-[12.5px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        style={{ boxShadow: '0 3px 0 #E2C700' }}
                      >
                        <Target size={14} className="text-[#6C19E5]" />
                        <span>AI Studio</span>
                      </button>

                      {confirmClearCurrent ? (
                        <button
                          type="button"
                          onClick={handleClearCurrentChat}
                          className="py-2.5 px-3 rounded-[14px] bg-[#DC2626] text-white text-[12.5px] font-extrabold cursor-pointer"
                        >
                          Confirm Clear
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={activeMessages.length === 0}
                          onClick={() => setConfirmClearCurrent(true)}
                          className="py-2.5 px-3 rounded-[14px] bg-white disabled:opacity-50 text-[#DC2626] text-[12.5px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          style={{ boxShadow: '0 3px 0 #E2C700' }}
                        >
                          <Trash2 size={14} />
                          <span>Clear Chat</span>
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* 3. FULL-HEIGHT SCROLLABLE CHAT TRANSCRIPT (CLEAN & SPACIOUS)      */}
        {/* ================================================================= */}
        <main className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 lg:px-8 py-3.5 select-text">
          <div className="max-w-[960px] mx-auto space-y-3.5 pb-2">
            {liveDrillResult?.question && (
              <section
                className="rounded-[22px] bg-white border-2 border-[#6C19E5] p-4 space-y-3"
                style={{ boxShadow: '0 4px 0 #E2C700' }}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full bg-[#EFE6FF] text-[#6C19E5] text-[11px] font-extrabold">
                    {liveDrillResult.question.subject} · {liveDrillResult.question.topic}
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleSaveLiveDrillToVault}
                      className={`px-2.5 py-1 rounded-[10px] text-[11.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                        liveDrillSaved
                          ? 'bg-[#2A085E] text-[#FFE824]'
                          : 'bg-[#F5F0FF] text-[#6C19E5] hover:bg-[#EAE0FE]'
                      }`}
                    >
                      <Bookmark size={12} className={liveDrillSaved ? 'fill-[#FFE824]' : ''} />
                      <span>{liveDrillSaved ? 'Saved' : 'Save'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLiveDrillResult(null)}
                      aria-label="Close live drill card"
                      className="w-7 h-7 rounded-lg bg-[#F5F0FF] text-[#5A467A] flex items-center justify-center cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>

                <div className="text-[18px] sm:text-[19.5px] font-bold text-[#260559] leading-snug">
                  <QuestionStemView
                    question={liveDrillResult.question.question}
                    section={liveDrillResult.question.section}
                    mediaType={liveDrillResult.question.mediaType}
                    mediaPayload={liveDrillResult.question.mediaPayload}
                    theme="light"
                    compact
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(['A', 'B', 'C', 'D'] as const).map((letter) => {
                    const isPicked = liveDrillSelectedOption === letter;
                    const isRight = liveDrillResult.question.answer === letter;
                    const showVerdict = Boolean(liveDrillSelectedOption);
                    return (
                      <button
                        key={letter}
                        type="button"
                        onClick={() => {
                          if (!liveDrillSelectedOption) {
                            playTapSafe();
                            setLiveDrillSelectedOption(letter);
                          }
                        }}
                        className={`p-3.5 rounded-[15px] border-2 text-left text-[16px] sm:text-[17px] font-bold flex items-start gap-2.5 cursor-pointer transition-colors ${
                          !showVerdict
                            ? 'bg-[#FAF7FF] border-[#E7DAFB] hover:border-[#6C19E5] text-[#260559]'
                            : isRight
                            ? 'bg-[#ECFDF5] border-[#059669] text-[#065F46]'
                            : isPicked
                            ? 'bg-[#FEF2F2] border-[#DC2626] text-[#991B1B]'
                            : 'bg-white border-[#EEE7FA] text-[#6E5C91]'
                        }`}
                      >
                        <span className="w-7 h-7 rounded-lg bg-[#6C19E5] text-white text-[13px] font-extrabold flex items-center justify-center shrink-0">
                          {letter}
                        </span>
                        <span className="flex-1 leading-snug">
                          <QuestionOptionText text={liveDrillResult.question.options[letter]} />
                        </span>
                      </button>
                    );
                  })}
                </div>

                {liveDrillSelectedOption && (
                  <div className="rounded-[15px] bg-[#FAF7FF] border border-[#E7DAFB] p-4 space-y-2.5">
                    <div className="text-[16px] font-extrabold text-[#260559]">
                      {liveDrillSelectedOption === liveDrillResult.question.answer
                        ? `Correct! Answer: Option ${liveDrillResult.question.answer}`
                        : `Answer: Option ${liveDrillResult.question.answer}`}
                    </div>
                    <AiRichText
                      text={
                        settings.language === 'pidgin'
                          ? liveDrillResult.question.explanationPidgin ||
                            liveDrillResult.question.explanationFull
                          : liveDrillResult.question.explanationFull ||
                            liveDrillResult.question.explanation
                      }
                      className="space-y-2 text-[16px] sm:text-[17px] font-semibold text-[#2E1359] leading-relaxed [&_.katex]:text-[1.06em]"
                    />
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={liveDrillLoading}
                        onClick={() => void handleGenerateLiveDrill('twin1')}
                        className="px-3 py-1.5 rounded-[10px] bg-[#F5F0FF] text-[#6C19E5] text-[12px] font-extrabold cursor-pointer"
                      >
                        Easier Twin
                      </button>
                      <button
                        type="button"
                        disabled={liveDrillLoading}
                        onClick={() => void handleGenerateLiveDrill('twin3')}
                        className="px-3 py-1.5 rounded-[10px] bg-[#6C19E5] text-white text-[12px] font-extrabold cursor-pointer"
                      >
                        Harder Twin
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleLaunchSmartPracticeTopicDrill(
                            chatDrillCount,
                            liveDrillResult.question.topic,
                            liveDrillResult.question.subject
                          )
                        }
                        className="px-3 py-1.5 rounded-[10px] bg-[#2A085E] text-[#FFE824] text-[12px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>Smart Practice ({chatDrillCount}Q)</span>
                        <ArrowRight size={12} />
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {handoffQuestion && !activeMessages.some((m) => m.attachedQuestion) && (
              <section
                className="rounded-[22px] bg-white border-2 border-[#6C19E5]/25 p-4 space-y-3"
                style={{ boxShadow: '0 4px 0 #E2C700' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#EFE6FF] text-[#6C19E5] text-[10.5px] font-extrabold uppercase tracking-wider">
                      {handoffQuestion.subject}
                      {handoffQuestion.topic ? ` · ${handoffQuestion.topic}` : ''}
                    </span>
                    <div className="mt-1.5 text-[15px] font-bold text-[#260559] leading-snug">
                      <MathText text={handoffQuestion.question} />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setHandoffQuestion(null)}
                    aria-label="Dismiss question context"
                    className="w-7 h-7 rounded-lg bg-[#F5F0FF] text-[#5A467A] hover:text-[#260559] flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      {
                        id: 'why_wrong',
                        label:
                          handoffQuestion.selectedOption &&
                          handoffQuestion.selectedOption !== handoffQuestion.correctOption
                            ? `Why ${handoffQuestion.selectedOption} failed`
                            : 'Step-by-step',
                      },
                      { id: 'pidgin', label: 'Pidgin breakdown' },
                      { id: 'shortcut', label: 'JAMB shortcut' },
                    ] as const
                  ).map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      disabled={isSending}
                      onClick={() => {
                        const prompt = buildAskSabiPromptFromHandoff(handoffQuestion, chip.id);
                        if (chip.id === 'pidgin' && settings.language !== 'pidgin') {
                          setSettings(saveAssistantSettings({ language: 'pidgin' }));
                        }
                        void sendQuestion(prompt, handoffQuestion.subject, handoffQuestion.topic);
                      }}
                      className="px-3 py-1.5 rounded-[12px] bg-[#6C19E5] hover:brightness-105 disabled:opacity-50 text-white text-[12px] font-extrabold cursor-pointer"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </section>
            )}

            {activeMessages.length === 0 ? (
              <div
                data-testid="assistant-clean-empty-state"
                className="min-h-[54dvh] flex flex-col items-center justify-center text-center px-4 py-8"
              >
                <div
                  className="w-14 h-14 rounded-[18px] bg-[#6C19E5] text-[#FFE824] flex items-center justify-center mb-3"
                  style={{ boxShadow: '0 4px 0 #46099E' }}
                >
                  <SabiBrandEmblem size={28} strokeWidth={2.4} />
                </div>

                <h1
                  className="text-[21px] sm:text-[24px] font-bold text-[#260559] leading-snug"
                  style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                >
                  {settings.language === 'pidgin'
                    ? `Wetin we dey solve today, ${dashboard.firstName}?`
                    : `What are we solving today, ${dashboard.firstName}?`}
                </h1>

                <div className="mt-4 flex flex-wrap items-center justify-center gap-2 max-w-[460px]">
                  <button
                    type="button"
                    onClick={() => void handleGenerateLiveDrill('twin2')}
                    className="px-3.5 py-2 rounded-full bg-white text-[#260559] text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:translate-y-[1px]"
                    style={{ boxShadow: '0 3px 0 #E2C700' }}
                  >
                    <Sparkles size={14} className="text-[#6C19E5]" />
                    <span>Quick Question</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleLaunchSmartPracticeTopicDrill()}
                    className="px-3.5 py-2 rounded-full bg-white text-[#260559] text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:translate-y-[1px]"
                    style={{ boxShadow: '0 3px 0 #E2C700' }}
                  >
                    <Zap size={14} className="text-[#6C19E5]" />
                    <span>Smart Practice</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openAssistantDrawer('settings')}
                    className="px-3.5 py-2 rounded-full bg-white text-[#260559] text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:translate-y-[1px]"
                    style={{ boxShadow: '0 3px 0 #E2C700' }}
                  >
                    <BookOpen size={14} className="text-[#6C19E5]" />
                    <span>{activeSubjectShort}</span>
                  </button>

                  {(() => {
                    const coachChat = sessionsState.sessions.find(
                      (s) => s.isAutomatedCoach || s.id === AUTOMATED_COACH_SESSION_ID
                    );
                    if (!coachChat || coachChat.id === activeSession?.id) return null;
                    return (
                      <button
                        type="button"
                        onClick={() => handleSelectOldChat(coachChat)}
                        className="px-3.5 py-2 rounded-full bg-[#2A085E] text-[#FFE824] text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:translate-y-[1px]"
                        style={{ boxShadow: '0 3px 0 #170338' }}
                      >
                        <Target size={14} />
                        <span>Daily Coach ({coachTelemetry.daysToJamb}d)</span>
                      </button>
                    );
                  })()}
                </div>
              </div>
            ) : (
              <>
                {activeMessages.map((msg) => {
                  const isUser = msg.role === 'user';

                  if (isUser && msg.attachedQuestion) {
                    const attached = msg.attachedQuestion;
                    return (
                      <div key={msg.id} className="flex justify-end">
                        <article
                          data-testid="assistant-shared-question-copy"
                          className="w-full max-w-[94%] sm:max-w-[82%] rounded-[22px] rounded-br-[6px] bg-white border-2 border-[#6C19E5] p-4 space-y-3 text-[#260559]"
                          style={{ boxShadow: '0 4px 0 #46099E' }}
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="px-2.5 py-0.5 rounded-full bg-[#EFE6FF] text-[#6C19E5] text-[11px] font-extrabold uppercase tracking-wider">
                              Shared Question · {attached.subject}
                              {attached.topic ? ` · ${attached.topic}` : ''}
                            </span>
                            <span className="text-[11px] font-bold text-[#6E5C91]">
                              {formatMessageTime(msg.createdAt)}
                            </span>
                          </div>

                          <div className="text-[16.5px] sm:text-[18px] font-bold text-[#260559] leading-snug">
                            <QuestionStemView
                              question={attached.question}
                              section={attached.section}
                              theme="light"
                              compact
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {(['A', 'B', 'C', 'D'] as const).map((letter) => {
                              const isPicked = attached.selectedOption === letter;
                              const isCorrect = attached.correctOption === letter;
                              return (
                                <div
                                  key={letter}
                                  className={`p-2.5 rounded-[13px] border text-[15px] font-bold flex items-start gap-2 ${
                                    isCorrect
                                      ? 'bg-[#ECFDF5] border-[#059669] text-[#065F46]'
                                      : isPicked
                                      ? 'bg-[#FEF2F2] border-[#DC2626] text-[#991B1B]'
                                      : 'bg-[#FAF7FF] border-[#E7DAFB] text-[#260559]'
                                  }`}
                                >
                                  <span className="w-6 h-6 rounded-md bg-[#6C19E5] text-white text-[12px] font-extrabold flex items-center justify-center shrink-0">
                                    {letter}
                                  </span>
                                  <span className="flex-1 leading-snug">
                                    <QuestionOptionText text={attached.options[letter]} />
                                  </span>
                                </div>
                              );
                            })}
                          </div>

                          <div className="flex flex-wrap gap-2 pt-1">
                            {(
                              [
                                {
                                  id: 'why_wrong',
                                  label:
                                    attached.selectedOption &&
                                    attached.selectedOption !== attached.correctOption
                                      ? `Why ${attached.selectedOption} failed`
                                      : 'Step-by-step',
                                },
                                { id: 'pidgin', label: 'Pidgin breakdown' },
                                { id: 'shortcut', label: 'JAMB shortcut' },
                              ] as const
                            ).map((chip) => (
                              <button
                                key={chip.id}
                                type="button"
                                disabled={isSending}
                                onClick={() => {
                                  const prompt = buildAskSabiPromptFromHandoff(attached, chip.id);
                                  if (chip.id === 'pidgin' && settings.language !== 'pidgin') {
                                    setSettings(saveAssistantSettings({ language: 'pidgin' }));
                                  }
                                  void sendQuestion(prompt, attached.subject, attached.topic);
                                }}
                                className="px-3 py-1.5 rounded-[12px] bg-[#6C19E5] hover:brightness-105 disabled:opacity-50 text-white text-[12px] font-extrabold cursor-pointer"
                              >
                                {chip.label}
                              </button>
                            ))}
                          </div>
                        </article>
                      </div>
                    );
                  }

                  if (isUser) {
                    // USER MESSAGE BUBBLE — CLEAN RIGHT-ANCHORED CARD (NO CLUTTER HEADER)
                    return (
                      <div key={msg.id} className="flex justify-end">
                        <article
                          data-testid="assistant-user-bubble"
                          className="max-w-[86%] sm:max-w-[74%] rounded-[20px] rounded-br-[6px] bg-[#6C19E5] text-white px-4 py-3.5"
                          style={{ boxShadow: '0 3.5px 0 #46099E' }}
                        >
                          <p className="text-[16.5px] sm:text-[18px] font-semibold leading-relaxed whitespace-pre-line break-words">
                            {msg.text}
                          </p>
                          <div className="mt-1 flex justify-end text-[10.5px] font-bold text-[#E6D5FF]/80">
                            <span>{formatMessageTime(msg.createdAt)}</span>
                          </div>
                        </article>
                      </div>
                    );
                  }

                  // SABI AI RESPONSE BUBBLE — CLEAN LEFT-ANCHORED CARD WITH RICH VISUALS & SMART PRACTICE DIRECTORY
                  const prepDir = msg.preparedDirectory;
                  const previewQuestion = prepDir?.questions?.[0];
                  const previewAnswerKey = previewQuestion ? `${msg.id}::${previewQuestion.id}` : '';
                  const pickedInlineOption = previewAnswerKey
                    ? inlineDirectoryAnswers[previewAnswerKey] || null
                    : null;

                  return (
                    <div key={msg.id} className="flex justify-start">
                      <div className="flex items-start gap-2.5 max-w-[96%] sm:max-w-[86%]">
                        <div
                          className="w-8 h-8 rounded-[11px] bg-[#2A085E] text-[#FFE824] flex items-center justify-center shrink-0 mt-1"
                          style={{ boxShadow: '0 2.5px 0 #170338' }}
                        >
                          <SabiBrandEmblem size={16} strokeWidth={2.4} />
                        </div>

                        <article
                          data-testid="assistant-ai-bubble"
                          className="rounded-[22px] rounded-bl-[6px] bg-white border border-[#EDE3FC] px-4 py-4 min-w-0 flex-1"
                          style={{ boxShadow: '0 4px 0 #E2C700' }}
                        >
                          <SafeAssistantMessageBody text={msg.text} />

                          {/* PHASE 9: SABI AI PREPARED QUESTIONS & SMART PRACTICE DIRECTORY CARD */}
                          {prepDir && prepDir.questions.length > 0 && (
                            <div
                              data-testid="assistant-prepared-practice-directory"
                              className="mt-4 rounded-[18px] bg-[#F6F0FF] border-2 border-[#6C19E5] p-3.5 sm:p-4 space-y-3"
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="px-2.5 py-1 rounded-full bg-[#2A085E] text-[#FFE824] text-[11.5px] font-extrabold uppercase tracking-wide inline-flex items-center gap-1.5">
                                  <Zap size={12} />
                                  <span>
                                    Smart Practice Directory Ready · {prepDir.questions.length}Q
                                  </span>
                                </span>
                                <span className="px-2.5 py-0.5 rounded-full bg-white text-[#6C19E5] text-[12px] font-extrabold">
                                  {prepDir.subjectLabel} · {prepDir.topicLabel}
                                </span>
                              </div>

                              {previewQuestion && (
                                <div className="rounded-[15px] bg-white border border-[#E2D4FA] p-3.5 space-y-2.5">
                                  <div className="text-[11.5px] font-extrabold uppercase tracking-wider text-[#6C19E5]">
                                    Question 1 Preview (Test Yourself Here or Open Full Directory)
                                  </div>
                                  <div className="text-[17.5px] sm:text-[19px] font-bold text-[#260559] leading-snug">
                                    <QuestionStemView
                                      question={previewQuestion.question}
                                      theme="light"
                                      compact
                                    />
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    {(['A', 'B', 'C', 'D'] as const).map((letter) => {
                                      const isPicked = pickedInlineOption === letter;
                                      const isRight = previewQuestion.answer === letter;
                                      const showVerdict = Boolean(pickedInlineOption);
                                      return (
                                        <button
                                          key={letter}
                                          type="button"
                                          onClick={() => {
                                            if (!pickedInlineOption && previewAnswerKey) {
                                              playTapSafe();
                                              setInlineDirectoryAnswers((prev) => ({
                                                ...prev,
                                                [previewAnswerKey]: letter,
                                              }));
                                            }
                                          }}
                                          className={`p-3 rounded-[14px] border-2 text-left text-[16px] sm:text-[17px] font-bold flex items-start gap-2.5 cursor-pointer transition-colors ${
                                            !showVerdict
                                              ? 'bg-[#FAF7FF] border-[#E7DAFB] hover:border-[#6C19E5] text-[#260559]'
                                              : isRight
                                              ? 'bg-[#ECFDF5] border-[#059669] text-[#065F46]'
                                              : isPicked
                                              ? 'bg-[#FEF2F2] border-[#DC2626] text-[#991B1B]'
                                              : 'bg-white border-[#EEE7FA] text-[#6E5C91]'
                                          }`}
                                        >
                                          <span className="w-7 h-7 rounded-lg bg-[#6C19E5] text-white text-[13px] font-extrabold flex items-center justify-center shrink-0">
                                            {letter}
                                          </span>
                                          <span className="flex-1 leading-snug">
                                            <QuestionOptionText text={previewQuestion.options[letter]} />
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>

                                  {pickedInlineOption && (
                                    <div className="rounded-[14px] bg-[#FAF7FF] border border-[#E2D4FA] p-3.5 text-[16px] sm:text-[17px] font-semibold text-[#260559] leading-relaxed">
                                      <strong className="font-extrabold text-[#6C19E5]">
                                        {pickedInlineOption === previewQuestion.answer
                                          ? `Correct (${previewQuestion.answer})! `
                                          : `Verified Answer is ${previewQuestion.answer}: `}
                                      </strong>
                                      <QuestionExplanationText
                                        text={
                                          settings.language === 'pidgin'
                                            ? previewQuestion.explanationPidgin ||
                                              previewQuestion.explanationFull
                                            : previewQuestion.explanationFull ||
                                              previewQuestion.explanationShort
                                        }
                                      />
                                    </div>
                                  )}
                                </div>
                              )}

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                <button
                                  type="button"
                                  data-testid="launch-prepared-smart-practice-btn"
                                  onClick={() => handleOpenPreparedDirectoryInSmartPractice(prepDir)}
                                  className="flex-1 py-3 px-4 rounded-[14px] bg-[#6C19E5] hover:brightness-105 text-white text-[14px] font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:translate-y-[1px]"
                                  style={{ boxShadow: '0 3.5px 0 #46099E' }}
                                >
                                  <Zap size={16} />
                                  <span>
                                    Open Smart Practice Directory ({prepDir.questions.length}Q)
                                  </span>
                                  <ArrowRight size={16} />
                                </button>
                              </div>
                            </div>
                          )}

                          {/* STAGE 4: GOOGLE SEARCH GROUNDING CITATIONS */}
                          {msg.groundingSources && msg.groundingSources.length > 0 && (
                            <div
                              data-testid="assistant-grounding-sources"
                              className="mt-3 rounded-[14px] bg-[#FAF7FF] border border-[#E5D9FB] p-3 space-y-2"
                            >
                              <div className="flex items-center gap-1.5 text-[11.5px] font-extrabold uppercase tracking-wider text-[#6C19E5]">
                                <Globe size={13} />
                                <span>Verified Web Sources</span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {msg.groundingSources.map((src) => (
                                  <a
                                    key={src.url}
                                    href={src.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-2.5 py-1 rounded-[10px] bg-white border border-[#DECFFC] hover:border-[#6C19E5] text-[#260559] text-[12px] font-bold inline-flex items-center gap-1.5 max-w-full"
                                  >
                                    <span className="truncate max-w-[180px] sm:max-w-[240px]">
                                      {src.domain || src.title}
                                    </span>
                                    <ExternalLink size={11} className="text-[#6C19E5] shrink-0" />
                                  </a>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* STAGE 4: CONTEXTUAL SMART / CUSTOM / CBT LAUNCHER CARDS */}
                          {msg.launcherCards && msg.launcherCards.length > 0 && (
                            <div
                              data-testid="assistant-action-launchers"
                              className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2"
                            >
                              {msg.launcherCards.map((card) => (
                                <button
                                  key={card.id}
                                  type="button"
                                  data-testid={`assistant-launcher-card-${card.kind}`}
                                  onClick={() => {
                                    playTapSafe();
                                    navigate(card.route);
                                  }}
                                  className={`rounded-[14px] border p-2.5 text-left transition-all cursor-pointer flex flex-col justify-between gap-1.5 ${
                                    card.kind === 'smart'
                                      ? 'bg-[#F6F0FF] border-[#D7C3FA] hover:border-[#6C19E5]'
                                      : card.kind === 'cbt'
                                      ? 'bg-[#FFFDF0] border-[#F3D75B] hover:border-[#D97706]'
                                      : 'bg-[#FAF7FF] border-[#E7DAFB] hover:border-[#6C19E5]'
                                  }`}
                                >
                                  <div>
                                    <div className="text-[12.5px] font-extrabold text-[#260559] leading-tight flex items-center gap-1.5">
                                      {card.kind === 'smart' ? (
                                        <Zap size={13} className="text-[#6C19E5] shrink-0" />
                                      ) : card.kind === 'cbt' ? (
                                        <Target size={13} className="text-[#B45309] shrink-0" />
                                      ) : (
                                        <SlidersHorizontal size={13} className="text-[#6C19E5] shrink-0" />
                                      )}
                                      <span className="truncate">{card.title}</span>
                                    </div>
                                    <p className="mt-0.5 text-[11px] font-semibold text-[#6E5C91] leading-snug">
                                      {card.subtitle}
                                    </p>
                                  </div>
                                  <span className="text-[11px] font-extrabold text-[#6C19E5] inline-flex items-center gap-1">
                                    <span>{card.ctaLabel}</span>
                                    <ArrowRight size={11} />
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}

                          <div className="mt-3 pt-2 border-t border-[#F3EEFD] flex items-center justify-between gap-2 flex-wrap text-[11.5px] font-bold text-[#7B689E]">
                            <span>{formatMessageTime(msg.createdAt)}</span>
                            <div className="flex items-center gap-1.5">
                              {!prepDir && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleLaunchSmartPracticeTopicDrill(
                                      chatDrillCount,
                                      msg.topic || activeTopic || undefined,
                                      msg.subject !== 'All Subjects' ? msg.subject : undefined
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-[#F5F0FF] text-[#6C19E5] hover:bg-[#EAE0FE] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Zap size={12} />
                                  <span>Smart Practice</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleCopyMessage(msg)}
                                aria-label="Copy SABI answer"
                                className="px-2 py-1 rounded-lg text-[#6E5C91] hover:bg-[#F5F0FF] hover:text-[#6C19E5] inline-flex items-center gap-1 cursor-pointer"
                              >
                                {copiedMsgId === msg.id ? (
                                  <>
                                    <Check size={13} className="text-[#059669]" />
                                    <span className="text-[#059669]">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy size={13} />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        </article>
                      </div>
                    </div>
                  );
                })}

                {isSending && (
                  <div className="flex justify-start">
                    <div className="flex items-start gap-2.5 max-w-[96%] sm:max-w-[86%]">
                      <div
                        className="w-8 h-8 rounded-[11px] bg-[#2A085E] text-[#FFE824] flex items-center justify-center shrink-0"
                        style={{ boxShadow: '0 2.5px 0 #170338' }}
                      >
                        <SabiBrandEmblem size={16} strokeWidth={2.4} />
                      </div>
                      <div
                        data-testid="assistant-streaming-bubble"
                        className="rounded-[20px] rounded-bl-[6px] bg-white px-4 py-3 min-w-0 flex-1"
                        style={{ boxShadow: '0 3.5px 0 #E2C700' }}
                      >
                        {streamingPreviewText ? (
                          <div className="space-y-2">
                            <SafeAssistantMessageBody text={streamingPreviewText} />
                            <div className="text-[11.5px] font-extrabold text-[#6C19E5] animate-pulse">
                              Streaming reply...
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2.5 text-[14px] font-extrabold text-[#6C19E5]">
                            <span className="inline-flex gap-1">
                              <span className="w-2 h-2 rounded-full bg-[#6C19E5] animate-bounce" />
                              <span
                                className="w-2 h-2 rounded-full bg-[#6C19E5] animate-bounce"
                                style={{ animationDelay: '120ms' }}
                              />
                              <span
                                className="w-2 h-2 rounded-full bg-[#6C19E5] animate-bounce"
                                style={{ animationDelay: '240ms' }}
                              />
                            </span>
                            <span>SABI is thinking...</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* ACTIONABLE ERROR / AUTH / OUT-OF-CREDITS BANNER */}
            {errorBanner && (
              <div
                role="alert"
                className={`rounded-[20px] p-4 border-[2px] space-y-3 ${
                  errorBanner.kind === 'credits'
                    ? 'bg-[#FFFDF2] border-[#F59E0B]'
                    : errorBanner.kind === 'auth'
                    ? 'bg-white border-[#6C19E5]'
                    : 'bg-[#FFF5F5] border-[#EF4444]'
                }`}
                style={{ boxShadow: '0 4px 0 #E2C700' }}
              >
                <div className="flex items-start gap-2.5">
                  {errorBanner.kind === 'auth' ? (
                    <Lock size={18} className="text-[#6C19E5] shrink-0 mt-0.5" />
                  ) : errorBanner.kind === 'credits' ? (
                    <Gem size={18} className="text-[#B45309] shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle size={18} className="text-[#DC2626] shrink-0 mt-0.5" />
                  )}
                  <p className="text-[13.5px] font-bold text-[#260559] leading-snug">
                    {errorBanner.message}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {errorBanner.kind === 'credits' && (
                    <>
                      <button
                        type="button"
                        onClick={() => navigate('/subscriptions')}
                        className="px-3.5 py-2 rounded-[12px] bg-[#6C19E5] text-white text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                        style={{ boxShadow: '0 3px 0 #46099E' }}
                      >
                        <Gem size={14} />
                        <span>Get Credits</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('/practice')}
                        className="px-3.5 py-2 rounded-[12px] bg-[#F5F0FF] text-[#260559] text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Zap size={14} className="text-[#6C19E5]" />
                        <span>Earn XP</span>
                      </button>
                    </>
                  )}

                  {errorBanner.kind === 'auth' && (
                    <button
                      type="button"
                      onClick={() => navigate('/auth/sign-in')}
                      className="px-4 py-2 rounded-[12px] bg-[#6C19E5] text-white text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                      style={{ boxShadow: '0 3px 0 #46099E' }}
                    >
                      <span>Sign In</span>
                      <ArrowRight size={14} />
                    </button>
                  )}

                  {errorBanner.kind === 'server' && errorBanner.retryPrompt && (
                    <button
                      type="button"
                      onClick={() => void sendQuestion(errorBanner.retryPrompt!)}
                      className="px-3.5 py-2 rounded-[12px] bg-[#2A085E] text-[#FFE824] text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw size={13} />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            <div ref={threadEndRef} />
          </div>
        </main>

        {/* ================================================================= */}
        {/* 4. BALANCED KEYBOARD-SAFE COMPOSER (ENTER = NEWLINE, SEND = TAP)  */}
        {/* ================================================================= */}
        <footer
          data-testid="assistant-composer-footer"
          className={`relative z-20 shrink-0 px-3 sm:px-6 lg:px-8 pt-1.5 ${
            keyboardOpen ? 'pb-2' : 'pb-safe-footer'
          } bg-[#FFE824]/95 border-t border-[#E5CA00]/55`}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion(inputText);
            }}
            className="max-w-[960px] mx-auto"
          >
            <div
              className="rounded-[22px] bg-white border-[2px] border-[#E7DAFB] focus-within:border-[#6C19E5] px-3 py-1.5 flex items-end gap-2"
              style={{ boxShadow: '0 3.5px 0 #E2C700' }}
            >
              <textarea
                ref={inputRef}
                rows={1}
                maxLength={1000}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                enterKeyHint="enter"
                placeholder={
                  settings.language === 'pidgin'
                    ? 'Ask SABI anything...'
                    : 'Ask SABI anything...'
                }
                aria-label="Message SABI AI"
                data-testid="assistant-chat-textarea"
                className="flex-1 resize-none max-h-[132px] min-h-[44px] bg-transparent py-2 text-[15.5px] font-semibold text-[#260559] placeholder:text-[#8A77AE] focus:outline-none leading-snug overflow-y-auto"
              />

              <button
                type="submit"
                disabled={isSending || !inputText.trim()}
                aria-label="Send message to SABI Assistant"
                data-testid="assistant-send-btn"
                className="w-[44px] h-[44px] rounded-[14px] bg-[#6C19E5] hover:brightness-105 disabled:opacity-40 disabled:cursor-not-allowed text-white flex items-center justify-center shrink-0 transition-transform active:translate-y-[1px] cursor-pointer"
                style={{ boxShadow: '0 3px 0 #46099E' }}
              >
                <Send size={18} strokeWidth={2.5} />
              </button>
            </div>
          </form>
        </footer>
      </div>
    </SabiAppChrome>
  );
}
