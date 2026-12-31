import crypto from 'node:crypto';

export const MAX_TTS_TEXT_LENGTH = 320;
export const TTS_SAMPLE_RATE_HERTZ = 24000;
export const TTS_DEFAULT_SPEAKING_RATE = 1.0;

export const SUPPORTED_TTS_ACCENTS = ['en-GB', 'en-US', 'en-AU'] as const;
export type TtsAccent = (typeof SUPPORTED_TTS_ACCENTS)[number];

export const DEFAULT_VOICE_BY_ACCENT: Record<TtsAccent, string> = {
  'en-GB': 'en-GB-Neural2-A',
  'en-US': 'en-US-Neural2-F',
  'en-AU': 'en-AU-Neural2-A'
};

export const ALLOWED_TTS_VOICES: Record<TtsAccent, readonly string[]> = {
  'en-GB': ['en-GB-Neural2-A', 'en-GB-Neural2-B', 'en-GB-Neural2-F'],
  'en-US': ['en-US-Neural2-F', 'en-US-Neural2-D'],
  'en-AU': ['en-AU-Neural2-A', 'en-AU-Neural2-B']
};

export type TtsValidationResult =
  | {
      ok: true;
      text: string;
      accent: TtsAccent;
      voice: string;
    }
  | {
      ok: false;
      status: 400;
      error: string;
    };

export function normalizeTtsText(raw: string): string {
  return String(raw ?? '').trim().replace(/\s+/g, ' ');
}

export function isSupportedTtsAccent(value: string): value is TtsAccent {
  return (SUPPORTED_TTS_ACCENTS as readonly string[]).includes(value);
}

export function validateTtsRequest(params: {
  text?: unknown;
  accent?: unknown;
  voice?: unknown;
}): TtsValidationResult {
  const rawText = Array.isArray(params.text) ? params.text[0] : params.text;
  if (typeof rawText !== 'string') {
    return { ok: false, status: 400, error: 'Missing text parameter.' };
  }

  const text = normalizeTtsText(rawText);
  if (!text) {
    return { ok: false, status: 400, error: 'Text parameter cannot be empty.' };
  }
  if (text.length > MAX_TTS_TEXT_LENGTH) {
    return {
      ok: false,
      status: 400,
      error: `Text parameter exceeds maximum length of ${MAX_TTS_TEXT_LENGTH} characters.`
    };
  }

  const rawAccent = Array.isArray(params.accent) ? params.accent[0] : params.accent;
  const accentInput =
    typeof rawAccent === 'string' && rawAccent.trim() ? rawAccent.trim() : 'en-GB';
  if (!isSupportedTtsAccent(accentInput)) {
    return {
      ok: false,
      status: 400,
      error: `Unsupported accent "${accentInput}". Supported: ${SUPPORTED_TTS_ACCENTS.join(', ')}.`
    };
  }
  const accent: TtsAccent = accentInput;

  const rawVoice = Array.isArray(params.voice) ? params.voice[0] : params.voice;
  let voice = DEFAULT_VOICE_BY_ACCENT[accent];
  if (typeof rawVoice === 'string' && rawVoice.trim()) {
    const requestedVoice = rawVoice.trim();
    const allowedForAccent = ALLOWED_TTS_VOICES[accent];
    if (!allowedForAccent.includes(requestedVoice)) {
      return {
        ok: false,
        status: 400,
        error: `Unsupported voice "${requestedVoice}" for accent "${accent}".`
      };
    }
    voice = requestedVoice;
  }

  return { ok: true, text, accent, voice };
}

