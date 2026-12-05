// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  parseAiTableFence,
  parseAiChartFence,
  parseAiDiagramFence,
} from '../components/common/AiRichText';
import {
  detectPracticeDirectoryIntent,
  prepareAssistantPracticeDirectory,
} from './sabiAiTutorClient';
import {
  queueAiPreparedSmartPracticeDirectory,
  consumeAiPreparedSmartPracticeDirectory,
  buildSmartPracticeDeck,
} from './smartPracticeSession';
import { getClientSeedQuestions } from '../data/clientQuestionBank';

describe('Phase 9 — Rich Visual Pedagogical Engine & Smart Practice Directory Builder', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('1. upgrades AiRichText to large SABI typography (16.5px–18px) and Measure Point callout cards', () => {
    const aiRichTextSource = readFileSync(
      resolve(process.cwd(), 'src/components/common/AiRichText.tsx'),
      'utf8',
    );
    expect(aiRichTextSource).toContain('text-[16.5px] sm:text-[18px]');
    expect(aiRichTextSource).toContain('text-[18.5px] sm:text-[20px]');
    expect(aiRichTextSource).toContain('data-testid="ai-rich-measure-callout"');
    expect(aiRichTextSource).toContain('data-testid="ai-rich-shape-diagram"');
  });

  it('2. parses Markdown pipe tables and fenced table blocks cleanly', () => {
    const tableBlock = [
      'caption: Atomic Particles',
      '| Particle | Charge | Relative Mass |',
      '| --- | --- | --- |',
      '| Proton | $+1$ | $1$ |',
      '| Neutron | $0$ | $1$ |',
      '| Electron | $-1$ | $1/1840$ |',
    ].join('\n');

    const parsed = parseAiTableFence(tableBlock);
    expect(parsed).not.toBeNull();
    expect(parsed?.caption).toBe('Atomic Particles');
    expect(parsed?.headers).toEqual(['Particle', 'Charge', 'Relative Mass']);
    expect(parsed?.rows).toHaveLength(3);
    expect(parsed?.rows[0]).toEqual(['Proton', '$+1$', '$1$']);
  });

  it('3. parses fenced Pie, Bar, and Line charts from both JSON and compact Label:Value lines', () => {
    const pieFromLines = parseAiChartFence(
      ['Nitrogen: 78', 'Oxygen: 21', 'Other Gases: 1'].join('\n'),
      'pie',
    );
    expect(pieFromLines).not.toBeNull();
    expect(pieFromLines?.chartType).toBe('pie');
    expect(pieFromLines?.data).toEqual([
      { label: 'Nitrogen', value: 78 },
      { label: 'Oxygen', value: 21 },
      { label: 'Other Gases', value: 1 },
    ]);

    const lineFromJson = parseAiChartFence(
      JSON.stringify({
        chartType: 'line',
        title: 'Velocity-Time Graph',
        xLabel: 'Time (s)',
        yLabel: 'Velocity (m/s)',
        data: [
          { label: '0', value: 0 },
          { label: '5', value: 20 },
          { label: '10', value: 40 },
        ],
      }),
      'chart',
    );
    expect(lineFromJson).not.toBeNull();
    expect(lineFromJson?.chartType).toBe('line');
    expect(lineFromJson?.title).toBe('Velocity-Time Graph');
    expect(lineFromJson?.data).toHaveLength(3);

    const rendererSource = readFileSync(
      resolve(process.cwd(), 'src/components/common/QuestionContentRenderer.tsx'),
      'utf8',
    );
    expect(rendererSource).toContain('data-testid="sabi-pie-chart-svg"');
  });

  it('4. parses fenced geometric shape and scientific diagram blocks', () => {
    const diagram = parseAiDiagramFence(
      [
        'type: right-triangle',
        'title: Pythagoras Right-Angled Triangle',
        'a: 3 cm',
        'b: 4 cm',
        'c: 5 cm',
        'angle: 37°',
      ].join('\n'),
    );
    expect(diagram).not.toBeNull();
    expect(diagram?.shapeType).toBe('right-triangle');
    expect(diagram?.title).toBe('Pythagoras Right-Angled Triangle');
    expect(diagram?.labels?.a).toBe('3 cm');
    expect(diagram?.labels?.c).toBe('5 cm');
  });

  it('5. detects question generation & Smart Practice directory setup intent and builds playable practice decks', async () => {
    expect(
      detectPracticeDirectoryIntent('Create 10 questions on Periodic Trends for Smart Practice')
        .wantsPracticeDirectory,
    ).toBe(true);
    expect(detectPracticeDirectoryIntent('Quiz me on Stoichiometry').wantsPracticeDirectory).toBe(
      true,
    );
    expect(
      detectPracticeDirectoryIntent('What is the definition of isotope?').wantsPracticeDirectory,
    ).toBe(false);

    const prepared = await prepareAssistantPracticeDirectory({
      subject: 'Chemistry',
      topic: 'Periodic trends',
      prompt: 'Set up 15 questions on Periodic trends in Smart Practice',
    });

    expect(prepared.subjectCanonical).toBe('Chemistry');
    expect(prepared.questions.length).toBeGreaterThanOrEqual(5);
    expect(Object.keys(prepared.questions[0]?.options || {})).toEqual(['A', 'B', 'C', 'D']);

    // Queue into Smart Practice Directory and verify buildSmartPracticeDeck prioritizes the AI directory
    queueAiPreparedSmartPracticeDirectory({
      subjectCanonical: prepared.subjectCanonical,
      subjectLabel: prepared.subjectLabel,
      topicLabel: prepared.topicLabel,
      targetCount: prepared.targetCount,
      questions: prepared.questions,
    });

    const deck = buildSmartPracticeDeck('Chemistry', ['Chemistry'], {
      preferredTopic: prepared.topicLabel,
      topicLock: true,
      questionTarget: prepared.targetCount,
    });

    expect(deck.length).toBeGreaterThan(0);
    expect(deck[0]?.id).toBe(prepared.questions[0]?.id);
    // Consuming once clears the queue so normal sessions resume afterwards
    expect(consumeAiPreparedSmartPracticeDirectory('Chemistry', prepared.topicLabel)).toBeNull();
  });

  it('6. renders the interactive Smart Practice Directory card inside Screen23SabiAssistantWonderland', () => {
    const screen23Source = readFileSync(
      resolve(process.cwd(), 'src/pages/Screen23SabiAssistantWonderland.tsx'),
      'utf8',
    );
    expect(screen23Source).toContain('data-testid="assistant-prepared-practice-directory"');
    expect(screen23Source).toContain('data-testid="launch-prepared-smart-practice-btn"');
    expect(screen23Source).toContain('Open Smart Practice Directory');
  });
});
