import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initCapacitorAndroidBridge } from './utils/capacitorBridge';

function guardTransientClientCaches(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const transientKeys = [
    'sabi_smart_practice_active_session_v1',
    'sabi_question_bank_cache_v1',
    'sabi_learning_boost_cache_v1',
  ];
  for (const key of transientKeys) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      if (raw.length > 524_288) {
        window.localStorage.removeItem(key);
        continue;
      }
      JSON.parse(raw);
    } catch {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // Ignore storage access errors
      }
    }
  }
}

guardTransientClientCaches();

// Initialize Capacitor Android Native Bridge (API URL routing, hardware back button, status bar)
initCapacitorAndroidBridge();

// Prevent accidental mobile pinch-to-zoom / minimize so the webapp stays locked to the viewport
if (typeof window !== 'undefined') {
  document.addEventListener(
    'touchmove',
    (event) => {
      if (event.touches.length > 1) {
        event.preventDefault();
      }
    },
    { passive: false }
  );
  document.addEventListener(
    'gesturestart',
    (event) => {
      event.preventDefault();
    },
    { passive: false }
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
