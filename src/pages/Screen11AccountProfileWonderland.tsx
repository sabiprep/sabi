import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  CreditCard,
  FileText,
  Lock,
  LogOut,
  ShieldCheck,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { SabiAppChrome } from '../components/common/SabiAppChrome';
import { SabiBrandEmblem } from '../components/common/SabiBrandEmblem';
import { useAuth } from '../context/AuthContext';
import { apiDeleteJson, apiPatchJson, describeApiFailure } from '../utils/apiClient';
import { BILLING_UPDATED_EVENT } from '../utils/billingClient';
import {
  fetchAiConsentFromServer,
  fetchNotificationPreferencesFromServer,
  saveAiConsentToServer,
  saveNotificationPreferencesToServer,
} from '../utils/notificationsClient';
import { getWonderlandDashboardState } from '../utils/wonderlandStudentState';
import { loadPracticeAiConfig } from '../utils/sabiAiPracticeConfig';
import { saveAssistantSettings } from '../utils/sabiAssistantStore';
import { LANGUAGE_STYLE_OPTIONS } from '../data/onboardingQuestions';
import { sound } from '../utils/soundEffects';
import { readScopedItem, writeScopedItem } from '../utils/accountStorage';

interface AppPreferencesState {
  soundEnabled: boolean;
  dailyReminder: boolean;
  quietHours: boolean;
  aiExplanationsConsent: boolean;
}

const PREFS_STORAGE_KEY = 'sabi_wonderland_prefs_v1';

function loadPrefs(): AppPreferencesState {
  const defaults: AppPreferencesState = {
    soundEnabled: true,
    dailyReminder: true,
    quietHours: true,
    aiExplanationsConsent: true,
  };
  try {
    const raw = readScopedItem(PREFS_STORAGE_KEY);
    return raw ? { ...defaults, ...JSON.parse(raw) } : defaults;
  } catch {
    return defaults;
  }
}

/**
 * SCREEN 11 (`/profile`): ACCOUNT, JAMB PROFILE & SETTINGS
 * Replaces the placeholder Profile screen with a complete SABI Wonderland Account hub.
 */
