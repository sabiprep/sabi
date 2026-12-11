import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, Lock, Sparkles, Star } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import confetti from 'canvas-confetti';
import {
  CURRENT_CLASS_OPTIONS,
  JAMB_ATTEMPT_OPTIONS,
  LANGUAGE_STYLE_OPTIONS,
  ONBOARDING_QUESTIONS,
  TARGET_SCORE_PRESETS,
  WONDERLAND_ONBOARDING_SUBJECTS,
  YEARS_OUT_OF_SCHOOL_OPTIONS,
} from '../data/onboardingQuestions';
import {
  SabiGraduationBooksIllustration,
  SabiOnboardingMascot,
} from '../components/common/SabiWonderlandShell';
import MathText from '../components/MathText';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { apiPostJson } from '../utils/apiClient';
import { readScopedItem, removeScopedItem, writeScopedItem } from '../utils/accountStorage';
import { saveAssistantSettings } from '../utils/sabiAssistantStore';
import { sound } from '../utils/soundEffects';
import {
  getDynamicTroubleTopicsForWeakSubjects,
  initializeAiPracticeConfigFromOnboarding,
  loadPracticeAiConfig,
  type SabiPracticeAiConfig,
} from '../utils/sabiAiPracticeConfig';

export interface WonderlandOnboardingAnswers {
  fullName: string;
  chosenSubjects: string[]; // Canonical JAMB subject names (4 items, English Language first)
  currentClass: string;
  attempts: string;
  yearsOutOfSchool?: string;
  targetCourse: string;
  targetUniversity: string;
  targetScore?: number;
  subjectConfidence: Record<string, number>;
  prioritySubject: string;
  prioritySubjects: string[];
  struggleType: string;
  troubleTopic: string;
  troubleTopics: string[];
  studyStyle: string;
  dailyStudyHours: string;
  explanationPreference: string;
  languagePreference?: 'english' | 'mixed' | 'pidgin';
}

const DRAFT_STORAGE_KEY = 'sabi_onboarding_wonderland_v3_draft';
const COMPLETED_STORAGE_KEY = 'sabi_onboarding_v3_answers';
const LEGACY_STORAGE_KEY = 'sabi_onboarding_v2_answers';
const SUBMISSION_KEY = 'sabi_onboarding_submission_key';

const DEFAULT_ANSWERS: WonderlandOnboardingAnswers = {
  fullName: '',
  chosenSubjects: ['English Language'],
  currentClass: '',
  attempts: '',
  targetCourse: '',
  targetUniversity: '',
  targetScore: undefined,
  subjectConfidence: {},
  prioritySubject: '',
  prioritySubjects: [],
  struggleType: '',
  troubleTopic: '',
  troubleTopics: [],
  studyStyle: '',
  dailyStudyHours: '',
  explanationPreference: '',
  languagePreference: 'english',
};

function loadSavedOnboardingAnswers(): WonderlandOnboardingAnswers {
  if (typeof window === 'undefined') return DEFAULT_ANSWERS;
  try {
    const savedName = readScopedItem('sabi_user_name') || '';
    const raw =
      readScopedItem(DRAFT_STORAGE_KEY) ||
      readScopedItem(COMPLETED_STORAGE_KEY) ||
      readScopedItem(LEGACY_STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_ANSWERS,
        fullName: savedName && savedName !== 'Candidate' ? savedName : '',
      };
    }
    const { ai_config: _aiCfg, live_progress: _liveProg, ...parsed } = JSON.parse(raw);
    const rawSubjects = Array.isArray(parsed.chosenSubjects)
      ? parsed.chosenSubjects.filter((s: unknown) => typeof s === 'string' && s.trim())
      : ['English Language'];
    const normalizedSubjects = [
      'English Language',
      ...rawSubjects.filter((s: string) => s !== 'English Language'),
    ].slice(0, 4);

    const rawPrioritySubjects: string[] = Array.isArray(parsed.prioritySubjects)
      ? parsed.prioritySubjects.filter(
          (s: unknown): s is string =>
            typeof s === 'string' && normalizedSubjects.includes(s)
        )
      : typeof parsed.prioritySubject === 'string' &&
        normalizedSubjects.includes(parsed.prioritySubject)
      ? [parsed.prioritySubject]
      : [];

    const rawTroubleTopics: string[] = Array.isArray(parsed.troubleTopics)
      ? parsed.troubleTopics.filter(
          (t: unknown): t is string => typeof t === 'string' && t.trim().length > 0
        )
      : typeof parsed.troubleTopic === 'string' && parsed.troubleTopic.trim()
      ? parsed.troubleTopic
          .split(',')
          .map((t: string) => t.trim())
          .filter(Boolean)
      : [];

    return {
      ...DEFAULT_ANSWERS,
      ...parsed,
      fullName:
        parsed.fullName ||
        (savedName && savedName !== 'Candidate' ? savedName : 'Candidate'),
      chosenSubjects: normalizedSubjects,
      prioritySubjects: rawPrioritySubjects,
      prioritySubject: rawPrioritySubjects[0] || parsed.prioritySubject || '',
      troubleTopics: rawTroubleTopics,
      troubleTopic:
        (typeof parsed.troubleTopic === 'string' && parsed.troubleTopic.trim()) ||
        rawTroubleTopics.join(', '),
      subjectConfidence:
        parsed.subjectConfidence && typeof parsed.subjectConfidence === 'object'
          ? parsed.subjectConfidence
          : {},
    };
  } catch {
    return DEFAULT_ANSWERS;
  }
}

/**
 * Helper to convert a canonical subject name to the display label shown on the Onboarding UI
 */
function getSubjectDisplayLabel(canonicalName: string): string {
  const found = WONDERLAND_ONBOARDING_SUBJECTS.find(
    item => item.canonicalName === canonicalName
  );
  return found ? found.displayLabel : canonicalName;
}

/**
 * SCREEN 4 (`/onboarding` & `/onboarding/:step`): SABI WONDERLAND ONBOARDING
 * Built 1:1 from the uploaded Onboarding UI reference screens (00a, 00b, 00c)
 * with the 4 excluded questions removed (Exam Timeline, Motivation, Study Environment, Language Style).
 */
