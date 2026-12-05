import { useEffect, useRef } from 'react';
import { recordActiveStudySeconds } from './userProgressStore';

export const STUDY_IDLE_THRESHOLD_MS = 90_000;
const TICK_INTERVAL_MS = 1000;
const FLUSH_INTERVAL_SECONDS = 10;

export interface ActiveStudyTrackerState {
  lastInteractionMs: number;
  bufferedSeconds: number;
  isPageVisible: boolean;
}

/**
 * Pure helper to check whether the user is actively studying right now
 * (foreground tab/app AND user interaction within the idle threshold).
 */
export function isActiveStudyTickEligible(params: {
  isPageVisible: boolean;
  nowMs: number;
  lastInteractionMs: number;
  idleThresholdMs?: number;
}): boolean {
  if (!params.isPageVisible) return false;
  const threshold = params.idleThresholdMs ?? STUDY_IDLE_THRESHOLD_MS;
  return params.nowMs - params.lastInteractionMs < threshold;
}

/**
 * Tracks real foreground active study seconds across Smart Practice, Custom Practice,
 * and CBT Exam with automatic idle protection (pauses when tab/app goes to background
 * or user is inactive for >= 90s) and zero double-counting.
 */
export function useActiveStudyTimer(
  mode: 'smart' | 'custom' | 'cbt',
  enabled: boolean
): void {
  const bufferedSecondsRef = useRef(0);
  const lastInteractionMsRef = useRef<number>(Date.now());
  const modeRef = useRef(mode);
  modeRef.current = mode;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      bufferedSecondsRef.current = 0;
      return;
    }

    lastInteractionMsRef.current = Date.now();

    const flushBuffer = () => {
      const pending = bufferedSecondsRef.current;
      if (pending > 0) {
        bufferedSecondsRef.current = 0;
        recordActiveStudySeconds(pending, modeRef.current);
      }
    };

    const markInteraction = () => {
      lastInteractionMsRef.current = Date.now();
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        flushBuffer();
      } else {
        markInteraction();
      }
    };

    const activityEvents: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'touchstart',
      'scroll',
    ];
    for (const evt of activityEvents) {
      window.addEventListener(evt, markInteraction, { passive: true });
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    const timer = window.setInterval(() => {
      const isVisible =
        typeof document === 'undefined' || document.visibilityState === 'visible';
      if (
        isActiveStudyTickEligible({
          isPageVisible: isVisible,
          nowMs: Date.now(),
          lastInteractionMs: lastInteractionMsRef.current,
        })
      ) {
        bufferedSecondsRef.current += 1;
        if (bufferedSecondsRef.current >= FLUSH_INTERVAL_SECONDS) {
          flushBuffer();
        }
      }
    }, TICK_INTERVAL_MS);

    return () => {
      window.clearInterval(timer);
      for (const evt of activityEvents) {
        window.removeEventListener(evt, markInteraction);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      flushBuffer();
    };
  }, [enabled]);
}
