import type { AIProviderConfig, AIProviderName, AIUsage } from './types';

export type ProviderImagePart = {
  mimeType: string;
  data: string;
};

type ProviderRequest = {
  systemInstruction: string;
  prompt: string;
  temperature: number;
  maxOutputTokens: number;
  timeoutMs: number;
  task?: string;
  images?: ProviderImagePart[];
};

export type ProviderStreamRequest = ProviderRequest & {
  onChunk?: (delta: string, accumulated: string) => void;
};

export type ProviderResponse = {
  text: string;
  usage: AIUsage;
};

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

async function readJson(response: Response): Promise<any> {
  const body = await response.text();
  let parsed: any;
  try {
    parsed = body ? JSON.parse(body) : {};
  } catch {
    throw new Error(`provider_invalid_json_http_${response.status}`);
  }
  if (!response.ok) {
    const providerMessage = String(parsed?.error?.message || parsed?.message || 'request_failed');
    throw new Error(`provider_http_${response.status}: ${providerMessage.slice(0, 300)}`);
  }
  return parsed;
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  return readJson(response);
}

function openAICompatibleUrl(baseUrl: string): string {
  const normalized = baseUrl.replace(/\/+$/, '');
  return normalized.endsWith('/chat/completions') ? normalized : `${normalized}/chat/completions`;
}

function normalizeChatCompletion(data: any): ProviderResponse {
  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!text) throw new Error('provider_empty_response');
  return {
    text,
    usage: {
      inputTokens: numberOrNull(data?.usage?.prompt_tokens ?? data?.usage?.input_tokens),
      outputTokens: numberOrNull(data?.usage?.completion_tokens ?? data?.usage?.output_tokens),
    },
  };
}

function buildOpenAiMessages(
  systemInstruction: string,
  prompt: string,
  images?: ProviderImagePart[],
) {
  if (images && images.length > 0) {
    const userParts: Array<Record<string, unknown>> = [
      { type: 'text', text: prompt },
      ...images.map((img) => ({
        type: 'image_url',
        image_url: {
          url: `data:${img.mimeType};base64,${img.data}`,
        },
      })),
    ];
    return [
      { role: 'system', content: systemInstruction },
      { role: 'user', content: userParts },
    ];
  }
  return [
    { role: 'system', content: systemInstruction },
    { role: 'user', content: prompt },
  ];
}

function buildAnthropicMessages(prompt: string, images?: ProviderImagePart[]) {
  if (images && images.length > 0) {
    return [
      {
        role: 'user',
        content: [
          ...images.map((img) => ({
            type: 'image',
            source: {
              type: 'base64',
              media_type: img.mimeType,
              data: img.data,
            },
          })),
          { type: 'text', text: prompt },
        ],
      },
    ];
  }
  return [{ role: 'user', content: prompt }];
}

async function consumeOpenAiCompatibleSse(
  response: Response,
  onChunk?: (delta: string, accumulated: string) => void,
): Promise<ProviderResponse> {
  if (!response.ok) {
    await readJson(response);
  }
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/event-stream') || !response.body?.getReader) {
    const data = await readJson(response);
    const normalized = normalizeChatCompletion(data);
    onChunk?.(normalized.text, normalized.text);
    return normalized;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line || line.startsWith(':') || !line.startsWith('data:')) return;
    const payloadStr = line.slice(5).trim();
    if (!payloadStr || payloadStr === '[DONE]') return;
    try {
      const parsed = JSON.parse(payloadStr);
      const delta = parsed?.choices?.[0]?.delta?.content;
      if (typeof delta === 'string' && delta.length > 0) {
        accumulated += delta;
        onChunk?.(delta, accumulated);
      }
      if (parsed?.usage) {
        inputTokens = numberOrNull(parsed.usage.prompt_tokens ?? parsed.usage.input_tokens) ?? inputTokens;
        outputTokens =
          numberOrNull(parsed.usage.completion_tokens ?? parsed.usage.output_tokens) ?? outputTokens;
      }
    } catch {
      // ignore malformed keepalive SSE payloads
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) {
      processLine(line);
    }
  }
  if (buffer.trim()) {
    processLine(buffer);
  }

  const text = accumulated.trim();
  if (!text) throw new Error('provider_empty_response');
  return {
    text,
    usage: { inputTokens, outputTokens },
  };
}

