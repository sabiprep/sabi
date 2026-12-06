import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  AUTOMATED_COACH_SESSION_ID,
  appendMessageToSession,
  buildAutomatedCoachBriefingMessage,
  buildLearnerCoachTelemetry,
  createAssistantSession,
  ensureActiveAssistantSession,
  ensureAutomatedDailyCoachSession,
  loadAssistantSessions,
  searchAssistantSessions,
  toggleSaveAssistantSession,
} from './sabiAssistantStore';
import { buildClientSyllabusChatReply } from './sabiAiTutorClient';
import { buildSyllabusFallbackChatReply } from '../../server/ai/tutorService';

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

describe('Phase 12 — Proactive, Persistent SABI AI Coach, JAMB Countdown & Saved Chats', () => {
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

  it('1. computes live LearnerCoachTelemetry with official JAMB countdown, performance, mistakes, and daily activity', () => {
    localStorage.setItem('sabi_user_name', 'Chinedu Okafor');
    localStorage.setItem(
      'sabi_onboarding_v3_answers',
      JSON.stringify({
        fullName: 'Chinedu Okafor',
        chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
      }),
    );
    localStorage.setItem(
      'sabi_mistakes_vault_v1',
      JSON.stringify([
        {
          questionId: 'CHM-101',
          subjectCanonical: 'Chemistry',
          subjectLabel: 'Chemistry',
          topicLabel: 'Mole Concept',
          missedCount: 4,
          lastMissedAt: '2026-12-04T10:00:00.000Z',
        },
      ]),
    );

    const telemetry = buildLearnerCoachTelemetry(new Date('2026-12-05T12:00:00.000Z'));
    expect(telemetry.firstName).toBe('Chinedu');
    expect(telemetry.daysToJamb).toBeGreaterThanOrEqual(130);
    expect(telemetry.daysToJamb).toBeLessThanOrEqual(140);
    expect(telemetry.officialJambDateIso).toBe('2027-04-20');
    expect(telemetry.activeMistakesCount).toBe(1);
    expect(telemetry.prioritySubjectCanonical).toBe('Chemistry');
    expect(telemetry.priorityTopicLabel).toBe('Mole Concept');
    expect(telemetry.subjectSnapshots).toHaveLength(4);
  });

  it('2. auto-initiates the SABI AI Daily Coach conversation with a prepared Smart Practice Directory and waits for user reply before advancing days', () => {
    const day1 = new Date('2026-12-05T09:00:00.000Z');
    const firstBoot = ensureAutomatedDailyCoachSession({ nowDate: day1 });

    expect(firstBoot.wasUpdated).toBe(true);
    expect(firstBoot.coachSession.id).toBe(AUTOMATED_COACH_SESSION_ID);
    expect(firstBoot.coachSession.isAutomatedCoach).toBe(true);
    expect(firstBoot.coachSession.awaitingUserReply).toBe(true);
    expect(firstBoot.coachSession.coachDayIndex).toBe(1);
    expect(firstBoot.coachSession.messages).toHaveLength(1);
    expect(firstBoot.coachSession.messages[0].role).toBe('assistant');
    expect(firstBoot.coachSession.messages[0].text).toContain('Day 1 Check-In');
    expect(firstBoot.coachSession.messages[0].preparedDirectory?.questions.length).toBeGreaterThan(0);

    // Next day arrives BEFORE the student replies: coach waits & updates in place without spamming extra messages
    const day2 = new Date('2026-12-06T09:00:00.000Z');
    const day2BeforeReply = ensureAutomatedDailyCoachSession({ nowDate: day2 });
    expect(day2BeforeReply.coachSession.messages).toHaveLength(1);
    expect(day2BeforeReply.coachSession.awaitingUserReply).toBe(true);
    expect(day2BeforeReply.coachSession.coachDayIndex).toBe(1);

    // Student replies inside the Automated Daily Coach chat
    appendMessageToSession(
      AUTOMATED_COACH_SESSION_ID,
      {
        id: 'u-coach-reply-1',
        role: 'user',
        text: 'I am confused about how to balance redox and mole equations.',
        subject: 'Chemistry',
        topic: 'Mole Concept',
        createdAt: '2026-12-06T11:00:00.000Z',
      },
      'Student asked for help balancing mole & redox equations on Day 1.',
    );

    const afterReply = loadAssistantSessions().find((s) => s.id === AUTOMATED_COACH_SESSION_ID)!;
    expect(afterReply.awaitingUserReply).toBe(false);
    expect(afterReply.messages).toHaveLength(2);

    // Day 3 arrives AFTER user replied: Automated Coach appends Day 2 check-in!
    const day3 = new Date('2026-12-07T09:00:00.000Z');
    const day3CheckIn = ensureAutomatedDailyCoachSession({ nowDate: day3 });
    expect(day3CheckIn.wasUpdated).toBe(true);
    expect(day3CheckIn.coachSession.coachDayIndex).toBe(2);
    expect(day3CheckIn.coachSession.awaitingUserReply).toBe(true);
    expect(day3CheckIn.coachSession.messages.length).toBeGreaterThanOrEqual(3);
    expect(day3CheckIn.coachSession.messages[day3CheckIn.coachSession.messages.length - 1].text).toContain(
      'Day 2 Check-In',
    );
  });

  it('3. preserves saved & old chats across New Chat actions with full topicMemory continuity', () => {
    ensureActiveAssistantSession();

    const savedTopicChat = createAssistantSession({
      subject: 'Physics',
      topic: 'Projectile Motion',
    });
    appendMessageToSession(
      savedTopicChat.id,
      {
        id: 'u-phys-1',
        role: 'user',
        text: 'Derive the maximum height of a projectile.',
        subject: 'Physics',
        topic: 'Projectile Motion',
        createdAt: '2026-12-05T10:00:00.000Z',
      },
      'Covered projectile range and max height formulas.',
    );
    toggleSaveAssistantSession(savedTopicChat.id);

    const anotherNewChat = createAssistantSession({
      subject: 'Mathematics',
      topic: 'Quadratic Equations',
    });

    const allSessions = loadAssistantSessions();
    // Automated Coach stays pinned at index 0, followed by saved chat, then unsaved new chat
    expect(allSessions[0].id).toBe(AUTOMATED_COACH_SESSION_ID);
    expect(allSessions.some((s) => s.id === savedTopicChat.id && s.isSaved)).toBe(true);
    expect(allSessions.some((s) => s.id === anotherNewChat.id)).toBe(true);

    const savedOnly = searchAssistantSessions(allSessions, 'saved');
    expect(savedOnly.some((s) => s.id === savedTopicChat.id)).toBe(true);
    expect(savedOnly.some((s) => s.id === anotherNewChat.id)).toBe(false);

    const resumed = allSessions.find((s) => s.id === savedTopicChat.id)!;
    expect(resumed.topicMemory).toContain('projectile');
    expect(resumed.messages).toHaveLength(1);
  });

  it('4. weaves live JAMB countdown, accuracy, and active mistakes into both client and server fallback replies and Pidgin coach briefings', () => {
    const telemetry = buildLearnerCoachTelemetry(new Date('2026-12-05T12:00:00.000Z'));
    const pidginBrief = buildAutomatedCoachBriefingMessage(telemetry, 'pidgin', 1);
    expect(pidginBrief.text).toContain('Days to JAMB');
    expect(pidginBrief.preparedDirectory.questions.length).toBeGreaterThan(0);

    const clientReply = buildClientSyllabusChatReply({
      question: 'I feel confused about what to read next',
      language: 'english',
      firstName: 'Ada',
      learnerTelemetry: {
        daysToJamb: 136,
        overallAccuracyPercent: 62,
        activeMistakesCount: 3,
        prioritySubjectLabel: 'Chemistry',
        priorityTopicLabel: 'Mole Concept',
      },
    });
    expect(clientReply.reply).toContain('136 days to JAMB');
    expect(clientReply.reply).toContain('62% accuracy');
    expect(clientReply.reply).toContain('3 active mistakes');

    const serverReply = buildSyllabusFallbackChatReply({
      messages: [{ role: 'user', text: 'I am confused where to start studying today' }],
      language: 'english',
      firstName: 'Ada',
      learnerTelemetry: {
        daysToJamb: 136,
        overallAccuracyPercent: 62,
        activeMistakesCount: 3,
        streakDays: 4,
        prioritySubjectCanonical: 'Chemistry',
        priorityTopicLabel: 'Mole Concept',
      },
    });
    expect(serverReply.reply).toContain('136 Days to JAMB');
    expect(serverReply.reply).toContain('Chemistry — Mole Concept');
  });

  it('5. wires Phase 12 Automated Coach telemetry, Save Chat buttons, and backend Tier-3 context into Screen23 and server.ts cleanly', () => {
    const screen23Src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/Screen23SabiAssistantWonderland.tsx'),
      'utf8',
    );
    const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');

    expect(screen23Src).toContain('data-testid="assistant-save-chat-icon-btn"');
    expect(screen23Src).toContain('data-testid="assistant-drawer-coach-telemetry"');
    expect(screen23Src).toContain('data-testid="assistant-refresh-coach-btn"');
    expect(screen23Src).toContain("'assistant-drawer-coach-session'");
    expect(screen23Src).toContain('learnerTelemetry: liveTelemetry');

    expect(serverSrc).toContain('Live Performance, Failures, Daily Activity & Official JAMB Countdown');
    expect(serverSrc).toContain('Days Until Official JAMB UTME');
    expect(serverSrc).toContain('Unrecovered Mistakes & Weak Topics');
  });
});