export function Screen4OnboardingWonderland() {
  const { step } = useParams<{ step?: string }>();
  const navigate = useNavigate();
  const { markOnboardingCompleted, refreshProfile, profile } = useAuth();

  const totalSteps = ONBOARDING_QUESTIONS.length;
  const parsedStep = step ? Number(step) : 1;
  const isCompletedView = step === 'complete';
  const currentStep = isCompletedView
    ? totalSteps
    : Number.isInteger(parsedStep) && parsedStep >= 1 && parsedStep <= totalSteps
    ? parsedStep
    : 1;

  const question = ONBOARDING_QUESTIONS[currentStep - 1];

  const [answers, setAnswers] = useState<WonderlandOnboardingAnswers>(
    loadSavedOnboardingAnswers
  );
  const [priorityManuallyEdited, setPriorityManuallyEdited] = useState<boolean>(() => {
    const initial = loadSavedOnboardingAnswers();
    return Array.isArray(initial.prioritySubjects) && initial.prioritySubjects.length > 0;
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [generatedAiConfig, setGeneratedAiConfig] = useState<SabiPracticeAiConfig | null>(null);

  useEffect(() => {
    const reloaded = loadSavedOnboardingAnswers();
    setAnswers(reloaded);
    setPriorityManuallyEdited(
      Array.isArray(reloaded.prioritySubjects) && reloaded.prioritySubjects.length > 0
    );
  }, [profile?.id]);

  // Sync native Android status bar to #FFE51E yellow
  useEffect(() => {
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
      StatusBar.setBackgroundColor({ color: '#FFE51E' }).catch(() => {});
      StatusBar.setStyle({ style: Style.Light }).catch(() => {});
    }
  }, []);

  // Normalize invalid step parameter
  useEffect(() => {
    if (
      !isCompletedView &&
      step !== undefined &&
      (!Number.isInteger(parsedStep) || parsedStep < 1 || parsedStep > totalSteps)
    ) {
      navigate('/onboarding/1', { replace: true });
    }
  }, [isCompletedView, navigate, parsedStep, step, totalSteps]);

  // Persist draft answers on every change
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      writeScopedItem(DRAFT_STORAGE_KEY, JSON.stringify(answers));
    } catch {
      // Ignore storage quota issues
    }
  }, [answers]);

  const selectedSubjects = answers.chosenSubjects;
  const additionalPickedCount = Math.max(0, selectedSubjects.length - 1);

  const updateAnswer = <K extends keyof WonderlandOnboardingAnswers>(
    key: K,
    value: WonderlandOnboardingAnswers[K]
  ) => {
    try {
      sound.playTap();
    } catch {
      // ignore audio errors
    }
    setSubmitError(null);
    setAnswers(prev => {
      const next: WonderlandOnboardingAnswers = {
        ...prev,
        [key]: value,
      };
      if (key === 'currentClass' && value !== 'Out of school / re-sitting') {
        next.yearsOutOfSchool = undefined;
      }
      return next;
    });
  };

  const handleToggleSubject = (canonicalName: string) => {
    if (canonicalName === 'English Language') return;
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    setAnswers(prev => {
      const current = prev.chosenSubjects || ['English Language'];
      const exists = current.includes(canonicalName);
      let nextSubjects: string[];
      if (exists) {
        nextSubjects = current.filter(item => item !== canonicalName);
      } else if (current.length < 4) {
        nextSubjects = [...current, canonicalName];
      } else {
        // Already picked 3 additional subjects; replace the last picked subject or keep as is
        return prev;
      }

      const normalized = [
        'English Language',
        ...nextSubjects.filter(item => item !== 'English Language'),
      ];

      // Clean up confidence and prioritySubjects if a subject was deselected
      const nextConfidence: Record<string, number> = {};
      for (const subj of normalized) {
        if (prev.subjectConfidence[subj]) {
          nextConfidence[subj] = prev.subjectConfidence[subj];
        }
      }
      const nextPrioritySubjects = (prev.prioritySubjects || []).filter((s) =>
        normalized.includes(s)
      );
      const nextPriority =
        nextPrioritySubjects[0] ||
        (normalized.includes(prev.prioritySubject) ? prev.prioritySubject : '');

      return {
        ...prev,
        chosenSubjects: normalized,
        subjectConfidence: nextConfidence,
        prioritySubjects: nextPrioritySubjects,
        prioritySubject: nextPriority,
      };
    });
  };

  const handleTogglePrioritySubject = (canonicalSubject: string) => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    setSubmitError(null);
    setPriorityManuallyEdited(true);
    setAnswers((prev) => {
      const currentList =
        Array.isArray(prev.prioritySubjects) && prev.prioritySubjects.length > 0
          ? prev.prioritySubjects.filter((s) => prev.chosenSubjects.includes(s))
          : prev.prioritySubject && prev.chosenSubjects.includes(prev.prioritySubject)
          ? [prev.prioritySubject]
          : [];

      const exists = currentList.includes(canonicalSubject);
      const nextList = exists
        ? currentList.filter((s) => s !== canonicalSubject)
        : [...currentList, canonicalSubject];

      // Filter troubleTopics so they stay aligned with the newly selected weak subjects (unless custom typed)
      const dynamicGroups = getDynamicTroubleTopicsForWeakSubjects(
        nextList,
        prev.chosenSubjects
      );
      const allowedCatalogTopics = new Set(
        dynamicGroups.flatMap((g) => g.topics.map((t) => t.toLowerCase()))
      );
      const filteredTroubleTopics = (prev.troubleTopics || []).filter((t) =>
        allowedCatalogTopics.has(t.toLowerCase())
      );

      return {
        ...prev,
        prioritySubjects: nextList,
        prioritySubject: nextList[0] || '',
        troubleTopics: filteredTroubleTopics,
        troubleTopic:
          filteredTroubleTopics.length > 0
            ? filteredTroubleTopics.join(', ')
            : prev.troubleTopics?.length
            ? ''
            : prev.troubleTopic,
      };
    });
  };

  const handleToggleTroubleTopic = (topic: string) => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    setSubmitError(null);
    setAnswers((prev) => {
      const currentTopics = Array.isArray(prev.troubleTopics) ? prev.troubleTopics : [];
      const exists = currentTopics.some((t) => t.toLowerCase() === topic.toLowerCase());
      const nextTopics = exists
        ? currentTopics.filter((t) => t.toLowerCase() !== topic.toLowerCase())
        : [...currentTopics, topic];

      return {
        ...prev,
        troubleTopics: nextTopics,
        troubleTopic: nextTopics.join(', '),
      };
    });
  };

  const handleSetConfidence = (canonicalSubject: string, rating: number) => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    setAnswers(prev => {
      const nextConfidence = {
        ...prev.subjectConfidence,
        [canonicalSubject]: rating,
      };
      if (priorityManuallyEdited) {
        return {
          ...prev,
          subjectConfidence: nextConfidence,
        };
      }
      const weakFromConfidence = (prev.chosenSubjects || []).filter((subj) => {
        const score = nextConfidence[subj];
        return typeof score === 'number' && score >= 1 && score <= 2;
      });
      return {
        ...prev,
        subjectConfidence: nextConfidence,
        prioritySubjects: weakFromConfidence,
        prioritySubject: weakFromConfidence[0] || '',
      };
    });
  };

  const activeWeakSubjects = useMemo(() => {
    if (Array.isArray(answers.prioritySubjects) && answers.prioritySubjects.length > 0) {
      return answers.prioritySubjects.filter((s) => selectedSubjects.includes(s));
    }
    if (answers.prioritySubject && selectedSubjects.includes(answers.prioritySubject)) {
      return [answers.prioritySubject];
    }
    return [];
  }, [answers.prioritySubject, answers.prioritySubjects, selectedSubjects]);

  const dynamicTroubleTopicGroups = useMemo(
    () => getDynamicTroubleTopicsForWeakSubjects(activeWeakSubjects, selectedSubjects),
    [activeWeakSubjects, selectedSubjects]
  );

  // Validate whether the active step is complete and CONTINUE is enabled
  const canContinue = useMemo(() => {
    if (isCompletedView) return true;
    switch (question.key) {
      case 'chosenSubjects':
        return selectedSubjects.length === 4;
      case 'academicStatus': {
        const needsYearsOut = answers.currentClass === 'Out of school / re-sitting';
        const hasYearsOut = Boolean(answers.yearsOutOfSchool && answers.yearsOutOfSchool.trim());
        return Boolean(
          answers.currentClass.trim() &&
            answers.attempts.trim() &&
            (!needsYearsOut || hasYearsOut)
        );
      }
      case 'targetCourse': {
        const scoreOk =
          answers.targetScore === undefined ||
          (Number.isFinite(answers.targetScore) &&
            answers.targetScore >= 160 &&
            answers.targetScore <= 400);
        return Boolean(
          answers.targetCourse.trim().length >= 2 &&
            answers.targetUniversity.trim().length >= 2 &&
            scoreOk
        );
      }
      case 'subjectConfidence':
        return (
          selectedSubjects.length === 4 &&
          selectedSubjects.every(
            subj =>
              Number.isInteger(answers.subjectConfidence[subj]) &&
              answers.subjectConfidence[subj] >= 1 &&
              answers.subjectConfidence[subj] <= 5
          )
        );
      case 'prioritySubject':
        return activeWeakSubjects.length >= 1;
      case 'struggleType':
        return Boolean(answers.struggleType.trim());
      case 'troubleTopic':
        return Boolean(
          (Array.isArray(answers.troubleTopics) && answers.troubleTopics.length > 0) ||
            answers.troubleTopic.trim().length >= 2
        );
      case 'studyStyle':
        return Boolean(answers.studyStyle.trim());
      case 'dailyStudyHours':
        return Boolean(answers.dailyStudyHours.trim());
      case 'explanationPreference':
        return Boolean(answers.explanationPreference.trim());
      default:
        return false;
    }
  }, [activeWeakSubjects.length, answers, isCompletedView, question.key, selectedSubjects]);

  const handleCompleteOnboarding = async () => {
    setSubmitError(null);
    setSubmitting(true);

    const resolvedName =
      profile?.full_name ||
      (typeof window !== 'undefined' && readScopedItem('sabi_user_name')) ||
      answers.fullName ||
      'Candidate';

    const cleanTargetScore =
      typeof answers.targetScore === 'number' &&
      Number.isFinite(answers.targetScore) &&
      answers.targetScore >= 160 &&
      answers.targetScore <= 400
        ? Math.round(answers.targetScore)
        : undefined;
    const cleanLanguage = answers.languagePreference || 'english';

    const finalPayload: WonderlandOnboardingAnswers = {
      ...answers,
      fullName: resolvedName.trim().length >= 2 ? resolvedName.trim() : 'Candidate',
      chosenSubjects: selectedSubjects,
      languagePreference: cleanLanguage,
      ...(cleanTargetScore !== undefined ? { targetScore: cleanTargetScore } : {}),
    };
    if (cleanTargetScore === undefined) {
      delete finalPayload.targetScore;
    }

    try {
      // 1. Run SABI AI Configuration Engine directly from the candidate's onboarding profile
      const configuredAi = await initializeAiPracticeConfigFromOnboarding(finalPayload);
      const serverPayload = {
        ...finalPayload,
        ai_config: configuredAi,
      };

      // 2. Validate and persist to backend for the authenticated Supabase session BEFORE marking complete.
      // Never mark onboarding completed locally unless the server confirms persistence (2xx).
      const { data: userLookup } = await supabase.auth
        .getUser()
        .catch(() => ({ data: null }));
      let activeUser = userLookup?.user ?? null;
      if (!activeUser?.id) {
        const { data: sessionLookup } = await supabase.auth
          .getSession()
          .catch(() => ({ data: null }));
        activeUser = sessionLookup?.session?.user ?? null;
      }

      if (!activeUser?.id) {
        setSubmitting(false);
        setSubmitError(
          'Your session expired before we could save your profile. Please sign in again and retry.'
        );
        return;
      }

      const submissionKey =
        readScopedItem(SUBMISSION_KEY) || crypto.randomUUID();
      writeScopedItem(SUBMISSION_KEY, submissionKey);

      const saveRes = await apiPostJson('/api/profile/onboarding', {
        questionSetVersion: 'v3',
        submissionKey,
        ...(cleanTargetScore !== undefined ? { targetScore: cleanTargetScore } : {}),
        languagePreference: cleanLanguage,
        onboardingAnswers: serverPayload,
        registeredSubjects: selectedSubjects,
      });

      if (!saveRes.ok) {
        setSubmitting(false);
        if (saveRes.status === 0) {
          setSubmitError(
            'Could not reach SABI servers to save your profile. Check your internet connection — your answers are preserved, tap Retry to save.'
          );
        } else if (saveRes.status === 401 || saveRes.status === 403) {
          setSubmitError(
            saveRes.data?.error ||
              'Your session expired while saving your profile. Please sign in again or tap Retry.'
          );
        } else if (saveRes.status >= 500) {
          setSubmitError(
            saveRes.data?.error ||
              'SABI servers are temporarily busy and could not confirm your profile save. Your answers are safe — please tap Retry.'
          );
        } else {
          setSubmitError(
            saveRes.data?.error ||
              'Could not validate your onboarding answers. Please check your entries and try again.'
          );
        }
        return;
      }

      removeScopedItem(SUBMISSION_KEY, { mirrorUnscoped: true });
      writeScopedItem(COMPLETED_STORAGE_KEY, JSON.stringify(finalPayload), { mirrorUnscoped: true });
      writeScopedItem(LEGACY_STORAGE_KEY, JSON.stringify(finalPayload), { mirrorUnscoped: true });
      writeScopedItem('sabi_onboarding_completed', 'true', { mirrorUnscoped: true });
      removeScopedItem(DRAFT_STORAGE_KEY, { mirrorUnscoped: true });
      saveAssistantSettings({
        language: cleanLanguage === 'pidgin' ? 'pidgin' : 'english',
        explanationDepth: /brief|straight/i.test(finalPayload.explanationPreference)
          ? 'short'
          : 'detailed',
      });
      setGeneratedAiConfig(configuredAi);

      markOnboardingCompleted(serverPayload, selectedSubjects);
      await refreshProfile().catch(() => null);

      try {
        sound.playSuccess();
        confetti({ particleCount: 70, spread: 65, origin: { y: 0.6 } });
      } catch {
        // ignore
      }

      setSubmitting(false);
      navigate('/onboarding/complete');
    } catch (err: any) {
      setSubmitting(false);
      setSubmitError(
        err?.message || 'Could not save your onboarding profile. Please try again.'
      );
    }
  };

  const handleContinue = () => {
    if (!canContinue || submitting) return;
    if (currentStep < totalSteps) {
      navigate(`/onboarding/${currentStep + 1}`);
    } else {
      void handleCompleteOnboarding();
    }
  };

  const handleBack = () => {
    if (isCompletedView) {
      navigate(`/onboarding/${totalSteps}`);
      return;
    }
    if (currentStep > 1) {
      navigate(`/onboarding/${currentStep - 1}`);
    } else {
      navigate('/welcome');
    }
  };

  const progressPercentage = isCompletedView
    ? 100
    : Math.max(12, Math.round((currentStep / totalSteps) * 100));

  const ratedConfidenceCount = selectedSubjects.filter(
    subj =>
      Number.isInteger(answers.subjectConfidence[subj]) &&
      answers.subjectConfidence[subj] >= 1
  ).length;

  return (
    <div
      className="relative min-h-[100dvh] w-full overflow-x-clip bg-[#FFE824] text-[#260559] flex flex-col justify-between select-none pt-safe pb-safe"
      style={{
        fontFamily: "'Plus Jakarta Sans', sans-serif",
        background: 'linear-gradient(180deg, #FFEC2E 0%, #FFE61E 60%, #FFE014 100%)',
      }}
    >
      {/* ================================================================= */}
      {/* DECORATIVE BACKGROUND SHAPES (Matches Uploaded Screens 00a/00b/00c) */}
      {/* ================================================================= */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        {/* Bottom-Left Soft Cream-Yellow Hollow Circle Ring */}
        <div
          className="absolute -left-[68px] bottom-[118px] sm:bottom-[135px] w-[176px] h-[176px] sm:w-[196px] sm:h-[196px] rounded-full"
          style={{
            border: '21px solid rgba(255, 248, 178, 0.78)',
          }}
        />

        {/* Bottom-Right Warm Orange Circle Dome Behind CONTINUE Button */}
        <div
          className="absolute -right-[42px] -bottom-[56px] w-[205px] h-[205px] sm:w-[235px] sm:h-[235px] rounded-full"
          style={{
            background: 'linear-gradient(145deg, #FFA71A 0%, #FB8C00 100%)',
          }}
        />
      </div>

      {/* ================================================================= */}
      {/* FOREGROUND ONBOARDING CONTAINER (Mobile APK & Desktop Responsive) */}
      {/* ================================================================= */}
      <main className="relative z-10 w-full flex-1 flex flex-col max-w-none md:max-w-[760px] lg:max-w-[840px] mx-auto px-3.5 sm:px-6 pt-2.5 sm:pt-5 pb-3 sm:pb-6">
        {/* 1. TOP BAR: Back Square Button + White/Purple Pill Progress Track + Step Counter */}
        <header className="flex items-center justify-between gap-2.5 sm:gap-4 mb-3 sm:mb-5">
          <button
            type="button"
            onClick={handleBack}
            aria-label="Go back"
            className={`w-10 h-10 sm:w-11 sm:h-11 rounded-[0.875rem] flex items-center justify-center shrink-0 transition-transform duration-150 active:translate-y-[1.5px] cursor-pointer ${
              currentStep === 1 && !isCompletedView
                ? 'bg-[#FFF38A]/80 text-[#7E6624] shadow-[0_3px_0_rgba(222,194,0,0.45)]'
                : 'bg-white text-[#29065E] shadow-[0_3.5px_0_#E2C700]'
            }`}
          >
            <ChevronLeft size={21} strokeWidth={2.8} />
          </button>

          {/* Horizontal White Pill Track with Purple Progress Fill */}
          <div className="flex-1 h-3.5 sm:h-4 rounded-full bg-white overflow-hidden">
            <div
              className="h-full rounded-full bg-[#6C19E5] transition-all duration-300 ease-out"
              style={{ width: `${progressPercentage}%` }}
            />
          </div>

          {/* Step Counter (e.g. 1/10, 2/10, 3/10) */}
          <div className="text-[0.9375rem] sm:text-[1.09375rem] font-extrabold text-[#29065E] tabular-nums shrink-0 min-w-[2.25rem] text-right">
            {currentStep}/{totalSteps}
          </div>
        </header>

        {/* =============================================================== */}
        {/* ACTIVE QUESTION FLOW                                            */}
        {/* =============================================================== */}
        {!isCompletedView ? (
          <>
            {/* 2. SABI OPEN-BOOK MASCOT + WHITE SPEECH BUBBLE PROMPT */}
            <section className="flex items-center gap-3 sm:gap-4 mb-4 sm:mb-6">
              <SabiOnboardingMascot />

              <div
                className="flex-1 bg-white rounded-[1.25rem] sm:rounded-[1.375rem] px-4 py-3 sm:px-5 sm:py-4"
                style={{
                  boxShadow: '0 4px 0 #E2C700',
                }}
              >
                <h1 className="text-[1.0625rem] sm:text-[1.375rem] font-extrabold text-[#260559] leading-[1.22] tracking-[-0.01em]">
                  <MathText text={question.question} />
                </h1>
                <p className="mt-1 text-[0.8125rem] sm:text-[0.90625rem] font-medium text-[#463266] leading-[1.38]">
                  {question.subtext}
                </p>
              </div>
            </section>

            {/* 3. QUESTION BODY */}
            <section className="flex-1 flex flex-col">
              {/* --------------------------------------------------------- */}
              {/* Q1: PICK YOUR 4 JAMB SUBJECTS (Screen 00b 1:1 Match)      */}
              {/* --------------------------------------------------------- */}
              {question.type === 'subjects' && (
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[15.5px] sm:text-[16px] font-extrabold text-[#260559]">
                      {question.sectionLabel}
                    </span>
                    <span className="px-3 py-1 rounded-full bg-[#260559] text-[#FFE51E] text-[12.5px] font-extrabold tracking-tight">
                      {additionalPickedCount} of 3 picked
                    </span>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2 sm:gap-3">
                    {WONDERLAND_ONBOARDING_SUBJECTS.map(subj => {
                      const isLocked = Boolean(subj.locked);
                      const isSelected = selectedSubjects.includes(subj.canonicalName);

                      if (isLocked) {
                        return (
                          <div
                            key={subj.canonicalName}
                            className="rounded-[1rem] bg-[#260559] text-[#FFE51E] px-3 sm:px-4 py-2.5 sm:py-3.5 min-h-[2.875rem] sm:min-h-[3.375rem] flex items-center justify-between gap-2 font-extrabold text-[0.84375rem] sm:text-[0.9375rem]"
                            style={{
                              boxShadow: '0 4px 0 #160236',
                            }}
                          >
                            <span className="leading-snug">{subj.displayLabel}</span>
                            <Lock
                              size={15}
                              strokeWidth={2.5}
                              className="shrink-0 text-[#FFE51E]"
                            />
                          </div>
                        );
                      }

                      return (
                        <button
                          key={subj.canonicalName}
                          type="button"
                          onClick={() => handleToggleSubject(subj.canonicalName)}
                          className={`rounded-[1rem] px-3 sm:px-4 py-2.5 sm:py-3.5 min-h-[2.875rem] sm:min-h-[3.375rem] flex items-center justify-between gap-2 text-left font-extrabold text-[0.84375rem] sm:text-[0.9375rem] transition-transform duration-100 active:translate-y-[1.5px] cursor-pointer ${
                            isSelected
                              ? 'bg-[#6C19E5] text-white'
                              : 'bg-white text-[#260559] hover:bg-[#FFFDF4]'
                          }`}
                          style={{
                            boxShadow: isSelected
                              ? '0 4px 0 #46099E'
                              : '0 4px 0 #E2C700',
                          }}
                        >
                          <span className="leading-snug">{subj.displayLabel}</span>
                          {isSelected && (
                            <Check
                              size={17}
                              strokeWidth={2.8}
                              className="shrink-0 text-white"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* --------------------------------------------------------- */}
              {/* Q2: WHERE ARE YOU RIGHT NOW? (Screen 00a 1:1 Match)       */}
              {/* --------------------------------------------------------- */}
              {question.type === 'status' && (
                <div className="space-y-4">
                  <div>
                    <div className="text-[0.9375rem] sm:text-[1rem] font-extrabold text-[#260559] mb-2">
                      Your current class
                    </div>
                    <div className="space-y-2.5">
                      {CURRENT_CLASS_OPTIONS.map(option => {
                        const isSelected = answers.currentClass === option;
                        return (
                          <button
                            key={option}
                            type="button"
                            onClick={() => updateAnswer('currentClass', option)}
                            className={`w-full rounded-[1.0625rem] px-4 sm:px-5 py-3 sm:py-4 text-left font-extrabold text-[0.9375rem] sm:text-[1.03rem] transition-transform duration-100 active:translate-y-[1.5px] cursor-pointer ${
                              isSelected
                                ? 'bg-[#6C19E5] text-white'
                                : 'bg-white text-[#260559] hover:bg-[#FFFDF4]'
                            }`}
                            style={{
                              boxShadow: isSelected
                                ? '0 4px 0 #46099E'
                                : '0 4px 0 #E2C700',
                            }}
                          >
                            {option}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {answers.currentClass === 'Out of school / re-sitting' && (
                    <div>
                      <div className="text-[0.9375rem] sm:text-[1rem] font-extrabold text-[#260559] mb-2">
                        How long have you been out of school?
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        {YEARS_OUT_OF_SCHOOL_OPTIONS.map(duration => {
                          const isSelected = answers.yearsOutOfSchool === duration;
                          return (
                            <button
                              key={duration}
                              type="button"
                              onClick={() => updateAnswer('yearsOutOfSchool', duration)}
                              className={`rounded-[1.0625rem] px-3 py-3 text-center font-extrabold text-[0.875rem] sm:text-[0.95rem] transition-transform duration-100 active:translate-y-[1.5px] cursor-pointer ${
                                isSelected
                                  ? 'bg-[#6C19E5] text-white'
                                  : 'bg-white text-[#260559] hover:bg-[#FFFDF4]'
                              }`}
                              style={{
                                boxShadow: isSelected
                                  ? '0 4px 0 #46099E'
                                  : '0 4px 0 #E2C700',
                              }}
                            >
                              {duration}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="text-[0.9375rem] sm:text-[1rem] font-extrabold text-[#260559] mb-2">
                      Times you’ve written JAMB before
                    </div>
                    <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                      {JAMB_ATTEMPT_OPTIONS.map(attempt => {
                        const isSelected = answers.attempts === attempt;
                        return (
                          <button
                            key={attempt}
                            type="button"
                            onClick={() => updateAnswer('attempts', attempt)}
                            className={`rounded-[1.0625rem] py-3 sm:py-4 text-center font-extrabold text-[1.0625rem] sm:text-[1.1875rem] transition-transform duration-100 active:translate-y-[1.5px] cursor-pointer ${
                              isSelected
                                ? 'bg-[#6C19E5] text-white'
                                : 'bg-white text-[#260559] hover:bg-[#FFFDF4]'
                            }`}
                            style={{
                              boxShadow: isSelected
                                ? '0 4px 0 #46099E'
                                : '0 4px 0 #E2C700',
                            }}
                          >
                            {attempt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* --------------------------------------------------------- */}
              {/* Q3: WHAT DO YOU WANT TO STUDY? (Screen 00c 1:1 Match)     */}
              {/* --------------------------------------------------------- */}
              {question.type === 'course_uni' && (
                <div className="space-y-5">
                  <div>
                    <label
                      htmlFor="sabi-intended-course"
                      className="block text-[15.5px] sm:text-[16px] font-extrabold text-[#260559] mb-2.5"
                    >
                      Intended course
                    </label>
                    <div
                      className="bg-white rounded-[18px] px-5 py-4 focus-within:ring-2 focus-within:ring-[#6C19E5]"
                      style={{ boxShadow: '0 4px 0 #E2C700' }}
                    >
                      <input
                        id="sabi-intended-course"
                        type="text"
                        value={answers.targetCourse}
                        onChange={e => updateAnswer('targetCourse', e.target.value)}
                        placeholder="Medicine and Surgery"
                        className="w-full bg-transparent text-[16px] sm:text-[17px] font-extrabold text-[#260559] placeholder:text-[#260559]/40 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="sabi-preferred-institution"
                      className="block text-[15.5px] sm:text-[16px] font-extrabold text-[#260559] mb-2.5"
                    >
                      Preferred institution
                    </label>
                    <div
                      className="bg-white rounded-[18px] px-5 py-4 focus-within:ring-2 focus-within:ring-[#6C19E5]"
                      style={{ boxShadow: '0 4px 0 #E2C700' }}
                    >
                      <input
                        id="sabi-preferred-institution"
                        type="text"
                        value={answers.targetUniversity}
                        onChange={e => updateAnswer('targetUniversity', e.target.value)}
                        placeholder="University of Uyo"
                        className="w-full bg-transparent text-[16px] sm:text-[17px] font-extrabold text-[#260559] placeholder:text-[#260559]/40 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <label
                        htmlFor="sabi-target-utme-score"
                        className="block text-[15px] sm:text-[15.5px] font-extrabold text-[#260559]"
                      >
                        Target UTME score (optional)
                      </label>
                      <span className="text-[12px] font-bold text-[#463266]">
                        160 – 400
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-2 mb-2.5">
                      {TARGET_SCORE_PRESETS.map(preset => {
                        const isSelected = answers.targetScore === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() =>
                              updateAnswer(
                                'targetScore',
                                isSelected ? undefined : preset
                              )
                            }
                            className={`rounded-[14px] py-2.5 text-center font-extrabold text-[13.5px] sm:text-[14.5px] transition-transform duration-100 active:translate-y-[1px] cursor-pointer ${
                              isSelected
                                ? 'bg-[#6C19E5] text-white'
                                : 'bg-white text-[#260559] hover:bg-[#FFFDF4]'
                            }`}
                            style={{
                              boxShadow: isSelected
                                ? '0 3px 0 #46099E'
                                : '0 3px 0 #E2C700',
                            }}
                          >
                            {preset}+
                          </button>
                        );
                      })}
                    </div>
                    <div
                      className="bg-white rounded-[18px] px-5 py-3.5 focus-within:ring-2 focus-within:ring-[#6C19E5]"
                      style={{ boxShadow: '0 4px 0 #E2C700' }}
                    >
                      <input
                        id="sabi-target-utme-score"
                        type="number"
                        min={160}
                        max={400}
                        inputMode="numeric"
                        value={answers.targetScore ?? ''}
                        onChange={e => {
                          const raw = e.target.value.trim();
                          if (!raw) {
                            updateAnswer('targetScore', undefined);
                            return;
                          }
                          const num = Number(raw);
                          if (Number.isFinite(num)) {
                            updateAnswer('targetScore', Math.round(num));
                          }
                        }}
                        placeholder="Optional exact target (e.g. 295)"
                        className="w-full bg-transparent text-[15.5px] sm:text-[16.5px] font-extrabold text-[#260559] placeholder:text-[#260559]/40 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* --------------------------------------------------------- */}
              {/* Q4: SUBJECT CONFIDENCE LEVELS (Play Store 5-Star Rating)  */}
              {/* --------------------------------------------------------- */}
              {question.type === 'confidence' && (
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[15.5px] sm:text-[16px] font-extrabold text-[#260559]">
                      {question.sectionLabel}
                    </span>
                    <span className="px-3 py-1 rounded-full bg-[#260559] text-[#FFE51E] text-[12.5px] font-extrabold tracking-tight">
                      {ratedConfidenceCount} of {selectedSubjects.length} rated
                    </span>
                  </div>

                  <div className="space-y-3">
                    {selectedSubjects.map(canonicalSubject => {
                      const currentRating = answers.subjectConfidence[canonicalSubject] || 0;
                      const ratingLabels: Record<number, string> = {
                        0: 'Tap stars to rate',
                        1: 'Needs heavy focus',
                        2: 'Still shaky',
                        3: 'Getting there',
                        4: 'Confident',
                        5: 'Exam-ready',
                      };
                      return (
                        <div
                          key={canonicalSubject}
                          className="bg-white rounded-[18px] px-4 py-3.5"
                          style={{ boxShadow: '0 4px 0 #E2C700' }}
                        >
                          <div className="flex items-center justify-between gap-2 mb-2.5">
                            <span className="text-[15px] sm:text-[15.5px] font-extrabold text-[#260559] truncate">
                              {getSubjectDisplayLabel(canonicalSubject)}
                            </span>
                            <span
                              className={`text-[12px] font-extrabold whitespace-nowrap ${
                                currentRating > 0 ? 'text-[#6C19E5]' : 'text-[#7A689C]'
                              }`}
                            >
                              {ratingLabels[currentRating] || ratingLabels[0]}
                            </span>
                          </div>
                          <div
                            className="flex items-center justify-between gap-1.5 sm:gap-2"
                            role="radiogroup"
                            aria-label={`${getSubjectDisplayLabel(canonicalSubject)} confidence rating`}
                          >
                            {[1, 2, 3, 4, 5].map(starValue => {
                              const isFilled = starValue <= currentRating;
                              return (
                                <button
                                  key={starValue}
                                  type="button"
                                  role="radio"
                                  aria-checked={currentRating === starValue}
                                  aria-label={`Rate ${getSubjectDisplayLabel(canonicalSubject)} ${starValue} out of 5 stars`}
                                  onClick={() =>
                                    handleSetConfidence(canonicalSubject, starValue)
                                  }
                                  className={`flex-1 min-h-[46px] rounded-[13px] flex items-center justify-center transition-all duration-150 active:scale-95 cursor-pointer ${
                                    isFilled
                                      ? 'bg-[#FFF8D6] border border-[#F2C94C]'
                                      : 'bg-[#F6F2FF] border border-transparent hover:bg-[#EDE4FF]'
                                  }`}
                                >
                                  <Star
                                    size={26}
                                    strokeWidth={2.2}
                                    className={`transition-transform duration-150 ${
                                      isFilled
                                        ? 'text-[#F59E0B] fill-[#FFB800] scale-105'
                                        : 'text-[#B6A5D6] fill-transparent'
                                    }`}
                                  />
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* --------------------------------------------------------- */}
              {/* Q5: MULTI-SELECT PRIORITY / WEAKEST SUBJECTS              */}
              {/* --------------------------------------------------------- */}
              {question.type === 'priority' && (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="text-[15.5px] sm:text-[16px] font-extrabold text-[#260559]">
                      {question.sectionLabel}
                    </span>
                    <span className="px-3 py-1 rounded-full bg-[#260559] text-[#FFE51E] text-[12.5px] font-extrabold tracking-tight">
                      {activeWeakSubjects.length} of {selectedSubjects.length} selected
                    </span>
                  </div>
                  <div className="space-y-3">
                    {selectedSubjects.map(canonicalSubject => {
                      const isSelected = activeWeakSubjects.includes(canonicalSubject);
                      const rating = answers.subjectConfidence[canonicalSubject];
                      return (
                        <button
                          key={canonicalSubject}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => handleTogglePrioritySubject(canonicalSubject)}
                          className={`w-full rounded-[18px] px-5 py-4 flex items-center justify-between text-left font-extrabold text-[16px] sm:text-[16.5px] transition-transform duration-100 active:translate-y-[1.5px] cursor-pointer ${
                            isSelected
                              ? 'bg-[#6C19E5] text-white ring-2 ring-[#260559]'
                              : 'bg-white text-[#260559] hover:bg-[#FFFDF4]'
                          }`}
                          style={{
                            boxShadow: isSelected
                              ? '0 4px 0 #46099E'
                              : '0 4px 0 #E2C700',
                          }}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="truncate">
                              {getSubjectDisplayLabel(canonicalSubject)}
                            </span>
                            {typeof rating === 'number' && rating <= 2 && (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold shrink-0 ${
                                  isSelected
                                    ? 'bg-[#FFE824] text-[#260559]'
                                    : 'bg-[#FFF3C4] text-[#8A5A00]'
                                }`}
                              >
                                Rated {rating}/5
                              </span>
                            )}
                          </div>
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'bg-[#FFE824] text-[#260559]'
                                : 'border-2 border-[#CBB8EE]'
                            }`}
                          >
                            {isSelected && (
                              <Check size={16} strokeWidth={3} />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* --------------------------------------------------------- */}
              {/* Q6, Q8, Q9, Q10: SINGLE-SELECT RADIO CARDS                */}
              {/* --------------------------------------------------------- */}
              {question.type === 'radio' && question.options && (
                <div className="space-y-4">
                  <div>
                    <div className="text-[15.5px] sm:text-[16px] font-extrabold text-[#260559] mb-2.5">
                      {question.sectionLabel}
                    </div>
                    <div className="space-y-2.5">
                      {question.options.map(option => {
                        const currentVal =
                          answers[question.key as keyof WonderlandOnboardingAnswers];
                        const isSelected = currentVal === option;
                        return (
                          <button
                            key={option}
                            type="button"
                            onClick={() =>
                              updateAnswer(
                                question.key as keyof WonderlandOnboardingAnswers,
                                option as never
                              )
                            }
                            className={`w-full rounded-[1.0625rem] px-4 sm:px-5 py-3 sm:py-4 flex items-center justify-between gap-3 text-left font-extrabold text-[0.9375rem] sm:text-[1.03rem] transition-transform duration-100 active:translate-y-[1.5px] cursor-pointer ${
                              isSelected
                                ? 'bg-[#6C19E5] text-white'
                                : 'bg-white text-[#260559] hover:bg-[#FFFDF4]'
                            }`}
                            style={{
                              boxShadow: isSelected
                                ? '0 4px 0 #46099E'
                                : '0 4px 0 #E2C700',
                            }}
                          >
                            <span className="leading-snug">{option}</span>
                            {isSelected && (
                              <Check
                                size={18}
                                strokeWidth={2.8}
                                className="shrink-0 text-white"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {question.key === 'explanationPreference' && (
                    <div>
                      <div className="text-[14.5px] sm:text-[15.5px] font-extrabold text-[#260559] mb-2">
                        Preferred language style
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {LANGUAGE_STYLE_OPTIONS.map(langOpt => {
                          const isSelected =
                            (answers.languagePreference || 'english') === langOpt.id;
                          return (
                            <button
                              key={langOpt.id}
                              type="button"
                              onClick={() => updateAnswer('languagePreference', langOpt.id)}
                              className={`rounded-[1rem] px-3.5 py-3 text-left transition-transform duration-100 active:translate-y-[1px] cursor-pointer ${
                                isSelected
                                  ? 'bg-[#6C19E5] text-white'
                                  : 'bg-white text-[#260559] hover:bg-[#FFFDF4]'
                              }`}
                              style={{
                                boxShadow: isSelected
                                  ? '0 4px 0 #46099E'
                                  : '0 4px 0 #E2C700',
                              }}
                            >
                              <div className="text-[13.5px] font-extrabold leading-snug">
                                {langOpt.label}
                              </div>
                              <div
                                className={`mt-0.5 text-[11.5px] font-semibold leading-tight ${
                                  isSelected ? 'text-white/85' : 'text-[#5A467A]'
                                }`}
                              >
                                {langOpt.hint}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* --------------------------------------------------------- */}
              {/* Q7: DYNAMIC WEAK TOPICS DRIVEN BY SELECTED WEAK SUBJECTS  */}
              {/* --------------------------------------------------------- */}
              {question.type === 'text' && question.key === 'troubleTopic' && (
                <div className="space-y-4">
                  {/* Dynamic Topic Groups per Chosen Weak Subject */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <span className="text-[14.5px] sm:text-[15.5px] font-extrabold text-[#260559]">
                        Topics from your selected weak subject{dynamicTroubleTopicGroups.length === 1 ? '' : 's'}
                      </span>
                      <span className="px-3 py-1 rounded-full bg-[#260559] text-[#FFE51E] text-[12px] font-extrabold">
                        {(answers.troubleTopics || []).length} picked
                      </span>
                    </div>

                    <div className="space-y-3">
                      {dynamicTroubleTopicGroups.map((group) => (
                        <div
                          key={group.subjectCanonical}
                          className="bg-white/85 rounded-[18px] p-3.5 sm:p-4"
                          style={{ boxShadow: '0 3px 0 #E2C700' }}
                        >
                          <div className="text-[12.5px] font-extrabold uppercase tracking-wider text-[#6C19E5] mb-2">
                            {getSubjectDisplayLabel(group.subjectCanonical)} Weak Topics
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {group.topics.map((topic) => {
                              const isPicked =
                                (answers.troubleTopics || []).some(
                                  (t) => t.toLowerCase() === topic.toLowerCase()
                                ) ||
                                answers.troubleTopic
                                  .toLowerCase()
                                  .split(',')
                                  .map((s) => s.trim())
                                  .includes(topic.toLowerCase());
                              return (
                                <button
                                  key={`${group.subjectCanonical}-${topic}`}
                                  type="button"
                                  aria-pressed={isPicked}
                                  onClick={() => handleToggleTroubleTopic(topic)}
                                  className={`px-3.5 py-2 rounded-full text-[13px] font-extrabold inline-flex items-center gap-1.5 transition-transform active:translate-y-[1px] cursor-pointer ${
                                    isPicked
                                      ? 'bg-[#6C19E5] text-white'
                                      : 'bg-[#F6F2FF] hover:bg-[#EAE0FC] text-[#260559]'
                                  }`}
                                  style={{
                                    boxShadow: isPicked
                                      ? '0 3px 0 #46099E'
                                      : '0 2px 0 #DFD2F8',
                                  }}
                                >
                                  <span>{topic}</span>
                                  {isPicked && <Check size={14} strokeWidth={3} />}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Custom / Selected Weak Topics Text Box */}
                  <div>
                    <label
                      htmlFor="sabi-trouble-topic"
                      className="block text-[14px] sm:text-[15px] font-extrabold text-[#260559] mb-2"
                    >
                      Selected or custom trouble topics
                    </label>
                    <div
                      className="bg-white rounded-[18px] px-4 py-3.5 focus-within:ring-2 focus-within:ring-[#6C19E5]"
                      style={{ boxShadow: '0 4px 0 #E2C700' }}
                    >
                      <input
                        id="sabi-trouble-topic"
                        type="text"
                        value={answers.troubleTopic}
                        onChange={(e) => {
                          const rawVal = e.target.value;
                          const parsedList = rawVal
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean);
                          setSubmitError(null);
                          setAnswers((prev) => ({
                            ...prev,
                            troubleTopic: rawVal,
                            troubleTopics: parsedList,
                          }));
                        }}
                        placeholder="Tap topics above or type specific weak topics..."
                        className="w-full bg-transparent text-[15px] sm:text-[16px] font-extrabold text-[#260559] placeholder:text-[#260559]/40 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Optional Error Alert with explicit Retry action */}
            {submitError && (
              <div
                role="alert"
                className="mt-4 p-3.5 rounded-2xl bg-[#DC2626]/15 border border-[#DC2626]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <p className="text-xs font-extrabold text-[#7F1D1D] leading-snug">
                  {submitError}
                </p>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleCompleteOnboarding()}
                  className="shrink-0 px-3.5 py-2 rounded-xl bg-[#7F1D1D] text-white text-[11px] font-black uppercase tracking-wide hover:brightness-110 active:translate-y-[1px] disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Retrying...' : 'Retry Save'}
                </button>
              </div>
            )}

            {/* 4. BOTTOM PRIMARY CTA: CONTINUE */}
            <footer className="mt-auto pt-3 pb-1">
              <button
                type="button"
                disabled={!canContinue || submitting}
                onClick={handleContinue}
                className={`w-full py-3.5 sm:py-4 rounded-[1.125rem] sm:rounded-[1.25rem] font-extrabold text-[1rem] sm:text-[1.125rem] tracking-[0.06em] uppercase transition-all duration-150 ${
                  canContinue && !submitting
                    ? 'bg-[#6C19E5] text-white active:translate-y-[2px] hover:brightness-105 cursor-pointer'
                    : 'bg-[#DFD5F5] text-[#6B5A8E] cursor-not-allowed'
                }`}
                style={{
                  fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                  boxShadow:
                    canContinue && !submitting
                      ? '0 5px 0 #46099E'
                      : '0 5px 0 #C4B8DF',
                }}
              >
                {submitting
                  ? currentStep === totalSteps
                    ? 'SAVING & CONFIGURING SABI AI...'
                    : 'SAVING PROFILE...'
                  : currentStep === totalSteps
                  ? submitError
                    ? 'RETRY & SAVE PROFILE'
                    : 'FINISH & CONFIGURE SABI AI'
                  : 'CONTINUE'}
              </button>
            </footer>
          </>
        ) : (
          /* =============================================================== */
          /* ONBOARDING COMPLETE SUMMARY VIEW (Uses sabi-academic-hero.png)  */
          /* =============================================================== */
          <OnboardingCompleteSummary
            selectedSubjects={selectedSubjects}
            answers={answers}
            generatedAiConfig={generatedAiConfig}
            onEdit={() => navigate('/onboarding/1')}
            onEnterHome={() => navigate('/home')}
            onTuneAi={() => navigate('/settings/practice')}
            onStartDiagnostic={() => navigate('/diagnostic')}
          />
        )}
      </main>
    </div>
  );
}

function OnboardingCompleteSummary({
  selectedSubjects,
  answers,
  generatedAiConfig,
  onEdit,
  onEnterHome,
  onTuneAi,
  onStartDiagnostic,
}: {
  selectedSubjects: string[];
  answers: WonderlandOnboardingAnswers;
  generatedAiConfig: SabiPracticeAiConfig | null;
  onEdit: () => void;
  onEnterHome: () => void;
  onTuneAi: () => void;
  onStartDiagnostic: () => void;
}) {
  const aiConfig = useMemo(
    () => generatedAiConfig || loadPracticeAiConfig(selectedSubjects),
    [generatedAiConfig, selectedSubjects]
  );
  const blueprint = aiConfig.blueprint;

  return (
    <section className="flex-1 flex flex-col justify-between">
      <div className="space-y-3">
        <div className="flex items-center gap-3.5 sm:gap-4">
          <SabiOnboardingMascot />
          <div
            className="flex-1 bg-white rounded-[22px] px-4 py-3.5 sm:px-5 sm:py-4"
            style={{ boxShadow: '0 4px 0 #E2C700' }}
          >
            <h1 className="text-[19px] sm:text-[22px] font-extrabold text-[#260559] leading-[1.2]">
              Your SABI profile is ready!
            </h1>
            <p className="mt-1 text-[13px] sm:text-[14.5px] font-medium text-[#463266] leading-[1.4]">
              We’ve locked in your 4 JAMB subjects and configured SABI AI for your study plan.
            </p>
          </div>
        </div>

        <div className="my-1">
          <SabiGraduationBooksIllustration />
        </div>

        <div
          className="bg-white rounded-[22px] p-4 sm:p-5 space-y-3"
          style={{ boxShadow: '0 4px 0 #E2C700' }}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wider text-[#6C19E5]">
              Your 4 JAMB Subjects
            </span>
            <button
              type="button"
              onClick={onEdit}
              className="text-xs font-extrabold text-[#6C19E5] underline cursor-pointer"
            >
              Edit
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {selectedSubjects.map(subj => (
              <div
                key={subj}
                className="px-3 py-2 rounded-xl bg-[#F4EEFF] text-[#260559] text-xs font-extrabold"
              >
                {getSubjectDisplayLabel(subj)}
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-[#F4EEFF] flex items-center justify-between gap-2 text-xs font-bold text-[#463266]">
            <span className="truncate">Goal: {answers.targetCourse || 'JAMB UTME Candidate'}</span>
            <span className="font-extrabold text-[#260559] shrink-0">
              {answers.targetUniversity || 'Dream Institution'}
            </span>
          </div>
        </div>

        {blueprint && (
          <div
            className="rounded-[22px] bg-[#2A085E] text-white p-4 sm:p-5 space-y-2.5"
            style={{ boxShadow: '0 4px 0 #170338' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.07em] text-[#FFE824]">
                <Sparkles size={14} />
                <span>SABI AI Blueprint Active</span>
              </div>
              <button
                type="button"
                onClick={onTuneAi}
                className="text-[11px] font-extrabold text-[#FFE824] underline cursor-pointer"
              >
                Tune AI
              </button>
            </div>
            <div className="text-[15px] sm:text-[16px] font-extrabold text-white leading-snug">
              Focus: {blueprint.recommendedSubjectLabel} · {blueprint.recommendedTopic}
            </div>
            <p className="text-[12.5px] sm:text-[13.5px] font-medium text-[#E5DAFB] leading-[1.4]">
              {blueprint.coachSummary}
            </p>
            <div className="flex flex-wrap gap-1.5 pt-0.5 text-[11px] font-extrabold">
              <span className="px-2.5 py-1 rounded-full bg-white/15 text-[#FFE824]">
                {aiConfig.dailyMinutes} min/day · {blueprint.dailyXpGoal} XP goal
              </span>
              <span className="px-2.5 py-1 rounded-full bg-white/15 text-white">
                {aiConfig.explanationStyle === 'brief'
                  ? 'Brief explanations'
                  : aiConfig.explanationStyle === 'pidgin_friendly'
                  ? 'Naija Pidgin friendly'
                  : 'Step-by-step explanations'}
              </span>
            </div>
          </div>
        )}
      </div>

      <footer className="mt-auto pt-4 pb-1 space-y-2">
        <button
          type="button"
          onClick={onEnterHome}
          className="w-full py-4 sm:py-4.5 rounded-[20px] bg-[#6C19E5] text-white font-extrabold text-[17px] sm:text-[18px] tracking-[0.06em] uppercase active:translate-y-[2px] hover:brightness-105 transition-all cursor-pointer"
          style={{
            fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
            boxShadow: '0 5px 0 #46099E',
          }}
        >
          ENTER HOME DASHBOARD
        </button>
        <button
          type="button"
          onClick={onStartDiagnostic}
          className="w-full py-2 text-center text-[13px] font-extrabold text-[#260559] underline decoration-2 underline-offset-4 hover:text-[#6C19E5] cursor-pointer"
        >
          Or take a 12-question baseline diagnostic first →
        </button>
      </footer>
    </section>
  );
}
