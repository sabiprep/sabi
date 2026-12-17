import { GoogleGenAI, type Schema } from '@google/genai';
import { minimizeExternalPayload } from './controlPlane';
import { invokeProvider, invokeProviderStream, type ProviderImagePart } from './providers';
import type { AIProviderConfig } from './types';

/**
 * Shared Server-Side Multi-Provider AI Client (Gemini + DeepSeek + OpenAI + Anthropic)
 *
 * - Strictly server-side / CLI only (never imported in browser bundles).
 * - Simultaneously supports `GEMINI_API_KEY`, `DEEPSEEK_API_KEY`, `OPENAI_API_KEY`, and `ANTHROPIC_API_KEY`.
 * - Automatically fails over across all configured providers in `SABI_AI_PROVIDER_ORDER`
 *   (default: `gemini,deepseek,openai,anthropic`).
 * - Provides both `generateStructuredJson<T>` (for Tutor Hints, Diagnosis, Study Plans,
 *   Live Drills, and Content Studio) and `generateMultiProviderText` (for Sabi Assistant Chat & Explanations).
 */

export const DEFAULT_STUDIO_GEMINI_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-chat';
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
export const DEFAULT_ANTHROPIC_MODEL = 'claude-3-5-haiku-latest';

export type StudioProviderName = 'gemini' | 'deepseek' | 'openai' | 'anthropic';
export type RequestedAiProvider = 'auto' | StudioProviderName;

export interface AiCapabilities {
  vision: boolean;
  search: boolean;
  streaming: boolean;
  reasoning: boolean;
}

export interface PublicAiModelDescriptor {
  id: string;
  provider: StudioProviderName;
  model: string;
  label: string;
  tagline: string;
  configured: boolean;
  isDefault: boolean;
  capabilities: AiCapabilities;
  supportsAutoVisionOcr: boolean;
}

export interface PublicAiModelsRegistry {
  autoRecommended: {
    id: 'auto';
    provider: 'auto';
    label: string;
    tagline: string;
    activeDefaultProvider: StudioProviderName | null;
    activeDefaultModel: string | null;
  };
  models: PublicAiModelDescriptor[];
  configuredCount: number;
}

let cachedClient: GoogleGenAI | null = null;
let cachedKeyFingerprint = '';

export function getStudioGeminiModel(): string {
  const configured = process.env.SABI_GEMINI_MODEL?.trim();
  if (configured && !/^gemini-(1\.5|2\.0|pro)/i.test(configured)) {
    return configured;
  }
  if (process.env.GEMINI_API_KEY?.trim()) {
    return DEFAULT_STUDIO_GEMINI_MODEL;
  }
  const activeProviders = getConfiguredStudioProviders();
  if (activeProviders.length > 0) {
    return activeProviders[0].model;
  }
  return DEFAULT_STUDIO_GEMINI_MODEL;
}

