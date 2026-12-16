// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  compactAttachmentForStorage,
  isSupportedDocumentFile,
  isSupportedImageFile,
  MAX_ASSISTANT_DOCUMENTS,
  MAX_ASSISTANT_IMAGES,
  MAX_ASSISTANT_TOTAL_ATTACHMENTS,
  processDocumentAttachment,
  type AssistantAttachmentPayload,
} from './assistantAttachments';

function buildMinimalUncompressedZipWithEntry(entryName: string, contentText: string): Uint8Array {
  const nameBytes = new TextEncoder().encode(entryName);
  const dataBytes = new TextEncoder().encode(contentText);
  const header = new Uint8Array(30 + nameBytes.length + dataBytes.length);
  const view = new DataView(header.buffer);
  view.setUint32(0, 0x04034b50, true); // local file header signature
  view.setUint16(8, 0, true); // stored (uncompressed)
  view.setUint32(18, dataBytes.length, true);
  view.setUint32(22, dataBytes.length, true);
  view.setUint16(26, nameBytes.length, true);
  view.setUint16(28, 0, true);
  header.set(nameBytes, 30);
  header.set(dataBytes, 30 + nameBytes.length);
  return header;
}

describe('Stage A1 — ChatGPT-Style Canvas, Precision Paste/Edit Input & Multi-File Attachments', () => {
  it('supports uploading >= 3 photos and multiple study documents with safe format checks', () => {
    expect(MAX_ASSISTANT_IMAGES).toBeGreaterThanOrEqual(3);
    expect(MAX_ASSISTANT_DOCUMENTS).toBeGreaterThanOrEqual(3);
    expect(MAX_ASSISTANT_TOTAL_ATTACHMENTS).toBeGreaterThanOrEqual(5);

    expect(isSupportedImageFile(new File(['a'], 'notes.jpg', { type: 'image/jpeg' }))).toBe(true);
    expect(isSupportedImageFile(new File(['a'], 'diagram.png', { type: 'image/png' }))).toBe(true);
    expect(isSupportedImageFile(new File(['a'], 'page.webp', { type: 'image/webp' }))).toBe(true);
    expect(isSupportedImageFile(new File(['a'], 'vector.svg', { type: 'image/svg+xml' }))).toBe(false);

    expect(isSupportedDocumentFile(new File(['a'], 'past.pdf', { type: 'application/pdf' }))).toBe(true);
    expect(isSupportedDocumentFile(new File(['a'], 'essay.docx', { type: '' }))).toBe(true);
    expect(isSupportedDocumentFile(new File(['a'], 'notes.txt', { type: 'text/plain' }))).toBe(true);
    expect(isSupportedDocumentFile(new File(['a'], 'malware.exe', { type: 'application/octet-stream' }))).toBe(false);
  });

  it('extracts text from .txt and .docx files cleanly and compacts oversized images for storage', async () => {
    const txtFile = new File(['Integrate x^2 dx cleanly from 0 to 3.'], 'calculus.txt', {
      type: 'text/plain',
    });
    const parsedTxt = await processDocumentAttachment(txtFile);
    expect(parsedTxt.kind).toBe('document');
    expect(parsedTxt.extractedText).toContain('Integrate x^2 dx');

    const docxXml =
      '<w:document><w:body><w:p><w:r><w:t>JAMB Physics Assignment</w:t></w:r></w:p><w:p><w:r><w:t>Find acceleration due to gravity.</w:t></w:r></w:p></w:body></w:document>';
    const docxZip = buildMinimalUncompressedZipWithEntry('word/document.xml', docxXml);
    const docxFile = new File([docxZip.buffer as ArrayBuffer], 'homework.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    const parsedDocx = await processDocumentAttachment(docxFile);
    expect(parsedDocx.kind).toBe('document');
    expect(parsedDocx.extractedText).toContain('JAMB Physics Assignment');
    expect(parsedDocx.extractedText).toContain('Find acceleration due to gravity.');

    const oversizedImg: AssistantAttachmentPayload = {
      id: 'img-1',
      kind: 'image',
      name: 'board.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 300_000,
      dataUrl: 'data:image/jpeg;base64,' + 'A'.repeat(250_000),
      thumbnailDataUrl: 'data:image/jpeg;base64,SMALLTHUMB',
    };
    const compacted = compactAttachmentForStorage(oversizedImg);
    expect(compacted.dataUrl).toBeUndefined();
    expect(compacted.thumbnailDataUrl).toBe('data:image/jpeg;base64,SMALLTHUMB');
  });

  it('renders Screen23 as a full-width ChatGPT-style canvas without inner card borders on AI replies', () => {
    const screen23 = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/Screen23SabiAssistantWonderland.tsx'),
      'utf8'
    );

    expect(screen23).toContain('max-w-[860px]');
    expect(screen23).toContain('bg-[#FFFDF5]');
    expect(screen23).toContain('data-testid="assistant-reply-action-bar"');
    expect(screen23).toContain('data-testid="assistant-regenerate-btn"');

    // AI reply must no longer be boxed inside the cramped max-w-[86%] card
    expect(screen23).not.toContain('max-w-[96%] sm:max-w-[86%]');
    expect(screen23).not.toContain('rounded-[22px] rounded-bl-[6px] bg-white border border-[#EDE3FC]');

    // Composer supports 12,000-char paste/edit, 220px growth, multi-photo/doc upload & SABI Auto chip
    expect(screen23).toContain('maxLength={12000}');
    expect(screen23).toContain('max-h-[220px]');
    expect(screen23).toContain('onPaste={handleComposerPaste}');
    expect(screen23).toContain('sabi-composer-textarea');
    expect(screen23).toContain('data-testid="assistant-attach-btn"');
    expect(screen23).toContain('data-testid="assistant-attach-menu"');
    expect(screen23).toContain('data-testid="assistant-attachment-preview-strip"');
    expect(screen23).toContain('data-testid="assistant-model-pill"');
    expect(screen23).toContain('data-testid="assistant-photo-file-input"');
    expect(screen23).toContain('data-testid="assistant-camera-file-input"');
    expect(screen23).toContain('data-testid="assistant-doc-file-input"');
  });

  it('wires 10mb chat body cap, Zod multimodal attachments, Gemini inlineData & selectable CSS', () => {
    const root = process.cwd();
    const serverTs = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
    const routesTs = fs.readFileSync(path.join(root, 'server/ai/routes.ts'), 'utf8');
    const geminiTs = fs.readFileSync(path.join(root, 'server/ai/geminiClient.ts'), 'utf8');
    const indexCss = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');

    expect(serverTs).toContain("app.use('/api/ai/chat', express.json({ limit: '10mb' }))");
    expect(routesTs).toContain('chatAttachmentSchema');
    expect(routesTs).toContain('.max(16000)');
    expect(geminiTs).toContain('MultiProviderAttachmentPart');
    expect(geminiTs).toContain('inlineData');
    expect(indexCss).toContain('.sabi-composer-textarea');
    expect(indexCss).toContain('user-select: text');
  });
});
