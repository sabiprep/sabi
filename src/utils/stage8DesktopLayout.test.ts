import { beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  DESKTOP_SIDEBAR_STORAGE_KEY,
  DESKTOP_WORKSPACE_CONTAINER,
  loadDesktopSidebarCollapsed,
  resolveDesktopSectionTitle,
  saveDesktopSidebarCollapsed,
} from './desktopLayout';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Stage 8 — Desktop UI Standard & Collapsible Navigation', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'window', {
      value: globalThis,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
    });
  });

  it('persists and restores desktop sidebar collapse preference safely', () => {
    expect(loadDesktopSidebarCollapsed()).toBe(false);

    saveDesktopSidebarCollapsed(true);
    expect(localStorage.getItem(DESKTOP_SIDEBAR_STORAGE_KEY)).toBe('true');
    expect(loadDesktopSidebarCollapsed()).toBe(true);

    saveDesktopSidebarCollapsed(false);
    expect(localStorage.getItem(DESKTOP_SIDEBAR_STORAGE_KEY)).toBe('false');
    expect(loadDesktopSidebarCollapsed()).toBe(false);
  });

  it('resolves clear breadcrumb section titles for all desktop routes and tabs', () => {
    expect(resolveDesktopSectionTitle('home', '/home')).toBe('Home Dashboard');
    expect(resolveDesktopSectionTitle('progress', '/progress/streak')).toBe('Streak Tracker');
    expect(resolveDesktopSectionTitle('progress', '/progress/league')).toBe('League Standings');
    expect(resolveDesktopSectionTitle('progress', '/progress/subjects')).toBe('Subject Ratings');
    expect(resolveDesktopSectionTitle('practice', '/practice/setup')).toBe('Practice Scope Setup');
    expect(resolveDesktopSectionTitle('practice', '/practice/custom')).toBe('Custom Practice');
    expect(resolveDesktopSectionTitle('practice', '/practice/results')).toBe('Practice Results');
    expect(resolveDesktopSectionTitle('cbt', '/cbt/results')).toBe('CBT Results');
    expect(resolveDesktopSectionTitle('solutions', '/solutions')).toBe('Worked Solutions');
    expect(resolveDesktopSectionTitle('assistant', '/assistant')).toBe('SABI Assistant');
    expect(resolveDesktopSectionTitle('practice-settings', '/settings/practice')).toBe(
      'AI Practice Studio'
    );
    expect(resolveDesktopSectionTitle('subscriptions', '/subscriptions')).toBe(
      'Subscriptions & Credits'
    );
    expect(resolveDesktopSectionTitle('profile', '/profile')).toBe('Account & Profile');
  });

  it('provides collapsible rail, Sticky Desktop Top Bar, and hides duplicate page header triggers on desktop', () => {
    const chromePath = path.join(process.cwd(), 'src/components/common/SabiAppChrome.tsx');
    const source = fs.readFileSync(chromePath, 'utf8');

    expect(source).toContain("lg:w-[78px]");
    expect(source).toContain("lg:w-[248px]");
    expect(source).toContain('PanelLeftClose');
    expect(source).toContain('PanelLeftOpen');
    expect(source).toContain('hidden lg:flex sticky top-0');
    expect(source).toContain('desktopSidebarCollapsed');
    expect(source).toContain('toggleDesktopSidebar');
    expect(source).toContain('lg:hidden w-10 h-10');
  });

  it('standardizes desktop containers to max-w-[1200px] and lg: multi-column grids across core screens', () => {
    expect(DESKTOP_WORKSPACE_CONTAINER).toContain('max-w-[1200px]');

    const pagesToVerify = [
      'Screen5HomeWonderland.tsx',
      'Screen6SmartPracticeHubWonderland.tsx',
      'Screen6bPracticeScopeSetupWonderland.tsx',
      'Screen7ProgressWonderland.tsx',
      'Screen7aStreakWonderland.tsx',
      'Screen7bLeagueWonderland.tsx',
      'Screen7cSubjectRatingsWonderland.tsx',
      'Screen9SmartPracticeResultsWonderland.tsx',
      'Screen10PracticeSettingsWonderland.tsx',
      'Screen11AccountProfileWonderland.tsx',
      'Screen12SubscriptionsWonderland.tsx',
      'Screen13CbtHubWonderland.tsx',
      'Screen15CbtResultsWonderland.tsx',
      'Screen16CustomPracticeHubWonderland.tsx',
      'Screen18DiagnosticWonderland.tsx',
      'Screen19SubjectsWonderland.tsx',
      'Screen20RecommendationsWonderland.tsx',
      'Screen21MistakesVaultWonderland.tsx',
      'Screen22NotificationsWonderland.tsx',
      'Screen25SolutionsWonderland.tsx',
    ];

    for (const file of pagesToVerify) {
      const fullPath = path.join(process.cwd(), 'src/pages', file);
      const content = fs.readFileSync(fullPath, 'utf8');
      expect(content, `${file} should standardize main container to max-w-[1200px]`).toContain(
        'max-w-[1200px]'
      );
    }

    const lgGridPages = [
      'Screen5HomeWonderland.tsx',
      'Screen7ProgressWonderland.tsx',
      'Screen7aStreakWonderland.tsx',
      'Screen9SmartPracticeResultsWonderland.tsx',
      'Screen10PracticeSettingsWonderland.tsx',
      'Screen11AccountProfileWonderland.tsx',
      'Screen13CbtHubWonderland.tsx',
      'Screen16CustomPracticeHubWonderland.tsx',
      'Screen18DiagnosticWonderland.tsx',
      'Screen19SubjectsWonderland.tsx',
      'Screen20RecommendationsWonderland.tsx',
      'Screen22NotificationsWonderland.tsx',
    ];

    for (const file of lgGridPages) {
      const fullPath = path.join(process.cwd(), 'src/pages', file);
      const content = fs.readFileSync(fullPath, 'utf8');
      expect(content, `${file} should use lg:grid-cols-12 for desktop alignment`).toContain(
        'lg:grid-cols-12'
      );
      expect(content, `${file} should not rely on early md:grid-cols-12 splits`).not.toContain(
        'md:grid-cols-12'
      );
    }
  });
});