export function getConfiguredStudioProviders(): Array<{
  provider: StudioProviderName;
  apiKey: string;
  model: string;
  baseUrl: string | null;
}> {
  const rawOrder = process.env.SABI_AI_PROVIDER_ORDER || 'gemini,deepseek,openai,anthropic';
  const order = rawOrder
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter((p): p is StudioProviderName =>
      p === 'gemini' || p === 'deepseek' || p === 'openai' || p === 'anthropic'
    );
  const uniqueOrder: StudioProviderName[] = Array.from(
    new Set([...order, 'gemini', 'deepseek', 'openai', 'anthropic'])
  );

  const list: Array<{
    provider: StudioProviderName;
    apiKey: string;
    model: string;
    baseUrl: string | null;
  }> = [];

  for (const name of uniqueOrder) {
    if (name === 'gemini') {
      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (apiKey) {
        const configured = process.env.SABI_GEMINI_MODEL?.trim();
        const model =
          configured && !/^gemini-(1\.5|2\.0|pro)/i.test(configured)
            ? configured
            : DEFAULT_STUDIO_GEMINI_MODEL;
        list.push({ provider: 'gemini', apiKey, model, baseUrl: null });
      }
    } else if (name === 'deepseek') {
      const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
      if (apiKey) {
        const model = process.env.SABI_DEEPSEEK_MODEL?.trim() || DEFAULT_DEEPSEEK_MODEL;
        const baseUrl =
          process.env.SABI_DEEPSEEK_BASE_URL?.trim().replace(/\/+$/, '') ||
          'https://api.deepseek.com';
        list.push({ provider: 'deepseek', apiKey, model, baseUrl });
      }
    } else if (name === 'openai') {
      const apiKey = process.env.OPENAI_API_KEY?.trim();
      if (apiKey) {
        const model = process.env.SABI_OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
        const baseUrl = process.env.SABI_OPENAI_BASE_URL?.trim().replace(/\/+$/, '') || null;
        list.push({ provider: 'openai', apiKey, model, baseUrl });
      }
    } else if (name === 'anthropic') {
      const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
      if (apiKey) {
        const model = process.env.SABI_ANTHROPIC_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL;
        list.push({ provider: 'anthropic', apiKey, model, baseUrl: null });
      }
    }
  }

  return list;
}

export function providerSupportsVision(provider: StudioProviderName, model: string): boolean {
  const m = String(model || '').toLowerCase();
  if (provider === 'gemini') return true;
  if (provider === 'openai') {
    if (m.includes('gpt-3.5') || m.includes('o1-mini')) return false;
    return true;
  }
  if (provider === 'anthropic') {
    return m.includes('claude-3') || m.includes('claude-4') || m.includes('sonnet') || m.includes('opus') || m.includes('haiku');
  }
  if (provider === 'deepseek') {
    return m.includes('vl') || m.includes('vision');
  }
  return false;
}

