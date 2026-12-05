// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Phase 10 — Big, Readable Question & Option Font Across All Practice Modes', () => {
  it('1. upgrades QuestionContentRenderer reading passages, structured tables, chart legends, and KaTeX scale', () => {
    const rendererSource = readFileSync(
      resolve(process.cwd(), 'src/components/common/QuestionContentRenderer.tsx'),
      'utf8',
    );
    // Table cells upgraded to 15.5px–16.5px with scaled KaTeX
    expect(rendererSource).toContain('text-[15.5px] sm:text-[16.5px] leading-relaxed [&_.katex]:text-[1.06em]');
    // Reading passage body upgraded to 16px–17px
    expect(rendererSource).toContain('data-testid="sabi-question-passage-body"');
    expect(rendererSource).toContain('text-[16px] sm:text-[17px] font-semibold leading-[1.6] [&_.katex]:text-[1.06em]');
    // Question stem wrapper scales KaTeX cleanly
    expect(rendererSource).toContain('data-testid="sabi-question-stem-body"');
    expect(rendererSource).toContain('[&_.katex]:text-[1.08em]');
  });

  it('2. upgrades Smart Practice (Screen8) and Shared Question (Screen24) dark-theme option & explanation typography', () => {
    const screen8Source = readFileSync(
      resolve(process.cwd(), 'src/pages/Screen8SmartPracticeFeedWonderland.tsx'),
      'utf8',
    );
    expect(screen8Source).toContain('text-[22px] sm:text-[26px] lg:text-[28px] font-bold text-white leading-[1.35]');
    expect(screen8Source).toContain('text-[17px] sm:text-[18.5px] font-extrabold leading-[1.4]');
    expect(screen8Source).toContain('text-[16.5px] sm:text-[17.5px] font-semibold text-[#240B52] leading-[1.55]');

    const screen24Source = readFileSync(
      resolve(process.cwd(), 'src/pages/Screen24SharedQuestionWonderland.tsx'),
      'utf8',
    );
    expect(screen24Source).toContain('text-[23px] sm:text-[28px] lg:text-[30px] font-bold text-white leading-[1.32]');
    expect(screen24Source).toContain('text-[17px] sm:text-[18.5px] font-extrabold leading-[1.4]');
    expect(screen24Source).toContain('text-[16.5px] sm:text-[17.5px] font-semibold text-[#240B52] leading-[1.55]');
  });

  it('3. upgrades CBT Exam (Screen14), Custom Practice (Screen17), Diagnostic (Screen18), and Solutions (Screen25) light-theme stem & option fonts', () => {
    const screen14Source = readFileSync(
      resolve(process.cwd(), 'src/pages/Screen14CbtExamWonderland.tsx'),
      'utf8',
    );
    expect(screen14Source).toContain('text-[20px] sm:text-[22.5px] lg:text-[24px] font-extrabold text-[#260559] leading-[1.45]');
    expect(screen14Source).toContain('text-[16.5px] sm:text-[18px] font-bold leading-[1.4]');

    const screen17Source = readFileSync(
      resolve(process.cwd(), 'src/pages/Screen17CustomPracticeSessionWonderland.tsx'),
      'utf8',
    );
    expect(screen17Source).toContain('text-[20px] sm:text-[22.5px] lg:text-[24px] font-extrabold text-[#260559] leading-[1.45]');
    expect(screen17Source).toContain('text-[16.5px] sm:text-[18px] font-bold leading-[1.4]');

    const screen18Source = readFileSync(
      resolve(process.cwd(), 'src/pages/Screen18DiagnosticWonderland.tsx'),
      'utf8',
    );
    expect(screen18Source).toContain('text-[20px] sm:text-[22.5px] lg:text-[24px] font-extrabold text-[#260559] leading-[1.45]');
    expect(screen18Source).toContain('text-[16.5px] sm:text-[18px] font-bold leading-[1.4]');

    const screen25Source = readFileSync(
      resolve(process.cwd(), 'src/pages/Screen25SolutionsWonderland.tsx'),
      'utf8',
    );
    expect(screen25Source).toContain('text-[20px] sm:text-[22.5px] lg:text-[24px] font-extrabold text-[#260559] leading-[1.45]');
    expect(screen25Source).toContain('text-[16.5px] sm:text-[18px] font-bold leading-[1.4]');
    expect(screen25Source).toContain('text-[16px] sm:text-[17.5px] font-semibold text-[#2E1359] leading-[1.6]');
  });

  it('4. upgrades CBT Results Review (Screen15), Mistakes Vault (Screen21), and QuestionSnapshotCard typography', () => {
    const screen15Source = readFileSync(
      resolve(process.cwd(), 'src/pages/Screen15CbtResultsWonderland.tsx'),
      'utf8',
    );
    expect(screen15Source).toContain('text-[17px] sm:text-[18.5px] font-extrabold text-[#260559] leading-[1.45]');
    expect(screen15Source).toContain('text-[16px] sm:text-[17px] font-semibold text-[#2E1359] leading-relaxed');

    const screen21Source = readFileSync(
      resolve(process.cwd(), 'src/pages/Screen21MistakesVaultWonderland.tsx'),
      'utf8',
    );
    expect(screen21Source).toContain('text-[17.5px] sm:text-[19px] font-extrabold text-[#260559] leading-[1.45]');

    const snapshotCardSource = readFileSync(
      resolve(process.cwd(), 'src/components/common/QuestionSnapshotCard.tsx'),
      'utf8',
    );
    expect(snapshotCardSource).toContain("compact ? 'text-[17.5px] sm:text-[19px]' : 'text-[20px] sm:text-[22px]'");
    expect(snapshotCardSource).toContain('text-[16px] sm:text-[17.5px] font-extrabold leading-snug');
  });
});
