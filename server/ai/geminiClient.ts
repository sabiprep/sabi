import { GoogleGenAI, type Schema } from '@google/genai';

/**
 * Shared Server-Side Gemini Client (`@google/genai`)
 *
 * - Strictly server-side / CLI only (never imported in browser bundles).
 * - Uses `process.env.GEMINI_API_KEY` (never hardcoded).
 * - Defaults to `gemini-4-hydrogen` (active Gemini 4 Flash model, fast & reliable
 *   for structured JSON generation and independent STEM verification).
 * - Honors `process.env.SABI_GEMINI_MODEL` when explicitly set to an active model.
 */

export const DEFAULT_STUDIO_GEMINI_MODEL = 'gemini-4-hydrogen';

let cachedClient: GoogleGenAI | null = null;
let cachedKeyFingerprint = '';

export function getStudioGeminiModel(): string {
  const configured = process.env.SABI_GEMINI_MODEL?.trim();
  if (configured && !/^gemini-(1\.5|2\.0|pro)/i.test(configured)) {
    return configured;
  }
  return DEFAULT_STUDIO_GEMINI_MODEL;
}

export function isGeminiStudioConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function getStudioGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Set GEMINI_API_KEY in your server environment (.env locally, Vercel Environment Variables in production, or Settings > Secrets).'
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

/**
 * Calls `ai.models.generateContent` with strict JSON `responseSchema`,
 * exponential backoff retry on transient upstream errors, and safe JSON parsing.
 */
export async function generateStructuredJson<T>(
  request: StructuredGeminiRequest
): Promise<{ data: T; model: string }> {
  const ai = getStudioGeminiClient();
  const model = request.model || getStudioGeminiModel();
  const maxRetries = Math.max(0, Math.min(4, request.maxRetries ?? 2));

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: request.prompt,
        config: {
          systemInstruction: request.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: request.responseSchema,
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('Gemini returned an empty structured response.');
      }

      const cleaned = rawText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      const parsed = JSON.parse(cleaned) as T;
      return { data: parsed, model };
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries && isTransientError(err)) {
        const delayMs = 700 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
        await sleep(delayMs);
        continue;
      }
      break;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Structured Gemini generation failed.');
}
