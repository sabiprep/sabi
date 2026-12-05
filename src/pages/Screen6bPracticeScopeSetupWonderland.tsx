import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronLeft,
  Layers,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { SabiAppChrome } from '../components/common/SabiAppChrome';
import { getWonderlandDashboardState } from '../utils/wonderlandStudentState';
import {
  clearActiveSmartPracticeSession,
  loadSavedPracticeScope,
  loadSavedPracticeSubjects,
  savePracticeScopePref,
  savePracticeSubjectsPref,
  togglePracticeSubjectSelection,
  type PracticeScope,
} from '../utils/smartPracticeSession';
import { sound } from '../utils/soundEffects';

/**
 * SCREEN 6B (`/practice/setup`): PRE-SESSION SUBJECT SCOPE SETUP
 * Dedicated settings screen for Smart Practice where candidates can select:
 *  - Any 1, 2, 3, or all 4 JAMB subjects (every selected subject is highlighted!).
 */
export function Screen6bPracticeScopeSetupWonderland() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const data = useMemo(() => getWonderlandDashboardState(), []);
  const allCanonicalSubjects = useMemo(
    () => data.subjects.map((s) => s.canonicalName),
    [data.subjects]
  );

  const rawPace = searchParams.get('pace');
  const [pace, setPace] = useState<'smart' | 'blitz'>('smart');
  const [blitzNotice, setBlitzNotice] = useState<string | null>(
    rawPace === 'blitz'
      ? 'Blitz Mode is Coming Soon! We are redefining Blitz with a brand-new logic and experience. Smart Practice is active below.'
      : null
  );

  const handleBlitzSoonTap = () => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    const msg =
      'Blitz Mode is Coming Soon! We are redefining Blitz with a brand-new logic and experience far distinct from Smart Practice.';
    setBlitzNotice(msg);
    setPace('smart');
    window.setTimeout(() => {
      setBlitzNotice((prev) => (prev === msg ? null : prev));
    }, 4500);
  };

  const initialFocus = searchParams.get('focus') || data.recommendedSubjectCanonical;
  const matchedInitial =
    data.subjects.find(
      s =>
        s.canonicalName.toLowerCase() === initialFocus.toLowerCase() ||
        s.displayLabel.toLowerCase() === initialFocus.toLowerCase()
    ) || data.subjects[0];

  const requestedTopic = searchParams.get('topic')?.trim() || '';
  const requestedCount = searchParams.get('count')?.trim() || '';

  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(() => {
    const querySubjects = searchParams.get('subjects');
    if (querySubjects) {
      const parsed = querySubjects
        .split(',')
        .map((s) => s.trim())
        .filter((s) =>
          allCanonicalSubjects.some((c) => c.toLowerCase() === s.toLowerCase())
        );
      if (parsed.length > 0) return Array.from(new Set(parsed));
    }
    const explicitScope = searchParams.get('scope');
    if (
      explicitScope === 'single' ||
      requestedTopic ||
      (searchParams.get('focus') && explicitScope !== 'merged')
    ) {
      return [matchedInitial.canonicalName];
    }
    if (explicitScope === 'merged') {
      return loadSavedPracticeSubjects(allCanonicalSubjects, matchedInitial.canonicalName);
    }
    const savedScope =
      typeof window !== 'undefined'
        ? localStorage.getItem('sabi_practice_scope_pref_v1')
        : null;
    if (savedScope === 'merged') {
      return loadSavedPracticeSubjects(allCanonicalSubjects, matchedInitial.canonicalName);
    }
    if (savedScope === 'single') {
      const saved = loadSavedPracticeSubjects(allCanonicalSubjects, matchedInitial.canonicalName);
      return [saved[0] || matchedInitial.canonicalName];
    }
    return [matchedInitial.canonicalName];
  });

  const scope: PracticeScope = selectedSubjects.length === 1 ? 'single' : 'merged';

  const primaryFocusCanonical = selectedSubjects[0] || matchedInitial.canonicalName;
  const activeSubjectObj =
    data.subjects.find(
      (s) => s.canonicalName.toLowerCase() === primaryFocusCanonical.toLowerCase()
    ) || data.subjects[0];

  const selectedSubjectLabels = useMemo(
    () =>
      data.subjects
        .filter((s) =>
          selectedSubjects.some((sel) => sel.toLowerCase() === s.canonicalName.toLowerCase())
        )
        .map((s) => s.displayLabel),
    [data.subjects, selectedSubjects]
  );

  const handleSelectScopePreset = (next: PracticeScope) => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    if (next === 'single') {
      const singleList = [activeSubjectObj.canonicalName];
      setSelectedSubjects(singleList);
      savePracticeSubjectsPref(singleList);
      savePracticeScopePref('single');
    } else {
      const mergedList =
        selectedSubjects.length >= 2 ? selectedSubjects : [...allCanonicalSubjects];
      setSelectedSubjects(mergedList);
      savePracticeSubjectsPref(mergedList);
      savePracticeScopePref('merged');
    }
  };

  const handleToggleSubjectCard = (canonical: string) => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    setSelectedSubjects((prev) => {
      const next = togglePracticeSubjectSelection(
        prev,
        canonical,
        allCanonicalSubjects
      );
      savePracticeSubjectsPref(next);
      savePracticeScopePref(next.length === 1 ? 'single' : 'merged');
      return next;
    });
  };

  const handleSelectOnlySubject = (canonical: string) => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    const single = [canonical];
    setSelectedSubjects(single);
    savePracticeSubjectsPref(single);
    savePracticeScopePref('single');
  };

  const handleLaunchSession = () => {
    try {
      sound.playSuccess();
    } catch {
      // ignore
    }
    const effectiveScope: PracticeScope =
      selectedSubjects.length === 1 ? 'single' : 'merged';
    savePracticeScopePref(effectiveScope);
    savePracticeSubjectsPref(selectedSubjects);

    clearActiveSmartPracticeSession();
    const params = new URLSearchParams({
      pace,
      scope: effectiveScope,
      focus: activeSubjectObj.canonicalName,
      subjects: selectedSubjects.join(','),
      fresh: '1',
    });
    if (effectiveScope === 'single' && requestedTopic) {
      params.set('topic', requestedTopic);
      params.set('topicLock', '1');
      if (requestedCount) params.set('count', requestedCount);
    }
    navigate(`/practice/session?${params.toString()}`);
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
        {/* 1. TOP BAR: Back + Pace Switcher + Mobile Status */}
        <header className="flex items-center justify-between gap-2.5 sm:gap-3 mb-3 sm:mb-5">
          <button
            type="button"
            onClick={() =>
              navigate(
                `/practice?pace=${pace}&subjects=${encodeURIComponent(
                  selectedSubjects.join(',')
                )}`
              )
            }
            aria-label="Back to Practice Hub"
            className="w-10 h-10 sm:w-11 sm:h-11 rounded-[0.875rem] bg-white text-[#29065E] flex items-center justify-center transition-transform duration-100 active:translate-y-[1.5px] cursor-pointer shrink-0"
            style={{ boxShadow: '0 3.5px 0 #E2C700' }}
          >
            <ChevronLeft size={21} strokeWidth={2.8} />
          </button>

          {/* Compact Pace Switcher Pill */}
          <div className="p-1 rounded-full bg-[#2A085E] flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPace('smart')}
              className={`px-3.5 py-1.5 rounded-full text-[12.5px] sm:text-[13px] font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                pace === 'smart'
                  ? 'bg-[#FFE824] text-[#260559]'
                  : 'text-[#DCD0F5] hover:text-white'
              }`}
            >
              <TrendingUp size={14} strokeWidth={2.6} />
              <span>Smart Practice</span>
            </button>
            <button
              type="button"
              onClick={handleBlitzSoonTap}
              aria-disabled="true"
              className="px-3.5 py-1.5 rounded-full text-[12px] sm:text-[12.5px] font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer text-[#DCD0F5] hover:text-white opacity-85"
            >
              <Zap size={13} />
              <span>Blitz · Soon</span>
            </button>
          </div>
        </header>

        {blitzNotice && (
          <div
            role="status"
            className="mb-4 rounded-[18px] bg-[#2A085E] text-[#FFE824] px-4 py-3 text-[13px] font-bold"
            style={{ boxShadow: '0 3.5px 0 #170338' }}
          >
            {blitzNotice}
          </div>
        )}

        {/* 2. HERO TITLE */}
        <section className="mb-4 sm:mb-5">
          <h1
            className="text-[28px] sm:text-[34px] font-bold text-[#260559] leading-[1.12] tracking-[-0.01em]"
            style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
          >
            Choose your subjects
          </h1>
          <p className="mt-1 text-[14.5px] sm:text-[15.5px] font-semibold text-[#2E1359] leading-snug">
            Pick 1–4 subjects to include in Smart Practice.
          </p>
        </section>

        {/* DESKTOP 12-COLUMN GRID (`lg:grid-cols-12`): Presets + Subjects Left, Launch Summary Right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
          <div className="lg:col-span-8 space-y-5">
        {/* 3. MULTI-SUBJECT vs SINGLE-SUBJECT PRESET CARDS */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Option 1: Multi-Subject Mix (2, 3, or 4 Subjects) */}
          <button
            type="button"
            onClick={() => handleSelectScopePreset('merged')}
            aria-pressed={scope === 'merged'}
            className={`relative w-full text-left rounded-[22px] bg-white p-4 sm:p-5 flex items-start gap-3.5 transition-all cursor-pointer ${
              scope === 'merged'
                ? 'border-[2.5px] border-[#6C19E5]'
                : 'border-[2.5px] border-transparent hover:border-[#D8C5FA]'
            }`}
            style={{ boxShadow: '0 4px 0 #E2C700' }}
          >
            <div className="w-[50px] h-[50px] rounded-[16px] bg-[#EFE7FF] text-[#6C19E5] flex items-center justify-center shrink-0 mt-0.5">
              <Layers size={24} strokeWidth={2.4} />
            </div>

            <div className="flex-1 min-w-0">
              <div className="text-[18px] sm:text-[19.5px] font-extrabold text-[#260559] leading-tight">
                Combine 2, 3, or 4 subjects
              </div>
              <p className="mt-1 text-[13.5px] font-semibold text-[#4F3B73] leading-snug">
                Mix {selectedSubjectLabels.join(', ')} in one run.
              </p>
            </div>

            <div
              className={`w-[28px] h-[28px] rounded-full flex items-center justify-center shrink-0 mt-1 ${
                scope === 'merged'
                  ? 'bg-[#6C19E5] text-white'
                  : 'border-[2.5px] border-[#6C19E5]'
              }`}
            >
              {scope === 'merged' && <Check size={16} strokeWidth={3} />}
            </div>
          </button>

          {/* Option 2: 1 Subject Only */}
          <button
            type="button"
            onClick={() => handleSelectScopePreset('single')}
            aria-pressed={scope === 'single'}
            className={`relative w-full text-left rounded-[22px] bg-white p-4 sm:p-5 flex items-start gap-3.5 transition-all cursor-pointer ${
              scope === 'single'
                ? 'border-[2.5px] border-[#6C19E5]'
                : 'border-[2.5px] border-transparent hover:border-[#D8C5FA]'
            }`}
            style={{ boxShadow: '0 4px 0 #E2C700' }}
          >
            <div className="w-[50px] h-[50px] rounded-[16px] bg-[#FFE824] text-[#260559] flex items-center justify-center shrink-0 mt-0.5">
              <BookOpen size={24} strokeWidth={2.4} />
            </div>

            <div className="flex-1 min-w-0">
              <div className="text-[18px] sm:text-[19.5px] font-extrabold text-[#260559] leading-tight">
                1 subject at a time
              </div>
              <p className="mt-1 text-[13.5px] font-semibold text-[#4F3B73] leading-snug">
                Focus on a single subject from start to finish.
              </p>
            </div>

            <div
              className={`w-[28px] h-[28px] rounded-full flex items-center justify-center shrink-0 mt-1 ${
                scope === 'single'
                  ? 'bg-[#6C19E5] text-white'
                  : 'border-[2.5px] border-[#6C19E5]'
              }`}
            >
              {scope === 'single' && <Check size={16} strokeWidth={3} />}
            </div>
          </button>
        </section>

        {/* 4. MULTI-SELECT SUBJECT PICKER PANEL (All Selected Subjects Highlighted) */}
        <section
          className="bg-white rounded-[24px] p-4 sm:p-5"
          style={{ boxShadow: '0 4px 0 #E2C700' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
            <div>
              <div className="flex items-center flex-wrap gap-2">
                <h2 className="text-[16.5px] sm:text-[18px] font-extrabold text-[#260559]">
                  Tap subjects to include (1, 2, 3, or 4)
                </h2>
                <span className="px-3 py-0.5 rounded-full bg-[#2A085E] text-[#FFE51E] text-[12px] font-extrabold">
                  {selectedSubjects.length} of {data.subjects.length} selected
                </span>
              </div>
              <p className="text-[12.5px] font-semibold text-[#5A467A] mt-0.5">
                Any subject you select is highlighted below and included in your Smart Practice deck.
              </p>
            </div>

            <div className="flex items-center gap-2">
              {selectedSubjects.length < data.subjects.length && (
                <button
                  type="button"
                  onClick={() => {
                    try {
                      sound.playTap();
                    } catch {
                      // ignore
                    }
                    setSelectedSubjects(allCanonicalSubjects);
                    savePracticeSubjectsPref(allCanonicalSubjects);
                    savePracticeScopePref('merged');
                  }}
                  className="px-3 py-1.5 rounded-full bg-[#F3EEFD] hover:bg-[#E7DCFA] text-[#6C19E5] text-[12px] font-extrabold cursor-pointer"
                >
                  Select All 4
                </button>
              )}
              {selectedSubjects.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleSelectOnlySubject(activeSubjectObj.canonicalName)}
                  className="px-3 py-1.5 rounded-full bg-[#F3EEFD] hover:bg-[#E7DCFA] text-[#260559] text-[12px] font-extrabold cursor-pointer"
                >
                  Only {activeSubjectObj.displayLabel}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {data.subjects.map(subj => {
              const isPicked = selectedSubjects.some(
                (sel) => sel.toLowerCase() === subj.canonicalName.toLowerCase()
              );
              return (
                <button
                  key={subj.canonicalName}
                  type="button"
                  onClick={() => handleToggleSubjectCard(subj.canonicalName)}
                  aria-pressed={isPicked}
                  className={`rounded-[18px] p-3.5 text-left transition-all cursor-pointer flex flex-col justify-between min-h-[106px] ${
                    isPicked
                      ? 'bg-[#2A085E] text-white ring-2 ring-[#6C19E5]'
                      : 'bg-[#F8F5FF] hover:bg-[#EFE6FF] text-[#260559] border border-[#E7DCFA]'
                  }`}
                  style={isPicked ? { boxShadow: '0 4px 0 #170338' } : undefined}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold uppercase tracking-wider ${
                        isPicked
                          ? 'bg-[#FFE824] text-[#260559]'
                          : 'bg-white text-[#6C19E5]'
                      }`}
                    >
                      {subj.shortCode}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                        isPicked
                          ? 'bg-[#10B968] text-white'
                          : 'bg-white/80 text-[#6E5C91]'
                      }`}
                    >
                      {isPicked ? (
                        <>
                          <Check size={12} strokeWidth={3} />
                          <span>Selected</span>
                        </>
                      ) : (
                        <span>Tap to add</span>
                      )}
                    </span>
                  </div>

                  <div className="mt-2.5">
                    <div className="text-[14.5px] font-extrabold leading-tight truncate">
                      {subj.displayLabel}
                    </div>
                    <div
                      className={`mt-0.5 text-[11.5px] font-semibold flex items-center justify-between ${
                        isPicked ? 'text-[#D8C6FA]' : 'text-[#6E5C91]'
                      }`}
                    >
                      <span>
                        {subj.attempts > 0
                          ? `${subj.attempts} solved`
                          : 'Not attempted yet'}
                      </span>
                      <span
                        className={`font-extrabold tabular-nums ${
                          isPicked ? 'text-[#FFE824]' : ''
                        }`}
                      >
                        {!data.isEvidenceUnlocked
                          ? subj.attempts > 0
                            ? `Day ${data.activePracticeDays}/${data.requiredPracticeDays}`
                            : 'New'
                          : subj.attempts > 0
                          ? `${subj.percent}%`
                          : 'New'}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
          </div>

        {/* RIGHT COLUMN (4/12 on Desktop): Session Summary & Launch CTA */}
        <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-[76px]">
          <section
            className="rounded-[24px] bg-[#2A085E] p-5 text-white space-y-4"
            style={{ boxShadow: '0 5px 0 #170338' }}
          >
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-[0.07em] text-[#FFE824]">
                SESSION SUMMARY
              </div>
              <h2 className="mt-1 text-[20px] font-extrabold text-white leading-tight">
                {selectedSubjects.length === 1
                  ? selectedSubjectLabels[0]
                  : `${selectedSubjects.length} JAMB Subjects`}
              </h2>
              <p className="mt-1 text-[13px] font-semibold text-[#D9C7FA] leading-snug">
                {selectedSubjects.length === 1
                  ? `Focused exclusively on ${selectedSubjectLabels[0]}.`
                  : `Mixing: ${selectedSubjectLabels.join(' · ')}.`}
              </p>
            </div>

            <button
              type="button"
              onClick={handleLaunchSession}
              className="w-full py-4 px-5 rounded-[18px] bg-[#FFE824] hover:brightness-105 text-[#260559] font-bold text-[16.5px] tracking-[0.03em] uppercase flex items-center justify-center gap-2 transition-transform duration-100 active:translate-y-[2px] cursor-pointer"
              style={{
                fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                boxShadow: '0 4px 0 #C7AD00',
              }}
            >
              {pace === 'blitz' && (
                <Zap size={18} className="text-[#6C19E5] fill-[#6C19E5] shrink-0" />
              )}
              <span>
                {pace === 'blitz' ? 'START BLITZ' : 'START PRACTICE'} ({selectedSubjects.length})
              </span>
              <ArrowRight size={18} strokeWidth={2.7} />
            </button>
          </section>
        </aside>
        </div>
      </main>
    </SabiAppChrome>
  );
}
