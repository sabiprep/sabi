import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  CalendarDays,
  Check,
  Clock,
  Compass,
  FileCheck2,
  History,
  Lock,
  Monitor,
  ShieldAlert,
  Shuffle,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { SabiAppChrome } from '../components/common/SabiAppChrome';
import { preloadQuestionBankSubjects } from '../data/clientQuestionBank';
import { getWonderlandDashboardState } from '../utils/wonderlandStudentState';
import {
  getAvailableCbtYearsForSubjects,
  getCbtAvailabilityReport,
  loadCbtMockHistory,
  type CbtMockPreset,
  type CbtSourceMode,
} from '../utils/cbtAndCustomEngine';
import {
  hydrateStudyVaultFromServer,
  STUDY_VAULT_UPDATED_EVENT,
} from '../utils/studyVaultSync';
import { sound } from '../utils/soundEffects';

/**
 * SCREEN 13 (`/cbt`): CBT EXAM SIMULATOR DASHBOARD
 * Full-bleed responsive SABI Wonderland dashboard for launching strict JAMB UTME
 * Full Mock (180Q / 120m) or Quick Mock (40Q / 30m) simulations.
 */
export function Screen13CbtHubWonderland() {
  const navigate = useNavigate();
  const data = useMemo(() => getWonderlandDashboardState(), []);
  const [vaultRev, setVaultRev] = useState(0);
  const history = useMemo(() => loadCbtMockHistory(), [vaultRev]);
  const [preset, setPreset] = useState<CbtMockPreset>('quick_40');
  const [bankRev, setBankRev] = useState(0);

  useEffect(() => {
    let active = true;
    void hydrateStudyVaultFromServer().then((hydrated) => {
      if (active && hydrated) setVaultRev((v) => v + 1);
    });
    const handleVaultUpdated = () => {
      if (active) setVaultRev((v) => v + 1);
    };
    window.addEventListener(STUDY_VAULT_UPDATED_EVENT, handleVaultUpdated);
    return () => {
      active = false;
      window.removeEventListener(STUDY_VAULT_UPDATED_EVENT, handleVaultUpdated);
    };
  }, []);
  const subjectNames = useMemo(
    () => data.subjects.map(s => s.canonicalName),
    [data.subjects]
  );
  const subjectNamesKey = subjectNames.join('|');

  useEffect(() => {
    let active = true;
    const subjectsToLoad = Array.from(new Set(['English Language', ...subjectNames]));
    void preloadQuestionBankSubjects(subjectsToLoad).then(() => {
      if (active) setBankRev(r => r + 1);
    });
    return () => {
      active = false;
    };
  }, [subjectNamesKey]);

  const availableYears = useMemo(
    () => getAvailableCbtYearsForSubjects(subjectNames),
    [subjectNames, bankRev]
  );
  const chronologicalYears = useMemo(
    () => [...availableYears].sort((a, b) => b.year - a.year),
    [availableYears]
  );
  const [sourceMode, setSourceMode] = useState<CbtSourceMode>('shuffle');
  const [selectedYear, setSelectedYear] = useState<number>(
    () => availableYears[0]?.year || 2020
  );

  useEffect(() => {
    if (availableYears.length > 0 && !availableYears.some(y => y.year === selectedYear)) {
      setSelectedYear(availableYears[0].year);
    }
  }, [availableYears, selectedYear]);

  const effectiveSelectedYear = availableYears.some(y => y.year === selectedYear)
    ? selectedYear
    : availableYears[0]?.year || selectedYear;
  const selectedYearMeta =
    availableYears.find(y => y.year === effectiveSelectedYear) || availableYears[0] || null;
  const cbtReport = useMemo(
    () => getCbtAvailabilityReport(subjectNames, preset, sourceMode, effectiveSelectedYear),
    [subjectNames, preset, sourceMode, effectiveSelectedYear, bankRev]
  );

  const bestScore = useMemo(() => {
    if (history.length === 0) return null;
    return Math.max(...history.map(h => h.scaledUtme400));
  }, [history]);

  const handleSelectPreset = (next: CbtMockPreset) => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    setPreset(next);
  };

  const handleSelectSourceMode = (next: CbtSourceMode) => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    setSourceMode(next);
  };

  const handleStartExam = () => {
    try {
      sound.playSuccess();
    } catch {
      // ignore
    }
    const params = new URLSearchParams({
      preset,
      source: sourceMode,
    });
    if (sourceMode === 'year' && effectiveSelectedYear) {
      params.set('year', String(effectiveSelectedYear));
    }
    navigate(`/cbt/exam?${params.toString()}`);
  };

  return (
    <SabiAppChrome
      activeTab="cbt"
      backdropVariant="home"
      streakDays={data.streakDays}
      xpBalance={data.xpBalance}
    >
      <main className="w-full max-w-[1200px] mx-auto px-3.5 sm:px-5 lg:px-8 pt-3 sm:pt-5 lg:pt-6 pb-5">
        {/* 1. HEADER */}
        <header className="flex items-center justify-between gap-3 mb-3.5 sm:mb-5">
          <div className="min-w-0">
            <h1
              className="text-[1.55rem] sm:text-[2.125rem] font-bold text-[#260559] leading-tight truncate"
              style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
            >
              CBT Simulator
            </h1>
            <p className="text-[0.8125rem] sm:text-[0.9375rem] font-semibold text-[#3C2263] leading-snug">
              Timed JAMB UTME simulation. Zero hints.
            </p>
          </div>
        </header>

        {/* RESPONSIVE BODY: Full-width stack on Mobile/Tablet, 12-Col Dashboard on `lg:` */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
          {/* LEFT COLUMN (7/12): Mode Selector + Subject Breakdown + CTA */}
          <div className="lg:col-span-7 space-y-4">
            {/* Hero Status Banner */}
            <section
              className="rounded-[24px] bg-[#2A085E] px-4 py-4 sm:px-6 sm:py-5 text-white flex items-center justify-between gap-4"
              style={{ boxShadow: '0 5px 0 #170338' }}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-[52px] h-[52px] rounded-[16px] bg-[#FFE824] text-[#260559] flex items-center justify-center shrink-0">
                  <Monitor size={26} strokeWidth={2.4} />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-extrabold uppercase tracking-[0.07em] text-[#FFE51E]">
                    {sourceMode === 'year'
                      ? `${effectiveSelectedYear} PAST JAMB PAPER`
                      : 'FULL CURRICULUM SHUFFLE'}
                  </div>
                  <h2 className="mt-0.5 text-[17.5px] sm:text-[20px] font-extrabold text-white leading-snug">
                    {cbtReport.totalAvailable} Authentic Questions ·{' '}
                    {preset === 'full_180' ? '120 Minutes' : '30 Minutes'}
                  </h2>
                  <p className="text-[13px] font-medium text-[#D9C7FA]">
                    {cbtReport.matchedSubjectsCount}/4 subjects · pure original JAMB bank · zero backfill
                  </p>
                </div>
              </div>

              {bestScore !== null && (
                <div className="hidden sm:flex flex-col items-end shrink-0 pl-3 border-l border-white/15">
                  <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#FFE51E]">
                    Best Mock
                  </span>
                  <span
                    className="text-[24px] font-bold text-white tabular-nums leading-tight"
                    style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                  >
                    {bestScore}/400
                  </span>
                </div>
              )}
            </section>

            {/* Choose Exam Format */}
            <section className="space-y-3">

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Quick Mock 40Q */}
                <button
                  type="button"
                  onClick={() => handleSelectPreset('quick_40')}
                  aria-pressed={preset === 'quick_40'}
                  className={`relative text-left rounded-[22px] bg-white p-4 sm:p-5 transition-all cursor-pointer ${
                    preset === 'quick_40'
                      ? 'border-[2.5px] border-[#6C19E5]'
                      : 'border-[2.5px] border-transparent hover:border-[#D8C5FA]'
                  }`}
                  style={{ boxShadow: '0 4px 0 #E2C700' }}
                >
                  <span className="absolute -top-2.5 right-4 px-2.5 py-0.5 rounded-full bg-[#FF7A00] text-white text-[10px] font-extrabold uppercase tracking-wider">
                    FAST CHECK
                  </span>
                  <div className="flex items-start justify-between gap-2 mb-2.5">
                    <div className="w-11 h-11 rounded-[14px] bg-[#FFE824] text-[#260559] flex items-center justify-center shrink-0">
                      <Clock size={22} strokeWidth={2.4} />
                    </div>
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                        preset === 'quick_40'
                          ? 'bg-[#6C19E5] text-white'
                          : 'border-2 border-[#6C19E5]'
                      }`}
                    >
                      {preset === 'quick_40' && <Check size={15} strokeWidth={3} />}
                    </div>
                  </div>
                  <div className="text-[18px] font-extrabold text-[#260559]">Quick CBT Mock</div>
                  <div className="text-[13.5px] font-extrabold text-[#6C19E5] mt-0.5">
                    40 Questions · 30 mins
                  </div>
                  <p className="mt-1.5 text-[13px] font-semibold text-[#5A467A] leading-snug">
                    10 questions per subject across all 4 subjects.
                  </p>
                </button>

                {/* Full UTME Mock 180Q */}
                <button
                  type="button"
                  onClick={() => handleSelectPreset('full_180')}
                  aria-pressed={preset === 'full_180'}
                  className={`relative text-left rounded-[22px] bg-white p-4 sm:p-5 transition-all cursor-pointer ${
                    preset === 'full_180'
                      ? 'border-[2.5px] border-[#6C19E5]'
                      : 'border-[2.5px] border-transparent hover:border-[#D8C5FA]'
                  }`}
                  style={{ boxShadow: '0 4px 0 #E2C700' }}
                >
                  <span className="absolute -top-2.5 right-4 px-2.5 py-0.5 rounded-full bg-[#2A085E] text-[#FFE51E] text-[10px] font-extrabold uppercase tracking-wider">
                    FULL UTME
                  </span>
                  <div className="flex items-start justify-between gap-2 mb-2.5">
                    <div className="w-11 h-11 rounded-[14px] bg-[#EFE6FF] text-[#6C19E5] flex items-center justify-center shrink-0">
                      <FileCheck2 size={22} strokeWidth={2.4} />
                    </div>
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                        preset === 'full_180'
                          ? 'bg-[#6C19E5] text-white'
                          : 'border-2 border-[#6C19E5]'
                      }`}
                    >
                      {preset === 'full_180' && <Check size={15} strokeWidth={3} />}
                    </div>
                  </div>
                  <div className="text-[18px] font-extrabold text-[#260559]">Full JAMB Mock</div>
                  <div className="text-[13.5px] font-extrabold text-[#6C19E5] mt-0.5">
                    180 Questions · 2 hours
                  </div>
                  <p className="mt-1.5 text-[13px] font-semibold text-[#5A467A] leading-snug">
                    60 Use of English + 40 per subject. Full UTME layout.
                  </p>
                </button>
              </div>
            </section>

            {/* Choose Question Source: Full Curriculum Shuffle vs Past JAMB Year */}
            <section
              className="bg-white rounded-[22px] p-4 sm:p-5 space-y-3.5"
              style={{ boxShadow: '0 4px 0 #E2C700' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-[16px] sm:text-[17.5px] font-extrabold text-[#260559]">
                    Question Source
                  </h2>
                  <p className="text-[12.5px] font-semibold text-[#5A467A]">
                    Pick a past year or shuffle the full syllabus.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Curriculum Shuffle */}
                <button
                  type="button"
                  onClick={() => handleSelectSourceMode('shuffle')}
                  aria-pressed={sourceMode === 'shuffle'}
                  className={`rounded-[18px] p-3.5 text-left flex items-start gap-3 transition-all cursor-pointer ${
                    sourceMode === 'shuffle'
                      ? 'bg-[#F5EEFF] border-[2px] border-[#6C19E5]'
                      : 'bg-[#FAF8FF] border-[2px] border-[#EAE0FA] hover:border-[#C9B3F2]'
                  }`}
                >
                  <div className="w-10 h-10 rounded-[12px] bg-[#6C19E5] text-[#FFE824] flex items-center justify-center shrink-0">
                    <Shuffle size={19} strokeWidth={2.5} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[14.5px] font-extrabold text-[#260559] leading-tight">
                      Full Curriculum Shuffle
                    </div>
                    <p className="mt-0.5 text-[12px] font-semibold text-[#5A467A] leading-snug">
                      Mixed across all past UTME years.
                    </p>
                  </div>
                </button>

                {/* Specific Past Year */}
                <button
                  type="button"
                  onClick={() => handleSelectSourceMode('year')}
                  aria-pressed={sourceMode === 'year'}
                  className={`rounded-[18px] p-3.5 text-left flex items-start gap-3 transition-all cursor-pointer ${
                    sourceMode === 'year'
                      ? 'bg-[#FFF8D6] border-[2px] border-[#6C19E5]'
                      : 'bg-[#FAF8FF] border-[2px] border-[#EAE0FA] hover:border-[#C9B3F2]'
                  }`}
                >
                  <div className="w-10 h-10 rounded-[12px] bg-[#FFE824] text-[#260559] flex items-center justify-center shrink-0">
                    <CalendarDays size={19} strokeWidth={2.5} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[14.5px] font-extrabold text-[#260559] leading-tight">
                      Pick Past JAMB Year
                    </div>
                    <p className="mt-0.5 text-[12px] font-semibold text-[#5A467A] leading-snug">
                      Sit an authentic year paper.
                    </p>
                  </div>
                </button>
              </div>

              {/* Year Selector Grid (visible when Past Year is active — shows ALL true years chronologically) */}
              {sourceMode === 'year' && chronologicalYears.length > 0 && (
                <div className="pt-1 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-extrabold uppercase tracking-wider text-[#5A467A]">
                    <span>
                      SELECT EXAM YEAR ({chronologicalYears[chronologicalYears.length - 1].year}–
                      {chronologicalYears[0].year} · {chronologicalYears.length} YRS)
                    </span>
                    {selectedYearMeta && (
                      <span className="text-[#6C19E5] normal-case tracking-normal">
                        {selectedYearMeta.matchedSubjectsCount}/4 subjects have direct{' '}
                        {selectedYearMeta.year} papers
                      </span>
                    )}
                  </div>
                  <div
                    className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2 max-h-[260px] overflow-y-auto pr-1"
                    data-testid="cbt-year-selector-grid"
                  >
                    {chronologicalYears.map(opt => {
                      const isPicked = opt.year === effectiveSelectedYear;
                      const isFull = opt.matchedSubjectsCount === 4;
                      return (
                        <button
                          key={opt.year}
                          type="button"
                          onClick={() => {
                            try {
                              sound.playTap();
                            } catch {
                              // ignore
                            }
                            setSelectedYear(opt.year);
                          }}
                          aria-pressed={isPicked}
                          className={`px-2.5 py-2 rounded-[14px] text-[13px] font-extrabold tabular-nums transition-transform active:translate-y-[1px] cursor-pointer inline-flex items-center justify-between gap-1 ${
                            isPicked
                              ? 'bg-[#2A085E] text-[#FFE51E]'
                              : isFull
                              ? 'bg-[#F4EFFC] text-[#260559] hover:bg-[#E7DCFA]'
                              : 'bg-[#FFF7ED] text-[#7C2D12] border border-[#FED7AA] hover:bg-[#FFEDD5]'
                          }`}
                          style={isPicked ? { boxShadow: '0 3px 0 #170338' } : undefined}
                        >
                          <span>{opt.year}</span>
                          <span
                            className={`text-[10.5px] px-1.5 py-0.5 rounded-full ${
                              isPicked
                                ? isFull
                                  ? 'bg-white/15 text-[#FFE51E]'
                                  : 'bg-[#FF7A00] text-white'
                                : isFull
                                ? 'bg-white text-[#6C19E5]'
                                : 'bg-white text-[#C2410C]'
                            }`}
                          >
                            {opt.matchedSubjectsCount}/4
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* Your 4 Registered JAMB Subjects for this Sitting */}
            <section
              className="bg-white rounded-[22px] p-4 sm:p-5"
              style={{ boxShadow: '0 4px 0 #E2C700' }}
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-[16px] sm:text-[17.5px] font-extrabold text-[#260559]">
                  Your 4 Exam Subjects
                </h2>
                <button
                  type="button"
                  onClick={() => navigate('/subjects')}
                  className="text-[12.5px] font-extrabold text-[#6C19E5] hover:underline cursor-pointer"
                >
                  Change subjects
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {data.subjects.map((subj, idx) => {
                  const subjReport = cbtReport.perSubject.find(
                    r => r.subjectCanonical === subj.canonicalName
                  );
                  const targetCount =
                    subjReport?.targetCount || (preset === 'full_180' ? (idx === 0 ? 60 : 40) : 10);
                  const availableCount = subjReport?.availableCount ?? targetCount;
                  const missingPaper = subjReport && !subjReport.hasDirectPaper;
                  return (
                    <div
                      key={subj.canonicalName}
                      className={`rounded-[16px] px-3 py-3 border ${
                        missingPaper
                          ? 'bg-[#FFF7ED] border-[#FDBA74]'
                          : 'bg-[#F8F5FF] border-[#E7DCFA]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#6C19E5]">
                          {subj.shortCode}
                        </span>
                        {idx === 0 && (
                          <Lock size={12} className="text-[#6E5C91]" aria-label="Compulsory" />
                        )}
                      </div>
                      <div className="mt-1 text-[14px] font-extrabold text-[#260559] truncate">
                        {subj.displayLabel}
                      </div>
                      <div
                        className={`mt-0.5 text-[12px] font-bold tabular-nums ${
                          missingPaper ? 'text-[#C2410C]' : 'text-[#5A467A]'
                        }`}
                      >
                        {missingPaper
                          ? `No ${effectiveSelectedYear} paper`
                          : availableCount < targetCount
                          ? `${availableCount}/${targetCount} authentic Qs`
                          : `${availableCount} questions`}
                      </div>
                    </div>
                  );
                })}
              </div>

              {cbtReport.isPartial && (
                <p className="mt-3 text-[12px] font-bold text-[#9A3412] bg-[#FFF7ED] border border-[#FED7AA] rounded-[12px] px-3 py-2">
                  {sourceMode === 'year'
                    ? `Only authentic ${effectiveSelectedYear} JAMB questions are loaded (${cbtReport.totalAvailable}/${cbtReport.totalTarget} across ${cbtReport.matchedSubjectsCount}/4 subjects). SABI never mixes in other years.`
                    : `Showing ${cbtReport.totalAvailable} unique authentic JAMB past questions available across your chosen subjects (zero repeated questions).`}
                </p>
              )}
            </section>

            {/* Start CTA */}
            <button
              type="button"
              disabled={cbtReport.totalAvailable === 0}
              onClick={handleStartExam}
              className="w-full py-4 px-6 rounded-[22px] bg-[#6C19E5] hover:brightness-105 disabled:opacity-50 text-white font-bold text-[18px] sm:text-[19px] tracking-[0.04em] uppercase flex items-center justify-center gap-2.5 transition-transform duration-100 active:translate-y-[2px] cursor-pointer disabled:cursor-not-allowed"
              style={{
                fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                boxShadow: '0 5px 0 #46099E',
              }}
            >
              <span>
                {cbtReport.totalAvailable === 0
                  ? `NO ${effectiveSelectedYear} QUESTIONS AVAILABLE`
                  : `START ${cbtReport.totalAvailable}-Q · ${
                      sourceMode === 'year' ? `${effectiveSelectedYear} PAPER` : 'CURRICULUM SHUFFLE'
                    }`}
              </span>
              <ArrowRight size={20} strokeWidth={2.8} />
            </button>
          </div>

          {/* RIGHT COLUMN (5/12): Strict Exam Rules + Past Mock History */}
          <div className="lg:col-span-5 space-y-4">
            {/* Strict Exam Hall Rules Card */}
            <section
              className="bg-white rounded-[22px] p-4 sm:p-5 border-[2px] border-[#6C19E5]/20"
              style={{ boxShadow: '0 4px 0 #E2C700' }}
            >
              <div className="flex items-center gap-2.5 mb-3">
                <div className="w-9 h-9 rounded-[11px] bg-[#FFEBD6] text-[#C2410C] flex items-center justify-center shrink-0">
                  <ShieldAlert size={19} strokeWidth={2.4} />
                </div>
                <h2 className="text-[16.5px] font-extrabold text-[#260559]">
                  Strict CBT Exam Rules
                </h2>
              </div>

              <ul className="space-y-2.5 text-[13.5px] font-semibold text-[#4A356E]">
                <li className="flex items-start gap-2">
                  <span className="mt-1 w-2 h-2 rounded-full bg-[#6C19E5] shrink-0" />
                  <span>
                    <strong className="text-[#260559]">No AI Coach or hints</strong> appear while
                    the exam clock is running.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-1 w-2 h-2 rounded-full bg-[#6C19E5] shrink-0" />
                  <span>
                    Switch freely between all 4 subjects, flag tricky questions, and use the
                    on-screen JAMB calculator.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-1 w-2 h-2 rounded-full bg-[#6C19E5] shrink-0" />
                  <span>
                    Auto-submits when the timer hits <strong className="text-[#260559]">00:00</strong>{' '}
                    and unlocks full script review with worked solutions.
                  </span>
                </li>
              </ul>
            </section>

            {/* Recent CBT Attempts */}
            <section
              className="bg-white rounded-[22px] p-4 sm:p-5"
              style={{ boxShadow: '0 4px 0 #E2C700' }}
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <History size={18} className="text-[#6C19E5]" />
                  <h2 className="text-[16.5px] font-extrabold text-[#260559]">
                    Recent CBT Mocks
                  </h2>
                </div>
                <span className="text-[11.5px] font-bold text-[#6E5C91]">
                  Estimate · not official JAMB
                </span>
              </div>

              {history.length === 0 ? (
                <div className="rounded-[16px] bg-[#FAF7FF] border border-dashed border-[#D8C5FA] p-4 text-center">
                  <Award size={26} className="mx-auto text-[#711AE3] mb-1.5" />
                  <p className="text-[13.5px] font-bold text-[#260559]">No CBT mocks taken yet</p>
                  <p className="mt-0.5 text-[12.5px] font-semibold text-[#5A467A]">
                    Start a 30-minute Quick Mock to benchmark your real exam readiness.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {history.slice(0, 4).map(item => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate('/cbt/results', { state: { result: item } })}
                      className="w-full rounded-[16px] bg-[#FAF7FF] hover:bg-[#F2E9FF] border border-[#E7DCFA] px-3.5 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-[14px] font-extrabold text-[#260559] truncate">
                          {item.title}
                        </div>
                        <div className="text-[12px] font-semibold text-[#5A467A]">
                          {item.correctCount}/{item.totalQuestions} correct · {item.accuracyPercent}%
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className="text-[18px] font-bold text-[#6C19E5] tabular-nums leading-none"
                          style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                        >
                          {item.scaledUtme400}
                        </div>
                        <div className="text-[10.5px] font-bold text-[#6E5C91]">/400 est.</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {/* Quick shortcut to Diagnostic if unsure */}
              <button
                type="button"
                onClick={() => navigate('/diagnostic')}
                className="mt-3.5 w-full rounded-[15px] bg-[#FFF8D6] hover:bg-[#FFF2B5] border border-[#F0D75B] px-3.5 py-2.5 flex items-center justify-between text-left cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Compass size={16} className="text-[#6C19E5] shrink-0" />
                  <span className="text-[13px] font-extrabold text-[#260559] truncate">
                    Want a shorter 12-Q baseline first? Try Diagnostic
                  </span>
                </div>
                <ArrowRight size={15} className="text-[#6C19E5] shrink-0" />
              </button>
            </section>
          </div>
        </div>
      </main>
    </SabiAppChrome>
  );
}
