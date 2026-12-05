import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Stage 11 — Full Code, UI & Regression Sweep', () => {
  it('removes archived legacy code and unused placeholder/orphan modules', () => {
    const removedPaths = [
      'src/archive',
      'src/pages/WonderlandComingNextScreen.tsx',
      'src/data/jambBrochureData.ts',
      'src/data/syllabusFrequencyData.ts',
      'src/utils/mistakeStore.ts',
    ];
    for (const relPath of removedPaths) {
      expect(fs.existsSync(path.join(ROOT, relPath)), `${relPath} should be removed`).toBe(false);
    }

    const tsconfig = readRepoFile('tsconfig.json');
    expect(tsconfig).not.toContain('src/archive');
  });

  it('keeps all Stages 1–10 production routes intact inside App.tsx without dead placeholders', () => {
    const appSource = readRepoFile('src/App.tsx');
    expect(appSource).not.toContain('WonderlandComingNextScreen');
    const requiredRoutes = [
      'path="/"',
      'path="/welcome"',
      'path="/auth"',
      'path="/onboarding/:step"',
      'path="/home"',
      'path="/practice"',
      'path="/practice/setup"',
      'path="/practice/session"',
      'path="/practice/results"',
      'path="/practice/custom"',
      'path="/practice/custom/session"',
      'path="/cbt"',
      'path="/cbt/exam"',
      'path="/cbt/results"',
      'path="/progress"',
      'path="/progress/streak"',
      'path="/progress/league"',
      'path="/progress/subjects"',
      'path="/settings/practice"',
      'path="/profile"',
      'path="/subscriptions"',
      'path="/diagnostic"',
      'path="/subjects"',
      'path="/recommendations"',
      'path="/mistakes"',
      'path="/notifications"',
      'path="/assistant"',
      'path="/solutions"',
      'path="/q/:questionId"',
      'path="/privacy"',
      'path="/terms"',
      'path="/delete-account"',
    ];
    for (const route of requiredRoutes) {
      expect(appSource, `App.tsx should preserve ${route}`).toContain(route);
    }
  });

  it('eliminates full-page overflow-x-hidden traps and standardizes desktop 1200px widths', () => {
    const rootShellFiles = [
      'src/components/common/SabiAppChrome.tsx',
      'src/components/common/SabiWonderlandShell.tsx',
      'src/pages/Screen4OnboardingWonderland.tsx',
      'src/pages/Screen8SmartPracticeFeedWonderland.tsx',
      'src/pages/Screen9SmartPracticeResultsWonderland.tsx',
      'src/pages/Screen24SharedQuestionWonderland.tsx',
    ];
    for (const file of rootShellFiles) {
      const content = readRepoFile(file);
      expect(content, `${file} should use overflow-x-clip on root container`).toContain(
        'overflow-x-clip'
      );
    }

    const cbtExam = readRepoFile('src/pages/Screen14CbtExamWonderland.tsx');
    expect(cbtExam).not.toContain('max-w-[1380px]');
    expect(cbtExam).toContain('max-w-[1200px]');

    const customSession = readRepoFile('src/pages/Screen17CustomPracticeSessionWonderland.tsx');
    expect(customSession).toContain('max-w-[1200px]');
  });

  it('keeps HTML entry and metadata cleanly branded for SABI JAMB UTME', () => {
    const html = readRepoFile('index.html');
    const meta = readRepoFile('metadata.json');
    expect(html).toContain('<title>SABI');
    expect(html).toContain('property="og:title"');
    expect(html).toContain('property="og:description"');
    expect(meta).toContain('Sabi JAMB Prep Platform');
  });
});
