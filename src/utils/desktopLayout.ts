import type { SabiNavTab } from '../components/common/SabiAppChrome';

export const DESKTOP_SIDEBAR_STORAGE_KEY = 'sabi_desktop_sidebar_collapsed_v1';

/**
 * Standard desktop content container width (`1200px` centered inside workspace)
 * across all SABI dashboard, hub, results, and studio screens.
 */
export const DESKTOP_WORKSPACE_CONTAINER =
  'w-full max-w-[1200px] mx-auto px-3.5 sm:px-5 lg:px-8';

export function loadDesktopSidebarCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(DESKTOP_SIDEBAR_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveDesktopSidebarCollapsed(collapsed: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(DESKTOP_SIDEBAR_STORAGE_KEY, collapsed ? 'true' : 'false');
  } catch {
    // ignore storage quota / private mode failures
  }
}

export function resolveDesktopSectionTitle(
  activeTab: SabiNavTab,
  pathname: string
): string {
  const path = (pathname || '').toLowerCase();
  if (path.startsWith('/progress/streak')) return 'Streak Tracker';
  if (path.startsWith('/progress/league')) return 'League Standings';
  if (path.startsWith('/progress/subjects')) return 'Subject Ratings';
  if (path.startsWith('/practice/setup')) return 'Practice Scope Setup';
  if (path.startsWith('/practice/custom')) return 'Custom Practice';
  if (path.startsWith('/practice/results')) return 'Practice Results';
  if (path.startsWith('/cbt/results')) return 'CBT Results';
  if (path.startsWith('/subjects')) return 'Subjects & Syllabus';
  if (path.startsWith('/recommendations')) return 'Weak Areas & Study Plan';
  if (path.startsWith('/mistakes')) return 'Mistakes & Saved Vault';
  if (path.startsWith('/notifications')) return 'Notifications';
  if (path.startsWith('/diagnostic')) return 'JAMB Diagnostic';
  if (path.startsWith('/solutions')) return 'Worked Solutions';
  if (path.startsWith('/assistant')) return 'SABI Assistant';
  if (path.startsWith('/settings/practice')) return 'AI Practice Studio';
  if (path.startsWith('/subscriptions')) return 'Subscriptions & Credits';
  if (path.startsWith('/profile')) return 'Account & Profile';

  switch (activeTab) {
    case 'home':
      return 'Home Dashboard';
    case 'practice':
      return 'Practice Hub';
    case 'cbt':
      return 'CBT Simulator';
    case 'progress':
      return 'Your Progress';
    case 'profile':
      return 'Account & Profile';
    case 'assistant':
      return 'SABI Assistant';
    case 'solutions':
      return 'Worked Solutions';
    case 'subscriptions':
      return 'Subscriptions & Credits';
    case 'practice-settings':
      return 'AI Practice Studio';
    default:
      return 'SABI Workspace';
  }
}
