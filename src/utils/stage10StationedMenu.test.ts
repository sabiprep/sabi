import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { isDistractionFreeSessionRoute } from '../components/common/SabiAppChrome';

describe('Stage 10 — Stationed 3-Dash Menu & Distraction-Free Practice/CBT Hiding', () => {
  it('detects active Practice and CBT session routes as distraction-free (menu hidden)', () => {
    expect(isDistractionFreeSessionRoute('/practice/session')).toBe(true);
    expect(isDistractionFreeSessionRoute('/practice/session/123')).toBe(true);
    expect(isDistractionFreeSessionRoute('/practice/custom/session')).toBe(true);
    expect(isDistractionFreeSessionRoute('/cbt/exam')).toBe(true);
    expect(isDistractionFreeSessionRoute('/CBT/Exam')).toBe(true);
  });

  it('keeps stationed menu visible on hubs, results, progress, solutions, assistant, and settings routes', () => {
    const allowedRoutes = [
      '/home',
      '/practice',
      '/practice/setup',
      '/practice/custom',
      '/practice/results',
      '/cbt',
      '/cbt/results',
      '/progress',
      '/progress/streak',
      '/progress/league',
      '/progress/subjects',
      '/solutions',
      '/settings/practice',
      '/profile',
      '/subscriptions',
      '/assistant',
      '/diagnostic',
      '/subjects',
      '/recommendations',
      '/mistakes',
      '/notifications',
    ];
    allowedRoutes.forEach((route) => {
      expect(isDistractionFreeSessionRoute(route)).toBe(false);
    });
  });

  it('stations the 3-dash menu trigger in a fixed safe-area bar inside SabiAppChrome and avoids overflow-x-hidden sticky traps', () => {
    const chromeSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/common/SabiAppChrome.tsx'),
      'utf8'
    );
    const indexCss = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');

    expect(chromeSource).toContain('fixed top-0 left-0 right-0 z-40 pt-safe');
    expect(chromeSource).toContain('data-testid="sabi-mobile-stationed-bar"');
    expect(chromeSource).toContain('pt-[52px] lg:pt-0');
    expect(chromeSource).toContain('overflow-x-clip bg-[#FFE824]');
    expect(chromeSource).toContain('showStationedMenu');

    expect(indexCss).toContain('overflow-x: clip;');
    expect(indexCss).toContain('min-height: 100%;');
  });

  it('removes scrolling SabiMenuTriggerButton duplicates from all pages and keeps active quiz screens menu-free', () => {
    const pagesDir = path.resolve(process.cwd(), 'src/pages');
    const pageFiles = fs.readdirSync(pagesDir).filter((name) => name.endsWith('.tsx'));

    const pagesWithDuplicateTrigger: string[] = [];
    for (const file of pageFiles) {
      const content = fs.readFileSync(path.join(pagesDir, file), 'utf8');
      if (content.includes('SabiMenuTriggerButton')) {
        pagesWithDuplicateTrigger.push(file);
      }
    }
    expect(pagesWithDuplicateTrigger).toEqual([]);

    const quizScreens = [
      'Screen8SmartPracticeFeedWonderland.tsx',
      'Screen14CbtExamWonderland.tsx',
      'Screen17CustomPracticeSessionWonderland.tsx',
    ];
    for (const screen of quizScreens) {
      const content = fs.readFileSync(path.join(pagesDir, screen), 'utf8');
      expect(content).not.toContain('SabiAppChrome');
      expect(content).not.toContain('SabiMenuTriggerButton');
    }
  });
});
