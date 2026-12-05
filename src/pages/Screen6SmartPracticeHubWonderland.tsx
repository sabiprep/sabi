import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, Flame, Play, SlidersHorizontal, TrendingUp, Zap } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { SabiAppChrome, SabiMenuTriggerButton } from '../components/common/SabiAppChrome';
import { getWonderlandDashboardState } from '../utils/wonderlandStudentState';
import { loadPracticeAiConfig } from '../utils/sabiAiPracticeConfig';
import {
  loadActiveSmartPracticeSession,
  loadSavedPracticeSubjects,
  savePracticeScopePref,
  savePracticeSubjectsPref,
  togglePracticeSubjectSelection,
} from '../utils/smartPracticeSession';
import { sound } from '../utils/soundEffects';

type PracticePace = 'guided' | 'blitz';

function FocusTargetIcon() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <circle cx="14" cy="14" r="10.5" stroke="#260559" strokeWidth="2.6" />
      <circle cx="14" cy="14" r="6" stroke="#260559" strokeWidth="2.4" />
      <circle cx="14" cy="14" r="2.3" fill="#260559" />
    </svg>
  );
}

/**
 * SCREEN 6 (`/practice`): SMART PRACTICE HUB (GUIDED SESSION & BLITZ DIRECTORY)
 * Full-bleed responsive mobile & desktop layout launching directly into Screen 03/04/05/06.
 * Supports multi-select subject picking (1, 2, 3, or 4 subjects) with all selected subjects highlighted.
 */
