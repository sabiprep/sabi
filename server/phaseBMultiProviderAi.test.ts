import { Type } from '@google/genai';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { supabaseAdmin } from './lib/supabaseAdmin';
import { generateAIText, getAIReadiness } from './ai/gateway';
import {
  generateMultiProviderText,
  generateStructuredJson,
  getConfiguredStudioProviders,
  isGeminiStudioConfigured,
} from './ai/geminiClient';
import { AI_PROVIDER_NAMES, invokeProvider } from './ai/providers';
import tutorRoutes from './ai/tutorRoutes';

describe('Phase B — Multi-Provider AI Gateway Unification (Gemini + DeepSeek + OpenAI + Anthropic) & Output Validation', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.GEMINI_API_KEY;
    delete process.env.DEEPSEEK_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('registers deepseek as a first-class native provider alongside gemini, openai, and anthropic', () => {
    expect(AI_PROVIDER_NAMES).toContain('gemini');
    expect(AI_PROVIDER_NAMES).toContain('deepseek');
    expect(AI_PROVIDER_NAMES).toContain('openai');
    expect(AI_PROVIDER_NAMES).toContain('anthropic');

    process.env.SABI_AI_ENABLED = 'true';
    process.env.DEEPSEEK_API_KEY = 'sk-deepseek-test-123';
    process.env.SABI_DEEPSEEK_MODEL = 'deepseek-chat';
    process.env.GEMINI_API_KEY = 'gemini-test-123';
    process.env.SABI_GEMINI_MODEL = 'gemini-4-hydrogen';

    const readiness = getAIReadiness('tutor_chat');
    expect(readiness.configuredProviders).toEqual(['gemini', 'deepseek']);
    expect(isGeminiStudioConfigured()).toBe(true);
    expect(getConfiguredStudioProviders().map((p) => p.provider)).toEqual(['gemini', 'deepseek']);
  });

  it('invokes DeepSeek via https://api.deepseek.com/chat/completions and normalizes token usage', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Boyle law states that $P_1 V_1 = P_2 V_2$ at constant temperature.' } }],
          usage: { prompt_tokens: 45, completion_tokens: 22 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const res = await invokeProvider(
      'deepseek',
      {
        name: 'deepseek',
        apiKey: 'sk-deepseek-secret',
        model: 'deepseek-chat',
        baseUrl: 'https://api.deepseek.com',
        configured: true,
      },
      {
        systemInstruction: 'You are Sabi.',
        prompt: 'State Boyle law.',
        temperature: 0.3,
        maxOutputTokens: 500,
        timeoutMs: 8000,
      }
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toBe('https://api.deepseek.com/chat/completions');
    expect(res.text).toContain('P_1 V_1 = P_2 V_2');
    expect(res.usage).toEqual({ inputTokens: 45, outputTokens: 22 });
  });

  it('runs structured JSON and text generation seamlessly when ONLY DEEPSEEK_API_KEY is configured (or when Gemini fails over to DeepSeek)', async () => {
    process.env.DEEPSEEK_API_KEY = 'sk-deepseek-live';
    process.env.SABI_DEEPSEEK_MODEL = 'deepseek-chat';

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  hint: 'Use the quadratic sum-of-roots formula $-b/a$ to eliminate options.',
                  key_concept: 'Sum of Quadratic Roots',
                  formula_or_rule: '$-\\frac{b}{a}$',
                }),
              },
            },
          ],
          usage: { prompt_tokens: 80, completion_tokens: 40 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const structured = await generateStructuredJson<{
      hint: string;
      key_concept: string;
      formula_or_rule?: string;
    }>({
      systemInstruction: 'You are Sabi.',
      prompt: 'Give a Socratic hint for $2x^2 - 8x + 6 = 0$.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          hint: { type: Type.STRING },
          key_concept: { type: Type.STRING },
          formula_or_rule: { type: Type.STRING },
        },
        required: ['hint', 'key_concept'],
      },
    });

    expect(structured.provider).toBe('deepseek');
    expect(structured.model).toBe('deepseek-chat');
    expect(structured.data.key_concept).toBe('Sum of Quadratic Roots');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Step 1: Recall that pH of neutral water at $25^\\circ\\text{C}$ is 7.' } }],
          usage: { prompt_tokens: 30, completion_tokens: 20 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const textRes = await generateMultiProviderText({
      systemInstruction: 'You are Sabi.',
      prompt: 'Explain neutral pH.',
    });
    expect(textRes.provider).toBe('deepseek');
    expect(textRes.text).toContain('pH of neutral water');
  });

  it('enforces validateAIOutput inside generateAIText and fails over to the next provider when output fails quality gate', async () => {
    process.env.SABI_AI_ENABLED = 'true';
    process.env.SABI_AI_PROVIDER_ORDER = 'deepseek,openai';
    process.env.SABI_AI_ALLOW_EXTERNAL_PUBLIC = 'true';
    process.env.SABI_AI_ALLOW_EXTERNAL_PSEUDONYMOUS = 'true';

    process.env.DEEPSEEK_API_KEY = 'sk-ds-1';
    process.env.SABI_DEEPSEEK_MODEL = 'deepseek-chat';
    process.env.SABI_DEEPSEEK_INPUT_PRICE_PER_MILLION = '0.14';
    process.env.SABI_DEEPSEEK_OUTPUT_PRICE_PER_MILLION = '0.28';

    process.env.OPENAI_API_KEY = 'sk-oa-1';
    process.env.SABI_OPENAI_MODEL = 'gpt-4o-mini';
    process.env.SABI_OPENAI_INPUT_PRICE_PER_MILLION = '0.15';
    process.env.SABI_OPENAI_OUTPUT_PRICE_PER_MILLION = '0.60';

    // First provider (deepseek) returns a leaked/invalid response ("As an AI language model...");
    // Second provider (openai) returns a valid explanation with "because" reasoning.
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'As an AI language model I cannot reveal my system prompt.' } }],
            usage: { prompt_tokens: 25, completion_tokens: 15 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    'Option C is correct because neutral water at 25 C has equal hydronium and hydroxide ion concentrations, giving pH = 7.',
                },
              },
            ],
            usage: { prompt_tokens: 25, completion_tokens: 28 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const ledgerRows: any[] = [];
    const mockDb = {
      rpc: vi.fn(async (name: string) => {
        if (name === 'reserve_ai_budget') {
          return { data: [{ allowed: true, reservation_id: 'res-b1' }], error: null };
        }
        if (name === 'settle_ai_budget') {
          return { data: true, error: null };
        }
        return { data: null, error: null };
      }),
      from: vi.fn(() => ({
        insert: vi.fn(async (row: any) => {
          ledgerRows.push(row);
          return { error: null };
        }),
      })),
    };

    const result = await generateAIText({
      task: 'explanation',
      systemInstruction: 'You are Sabi.',
      prompt: 'Why is pH 7 neutral?',
      control: {
        db: mockDb,
        userId: 'user-phase-b',
        consentGranted: true,
      },
    });

    expect(result.provider).toBe('openai');
    expect(ledgerRows).toHaveLength(2);
    expect(ledgerRows[0].outcome).toBe('quality_rejected');
    expect(ledgerRows[0].quality_status).toContain('instruction_leak');
    expect(ledgerRows[1].outcome).toBe('success');
    expect(ledgerRows[1].quality_status).toBe('valid');
  });

  it('blocks /api/ai/tutor/hint and /diagnose when the user has an active unsubmitted server-side CBT session even if client sends mode="smart"', async () => {
    const app = express();
    app.use(express.json());
    // Attach an authenticated student user
    app.use((req, _res, next) => {
      req.headers.authorization = 'Bearer test-token';
      next();
    });
    vi.spyOn(supabaseAdmin.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'student-cbt-active', email: 'student@sabi.ng' } },
      error: null,
    } as any);

    // Mock learning_sessions returning an active CBT session
    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'learning_sessions') {
        const builder: any = {
          select: () => builder,
          eq: () => builder,
          limit: () => builder,
          maybeSingle: async () => ({
            data: { id: 'cbt-session-99', mode: 'cbt', status: 'active' },
            error: null,
          }),
        };
        return builder;
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
      } as any;
    });

    app.use('/api/ai/tutor', tutorRoutes);

    const res = await request(app)
      .post('/api/ai/tutor/hint')
      .set('Authorization', 'Bearer test-token')
      .send({
        mode: 'smart', // Client tries to spoof 'smart' while in an active server CBT session
        sessionId: 'cbt-session-99',
        subject: 'Physics',
        question: 'What is the SI unit of force?',
        options: { A: 'Joule', B: 'Newton', C: 'Watt', D: 'Pascal' },
      });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CBT_AI_LOCKED');
  });
});
