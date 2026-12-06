import React, { useEffect, useMemo } from 'react';
import { BookOpen, X } from 'lucide-react';
import { SabiBrandEmblem } from '../components/common/SabiBrandEmblem';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { getWonderlandDashboardState } from '../utils/wonderlandStudentState';
import {
  clearActiveSmartPracticeSession,
  loadLastSmartPracticeResult,
  sanitizeReturnToRoute,
  type SmartPracticeSessionResult,
} from '../utils/smartPracticeSession';
import { sound } from '../utils/soundEffects';

/**
 * SCREEN 9 (`/practice/results`): SMART PRACTICE RESULTS
 * Built 1:1 from Uploaded Image `06___Smart_Practice_results_092c4802.png`.
 * Full-bleed responsive mobile/Android APK layout expanding cleanly into a wide
 * 2-column desktop workspace on `md:` upwards with zero frame-in-frame margins.
 */
export function Screen9SmartPracticeResultsWonderland() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const student = useMemo(() => getWonderlandDashboardState(), []);

  const navState = location.state as {
    result?: SmartPracticeSessionResult;
    solutionSessionId?: string;
    returnTo?: string;
  } | null;

  const returnTo = useMemo(
    () => sanitizeReturnToRoute(searchParams.get('returnTo') || navState?.returnTo, '/home'),
    [navState?.returnTo, searchParams]
  );

  const result: SmartPracticeSessionResult = useMemo(() => {
    if (navState?.result) return navState.result;
    return loadLastSmartPracticeResult(student.firstName);
  }, [navState?.result, student.firstName]);

  useEffect(() => {
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
      StatusBar.setBackgroundColor({ color: '#FFE824' }).catch(() => {});
      StatusBar.setStyle({ style: Style.Light }).catch(() => {});
    }
  }, []);

  const handleOpenSolutions = (filter: 'all' | 'missed' = 'all') => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    const mode = result.pace === 'blitz' ? 'blitz' : 'smart';
    const params = new URLSearchParams({
      mode,
      from: mode,
      filter,
    });
    if (navState?.solutionSessionId) {
      params.set('sessionId', navState.solutionSessionId);
    }
    if (returnTo && returnTo !== '/home') {
      params.set('returnTo', returnTo);
    }
    navigate(`/solutions?${params.toString()}`, {
      state: returnTo && returnTo !== '/home' ? { returnTo } : undefined,
    });
  };

  const handleStartGuidedNext = () => {
    try {
      sound.playSuccess();
    } catch {
      // ignore
    }
    clearActiveSmartPracticeSession();
    const params = new URLSearchParams({
      pace: 'smart',
      scope: 'single',
      focus: result.nextBestStep.subjectCanonical,
      count: '15',
      fresh: '1',
    });
    if (result.nextBestStep.topicLabel) {
      params.set('topic', result.nextBestStep.topicLabel);
      params.set('topicLock', '1');
    }
    if (returnTo && returnTo !== '/home') {
      params.set('returnTo', returnTo);
    }
    navigate(`/practice/session?${params.toString()}`);
  };

  const missedCount = Math.max(0, result.totalQuestions - result.correctCount);

  return (
    <div
      className="relative min-h-[100dvh] w-full overflow-x-clip bg-[#F5F2FF] text-[#260559] flex flex-col select-none pt-safe pb-safe-footer"
      style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
    >
      {/* Top Curved SABI Yellow Hero Backdrop (Matches Screen 06 two-tone split) */}
      <div
        className="pointer-events-none absolute top-0 left-0 right-0 h-[320px] sm:h-[340px] rounded-b-[38px] z-0"
        style={{
          background: 'linear-gradient(180deg, #FFEC2E 0%, #FFE51E 100%)',
        }}
        aria-hidden="true"
      />

      <main className="relative z-10 w-full max-w-[1200px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-3 sm:pt-5 lg:pt-6 flex-1 flex flex-col">
        {/* 1. TOP BAR: Close X + Mode Dark Purple Pill + Quick Solutions Button */}
        <header className="flex items-center justify-between gap-2.5 sm:gap-3 mb-3.5 sm:mb-5">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => navigate(returnTo)}
              aria-label={returnTo === '/assistant' ? 'Back to SABI AI' : 'Back to Home'}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-[0.875rem] bg-white text-[#260559] flex items-center justify-center transition-transform active:translate-y-[1.5px] cursor-pointer shrink-0"
              style={{ boxShadow: '0 3.5px 0 #E2C700' }}
            >
              <X size={20} strokeWidth={2.7} />
            </button>

            <div className="px-4 py-2 rounded-full bg-[#2A085E] text-[#FFE51E] font-extrabold text-[14px] sm:text-[15px] whitespace-nowrap">
              Practice Hub · {result.pace === 'blitz' ? 'Blitz' : 'Smart Practice'}
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleOpenSolutions('all')}
            className="px-3.5 py-2 rounded-full bg-white text-[#260559] font-extrabold text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
            style={{ boxShadow: '0 3px 0 #E2C700' }}
          >
            <BookOpen size={15} className="text-[#6C19E5]" />
            <span>Solutions (1–{Math.max(1, result.totalQuestions)})</span>
          </button>
        </header>

        {/* 2. HERO HEADING & SESSION SUMMARY META */}
        <section className="mb-5">
          <h1
            className="text-[31px] sm:text-[38px] font-bold text-[#260559] leading-[1.12] tracking-[-0.01em]"
            style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
          >
            {result.totalQuestions > 0
              ? `You did well, ${result.firstName}!`
              : `Ready to start, ${result.firstName}?`}
          </h1>
          <p className="mt-1.5 text-[14.5px] sm:text-[16px] font-semibold text-[#3B2264]">
            {result.durationMinutes} minute{result.durationMinutes === 1 ? '' : 's'} ·{' '}
            {result.totalQuestions} question{result.totalQuestions === 1 ? '' : 's'} ·{' '}
            {result.subjectsCount} subject{result.subjectsCount === 1 ? '' : 's'}
          </p>
        </section>

        {/* 3. 3-COLUMN SUMMARY METRIC CARD */}
        <section
          className="bg-white rounded-[24px] py-5 sm:py-6 px-3 grid grid-cols-3 divide-x divide-[#EFEAF9] mb-4 sm:mb-5"
          style={{ boxShadow: '0 5px 0 #DDD2FA' }}
        >
          <div className="text-center px-2">
            <div
              className="text-[28px] sm:text-[34px] font-bold text-[#059669] leading-none tabular-nums"
              style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
            >
              {result.accuracyPercent}%
            </div>
            <div className="mt-1.5 text-[13px] sm:text-[14px] font-bold text-[#5A467A]">
              Accuracy
            </div>
          </div>

          <div className="text-center px-2">
            <div
              className="text-[28px] sm:text-[34px] font-bold text-[#6C19E5] leading-none tabular-nums"
              style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
            >
              +{result.totalXp}
            </div>
            <div className="mt-1.5 text-[13px] sm:text-[14px] font-bold text-[#5A467A]">XP</div>
          </div>

          <div className="text-center px-2">
            <div
              className="text-[28px] sm:text-[34px] font-bold text-[#C2410C] leading-none tabular-nums"
              style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
            >
              {result.bestStreak}
            </div>
            <div className="mt-1.5 text-[13px] sm:text-[14px] font-bold text-[#5A467A]">
              Best streak
            </div>
          </div>
        </section>

        {/* 4. DEDICATED STEP-BY-STEP SOLUTIONS BANNER */}
        <section
          className="bg-white rounded-[24px] p-4 sm:p-5 mb-4 sm:mb-5 border-[2px] border-[#E4D6FA] flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
          style={{ boxShadow: '0 4px 18px rgba(38, 5, 89, 0.06)' }}
        >
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-[14px] bg-[#EFE6FF] text-[#6C19E5] flex items-center justify-center shrink-0 mt-0.5">
              <BookOpen size={21} />
            </div>
            <div>
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#6C19E5]">
                SOLUTIONS EXPLORER · SUBJECT TABS & 1–N GRID
              </span>
              <h2 className="text-[17px] sm:text-[19px] font-extrabold text-[#260559] leading-snug">
                Inspect Step-by-Step Worked Solutions
              </h2>
              <p className="text-[13px] font-semibold text-[#5A467A]">
                Jump across subjects and question numbers (1–{Math.max(1, result.totalQuestions)}) with full English & Naija Pidgin derivations.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {missedCount > 0 && (
              <button
                type="button"
                onClick={() => handleOpenSolutions('missed')}
                className="px-4 py-3 rounded-[16px] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] font-extrabold text-[13px] cursor-pointer"
              >
                Review Missed ({missedCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => handleOpenSolutions('all')}
              className="px-5 py-3 rounded-[16px] bg-[#2A085E] hover:brightness-110 text-[#FFE51E] font-extrabold text-[13.5px] uppercase tracking-wide inline-flex items-center gap-2 cursor-pointer"
              style={{
                fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                boxShadow: '0 4px 0 #170338',
              }}
            >
              <BookOpen size={16} />
              <span>View Step-by-Step Solutions</span>
            </button>
          </div>
        </section>

        {/* 5. RESPONSIVE LOWER SECTION: 1-Col Mobile, 2-Col Desktop */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
          {/* LEFT (6/12 on Desktop): TOPICS YOU TOUCHED */}
          <section
            className="lg:col-span-6 bg-white rounded-[24px] p-5 sm:p-6"
            style={{ boxShadow: '0 4px 18px rgba(38, 5, 89, 0.06)' }}
          >
            <h2 className="text-[18px] sm:text-[19px] font-extrabold text-[#260559] mb-4">
              Topics you touched
            </h2>

            <div className="space-y-3.5">
              {result.topics.length === 0 && (
                <p className="text-[14px] font-semibold text-[#5A467A] leading-relaxed">
                  Finish your first Smart Practice session to see your topic-by-topic accuracy
                  breakdown here.
                </p>
              )}
              {result.topics.map(row => {
                const isStrong = row.accuracy >= 60;
                return (
                  <div
                    key={`${row.subjectCanonical}-${row.topicLabel}`}
                    className="flex items-center justify-between gap-2.5"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-3 h-3 rounded-full shrink-0 ${
                          isStrong ? 'bg-[#10B968]' : 'bg-[#FF7A00]'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="text-[15px] sm:text-[16px] font-extrabold text-[#260559] truncate">
                        {row.subjectLabel} · {row.topicLabel}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span
                        className={`text-[14.5px] font-extrabold tabular-nums whitespace-nowrap ${
                          isStrong ? 'text-[#059669]' : 'text-[#C2410C]'
                        }`}
                      >
                        {row.correct} of {row.total}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            sound.playTap();
                          } catch {
                            // ignore
                          }
                          clearActiveSmartPracticeSession();
                          const params = new URLSearchParams({
                            pace: 'smart',
                            scope: 'single',
                            focus: row.subjectCanonical,
                            topic: row.topicLabel,
                            topicLock: '1',
                            count: '15',
                            fresh: '1',
                          });
                          if (returnTo && returnTo !== '/home') {
                            params.set('returnTo', returnTo);
                          }
                          navigate(`/practice/session?${params.toString()}`);
                        }}
                        className={`px-2.5 py-1 rounded-full text-[11.5px] font-extrabold cursor-pointer whitespace-nowrap transition-transform active:translate-y-[1px] ${
                          isStrong
                            ? 'bg-[#EFE6FF] text-[#6C19E5] hover:bg-[#E4D4FF]'
                            : 'bg-[#FF7A00] text-white hover:brightness-105'
                        }`}
                      >
                        Drill 15Q →
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* RIGHT (6/12 on Desktop): YOUR COACH SAYS + NEXT BEST STEP */}
          <div className="lg:col-span-6 space-y-4">
            {/* YOUR COACH SAYS */}
            <section
              className="rounded-[24px] bg-[#3B0D91] p-5 sm:p-6 text-white flex items-start gap-4"
              style={{ boxShadow: '0 5px 0 #23055B' }}
            >
              <div className="w-[46px] h-[46px] rounded-[14px] bg-[#FFE824] text-[#260559] flex items-center justify-center shrink-0 mt-0.5">
                <SabiBrandEmblem size={24} />
              </div>
              <div className="min-w-0">
                <div className="text-[11.5px] font-extrabold uppercase tracking-[0.07em] text-[#FFE51E]">
                  YOUR COACH SAYS
                </div>
                <p className="mt-1.5 text-[14.5px] sm:text-[15.5px] font-semibold text-white leading-[1.45]">
                  {result.coachMessage}
                </p>
              </div>
            </section>

            {/* NEXT BEST STEP */}
            <section className="rounded-[24px] bg-white border-[2.5px] border-[#711AE3] p-5 sm:p-6">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[12px] font-extrabold uppercase tracking-[0.06em] text-[#6C19E5]">
                  NEXT BEST STEP
                </span>
                <span className="text-[13px] font-bold text-[#5A467A] tabular-nums">
                  ~{result.nextBestStep.estimatedMinutes} min
                </span>
              </div>

              <h2 className="text-[19px] sm:text-[21px] font-extrabold text-[#260559] leading-snug mb-4">
                {result.nextBestStep.subjectLabel} · {result.nextBestStep.topicLabel}
              </h2>

              <button
                type="button"
                onClick={handleStartGuidedNext}
                className="w-full py-4 px-6 rounded-[18px] bg-[#6C19E5] hover:brightness-105 text-white font-bold text-[17px] sm:text-[18px] tracking-[0.04em] uppercase transition-transform duration-100 active:translate-y-[2px] cursor-pointer"
                style={{
                  fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                  boxShadow: '0 5px 0 #46099E',
                }}
              >
                START SMART PRACTICE
              </button>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
