import type { AudioSourcePreference } from '../types/vocab';
import {
  buildLookupCacheKey,
  defaultAudioCache,
  type AudioCacheManager,
  type AudioCacheStats
} from './audioCache';
import {
  isDictionaryLookupEligible,
  normalizePosCategory,
  resolveWebSpeechText,
  selectBestPronunciation,
  type DictionaryEntry
} from './pronunciationResolver';
import {
  resolveStaticAudioUrl,
  type SpeechAccent,
  type StaticAudioScope
} from './staticAudioManifest';

export type { SpeechAccent, StaticAudioScope };

export const DICTIONARY_API_BASE = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
export const LIVE_TTS_ENDPOINT = '/api/tts';
export const LIVE_TTS_MAX_CHARS = 320;
export const LOOKUP_TIMEOUT_MS = 2500;
export const AUDIO_FETCH_TIMEOUT_MS = 8000;
const LIVE_TTS_UNAVAILABLE_COOLDOWN_MS = 5 * 60 * 1000;
const LIVE_TTS_RATE_LIMIT_COOLDOWN_MS = 30 * 1000;
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export function buildLiveTtsUrl(text: string, accent: SpeechAccent): string {
  const normalized = text.trim().replace(/\s+/g, ' ');
  return `${LIVE_TTS_ENDPOINT}?text=${encodeURIComponent(normalized)}&accent=${encodeURIComponent(accent)}`;
}

function isLiveTtsUrl(url: string): boolean {
  return url.startsWith(`${LIVE_TTS_ENDPOINT}?`) || url === LIVE_TTS_ENDPOINT;
}

export interface SpeakOptions {
  accent?: SpeechAccent;
  rate?: number;
  pos?: string;
  ipa?: string;
  audioSource?: AudioSourcePreference;
  audioKey?: string;
  audioScope?: StaticAudioScope;
  allowAccentFallback?: boolean;
  waitForEnd?: boolean;
  onUnsupported?: (msg: string) => void;
}

export interface SpeakResult {
  source: 'static' | 'cache' | 'online' | 'webspeech' | 'cancelled' | 'unsupported';
  audioUrl?: string | null;
}

export interface SpeechTurn {
  text: string;
  accent?: SpeechAccent;
  pitch?: number;
  audioUrl?: string;
  audioKey?: string;
}

export interface SpeakSequenceOptions {
  rate?: number;
  pauseMs?: number;
  onTurnStart?: (index: number) => void;
  onUnsupported?: (msg: string) => void;
}

export type SpeakSequenceResult = 'completed' | 'cancelled' | 'unsupported' | 'failed';

export interface TtsRuntimeOverrides {
  fetchFn?: typeof fetch;
  cache?: AudioCacheManager;
  isOnline?: () => boolean;
  playAudio?: (src: string, rate: number, signal: AbortSignal, waitForEnd?: boolean) => Promise<void>;
  speakWebSpeech?: (
    text: string,
    accent: SpeechAccent,
    rate: number,
    onUnsupported?: (msg: string) => void
  ) => boolean;
  speakWebSpeechAsync?: (
    text: string,
    accent: SpeechAccent,
    rate: number,
    pitch: number,
    signal: AbortSignal,
    onUnsupported?: (msg: string) => void
  ) => Promise<SpeakSequenceResult>;
  lookupTimeoutMs?: number;
  audioFetchTimeoutMs?: number;
  liveTtsEnabled?: boolean;
}

interface ActiveRuntime {
  fetchFn: typeof fetch | null;
  cache: AudioCacheManager;
  isOnline: () => boolean;
  playAudio: (src: string, rate: number, signal: AbortSignal, waitForEnd?: boolean) => Promise<void>;
  speakWebSpeech: (
    text: string,
    accent: SpeechAccent,
    rate: number,
    onUnsupported?: (msg: string) => void
  ) => boolean;
  speakWebSpeechAsync: (
    text: string,
    accent: SpeechAccent,
    rate: number,
    pitch: number,
    signal: AbortSignal,
    onUnsupported?: (msg: string) => void
  ) => Promise<SpeakSequenceResult>;
  lookupTimeoutMs: number;
  audioFetchTimeoutMs: number;
  liveTtsEnabled: boolean;
}

