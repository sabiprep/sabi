import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { classifySabiChatIntent } from './sabiChatIntent';
import { buildClientSyllabusChatReply } from './sabiAiTutorClient';
import { buildSyllabusFallbackChatReply } from '../../server/ai/tutorService';
import {
  evaluateSafeMathExpression,
  parseAiChartFence,
  parseAiDiagramFence,
} from '../components/common/AiRichText';
import {
  AUTOMATED_COACH_SESSION_ID,
  createAssistantSession,
  createQuestionHandoffSession,
  deleteAssistantSessions,
  ensureAutomatedDailyCoachSession,
  getActiveAssistantSessionId,
  loadAssistantSessions,
  type AssistantAttachedQuestion,
} from './sabiAssistantStore';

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

describe('Phase C — SABI AI Brain, Visual Engine, Keyboard, Drawer Bulk Delete & Question Handoff', () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', {
      localStorage: storage,
      dispatchEvent: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('1. classifies chat intents accurately and avoids mechanical Step 1 walls on greetings & acknowledgements', () => {
    expect(classifySabiChatIntent('hello').intent).toBe('greeting');
    expect(classifySabiChatIntent('hi sabi').intent).toBe('greeting');
    expect(classifySabiChatIntent('how far').intent).toBe('greeting');

    const ackNoHistory = classifySabiChatIntent('yes', [{ role: 'user', text: 'yes' }]);
    expect(ackNoHistory.intent).toBe('acknowledgement');
    expect(ackNoHistory.hasPriorAssistantTurn).toBe(false);

    const ackWithHistory = classifySabiChatIntent('Yes', [
      { role: 'assistant', text: 'Did that explanation of electron configuration make sense?' },
      { role: 'user', text: 'Yes' },
    ]);
    expect(ackWithHistory.intent).toBe('acknowledgement');
    expect(ackWithHistory.hasPriorAssistantTurn).toBe(true);

    const practiceConfirm = classifySabiChatIntent('Yes', [
      { role: 'assistant', text: 'Would you like to practice a few more examples together?' },
      { role: 'user', text: 'Yes' },
    ]);
    expect(practiceConfirm.intent).toBe('practice_directory');
    expect(practiceConfirm.hasPriorAssistantTurn).toBe(true);

    expect(classifySabiChatIntent('Plot the graph of y = x^2 - 4').intent).toBe('visual_request');
    expect(classifySabiChatIntent('Compare mitosis and meiosis in a table').intent).toBe('visual_request');
    expect(classifySabiChatIntent('Solve 2x^2 - 5x + 2 = 0').intent).toBe('problem_solve');
    expect(classifySabiChatIntent('I am confused on what to study before JAMB').intent).toBe('coaching');

    const clientGreeting = buildClientSyllabusChatReply({
      question: 'hello',
      subject: 'English Language',
      firstName: 'Ada',
      language: 'english',
    });
    expect(clientGreeting.reply).not.toContain('Step 1');
    expect(clientGreeting.reply).not.toContain('Step-by-Step Breakdown');
    expect(clientGreeting.reply).toContain('Ada');

    const serverGreeting = buildSyllabusFallbackChatReply({
      messages: [{ role: 'user', text: 'hello' }],
      currentSubject: 'English Language',
      firstName: 'Ada',
      language: 'english',
    });
    expect(serverGreeting.reply).not.toContain('Step 1');
    expect(serverGreeting.reply).toContain('Ada');

    const clientAck = buildClientSyllabusChatReply({
      question: 'Yes',
      subject: 'Chemistry',
      topic: 'Atomic Structure',
      firstName: 'Ada',
      hasPriorAssistantTurn: true,
    });
    expect(clientAck.reply).not.toContain('Step 1');
    expect(clientAck.reply).toContain('Atomic Structure');

    const serverAck = buildSyllabusFallbackChatReply({
      messages: [
        { role: 'assistant', text: 'Ready for a quick check on sodium?' },
        { role: 'user', text: 'Yes' },
      ],
      currentSubject: 'Chemistry',
      currentTopic: 'Atomic Structure',
      firstName: 'Ada',
    });
    expect(serverAck.reply).not.toContain('Step 1');
    expect(serverAck.reply).toContain('Atomic Structure');
    expect(serverAck.reply).toContain('Smart Practice');
  });

  it('2. evaluates mathematical graph expressions safely and parses upgraded JAMB visual fences', () => {
    expect(evaluateSafeMathExpression('y = 2x + 1', 3)).toBe(7);
    expect(evaluateSafeMathExpression('y = x^2 - 4', -2)).toBe(0);
    expect(evaluateSafeMathExpression('y = x^2 - 4', 0)).toBe(-4);
    expect(evaluateSafeMathExpression('y = sin(x)', 0)).toBeCloseTo(0, 5);
    expect(evaluateSafeMathExpression('2/x', 4)).toBeCloseTo(0.5, 5);
    // Rejects arbitrary code / unsupported tokens cleanly
    expect(evaluateSafeMathExpression('process.exit(1)', 2)).toBeNull();
    expect(evaluateSafeMathExpression('alert(1)', 1)).toBeNull();

    const coord = parseAiDiagramFence(
      [
        'type: coordinate-graph',
        'title: Quadratic Parabola',
        'equation: y = x^2 - 4',
        'xmin: -3',
        'xmax: 3',
      ].join('\n')
    );
    expect(coord?.shapeType).toBe('coordinate-graph');
    expect(coord?.labels?.equation).toBe('y = x^2 - 4');

    const econ = parseAiDiagramFence('type: supply-demand\ntitle: Market Equilibrium\np: P1\nq: Q1');
    expect(econ?.shapeType).toBe('supply-demand');

    const venn = parseAiDiagramFence('type: venn\nsetA: Physics\nsetB: Chemistry\nboth: 12');
    expect(venn?.shapeType).toBe('venn');

    const cylinder = parseAiDiagramFence('type: cylinder\nradius: 7 cm\nheight: 10 cm');
    expect(cylinder?.shapeType).toBe('cylinder');

    const cone = parseAiDiagramFence('type: cone\nradius: 3 cm\nheight: 4 cm\nslant: 5 cm');
    expect(cone?.shapeType).toBe('cone');

    const numberLine = parseAiDiagramFence('type: number-line\nexpression: -2 < x <= 4');
    expect(numberLine?.shapeType).toBe('number-line');

    const chartLabelsValues = parseAiChartFence(
      JSON.stringify({
        type: 'line',
        title: 'Velocity vs Time',
        xLabel: 'Time (s)',
        yLabel: 'Velocity (m/s)',
        labels: ['0s', '2s', '4s'],
        values: [0, 10, 20],
      })
    );
    expect(chartLabelsValues?.chartType).toBe('line');
    expect(chartLabelsValues?.xLabel).toBe('Time (s)');
    expect(chartLabelsValues?.yLabel).toBe('Velocity (m/s)');
    expect(chartLabelsValues?.data).toHaveLength(3);

    const chartUnits = parseAiChartFence(
      ['type: bar', 'xlabel: Commodity', 'ylabel: Price', 'Rice: ₦500', 'Beans: 45 kg', 'Tax: 25%'].join(
        '\n'
      )
    );
    expect(chartUnits?.data).toEqual([
      { label: 'Rice', value: 500 },
      { label: 'Beans', value: 45 },
      { label: 'Tax', value: 25 },
    ]);
  });

  it('3. persists shared questions into an auto-created new chat with full Options A-D', () => {
    const { coachSession } = ensureAutomatedDailyCoachSession();
    const olderChat = createAssistantSession({ subject: 'Physics', topic: 'Optics' });

    const handoff: AssistantAttachedQuestion = {
      questionId: 'CHM-2024-12',
      subject: 'Chemistry',
      topic: 'Stoichiometry',
      question: 'What volume of oxygen at STP is required to burn 2 moles of hydrogen completely?',
      options: {
        A: '11.2 dm^3',
        B: '22.4 dm^3',
        C: '33.6 dm^3',
        D: '44.8 dm^3',
      },
      correctOption: 'B',
      selectedOption: 'D',
      sourceMode: 'smart',
    };

    const { session: created } = createQuestionHandoffSession(handoff);
    expect(created.id).not.toBe(coachSession.id);
    expect(created.id).not.toBe(olderChat.id);
    expect(getActiveAssistantSessionId()).toBe(created.id);
    expect(created.messages).toHaveLength(1);
    expect(created.messages[0].attachedQuestion?.options).toEqual(handoff.options);
    expect(created.messages[0].text).toContain('A) 11.2 dm^3');
    expect(created.messages[0].text).toContain('D) 44.8 dm^3');
    expect(created.messages[0].text).toContain('Verified answer: Option B');

    // Re-load from localStorage to verify persistence
    const reloaded = loadAssistantSessions().find((s) => s.id === created.id);
    expect(reloaded).toBeDefined();
    expect(reloaded?.messages[0].attachedQuestion?.questionId).toBe('CHM-2024-12');
    expect(reloaded?.messages[0].attachedQuestion?.options.B).toBe('22.4 dm^3');
  });

  it('4. supports drawer multi-select bulk deletion while protecting the Automated Daily Coach session', () => {
    ensureAutomatedDailyCoachSession();
    const chat1 = createAssistantSession({ subject: 'Mathematics', title: 'Chat One' });
    const chat2 = createAssistantSession({ subject: 'Biology', title: 'Chat Two' });
    const chat3 = createAssistantSession({ subject: 'Economics', title: 'Chat Three' });

    const remaining = deleteAssistantSessions([chat1.id, chat3.id, AUTOMATED_COACH_SESSION_ID]);
    const remainingIds = remaining.map((s) => s.id);

    expect(remainingIds).toContain(AUTOMATED_COACH_SESSION_ID);
    expect(remainingIds).toContain(chat2.id);
    expect(remainingIds).not.toContain(chat1.id);
    expect(remainingIds).not.toContain(chat3.id);
    // Active session was chat3 (deleted), so active pointer should fall back cleanly to an existing session
    expect(remainingIds).toContain(getActiveAssistantSessionId());
  });

  it('5. wires WebApp-only keyboard resizing, long-press bulk delete UI, QuestionShareSheet handoff, and SVG hardening', () => {
    const root = process.cwd();
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const screen23 = fs.readFileSync(
      path.join(root, 'src/pages/Screen23SabiAssistantWonderland.tsx'),
      'utf8'
    );
    const chrome = fs.readFileSync(
      path.join(root, 'src/components/common/SabiAppChrome.tsx'),
      'utf8'
    );
    const shareSheet = fs.readFileSync(
      path.join(root, 'src/components/common/QuestionShareSheet.tsx'),
      'utf8'
    );
    const serverTs = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');

    expect(html).toContain('interactive-widget=resizes-content');
    expect(chrome).toContain('fullViewportHeightPx');
    expect(screen23).toContain('Capacitor.isNativePlatform');
    expect(screen23).toContain('!isNativeCapacitor');
    expect(screen23).toContain('assistant-drawer-mark-toggle-btn');
    expect(screen23).toContain('assistant-drawer-bulk-delete-bar');
    expect(screen23).toContain('assistant-drawer-bulk-delete-btn');
    expect(screen23).toContain('assistant-shared-question-copy');
    expect(screen23).toContain('onPointerDown');
    expect(shareSheet).toContain('Ask SABI AI About This Question');
    expect(shareSheet).toContain('handoffQuestion');
    expect(serverTs).toContain('classifySabiChatIntent');
    expect(serverTs).toContain('intentDirective');
  });
});