export function formatPublicModelLabel(provider: StudioProviderName, model: string): string {
  const m = String(model || '').trim();
  if (provider === 'gemini') {
    if (/gemini-4-hydrogen/i.test(m)) return 'Gemini 4';
    return m.replace(/^models\//i, '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
  if (provider === 'deepseek') {
    if (/deepseek-reasoner/i.test(m)) return 'DeepSeek R1';
    if (/deepseek-chat/i.test(m)) return 'DeepSeek V3';
    return `DeepSeek (${m})`;
  }
  if (provider === 'openai') {
    if (/^gpt-4o-mini$/i.test(m)) return 'GPT-4o Mini';
    if (/^gpt-4o$/i.test(m)) return 'GPT-4o';
    return m.toUpperCase().startsWith('GPT') ? m : `OpenAI ${m}`;
  }
  if (provider === 'anthropic') {
    if (/claude-3-5-haiku/i.test(m)) return 'Claude 3.5 Haiku';
    if (/claude-3-5-sonnet/i.test(m)) return 'Claude 3.5 Sonnet';
    if (/claude-3-7-sonnet/i.test(m)) return 'Claude 3.7 Sonnet';
    return `Claude (${m})`;
  }
  return m;
}

function getProviderTagline(provider: StudioProviderName, model: string): string {
  if (provider === 'gemini') return 'Live Google Search, vision & UTME syllabus reasoning';
  if (provider === 'deepseek') {
    return /reasoner/i.test(model)
      ? 'Deep step-by-step math & science derivations'
      : 'Fast math, coding & concise syllabus logic (auto-OCR for photos)';
  }
  if (provider === 'openai') return 'Multimodal problem solving & structured explanations';
  if (provider === 'anthropic') return 'Careful essays, comprehension & science analysis';
  return 'Configured AI study model';
}

function sanitizeRequestedModelForProvider(
  provider: StudioProviderName,
  requestedModel: string | undefined,
  defaultModel: string
): string {
  const candidate = String(requestedModel || '').trim();
  if (!candidate || candidate.length > 120) return defaultModel;
  if (provider === 'gemini' && /^gemini-(1\.5|2\.0|pro)/i.test(candidate)) {
    return defaultModel;
  }
  if (provider === 'gemini' && /^gemini-/i.test(candidate)) return candidate;
  if (provider === 'deepseek' && /^deepseek/i.test(candidate)) return candidate;
  if (provider === 'openai' && /^(gpt-|o1|o3|o4|chatgpt)/i.test(candidate)) return candidate;
  if (provider === 'anthropic' && /^claude/i.test(candidate)) return candidate;
  return defaultModel;
}

/**
 * Returns zero-secret public descriptors of `SABI Auto` and all 4 native providers
 * ordered according to `SABI_AI_PROVIDER_ORDER`.
 */
export function getPublicAiModelsRegistry(): PublicAiModelsRegistry {
  const configuredList = getConfiguredStudioProviders();
  const configuredMap = new Map(configuredList.map((entry) => [entry.provider, entry]));

  const rawOrder = process.env.SABI_AI_PROVIDER_ORDER || 'gemini,deepseek,openai,anthropic';
  const order = rawOrder
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter((p): p is StudioProviderName =>
      p === 'gemini' || p === 'deepseek' || p === 'openai' || p === 'anthropic'
    );
  const uniqueOrder: StudioProviderName[] = Array.from(
    new Set([...order, 'gemini', 'deepseek', 'openai', 'anthropic'])
  );

  const defaultModels: Record<StudioProviderName, string> = {
    gemini: (() => {
      const configured = process.env.SABI_GEMINI_MODEL?.trim();
      return configured && !/^gemini-(1\.5|2\.0|pro)/i.test(configured)
        ? configured
        : DEFAULT_STUDIO_GEMINI_MODEL;
    })(),
    deepseek: process.env.SABI_DEEPSEEK_MODEL?.trim() || DEFAULT_DEEPSEEK_MODEL,
    openai: process.env.SABI_OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
    anthropic: process.env.SABI_ANTHROPIC_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL,
  };

  const hasAnyVisionProvider = configuredList.some((c) =>
    providerSupportsVision(c.provider, c.model)
  );
  const defaultConfigured = configuredList[0] || null;

  const models: PublicAiModelDescriptor[] = uniqueOrder.map((provider) => {
    const active = configuredMap.get(provider);
    const model = active?.model || defaultModels[provider];
    const vision = providerSupportsVision(provider, model);
    const search = provider === 'gemini';
    const reasoning =
      provider === 'gemini' ||
      /reasoner|o1|o3|o4|sonnet|gpt-4o/i.test(model) ||
      provider === 'deepseek';
    return {
      id: `${provider}:${model}`,
      provider,
      model,
      label: formatPublicModelLabel(provider, model),
      tagline: getProviderTagline(provider, model),
      configured: Boolean(active),
      isDefault: defaultConfigured?.provider === provider,
      capabilities: {
        vision,
        search,
        streaming: true,
        reasoning,
      },
      supportsAutoVisionOcr: !vision && hasAnyVisionProvider,
    };
  });

  return {
    autoRecommended: {
      id: 'auto',
      provider: 'auto',
      label: 'SABI Auto',
      tagline: 'Smart UTME routing with Vision, Search & instant failover',
      activeDefaultProvider: defaultConfigured?.provider ?? null,
      activeDefaultModel: defaultConfigured?.model ?? null,
    },
    models,
    configuredCount: configuredList.length,
  };
}

export function isGeminiStudioConfigured(): boolean {
  return getConfiguredStudioProviders().length > 0;
}

export function getStudioGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Set GEMINI_API_KEY (or DEEPSEEK_API_KEY / OPENAI_API_KEY) in your server environment.'
    );
  }
  const fingerprint = `${apiKey.length}:${apiKey.slice(0, 4)}:${apiKey.slice(-4)}`;
  if (!cachedClient || cachedKeyFingerprint !== fingerprint) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedKeyFingerprint = fingerprint;
  }
  return cachedClient;
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /\b(429|500|502|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE|DEADLINE_EXCEEDED|ECONNRESET|ETIMEDOUT)\b/i.test(
    msg
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface StructuredGeminiRequest {
  systemInstruction: string;
  prompt: string;
  responseSchema: Schema;
  model?: string;
  maxRetries?: number;
}

function extractCleanedJsonString(rawText: string): string {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return cleaned.slice(firstBrace, lastBrace + 1);
  }
  return cleaned;
}