let preferredAudioSource: AudioSourcePreference = 'online_first';
let activeSessionId = 0;
let activeAbortController: AbortController | null = null;
let sharedAudioEl: HTMLAudioElement | null = null;
let audioElUnlocked = false;
let activeObjectUrl: string | null = null;
let liveTtsDisabledUntil = 0;

const inFlightLookups = new Map<string, Promise<string | null>>();
const inFlightBlobFetches = new Map<string, Promise<Blob | null>>();

function defaultIsOnline(): boolean {
  if (typeof navigator === 'undefined') return false;
  return navigator.onLine !== false;
}

function clampRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1.0;
  return Math.min(2.0, Math.max(0.5, rate));
}

function revokeActiveObjectUrl(): void {
  if (activeObjectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(activeObjectUrl);
    } catch {
      // ignore
    }
  }
  activeObjectUrl = null;
}

function primeSharedAudioForUserGesture(): void {
  if (audioElUnlocked || runtime.playAudio !== defaultPlayAudio || typeof Audio === 'undefined') {
    return;
  }
  if (!sharedAudioEl) {
    sharedAudioEl = new Audio();
  }
  const audio = sharedAudioEl;
  audio.preload = 'auto';
  try {
    audio.muted = true;
    audio.src = SILENT_WAV_DATA_URI;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise.then(
        () => {
          audioElUnlocked = true;
          if (audio.src === SILENT_WAV_DATA_URI) {
            try {
              audio.pause();
            } catch {
              // ignore
            }
            audio.muted = false;
          }
        },
        () => {
          if (audio.src === SILENT_WAV_DATA_URI) {
            audio.muted = false;
          }
        }
      );
    } else {
      audioElUnlocked = true;
      if (audio.src === SILENT_WAV_DATA_URI) {
        audio.muted = false;
      }
    }
  } catch {
    if (audio.src === SILENT_WAV_DATA_URI) {
      audio.muted = false;
    }
  }
}

function stopAudioElement(): void {
  if (sharedAudioEl) {
    try {
      sharedAudioEl.pause();
      sharedAudioEl.currentTime = 0;
    } catch {
      // ignore
    }
  }
  revokeActiveObjectUrl();
}

const NATURAL_VOICE_RE = /\b(natural|neural|online)\b/i;
const GOOGLE_VOICE_RE = /\bgoogle\b/i;
const QUALITY_VOICE_NAME_RE =
  /\b(siri|enhanced|premium|daniel|serena|martha|arthur|samantha|karen|moira|sonia|ryan|libby|natasha|william|jenny|guy)\b/i;
const ROBOTIC_VOICE_NAME_RE =
  /\b(espeak|compact|fred|zarvox|bells|bubbles|albert|bad news|good news|trinoids|whisper|cellos|organ|boing|bahh|deranged|hysterical|junior|kathy|princess|ralph)\b/i;

export function selectPreferredWebSpeechVoice<
  T extends Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'localService'>
>(voices: readonly T[], accent: SpeechAccent = 'en-US'): T | undefined {
  if (!voices || voices.length === 0) return undefined;
  const target = accent.replace('_', '-').toLowerCase();

  let bestVoice: T | undefined;
  let bestScore = -Infinity;

  for (const voice of voices) {
    const lang = (voice.lang ?? '').replace('_', '-').toLowerCase();
    let score = 0;

    if (lang === target) {
      score += 100;
    } else if (lang === 'en' || lang.startsWith('en-')) {
      score += 20;
    } else {
      continue;
    }

    const name = voice.name ?? '';
    if (NATURAL_VOICE_RE.test(name)) score += 60;
    if (GOOGLE_VOICE_RE.test(name)) score += 50;
    if (QUALITY_VOICE_NAME_RE.test(name)) score += 40;
    if (!voice.localService) score += 15;
    if (ROBOTIC_VOICE_NAME_RE.test(name)) score -= 80;

    if (score > bestScore) {
      bestScore = score;
      bestVoice = voice;
    }
  }

  return bestVoice;
}

