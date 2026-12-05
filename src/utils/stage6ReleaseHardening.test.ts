// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  dispatchHardwareBackPress,
  isActiveAssessmentRoute,
  registerHardwareBackGuard,
  triggerOfflineSyncRecovery,
} from './capacitorBridge';
import { renderQuestionSnapshotPng } from './questionSnapshotStore';

describe('Stage 6 — Google Play Release Hardening, Back Guard, iOS & Chrome Polish', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  it('configures signed Android .aab release build and production security lockdowns without hardcoded secrets', () => {
    const rootDir = process.cwd();
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    const gradle = fs.readFileSync(path.join(rootDir, 'android/app/build.gradle'), 'utf8');
    const manifest = fs.readFileSync(
      path.join(rootDir, 'android/app/src/main/AndroidManifest.xml'),
      'utf8'
    );
    const capConfig = JSON.parse(
      fs.readFileSync(path.join(rootDir, 'capacitor.config.json'), 'utf8')
    );
    const gitignore = fs.readFileSync(path.join(rootDir, '.gitignore'), 'utf8');

    expect(pkg.scripts['android:aab:release']).toContain('./gradlew bundleRelease');
    expect(gradle).toContain('debuggable false');
    expect(gradle).toContain('minifyEnabled true');
    expect(gradle).toContain('shrinkResources true');
    expect(gradle).toContain('SABI_UPLOAD_STORE_FILE');
    expect(gradle).toContain('SABI_UPLOAD_STORE_PASSWORD');
    expect(gradle).toContain('SABI_UPLOAD_KEY_ALIAS');
    expect(gradle).toContain('SABI_UPLOAD_KEY_PASSWORD');
    expect(gradle).toContain('SABI_REQUIRE_SIGNED_RELEASE');
    expect(capConfig.server?.cleartext).toBe(false);
    expect(capConfig.android?.allowMixedContent).toBe(false);
    expect(capConfig.android?.webContentsDebuggingEnabled).toBe(false);
    expect(capConfig.ios?.scrollEnabled).toBe(true);
    expect(manifest).not.toContain('android:debuggable="true"');
    expect(manifest).toContain('android:usesCleartextTraffic="false"');
    expect(manifest).toContain('android:allowBackup="false"');
    expect(gitignore).toContain('*.keystore');
    expect(gitignore).toContain('*.aab');
  });

  it('blocks accidental Android hardware back navigation on active CBT & practice sessions', () => {
    expect(isActiveAssessmentRoute('/cbt/exam')).toBe(true);
    expect(isActiveAssessmentRoute('/practice/session?pace=smart')).toBe(true);
    expect(isActiveAssessmentRoute('/practice/custom/session')).toBe(true);
    expect(isActiveAssessmentRoute('/diagnostic')).toBe(true);
    expect(isActiveAssessmentRoute('/home')).toBe(false);

    const historyBackSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {});

    // 1. Registered guard intercepts back press cleanly
    let guardedInvocations = 0;
    const unregister = registerHardwareBackGuard(() => {
      guardedInvocations += 1;
      return true;
    });
    window.history.replaceState({}, '', '/cbt/exam');
    expect(dispatchHardwareBackPress(true)).toBe('guard');
    expect(guardedInvocations).toBe(1);
    expect(historyBackSpy).not.toHaveBeenCalled();
    unregister();

    // 2. Safety fallback still blocks blind history.back on assessment routes even without an active guard
    let blockedEventCount = 0;
    const onBlocked = () => {
      blockedEventCount += 1;
    };
    window.addEventListener('sabi-hardware-back-blocked', onBlocked);
    expect(dispatchHardwareBackPress(true)).toBe('blocked_session');
    expect(blockedEventCount).toBe(1);
    expect(historyBackSpy).not.toHaveBeenCalled();
    window.removeEventListener('sabi-hardware-back-blocked', onBlocked);

    // 3. Regular sub-pages navigate backward normally
    window.history.replaceState({}, '', '/league');
    expect(dispatchHardwareBackPress(true)).toBe('history_back');
    expect(historyBackSpy).toHaveBeenCalledTimes(1);

    // 4. Shared question landing falls back cleanly to welcome when no history
    window.history.replaceState({}, '', '/q/SABI-PHY-1');
    expect(dispatchHardwareBackPress(false)).toBe('welcome_fallback');
    expect(window.location.pathname).toBe('/welcome');
  });

  it('skips offline sync recovery when navigator is offline', async () => {
    const originalOnLine = navigator.onLine;
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    try {
      await expect(triggerOfflineSyncRecovery('online')).resolves.toBe(false);
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: originalOnLine, configurable: true });
    }
  });

  it('includes iOS Web App meta tags, safe-area insets, and momentum touch scrolling', () => {
    const rootDir = process.cwd();
    const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
    const indexCss = fs.readFileSync(path.join(rootDir, 'src/index.css'), 'utf8');
    const shareSheet = fs.readFileSync(
      path.join(rootDir, 'src/components/common/QuestionShareSheet.tsx'),
      'utf8'
    );

    expect(indexHtml).toContain('viewport-fit=cover');
    expect(indexHtml).toContain('name="apple-mobile-web-app-capable" content="yes"');
    expect(indexHtml).toContain('name="apple-mobile-web-app-status-bar-style" content="black-translucent"');
    expect(indexHtml).toContain('name="apple-mobile-web-app-title" content="SABI"');
    expect(indexCss).toContain('--sabi-left-safe-offset: var(--safe-area-inset-left, env(safe-area-inset-left, 0px))');
    expect(indexCss).toContain('--sabi-right-safe-offset: var(--safe-area-inset-right, env(safe-area-inset-right, 0px))');
    expect(indexCss).toContain('-webkit-overflow-scrolling: touch');
    expect(indexCss).toContain('touch-action: manipulation');
    expect(shareSheet).toContain('touch-scroll');
  });

  it('renders Chrome question snapshot PNGs at >= 2x high-DPI backing resolution', async () => {
    const scaleSpy = vi.fn();
    const fakeCtx = {
      scale: scaleSpy,
      createLinearGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => {},
      beginPath: () => {},
      arc: () => {},
      fill: () => {},
      stroke: () => {},
      moveTo: () => {},
      lineTo: () => {},
      quadraticCurveTo: () => {},
      closePath: () => {},
      fillText: () => {},
      measureText: (t: string) => ({ width: t.length * 10 }),
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      font: '',
      textAlign: 'left',
    } as unknown as CanvasRenderingContext2D;

    const fakeBlob = new Blob(['png-bytes'], { type: 'image/png' });
    let createdWidth = 0;
    let createdHeight = 0;

    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      if (tagName.toLowerCase() === 'canvas') {
        const fakeCanvas = {
          get width() {
            return createdWidth;
          },
          set width(v: number) {
            createdWidth = v;
          },
          get height() {
            return createdHeight;
          },
          set height(v: number) {
            createdHeight = v;
          },
          getContext: () => fakeCtx,
          toDataURL: () => 'data:image/png;base64,ZmFrZS1wbmc=',
          toBlob: (cb: (b: Blob | null) => void) => cb(fakeBlob),
        };
        return fakeCanvas as unknown as HTMLCanvasElement;
      }
      return originalCreateElement(tagName);
    }) as typeof document.createElement);

    const originalDpr = window.devicePixelRatio;
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
    try {
      const rendered = await renderQuestionSnapshotPng({
        question: {
          id: 'SABI-PHY-HI-1',
          subjectCanonical: 'Physics',
          subjectLabel: 'Physics',
          topicLabel: 'Mechanics',
          difficulty: 'medium',
          question: 'Which quantity is a vector?',
          options: { A: 'Speed', B: 'Mass', C: 'Velocity', D: 'Distance' },
          answer: 'C',
          explanationShort: 'Velocity has both magnitude and direction.',
          explanationFull: 'Velocity has both magnitude and direction.',
          explanationPidgin: 'Velocity get direction and size.',
        },
        mode: 'smart',
        includeAnswer: true,
        selectedOption: 'C',
        shareUrl: 'https://sabi-tan.vercel.app/q/SABI-PHY-HI-1',
      });

      expect(createdWidth).toBe(2160);
      expect(createdHeight).toBe(2700);
      expect(scaleSpy).toHaveBeenCalledWith(2, 2);
      expect(rendered?.blob).toBe(fakeBlob);
      expect(rendered?.filename).toBe('sabi-sabi-phy-hi-1.png');
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', { value: originalDpr, configurable: true });
    }
  });
});
