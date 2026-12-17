import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  hasActiveServerCbtSession: vi.fn(async () => false),
  searchApprovedKnowledge: vi.fn(async () => []),
  buildBillingAccountSummary: vi.fn(async () => ({
    activePlanKey: 'free',
    activePlanName: 'Free Scholar',
    activePeriodEnd: null,
    subscriptions: [],
    entitlements: [],
    aiCredits: 0,
  })),
  reserveAIRequestCredits: vi.fn(async () => ({
    allowed: true,
    creditCost: 1,
    reason: 'reserved',
  })),
  refundAIRequestCredits: vi.fn(async () => true),
  recordAIUsage: vi.fn(async () => 'req-a3-1'),
  geminiGenerateContent: vi.fn(),
  geminiGenerateContentStream: vi.fn(),
}));

vi.mock('../lib/supabaseAdmin', () => {
  const buildChain = () => {
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      gte: () => chain,
      order: () => chain,
      limit: () => chain,
      maybeSingle: async () => ({ data: null, error: null }),
      then: (resolve: (val: any) => void) =>
        Promise.resolve({ data: [], count: 0, error: null }).then(resolve),
    };
    return chain;
  };
  return {
    supabaseAdmin: {
      from: () => buildChain(),
    },
  };
});

vi.mock('../middleware/requireAuth', () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.user = { id: '11111111-1111-4111-8111-111111111111', email: 'a3@sabi.ng' };
    next();
  },
}));

vi.mock('../middleware/rateLimit', () => ({
  aiLimiter: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('./tutorRoutes', () => ({
  hasActiveServerCbtSession: (userId: string, sessionId?: string) =>
    (mocks.hasActiveServerCbtSession as any)(userId, sessionId),
  requireAuthOrOpenAiGuest: (req: any, _res: any, next: any) => {
    req.user = { id: 'sabi-open-guest', email: 'guest@sabi.ng' };
    next();
  },
}));

vi.mock('./retrieval', () => ({
  searchApprovedKnowledge: (db: any, opts: any) =>
    (mocks.searchApprovedKnowledge as any)(db, opts),
  formatApprovedKnowledgeContext: () => '',
}));

vi.mock('../billing/fulfillment', () => ({
  buildBillingAccountSummary: (db: any, userId: string) =>
    (mocks.buildBillingAccountSummary as any)(db, userId),
}));

vi.mock('./usage', () => ({
  recordAIUsage: (db: any, entry: any) => (mocks.recordAIUsage as any)(db, entry),
  reserveAIRequestCredits: (db: any, userId: string, task: any, requestId: string) =>
    (mocks.reserveAIRequestCredits as any)(db, userId, task, requestId),
  refundAIRequestCredits: (db: any, userId: string, requestId: string, reason: string) =>
    (mocks.refundAIRequestCredits as any)(db, userId, requestId, reason),
}));

vi.mock('@google/genai', async () => {
  const actual = await vi.importActual<typeof import('@google/genai')>('@google/genai');
  const MockGoogleGenAI = vi.fn(function MockGoogleGenAI(this: any) {
    return {
      models: {
        generateContent: (...args: any[]) => mocks.geminiGenerateContent(...args),
        generateContentStream: (...args: any[]) => mocks.geminiGenerateContentStream(...args),
      },
    };
  });
  return {
    ...actual,
    GoogleGenAI: MockGoogleGenAI,
  };
});

import {
  generateMultiProviderStream,
  getPublicAiModelsRegistry,
  providerSupportsVision,
} from './geminiClient';
import { invokeProviderStream } from './providers';
import routes from './routes';

function makeSseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  });
}

function buildTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/ai', routes);
  return app;
}