function defaultPlayAudio(
  src: string,
  rate: number,
  signal: AbortSignal,
  waitForEnd = false
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      return;
    }
    if (typeof Audio === 'undefined') {
      reject(new Error('HTMLAudioElement unavailable'));
      return;
    }

    if (!sharedAudioEl) {
      sharedAudioEl = new Audio();
    }
    const audio = sharedAudioEl;
    const clampedRate = clampRate(rate);

    const cleanup = () => {
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      signal.removeEventListener('abort', onAbort);
    };

    const onEnded = () => {
      cleanup();
      resolve();
    };

    const onError = () => {
      cleanup();
      reject(new Error('Audio playback failed'));
    };

    const onAbort = () => {
      cleanup();
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // ignore
      }
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    };

    audio.addEventListener('ended', onEnded, { once: true });
    audio.addEventListener('error', onError, { once: true });
    signal.addEventListener('abort', onAbort, { once: true });

    try {
      audio.pause();
      audio.muted = false;
      audio.src = src;
      audio.playbackRate = clampedRate;
      const pitchAudio = audio as HTMLAudioElement & {
        preservesPitch?: boolean;
        mozPreservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
      };
      pitchAudio.preservesPitch = true;
      pitchAudio.mozPreservesPitch = true;
      pitchAudio.webkitPreservesPitch = true;

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise.then(
          () => {
            try {
              audio.playbackRate = clampedRate;
            } catch {
              // ignore
            }
            if (!waitForEnd) {
              // Playback started; resolve immediately so callers aren't blocked waiting for audio end
              cleanup();
              resolve();
            }
          },
          (err: unknown) => {
            cleanup();
            reject(err);
          }
        );
      } else if (!waitForEnd) {
        cleanup();
        resolve();
      }
    } catch (err) {
      cleanup();
      reject(err);
    }
  });
}

function defaultSpeakWebSpeech(
  text: string,
  accent: SpeechAccent = 'en-US',
  rate = 1.0,
  onUnsupported?: (msg: string) => void
): boolean {
  if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onUnsupported?.('Trình duyệt không hỗ trợ đọc giọng nói.');
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = accent;
    utterance.rate = clampRate(rate);

    const voices = window.speechSynthesis.getVoices();
    const preferred = selectPreferredWebSpeechVoice(voices, accent);
    if (preferred) utterance.voice = preferred;

    window.speechSynthesis.speak(utterance);
    return true;
  } catch (e) {
    console.warn('TTS error:', e);
    return false;
  }
}

function defaultSpeakWebSpeechAsync(
  text: string,
  accent: SpeechAccent = 'en-US',
  rate = 1.0,
  pitch = 1.0,
  signal: AbortSignal,
  onUnsupported?: (msg: string) => void
): Promise<SpeakSequenceResult> {
  return new Promise<SpeakSequenceResult>((resolve) => {
    if (signal.aborted) {
      resolve('cancelled');
      return;
    }
    if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onUnsupported?.('Trình duyệt không hỗ trợ đọc giọng nói.');
      resolve('unsupported');
      return;
    }

    let settled = false;
    let safetyTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (safetyTimer !== null) {
        clearTimeout(safetyTimer);
        safetyTimer = null;
      }
      signal.removeEventListener('abort', onAbort);
    };

    const finish = (result: SpeakSequenceResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const onAbort = () => {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
      finish('cancelled');
    };

    signal.addEventListener('abort', onAbort, { once: true });

    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = accent;
      utterance.rate = clampRate(rate);
      utterance.pitch = clampRate(pitch);

      const voices = window.speechSynthesis.getVoices();
      const preferred = selectPreferredWebSpeechVoice(voices, accent);
      if (preferred) utterance.voice = preferred;

      utterance.onend = () => finish('completed');
      utterance.onerror = () => finish(signal.aborted ? 'cancelled' : 'failed');

      const timeoutMs = Math.max(4000, text.length * 140);
      safetyTimer = setTimeout(() => finish('completed'), timeoutMs);

      window.speechSynthesis.speak(utterance);
    } catch (e) {
      console.warn('TTS sequence error:', e);
      finish(signal.aborted ? 'cancelled' : 'unsupported');
    }
  });
}

