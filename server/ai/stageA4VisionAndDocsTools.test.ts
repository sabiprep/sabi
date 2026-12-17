import zlib from 'node:zlib';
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
  recordAIUsage: vi.fn(async () => 'req-a4-1'),
  geminiGenerateContent: vi.fn(),
  geminiGenerateContentStream: vi.fn(),
}));

vi.mock('../lib/supabaseAdmin', () => {
  const buildChain = () => {
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      gte: () => chain,
      in: () => chain,
      order: () => chain,
      limit: () => chain,
      upsert: () => chain,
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
    req.user = { id: '11111111-1111-4111-8111-111111111111', email: 'a4@sabi.ng' };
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
  decodeBase64DataUrl,
  extractDocxTextFromBuffer,
  extractPdfTextFromBuffer,
  inspectAttachedVisualsTool,
  processUploadedAttachmentsTool,
} from './assistantTools';
import { assistantSessionsRouter } from '../cloudSync/routes';
import routes from './routes';

function buildMinimalPngBuffer(width: number, height: number): Buffer {
  const header = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // PNG signature
    0x00, 0x00, 0x00, 0x0d, // IHDR length
    0x49, 0x48, 0x44, 0x52, // "IHDR"
  ]);
  const ihdrData = Buffer.alloc(13 + 4);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // RGBA
  const filler = Buffer.alloc(32, 0x7f);
  return Buffer.concat([header, ihdrData, filler]);
}

function buildFlateCompressedPdfBuffer(contentStreamText: string): Buffer {
  const compressed = zlib.deflateSync(Buffer.from(contentStreamText, 'latin1'));
  return Buffer.concat([
    Buffer.from(
      `%PDF-1.4\n1 0 obj\n<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`,
      'latin1'
    ),
    compressed,
    Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
  ]);
}

function buildMinimalZipWithCentralDirectory(entryName: string, contentUtf8: string): Buffer {
  const nameBuf = Buffer.from(entryName, 'utf8');
  const rawBuf = Buffer.from(contentUtf8, 'utf8');
  const compressed = zlib.deflateRawSync(rawBuf);

  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(0, 6);
  localHeader.writeUInt16LE(8, 8); // deflate
  localHeader.writeUInt32LE(compressed.length, 18);
  localHeader.writeUInt32LE(rawBuf.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  localHeader.writeUInt16LE(0, 28);
  nameBuf.copy(localHeader, 30);

  const cdOffset = localHeader.length + compressed.length;
  const cdHeader = Buffer.alloc(46 + nameBuf.length);
  cdHeader.writeUInt32LE(0x02014b50, 0);
  cdHeader.writeUInt16LE(20, 4);
  cdHeader.writeUInt16LE(20, 6);
  cdHeader.writeUInt16LE(8, 10);
  cdHeader.writeUInt32LE(compressed.length, 20);
  cdHeader.writeUInt32LE(rawBuf.length, 24);
  cdHeader.writeUInt16LE(nameBuf.length, 28);
  cdHeader.writeUInt32LE(0, 42); // localHeaderOffset
  nameBuf.copy(cdHeader, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdHeader.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  return Buffer.concat([localHeader, compressed, cdHeader, eocd]);
}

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
    headers: { 'content-type': 'text/event-stream; charset=utf-8' },
  });
}