function buildSchemaPromptAppendix(schema: Schema): string {
  const props = (schema as any)?.properties || {};
  const required: string[] = Array.isArray((schema as any)?.required)
    ? (schema as any).required
    : Object.keys(props);
  const fieldLines = Object.entries(props).map(([key, spec]: [string, any]) => {
    const typeName = String(spec?.type || 'STRING').toLowerCase();
    const desc = spec?.description ? ` (${spec.description})` : '';
    return `  "${key}": <${typeName}>${desc}`;
  });
  return [
    '',
    'CRITICAL OUTPUT FORMAT REQUIREMENT:',
    'Respond ONLY with a single valid JSON object (no markdown fences, no commentary outside JSON) containing these fields:',
    '{',
    ...fieldLines,
    '}',
    `Required keys: ${required.join(', ')}`,
  ].join('\n');
}

/**
 * Calls the configured AI providers in priority order (`gemini`, `deepseek`, `openai`, `anthropic`)
 * to produce a schema-validated JSON object, automatically failing over to the next configured
 * provider if one hits rate limits or upstream errors.
 */
export async function generateStructuredJson<T>(
  request: StructuredGeminiRequest
): Promise<{ data: T; model: string; provider?: StudioProviderName }> {
  const providers = getConfiguredStudioProviders();
  if (providers.length === 0) {
    throw new Error(
      'No AI provider API key is configured. Set GEMINI_API_KEY or DEEPSEEK_API_KEY in your server environment.'
    );
  }

  const maxRetries = Math.max(0, Math.min(3, request.maxRetries ?? 1));
  const safeSystemInstruction = minimizeExternalPayload(request.systemInstruction);
  const safePrompt = minimizeExternalPayload(request.prompt);
  let lastError: unknown = null;

  for (const active of providers) {
    if (active.provider === 'gemini') {
      const ai = getStudioGeminiClient();
      const model = request.model || active.model;

      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: safePrompt,
            config: {
              systemInstruction: safeSystemInstruction,
              responseMimeType: 'application/json',
              responseSchema: request.responseSchema,
            },
          });

          const rawText = (response.text ?? '').trim();
          if (!rawText) {
            throw new Error('Gemini returned an empty structured response.');
          }

          const parsed = JSON.parse(extractCleanedJsonString(rawText)) as T;
          return { data: parsed, model, provider: 'gemini' };
        } catch (err) {
          lastError = err;
          if (attempt < maxRetries && isTransientError(err)) {
            const delayMs = 600 * Math.pow(2, attempt) + Math.floor(Math.random() * 200);
            await sleep(delayMs);
            continue;
          }
          break;
        }
      }
      continue;
    }

    // DeepSeek / OpenAI / Anthropic structured JSON path via central provider adapter
    const providerCfg: AIProviderConfig = {
      name: active.provider,
      apiKey: active.apiKey,
      model: active.model,
      baseUrl: active.baseUrl,
      configured: true,
    };
    const jsonSystemInstruction = `${safeSystemInstruction}\nAlways output valid JSON only.`;
    const jsonPrompt = `${safePrompt}\n${buildSchemaPromptAppendix(request.responseSchema)}`;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const res = await invokeProvider(active.provider, providerCfg, {
          systemInstruction: jsonSystemInstruction,
          prompt: jsonPrompt,
          temperature: 0.25,
          maxOutputTokens: 1400,
          timeoutMs: 12000,
        });
        const parsed = JSON.parse(extractCleanedJsonString(res.text)) as T;
        return { data: parsed, model: active.model, provider: active.provider };
      } catch (err) {
        lastError = err;
        if (attempt < maxRetries && isTransientError(err)) {
          const delayMs = 600 * Math.pow(2, attempt) + Math.floor(Math.random() * 200);
          await sleep(delayMs);
          continue;
        }
        break;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Structured multi-provider AI generation failed.');
}