async function consumeAnthropicSse(
  response: Response,
  onChunk?: (delta: string, accumulated: string) => void,
): Promise<ProviderResponse> {
  if (!response.ok) {
    await readJson(response);
  }
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/event-stream') || !response.body?.getReader) {
    const data = await readJson(response);
    const text = (data?.content || [])
      .map((part: any) => (typeof part?.text === 'string' ? part.text : ''))
      .join('')
      .trim();
    if (!text) throw new Error('provider_empty_response');
    onChunk?.(text, text);
    return {
      text,
      usage: {
        inputTokens: numberOrNull(data?.usage?.input_tokens),
        outputTokens: numberOrNull(data?.usage?.output_tokens),
      },
    };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;

  const processBlock = (rawBlock: string) => {
    const lines = rawBlock.split(/\r?\n/);
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;
    try {
      const parsed = JSON.parse(dataLines.join('\n'));
      if (parsed?.type === 'message_start' && parsed?.message?.usage) {
        inputTokens = numberOrNull(parsed.message.usage.input_tokens) ?? inputTokens;
      } else if (parsed?.type === 'content_block_delta' && parsed?.delta?.type === 'text_delta') {
        const delta = typeof parsed.delta.text === 'string' ? parsed.delta.text : '';
        if (delta) {
          accumulated += delta;
          onChunk?.(delta, accumulated);
        }
      } else if (parsed?.type === 'message_delta' && parsed?.usage) {
        outputTokens = numberOrNull(parsed.usage.output_tokens) ?? outputTokens;
      }
    } catch {
      // ignore partial SSE frames
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() || '';
    for (const block of blocks) {
      processBlock(block);
    }
  }
  if (buffer.trim()) {
    processBlock(buffer);
  }

  const text = accumulated.trim();
  if (!text) throw new Error('provider_empty_response');
  return {
    text,
    usage: { inputTokens, outputTokens },
  };
}

function buildMockText(input: ProviderRequest): string {
  const marker = '[SIMULATED OUTPUT — MOCK PROVIDER; NOT A REAL AI RESPONSE]';
  const task = input.task || 'tutor_chat';
  if (task === 'explanation') {
    const answer = input.prompt.match(/Verified correct option:\s*([A-D])\s*[—-]\s*([^\n]+)/i);
    return [
      marker,
      answer
        ? `The verified answer is option ${answer[1]} — ${answer[2].trim()}. This is the answer supplied by the test fixture; the mock does not independently verify its correctness.`
        : 'This is a simulated explanation response. The mock provider cannot verify an answer key.',
      'A real provider would explain the underlying concept, show the reasoning step by step, and address the selected option.',
      'This output is for backend integration testing only and must not be presented as genuine tutoring.',
    ].join('\n\n');
  }
  if (task === 'study_plan') {
    return [
      marker,
      'Day 1 — Review the selected topic and record a baseline.',
      'Day 2 — Practise a short question set and review mistakes.',
      'Day 3 — Complete a retrieval session and revise weak areas.',
      'This synthetic plan validates response handling only; it is not personalized educational advice.',
    ].join('\n');
  }
  if (task === 'content_draft') {
    return [
      marker,
      'SYNTHETIC CONTENT DRAFT — HUMAN REVIEW REQUIRED',
      'Question: Which statement best describes the concept being tested?',
      'A. First illustrative option',
      'B. Second illustrative option',
      'C. Third illustrative option',
      'D. Fourth illustrative option',
      'Answer: A',
      'Explanation: This placeholder demonstrates the expected draft workflow. Replace it with a real provider response and verify the answer before publication.',
    ].join('\n');
  }
  return [
    marker,
    'This is a simulated Sabi tutor response used to test the AI request pipeline.',
    'The mock provider has received your request and returned a deterministic placeholder. It does not reason over the syllabus or independently check facts.',
    'When a real provider is configured, this response path can be replaced without changing the learner-facing API.',
  ].join('\n');
}

export async function invokeProvider(
  provider: AIProviderName,
  config: AIProviderConfig,
  input: ProviderRequest,
): Promise<ProviderResponse> {
  if (provider === 'mock') {
    if (process.env.SABI_AI_MOCK_ENABLED?.trim().toLowerCase() !== 'true') {
      throw new Error('mock_provider_disabled');
    }
    const text = buildMockText(input);
    const inputTokens = Math.ceil((input.systemInstruction.length + input.prompt.length) / 4);
    return { text, usage: { inputTokens, outputTokens: Math.ceil(text.length / 4) } };
  }
  if (!config.apiKey || !config.model) throw new Error('provider_not_configured');

  if (provider === 'gemini') {
    const { GoogleGenAI } = await import('@google/genai');
    const ai = new GoogleGenAI({
      apiKey: config.apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    const contents: any =
      input.images && input.images.length > 0
        ? [
            {
              role: 'user',
              parts: [
                { text: input.prompt },
                ...input.images.map((img) => ({ inlineData: img })),
              ],
            },
          ]
        : input.prompt;
    const response = await ai.models.generateContent({
      model: config.model,
      contents,
      config: {
        systemInstruction: input.systemInstruction,
        temperature: input.temperature,
        maxOutputTokens: input.maxOutputTokens,
        abortSignal: AbortSignal.timeout(input.timeoutMs),
      },
    });
    const text = (response.text ?? '').trim();
    if (!text) throw new Error('provider_empty_response');
    return {
      text,
      usage: {
        inputTokens: numberOrNull(response.usageMetadata?.promptTokenCount),
        outputTokens: numberOrNull(response.usageMetadata?.candidatesTokenCount),
      },
    };
  }

  if (provider === 'deepseek') {
    const endpoint = openAICompatibleUrl(config.baseUrl || 'https://api.deepseek.com');
    const data = await postJson(
      endpoint,
      { Authorization: `Bearer ${config.apiKey}` },
      {
        model: config.model,
        messages: buildOpenAiMessages(input.systemInstruction, input.prompt),
        temperature: input.temperature,
        max_tokens: input.maxOutputTokens,
      },
      input.timeoutMs,
    );
    return normalizeChatCompletion(data);
  }

  if (provider === 'openai') {
    const endpoint = openAICompatibleUrl(config.baseUrl || 'https://api.openai.com/v1');
    const data = await postJson(
      endpoint,
      { Authorization: `Bearer ${config.apiKey}` },
      {
        model: config.model,
        messages: buildOpenAiMessages(input.systemInstruction, input.prompt, input.images),
        temperature: input.temperature,
        max_tokens: input.maxOutputTokens,
      },
      input.timeoutMs,
    );
    return normalizeChatCompletion(data);
  }

  if (provider === 'anthropic') {
    const data = await postJson(
      'https://api.anthropic.com/v1/messages',
      {
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01',
      },
      {
        model: config.model,
        system: input.systemInstruction,
        messages: buildAnthropicMessages(input.prompt, input.images),
        temperature: input.temperature,
        max_tokens: input.maxOutputTokens,
      },
      input.timeoutMs,
    );
    const text = (data?.content || [])
      .map((part: any) => (typeof part?.text === 'string' ? part.text : ''))
      .join('')
      .trim();
    if (!text) throw new Error('provider_empty_response');
    return {
      text,
      usage: {
        inputTokens: numberOrNull(data?.usage?.input_tokens),
        outputTokens: numberOrNull(data?.usage?.output_tokens),
      },
    };
  }

  // Universal OpenAI-compatible adapter: supports gateways and self-hosted
  // inference endpoints without coupling educational logic to a vendor.
  if (!config.baseUrl) throw new Error('provider_base_url_missing');
  const data = await postJson(
    openAICompatibleUrl(config.baseUrl),
    { Authorization: `Bearer ${config.apiKey}` },
    {
      model: config.model,
      messages: buildOpenAiMessages(input.systemInstruction, input.prompt, input.images),
      temperature: input.temperature,
      max_tokens: input.maxOutputTokens,
    },
    input.timeoutMs,
  );
  return normalizeChatCompletion(data);
}

/**
 * Streams real incremental token deltas via SSE (`stream: true`) across all 4 native
 * providers (Gemini, DeepSeek, OpenAI, Anthropic) plus custom OpenAI-compatible endpoints.
 */
export async function invokeProviderStream(
  provider: AIProviderName,
  config: AIProviderConfig,
  input: ProviderStreamRequest,
): Promise<ProviderResponse> {
  if (provider === 'mock') {
    const res = await invokeProvider('mock', config, input);
    input.onChunk?.(res.text, res.text);
    return res;
  }
  if (!config.apiKey || !config.model) throw new Error('provider_not_configured');

  if (provider === 'gemini') {
    const { GoogleGenAI } = await import('@google/genai');
    const ai = new GoogleGenAI({
      apiKey: config.apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    const contents: any =
      input.images && input.images.length > 0
        ? [
            {
              role: 'user',
              parts: [
                { text: input.prompt },
                ...input.images.map((img) => ({ inlineData: img })),
              ],
            },
          ]
        : input.prompt;
    const streamResponse = await ai.models.generateContentStream({
      model: config.model,
      contents,
      config: {
        systemInstruction: input.systemInstruction,
        temperature: input.temperature,
        maxOutputTokens: input.maxOutputTokens,
        abortSignal: AbortSignal.timeout(input.timeoutMs),
      },
    });

    let accumulated = '';
    for await (const chunk of streamResponse) {
      const delta = typeof chunk?.text === 'string' ? chunk.text : '';
      if (delta) {
        accumulated += delta;
        input.onChunk?.(delta, accumulated);
      }
    }
    const text = accumulated.trim();
    if (!text) throw new Error('provider_empty_response');
    return {
      text,
      usage: { inputTokens: null, outputTokens: null },
    };
  }

  if (provider === 'deepseek') {
    const endpoint = openAICompatibleUrl(config.baseUrl || 'https://api.deepseek.com');
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        messages: buildOpenAiMessages(input.systemInstruction, input.prompt),
        temperature: input.temperature,
        max_tokens: input.maxOutputTokens,
        stream: true,
        stream_options: { include_usage: true },
      }),
      signal: AbortSignal.timeout(input.timeoutMs),
    });
    return consumeOpenAiCompatibleSse(response, input.onChunk);
  }

  if (provider === 'openai') {
    const endpoint = openAICompatibleUrl(config.baseUrl || 'https://api.openai.com/v1');
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        messages: buildOpenAiMessages(input.systemInstruction, input.prompt, input.images),
        temperature: input.temperature,
        max_tokens: input.maxOutputTokens,
        stream: true,
        stream_options: { include_usage: true },
      }),
      signal: AbortSignal.timeout(input.timeoutMs),
    });
    return consumeOpenAiCompatibleSse(response, input.onChunk);
  }

  if (provider === 'anthropic') {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: config.model,
        system: input.systemInstruction,
        messages: buildAnthropicMessages(input.prompt, input.images),
        temperature: input.temperature,
        max_tokens: input.maxOutputTokens,
        stream: true,
      }),
      signal: AbortSignal.timeout(input.timeoutMs),
    });
    return consumeAnthropicSse(response, input.onChunk);
  }

  if (!config.baseUrl) throw new Error('provider_base_url_missing');
  const response = await fetch(openAICompatibleUrl(config.baseUrl), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      messages: buildOpenAiMessages(input.systemInstruction, input.prompt, input.images),
      temperature: input.temperature,
      max_tokens: input.maxOutputTokens,
      stream: true,
    }),
    signal: AbortSignal.timeout(input.timeoutMs),
  });
  return consumeOpenAiCompatibleSse(response, input.onChunk);
}

export const AI_PROVIDER_NAMES: AIProviderName[] = ['gemini', 'deepseek', 'openai', 'anthropic', 'mock'];
