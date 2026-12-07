import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hydrateAssistantSessionsFromServer,
  hydrateStudyVaultFromServer,
  mergeAssistantSessionLists,
  mergeCbtHistoryLists,
  mergeMistakesVaultLists,
} from './studyVaultSync';
import * as apiClient from './apiClient';
import { submitPracticeConfigToSabiAi, getDefaultPracticeAiConfig } from './sabiAiPracticeConfig';
import { loadAssistantSessions, type AssistantChatSession } from './sabiAssistantStore';
import { loadCbtMockHistory, loadMistakesVault } from './cbtAndCustomEngine';
import { loadDiagnosticBaseline } from './dailyFailurePlan';

function createMockStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
  };
}

describe('Stage 2 — Client Cloud Sync for SABI AI Chats, Study Vaults & AI Studio Config', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    const storage = createMockStorage();
    Object.defineProperty(globalThis, 'window', {
      value: {
        location: { origin: 'https://sabi-tan.vercel.app', hostname: 'sabi-tan.vercel.app' },
        dispatchEvent: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
    });
  });

  it('merges SABI Assistant threads deterministically while preserving preparedDirectory & topicMemory', () => {
    const remote: AssistantChatSession[] = [
      {
        id: 'chat-chem-1',
        title: 'Electrons & Orbitals',
        subject: 'Chemistry',
        topic: 'Atomic Structure',
        createdAt: '2026-12-07T08:00:00.000Z',
        updatedAt: '2026-12-07T08:10:00.000Z',
        topicMemory: 'Reviewed s, p, d subshells',
        isSaved: true,
        messages: [
          {
            id: 'm1',
            role: 'user',
            text: 'Teach me electrons',
            subject: 'Chemistry',
            createdAt: '2026-12-07T08:01:00.000Z',
          },
          {
            id: 'm2',
            role: 'assistant',
            text: 'Here is your Chemistry electrons practice deck',
            subject: 'Chemistry',
            createdAt: '2026-12-07T08:02:00.000Z',
            preparedDirectory: {
              directoryId: 'dir-chem-1',
              subjectCanonical: 'Chemistry',
              subjectLabel: 'Chemistry',
              topicLabel: 'Atomic Structure',
              targetCount: 15,
              questions: [],
            },
          },
        ],
      },
    ];

    const local: AssistantChatSession[] = [
      {
        id: 'chat-empty-placeholder',
        title: 'New SABI Chat',
        subject: 'All Subjects',
        createdAt: '2026-12-07T09:00:00.000Z',
        updatedAt: '2026-12-07T09:00:00.000Z',
        messages: [],
      },
    ];

    const merged = mergeAssistantSessionLists(local, remote);
    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe('chat-chem-1');
    expect(merged[0].topicMemory).toBe('Reviewed s, p, d subshells');
    expect(merged[0].messages[1].preparedDirectory?.topicLabel).toBe('Atomic Structure');
  });

  it('hydrates SABI Assistant chats from /api/assistant/sessions onto a freshly cleared device', async () => {
    vi.spyOn(apiClient, 'getAccessToken').mockResolvedValue('valid-jwt');
    vi.spyOn(apiClient, 'apiGetJson').mockResolvedValue({
      ok: true,
      status: 200,
      contentType: 'application/json',
      snippet: '',
      url: '/api/assistant/sessions',
      data: {
        status: 'ok',
        synced: true,
        sessions: [
          {
            id: 'chat-cloud-restored',
            title: 'Quadratic Equations Help',
            subject: 'Mathematics',
            topic: 'Quadratic Equations',
            createdAt: '2026-12-07T07:00:00.000Z',
            updatedAt: '2026-12-07T07:15:00.000Z',
            topicMemory: 'Practiced discriminant b^2 - 4ac',
            isSaved: true,
            messages: [
              {
                id: 'msg-1',
                role: 'user',
                text: 'How do I use discriminant?',
                subject: 'Mathematics',
                createdAt: '2026-12-07T07:01:00.000Z',
              },
            ],
          },
        ],
      },
    });

    const hydrated = await hydrateAssistantSessionsFromServer();
    expect(hydrated).not.toBeNull();
    expect(loadAssistantSessions()).toHaveLength(1);
    expect(loadAssistantSessions()[0].title).toBe('Quadratic Equations Help');
    expect(loadAssistantSessions()[0].topicMemory).toContain('discriminant');
  });

  it('hydrates Mistakes Vault, CBT History, and Diagnostic Baseline from /api/study-vault after cache clear', async () => {
    vi.spyOn(apiClient, 'getAccessToken').mockResolvedValue('valid-jwt');
    vi.spyOn(apiClient, 'apiGetJson').mockResolvedValue({
      ok: true,
      status: 200,
      contentType: 'application/json',
      snippet: '',
      url: '/api/study-vault',
      data: {
        status: 'ok',
        synced: true,
        vault: {
          mistakesVault: [
            {
              questionId: 'bio-q-10',
              subjectCanonical: 'Biology',
              subjectLabel: 'Biology',
              topicLabel: 'Genetics & Heredity',
              question: 'Which blood group is the universal donor?',
              options: { A: 'O', B: 'AB', C: 'A', D: 'B' },
              answer: 'A',
              explanationShort: 'Group O lacks A and B antigens.',
              explanationFull: 'Group O red blood cells carry neither A nor B antigens.',
              explanationPidgin: 'Blood group O no get A or B antigen.',
              missedCount: 3,
              lastMissedAt: '2026-12-07T10:00:00.000Z',
            },
          ],
          cbtHistory: [
            {
              id: 'cbt-run-1',
              preset: 'quick_40',
              title: 'Quick 40-Q CBT Mock',
              completedAt: '2026-12-06T16:00:00.000Z',
              totalQuestions: 40,
              answeredCount: 40,
              correctCount: 32,
              accuracyPercent: 80,
              scaledUtme400: 320,
              durationUsedSeconds: 1120,
              timeLimitSeconds: 1800,
              subjectScores: [],
              weakestSubjectCanonical: 'Physics',
              weakestSubjectLabel: 'Physics',
              reviewItems: [],
            },
          ],
          diagnosticBaseline: {
            completedAt: '2026-12-05T12:00:00.000Z',
            overallPercent: 67,
            subjectMastery: { Biology: 75, Physics: 50 },
            weakestSubjectCanonical: 'Physics',
            weakestSubjectLabel: 'Physics',
            totalQuestions: 12,
            correctCount: 8,
          },
        },
      },
    });

    const ok = await hydrateStudyVaultFromServer();
    expect(ok).toBe(true);
    expect(loadMistakesVault()).toHaveLength(1);
    expect(loadMistakesVault()[0].questionId).toBe('bio-q-10');
    expect(loadCbtMockHistory()).toHaveLength(1);
    expect(loadCbtMockHistory()[0].scaledUtme400).toBe(320);
    expect(loadDiagnosticBaseline()?.overallPercent).toBe(67);
  });

  it('merges mistakes vault and CBT history lists without duplicates', () => {
    const mergedMistakes = mergeMistakesVaultLists(
      [
        {
          questionId: 'q1',
          subjectCanonical: 'Physics',
          subjectLabel: 'Physics',
          topicLabel: 'Optics',
          question: 'Q1',
          options: { A: '1', B: '2', C: '3', D: '4' },
          answer: 'A',
          explanationShort: '',
          explanationFull: '',
          explanationPidgin: '',
          missedCount: 2,
          lastMissedAt: '2026-12-07T10:00:00.000Z',
        },
      ],
      [
        {
          questionId: 'q1',
          subjectCanonical: 'Physics',
          subjectLabel: 'Physics',
          topicLabel: 'Optics',
          question: 'Q1',
          options: { A: '1', B: '2', C: '3', D: '4' },
          answer: 'A',
          explanationShort: '',
          explanationFull: '',
          explanationPidgin: '',
          missedCount: 5,
          lastMissedAt: '2026-12-06T10:00:00.000Z',
        },
      ]
    );
    expect(mergedMistakes).toHaveLength(1);
    expect(mergedMistakes[0].missedCount).toBe(5);

    const mergedCbt = mergeCbtHistoryLists([], []);
    expect(mergedCbt).toEqual([]);
  });

  it('persists Screen10 AI Practice Studio config via PUT /api/profile/me on submitPracticeConfigToSabiAi', async () => {
    vi.spyOn(apiClient, 'getAccessToken').mockResolvedValue('valid-jwt');
    const putSpy = vi.spyOn(apiClient, 'apiPutJson').mockResolvedValue({
      ok: true,
      status: 200,
      data: { status: 'updated' },
      contentType: 'application/json',
      snippet: '',
      url: '/api/profile/me',
    });
    // Avoid hitting live /api/ai/tutor/study-plan network in unit test
    vi.spyOn(apiClient, 'apiPostJson').mockResolvedValue({
      ok: false,
      status: 0,
      data: null,
      contentType: '',
      snippet: '',
      url: '/api/ai/tutor/study-plan',
    });

    const subjects = ['English Language', 'Mathematics', 'Physics', 'Chemistry'];
    const base = getDefaultPracticeAiConfig(subjects, 'Physics');
    const updated = await submitPracticeConfigToSabiAi({
      config: { ...base, dailyMinutes: 60, customInstructions: 'Focus on circuits' },
      chosenSubjects: subjects,
      firstName: 'Adaobi',
    });

    expect(updated.blueprint).not.toBeNull();
    expect(putSpy).toHaveBeenCalledWith(
      '/api/profile/me',
      expect.objectContaining({
        aiConfig: expect.objectContaining({
          focusSubjectCanonical: 'Physics',
          dailyMinutes: 60,
          customInstructions: 'Focus on circuits',
        }),
      })
    );
  });
});