function createDefaultRuntime(): ActiveRuntime {
  return {
    fetchFn: typeof fetch === 'function' ? fetch.bind(globalThis) : null,
    cache: defaultAudioCache,
    isOnline: defaultIsOnline,
    playAudio: defaultPlayAudio,
    speakWebSpeech: defaultSpeakWebSpeech,
    speakWebSpeechAsync: defaultSpeakWebSpeechAsync,
    lookupTimeoutMs: LOOKUP_TIMEOUT_MS,
    audioFetchTimeoutMs: AUDIO_FETCH_TIMEOUT_MS,
    liveTtsEnabled: true
  };
}

let runtime: ActiveRuntime = createDefaultRuntime();

export function __setTtsRuntimeForTests(overrides: TtsRuntimeOverrides): void {
  runtime = {
    ...createDefaultRuntime(),
    ...overrides
  };
  audioElUnlocked = false;
  liveTtsDisabledUntil = 0;
  inFlightLookups.clear();
  inFlightBlobFetches.clear();
}

export function __resetTtsRuntimeForTests(): void {
  stopSpeaking();
  preferredAudioSource = 'online_first';
  runtime = createDefaultRuntime();
  audioElUnlocked = false;
  liveTtsDisabledUntil = 0;
  inFlightLookups.clear();
  inFlightBlobFetches.clear();
}

export function configureTts(config: { audioSource?: AudioSourcePreference }): void {
  if (config.audioSource === 'online_first' || config.audioSource === 'offline_only') {
    preferredAudioSource = config.audioSource;
  }
}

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