/**
 * Generates plain or markdown/KaTeX text across all configured AI providers
 * (`gemini`, `deepseek`, `openai`, `anthropic`) with automatic failover.
 */
export async function generateMultiProviderText(input: {
  systemInstruction: string;
  prompt: string;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  useGoogleSearch?: boolean;
  requestedProvider?: RequestedAiProvider;
  requestedModel?: string;
}): Promise<{
  text: string;
  provider: StudioProviderName;
  model: string;
  groundingSources: GoogleSearchSource[];
  requestedProvider?: RequestedAiProvider;
  failoverUsed?: boolean;
  visionPreStepProvider?: StudioProviderName;
}> {
  return generateMultiProviderStream({
    ...input,
    timeoutMs: Math.max(25000, input.timeoutMs ?? 28000),
  });
}

export interface GoogleSearchSource {
  title: string;
  url: string;
  domain?: string;
}

const WEB_SEARCH_QUERY_PATTERN =
  /\b(latest|current|recent|today|news|2025|2026|2027|jamb\s+(?:date|registration|portal|syllabus|novel|cut-?off|brochure|policy|reprinting|mock|caps)|waec\s+date|cut-?off\s+mark|lekki\s+headmaster|life\s+changer|search\s+(?:the\s+)?web|look\s+up|verify\s+online|currently|who\s+is\s+the\s+current)\b/i;

export function shouldUseGoogleSearchGrounding(
  queryText: string,
  enableWebSearch?: boolean | 'auto'
): boolean {
  if (enableWebSearch === false) return false;
  if (enableWebSearch === true) return true;
  return WEB_SEARCH_QUERY_PATTERN.test(String(queryText || ''));
}

export function extractGroundingSourcesFromCandidate(candidate: any): GoogleSearchSource[] {
  const chunks = candidate?.groundingMetadata?.groundingChunks;
  const urlMetadata = candidate?.urlContextMetadata?.urlMetadata;
  const seen = new Set<string>();
  const sources: GoogleSearchSource[] = [];

  const pushSource = (rawUri: unknown, rawTitle?: unknown) => {
    const uri = String(rawUri || '').trim();
    if (!/^https?:\/\//i.test(uri) || seen.has(uri) || sources.length >= 6) return;
    seen.add(uri);
    let domain: string | undefined;
    try {
      domain = new URL(uri).hostname.replace(/^www\./i, '');
    } catch {
      domain = undefined;
    }
    const title = String(rawTitle || domain || 'Web Source').trim().slice(0, 140);
    sources.push({
      title,
      url: uri,
      ...(domain ? { domain } : {}),
    });
  };

  if (Array.isArray(chunks)) {
    for (const chunk of chunks) {
      pushSource(chunk?.web?.uri, chunk?.web?.title);
      pushSource(chunk?.retrievedContext?.uri, chunk?.retrievedContext?.title);
    }
  }
  if (Array.isArray(urlMetadata)) {
    for (const meta of urlMetadata) {
      pushSource(meta?.retrievedUrl, meta?.retrievedUrl);
    }
  }
  return sources;
}

/**
 * Streams or generates SABI AI replies across configured providers (`gemini` first with optional
 * `googleSearch` and `urlContext` grounding via `generateContentStream`, failing over to
 * DeepSeek/OpenAI/Anthropic) with a guaranteed >= 25s timeout budget.
 */
export interface MultiProviderAttachmentPart {
  kind: 'image' | 'document';
  name: string;
  mimeType: string;
  dataUrl?: string;
  extractedText?: string;
}

function parseInlineDataPart(
  att: MultiProviderAttachmentPart
): { inlineData: ProviderImagePart } | null {
  const raw = att.dataUrl;
  if (!raw || typeof raw !== 'string') return null;
  const match = raw.trim().match(/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)(?:;[^,;]*)?;base64,([\s\S]+)$/i);
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const data = match[2].replace(/\s+/g, '');
  if (!data || data.length > 4_800_000 || !/^[A-Za-z0-9+/=]+$/.test(data)) return null;
  return { inlineData: { mimeType, data } };
}

