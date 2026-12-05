import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FileText,
  Lock,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { SabiPurpleBookLogo, SabiWonderlandShell } from '../components/common/SabiWonderlandShell';
import { useAuth } from '../context/AuthContext';
import { apiDeleteJson, describeApiFailure } from '../utils/apiClient';

export type LegalSectionMode = 'privacy' | 'terms' | 'delete-account';

const SECTION_TABS: Array<{ id: LegalSectionMode; label: string; path: string }> = [
  { id: 'privacy', label: 'Privacy Policy', path: '/privacy' },
  { id: 'terms', label: 'Terms of Service', path: '/terms' },
  { id: 'delete-account', label: 'Delete Account', path: '/delete-account' },
];

/**
 * SCREEN 26 (`/privacy`, `/terms`, `/delete-account`)
 * Public Google Play Store compliance hub providing SABI's Privacy Policy,
 * Terms of Service, and self-service Account & Data Deletion request workflow.
 */
export function Screen26LegalWonderland({
  section = 'privacy',
}: {
  section?: LegalSectionMode;
}) {
  const navigate = useNavigate();
  const { status, user, profile, signOut } = useAuth();
  const isAuthenticated = status === 'authenticated' && Boolean(user);

  const [confirmWord, setConfirmWord] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletedDone, setDeletedDone] = useState(false);

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate(isAuthenticated ? '/profile' : '/welcome', { replace: true });
    }
  };

  const handlePermanentDelete = async () => {
    if (!isAuthenticated || deleting) return;
    if (confirmWord.trim().toUpperCase() !== 'DELETE') {
      setDeleteError('Type DELETE in capital letters to confirm permanent account removal.');
      return;
    }

    setDeleting(true);
    setDeleteError(null);

    const res = await apiDeleteJson('/api/profile/me');
    if (!res.ok) {
      setDeleting(false);
      setDeleteError(
        describeApiFailure(res, 'Could not complete account deletion right now.')
      );
      return;
    }

    await signOut();
    setDeleting(false);
    setDeletedDone(true);
    window.setTimeout(() => {
      navigate('/welcome', { replace: true });
    }, 1800);
  };

  return (
    <SabiWonderlandShell>
      <main className="w-full max-w-[820px] mx-auto px-4 sm:px-6 py-6 sm:py-10">
        {/* Top Navigation + Brand */}
        <div className="flex items-center justify-between gap-3 mb-5">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white text-[#260559] font-extrabold text-[13.5px] cursor-pointer active:translate-y-[1px]"
            style={{ boxShadow: '0 3px 0 #E2C700' }}
          >
            <ArrowLeft size={17} strokeWidth={2.6} />
            <span>Back</span>
          </button>

          <SabiPurpleBookLogo size="sm" to={isAuthenticated ? '/home' : '/welcome'} />

          <div className="w-[74px]" aria-hidden="true" />
        </div>

        {/* Section Switcher Tabs */}
        <nav
          aria-label="SABI legal and data safety pages"
          className="grid grid-cols-3 gap-2 p-1.5 rounded-[20px] bg-white/85 backdrop-blur-xs mb-5"
          style={{ boxShadow: '0 4px 0 #E2C700' }}
        >
          {SECTION_TABS.map((tab) => {
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => navigate(tab.path)}
                className={`py-2.5 px-3 rounded-[15px] text-[12.5px] sm:text-[13.5px] font-extrabold transition-colors cursor-pointer ${
                    active
                    ? tab.id === 'delete-account'
                      ? 'bg-[#DC2626] text-white'
                      : 'bg-[#6C19E5] text-white'
                    : 'text-[#260559] hover:bg-[#F5F0FF]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Main Content Card */}
        <section
          className="bg-white rounded-[28px] p-5 sm:p-8 text-[#260559]"
          style={{ boxShadow: '0 6px 0 #E2C700' }}
        >
          {section === 'privacy' && (
            <div className="space-y-5">
              <div className="flex items-start gap-3.5 pb-4 border-b border-[#F2ECFC]">
                <div className="w-12 h-12 rounded-[16px] bg-[#EFE6FF] text-[#6C19E5] flex items-center justify-center shrink-0">
                  <ShieldCheck size={25} strokeWidth={2.4} />
                </div>
                <div>
                  <div className="text-[11.5px] font-extrabold uppercase tracking-[0.07em] text-[#6C19E5]">
                    GOOGLE PLAY DATA SAFETY &amp; PRIVACY
                  </div>
                  <h1
                    className="text-[24px] sm:text-[30px] font-bold leading-tight text-[#260559]"
                    style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                  >
                    SABI JAMB CBT Privacy Policy
                  </h1>
                  <p className="text-[12.5px] font-bold text-[#5A467A] mt-0.5">
                    Effective Date: January 2026 · Package ID: ng.sabi.jambcbt
                  </p>
                </div>
              </div>

              <div className="space-y-4 text-[14px] sm:text-[14.5px] font-semibold text-[#3C2263] leading-relaxed">
                <div>
                  <h2 className="text-[16px] font-extrabold text-[#260559] mb-1">
                    1. Information We Collect
                  </h2>
                  <p>
                    To deliver personalized JAMB UTME exam prep, progress tracking, and league
                    standings, SABI collects your account registration details (name, email
                    address, optional phone number, state of origin), your 4 chosen JAMB subjects,
                    target course/university, practice answers, mock exam results, streaks, XP, and
                    saved questions.
                  </p>
                </div>

                <div>
                  <h2 className="text-[16px] font-extrabold text-[#260559] mb-1">
                    2. How Your Data Is Used &amp; Protected
                  </h2>
                  <p>
                    Your study activity powers adaptive topic recommendations, your 5-day mastery
                    evidence tracker, cross-device progress sync, and SABI AI step-by-step tutor
                    explanations. All traffic between the Android app, web app, and SABI servers is
                    encrypted over HTTPS/TLS. Cleartext HTTP traffic and unencrypted backups are
                    disabled.
                  </p>
                </div>

                <div>
                  <h2 className="text-[16px] font-extrabold text-[#260559] mb-1">
                    3. Zero Third-Party Ad Tracking or Data Sales
                  </h2>
                  <p>
                    SABI never sells student personal information and does not embed third-party ad
                    networks. Authenticated AI tutoring requests send only question context and
                    study prompts to generate explanations without advertising profiles.
                  </p>
                </div>

                <div>
                  <h2 className="text-[16px] font-extrabold text-[#260559] mb-1">
                    4. Your Rights &amp; Permanent Deletion
                  </h2>
                  <p>
                    You can export, update, or permanently delete your account and associated study
                    records anytime directly inside the app under{' '}
                    <span className="font-extrabold text-[#6C19E5]">Profile &rarr; Delete Account</span>{' '}
                    or from the public{' '}
                    <button
                      type="button"
                      onClick={() => navigate('/delete-account')}
                      className="text-[#6C19E5] font-extrabold underline cursor-pointer"
                    >
                      Delete Account page
                    </button>
                    . For privacy inquiries, email{' '}
                    <a
                      href="mailto:support@sabi.ng"
                      className="text-[#6C19E5] font-extrabold underline"
                    >
                      support@sabi.ng
                    </a>
                    .
                  </p>
                </div>
              </div>
            </div>
          )}

          {section === 'terms' && (
            <div className="space-y-5">
              <div className="flex items-start gap-3.5 pb-4 border-b border-[#F2ECFC]">
                <div className="w-12 h-12 rounded-[16px] bg-[#EFE6FF] text-[#6C19E5] flex items-center justify-center shrink-0">
                  <FileText size={24} strokeWidth={2.4} />
                </div>
                <div>
                  <div className="text-[11.5px] font-extrabold uppercase tracking-[0.07em] text-[#6C19E5]">
                    CANDIDATE AGREEMENT
                  </div>
                  <h1
                    className="text-[24px] sm:text-[30px] font-bold leading-tight text-[#260559]"
                    style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                  >
                    Terms of Service
                  </h1>
                  <p className="text-[12.5px] font-bold text-[#5A467A] mt-0.5">
                    SABI JAMB UTME Preparation Platform · Web &amp; Android
                  </p>
                </div>
              </div>

              <div className="space-y-4 text-[14px] sm:text-[14.5px] font-semibold text-[#3C2263] leading-relaxed">
                <div>
                  <h2 className="text-[16px] font-extrabold text-[#260559] mb-1">
                    1. Educational Purpose
                  </h2>
                  <p>
                    SABI provides JAMB UTME practice questions, strict CBT mock simulations,
                    analytics, and AI-guided explanations to support exam readiness. Score estimates
                    unlock after at least 5 active study days and reflect your recorded practice
                    performance — they are educational estimates, not official JAMB scores.
                  </p>
                </div>

                <div>
                  <h2 className="text-[16px] font-extrabold text-[#260559] mb-1">
                    2. Fair League Play &amp; Account Integrity
                  </h2>
                  <p>
                    Each student account maintains one verified SABI ID for leagues, streaks, and
                    mock scores. Automated scraping, answer spoofing, or sharing unauthorized paid
                    access credentials is prohibited.
                  </p>
                </div>

                <div>
                  <h2 className="text-[16px] font-extrabold text-[#260559] mb-1">
                    3. Subscriptions &amp; School Licences
                  </h2>
                  <p>
                    Paid plans, credit packs, and school licences are verified server-side before
                    entitlements are applied. Support and institutional licensing inquiries can be
                    directed to{' '}
                    <a
                      href="mailto:schools@sabi.ng"
                      className="text-[#6C19E5] font-extrabold underline"
                    >
                      schools@sabi.ng
                    </a>
                    .
                  </p>
                </div>
              </div>
            </div>
          )}

          {section === 'delete-account' && (
            <div className="space-y-5">
              <div className="flex items-start gap-3.5 pb-4 border-b border-[#F2ECFC]">
                <div className="w-12 h-12 rounded-[16px] bg-[#FEE2E2] text-[#B91C1C] flex items-center justify-center shrink-0">
                  <Trash2 size={24} strokeWidth={2.4} />
                </div>
                <div>
                  <div className="text-[11.5px] font-extrabold uppercase tracking-[0.07em] text-[#B91C1C]">
                    SELF-SERVICE DATA DELETION
                  </div>
                  <h1
                    className="text-[24px] sm:text-[30px] font-bold leading-tight text-[#260559]"
                    style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                  >
                    Delete Your SABI Account &amp; Data
                  </h1>
                  <p className="text-[12.5px] font-bold text-[#5A467A] mt-0.5">
                    Permanent removal of your profile, study progress, streaks, league standing, and
                    saved questions.
                  </p>
                </div>
              </div>

              {deletedDone ? (
                <div className="rounded-[20px] bg-[#ECFDF5] border border-[#A7F3D0] p-5 text-[#065F46] space-y-2">
                  <div className="flex items-center gap-2 font-extrabold text-[16px]">
                    <CheckCircle2 size={20} />
                    <span>Account &amp; Data Permanently Deleted</span>
                  </div>
                  <p className="text-[13.5px] font-semibold">
                    Your SABI account and device cache have been removed. Redirecting to Welcome...
                  </p>
                </div>
              ) : isAuthenticated ? (
                <div className="space-y-4">
                  <div className="rounded-[18px] bg-[#FEF2F2] border border-[#FECACA] p-4 text-[13.5px] font-semibold text-[#7F1D1D] leading-relaxed">
                    You are currently signed in as{' '}
                    <span className="font-extrabold">{profile?.email || user?.email}</span>.
                    Deleting your account permanently erases your profile, XP, streak history,
                    league rank, topic mastery, and authentication credentials. This action cannot
                    be undone.
                  </div>

                  <div>
                    <label
                      htmlFor="legal-delete-confirm"
                      className="block text-[13px] font-extrabold text-[#260559] mb-1.5"
                    >
                      Type <span className="font-mono text-[#B91C1C]">DELETE</span> to confirm
                    </label>
                    <input
                      id="legal-delete-confirm"
                      type="text"
                      value={confirmWord}
                      onChange={(e) => {
                        setConfirmWord(e.target.value);
                        if (deleteError) setDeleteError(null);
                      }}
                      placeholder="DELETE"
                      className="w-full px-4 py-3 rounded-[14px] bg-[#FAF8FF] border border-[#E5DAF9] text-[14.5px] font-extrabold text-[#260559] focus:outline-none focus:ring-2 focus:ring-[#DC2626]"
                    />
                  </div>

                  {deleteError && (
                    <div className="rounded-[14px] bg-[#FEE2E2] px-4 py-2.5 text-[13px] font-bold text-[#991B1B]">
                      {deleteError}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handlePermanentDelete()}
                      className="flex-1 py-3.5 px-5 rounded-[16px] bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 text-white font-bold text-[15px] uppercase tracking-wide flex items-center justify-center gap-2 cursor-pointer"
                      style={{
                        fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                        boxShadow: '0 4px 0 #991B1B',
                      }}
                    >
                      <Trash2 size={17} />
                      <span>{deleting ? 'Deleting Account...' : 'Permanently Delete Account'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/profile')}
                      className="px-5 py-3.5 rounded-[16px] bg-[#F3EEFD] text-[#260559] font-extrabold text-[14px] cursor-pointer"
                    >
                      Keep Account
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-[18px] bg-[#FAF8FF] border border-[#E5DAF9] p-4 space-y-2 text-[13.5px] font-semibold text-[#3C2263] leading-relaxed">
                    <div className="flex items-center gap-2 font-extrabold text-[#260559]">
                      <Lock size={16} className="text-[#6C19E5]" />
                      <span>How to delete your SABI account &amp; associated data</span>
                    </div>
                    <ol className="list-decimal pl-5 space-y-1.5">
                      <li>
                        Sign in to your SABI account and return to this page or open{' '}
                        <span className="font-extrabold">Profile &rarr; Delete Account &amp; Data</span>.
                      </li>
                      <li>
                        Confirm permanent deletion to immediately erase your profile, topic
                        mastery, streaks, league standing, and login record.
                      </li>
                      <li>
                        If you cannot access your device, email{' '}
                        <a
                          href="mailto:support@sabi.ng?subject=Delete%20My%20SABI%20Account"
                          className="text-[#6C19E5] font-extrabold underline"
                        >
                          support@sabi.ng
                        </a>{' '}
                        from your registered email address for verified manual deletion within 48
                        hours.
                      </li>
                    </ol>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/auth/sign-in?redirect=${encodeURIComponent('/delete-account')}`)
                    }
                    className="w-full py-3.5 px-5 rounded-[16px] bg-[#6C19E5] hover:brightness-105 text-white font-bold text-[15px] uppercase tracking-wide cursor-pointer"
                    style={{
                      fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
                      boxShadow: '0 4px 0 #46099E',
                    }}
                  >
                    Sign In to Delete Account
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </main>
    </SabiWonderlandShell>
  );
}