export function stopSpeaking(): void {
  activeSessionId += 1;
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
  stopAudioElement();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
  outerSignal?: AbortSignal
): Promise<Response> {
  if (!runtime.fetchFn) {
    throw new Error('fetch unavailable');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onOuterAbort = () => controller.abort();
  outerSignal?.addEventListener('abort', onOuterAbort, { once: true });

  try {
    return await runtime.fetchFn(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', onOuterAbort);
  }
}

async function resolveDictionaryAudioUrl(
  word: string,
  accent: SpeechAccent,
  pos?: string,
  ipa?: string,
  signal?: AbortSignal
): Promise<string | null> {
  if (accent === 'en-AU') {
    return null;
  }
  const posCat = normalizePosCategory(pos);
  const key = buildLookupCacheKey(word, accent, posCat);

  const cachedMeta = runtime.cache.getMetadata(key);
  if (cachedMeta) {
    return cachedMeta.audioUrl;
  }

  if (!runtime.isOnline() || !runtime.fetchFn) {
    return null;
  }

  const existing = inFlightLookups.get(key);
  if (existing) {
    return existing;
  }

  const lookupPromise = (async (): Promise<string | null> => {
    try {
      const url = `${DICTIONARY_API_BASE}${encodeURIComponent(word.trim().toLowerCase())}`;
      const res = await fetchWithTimeout(url, runtime.lookupTimeoutMs, signal);
      if (res.status === 404) {
        runtime.cache.setMetadata(key, null);
        return null;
      }
      if (!res.ok) {
        return null;
      }
      const data = (await res.json()) as DictionaryEntry[];
      const selection = selectBestPronunciation(data, { word, accent, pos, ipa });
      if (selection.audioUrl) {
        runtime.cache.setMetadata(key, selection.audioUrl, {
          matchedAccent: selection.matchedAccent,
          matchedPos: selection.matchedPos
        });
        return selection.audioUrl;
      }
      // Negative-cache words with no audio or POS conflict for 24h
      runtime.cache.setMetadata(key, null);
      return null;
    } catch {
      return null;
    } finally {
      inFlightLookups.delete(key);
    }
  })();

  inFlightLookups.set(key, lookupPromise);
  return lookupPromise;
}

function isInvalidAudioContentType(contentType: string): boolean {
  const normalized = contentType.trim().toLowerCase();
  return (
    normalized.startsWith('text/html') ||
    normalized.startsWith('application/json') ||
    normalized.startsWith('text/plain') ||
    normalized.startsWith('application/xml') ||
    normalized.startsWith('text/xml')
  );
}

async function fetchAndCacheAudioBlob(
  audioUrl: string,
  signal?: AbortSignal
): Promise<{ blob: Blob | null; corsBlocked: boolean; canTryDirect: boolean }> {
  const isLive = isLiveTtsUrl(audioUrl);
  if (isLive && Date.now() < liveTtsDisabledUntil) {
    return { blob: null, corsBlocked: false, canTryDirect: false };
  }

  const existing = inFlightBlobFetches.get(audioUrl);
  if (existing) {
    const blob = await existing;
    return { blob, corsBlocked: false, canTryDirect: false };
  }

  let corsBlocked = false;
  let canTryDirect = false;
  const fetchPromise = (async (): Promise<Blob | null> => {
    try {
      const res = await fetchWithTimeout(audioUrl, runtime.audioFetchTimeoutMs, signal);
      if (!res.ok) {
        if (isLive) {
          if (res.status === 404 || res.status === 503) {
            liveTtsDisabledUntil = Date.now() + LIVE_TTS_UNAVAILABLE_COOLDOWN_MS;
          } else if (res.status === 429) {
            liveTtsDisabledUntil = Date.now() + LIVE_TTS_RATE_LIMIT_COOLDOWN_MS;
          }
        }
        return null;
      }
      const contentType = (res.headers?.get?.('content-type') || '').toLowerCase();
      if (isInvalidAudioContentType(contentType)) {
        // SPA fallback HTML or JSON/text payload — never cache/play as audio
        if (isLive) {
          liveTtsDisabledUntil = Date.now() + LIVE_TTS_UNAVAILABLE_COOLDOWN_MS;
        }
        return null;
      }
      const blob = await res.blob();
      if (blob.size <= 0) return null;
      await runtime.cache.putAudioBlob(audioUrl, blob, contentType || 'audio/mpeg');
      return blob;
    } catch (err) {
      if (err instanceof TypeError) {
        corsBlocked = true;
        canTryDirect = true;
      } else if (isAbortError(err) && !signal?.aborted) {
        canTryDirect = !isLive;
      }
      return null;
    } finally {
      inFlightBlobFetches.delete(audioUrl);
    }
  })();

  inFlightBlobFetches.set(audioUrl, fetchPromise);
  const blob = await fetchPromise;
  return { blob, corsBlocked, canTryDirect };
}

function isAbortError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError');
}

async function playCachedOrFetchAudio(
  audioUrl: string,
  rate: number,
  signal: AbortSignal,
  sessionId: number,
  waitForEnd: boolean,
  onlineSourceLabel: 'static' | 'online'
): Promise<'cache' | 'static' | 'online' | 'cancelled' | 'failed'> {
  // 1. Try cached audio blob first (works offline too!)
  const cachedBlob = await runtime.cache.getAudioBlob(audioUrl);
  if (sessionId !== activeSessionId || signal.aborted) return 'cancelled';

  if (cachedBlob) {
    if (isInvalidAudioContentType(cachedBlob.type || '')) {
      void runtime.cache.deleteAudioBlob(audioUrl);
    } else {
      revokeActiveObjectUrl();
      const src =
        typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
          ? URL.createObjectURL(cachedBlob)
          : audioUrl;
      if (src.startsWith('blob:')) {
        activeObjectUrl = src;
      }
      try {
        await runtime.playAudio(src, rate, signal, waitForEnd);
        return 'cache';
      } catch (err) {
        if (isAbortError(err) || sessionId !== activeSessionId || signal.aborted) {
          return 'cancelled';
        }
        if (src.startsWith('blob:') && runtime.isOnline()) {
          void runtime.cache.deleteAudioBlob(audioUrl);
          try {
            await runtime.playAudio(audioUrl, rate, signal, waitForEnd);
            return 'cache';
          } catch (directErr) {
            if (isAbortError(directErr) || sessionId !== activeSessionId || signal.aborted) {
              return 'cancelled';
            }
          }
        }
        return 'failed';
      }
    }
  }

  // 2. Not cached locally: if offline, signal failure so caller can fall back
  if (!runtime.isOnline()) {
    return 'failed';
  }

  // 3. Fetch audio, cache it, and play
  const { blob, corsBlocked, canTryDirect } = await fetchAndCacheAudioBlob(audioUrl, signal);
  if (sessionId !== activeSessionId || signal.aborted) return 'cancelled';

  if (blob) {
    revokeActiveObjectUrl();
    const src =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(blob)
        : audioUrl;
    if (src.startsWith('blob:')) {
      activeObjectUrl = src;
    }
    try {
      await runtime.playAudio(src, rate, signal, waitForEnd);
      return onlineSourceLabel;
    } catch (err) {
      if (isAbortError(err) || sessionId !== activeSessionId || signal.aborted) {
        return 'cancelled';
      }
      if (src.startsWith('blob:')) {
        try {
          await runtime.playAudio(audioUrl, rate, signal, waitForEnd);
          return onlineSourceLabel;
        } catch (directErr) {
          if (isAbortError(directErr) || sessionId !== activeSessionId || signal.aborted) {
            return 'cancelled';
          }
        }
      }
      return 'failed';
    }
  }

  // 4. If CORS blocked blob fetch or a static fetch timed out, try direct HTMLAudioElement playback
  if (corsBlocked || canTryDirect) {
    try {
      await runtime.playAudio(audioUrl, rate, signal, waitForEnd);
      return onlineSourceLabel;
    } catch (err) {
      if (isAbortError(err) || sessionId !== activeSessionId || signal.aborted) {
        return 'cancelled';
      }
      return 'failed';
    }
  }

  return 'failed';
}

function normalizeSpeakArgs(
  accentOrOptions?: SpeechAccent | SpeakOptions,
  rate?: number,
  onUnsupported?: (msg: string) => void
): Required<Pick<SpeakOptions, 'accent' | 'rate' | 'audioSource' | 'waitForEnd'>> &
  Pick<SpeakOptions, 'pos' | 'ipa' | 'audioKey' | 'audioScope' | 'allowAccentFallback' | 'onUnsupported'> {
  if (accentOrOptions && typeof accentOrOptions === 'object') {
    return {
      accent: accentOrOptions.accent ?? 'en-US',
      rate: clampRate(accentOrOptions.rate ?? 1.0),
      pos: accentOrOptions.pos,
      ipa: accentOrOptions.ipa,
      audioSource: accentOrOptions.audioSource ?? preferredAudioSource,
      audioKey: accentOrOptions.audioKey,
      audioScope: accentOrOptions.audioScope,
      allowAccentFallback: accentOrOptions.allowAccentFallback,
      waitForEnd: Boolean(accentOrOptions.waitForEnd),
      onUnsupported: accentOrOptions.onUnsupported
    };
  }
  return {
    accent: accentOrOptions ?? 'en-US',
    rate: clampRate(rate ?? 1.0),
    audioSource: preferredAudioSource,
    waitForEnd: false,
    onUnsupported
  };
}

/**
 * Speak text using pre-generated static Neural audio (when registered), then
 * natural dictionary audio when online/cached (for single words) with POS-aware
 * homograph selection, and instant fallback to Web Speech API.
 * Never rejects; safe to call fire-and-forget.
 */
export async function speakText(
  text: string,
  accentOrOptions?: SpeechAccent | SpeakOptions,
  rate?: number,
  onUnsupported?: (msg: string) => void
): Promise<SpeakResult> {
  const trimmed = (text ?? '').trim();
  if (!trimmed) {
    return { source: 'unsupported' };
  }

  const opts = normalizeSpeakArgs(accentOrOptions, rate, onUnsupported);

  // Cancel any previous playback / in-flight lookup
  stopSpeaking();
  primeSharedAudioForUserGesture();
  const sessionId = activeSessionId;
  const controller = new AbortController();
  activeAbortController = controller;

  const fallbackToWebSpeech = async (): Promise<SpeakResult> => {
    if (sessionId !== activeSessionId || controller.signal.aborted) {
      return { source: 'cancelled' };
    }
    const speechText = resolveWebSpeechText(trimmed, opts.pos, opts.ipa);
    if (opts.waitForEnd) {
      const res = await runtime.speakWebSpeechAsync(
        speechText,
        opts.accent,
        opts.rate,
        1.0,
        controller.signal,
        opts.onUnsupported
      );
      if (sessionId !== activeSessionId || controller.signal.aborted || res === 'cancelled') {
        return { source: 'cancelled' };
      }
      if (res === 'failed') {
        return { source: 'unsupported' };
      }
      return { source: res === 'completed' ? 'webspeech' : res };
    }
    const ok = runtime.speakWebSpeech(speechText, opts.accent, opts.rate, opts.onUnsupported);
    return { source: ok ? 'webspeech' : 'unsupported' };
  };

  if (opts.audioSource === 'offline_only') {
    return fallbackToWebSpeech();
  }

  // Priority 1: Pre-generated static Neural audio (supports words, phrases & sentences)
  const allowAccentFallback =
    opts.allowAccentFallback ??
    (opts.audioScope === 'sentence' ||
      opts.audioScope === 'speaking' ||
      !isDictionaryLookupEligible(trimmed));
  const staticUrl = resolveStaticAudioUrl({
    audioKey: opts.audioKey,
    text: trimmed,
    accent: opts.accent,
    scope: opts.audioScope,
    allowAccentFallback
  });
  if (staticUrl) {
    try {
      const outcome = await playCachedOrFetchAudio(
        staticUrl,
        opts.rate,
        controller.signal,
        sessionId,
        opts.waitForEnd,
        'static'
      );
      if (outcome === 'cancelled') return { source: 'cancelled' };
      if (outcome === 'cache' || outcome === 'static') {
        return { source: outcome, audioUrl: staticUrl };
      }
    } catch (err) {
      if (isAbortError(err) || sessionId !== activeSessionId) {
        return { source: 'cancelled' };
      }
    }
  }

  const tryLiveTts = async (): Promise<SpeakResult | null> => {
    if (!runtime.liveTtsEnabled || trimmed.length > LIVE_TTS_MAX_CHARS) {
      return null;
    }
    const liveUrl = buildLiveTtsUrl(trimmed, opts.accent);
    try {
      const outcome = await playCachedOrFetchAudio(
        liveUrl,
        opts.rate,
        controller.signal,
        sessionId,
        opts.waitForEnd,
        'online'
      );
      if (outcome === 'cancelled') return { source: 'cancelled' };
      if (outcome === 'cache' || outcome === 'online') {
        return { source: outcome, audioUrl: liveUrl };
      }
      return null;
    } catch (err) {
      if (isAbortError(err) || sessionId !== activeSessionId) {
        return { source: 'cancelled' };
      }
      return null;
    }
  };

  // Priority 2: Online dictionary audio for eligible single words
  if (isDictionaryLookupEligible(trimmed)) {
    try {
      const audioUrl = await resolveDictionaryAudioUrl(
        trimmed,
        opts.accent,
        opts.pos,
        opts.ipa,
        controller.signal
      );

      if (sessionId !== activeSessionId) return { source: 'cancelled' };
      if (audioUrl) {
        const outcome = await playCachedOrFetchAudio(
          audioUrl,
          opts.rate,
          controller.signal,
          sessionId,
          opts.waitForEnd,
          'online'
        );
        if (outcome === 'cancelled') return { source: 'cancelled' };
        if (outcome === 'cache' || outcome === 'online') {
          return { source: outcome, audioUrl };
        }
      }
    } catch (err) {
      if (isAbortError(err) || sessionId !== activeSessionId) {
        return { source: 'cancelled' };
      }
    }
  }

  // Priority 3: Live edge-cached /api/tts Neural2 endpoint (custom cards, sentences, phrases)
  const liveResult = await tryLiveTts();
  if (liveResult) {
    return liveResult;
  }

  // Priority 4: Instant fallback to Web Speech API
  return fallbackToWebSpeech();
}

/**
 * Quietly prefetch dictionary metadata + audio blob for upcoming words
 * so tapping "Phát âm" or "Chậm" plays instantaneously from local cache.
 */
export async function prefetchPronunciation(
  word: string,
  options?: {
    accent?: SpeechAccent;
    pos?: string;
    ipa?: string;
    audioSource?: AudioSourcePreference;
    audioKey?: string;
    audioScope?: StaticAudioScope;
    allowAccentFallback?: boolean;
  }
): Promise<void> {
  const trimmed = (word ?? '').trim();
  const audioSource = options?.audioSource ?? preferredAudioSource;
  if (audioSource === 'offline_only' || !trimmed || !runtime.isOnline()) {
    return;
  }

  const accent = options?.accent ?? 'en-US';
  try {
    const allowAccentFallback =
      options?.allowAccentFallback ??
      (options?.audioScope === 'sentence' ||
        options?.audioScope === 'speaking' ||
        !isDictionaryLookupEligible(trimmed));
    const staticUrl = resolveStaticAudioUrl({
      audioKey: options?.audioKey,
      text: trimmed,
      accent,
      scope: options?.audioScope,
      allowAccentFallback
    });
    if (staticUrl) {
      const existing = await runtime.cache.getAudioBlob(staticUrl);
      if (!existing) {
        await fetchAndCacheAudioBlob(staticUrl);
      }
      return;
    }

    if (!isDictionaryLookupEligible(trimmed)) return;
    const audioUrl = await resolveDictionaryAudioUrl(trimmed, accent, options?.pos, options?.ipa);
    if (!audioUrl) return;
    const existing = await runtime.cache.getAudioBlob(audioUrl);
    if (existing) return;
    await fetchAndCacheAudioBlob(audioUrl);
  } catch {
    // prefetch is best-effort; never surface errors
  }
}

function waitWithAbort(ms: number, signal: AbortSignal): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(!signal.aborted);
  return new Promise<boolean>((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Speak a sequence of dialogue turns consecutively using Web Speech API,
 * supporting per-turn accent & pitch to separate speakers (e.g. IELTS Part 3).
 * Calling `stopSpeaking()` cancels playback cleanly.
 */
export async function speakSequence(
  turns: SpeechTurn[],
  options: SpeakSequenceOptions = {}
): Promise<SpeakSequenceResult> {
  const validTurns = turns.filter((t) => (t.text ?? '').trim().length > 0);
  if (validTurns.length === 0) {
    return 'unsupported';
  }

  stopSpeaking();
  primeSharedAudioForUserGesture();
  const sessionId = activeSessionId;
  const controller = new AbortController();
  activeAbortController = controller;

  const rate = clampRate(options.rate ?? 1.0);
  const pauseMs = options.pauseMs ?? 320;

  for (let idx = 0; idx < validTurns.length; idx++) {
    if (sessionId !== activeSessionId || controller.signal.aborted) {
      return 'cancelled';
    }
    const turn = validTurns[idx];
    options.onTurnStart?.(idx);

    let turnCompleted = false;
    const turnAccent: SpeechAccent = turn.accent ?? 'en-GB';
    const turnAudioUrl =
      turn.audioUrl ??
      resolveStaticAudioUrl({
        audioKey: turn.audioKey,
        text: turn.text,
        accent: turnAccent,
        scope: 'listening',
        allowAccentFallback: true
      });

    if (turnAudioUrl && preferredAudioSource !== 'offline_only') {
      try {
        const outcome = await playCachedOrFetchAudio(
          turnAudioUrl,
          rate,
          controller.signal,
          sessionId,
          true,
          'static'
        );
        if (outcome === 'cancelled' || sessionId !== activeSessionId || controller.signal.aborted) {
          return 'cancelled';
        }
        if (outcome === 'cache' || outcome === 'static') {
          turnCompleted = true;
        }
      } catch (err) {
        if (isAbortError(err) || sessionId !== activeSessionId || controller.signal.aborted) {
          return 'cancelled';
        }
      }
    }

    if (!turnCompleted) {
      const result = await runtime.speakWebSpeechAsync(
        turn.text.trim(),
        turn.accent ?? 'en-US',
        rate,
        clampRate(turn.pitch ?? 1.0),
        controller.signal,
        options.onUnsupported
      );

      if (sessionId !== activeSessionId || controller.signal.aborted || result === 'cancelled') {
        return 'cancelled';
      }
      if (result === 'unsupported' || result === 'failed') {
        return result;
      }
    }

    if (idx < validTurns.length - 1) {
      const ok = await waitWithAbort(pauseMs, controller.signal);
      if (!ok || sessionId !== activeSessionId) {
        return 'cancelled';
      }
    }
  }

  return 'completed';
}

export async function getAudioCacheStats(): Promise<AudioCacheStats> {
  return runtime.cache.getStats();
}

export async function clearAudioCache(): Promise<void> {
  await runtime.cache.clear();
}