describe('Stage A3: Synchronized Multi-Model Gateway & True Streaming', () => {
  const envBackup = { ...process.env };
  const fetchSpy = vi.spyOn(globalThis, 'fetch');

  beforeEach(() => {
    vi.clearAllMocks();
    fetchSpy.mockReset();
    process.env.SABI_AI_ENABLED = 'true';
    process.env.SABI_AI_PROVIDER_ORDER = 'gemini,deepseek,openai,anthropic';
    process.env.GEMINI_API_KEY = 'secret-gemini-key-test';
    process.env.DEEPSEEK_API_KEY = 'secret-deepseek-key-test';
    process.env.OPENAI_API_KEY = 'secret-openai-key-test';
    process.env.ANTHROPIC_API_KEY = 'secret-anthropic-key-test';
    process.env.SABI_GEMINI_MODEL = 'gemini-4-hydrogen';
    process.env.SABI_DEEPSEEK_MODEL = 'deepseek-chat';
    process.env.SABI_OPENAI_MODEL = 'gpt-4o-mini';
    process.env.SABI_ANTHROPIC_MODEL = 'claude-3-5-haiku-latest';
  });

  afterEach(() => {
    process.env = { ...envBackup };
  });

  it('GET /api/ai/models returns synchronized descriptors with zero secrets', async () => {
    process.env.SABI_AI_PROVIDER_ORDER = 'deepseek,gemini,openai,anthropic';
    process.env.SABI_DEEPSEEK_MODEL = 'deepseek-reasoner';
    delete process.env.ANTHROPIC_API_KEY;

    const app = buildTestApp();
    const res = await request(app).get('/api/ai/models');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.autoRecommended).toMatchObject({
      id: 'auto',
      provider: 'auto',
      label: 'SABI Auto',
      activeDefaultProvider: 'deepseek',
      activeDefaultModel: 'deepseek-reasoner',
    });
    expect(res.body.configuredCount).toBe(3);
    expect(res.body.models.map((m: any) => m.provider)).toEqual([
      'deepseek',
      'gemini',
      'openai',
      'anthropic',
    ]);

    const deepseek = res.body.models[0];
    expect(deepseek.model).toBe('deepseek-reasoner');
    expect(deepseek.label).toBe('DeepSeek R1');
    expect(deepseek.configured).toBe(true);
    expect(deepseek.capabilities.vision).toBe(false);
    expect(deepseek.supportsAutoVisionOcr).toBe(true);

    const anthropic = res.body.models[3];
    expect(anthropic.configured).toBe(false);

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('secret-gemini-key-test');
    expect(serialized).not.toContain('secret-deepseek-key-test');
    expect(serialized).not.toContain('secret-openai-key-test');
    expect(serialized).not.toContain('secret-anthropic-key-test');
    expect(serialized).not.toContain('apiKey');
  });

  it('invokeProviderStream streams incremental SSE chunks for DeepSeek, OpenAI, and Anthropic', async () => {
    const deepseekChunks: string[] = [];
    fetchSpy.mockResolvedValueOnce(
      makeSseResponse([
        'data: {"choices":[{"delta":{"content":"Step 1: "}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"$x = 4$."}}],"usage":{"prompt_tokens":12,"completion_tokens":8}}\n\n',
        'data: [DONE]\n\n',
      ])
    );

    const dsRes = await invokeProviderStream(
      'deepseek',
      {
        name: 'deepseek',
        apiKey: 'secret-deepseek-key-test',
        model: 'deepseek-chat',
        baseUrl: 'https://api.deepseek.com',
        configured: true,
      },
      {
        systemInstruction: 'You are Sabi.',
        prompt: 'Solve x + 2 = 6',
        temperature: 0.2,
        maxOutputTokens: 500,
        timeoutMs: 10000,
        onChunk: (delta) => deepseekChunks.push(delta),
      }
    );
    expect(deepseekChunks).toEqual(['Step 1: ', '$x = 4$.']);
    expect(dsRes.text).toBe('Step 1: $x = 4$.');
    expect(dsRes.usage).toEqual({ inputTokens: 12, outputTokens: 8 });
    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body)).stream).toBe(true);

    const openaiChunks: string[] = [];
    fetchSpy.mockResolvedValueOnce(
      makeSseResponse([
        'data: {"choices":[{"delta":{"content":"Image shows "}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"Newton\'s 2nd Law."}}]}\n\n',
        'data: [DONE]\n\n',
      ])
    );
    const oaRes = await invokeProviderStream(
      'openai',
      {
        name: 'openai',
        apiKey: 'secret-openai-key-test',
        model: 'gpt-4o-mini',
        baseUrl: null,
        configured: true,
      },
      {
        systemInstruction: 'You are Sabi.',
        prompt: 'Explain diagram',
        temperature: 0.2,
        maxOutputTokens: 500,
        timeoutMs: 10000,
        images: [{ mimeType: 'image/png', data: 'AAAA' }],
        onChunk: (delta) => openaiChunks.push(delta),
      }
    );
    const oaBody = JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body));
    expect(oaBody.stream).toBe(true);
    expect(oaBody.messages[1].content[1]).toEqual({
      type: 'image_url',
      image_url: { url: 'data:image/png;base64,AAAA' },
    });
    expect(oaRes.text).toBe("Image shows Newton's 2nd Law.");

    const anthropicChunks: string[] = [];
    fetchSpy.mockResolvedValueOnce(
      makeSseResponse([
        'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":15}}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Kinetic "}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"energy = 1/2 mv^2."}}\n\n',
        'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":9}}\n\n',
      ])
    );
    const antRes = await invokeProviderStream(
      'anthropic',
      {
        name: 'anthropic',
        apiKey: 'secret-anthropic-key-test',
        model: 'claude-3-5-haiku-latest',
        baseUrl: null,
        configured: true,
      },
      {
        systemInstruction: 'You are Sabi.',
        prompt: 'Explain image',
        temperature: 0.2,
        maxOutputTokens: 500,
        timeoutMs: 10000,
        images: [{ mimeType: 'image/jpeg', data: 'BBBB' }],
        onChunk: (delta) => anthropicChunks.push(delta),
      }
    );
    const antBody = JSON.parse(String(fetchSpy.mock.calls[2]?.[1]?.body));
    expect(antBody.stream).toBe(true);
    expect(antBody.messages[0].content[0]).toMatchObject({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: 'BBBB' },
    });
    expect(anthropicChunks).toEqual(['Kinetic ', 'energy = 1/2 mv^2.']);
    expect(antRes.text).toBe('Kinetic energy = 1/2 mv^2.');
    expect(antRes.usage).toEqual({ inputTokens: 15, outputTokens: 9 });
  });

  it('generateMultiProviderStream routes to requested DeepSeek, runs Vision OCR pre-step on images, and fails over cleanly', async () => {
    // 1. Vision OCR via Gemini when DeepSeek (text-only) is requested with an image
    mocks.geminiGenerateContent.mockResolvedValueOnce({
      text: 'Find dy/dx for y = 3x^2 + 5.',
    });
    fetchSpy.mockResolvedValueOnce(
      makeSseResponse([
        'data: {"choices":[{"delta":{"content":"By power rule, $\\\\frac{dy}{dx} = 6x$."}}]}\n\n',
        'data: [DONE]\n\n',
      ])
    );

    const streamedChunks: string[] = [];
    const ocrResult = await generateMultiProviderStream({
      systemInstruction: 'Teach UTME Calculus clearly.',
      prompt: 'Solve the attached homework photo.',
      requestedProvider: 'deepseek',
      requestedModel: 'deepseek-chat',
      attachments: [
        {
          kind: 'image',
          name: 'calc.png',
          mimeType: 'image/png',
          dataUrl: 'data:image/png;base64,AAAA',
        },
      ],
      onChunk: (delta) => streamedChunks.push(delta),
    });

    expect(mocks.geminiGenerateContent).toHaveBeenCalledTimes(1);
    expect(ocrResult.provider).toBe('deepseek');
    expect(ocrResult.model).toBe('deepseek-chat');
    expect(ocrResult.visionPreStepProvider).toBe('gemini');
    expect(ocrResult.failoverUsed).toBe(false);
    expect(streamedChunks.join('')).toContain('6x');
    const dsRequestPayload = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body));
    expect(dsRequestPayload.messages[1].content).toContain('[Vision OCR Transcription of Attached Image(s) via gemini]');
    expect(dsRequestPayload.messages[1].content).toContain('Find dy/dx for y = 3x^2 + 5.');

    // 2. Failover when requested provider throws HTTP 429
    fetchSpy.mockReset();
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'rate limit exceeded' } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    mocks.geminiGenerateContentStream.mockImplementationOnce(async () => ({
      async *[Symbol.asyncIterator]() {
        yield { text: 'Failover answer from Gemini 4.' };
      },
    }));

    const failoverRes = await generateMultiProviderStream({
      systemInstruction: 'Teach UTME Physics clearly.',
      prompt: 'State Ohm law.',
      requestedProvider: 'openai',
    });

    expect(failoverRes.provider).toBe('gemini');
    expect(failoverRes.failoverUsed).toBe(true);
    expect(failoverRes.text).toBe('Failover answer from Gemini 4.');
  });

  it('POST /api/ai/chat forwards requestedProvider & requestedModel and streams provider telemetry', async () => {
    fetchSpy.mockResolvedValueOnce(
      makeSseResponse([
        'data: {"choices":[{"delta":{"content":"$\\\\frac{d}{dx}(x^3) = 3x^2$."}}]}\n\n',
        'data: [DONE]\n\n',
      ])
    );

    const app = buildTestApp();
    const res = await request(app)
      .post('/api/ai/chat')
      .send({
        messages: [{ role: 'user', content: 'Differentiate x^3 with steps.' }],
        subject: 'Mathematics',
        requestedProvider: 'deepseek',
        requestedModel: 'deepseek-chat',
        stream: false,
      });

    expect(res.status).toBe(200);
    expect(res.body.provider).toBe('deepseek');
    expect(res.body.model).toBe('deepseek-chat');
    expect(res.body.requestedProvider).toBe('deepseek');
    expect(res.body.failoverUsed).toBe(false);
    expect(res.body.reply).toContain('3x^2');
  });

  it('wires model switcher pill, upward model menu, and client store persistence cleanly', () => {
    expect(providerSupportsVision('gemini', 'gemini-4-hydrogen')).toBe(true);
    expect(providerSupportsVision('openai', 'gpt-4o-mini')).toBe(true);
    expect(providerSupportsVision('anthropic', 'claude-3-5-haiku-latest')).toBe(true);
    expect(providerSupportsVision('deepseek', 'deepseek-chat')).toBe(false);
    expect(getPublicAiModelsRegistry().configuredCount).toBe(4);

    const screen23 = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/Screen23SabiAssistantWonderland.tsx'),
      'utf8'
    );
    const clientFile = fs.readFileSync(
      path.resolve(process.cwd(), 'src/utils/sabiAiTutorClient.ts'),
      'utf8'
    );
    const storeFile = fs.readFileSync(
      path.resolve(process.cwd(), 'src/utils/sabiAssistantStore.ts'),
      'utf8'
    );

    expect(screen23).toContain('fetchAvailableAiModels');
    expect(screen23).toContain('data-testid="assistant-model-pill"');
    expect(screen23).toContain('data-testid="assistant-model-menu"');
    expect(screen23).toContain('requestedProvider: activePreferredProvider');
    expect(clientFile).toContain('/api/ai/models');
    expect(clientFile).toContain('requestedProvider?: PublicAiProviderId');
    expect(storeFile).toContain('preferredProvider?: AssistantPreferredProvider');
    expect(storeFile).toContain('preferredModel?: string');
  });
});
