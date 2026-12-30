import type { AccentPreference, AudioSourcePreference } from '../types/vocab';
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

export const DICTIONARY_API_BASE = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
export const LOOKUP_TIMEOUT_MS = 2500;
export const AUDIO_FETCH_TIMEOUT_MS = 3000;

export interface SpeakOptions {
  accent?: AccentPreference;
  rate?: number;
  pos?: string;
  ipa?: string;
  audioSource?: AudioSourcePreference;
  onUnsupported?: (msg: string) => void;
}

export interface SpeakResult {
  source: 'cache' | 'online' | 'webspeech' | 'cancelled' | 'unsupported';
  audioUrl?: string | null;
}

export interface SpeechTurn {
  text: string;
  accent?: AccentPreference;
  pitch?: number;
}

export interface SpeakSequenceOptions {
  rate?: number;
  pauseMs?: number;
  onTurnStart?: (index: number) => void;
  onUnsupported?: (msg: string) => void;
}

export type SpeakSequenceResult = 'completed' | 'cancelled' | 'unsupported';

export interface TtsRuntimeOverrides {
  fetchFn?: typeof fetch;
  cache?: AudioCacheManager;
  isOnline?: () => boolean;
  playAudio?: (src: string, rate: number, signal: AbortSignal) => Promise<void>;
  speakWebSpeech?: (
    text: string,
    accent: AccentPreference,
    rate: number,
    onUnsupported?: (msg: string) => void
  ) => boolean;
  speakWebSpeechAsync?: (
    text: string,
    accent: AccentPreference,
    rate: number,
    pitch: number,
    signal: AbortSignal,
    onUnsupported?: (msg: string) => void
  ) => Promise<SpeakSequenceResult>;
  lookupTimeoutMs?: number;
  audioFetchTimeoutMs?: number;
}

interface ActiveRuntime {
  fetchFn: typeof fetch | null;
  cache: AudioCacheManager;
  isOnline: () => boolean;
  playAudio: (src: string, rate: number, signal: AbortSignal) => Promise<void>;
  speakWebSpeech: (
    text: string,
    accent: AccentPreference,
    rate: number,
    onUnsupported?: (msg: string) => void
  ) => boolean;
  speakWebSpeechAsync: (
    text: string,
    accent: AccentPreference,
    rate: number,
    pitch: number,
    signal: AbortSignal,
    onUnsupported?: (msg: string) => void
  ) => Promise<SpeakSequenceResult>;
  lookupTimeoutMs: number;
  audioFetchTimeoutMs: number;
}

let preferredAudioSource: AudioSourcePreference = 'online_first';
let activeSessionId = 0;
let activeAbortController: AbortController | null = null;
let sharedAudioEl: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;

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

function stopAudioElement(): void {
  if (sharedAudioEl) {
    try {
      sharedAudioEl.pause();
      sharedAudioEl.currentTime = 0;
      sharedAudioEl.removeAttribute('src');
    } catch {
      // ignore
    }
  }
  revokeActiveObjectUrl();
}

function defaultPlayAudio(src: string, rate: number, signal: AbortSignal): Promise<void> {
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
            // Playback started; resolve immediately so callers aren't blocked waiting for audio end
            // Keep listeners clean on abort/error
            cleanup();
            resolve();
          },
          (err: unknown) => {
            cleanup();
            reject(err);
          }
        );
      } else {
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
  accent: AccentPreference = 'en-US',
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
    const preferred =
      voices.find((v) => v.lang === accent && !v.localService) ||
      voices.find((v) => v.lang === accent) ||
      voices.find((v) => v.lang.startsWith('en'));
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
  accent: AccentPreference = 'en-US',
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
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = accent;
      utterance.rate = clampRate(rate);
      utterance.pitch = clampRate(pitch);

      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => v.lang === accent && !v.localService) ||
        voices.find((v) => v.lang === accent) ||
        voices.find((v) => v.lang.startsWith('en'));
      if (preferred) utterance.voice = preferred;

      utterance.onend = () => finish('completed');
      utterance.onerror = () => finish(signal.aborted ? 'cancelled' : 'completed');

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
    audioFetchTimeoutMs: AUDIO_FETCH_TIMEOUT_MS
  };
}

let runtime: ActiveRuntime = createDefaultRuntime();

export function __setTtsRuntimeForTests(overrides: TtsRuntimeOverrides): void {
  runtime = {
    ...createDefaultRuntime(),
    ...overrides
  };
  inFlightLookups.clear();
  inFlightBlobFetches.clear();
}

export function __resetTtsRuntimeForTests(): void {
  stopSpeaking();
  preferredAudioSource = 'online_first';
  runtime = createDefaultRuntime();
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
  accent: AccentPreference,
  pos?: string,
  ipa?: string,
  signal?: AbortSignal
): Promise<string | null> {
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

async function fetchAndCacheAudioBlob(
  audioUrl: string,
  signal?: AbortSignal
): Promise<{ blob: Blob | null; corsBlocked: boolean }> {
  const existing = inFlightBlobFetches.get(audioUrl);
  if (existing) {
    const blob = await existing;
    return { blob, corsBlocked: false };
  }

  let corsBlocked = false;
  const fetchPromise = (async (): Promise<Blob | null> => {
    try {
      const res = await fetchWithTimeout(audioUrl, runtime.audioFetchTimeoutMs, signal);
      if (!res.ok) return null;
      const blob = await res.blob();
      if (blob.size <= 0) return null;
      await runtime.cache.putAudioBlob(audioUrl, blob, res.headers?.get?.('content-type') || 'audio/mpeg');
      return blob;
    } catch (err) {
      if (err instanceof TypeError) {
        corsBlocked = true;
      }
      return null;
    } finally {
      inFlightBlobFetches.delete(audioUrl);
    }
  })();

  inFlightBlobFetches.set(audioUrl, fetchPromise);
  const blob = await fetchPromise;
  return { blob, corsBlocked };
}

function isAbortError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError');
}