async function extractVisualContentWithVisionProvider(
  providers: Array<{
    provider: StudioProviderName;
    apiKey: string;
    model: string;
    baseUrl: string | null;
  }>,
  imageParts: ProviderImagePart[],
  pdfParts: ProviderImagePart[],
  timeoutMs: number
): Promise<{ ocrText: string; provider: StudioProviderName } | null> {
  if (imageParts.length === 0 && pdfParts.length === 0) return null;

  // For PDFs only, Gemini natively reads application/pdf inlineData
  const candidateProviders =
    imageParts.length > 0
      ? providers.filter((p) => providerSupportsVision(p.provider, p.model))
      : providers.filter((p) => p.provider === 'gemini');
  if (candidateProviders.length === 0) return null;

  const ocrInstruction =
    'You are an accurate Vision OCR transcriber for Nigerian UTME/WAEC study photos and documents. Extract every visible question, equation (use standard LaTeX math $...$), diagram label, table row, option A-D, and handwritten note faithfully. Label multiple items as Photo 1, Photo 2, etc. Do not invent illegible text.';
  const ocrPrompt =
    imageParts.length > 0 && pdfParts.length > 0
      ? `Transcribe all text, equations, formulas, diagrams, and answer choices across all ${imageParts.length} attached photo(s) and ${pdfParts.length} PDF file(s).`
      : imageParts.length > 0
      ? `Transcribe all text, equations, formulas, diagrams, and answer choices across all ${imageParts.length} attached photo(s) clearly and faithfully.`
      : 'Read and transcribe all questions, text, equations, tables, and diagrams from the attached PDF document(s).';

  for (const vp of candidateProviders) {
    try {
      const partsForVp =
        vp.provider === 'gemini' ? [...imageParts, ...pdfParts] : imageParts;
      if (partsForVp.length === 0) continue;

      if (vp.provider === 'gemini') {
        const ai = getStudioGeminiClient();
        const res = await ai.models.generateContent({
          model: vp.model,
          contents: [
            {
              role: 'user',
              parts: [
                { text: ocrPrompt },
                ...partsForVp.map((item) => ({ inlineData: item })),
              ],
            },
          ],
          config: {
            systemInstruction: ocrInstruction,
            temperature: 0.1,
            maxOutputTokens: 2200,
            abortSignal: AbortSignal.timeout(Math.min(16000, timeoutMs)),
          },
        });
        const text = String(res.text || '').trim();
        if (text) return { ocrText: text, provider: 'gemini' };
      } else {
        const res = await invokeProvider(
          vp.provider,
          {
            name: vp.provider,
            apiKey: vp.apiKey,
            model: vp.model,
            baseUrl: vp.baseUrl,
            configured: true,
          },
          {
            systemInstruction: ocrInstruction,
            prompt: ocrPrompt,
            temperature: 0.1,
            maxOutputTokens: 2200,
            timeoutMs: Math.min(16000, timeoutMs),
            images: imageParts,
          }
        );
        if (res.text?.trim()) {
          return { ocrText: res.text.trim(), provider: vp.provider };
        }
      }
    } catch {
      continue;
    }
  }
  return null;
}

