import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  Bookmark,
  BookOpen,
  ChevronRight,
  Compass,
  CreditCard,
  Flame,
  Home,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  SlidersHorizontal,
  Target,
  User,
  X,
  Zap,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SabiPurpleBookLogo } from './SabiWonderlandShell';
import { SabiBrandEmblem } from './SabiBrandEmblem';
import { useAuth } from '../../context/AuthContext';
import { sound } from '../../utils/soundEffects';
import { BILLING_UPDATED_EVENT } from '../../utils/billingClient';
import {
  loadDesktopSidebarCollapsed,
  resolveDesktopSectionTitle,
  saveDesktopSidebarCollapsed,
} from '../../utils/desktopLayout';

export type SabiNavTab =
  | 'home'
  | 'practice'
  | 'cbt'
  | 'progress'
  | 'profile'
  | 'assistant'
  | 'solutions'
  | 'subscriptions'
  | 'practice-settings';

interface SabiMenuContextValue {
  openMenu: () => void;
  closeMenu: () => void;
  desktopSidebarCollapsed: boolean;
  toggleDesktopSidebar: () => void;
}

const SabiMenuContext = createContext<SabiMenuContextValue>({
  openMenu: () => {},
  closeMenu: () => {},
  desktopSidebarCollapsed: false,
  toggleDesktopSidebar: () => {},
});

/**
 * Active practice / exam quiz routes where the 3-dash menu must remain hidden
 * so students stay distraction-free during drills, CBT exams, and diagnostics.
 */
export function isDistractionFreeSessionRoute(pathname: string): boolean {
  const normalized = pathname.toLowerCase();
  return (
    normalized === '/practice/session' ||
    normalized.startsWith('/practice/session/') ||
    normalized === '/practice/custom/session' ||
    normalized.startsWith('/practice/custom/session/') ||
    normalized === '/cbt/exam' ||
    normalized.startsWith('/cbt/exam/')
  );
}

/**
 * Tactile 3-Dash Hamburger Menu Trigger Button (`☰`) matching the SABI Wonderland
 * rounded-square white button language (`shadow-[0_3px_0_#E2C700]`).
 * Stationed inside SabiAppChrome's fixed top bar on Mobile/Tablet (`lg:hidden`).
 */
export function SabiMenuTriggerButton({ className = '' }: { className?: string }) {
  const { openMenu } = useContext(SabiMenuContext);

  return (
    <button
      type="button"
      onClick={() => {
        try {
          sound.playTap();
        } catch {
          // ignore
        }
        openMenu();
      }}
      aria-label="Open SABI menu"
      data-testid="sabi-stationed-menu-trigger"
      className={`lg:hidden w-10 h-10 rounded-[0.875rem] bg-white text-[#260559] flex items-center justify-center transition-transform duration-100 active:translate-y-[1.5px] cursor-pointer shrink-0 ${className}`}
      style={{ boxShadow: '0 3px 0 #E2C700' }}
    >
      <Menu size={20} strokeWidth={2.7} />
    </button>
  );
}

interface SabiAppChromeProps {
  activeTab: SabiNavTab;
  children: React.ReactNode;
  /** Controls which decorative shapes appear on the SABI Yellow canvas */
  backdropVariant?: 'home' | 'practice' | 'progress';
  /** Hide bottom mobile pill nav on focused sub-screens like Smart Practice Hub */
  hideMobileBottomNav?: boolean;
  /** Explicitly hide stationed 3-dash menu top bar (e.g. during active quiz phase) */
  hideStationedMenu?: boolean;
  /** Lock main viewport to exact 100dvh with zero outer bottom padding (for full-bleed chat apps) */
  fullViewport?: boolean;
  /** Optional explicit viewport height in px (used only on non-native WebApp when virtual keyboard is open) */
  fullViewportHeightPx?: number | null;
  /** Optional desktop sidebar stats */
  streakDays?: number;
  xpBalance?: number;
}

const BOTTOM_NAV_ITEMS: {
  id: SabiNavTab;
  label: string;
  path: string;
  Icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
}[] = [
  { id: 'home', label: 'Home', path: '/home', Icon: Home },
  { id: 'practice', label: 'Practice', path: '/practice', Icon: Zap },
  { id: 'cbt', label: 'CBT', path: '/cbt', Icon: Monitor },
  { id: 'progress', label: 'Progress', path: '/progress', Icon: BarChart3 },
  { id: 'profile', label: 'Profile', path: '/profile', Icon: User },
];