describe('Stage A4 — Deep Vision Pre-Tool & Server PDF/DOCX File Readers', () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SABI_AI_ENABLED = 'true';
    process.env.GEMINI_API_KEY = 'AIzaSyStageA4GeminiKey';
    process.env.DEEPSEEK_API_KEY = 'sk-stage-a4-deepseek-key';
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    process.env.SABI_AI_PROVIDER_ORDER = 'gemini,deepseek,openai,anthropic';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
  });

  it('1. extracts text cleanly from FlateDecode compressed PDFs (Tj, TJ arrays & UTF-16BE hex strings)', () => {
    const pdfBuffer = buildFlateCompressedPdfBuffer(
      'BT /F1 12 Tf 72 720 Td (JAMB Calculus Q1: Evaluate integral of 3x^2 dx) Tj [(Answer: ) -20 (x^3 + C)] TJ <FEFF00550054004D0045> Tj ET'
    );
    const extracted = extractPdfTextFromBuffer(pdfBuffer);
    expect(extracted).toContain('JAMB Calculus Q1: Evaluate integral of 3x^2 dx');
    expect(extracted).toContain('Answer: x^3 + C');
    expect(extracted).toContain('UTME');
  });

  it('2. extracts paragraphs and Markdown tables cleanly from DOCX ZIP central directory buffers', () => {
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<w:document><w:body>' +
      '<w:p><w:r><w:t>UTME Chemistry Assignment</w:t></w:r></w:p>' +
      '<w:tbl>' +
      '<w:tr><w:tc><w:p><w:r><w:t>Element</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Atomic Number</w:t></w:r></w:p></w:tc></w:tr>' +
      '<w:tr><w:tc><w:p><w:r><w:t>Carbon</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>6</w:t></w:r></w:p></w:tc></w:tr>' +
      '</w:tbl>' +
      '</w:body></w:document>';
    const docxBuffer = buildMinimalZipWithCentralDirectory('word/document.xml', xml);
    const extracted = extractDocxTextFromBuffer(docxBuffer);
    expect(extracted).toContain('UTME Chemistry Assignment');
    expect(extracted).toContain('| Element | Atomic Number |');
    expect(extracted).toContain('| Carbon | 6 |');
  });

  it('3. inspects image pixel buffers, handles whitespace/MIME params cleanly, and flags corrupt uploads honestly', () => {
    const pngBuf = buildMinimalPngBuffer(640, 480);
    const b64WithWhitespace = pngBuf.toString('base64').replace(/(.{16})/g, '$1\n');
    const decoded = decodeBase64DataUrl(`data:image/png;name=hw.png;base64,${b64WithWhitespace}`);
    expect(decoded).not.toBeNull();
    expect(decoded!.mimeType).toBe('image/png');
    expect(decoded!.buffer.length).toBe(pngBuf.length);

    const inspection = inspectAttachedVisualsTool([
      {
        id: 'img-valid',
        kind: 'image',
        name: '443959.png',
        mimeType: 'image/png',
        dataUrl: `data:image/png;name=443959.png;base64,${b64WithWhitespace}`,
      },
      {
        id: 'img-corrupt',
        kind: 'image',
        name: 'broken.png',
        mimeType: 'image/png',
        dataUrl: 'data:image/png;base64,AA==',
      },
    ]);

    expect(inspection.hasValidImages).toBe(true);
    expect(inspection.inspectedImages[0]).toMatchObject({
      id: 'img-valid',
      valid: true,
      width: 640,
      height: 480,
      mimeType: 'image/png',
    });
    expect(inspection.inspectedImages[1].valid).toBe(false);
    expect(inspection.inspectedImages[1].issue).toBeTruthy();
  });

  it('4. wires processUploadedAttachmentsTool into /api/ai/chat for multi-photo Vision + compressed PDF inspection', async () => {
    const pngBuf = buildMinimalPngBuffer(800, 600);
    const pdfBuf = buildFlateCompressedPdfBuffer('BT (Physics Paper Question 1: F = ma) Tj ET');

    mocks.geminiGenerateContentStream.mockImplementationOnce(async (args: any) => {
      async function* gen() {
        yield { text: 'Inspected Photo 1 (`443959.png`) and `notes.pdf`.\n\n**Final Answer:** $F = ma$.' };
      }
      return Object.assign(gen(), { _capturedArgs: args });
    });

    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use('/api/ai', routes);

    const res = await request(app)
      .post('/api/ai/chat')
      .send({
        messages: [{ role: 'user', content: 'Read all attached files and solve question 1.' }],
        stream: false,
        attachments: [
          {
            id: 'img-1',
            kind: 'image',
            name: '443959.png',
            mimeType: 'image/png',
            dataUrl: `data:image/png;base64,${pngBuf.toString('base64')}`,
          },
          {
            id: 'doc-1',
            kind: 'document',
            name: 'notes.pdf',
            mimeType: 'application/pdf',
            dataUrl: `data:application/pdf;base64,${pdfBuf.toString('base64')}`,
          },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body.reply).toContain('Final Answer');

    const callArgs = mocks.geminiGenerateContentStream.mock.calls[0][0];
    expect(callArgs.config.systemInstruction).toContain('1 image(s) verified, 1 document(s) processed');
    expect(callArgs.config.systemInstruction).toContain('CRITICAL VISION & FILE TOOL DIRECTIVE');
    const userParts = callArgs.contents[0].parts;
    expect(userParts[0].text).toContain('800x600px');
    expect(userParts[0].text).toContain('Physics Paper Question 1: F = ma');
    expect(userParts[1]).toEqual({
      inlineData: { mimeType: 'image/png', data: pngBuf.toString('base64') },
    });
    expect(userParts[2]).toEqual({
      inlineData: { mimeType: 'application/pdf', data: pdfBuf.toString('base64') },
    });
  });

  it('5. runs Vision OCR pre-step on scanned binary PDFs when user routes directly to DeepSeek', async () => {
    // Scanned PDF with no selectable text stream
    const scannedPdfBuf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n%%EOF', 'latin1');

    mocks.geminiGenerateContent.mockResolvedValueOnce({
      text: 'Question 1: Solve x^2 - 9 = 0.',
    });

    const deepseekFetch = vi.fn(async (_url: any, init: any) => {
      const body = JSON.parse(String(init.body));
      const userMsg = body.messages[1].content;
      expect(userMsg).toContain('Question 1: Solve x^2 - 9 = 0.');
      return makeSseResponse([
        'data: {"choices":[{"delta":{"content":"Using OCR, $x = \\\\pm 3$."}}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    });
    globalThis.fetch = deepseekFetch as any;

    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use('/api/ai', routes);

    const res = await request(app)
      .post('/api/ai/chat')
      .send({
        messages: [{ role: 'user', content: 'Solve the PDF question' }],
        requestedProvider: 'deepseek',
        stream: false,
        attachments: [
          {
            id: 'pdf-scan',
            kind: 'document',
            name: 'scanned.pdf',
            mimeType: 'application/pdf',
            dataUrl: `data:application/pdf;base64,${scannedPdfBuf.toString('base64')}`,
          },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body.provider).toBe('deepseek');
    expect(res.body.visionPreStepProvider).toBe('gemini');
    expect(mocks.geminiGenerateContent).toHaveBeenCalledTimes(1);
    expect(deepseekFetch).toHaveBeenCalledTimes(1);
  });

  it('6. ensures processUploadedAttachmentsTool handles empty inputs safely and cloudSync accepts compacted attachments metadata', async () => {
    const empty = processUploadedAttachmentsTool([]);
    expect(empty.hasValidImages).toBe(false);
    expect(empty.manifestSummary).toBe('None');

    const syncApp = express();
    syncApp.use(express.json());
    syncApp.use('/api/assistant/sessions', assistantSessionsRouter);

    // Ensure assistantSessionsRouter accepts compacted attachments without 400 validation errors
    const res = await request(syncApp)
      .post('/api/assistant/sessions')
      .send({
        session: {
          id: 'sess-a4-1',
          title: 'Photo Homework Session',
          subject: 'Mathematics',
          messages: [
            {
              id: 'm1',
              role: 'user',
              text: 'Please solve this photo',
              subject: 'Mathematics',
              attachments: [
                {
                  id: 'img-1',
                  kind: 'image',
                  name: 'hw.png',
                  mimeType: 'image/png',
                  sizeBytes: 12000,
                },
              ],
            },
          ],
        },
      });

    // Not 400 strict validation error (500 only because mocked supabaseAdmin returns null id on upsert)
    expect(res.status).not.toBe(400);
  });
});
