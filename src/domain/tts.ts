import type { AccentPreference } from '../types/vocab';

export function preloadVoices(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.getVoices();
    window.speechSynthesis.onvoiceschanged = () => {
      try {
        window.speechSynthesis.getVoices();
      } catch {
        // ignore browser voice errors
      }
    };
  } catch {
    // ignore
  }
}

export function speakText(
  text: string,
  accent: AccentPreference = 'en-US',
  rate = 1.0,
  onUnsupported?: (msg: string) => void
): void {
  if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onUnsupported?.('Trình duyệt không hỗ trợ đọc giọng nói.');
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = accent;
    utterance.rate = rate;

    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find((v) => v.lang === accent && !v.localService) ||
      voices.find((v) => v.lang === accent) ||
      voices.find((v) => v.lang.startsWith('en'));
    if (preferred) utterance.voice = preferred;

    window.speechSynthesis.speak(utterance);
  } catch (e) {
    console.warn('TTS error:', e);
  }
}