export function Screen11AccountProfileWonderland() {
  const navigate = useNavigate();
  const { profile, user, signOut, refreshProfile } = useAuth();
  const [progressRev, setProgressRev] = useState(0);
  const [planRev, setPlanRev] = useState(0);
  useEffect(() => {
    const onUpdated = () => setProgressRev((r) => r + 1);
    const onBillingUpdated = () => setPlanRev((r) => r + 1);
    window.addEventListener('sabi-progress-updated', onUpdated);
    window.addEventListener(BILLING_UPDATED_EVENT, onBillingUpdated);
    return () => {
      window.removeEventListener('sabi-progress-updated', onUpdated);
      window.removeEventListener(BILLING_UPDATED_EVENT, onBillingUpdated);
    };
  }, []);
  const data = useMemo(() => getWonderlandDashboardState(), [profile, progressRev]);
  const aiConfig = useMemo(
    () => loadPracticeAiConfig(data.subjects.map(s => s.canonicalName)),
    [data.subjects]
  );

  const storedOnboarding = useMemo(() => {
    if (profile?.onboarding_answers && typeof profile.onboarding_answers === 'object') {
      return profile.onboarding_answers;
    }
    if (typeof window === 'undefined') return null;
    try {
      const raw =
        readScopedItem('sabi_onboarding_v3_answers') ||
        readScopedItem('sabi_onboarding_wonderland_v3_draft') ||
        readScopedItem('sabi_onboarding_v2_answers');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }, [profile]);

  const [fullName, setFullName] = useState(profile?.full_name || data.fullName);
  const email =
    profile?.email ||
    user?.email ||
    readScopedItem('sabi_user_email') ||
    '';
  const uniqueId =
    profile?.sabi_unique_id ||
    readScopedItem('sabi_unique_id') ||
    'PENDING';
  const [targetCourse, setTargetCourse] = useState(
    storedOnboarding?.targetCourse || ''
  );
  const [targetUniversity, setTargetUniversity] = useState(
    storedOnboarding?.targetUniversity || ''
  );
  const [targetScore, setTargetScore] = useState(() => {
    const raw = profile?.target_score ?? storedOnboarding?.targetScore;
    const num = Number(raw);
    return Number.isFinite(num) && num >= 100 && num <= 400 ? String(Math.round(num)) : '280';
  });
  const [dailyStudyHours, setDailyStudyHours] = useState(
    String(storedOnboarding?.dailyStudyHours || '2–3 hours')
  );
  const [explanationPreference, setExplanationPreference] = useState(
    String(storedOnboarding?.explanationPreference || 'Detailed, step-by-step explanations')
  );
  const [languagePreference, setLanguagePreference] = useState<'english' | 'mixed' | 'pidgin'>(() => {
    const raw = String(storedOnboarding?.languagePreference || 'english').toLowerCase();
    return raw === 'pidgin' || raw === 'mixed' ? raw : 'english';
  });
  const [prefs, setPrefs] = useState<AppPreferencesState>(loadPrefs);
  const [copied, setCopied] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [saveError, setSaveError] = useState('');
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState('');

  useEffect(() => {
    if (profile?.full_name) setFullName(profile.full_name);
    const ans =
      profile?.onboarding_answers && typeof profile.onboarding_answers === 'object'
        ? profile.onboarding_answers
        : null;
    if (ans?.targetCourse) setTargetCourse(String(ans.targetCourse));
    if (ans?.targetUniversity) setTargetUniversity(String(ans.targetUniversity));
    const scoreNum = Number(profile?.target_score ?? ans?.targetScore);
    if (Number.isFinite(scoreNum) && scoreNum >= 100 && scoreNum <= 400) {
      setTargetScore(String(Math.round(scoreNum)));
    }
    if (ans?.dailyStudyHours) setDailyStudyHours(String(ans.dailyStudyHours));
    if (ans?.explanationPreference) setExplanationPreference(String(ans.explanationPreference));
    if (ans?.languagePreference) {
      const langRaw = String(ans.languagePreference).toLowerCase();
      if (langRaw === 'english' || langRaw === 'mixed' || langRaw === 'pidgin') {
        setLanguagePreference(langRaw);
      }
    }
  }, [profile]);

  const [prefsSyncNotice, setPrefsSyncNotice] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchNotificationPreferencesFromServer(),
      fetchAiConsentFromServer(),
    ]).then(([serverNotifPrefs, aiConsent]) => {
      if (!active) return;
      setPrefs((prev) => {
        const next: AppPreferencesState = {
          ...prev,
          ...(serverNotifPrefs
            ? {
                dailyReminder: serverNotifPrefs.dailyStreakReminders,
                quietHours: serverNotifPrefs.quietHoursEnabled,
              }
            : {}),
          ...(aiConsent.granted !== null
            ? { aiExplanationsConsent: aiConsent.granted }
            : {}),
        };
        writeScopedItem(PREFS_STORAGE_KEY, JSON.stringify(next));
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, []);

  const currentPlanLabel = useMemo(
    () => readScopedItem('sabi_plan_label') || 'Free Scholar',
    [planRev, progressRev, profile]
  );

  const handleTogglePref = (key: keyof AppPreferencesState) => {
    setPrefs(prev => {
      const next = { ...prev, [key]: !prev[key] };
      if (key === 'soundEnabled') {
        sound.setEnabled(next.soundEnabled);
      }
      writeScopedItem(PREFS_STORAGE_KEY, JSON.stringify(next));
      if (key === 'dailyReminder' || key === 'quietHours') {
        void saveNotificationPreferencesToServer({
          dailyStreakReminders: next.dailyReminder,
          quietHoursEnabled: next.quietHours,
        }).then((synced) => {
          if (synced) {
            setPrefsSyncNotice('Synced to account');
            window.setTimeout(() => setPrefsSyncNotice(''), 2000);
          }
        });
      }
      if (key === 'aiExplanationsConsent') {
        void saveAiConsentToServer(next.aiExplanationsConsent).then((synced) => {
          if (synced) {
            setPrefsSyncNotice('AI consent updated');
            window.setTimeout(() => setPrefsSyncNotice(''), 2000);
          }
        });
      }
      if (next.soundEnabled) {
        try {
          sound.playTap();
        } catch {
          // ignore
        }
      }
      return next;
    });
  };

  const handleSaveIdentity = async () => {
    setSaveError('');
    setSavedNotice('');

    const cleanedName = fullName.trim();
    const cleanedCourse = targetCourse.trim();
    const cleanedUniversity = targetUniversity.trim();
    const parsedScore = Number(targetScore);

    if (cleanedName.length < 2) {
      setSaveError('Full name must be at least 2 characters.');
      return;
    }
    if (!Number.isInteger(parsedScore) || parsedScore < 100 || parsedScore > 400) {
      setSaveError('Target UTME score must be a whole number between 100 and 400.');
      return;
    }

    setSavingProfile(true);
    const payload: Record<string, unknown> = {
      fullName: cleanedName,
      targetScore: parsedScore,
      dailyStudyHours,
      explanationPreference,
      languagePreference,
    };
    if (cleanedCourse.length >= 2) payload.targetCourse = cleanedCourse;
    if (cleanedUniversity.length >= 2) payload.targetUniversity = cleanedUniversity;

    const res = await apiPatchJson('/api/profile/me', payload);
    setSavingProfile(false);

    if (!res.ok) {
      setSaveError(describeApiFailure(res, 'Could not sync profile changes to your account.'));
      return;
    }

    try {
      sound.playSuccess();
    } catch {
      // ignore
    }

    if (typeof window !== 'undefined') {
      writeScopedItem('sabi_user_name', cleanedName, { mirrorUnscoped: true });
      const nextOnboarding = {
        ...(storedOnboarding || {}),
        fullName: cleanedName,
        chosenSubjects: data.subjects.map(s => s.canonicalName),
        targetScore: parsedScore,
        dailyStudyHours,
        explanationPreference,
        languagePreference,
        ...(cleanedCourse ? { targetCourse: cleanedCourse } : {}),
        ...(cleanedUniversity ? { targetUniversity: cleanedUniversity } : {}),
      };
      writeScopedItem('sabi_onboarding_v3_answers', JSON.stringify(nextOnboarding), {
        mirrorUnscoped: true,
      });
      saveAssistantSettings({
        language: languagePreference === 'pidgin' ? 'pidgin' : 'english',
        explanationDepth: /brief|straight|short/i.test(explanationPreference)
          ? 'short'
          : 'detailed',
      });
      window.dispatchEvent(new Event('sabi-progress-updated'));
    }

    void refreshProfile();
    setSavedNotice('Profile synced to your SABI account!');
    window.setTimeout(() => setSavedNotice(''), 2600);
  };

  const handleCopyId = () => {
    navigator.clipboard?.writeText(uniqueId).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleSignOut = async () => {
    await signOut();
    navigate('/welcome', { replace: true });
  };

  const handleConfirmDeleteAccount = async () => {
    if (deletingAccount) return;
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      setDeleteAccountError('Type DELETE to permanently delete your SABI account and data.');
      return;
    }

    const deletedUserId = user?.id ?? profile?.id ?? null;
    setDeletingAccount(true);
    setDeleteAccountError('');

    const res = await apiDeleteJson('/api/profile/me');
    if (!res.ok) {
      setDeletingAccount(false);
      setDeleteAccountError(
        describeApiFailure(res, 'Could not delete your SABI account right now.')
      );
      return;
    }

    await signOut({
      skipCloudFlush: true,
      clearLocalAttachments: true,
      targetUserId: deletedUserId,
    });
    setDeletingAccount(false);
    setShowDeleteModal(false);
    navigate('/welcome', { replace: true });
  };

  return (
    <SabiAppChrome
      activeTab="profile"
      backdropVariant="home"
      streakDays={data.streakDays}
      xpBalance={data.xpBalance}
    >
      <main className="w-full max-w-[1200px] mx-auto px-3.5 sm:px-5 lg:px-8 pt-3 sm:pt-5 lg:pt-6">
        {/* 1. PAGE HEADER + 3-DASH MENU TRIGGER */}
        <header className="flex items-center justify-between gap-3 mb-4 sm:mb-5">
          <div>
            <h1
              className="text-[28px] sm:text-[34px] font-bold text-[#260559] leading-tight"
              style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
            >
              Account & Profile
            </h1>
            <p className="text-[13.5px] sm:text-[15px] font-semibold text-[#3C2263]">
              Manage your JAMB profile, SABI ID, and study preferences.
            </p>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
          {/* LEFT COLUMN (7/12): Candidate Identity + JAMB Combination */}
          <div className="lg:col-span-7 space-y-4">
            {/* CANDIDATE IDENTITY & SABI UNIQUE ID */}
            <section
              className="bg-white rounded-[24px] p-4 sm:p-6"
              style={{ boxShadow: '0 4px 0 #E2C700' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-[#F2ECFC]">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-[56px] h-[56px] rounded-full bg-[#6C19E5] text-[#FFE824] flex items-center justify-center font-extrabold text-[22px] shrink-0 shadow-[0_3.5px_0_#46099E]">
                    {(fullName.trim().charAt(0) || 'A').toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div
                      className="text-[20px] sm:text-[22px] font-bold text-[#260559] leading-tight truncate"
                      style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                    >
                      {fullName || 'Ada'}
                    </div>
                    <div className="text-[13px] font-semibold text-[#5A467A] truncate">{email}</div>
                  </div>
                </div>

                {/* Copyable SABI Unique ID Chip */}
                <button
                  type="button"
                  onClick={handleCopyId}
                  className="px-3.5 py-2 rounded-[14px] bg-[#2A085E] text-[#FFE824] flex items-center gap-2 text-[13px] font-extrabold cursor-pointer active:translate-y-[1px]"
                >
                  <span>ID: {uniqueId}</span>
                  {copied ? <Check size={15} /> : <Copy size={14} />}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 mb-4">
                <div>
                  <label
                    htmlFor="profile-full-name"
                    className="block text-[12.5px] font-extrabold text-[#4F3B73] mb-1.5"
                  >
                    Full Name
                  </label>
                  <input
                    id="profile-full-name"
                    type="text"
                    value={fullName}
                    onChange={e => setFullName(e.target.value)}
                    className="w-full px-4 py-3 rounded-[14px] bg-[#FAF8FF] border border-[#E5DAF9] text-[14.5px] font-extrabold text-[#260559] focus:outline-none focus:ring-2 focus:ring-[#6C19E5]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="profile-course"
                    className="block text-[12.5px] font-extrabold text-[#4F3B73] mb-1.5"
                  >
                    Intended Course
                  </label>
                  <input
                    id="profile-course"
                    type="text"
                    value={targetCourse}
                    onChange={e => setTargetCourse(e.target.value)}
                    className="w-full px-4 py-3 rounded-[14px] bg-[#FAF8FF] border border-[#E5DAF9] text-[14.5px] font-extrabold text-[#260559] focus:outline-none focus:ring-2 focus:ring-[#6C19E5]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="profile-university"
                    className="block text-[12.5px] font-extrabold text-[#4F3B73] mb-1.5"
                  >
                    Preferred Institution
                  </label>
                  <input
                    id="profile-university"
                    type="text"
                    value={targetUniversity}
                    onChange={e => setTargetUniversity(e.target.value)}
                    className="w-full px-4 py-3 rounded-[14px] bg-[#FAF8FF] border border-[#E5DAF9] text-[14.5px] font-extrabold text-[#260559] focus:outline-none focus:ring-2 focus:ring-[#6C19E5]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="profile-target-score"
                    className="block text-[12.5px] font-extrabold text-[#4F3B73] mb-1.5"
                  >
                    Target UTME Score (100–400)
                  </label>
                  <input
                    id="profile-target-score"
                    type="number"
                    min={100}
                    max={400}
                    inputMode="numeric"
                    value={targetScore}
                    onChange={e => setTargetScore(e.target.value)}
                    className="w-full px-4 py-3 rounded-[14px] bg-[#FAF8FF] border border-[#E5DAF9] text-[14.5px] font-extrabold text-[#260559] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#6C19E5]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="profile-daily-hours"
                    className="block text-[12.5px] font-extrabold text-[#4F3B73] mb-1.5"
                  >
                    Daily Study Commitment
                  </label>
                  <select
                    id="profile-daily-hours"
                    value={dailyStudyHours}
                    onChange={e => setDailyStudyHours(e.target.value)}
                    className="w-full px-4 py-3 rounded-[14px] bg-[#FAF8FF] border border-[#E5DAF9] text-[14px] font-extrabold text-[#260559] focus:outline-none focus:ring-2 focus:ring-[#6C19E5]"
                  >
                    <option value="1 hour or less">1 hour or less</option>
                    <option value="2–3 hours">2–3 hours</option>
                    <option value="4 hours or more">4 hours or more</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="profile-language-style"
                    className="block text-[12.5px] font-extrabold text-[#4F3B73] mb-1.5"
                  >
                    Tutor Language Style
                  </label>
                  <select
                    id="profile-language-style"
                    value={languagePreference}
                    onChange={e =>
                      setLanguagePreference(
                        e.target.value as 'english' | 'mixed' | 'pidgin'
                      )
                    }
                    className="w-full px-4 py-3 rounded-[14px] bg-[#FAF8FF] border border-[#E5DAF9] text-[14px] font-extrabold text-[#260559] focus:outline-none focus:ring-2 focus:ring-[#6C19E5]"
                  >
                    {LANGUAGE_STYLE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="profile-explanation-style"
                    className="block text-[12.5px] font-extrabold text-[#4F3B73] mb-1.5"
                  >
                    Default AI Explanation Style
                  </label>
                  <select
                    id="profile-explanation-style"
                    value={explanationPreference}
                    onChange={e => setExplanationPreference(e.target.value)}
                    className="w-full px-4 py-3 rounded-[14px] bg-[#FAF8FF] border border-[#E5DAF9] text-[14px] font-extrabold text-[#260559] focus:outline-none focus:ring-2 focus:ring-[#6C19E5]"
                  >
                    <option value="Detailed, step-by-step explanations">
                      Detailed, step-by-step explanations
                    </option>
                    <option value="Brief and straight to the point">
                      Brief and straight to the point
                    </option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span
                  className={`text-[12.5px] font-bold ${
                    saveError ? 'text-[#B91C1C]' : 'text-[#059669]'
                  }`}
                >
                  {saveError || savedNotice}
                </span>
                <button
                  type="button"
                  disabled={savingProfile}
                  onClick={() => void handleSaveIdentity()}
                  className="px-5 py-3 rounded-[16px] bg-[#6C19E5] hover:brightness-105 text-white font-bold text-[14.5px] uppercase tracking-wide cursor-pointer active:translate-y-[1px] disabled:opacity-60"
                  style={{
                    fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                    boxShadow: '0 4px 0 #46099E',
                  }}
                >
                  {savingProfile ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </section>

            {/* JAMB 4-SUBJECT COMBINATION */}
            <section
              className="bg-white rounded-[24px] p-4 sm:p-6"
              style={{ boxShadow: '0 4px 0 #E2C700' }}
            >
              <div className="flex items-center justify-between gap-2 mb-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-[12px] bg-[#EFE6FF] text-[#6C19E5] flex items-center justify-center">
                    <BookOpen size={19} strokeWidth={2.4} />
                  </div>
                  <h2 className="text-[17px] sm:text-[18.5px] font-extrabold text-[#260559]">
                    Your 4 JAMB Subjects
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/subjects')}
                  className="text-[13px] font-extrabold text-[#6C19E5] hover:underline cursor-pointer"
                >
                  Change subjects
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {data.subjects.map(subj => {
                  const isEnglish = subj.canonicalName === 'English Language';
                  return (
                    <div
                      key={subj.canonicalName}
                      className={`rounded-[16px] px-3.5 py-3 flex items-center justify-between gap-2 ${
                        isEnglish
                          ? 'bg-[#2A085E] text-[#FFE824]'
                          : 'bg-[#F5F0FF] text-[#260559]'
                      }`}
                    >
                      <span className="text-[14px] font-extrabold truncate">
                        {subj.displayLabel}
                      </span>
                      {isEnglish ? (
                        <Lock size={15} className="text-[#FFE824] shrink-0" />
                      ) : (
                        <span className="text-[12.5px] font-extrabold tabular-nums text-[#6C19E5]">
                          {subj.percent}%
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN (5/12): Quick Studio & Subscription Cards + Preferences */}
          <div className="lg:col-span-5 space-y-4">
            {/* DIRECT JUMP TO SABI AI PRACTICE STUDIO */}
            <button
              type="button"
              onClick={() => navigate('/settings/practice')}
              className="w-full rounded-[24px] bg-[#3B0D91] p-5 text-left text-white flex items-center justify-between gap-3 transition-transform active:translate-y-[1px] cursor-pointer"
              style={{ boxShadow: '0 5px 0 #23055B' }}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-[15px] bg-[#FFE824] text-[#260559] flex items-center justify-center shrink-0">
                  <SabiBrandEmblem size={24} />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-extrabold uppercase tracking-[0.07em] text-[#FFE824]">
                    SABI AI PRACTICE STUDIO
                  </div>
                  <div className="text-[16.5px] font-extrabold leading-snug mt-0.5 truncate">
                    {aiConfig.blueprint
                      ? `Active: ${aiConfig.blueprint.headline}`
                      : 'Configure focus & send to SABI AI'}
                  </div>
                </div>
              </div>
              <ChevronRight size={20} className="text-[#FFE824] shrink-0" />
            </button>

            {/* SUBSCRIPTION ACCESS CARD */}
            <button
              type="button"
              onClick={() => navigate('/subscriptions')}
              className="w-full rounded-[22px] bg-white p-4 sm:p-5 text-left flex items-center justify-between gap-3 transition-transform active:translate-y-[1px] cursor-pointer"
              style={{ boxShadow: '0 4px 0 #E2C700' }}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-[14px] bg-[#FFEBD6] text-[#C2410C] flex items-center justify-center shrink-0">
                  <CreditCard size={21} strokeWidth={2.4} />
                </div>
                <div className="min-w-0">
                  <div className="text-[15.5px] font-extrabold text-[#260559] truncate">
                    Plan: {currentPlanLabel}
                  </div>
                  <div className="text-[12.5px] font-semibold text-[#5A467A]">
                    View JAMB Season Unlock & AI credits
                  </div>
                </div>
              </div>
              <ChevronRight size={19} className="text-[#8B76B3] shrink-0" />
            </button>

            {/* APP & PRIVACY TOGGLES */}
            <section
              className="bg-white rounded-[24px] p-4 sm:p-5 space-y-3"
              style={{ boxShadow: '0 4px 0 #E2C700' }}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <h2 className="text-[16.5px] font-extrabold text-[#260559]">
                  Preferences & Privacy
                </h2>
                {prefsSyncNotice && (
                  <span className="text-[11.5px] font-bold text-[#059669]">{prefsSyncNotice}</span>
                )}
              </div>

              {[
                {
                  key: 'soundEnabled' as const,
                  label: 'Sound & tap feedback',
                  desc: 'Play crisp audio cues on streaks and answers',
                  Icon: Volume2,
                },
                {
                  key: 'dailyReminder' as const,
                  label: 'Daily streak reminders',
                  desc: 'Gentle nudge when your daily goal is unfinished',
                  Icon: Bell,
                },
                {
                  key: 'aiExplanationsConsent' as const,
                  label: 'SABI AI Coach & explanations',
                  desc: 'Allow SABI AI to tailor explanations & study plans',
                  Icon: ShieldCheck,
                },
              ].map(({ key, label, desc, Icon }) => {
                const enabled = prefs[key];
                return (
                  <button
                    key={key}
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    onClick={() => handleTogglePref(key)}
                    className="w-full py-2 flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <Icon size={18} className="text-[#6C19E5] mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[14px] font-extrabold text-[#260559] leading-tight">
                          {label}
                        </div>
                        <div className="text-[12px] font-semibold text-[#5A467A] leading-snug mt-0.5">
                          {desc}
                        </div>
                      </div>
                    </div>

                    <div
                      className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                        enabled ? 'bg-[#6C19E5]' : 'bg-[#DED5F2]'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full bg-white transition-transform ${
                          enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </div>
                  </button>
                );
              })}

              <div className="pt-2 border-t border-[#F2ECFC] space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('/privacy')}
                    className="py-2.5 px-3 rounded-[13px] bg-[#FAF8FF] hover:bg-[#F3ECFF] text-[#4F3B73] font-extrabold text-[12.5px] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck size={15} className="text-[#6C19E5]" />
                    <span>Privacy Policy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/terms')}
                    className="py-2.5 px-3 rounded-[13px] bg-[#FAF8FF] hover:bg-[#F3ECFF] text-[#4F3B73] font-extrabold text-[12.5px] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FileText size={15} className="text-[#6C19E5]" />
                    <span>Terms of Service</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full py-3 rounded-[15px] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] font-extrabold text-[14px] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogOut size={17} />
                  <span>Sign Out</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDeleteConfirmText('');
                    setDeleteAccountError('');
                    setShowDeleteModal(true);
                  }}
                  className="w-full py-2.5 rounded-[14px] border border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-[#991B1B] font-extrabold text-[13px] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Trash2 size={15} />
                  <span>Delete Account &amp; Data</span>
                </button>
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* PERMANENT ACCOUNT DELETION CONFIRMATION MODAL */}
      {showDeleteModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm permanent account deletion"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#170338]/70 backdrop-blur-xs px-4"
          onClick={() => !deletingAccount && setShowDeleteModal(false)}
        >
          <div
            className="w-full max-w-[420px] rounded-[26px] bg-white p-5 sm:p-6 text-[#260559] space-y-4"
            style={{ boxShadow: '0 6px 0 #E2C700' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-[14px] bg-[#FEE2E2] text-[#B91C1C] flex items-center justify-center shrink-0">
                  <Trash2 size={21} />
                </div>
                <div>
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#B91C1C]">
                    PERMANENT ACTION
                  </div>
                  <h3
                    className="text-[20px] font-bold text-[#260559] leading-tight"
                    style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                  >
                    Delete SABI Account?
                  </h3>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setShowDeleteModal(false)}
                aria-label="Close delete confirmation"
                className="w-9 h-9 rounded-full bg-[#F3EEFD] text-[#260559] flex items-center justify-center cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-[13.5px] font-semibold text-[#4F3B73] leading-relaxed">
              This permanently removes your SABI profile, XP, streaks, league rank, topic mastery,
              and saved questions from our servers and signs you out on this device.
            </p>

            <div>
              <label
                htmlFor="profile-delete-confirm"
                className="block text-[12.5px] font-extrabold text-[#260559] mb-1.5"
              >
                Type <span className="font-mono text-[#B91C1C]">DELETE</span> to confirm
              </label>
              <input
                id="profile-delete-confirm"
                type="text"
                value={deleteConfirmText}
                onChange={(e) => {
                  setDeleteConfirmText(e.target.value);
                  if (deleteAccountError) setDeleteAccountError('');
                }}
                placeholder="DELETE"
                className="w-full px-4 py-3 rounded-[14px] bg-[#FAF8FF] border border-[#E5DAF9] text-[14.5px] font-extrabold text-[#260559] focus:outline-none focus:ring-2 focus:ring-[#DC2626]"
              />
            </div>

            {deleteAccountError && (
              <div className="rounded-[13px] bg-[#FEE2E2] px-3.5 py-2 text-[12.5px] font-bold text-[#991B1B]">
                {deleteAccountError}
              </div>
            )}

            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => void handleConfirmDeleteAccount()}
                className="flex-1 py-3.5 rounded-[16px] bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 text-white font-bold text-[14.5px] uppercase tracking-wide cursor-pointer"
                style={{
                  fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                  boxShadow: '0 4px 0 #991B1B',
                }}
              >
                {deletingAccount ? 'Deleting...' : 'Delete Permanently'}
              </button>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setShowDeleteModal(false)}
                className="px-4 py-3.5 rounded-[16px] bg-[#F3EEFD] text-[#260559] font-extrabold text-[14px] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </SabiAppChrome>
  );
}
