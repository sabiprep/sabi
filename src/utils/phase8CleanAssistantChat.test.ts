import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Phase 8 — Clean, Minimal SABI AI Chat Screen & Input/Keyboard Ergonomics', () => {
  const screen23Path = path.resolve(
    process.cwd(),
    'src/pages/Screen23SabiAssistantWonderland.tsx'
  );
  const source = fs.readFileSync(screen23Path, 'utf8');

  it('hides redundant SabiAppChrome stationed top bar and renders a single icon-clean top bar', () => {
    expect(source).toContain('hideMobileBottomNav');
    expect(source).toContain('hideStationedMenu');
    expect(source).toContain('fullViewport');
    expect(source).toContain('data-testid="assistant-minimal-top-bar"');
    expect(source).toContain('data-testid="assistant-new-chat-icon-btn"');
    expect(source).toContain('data-testid="assistant-menu-drawer-btn"');

    // Ensure the top header does not contain the old tangled multi-row header strips
    const headerStart = source.indexOf('<header');
    const headerEnd = source.indexOf('</header>');
    expect(headerStart).toBeGreaterThan(-1);
    expect(headerEnd).toBeGreaterThan(headerStart);
    const headerSlice = source.slice(headerStart, headerEnd);
    expect(headerSlice).not.toContain('Old Chats (');
    expect(headerSlice).not.toContain('Smart Practice');
    expect(headerSlice).not.toContain('Step-by-step');
  });

  it('moves Old Chats, Subject Focus, Language, Depth, Credits, and Smart Practice launcher into the Menu Drawer', () => {
    expect(source).toContain('data-testid="assistant-menu-drawer"');
    const drawerStart = source.indexOf('data-testid="assistant-menu-drawer"');
    const mainStart = source.indexOf('<main');
    expect(drawerStart).toBeGreaterThan(-1);
    expect(mainStart).toBeGreaterThan(drawerStart);

    const drawerSlice = source.slice(drawerStart, mainStart);
    expect(drawerSlice).toContain('Search saved chats...');
    expect(drawerSlice).toContain('Subject Focus');
    expect(drawerSlice).toContain('Teaching Language');
    expect(drawerSlice).toContain('Explanation Style');
    expect(drawerSlice).toContain('AI Credits Balance');
    expect(drawerSlice).toContain('Start Drill');
  });

  it('keeps user and AI chat bubbles clean without noisy metadata headers or prewritten text walls', () => {
    expect(source).toContain('data-testid="assistant-clean-empty-state"');
    expect(source).toContain('data-testid="assistant-user-bubble"');
    expect(source).toContain('data-testid="assistant-ai-bubble"');
    expect(source).not.toContain('Quick JAMB Starters for');
    expect(source).not.toContain('Free Open AI Access · Unlimited JAMB Tutoring');
  });

  it('balances the input area: short placeholder, never sends on Enter key, auto-resizes, and tracks visualViewport keyboard', () => {
    expect(source).toContain('data-testid="assistant-chat-textarea"');
    expect(source).toContain('data-testid="assistant-send-btn"');
    expect(source).toContain("placeholder={\n                  settings.language === 'pidgin'\n                    ? 'Ask SABI anything...'\n                    : 'Ask SABI anything...'\n                }");
    expect(source).toContain('enterKeyHint="enter"');
    expect(source).toContain('syncTextareaHeight');
    expect(source).toContain('window.visualViewport');

    // Confirm Enter key never triggers sendQuestion
    expect(source).not.toContain("e.key === 'Enter'");
    expect(source).not.toContain('onKeyDown={handleKeyDown}');
  });
});