export async function generateMultiProviderStream(input: {
  systemInstruction: string;
  prompt: string;
  attachments?: MultiProviderAttachmentPart[];
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  useGoogleSearch?: boolean;
  useUrlContext?: boolean;
  requestedProvider?: RequestedAiProvider;
  requestedModel?: string;
  onChunk?: (delta: string, accumulated: string) => void;
}): Promise<{
  text: string;
  provider: StudioProviderName;
  model: string;
  groundingSources: GoogleSearchSource[];
  requestedProvider?: RequestedAiProvider;
  failoverUsed?: boolean;
  visionPreStepProvider?: StudioProviderName;
}> {
  const configuredProviders = getConfiguredStudioProviders();
  if (configuredProviders.length === 0) {
    throw new Error(
      'No AI provider API key is configured. Set GEMINI_API_KEY or DEEPSEEK_API_KEY in your server environment.'
    );
  }

  const safeSystemInstruction = minimizeExternalPayload(input.systemInstruction);
  const safePrompt = minimizeExternalPayload(input.prompt);
  const effectiveTimeoutMs = Math.max(25000, input.timeoutMs ?? 32000);
  const mediaParts = (input.attachments || [])
    .map(parseInlineDataPart)
    .filter((p): p is { inlineData: ProviderImagePart } => p !== null);
  const imageParts: ProviderImagePart[] = mediaParts
    .filter((p) => p.inlineData.mimeType.startsWith('image/'))
    .map((p) => p.inlineData);
  const pdfParts: ProviderImagePart[] = mediaParts
    .filter((p) => p.inlineData.mimeType === 'application/pdf')
    .map((p) => p.inlineData);
  const hasSparseBinaryPdf = (input.attachments || []).some(
    (att) =>
      att.kind === 'document' &&
      att.mimeType === 'application/pdf' &&
      Boolean(att.dataUrl) &&
      (!att.extractedText || att.extractedText.trim().length < 60)
  );

  const requestedProv: RequestedAiProvider =
    input.requestedProvider &&
    (input.requestedProvider === 'auto' ||
      input.requestedProvider === 'gemini' ||
      input.requestedProvider === 'deepseek' ||
      input.requestedProvider === 'openai' ||
      input.requestedProvider === 'anthropic')
      ? input.requestedProvider
      : 'auto';

  let orderedCandidates = [...configuredProviders];
  if (requestedProv !== 'auto') {
    const preferredIdx = orderedCandidates.findIndex((p) => p.provider === requestedProv);
    if (preferredIdx !== -1) {
      const preferred = {
        ...orderedCandidates[preferredIdx],
        model: sanitizeRequestedModelForProvider(
          requestedProv,
          input.requestedModel,
          orderedCandidates[preferredIdx].model
        ),
      };
      orderedCandidates = [
        preferred,
        ...orderedCandidates.filter((p) => p.provider !== requestedProv),
      ];
    }
  }

  const primaryPlannedProvider = orderedCandidates[0]?.provider;
  let cachedVisionOcr: { ocrText: string; provider: StudioProviderName } | null = null;
  let visionOcrAttempted = false;
  let lastError: unknown = null;

  for (const active of orderedCandidates) {
    const isFailover =
      (requestedProv !== 'auto' && active.provider !== requestedProv) ||
      (requestedProv === 'auto' && active.provider !== primaryPlannedProvider);

    let promptForProvider = safePrompt;
    let usedVisionPreStep: StudioProviderName | undefined;

    const needsImageOcr =
      imageParts.length > 0 && !providerSupportsVision(active.provider, active.model);
    const needsPdfOcr =
      pdfParts.length > 0 && hasSparseBinaryPdf && active.provider !== 'gemini';

    // If routing to a text-only model (e.g. DeepSeek) or non-PDF provider on a scanned PDF,
    // transcribe equations/questions via a configured Vision provider first so reasoning works seamlessly.
    if (needsImageOcr || needsPdfOcr) {
      if (!visionOcrAttempted) {
        visionOcrAttempted = true;
        cachedVisionOcr = await extractVisualContentWithVisionProvider(
          configuredProviders,
          needsImageOcr ? imageParts : [],
          needsPdfOcr ? pdfParts : [],
          effectiveTimeoutMs
        );
      }
      if (cachedVisionOcr?.ocrText) {
        const label = needsImageOcr ? 'Attached Image(s)' : 'Attached PDF';
        promptForProvider = `${safePrompt}\n\n[Vision OCR Transcription of ${label} via ${cachedVisionOcr.provider}]:\n${cachedVisionOcr.ocrText}`;
        usedVisionPreStep = cachedVisionOcr.provider;
      } else if (needsImageOcr) {
        // Cannot read image directly without OCR; let a native Vision provider in queue handle it
        continue;
      }
    }

    if (active.provider === 'gemini') {
      try {
        const ai = getStudioGeminiClient();
        const abortSignal = AbortSignal.timeout(effectiveTimeoutMs);
        const tools: Array<Record<string, unknown>> = [];
        if (input.useGoogleSearch) tools.push({ googleSearch: {} });
        if (input.useUrlContext) tools.push({ urlContext: {} });

        const config: Record<string, unknown> = {
          systemInstruction: safeSystemInstruction,
          maxOutputTokens: input.maxOutputTokens ?? 3600,
          abortSignal,
        };
        if (tools.length > 0) {
          config.tools = tools;
        }

        let accumulated = '';
        const sourceMap = new Map<string, GoogleSearchSource>();

        const contents: any =
          mediaParts.length > 0
            ? [
                {
                  role: 'user',
                  parts: [{ text: promptForProvider }, ...mediaParts],
                },
              ]
            : promptForProvider;

        const streamResponse = await ai.models.generateContentStream({
          model: active.model,
          contents,
          config: config as any,
        });

        for await (const chunk of streamResponse) {
          const delta = typeof chunk?.text === 'string' ? chunk.text : '';
          if (delta) {
            accumulated += delta;
            input.onChunk?.(delta, accumulated);
          }
          const chunkSources = extractGroundingSourcesFromCandidate(chunk?.candidates?.[0]);
          for (const src of chunkSources) {
            if (!sourceMap.has(src.url) && sourceMap.size < 6) {
              sourceMap.set(src.url, src);
            }
          }
        }

        if (accumulated.trim()) {
          return {
            text: accumulated.trim(),
            provider: 'gemini',
            model: active.model,
            groundingSources: Array.from(sourceMap.values()),
            requestedProvider: requestedProv,
            failoverUsed: isFailover,
          };
        }
      } catch (err) {
        lastError = err;
        continue;
      }
      continue;
    }

    // Native real SSE streaming for DeepSeek / OpenAI / Anthropic
    try {
      const providerConfig: AIProviderConfig = {
        name: active.provider,
        apiKey: active.apiKey,
        model: active.model,
        baseUrl: active.baseUrl,
        configured: true,
      };
      const res = await invokeProviderStream(active.provider, providerConfig, {
        systemInstruction: safeSystemInstruction,
        prompt: promptForProvider,
        temperature: input.temperature ?? 0.35,
        maxOutputTokens: input.maxOutputTokens ?? 3200,
        timeoutMs: effectiveTimeoutMs,
        images: providerSupportsVision(active.provider, active.model) ? imageParts : undefined,
        onChunk: input.onChunk,
      });
      const cleaned = res.text.trim();
      if (cleaned) {
        return {
          text: cleaned,
          provider: active.provider,
          model: active.model,
          groundingSources: [],
          requestedProvider: requestedProv,
          failoverUsed: isFailover,
          ...(usedVisionPreStep ? { visionPreStepProvider: usedVisionPreStep } : {}),
        };
      }
    } catch (err) {
      lastError = err;
      continue;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('All configured AI providers failed to generate a response.');
}