const DRAWER_STUDIO_ITEMS: {
  id: SabiNavTab;
  title: string;
  subtitle: string;
  path: string;
  accentBg: string;
  accentText: string;
  badge?: string;
  Icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
}[] = [
  {
    id: 'assistant',
    title: 'SABI Assistant Chat',
    subtitle: 'Ask any JAMB question in English or Naija Pidgin',
    path: '/assistant',
    accentBg: 'bg-[#6C19E5]',
    accentText: 'text-[#FFE824]',
    badge: 'CHAT',
    Icon: MessageSquare,
  },
  {
    id: 'solutions',
    title: 'Step-by-Step Solutions',
    subtitle: 'Subject tabs, 1–N question grid & worked breakdowns',
    path: '/solutions',
    accentBg: 'bg-[#EFE6FF]',
    accentText: 'text-[#6C19E5]',
    badge: 'SOLUTIONS',
    Icon: BookOpen,
  },
  {
    id: 'practice-settings',
    title: 'SABI AI Practice Studio',
    subtitle: 'Set topic focus, concentration & send to SABI AI',
    path: '/settings/practice',
    accentBg: 'bg-[#FFE824]',
    accentText: 'text-[#260559]',
    badge: 'AI',
    Icon: SabiBrandEmblem,
  },
  {
    id: 'profile',
    title: 'Account & Profile',
    subtitle: 'SABI ID, 4 JAMB subjects, preferences & security',
    path: '/profile',
    accentBg: 'bg-[#EFE6FF]',
    accentText: 'text-[#6C19E5]',
    Icon: User,
  },
  {
    id: 'subscriptions',
    title: 'Subscriptions & Credits',
    subtitle: 'Free tier, JAMB Season Unlock & AI credits',
    path: '/subscriptions',
    accentBg: 'bg-[#FFEBD6]',
    accentText: 'text-[#C2410C]',
    Icon: CreditCard,
  },
];

/**
 * Shared SABI Wonderland Authenticated Shell
 * - Mobile / Android APK: Full-bleed edge-to-edge SABI Yellow canvas, 3-dash slide-over drawer,
 *   and compact low-anchored 5-tab bottom bar.
 * - Desktop WebApp (`lg:`): Collapsible dark-purple navigation rail (`248px` expanded ↔ `78px` icon rail)
 *   + Sticky Desktop Workspace Bar with collapse toggle, breadcrumb, Streak/XP, Profile, and Drawer access.
 */
