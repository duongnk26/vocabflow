import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import { ensureIeltsAudioManifestLoaded } from './domain/ieltsAudioRegistry';
import './index.css';

void ensureIeltsAudioManifestLoaded();

if (import.meta.env.PROD) {
  const UPDATE_INTERVAL_MS = 60 * 60 * 1000;
  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      setInterval(() => {
        registration.update().catch(() => {});
      }, UPDATE_INTERVAL_MS);
    }
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
