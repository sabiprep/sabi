// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { AuthProvider } from '../context/AuthContext';
import {
  analyzeImageAlphaAndLuminance,
  budgetAttachmentsForApiRequest,
  compactAttachmentForStorage,
  formatStructuredTextDocument,
  MAX_TOTAL_REQUEST_ATTACHMENTS_CHARS,
  type AssistantAttachmentPayload,
} from './assistantAttachments';
import {
  clearUserAttachmentCache,
  getAttachmentFromLocalCache,
  hydrateAttachmentsFromLocalCache,
  saveAttachmentToLocalCache,
} from './sabiAttachmentCache';
import { setActiveStorageUserId } from './accountStorage';
import { appendMessageToSession, createAssistantSession } from './sabiAssistantStore';
import { Screen23SabiAssistantWonderland } from '../pages/Screen23SabiAssistantWonderland';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe('Stage A4 — Alpha-Luminance Image Fix, Local Attachment Cache & Tap-to-View Viewer Modal', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(async () => {
    localStorage.clear();
    await clearUserAttachmentCache('user-a4-alpha');
    await clearUserAttachmentCache('user-a4-beta');
    container = document.createElement('div');
    document.body.appendChild(container);
    HTMLElement.prototype.scrollIntoView = vi.fn();
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
      root = null;
    }
    container.remove();
    localStorage.clear();
  });

  it('1. chooses deep dark #140B29 background for transparent light-ink PNGs and #FFFFFF for dark-ink images', () => {
    // 100 pixels: 70% transparent, 30% bright white handwriting strokes (RGB ~ 245, alpha 255)
    const lightStrokeRgba = new Uint8ClampedArray(100 * 4);
    for (let i = 0; i < 100; i += 1) {
      const idx = i * 4;
      if (i < 70) {
        lightStrokeRgba[idx] = 0;
        lightStrokeRgba[idx + 1] = 0;
        lightStrokeRgba[idx + 2] = 0;
        lightStrokeRgba[idx + 3] = 0;
      } else {
        lightStrokeRgba[idx] = 248;
        lightStrokeRgba[idx + 1] = 248;
        lightStrokeRgba[idx + 2] = 250;
        lightStrokeRgba[idx + 3] = 255;
      }
    }
    const darkBgAnalysis = analyzeImageAlphaAndLuminance(lightStrokeRgba);
    expect(darkBgAnalysis.hasTransparency).toBe(true);
    expect(darkBgAnalysis.avgOpaqueLuminance).toBeGreaterThanOrEqual(175);
    expect(darkBgAnalysis.recommendedBackground).toBe('#140B29');

    // Transparent dark ink diagram (RGB ~ 20, alpha 255)
    const darkStrokeRgba = new Uint8ClampedArray(100 * 4);
    for (let i = 0; i < 100; i += 1) {
      const idx = i * 4;
      if (i < 60) {
        darkStrokeRgba[idx + 3] = 0;
      } else {
        darkStrokeRgba[idx] = 22;
        darkStrokeRgba[idx + 1] = 18;
        darkStrokeRgba[idx + 2] = 35;
        darkStrokeRgba[idx + 3] = 255;
      }
    }
    const lightBgAnalysis = analyzeImageAlphaAndLuminance(darkStrokeRgba);
    expect(lightBgAnalysis.hasTransparency).toBe(true);
    expect(lightBgAnalysis.recommendedBackground).toBe('#FFFFFF');
  });

  it('2. formats CSV into Markdown pipe tables, pretty-prints JSON, and enforces Vercel multi-image payload budget', () => {
    const csvMd = formatStructuredTextDocument(
      'physics_data.csv',
      'Time(s),Velocity(m/s)\n0,0\n2,10\n4,20'
    );
    expect(csvMd).toContain('| Time(s) | Velocity(m/s) |');
    expect(csvMd).toContain('| --- | --- |');
    expect(csvMd).toContain('| 4 | 20 |');

    const jsonPretty = formatStructuredTextDocument('config.json', '{"topic":"Calculus","count":3}');
    expect(jsonPretty).toContain('"topic": "Calculus"');

    // 5 high-res photos + redundant thumbnails -> strips redundant thumbnails to stay cleanly under ceiling
    const bigData = `data:image/jpeg;base64,${'A'.repeat(760_000)}`;
    const thumbData = `data:image/jpeg;base64,${'B'.repeat(45_000)}`;
    const fivePhotos: AssistantAttachmentPayload[] = Array.from({ length: 5 }, (_, idx) => ({
      id: `img-${idx}`,
      kind: 'image',
      name: `page-${idx + 1}.jpg`,
      mimeType: 'image/jpeg',
      sizeBytes: 570_000,
      dataUrl: bigData,
      thumbnailDataUrl: thumbData,
    }));

    const budgeted = budgetAttachmentsForApiRequest(fivePhotos);
    const totalChars = budgeted.reduce(
      (s, a) => s + (a.dataUrl?.length || 0) + (a.thumbnailDataUrl?.length || 0),
      0
    );
    expect(totalChars).toBeLessThanOrEqual(MAX_TOTAL_REQUEST_ATTACHMENTS_CHARS);
    expect(budgeted.every((a) => Boolean(a.dataUrl))).toBe(true);
  });

  it('3. stores full attachments per user account in sabiAttachmentCache and hydrates compacted messages without leaking across accounts', async () => {
    setActiveStorageUserId('user-a4-alpha');

    const fullPhoto: AssistantAttachmentPayload = {
      id: 'att-full-1',
      kind: 'image',
      name: '443959.png',
      mimeType: 'image/png',
      sizeBytes: 240_000,
      dataUrl: `data:image/png;base64,${'C'.repeat(160_000)}`,
      thumbnailDataUrl: `data:image/jpeg;base64,${'D'.repeat(4_000)}`,
    };
    await saveAttachmentToLocalCache(fullPhoto);

    // Compact copy persisted to localStorage omits heavy full-res dataUrl
    const compacted = compactAttachmentForStorage(fullPhoto);
    expect(compacted.dataUrl).toBeUndefined();
    expect(compacted.thumbnailDataUrl).toBe(fullPhoto.thumbnailDataUrl);

    // Hydrating restores full crisp dataUrl for active user
    const hydrated = await hydrateAttachmentsFromLocalCache([compacted]);
    expect(hydrated[0].dataUrl).toBe(fullPhoto.dataUrl);

    // Switching to another user must NEVER leak User Alpha's cached files
    setActiveStorageUserId('user-a4-beta');
    const leaked = await getAttachmentFromLocalCache('att-full-1');
    expect(leaked).toBeNull();
  });

  it('4. renders clickable tap-to-view attachment triggers in Screen23 and opens & closes the lightbox/document viewer modal', async () => {
    setActiveStorageUserId('user-a4-alpha');
    const fullImgDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const fullDoc: AssistantAttachmentPayload = {
      id: 'doc-view-1',
      kind: 'document',
      name: 'utme_notes.md',
      mimeType: 'text/markdown',
      sizeBytes: 2048,
      extractedText: 'Full Calculus Integration Notes:\nint x^2 dx = x^3/3 + C\nExtra proof details preserved locally.',
    };
    const fullImg: AssistantAttachmentPayload = {
      id: 'img-view-1',
      kind: 'image',
      name: 'question_sheet.png',
      mimeType: 'image/png',
      sizeBytes: 120_000,
      dataUrl: fullImgDataUrl,
      thumbnailDataUrl: fullImgDataUrl,
    };

    await saveAttachmentToLocalCache(fullImg);
    await saveAttachmentToLocalCache(fullDoc);

    const session = createAssistantSession({ subject: 'Mathematics' });
    appendMessageToSession(session.id, {
      id: 'user-msg-a4',
      role: 'user',
      text: 'Read my uploaded photo and markdown file',
      subject: 'Mathematics',
      createdAt: new Date().toISOString(),
      attachments: [
        compactAttachmentForStorage(fullImg),
        compactAttachmentForStorage(fullDoc),
      ],
    });

    await act(async () => {
      root = createRoot(container);
      root.render(
        React.createElement(
          AuthProvider,
          null,
          React.createElement(
            MemoryRouter,
            { initialEntries: ['/assistant'] },
            React.createElement(Screen23SabiAssistantWonderland)
          )
        )
      );
    });

    const triggers = container.querySelectorAll('[data-testid="attachment-preview-trigger"]');
    expect(triggers.length).toBeGreaterThanOrEqual(2);

    // Tap sent image thumbnail -> opens lightbox modal with hydrated image
    await act(async () => {
      (triggers[0] as HTMLButtonElement).click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    let modal = container.querySelector('[data-testid="assistant-attachment-viewer-modal"]');
    expect(modal).not.toBeNull();
    expect(modal!.textContent).toContain('question_sheet.png');
    expect(modal!.textContent).toContain('Stored locally on device');

    // Close modal via close button
    const closeBtn = container.querySelector('[data-testid="attachment-viewer-close-btn"]') as HTMLButtonElement;
    expect(closeBtn).not.toBeNull();
    await act(async () => {
      closeBtn.click();
    });
    expect(container.querySelector('[data-testid="assistant-attachment-viewer-modal"]')).toBeNull();

    // Tap sent document chip -> opens scrollable document reader modal with full extracted text
    await act(async () => {
      (triggers[1] as HTMLButtonElement).click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    modal = container.querySelector('[data-testid="assistant-attachment-viewer-modal"]');
    expect(modal).not.toBeNull();
    expect(modal!.textContent).toContain('utme_notes.md');
    expect(modal!.textContent).toContain('Extra proof details preserved locally.');

    // Close modal via Escape key
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(container.querySelector('[data-testid="assistant-attachment-viewer-modal"]')).toBeNull();
  });
});