export function escapeSsmlXml(text: string): string {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function buildLiveTtsSsml(text: string): string {
  return `<speak>${escapeSsmlXml(normalizeTtsText(text))}</speak>`;
}

export function buildTtsCacheKey(text: string, accent: TtsAccent, voice: string): string {
  return crypto
    .createHash('sha256')
    .update(`${voice}|${accent}|${normalizeTtsText(text)}`)
    .digest('hex');
}

function getHeaderValue(
  headers: Record<string, string | string[] | undefined>,
  name: string
): string | null {
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (typeof direct === 'string') return direct.trim();
  if (Array.isArray(direct) && typeof direct[0] === 'string') return direct[0].trim();
  return null;
}

function extractHost(urlOrHost: string | null): string | null {
  if (!urlOrHost) return null;
  const trimmed = urlOrHost.split(',')[0]?.trim();
  if (!trimmed) return null;
  try {
    if (trimmed.includes('://')) {
      return new URL(trimmed).host.toLowerCase();
    }
    return trimmed.toLowerCase();
  } catch {
    return null;
  }
}

function isLocalhostHost(host: string): boolean {
  const hostname = host.split(':')[0]?.toLowerCase() ?? '';
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

export function isAllowedTtsRequestOrigin(
  headers: Record<string, string | string[] | undefined>,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  const secFetchSite = getHeaderValue(headers, 'sec-fetch-site')?.toLowerCase();
  if (secFetchSite === 'cross-site') {
    return false;
  }

  const origin = getHeaderValue(headers, 'origin');
  if (!origin) {
    return true;
  }

  const originHost = extractHost(origin);
  if (!originHost) {
    return false;
  }

  if (isLocalhostHost(originHost)) {
    return true;
  }

  const forwardedHost = extractHost(getHeaderValue(headers, 'x-forwarded-host'));
  const host = extractHost(getHeaderValue(headers, 'host'));
  const configuredAuthHost = extractHost(env.BETTER_AUTH_URL ?? null);

  if (forwardedHost && originHost === forwardedHost) return true;
  if (host && originHost === host) return true;
  if (configuredAuthHost && originHost === configuredAuthHost) return true;

  return false;
}

export function extractClientIp(
  headers: Record<string, string | string[] | undefined>
): string {
  const forwarded = getHeaderValue(headers, 'x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = getHeaderValue(headers, 'x-real-ip');
  if (realIp) return realIp;
  return 'unknown';
}

export interface TtsMemoryCacheOptions {
  maxEntries?: number;
  maxBytes?: number;
}

export class TtsMemoryCache {
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly store = new Map<string, Buffer>();
  private totalBytes = 0;

  constructor(options: TtsMemoryCacheOptions = {}) {
    this.maxEntries = options.maxEntries ?? 100;
    this.maxBytes = options.maxBytes ?? 12 * 1024 * 1024; // 12 MB
  }

  get(key: string): Buffer | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    // Refresh recency (Map preserves insertion order)
    this.store.delete(key);
    this.store.set(key, entry);
    return entry;
  }

  set(key: string, value: Buffer): void {
    if (value.length === 0 || value.length > this.maxBytes) return;

    const existing = this.store.get(key);
    if (existing) {
      this.totalBytes -= existing.length;
      this.store.delete(key);
    }

    this.store.set(key, value);
    this.totalBytes += value.length;

    while (this.store.size > this.maxEntries || this.totalBytes > this.maxBytes) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      const oldestBuf = this.store.get(oldestKey);
      this.store.delete(oldestKey);
      if (oldestBuf) {
        this.totalBytes -= oldestBuf.length;
      }
    }
  }

  get size(): number {
    return this.store.size;
  }

  get bytes(): number {
    return this.totalBytes;
  }

  clear(): void {
    this.store.clear();
    this.totalBytes = 0;
  }
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec: number;
}

export class SlidingWindowRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly nowFn: () => number;
  private readonly hits = new Map<string, number[]>();

  constructor(
    options: { maxRequests?: number; windowMs?: number; now?: () => number } = {}
  ) {
    this.maxRequests = options.maxRequests ?? 40;
    this.windowMs = options.windowMs ?? 60_000;
    this.nowFn = options.now ?? (() => Date.now());
  }

  check(key: string): RateLimitResult {
    const now = this.nowFn();
    const cutoff = now - this.windowMs;
    const prev = this.hits.get(key) ?? [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= this.maxRequests) {
      const oldest = active[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      this.hits.set(key, active);
      return { allowed: false, retryAfterSec };
    }

    active.push(now);
    this.hits.set(key, active);

    // Opportunistic cleanup so idle IPs don't grow unboundedly
    if (this.hits.size > 500) {
      for (const [entryKey, timestamps] of this.hits.entries()) {
        const filtered = timestamps.filter((ts) => ts > cutoff);
        if (filtered.length === 0) {
          this.hits.delete(entryKey);
        } else {
          this.hits.set(entryKey, filtered);
        }
      }
    }

    return { allowed: true, retryAfterSec: 0 };
  }

  clear(): void {
    this.hits.clear();
  }
}

export function isTtsConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.GOOGLE_CLOUD_TTS_API_KEY?.trim());
}

export interface SynthesizeGoogleNeuralTtsOptions {
  text: string;
  accent: TtsAccent;
  voice: string;
  apiKey: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export class GoogleTtsError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = 'GoogleTtsError';
    this.status = status;
  }
}

export async function synthesizeGoogleNeuralTts(
  options: SynthesizeGoogleNeuralTtsOptions
): Promise<Buffer> {
  const {
    text,
    accent,
    voice,
    apiKey,
    fetchFn = fetch,
    timeoutMs = 8000
  } = options;

  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new GoogleTtsError('TTS service not configured', 503);
  }

  const endpoint = `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(trimmedKey)}`;
  const ssml = buildLiveTtsSsml(text);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8'
      },
      body: JSON.stringify({
        input: { ssml },
        voice: {
          languageCode: accent,
          name: voice
        },
        audioConfig: {
          audioEncoding: 'MP3',
          speakingRate: TTS_DEFAULT_SPEAKING_RATE,
          sampleRateHertz: TTS_SAMPLE_RATE_HERTZ
        }
      }),
      signal: controller.signal
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'network error';
    throw new GoogleTtsError(
      `Google TTS request failed: ${rawMsg.replaceAll(trimmedKey, '[REDACTED]')}`,
      502
    );
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    const safeBody = bodyText.replaceAll(trimmedKey, '[REDACTED]').slice(0, 240);
    const status = res.status === 429 ? 429 : 502;
    throw new GoogleTtsError(`Google TTS HTTP ${res.status}: ${safeBody}`, status);
  }

  const data = (await res.json()) as { audioContent?: unknown };
  if (!data || typeof data.audioContent !== 'string' || data.audioContent.length === 0) {
    throw new GoogleTtsError('Google TTS returned empty audioContent', 502);
  }

  const buffer = Buffer.from(data.audioContent, 'base64');
  if (buffer.length === 0) {
    throw new GoogleTtsError('Google TTS decoded empty audio buffer', 502);
  }

  return buffer;
}