export function SabiAppChrome({
  activeTab,
  children,
  backdropVariant = 'home',
  hideMobileBottomNav = false,
  hideStationedMenu = false,
  fullViewport = false,
  fullViewportHeightPx = null,
  streakDays = 0,
  xpBalance = 0,
}: SabiAppChromeProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { profile, signOut } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState<boolean>(() =>
    loadDesktopSidebarCollapsed()
  );

  const showStationedMenu =
    !hideStationedMenu && !isDistractionFreeSessionRoute(location.pathname);

  const studentName =
    profile?.full_name ||
    (typeof window !== 'undefined' && localStorage.getItem('sabi_user_name')) ||
    'Candidate';
  const firstName = studentName.trim().split(/\s+/)[0] || 'Candidate';
  const studentUniqueId =
    profile?.sabi_unique_id ||
    (typeof window !== 'undefined' && localStorage.getItem('sabi_unique_id')) ||
    'PENDING';
  const [currentPlanLabel, setCurrentPlanLabel] = useState<string>(
    () =>
      (typeof window !== 'undefined' && localStorage.getItem('sabi_plan_label')) || 'Free Scholar'
  );
  const sectionTitle = resolveDesktopSectionTitle(activeTab, location.pathname);

  // Keep plan label live when AuthContext hydrates /api/billing/me or checkout completes
  useEffect(() => {
    const syncPlanLabel = () => {
      if (typeof window === 'undefined') return;
      setCurrentPlanLabel(localStorage.getItem('sabi_plan_label') || 'Free Scholar');
    };
    syncPlanLabel();
    window.addEventListener(BILLING_UPDATED_EVENT, syncPlanLabel);
    window.addEventListener('sabi-progress-updated', syncPlanLabel);
    return () => {
      window.removeEventListener(BILLING_UPDATED_EVENT, syncPlanLabel);
      window.removeEventListener('sabi-progress-updated', syncPlanLabel);
    };
  }, [profile]);

  // Close drawer automatically on route changes
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  // Close drawer on Escape key
  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  // Keep Android native StatusBar aligned with SystemBars CSS inset handling
  useEffect(() => {
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
      StatusBar.setBackgroundColor({ color: '#FFE824' }).catch(() => {});
      StatusBar.setStyle({ style: Style.Light }).catch(() => {});
    }
  }, []);

  const toggleDesktopSidebar = () => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    setDesktopSidebarCollapsed((prev) => {
      const next = !prev;
      saveDesktopSidebarCollapsed(next);
      return next;
    });
  };

  const goTo = (path: string) => {
    try {
      sound.playTap();
    } catch {
      // ignore
    }
    setDrawerOpen(false);
    navigate(path);
  };

  const handleSignOut = async () => {
    setDrawerOpen(false);
    await signOut();
    navigate('/welcome', { replace: true });
  };

  return (
    <SabiMenuContext.Provider
      value={{
        openMenu: () => setDrawerOpen(true),
        closeMenu: () => setDrawerOpen(false),
        desktopSidebarCollapsed,
        toggleDesktopSidebar,
      }}
    >
      <div
        className={`relative w-full overflow-x-clip bg-[#FFE824] text-[#260559] flex flex-col lg:flex-row select-none pt-safe ${
          fullViewport ? 'h-[100dvh] max-h-[100dvh] overflow-y-hidden' : 'min-h-[100dvh]'
        }`}
        style={{
          fontFamily: "'Plus Jakarta Sans', sans-serif",
          background: 'linear-gradient(180deg, #FFEC2E 0%, #FFE61E 60%, #FFE014 100%)',
          ...(fullViewport && typeof fullViewportHeightPx === 'number' && fullViewportHeightPx > 180
            ? {
                height: `${fullViewportHeightPx}px`,
                maxHeight: `${fullViewportHeightPx}px`,
              }
            : {}),
        }}
      >
        {/* ================================================================= */}
        {/* STATIONED MOBILE / TABLET TOP BAR (`fixed top-0 z-40 lg:hidden`)  */}
        {/* Keeps 3-dash menu reachable while scrolling; auto-hidden in quiz. */}
        {/* ================================================================= */}
        {showStationedMenu && (
          <div
            data-testid="sabi-mobile-stationed-bar"
            className="lg:hidden fixed top-0 left-0 right-0 z-40 pt-safe bg-[#FFE824]/92 backdrop-blur-xs border-b border-[#E2C700]/65"
          >
            <div className="h-[52px] px-3.5 sm:px-5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <SabiPurpleBookLogo size="sm" to="/home" />
                <span
                  aria-hidden="true"
                  className="hidden sm:inline text-[#6E5C91] font-bold text-sm"
                >
                  /
                </span>
                <span className="hidden sm:inline truncate text-[13.5px] font-extrabold text-[#3C2263] max-w-[190px]">
                  {sectionTitle}
                </span>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => goTo('/progress/streak')}
                  aria-label={`${streakDays} day streak`}
                  className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-full bg-white text-[#260559] font-extrabold text-[12.5px] sm:text-[13px] tabular-nums transition-transform active:translate-y-[1px] cursor-pointer whitespace-nowrap"
                  style={{ boxShadow: '0 2.5px 0 #E2C700' }}
                >
                  <Flame size={14} className="text-[#FF7A00] fill-[#FF7A00] shrink-0" />
                  <span>{streakDays}</span>
                </button>

                <button
                  type="button"
                  onClick={() => goTo('/progress')}
                  aria-label={`${xpBalance.toLocaleString()} XP`}
                  className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-full bg-white text-[#260559] font-extrabold text-[12.5px] sm:text-[13px] tabular-nums transition-transform active:translate-y-[1px] cursor-pointer whitespace-nowrap"
                  style={{ boxShadow: '0 2.5px 0 #E2C700' }}
                >
                  <Zap size={13} className="text-[#711AE3] fill-[#711AE3] shrink-0" />
                  <span>{xpBalance.toLocaleString()}</span>
                </button>

                <SabiMenuTriggerButton />
              </div>
            </div>
          </div>
        )}
        {/* ================================================================= */}
        {/* DECORATIVE AMBIENT SHAPES                                         */}
        {/* ================================================================= */}
        <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
          <div
            className="absolute -top-[48px] -right-[56px] w-[180px] h-[180px] sm:w-[220px] sm:h-[220px] rounded-full"
            style={{
              background: 'linear-gradient(145deg, #7C22F2 0%, #6D18E3 100%)',
            }}
          />

          {backdropVariant === 'home' && (
            <div
              className={`absolute -left-[74px] top-[340px] w-[160px] h-[160px] rounded-full transition-all duration-200 ${
                desktopSidebarCollapsed ? 'lg:left-[24px]' : 'lg:left-[186px]'
              }`}
              style={{
                border: '20px solid rgba(255, 248, 178, 0.72)',
              }}
            />
          )}

          {backdropVariant === 'practice' && (
            <div
              className={`absolute -left-[62px] -bottom-[56px] w-[190px] h-[190px] sm:w-[215px] sm:h-[215px] rounded-full transition-all duration-200 ${
                desktopSidebarCollapsed ? 'lg:left-[30px]' : 'lg:left-[195px]'
              }`}
              style={{
                border: '22px solid #00B862',
              }}
            />
          )}
        </div>

        {/* ================================================================= */}
        {/* DESKTOP COLLAPSIBLE LEFT NAVIGATION RAIL (`lg:flex`)              */}
        {/* ================================================================= */}
        <aside
          className={`hidden lg:flex lg:flex-col lg:shrink-0 lg:sticky lg:top-0 lg:h-[100dvh] z-30 bg-[#2A085E] text-white py-5 justify-between shadow-[6px_0_24px_rgba(42,8,94,0.16)] overflow-y-auto overflow-x-hidden transition-[width,padding] duration-200 ${
            desktopSidebarCollapsed ? 'lg:w-[78px] px-2.5' : 'lg:w-[248px] px-4'
          }`}
          aria-label="Primary navigation"
        >
          <div>
            {/* SABI Brand Lockup + Collapse Toggle */}
            <div
              className={`flex items-center mb-5 ${
                desktopSidebarCollapsed ? 'flex-col gap-2.5' : 'justify-between gap-2 px-1'
              }`}
            >
              {desktopSidebarCollapsed ? (
                <button
                  type="button"
                  onClick={() => goTo('/home')}
                  title="SABI Home"
                  aria-label="SABI Home"
                  className="w-11 h-11 rounded-[14px] bg-[#FFE824] text-[#260559] flex items-center justify-center shadow-[0_3px_0_#D8B700] cursor-pointer"
                >
                  <BookOpen size={21} strokeWidth={2.6} />
                </button>
              ) : (
                <div className="bg-[#FFE824] rounded-2xl px-3 py-1.5 shadow-[0_3px_0_#D8B700]">
                  <SabiPurpleBookLogo size="sm" to="/home" />
                </div>
              )}

              <button
                type="button"
                onClick={toggleDesktopSidebar}
                aria-label={desktopSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-expanded={!desktopSidebarCollapsed}
                title={desktopSidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
                className="w-9 h-9 rounded-[11px] bg-white/10 hover:bg-white/18 text-[#FFE824] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                {desktopSidebarCollapsed ? (
                  <PanelLeftOpen size={18} strokeWidth={2.4} />
                ) : (
                  <PanelLeftClose size={18} strokeWidth={2.4} />
                )}
              </button>
            </div>

            {/* 5 Core Student Navigation Links */}
            <nav className="space-y-1.5">
              {BOTTOM_NAV_ITEMS.map(({ id, label, path, Icon }) => {
                const isActive = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => goTo(path)}
                    title={desktopSidebarCollapsed ? label : undefined}
                    aria-label={label}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center rounded-[15px] text-[14.5px] font-extrabold transition-all duration-150 cursor-pointer whitespace-nowrap ${
                      desktopSidebarCollapsed
                        ? 'justify-center px-0 py-3'
                        : 'gap-3 px-3.5 py-2.5'
                    } ${
                      isActive
                        ? 'bg-[#6C19E5] text-[#FFE51E] shadow-[0_4px_0_#46099E]'
                        : 'text-[#D6C7EE] hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon size={20} strokeWidth={2.4} className="shrink-0" />
                    {!desktopSidebarCollapsed && <span className="truncate">{label}</span>}
                  </button>
                );
              })}
            </nav>

            {/* Studio & Access Links */}
            <div className="mt-4 pt-4 border-t border-white/10 space-y-1.5">
              {!desktopSidebarCollapsed && (
                <div className="px-3 pb-1 text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#B8A2DF]">
                  Workspace Tools
                </div>
              )}

              <button
                type="button"
                onClick={() => goTo('/assistant')}
                title={desktopSidebarCollapsed ? 'SABI Assistant' : undefined}
                aria-label="SABI Assistant"
                className={`w-full flex items-center rounded-[15px] text-[14px] font-extrabold transition-all duration-150 cursor-pointer whitespace-nowrap ${
                  desktopSidebarCollapsed
                    ? 'justify-center px-0 py-2.5'
                    : 'gap-3 px-3.5 py-2.5'
                } ${
                  activeTab === 'assistant'
                    ? 'bg-[#6C19E5] text-[#FFE51E] shadow-[0_4px_0_#46099E]'
                    : 'text-white hover:bg-white/10'
                }`}
              >
                <MessageSquare size={19} strokeWidth={2.4} className="shrink-0 text-[#FFE824]" />
                {!desktopSidebarCollapsed && <span className="truncate">SABI Assistant</span>}
              </button>

              <button
                type="button"
                onClick={() => goTo('/solutions')}
                title={desktopSidebarCollapsed ? 'Worked Solutions' : undefined}
                aria-label="Worked Solutions"
                className={`w-full flex items-center rounded-[15px] text-[14px] font-extrabold transition-all duration-150 cursor-pointer whitespace-nowrap ${
                  desktopSidebarCollapsed
                    ? 'justify-center px-0 py-2.5'
                    : 'gap-3 px-3.5 py-2.5'
                } ${
                  activeTab === 'solutions'
                    ? 'bg-[#6C19E5] text-[#FFE51E] shadow-[0_4px_0_#46099E]'
                    : 'text-[#D6C7EE] hover:bg-white/10 hover:text-white'
                }`}
              >
                <BookOpen size={19} strokeWidth={2.4} className="shrink-0 text-[#FFE824]" />
                {!desktopSidebarCollapsed && <span className="truncate">Worked Solutions</span>}
              </button>

              <button
                type="button"
                onClick={() => goTo('/settings/practice')}
                title={desktopSidebarCollapsed ? 'AI Practice Studio' : undefined}
                aria-label="AI Practice Studio"
                className={`w-full flex items-center rounded-[15px] text-[14px] font-extrabold transition-all duration-150 cursor-pointer whitespace-nowrap ${
                  desktopSidebarCollapsed
                    ? 'justify-center px-0 py-2.5'
                    : 'gap-3 px-3.5 py-2.5'
                } ${
                  activeTab === 'practice-settings'
                    ? 'bg-[#FFE824] text-[#260559] shadow-[0_4px_0_#C9AF00]'
                    : 'text-[#FFE824] hover:bg-white/10'
                }`}
              >
                <SabiBrandEmblem size={19} strokeWidth={2.4} className="shrink-0" />
                {!desktopSidebarCollapsed && <span className="truncate">AI Practice Studio</span>}
              </button>

              <button
                type="button"
                onClick={() => goTo('/subscriptions')}
                title={desktopSidebarCollapsed ? 'Subscriptions' : undefined}
                aria-label="Subscriptions"
                className={`w-full flex items-center rounded-[15px] text-[14px] font-extrabold transition-all duration-150 cursor-pointer whitespace-nowrap ${
                  desktopSidebarCollapsed
                    ? 'justify-center px-0 py-2.5'
                    : 'gap-3 px-3.5 py-2.5'
                } ${
                  activeTab === 'subscriptions'
                    ? 'bg-[#6C19E5] text-[#FFE51E] shadow-[0_4px_0_#46099E]'
                    : 'text-[#D6C7EE] hover:bg-white/10 hover:text-white'
                }`}
              >
                <CreditCard size={19} strokeWidth={2.4} className="shrink-0" />
                {!desktopSidebarCollapsed && <span className="truncate">Subscriptions</span>}
              </button>

              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                title={desktopSidebarCollapsed ? 'All Study Tools' : undefined}
                aria-label="Open all study tools drawer"
                className={`w-full flex items-center rounded-[15px] text-[14px] font-extrabold transition-all duration-150 cursor-pointer whitespace-nowrap text-[#D6C7EE] hover:bg-white/10 hover:text-white ${
                  desktopSidebarCollapsed
                    ? 'justify-center px-0 py-2.5'
                    : 'gap-3 px-3.5 py-2.5'
                }`}
              >
                <LayoutGrid size={19} strokeWidth={2.4} className="shrink-0" />
                {!desktopSidebarCollapsed && <span className="truncate">All Study Tools</span>}
              </button>
            </div>
          </div>

          {/* Desktop Compact Streak & XP Summary */}
          <div className="space-y-2 pt-4">
            {desktopSidebarCollapsed ? (
              <button
                type="button"
                onClick={() => goTo('/progress/streak')}
                title={`${streakDays} day streak · ${xpBalance.toLocaleString()} XP`}
                aria-label={`${streakDays} day streak`}
                className="w-full py-2.5 rounded-[14px] bg-[#3B1080] border border-white/10 flex flex-col items-center justify-center gap-0.5 text-[11px] font-extrabold text-[#FFE51E] cursor-pointer"
              >
                <Flame size={16} className="text-[#FF7A00] fill-[#FF7A00]" />
                <span className="tabular-nums">{streakDays}d</span>
              </button>
            ) : (
              <>
                <div className="rounded-[18px] bg-[#3B1080] p-3.5 border border-white/10 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-[#D6C7EE]">
                    <span className="flex items-center gap-1.5">
                      <Flame size={15} className="text-[#FF7A00] fill-[#FF7A00]" />
                      <span>Daily Streak</span>
                    </span>
                    <span className="text-white font-extrabold tabular-nums">
                      {streakDays} days
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs font-bold text-[#D6C7EE]">
                    <span className="flex items-center gap-1.5">
                      <Zap size={15} className="text-[#FFE51E] fill-[#FFE51E]" />
                      <span>Total XP</span>
                    </span>
                    <span className="text-[#FFE51E] font-extrabold tabular-nums">
                      {xpBalance.toLocaleString()} XP
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => goTo('/onboarding/1')}
                  className="w-full py-2.5 px-3 rounded-[14px] bg-white/10 hover:bg-white/15 text-xs font-bold text-[#E6DCF8] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Edit Onboarding Setup
                </button>
              </>
            )}
          </div>
        </aside>

        {/* ================================================================= */}
        {/* MAIN CONTENT VIEWPORT                                             */}
        {/* ================================================================= */}
        <div
          className={`relative z-10 flex-1 min-w-0 w-full flex flex-col ${
            showStationedMenu ? 'pt-[52px] lg:pt-0' : ''
          } ${
            fullViewport
              ? 'min-h-0 flex-1 overflow-hidden pb-0'
              : hideMobileBottomNav
              ? 'pb-safe-footer lg:pb-8'
              : 'pb-safe-main-with-nav'
          }`}
        >
          {/* STICKY DESKTOP TOP WORKSPACE BAR (`hidden lg:flex`) */}
          {showStationedMenu && (
            <div className="hidden lg:flex sticky top-0 z-20 shrink-0 h-[56px] px-6 xl:px-8 items-center justify-between gap-4 bg-[#FFE824]/92 backdrop-blur-xs border-b border-[#E2C700]/70">
              {/* Zone 1: Collapse Toggle + Workspace Breadcrumb */}
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={toggleDesktopSidebar}
                  aria-label={desktopSidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
                  className="w-9 h-9 rounded-[11px] bg-white text-[#260559] flex items-center justify-center transition-transform active:translate-y-[1px] cursor-pointer shrink-0"
                  style={{ boxShadow: '0 2.5px 0 #E2C700' }}
                >
                  {desktopSidebarCollapsed ? (
                    <PanelLeftOpen size={17} strokeWidth={2.5} />
                  ) : (
                    <PanelLeftClose size={17} strokeWidth={2.5} />
                  )}
                </button>

                <div className="flex items-center gap-2 text-[13.5px] font-bold text-[#5A467A] min-w-0">
                  <button
                    type="button"
                    onClick={() => goTo('/home')}
                    className="hover:text-[#260559] font-extrabold text-[#260559] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    SABI
                  </button>
                  <span aria-hidden="true">/</span>
                  <span className="truncate font-extrabold text-[#3C2263]">{sectionTitle}</span>
                </div>
              </div>

              {/* Zone 2: Live Status Chips + Candidate Profile + Slide-Over Drawer Button */}
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => goTo('/progress/streak')}
                  className="px-3 py-1.5 rounded-full bg-white text-[#260559] text-[13px] font-extrabold tabular-nums inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  style={{ boxShadow: '0 2.5px 0 #E2C700' }}
                >
                  <Flame size={14} className="text-[#FF7A00] fill-[#FF7A00]" />
                  <span>{streakDays}d</span>
                </button>

                <button
                  type="button"
                  onClick={() => goTo('/progress')}
                  className="px-3 py-1.5 rounded-full bg-white text-[#260559] text-[13px] font-extrabold tabular-nums inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  style={{ boxShadow: '0 2.5px 0 #E2C700' }}
                >
                  <Zap size={14} className="text-[#6C19E5] fill-[#6C19E5]" />
                  <span>{xpBalance.toLocaleString()} XP</span>
                </button>

                <button
                  type="button"
                  onClick={() => goTo('/profile')}
                  className="px-3 py-1.5 rounded-full bg-[#2A085E] text-[#FFE824] text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  style={{ boxShadow: '0 2.5px 0 #170338' }}
                >
                  <User size={13} strokeWidth={2.6} />
                  <span className="max-w-[110px] truncate">{firstName}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  aria-label="Open SABI tools drawer"
                  className="px-3 py-1.5 rounded-[12px] bg-white text-[#260559] text-[13px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  style={{ boxShadow: '0 2.5px 0 #E2C700' }}
                >
                  <Menu size={16} strokeWidth={2.6} />
                  <span>Menu</span>
                </button>
              </div>
            </div>
          )}

          {fullViewport ? (
            <div className="flex-1 min-h-0 flex flex-col w-full">{children}</div>
          ) : (
            children
          )}
        </div>

        {/* ================================================================= */}
        {/* MOBILE / TABLET LOW-ANCHORED DARK-PURPLE BOTTOM NAV BAR           */}
        {/* ================================================================= */}
        {!hideMobileBottomNav && (
          <nav
            aria-label="Mobile navigation"
            className="lg:hidden fixed bottom-0 left-0 right-0 z-40 px-2 sm:px-4 pt-1 pb-safe-bottom-nav pointer-events-none"
          >
            <div
              className="pointer-events-auto w-full md:max-w-[640px] mx-auto rounded-[22px] bg-[#2A085E] px-1.5 py-1.5 grid grid-cols-5 items-center"
              style={{
                boxShadow: '0 6px 20px rgba(42, 8, 94, 0.30)',
              }}
            >
              {BOTTOM_NAV_ITEMS.map(({ id, label, path, Icon }) => {
                const isActive =
                  activeTab === id ||
                  (id === 'profile' &&
                    (activeTab === 'subscriptions' || activeTab === 'practice-settings'));
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => goTo(path)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-[16px] transition-transform duration-100 active:scale-95 cursor-pointer ${
                      isActive ? 'text-[#FFE51E]' : 'text-[#C8B8E6]'
                    }`}
                  >
                    <Icon
                      size={20}
                      strokeWidth={isActive ? 2.5 : 2.1}
                      className={isActive ? 'text-[#FFE51E]' : 'text-[#C8B8E6]'}
                    />
                    <span
                      className={`text-[11px] leading-none whitespace-nowrap ${
                        isActive ? 'font-extrabold text-[#FFE51E]' : 'font-semibold text-[#C8B8E6]'
                      }`}
                    >
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>
        )}

        {/* ================================================================= */}
        {/* 3-DASH HAMBURGER MENU DRAWER (Account, Subscriptions, AI Studio)  */}
        {/* ================================================================= */}
        {drawerOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="SABI Menu"
            className="fixed inset-0 z-50 flex justify-end bg-[#170338]/65 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
          >
            <div
              className="relative w-full max-w-[360px] sm:max-w-[390px] h-full bg-[#FFE824] text-[#260559] flex flex-col justify-between shadow-[-12px_0_36px_rgba(23,3,56,0.38)] overflow-y-auto pt-safe-header pb-safe-footer px-4"
              style={{
                background: 'linear-gradient(180deg, #FFEC2E 0%, #FFE61E 60%, #FFE014 100%)',
              }}
              onClick={e => e.stopPropagation()}
            >
              <div>
                {/* Drawer Header */}
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-[13px] bg-[#6C19E5] text-[#FFE824] flex items-center justify-center font-extrabold text-lg shadow-[0_3px_0_#46099E]">
                      {studentName.charAt(0).toUpperCase() || 'A'}
                    </div>
                    <div className="min-w-0">
                      <div
                        className="text-[18px] font-bold text-[#260559] leading-tight truncate"
                        style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                      >
                        {studentName}
                      </div>
                      <div className="text-[12px] font-bold text-[#4F3B73]">
                        ID: {studentUniqueId} · {currentPlanLabel}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    aria-label="Close menu"
                    className="w-[42px] h-[42px] rounded-[14px] bg-white text-[#260559] flex items-center justify-center cursor-pointer active:translate-y-[1px]"
                    style={{ boxShadow: '0 3px 0 #E2C700' }}
                  >
                    <X size={20} strokeWidth={2.7} />
                  </button>
                </div>

                {/* Primary 3-Dash Menu Destination Cards */}
                <div className="text-[12px] font-extrabold uppercase tracking-[0.06em] text-[#3C2263] mb-2.5 px-1">
                  Account, Plans & AI Setup
                </div>

                <div className="space-y-3 mb-5">
                  {DRAWER_STUDIO_ITEMS.map(item => {
                    const isCurrent = activeTab === item.id;
                    const IconComponent = item.Icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => goTo(item.path)}
                        className={`w-full rounded-[20px] p-3.5 flex items-center gap-3 text-left transition-transform duration-100 active:translate-y-[1px] cursor-pointer ${
                          isCurrent
                            ? 'bg-[#3B0D91] text-white'
                            : 'bg-white text-[#260559] hover:bg-[#FFFDF4]'
                        }`}
                        style={{
                          boxShadow: isCurrent ? '0 4px 0 #23055B' : '0 4px 0 #E2C700',
                        }}
                      >
                        <div
                          className={`w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0 ${item.accentBg} ${item.accentText}`}
                        >
                          <IconComponent size={21} strokeWidth={2.4} />
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[15.5px] font-extrabold leading-tight truncate">
                              {item.title}
                            </span>
                            {item.badge && (
                              <span className="px-2 py-0.5 rounded-full bg-[#6C19E5] text-[#FFE824] text-[10px] font-extrabold uppercase tracking-wider shrink-0">
                                {item.badge}
                              </span>
                            )}
                          </div>
                          <div
                            className={`text-[12.5px] font-semibold leading-snug mt-0.5 ${
                              isCurrent ? 'text-[#DDD0FA]' : 'text-[#5A467A]'
                            }`}
                          >
                            {item.subtitle}
                          </div>
                        </div>

                        <ChevronRight
                          size={19}
                          className={isCurrent ? 'text-[#FFE824] shrink-0' : 'text-[#8B76B3] shrink-0'}
                        />
                      </button>
                    );
                  })}
                </div>

                {/* Quick Study Shortcuts */}
                <div className="text-[12px] font-extrabold uppercase tracking-[0.06em] text-[#3C2263] mb-2.5 px-1">
                  All SABI Study Tools
                </div>
                <div
                  className="bg-white rounded-[20px] p-2 space-y-0.5"
                  style={{ boxShadow: '0 4px 0 #E2C700' }}
                >
                  {[
                    { label: 'CBT Exam Simulator', path: '/cbt', Icon: Monitor },
                    { label: 'Custom Practice Builder', path: '/practice/custom', Icon: SlidersHorizontal },
                    { label: 'JAMB 12-Q Diagnostic', path: '/diagnostic', Icon: Compass },
                    { label: 'Subjects & Syllabus', path: '/subjects', Icon: BookOpen },
                    { label: 'Weak Areas & Study Plan', path: '/recommendations', Icon: Target },
                    { label: 'Mistakes & Saved Vault', path: '/mistakes', Icon: Bookmark },
                    { label: 'Notifications & Reminders', path: '/notifications', Icon: Bell },
                    { label: 'Edit Onboarding Answers', path: '/onboarding/1', Icon: SabiBrandEmblem },
                  ].map(({ label, path, Icon }) => (
                    <button
                      key={path}
                      type="button"
                      onClick={() => goTo(path)}
                      className="w-full px-3 py-2.5 rounded-[14px] hover:bg-[#F5F0FF] flex items-center justify-between text-[13.5px] font-extrabold text-[#260559] cursor-pointer"
                    >
                      <span className="flex items-center gap-3">
                        <Icon size={17} className="text-[#6C19E5]" />
                        <span>{label}</span>
                      </span>
                      <ChevronRight size={16} className="text-[#8B76B3]" />
                    </button>
                  ))}
                </div>
              </div>

              {/* Drawer Footer: Sign Out */}
              <div className="pt-5">
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full py-3.5 px-4 rounded-[18px] bg-[#2A085E] hover:bg-[#370B7A] text-[#FFE824] font-extrabold text-[14.5px] flex items-center justify-center gap-2 cursor-pointer transition-transform active:translate-y-[1px]"
                  style={{ boxShadow: '0 4px 0 #170338' }}
                >
                  <LogOut size={18} />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </SabiMenuContext.Provider>
  );
}