function normalizeSpeakArgs(
  accentOrOptions?: AccentPreference | SpeakOptions,
  rate?: number,
  onUnsupported?: (msg: string) => void
): Required<Pick<SpeakOptions, 'accent' | 'rate' | 'audioSource'>> &
  Pick<SpeakOptions, 'pos' | 'ipa' | 'onUnsupported'> {
  if (accentOrOptions && typeof accentOrOptions === 'object') {
    return {
      accent: accentOrOptions.accent ?? 'en-US',
      rate: clampRate(accentOrOptions.rate ?? 1.0),
      pos: accentOrOptions.pos,
      ipa: accentOrOptions.ipa,
      audioSource: accentOrOptions.audioSource ?? preferredAudioSource,
      onUnsupported: accentOrOptions.onUnsupported
    };
  }
  return {
    accent: accentOrOptions ?? 'en-US',
    rate: clampRate(rate ?? 1.0),
    audioSource: preferredAudioSource,
    onUnsupported
  };
}

/**
 * Speak text using natural dictionary audio when online/cached (for single words),
 * with POS-aware homograph selection and instant fallback to Web Speech API.
 * Never rejects; safe to call fire-and-forget.
 */
export async function speakText(
  text: string,
  accentOrOptions?: AccentPreference | SpeakOptions,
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
  const sessionId = activeSessionId;
  const controller = new AbortController();
  activeAbortController = controller;

  const fallbackToWebSpeech = (): SpeakResult => {
    if (sessionId !== activeSessionId) return { source: 'cancelled' };
    const speechText = resolveWebSpeechText(trimmed, opts.pos, opts.ipa);
    const ok = runtime.speakWebSpeech(speechText, opts.accent, opts.rate, opts.onUnsupported);
    return { source: ok ? 'webspeech' : 'unsupported' };
  };

  if (opts.audioSource === 'offline_only' || !isDictionaryLookupEligible(trimmed)) {
    return fallbackToWebSpeech();
  }

  try {
    const audioUrl = await resolveDictionaryAudioUrl(
      trimmed,
      opts.accent,
      opts.pos,
      opts.ipa,
      controller.signal
    );

    if (sessionId !== activeSessionId) return { source: 'cancelled' };
    if (!audioUrl) {
      return fallbackToWebSpeech();
    }

    // 1. Try cached audio blob first (works offline too!)
    const cachedBlob = await runtime.cache.getAudioBlob(audioUrl);
    if (sessionId !== activeSessionId) return { source: 'cancelled' };

    if (cachedBlob) {
      revokeActiveObjectUrl();
      const src =
        typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
          ? URL.createObjectURL(cachedBlob)
          : audioUrl;
      if (src.startsWith('blob:')) {
        activeObjectUrl = src;
      }
      try {
        await runtime.playAudio(src, opts.rate, controller.signal);
        return { source: 'cache', audioUrl };
      } catch (err) {
        if (isAbortError(err) || sessionId !== activeSessionId) {
          return { source: 'cancelled' };
        }
        return fallbackToWebSpeech();
      }
    }

    // 2. Not cached locally: if offline, fall back immediately
    if (!runtime.isOnline()) {
      return fallbackToWebSpeech();
    }

    // 3. Fetch MP3, cache it, and play
    const { blob, corsBlocked } = await fetchAndCacheAudioBlob(audioUrl, controller.signal);
    if (sessionId !== activeSessionId) return { source: 'cancelled' };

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
        await runtime.playAudio(src, opts.rate, controller.signal);
        return { source: 'online', audioUrl };
      } catch (err) {
        if (isAbortError(err) || sessionId !== activeSessionId) {
          return { source: 'cancelled' };
        }
        return fallbackToWebSpeech();
      }
    }

    // 4. If CORS blocked blob fetch, try direct HTMLAudioElement playback
    if (corsBlocked) {
      try {
        await runtime.playAudio(audioUrl, opts.rate, controller.signal);
        return { source: 'online', audioUrl };
      } catch (err) {
        if (isAbortError(err) || sessionId !== activeSessionId) {
          return { source: 'cancelled' };
        }
        return fallbackToWebSpeech();
      }
    }

    return fallbackToWebSpeech();
  } catch (err) {
    if (isAbortError(err) || sessionId !== activeSessionId) {
      return { source: 'cancelled' };
    }
    return fallbackToWebSpeech();
  }
}

/**
 * Quietly prefetch dictionary metadata + audio blob for upcoming words
 * so tapping "Phát âm" or "Chậm" plays instantaneously from local cache.
 */
export async function prefetchPronunciation(
  word: string,
  options?: {
    accent?: AccentPreference;
    pos?: string;
    ipa?: string;
    audioSource?: AudioSourcePreference;
  }
): Promise<void> {
  const trimmed = (word ?? '').trim();
  const audioSource = options?.audioSource ?? preferredAudioSource;
  if (
    audioSource === 'offline_only' ||
    !isDictionaryLookupEligible(trimmed) ||
    !runtime.isOnline()
  ) {
    return;
  }

  const accent = options?.accent ?? 'en-US';
  try {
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
    if (result === 'unsupported') {
      return 'unsupported';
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