export function Screen6SmartPracticeHubWonderland() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const data = useMemo(() => getWonderlandDashboardState(), []);
  const allCanonicalSubjects = useMemo(
    () => data.subjects.map((s) => s.canonicalName),
    [data.subjects]
  );
  const aiConfig = useMemo(
    () => loadPracticeAiConfig(allCanonicalSubjects),
    [allCanonicalSubjects]
  );

  const paceQuery = searchParams.get('pace');
  const [selectedPace, setSelectedPace] = useState<PracticePace>('guided');
  const [resumableSession] = useState(() => loadActiveSmartPracticeSession());
  const [blitzComingSoonNotice, setBlitzComingSoonNotice] = useState<string | null>(
    paceQuery === 'blitz'
      ? 'Blitz Mode is Coming Soon! We are redesigning Blitz into a brand-new experience distinct from Smart Practice. Smart Practice is selected for you below.'
      : null
  );

  const initialFocus = searchParams.get('focus') || data.recommendedSubject;
  const matchedInitialSubject =
    data.subjects.find(
      s =>
        s.canonicalName.toLowerCase() === initialFocus.toLowerCase() ||
        s.displayLabel.toLowerCase() === initialFocus.toLowerCase()
    ) || data.subjects[data.subjects.length - 1];

  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(() => {
    const querySubjects = searchParams.get('subjects');
    if (querySubjects) {
      const parsed = querySubjects
        .split(',')
        .map((s) => s.trim())
        .filter((s) =>
          allCanonicalSubjects.some((c) => c.toLowerCase() === s.toLowerCase())
        );
      if (parsed.length > 0) return parsed;
    }
    if (searchParams.get('focus')) {
      return [matchedInitialSubject.canonicalName];
    }
    return loadSavedPracticeSubjects(
      allCanonicalSubjects,
      matchedInitialSubject.canonicalName
    );
  });

  useEffect(() => {
    const paceParam = searchParams.get('pace');
    if (paceParam === 'blitz') {
      setSelectedPace('guided');
      setBlitzComingSoonNotice(
        'Blitz Mode is Coming Soon! We are redesigning Blitz into a brand-new experience distinct from Smart Practice. Smart Practice is selected for you below.'
      );
    }
  }, [searchParams]);

  const primaryFocusCanonical = selectedSubjects[0] || matchedInitialSubject.canonicalName;
  const activeFocusSubject =
    data.subjects.find(
      (s) => s.canonicalName.toLowerCase() === primaryFocusCanonical.toLowerCase()
    ) || matchedInitialSubject;

  const focusTopicLabel =
    activeFocusSubject.displayLabel === data.recommendedSubject
      ? data.recommendedTopic
      : 'Core syllabus priority set';

  const selectedSubjectLabels = useMemo(
    () =>
      data.subjects
        .filter((s) =>
          selectedSubjects.some((sel) => sel.toLowerCase() === s.canonicalName.toLowerCase())
        )
        .map((s) => s.displayLabel),
    [data.subjects, selectedSubjects]
  );

  const handleSelectPace = (pace: PracticePace) => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    if (pace === 'blitz') {
      const msg =
        'Blitz Mode is Coming Soon! We are redefining Blitz with a brand-new logic and experience far distinct from Smart Practice.';
      setBlitzComingSoonNotice(msg);
      setSelectedPace('guided');
      window.setTimeout(() => {
        setBlitzComingSoonNotice((prev) => (prev === msg ? null : prev));
      }, 4500);
      return;
    }
    setBlitzComingSoonNotice(null);
    setSelectedPace('guided');
  };

  const handleToggleSubject = (canonicalName: string) => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    setSelectedSubjects((prev) => {
      const next = togglePracticeSubjectSelection(
        prev,
        canonicalName,
        allCanonicalSubjects
      );
      savePracticeSubjectsPref(next);
      return next;
    });
  };

  const handleSelectAllSubjects = () => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    setSelectedSubjects(allCanonicalSubjects);
    savePracticeSubjectsPref(allCanonicalSubjects);
  };

  const handleStartPractice = () => {
    try {
      sound.playSuccess();
    } catch {
      // ignore
    }
    const nextScope = selectedSubjects.length === 1 ? 'single' : 'merged';
    savePracticeSubjectsPref(selectedSubjects);
    savePracticeScopePref(nextScope);
    const params = new URLSearchParams({
      pace: 'smart',
      scope: nextScope,
      focus: activeFocusSubject.canonicalName,
      subjects: selectedSubjects.join(','),
    });
    navigate(`/practice/setup?${params.toString()}`);
  };

  return (
    <SabiAppChrome
      activeTab="practice"
      backdropVariant="practice"
      hideMobileBottomNav
      streakDays={data.streakDays}
      xpBalance={data.xpBalance}
    >
      <main className="w-full max-w-[1200px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-2.5 sm:pt-5 lg:pt-6 pb-4 flex-1 flex flex-col">
        {/* 1. TOP BAR: Back Square Button + Mobile Streak & Menu */}
        <header className="flex items-center justify-between mb-3 sm:mb-5">
          <button
            type="button"
            onClick={() => navigate('/home')}
            aria-label="Back to Home"
            className="w-10 h-10 sm:w-11 sm:h-11 rounded-[0.875rem] bg-white text-[#29065E] flex items-center justify-center transition-transform duration-100 active:translate-y-[1.5px] cursor-pointer"
            style={{ boxShadow: '0 3.5px 0 #E2C700' }}
          >
            <ChevronLeft size={21} strokeWidth={2.8} />
          </button>

          <div className="flex items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => navigate('/progress')}
              aria-label={`${data.streakDays} day streak`}
              className="flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-full bg-white text-[#260559] font-extrabold text-[0.875rem] sm:text-[0.9375rem] tabular-nums transition-transform active:translate-y-[1px] cursor-pointer"
              style={{ boxShadow: '0 3.5px 0 #E2C700' }}
            >
              <Flame size={16} className="text-[#FF7A00] fill-[#FF7A00] shrink-0" />
              <span>{data.streakDays}</span>
            </button>
            <SabiMenuTriggerButton />
          </div>
        </header>

        {/* 2. HERO TITLE & SUBTITLE */}
        <section className="mb-4 sm:mb-5">
          <h1
            className="text-[31px] sm:text-[36px] font-bold text-[#260559] leading-[1.12] tracking-[-0.01em]"
            style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
          >
            Practice Hub
          </h1>
          <p className="mt-1.5 text-[15px] sm:text-[16px] font-semibold text-[#2E1359] leading-[1.4]">
            Adaptive JAMB sets tailored to your mastery — choose your subjects and launch.
          </p>
        </section>

        {/* RESPONSIVE DESKTOP WORKSPACE GRID (`lg:grid-cols-12`) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start flex-1">
          {/* LEFT COLUMN (7/12): Focus Right Now + Resume + Pace */}
          <div className="lg:col-span-7 space-y-5">

        {/* 3. FOCUS RIGHT NOW BANNER CARD */}
        <section
          className="rounded-[24px] bg-[#3B0D91] px-4 py-4 sm:px-6 sm:py-5 text-white flex items-center gap-4"
          style={{ boxShadow: '0 5px 0 #23055B' }}
        >
          <div className="w-[52px] h-[52px] rounded-[16px] bg-[#FFE824] flex items-center justify-center shrink-0">
            <FocusTargetIcon />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11.5px] font-extrabold uppercase tracking-[0.06em] text-[#FFE51E]">
                {aiConfig.blueprint ? 'SABI AI FOCUS RIGHT NOW' : 'FOCUS RIGHT NOW'}
              </div>
              <button
                type="button"
                onClick={() => navigate('/settings/practice')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/14 hover:bg-white/22 text-[11.5px] font-extrabold text-[#FFE51E] transition-colors cursor-pointer shrink-0"
              >
                <SlidersHorizontal size={12} />
                <span>Tune AI</span>
              </button>
            </div>
            <h2 className="mt-0.5 text-[17.5px] sm:text-[19px] font-extrabold text-white leading-snug">
              {selectedSubjects.length === 1
                ? `${activeFocusSubject.displayLabel} · ${focusTopicLabel}`
                : `${selectedSubjectLabels.join(' · ')}`}
            </h2>
            <p className="mt-0.5 text-[13.5px] sm:text-[14px] font-medium text-[#D9C7FA] leading-snug">
              {selectedSubjects.length === 1
                ? `1 subject selected · 100% focused on ${activeFocusSubject.displayLabel}`
                : `${selectedSubjects.length} subjects selected · interleaved adaptive session`}
            </p>
          </div>
        </section>

        {/* 3B. RESUME IN-PROGRESS SMART PRACTICE SESSION BANNER */}
        {resumableSession &&
          (resumableSession.records.length > 0 || resumableSession.currentIndex > 0) && (
            <section
              className="rounded-[22px] bg-[#DEF7EC] border border-[#10B968]/35 px-4 py-3.5 sm:px-5 sm:py-4 text-[#064E3B] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              style={{ boxShadow: '0 4px 0 #A7F3D0' }}
            >
              <div className="min-w-0">
                <div className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#047857]">
                  SESSION IN PROGRESS
                </div>
                <div className="text-[15px] sm:text-[16px] font-extrabold leading-snug">
                  Viewing Question {resumableSession.currentIndex + 1} ·{' '}
                  {resumableSession.records.length} answered (+{resumableSession.sessionXp} XP)
                </div>
                <div className="text-[12.5px] font-semibold text-[#065F46] truncate">
                  {resumableSession.selectedSubjects.join(' · ')}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const params = new URLSearchParams({
                    pace: 'smart',
                    scope: resumableSession.scope,
                    focus: resumableSession.focusSubject,
                    subjects: resumableSession.selectedSubjects.join(','),
                  });
                  if (resumableSession.mode === 'daily-failure') {
                    params.set('mode', 'daily-failure');
                  }
                  if (resumableSession.preferredTopic) {
                    params.set('topic', resumableSession.preferredTopic);
                  }
                  navigate(`/practice/session?${params.toString()}`);
                }}
                className="px-4 py-2.5 rounded-[14px] bg-[#059669] hover:brightness-105 text-white font-extrabold text-[13px] inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                style={{ boxShadow: '0 3px 0 #047857' }}
              >
                <Play size={14} className="fill-white text-white" />
                <span>Resume Q{resumableSession.currentIndex + 1}</span>
              </button>
            </section>
          )}

        {/* 4. CHOOSE YOUR PACE */}
        <section>
          <div className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#351766] mb-3">
            CHOOSE YOUR PACE
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
            {/* OPTION A: GUIDED SESSION */}
            <button
              type="button"
              onClick={() => handleSelectPace('guided')}
              aria-pressed={selectedPace === 'guided'}
              className={`relative w-full text-left rounded-[22px] bg-white px-4 py-4 sm:px-6 sm:py-5 flex items-start gap-3.5 transition-all duration-150 active:translate-y-[1px] cursor-pointer ${
                selectedPace === 'guided'
                  ? 'border-[2.5px] border-[#6C19E5]'
                  : 'border-[2.5px] border-transparent hover:border-[#D8C5FA]'
              }`}
              style={{ boxShadow: '0 4px 0 #E2C700' }}
            >
              <div className="w-[52px] h-[52px] rounded-[16px] bg-[#EFE7FF] text-[#6C19E5] flex items-center justify-center shrink-0 mt-0.5">
                <TrendingUp size={25} strokeWidth={2.5} />
              </div>

              <div className="flex-1 min-w-0 pr-1">
                <div className="text-[18.5px] sm:text-[20px] font-extrabold text-[#260559] leading-tight">
                  Smart Practice
                </div>
                <p className="mt-1.5 text-[13.5px] sm:text-[14.5px] font-medium text-[#4F3B73] leading-[1.45]">
                  A focused set that adapts as you answer, with full step-by-step explanations.
                  Ends when you’ve made progress.
                </p>
              </div>

              <div
                className={`w-[30px] h-[30px] rounded-full flex items-center justify-center shrink-0 mt-1 transition-colors ${
                  selectedPace === 'guided'
                    ? 'bg-[#6C19E5] text-white'
                    : 'border-[2.5px] border-[#6C19E5] bg-transparent'
                }`}
              >
                {selectedPace === 'guided' && <Check size={17} strokeWidth={3} />}
              </div>
            </button>

            {/* OPTION B: BLITZ (Disabled - Coming Soon) */}
            <button
              type="button"
              onClick={() => handleSelectPace('blitz')}
              aria-disabled="true"
              className="relative w-full text-left rounded-[22px] bg-white/85 px-4 py-4 sm:px-6 sm:py-5 flex items-start gap-3.5 transition-all duration-150 active:translate-y-[1px] cursor-pointer border-[2.5px] border-transparent hover:border-[#D8C5FA]"
              style={{ boxShadow: '0 4px 0 #E2C700' }}
            >
              <span className="absolute -top-3 right-4 px-3 py-1 rounded-full bg-[#2A085E] text-[#FFE824] text-[10.5px] font-extrabold uppercase tracking-[0.05em] shadow-xs whitespace-nowrap">
                COMING SOON
              </span>

              <div className="w-[52px] h-[52px] rounded-[16px] bg-[#FFE824]/80 text-[#6C19E5] flex items-center justify-center shrink-0 mt-0.5">
                <Zap size={25} className="text-[#6C19E5] fill-[#6C19E5] opacity-75" />
              </div>

              <div className="flex-1 min-w-0 pr-1">
                <div className="flex items-center gap-2">
                  <span className="text-[18.5px] sm:text-[20px] font-extrabold text-[#260559] leading-tight">
                    Blitz
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-[#F3EEFD] text-[#6C19E5] text-[10.5px] font-extrabold uppercase">
                    Redesigning
                  </span>
                </div>
                <p className="mt-1.5 text-[13.5px] sm:text-[14.5px] font-medium text-[#4F3B73] leading-[1.45]">
                  Being upgraded with a brand-new logic and high-speed experience far distinct from
                  Smart Practice.
                </p>
              </div>
            </button>
          </div>

          {blitzComingSoonNotice && (
            <div
              role="status"
              className="mt-3.5 rounded-[18px] bg-[#2A085E] text-[#FFE824] px-4 py-3 text-[13px] sm:text-[13.5px] font-bold flex items-center justify-between gap-3"
              style={{ boxShadow: '0 3.5px 0 #170338' }}
            >
              <span>{blitzComingSoonNotice}</span>
            </div>
          )}
          </section>
          </div>

          {/* RIGHT COLUMN (5/12): Subject Picker Card + Primary Launch CTA */}
          <div className="lg:col-span-5 space-y-4">
            {/* 5. MULTI-SELECT SUBJECT CHIPS CARD */}
            <section
              className="bg-white rounded-[24px] p-4 sm:p-5"
              style={{ boxShadow: '0 4px 0 #E2C700' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#351766]">
                    SELECT SUBJECTS (1–4)
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#2A085E] text-[#FFE51E] text-[11.5px] font-extrabold">
                    {selectedSubjects.length}/{data.subjects.length} selected
                  </span>
                </div>

                {selectedSubjects.length < data.subjects.length && (
                  <button
                    type="button"
                    onClick={handleSelectAllSubjects}
                    className="text-[12.5px] font-extrabold text-[#6C19E5] underline underline-offset-4 cursor-pointer"
                  >
                    Select All 4
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {data.subjects.map(subj => {
                  const isSelected = selectedSubjects.some(
                    (sel) => sel.toLowerCase() === subj.canonicalName.toLowerCase()
                  );
                  return (
                    <button
                      key={subj.canonicalName}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => handleToggleSubject(subj.canonicalName)}
                      className={`px-3.5 py-2.5 rounded-full text-[13.5px] font-extrabold inline-flex items-center gap-2 transition-all duration-100 active:translate-y-[1px] cursor-pointer whitespace-nowrap ${
                        isSelected
                          ? 'bg-[#2A085E] text-[#FFE51E] ring-2 ring-[#6C19E5]'
                          : 'bg-[#F8F5FF] text-[#260559] hover:bg-[#EFE6FF]'
                      }`}
                      style={isSelected ? { boxShadow: '0 3px 0 #170338' } : undefined}
                    >
                      <span>{subj.displayLabel}</span>
                      {isSelected && (
                        <span className="w-5 h-5 rounded-full bg-[#FFE824] text-[#260559] inline-flex items-center justify-center shrink-0">
                          <Check size={13} strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 6. LAUNCH CTA PANEL */}
            <footer className="pt-1">
              <button
                type="button"
                onClick={handleStartPractice}
                className="w-full py-4 px-6 rounded-[22px] bg-[#6C19E5] hover:brightness-105 text-white font-bold text-[17.5px] sm:text-[18.5px] tracking-[0.04em] uppercase flex items-center justify-center gap-2.5 transition-transform duration-100 active:translate-y-[2px] cursor-pointer"
                style={{
                  fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                  boxShadow: '0 5px 0 #46099E',
                }}
              >
                {selectedPace === 'blitz' && (
                  <Zap size={20} className="text-[#FFE51E] fill-[#FFE51E] shrink-0" />
                )}
                <span>
                  {selectedPace === 'blitz' ? 'START BLITZ' : 'START SMART PRACTICE'} (
                  {selectedSubjects.length} {selectedSubjects.length === 1 ? 'SUBJECT' : 'SUBJECTS'})
                </span>
              </button>

              <p className="mt-2.5 text-center text-[13px] font-semibold text-[#3B2264] leading-snug">
                {selectedSubjects.length === 1
                  ? `Ready to drill ${selectedSubjectLabels[0]} exclusively.`
                  : `Ready to practise ${selectedSubjectLabels.join(' · ')} together.`}
              </p>
            </footer>
          </div>
        </div>
      </main>
    </SabiAppChrome>
  );
}
