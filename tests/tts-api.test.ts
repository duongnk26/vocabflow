import { describe, expect, it, vi } from 'vitest';
import {
  buildLiveTtsSsml,
  buildTtsCacheKey,
  escapeSsmlXml,
  extractClientIp,
  GoogleTtsError,
  isAllowedTtsRequestOrigin,
  isTtsConfigured,
  MAX_TTS_TEXT_LENGTH,
  SlidingWindowRateLimiter,
  synthesizeGoogleNeuralTts,
  TtsMemoryCache,
  validateTtsRequest
} from '../server/tts';

describe('server/tts validateTtsRequest', () => {
  it('accepts valid requests, normalizes whitespace, and applies default accent/voice', () => {
    const res = validateTtsRequest({ text: '  Regular   exercise\nbuilds stamina.  ' });
    expect(res).toEqual({
      ok: true,
      text: 'Regular exercise builds stamina.',
      accent: 'en-GB',
      voice: 'en-GB-Neural2-A'
    });
  });

  it('supports en-GB, en-US, en-AU accents and matching whitelisted voices', () => {
    expect(
      validateTtsRequest({ text: 'Hello', accent: 'en-US', voice: 'en-US-Neural2-D' })
    ).toEqual({
      ok: true,
      text: 'Hello',
      accent: 'en-US',
      voice: 'en-US-Neural2-D'
    });

    expect(
      validateTtsRequest({ text: 'Gday', accent: 'en-AU', voice: 'en-AU-Neural2-B' })
    ).toEqual({
      ok: true,
      text: 'Gday',
      accent: 'en-AU',
      voice: 'en-AU-Neural2-B'
    });
  });

  it('rejects empty text, oversized text, unsupported accent, and mismatched voice', () => {
    expect(validateTtsRequest({}).ok).toBe(false);
    expect(validateTtsRequest({ text: '   ' }).ok).toBe(false);
    expect(validateTtsRequest({ text: 'a'.repeat(MAX_TTS_TEXT_LENGTH + 1) }).ok).toBe(false);
    expect(validateTtsRequest({ text: 'Hello', accent: 'fr-FR' }).ok).toBe(false);
    expect(
      validateTtsRequest({ text: 'Hello', accent: 'en-US', voice: 'en-GB-Neural2-A' }).ok
    ).toBe(false);
    expect(
      validateTtsRequest({ text: 'Hello', accent: 'en-GB', voice: 'unknown-voice' }).ok
    ).toBe(false);
  });
});

describe('server/tts SSML and cache key helpers', () => {
  it('escapes XML special characters safely in SSML', () => {
    expect(escapeSsmlXml(`Tom & Jerry <"hi"> 'ok'`)).toBe(
      'Tom &amp; Jerry &lt;&quot;hi&quot;&gt; &apos;ok&apos;'
    );
    expect(buildLiveTtsSsml('  A & B  ')).toBe('<speak>A &amp; B</speak>');
  });

  it('produces stable cache keys normalized on whitespace', () => {
    expect(buildTtsCacheKey('Hello  world', 'en-GB', 'en-GB-Neural2-A')).toBe(
      buildTtsCacheKey('  Hello world  ', 'en-GB', 'en-GB-Neural2-A')
    );
    expect(buildTtsCacheKey('Hello world', 'en-GB', 'en-GB-Neural2-A')).not.toBe(
      buildTtsCacheKey('Hello world', 'en-US', 'en-US-Neural2-F')
    );
  });
});

describe('server/tts origin checks and client IP extraction', () => {
  it('allows same-origin, same-site, missing origin, and localhost requests', () => {
    expect(isAllowedTtsRequestOrigin({})).toBe(true);
    expect(
      isAllowedTtsRequestOrigin({
        'sec-fetch-site': 'same-origin',
        origin: 'https://vocabflow.app',
        host: 'vocabflow.app'
      })
    ).toBe(true);
    expect(
      isAllowedTtsRequestOrigin({
        origin: 'http://localhost:5173',
        host: 'vocabflow.vercel.app'
      })
    ).toBe(true);
    expect(
      isAllowedTtsRequestOrigin(
        {
          origin: 'https://custom.vocabflow.app',
          host: 'internal.vercel.app'
        },
        { BETTER_AUTH_URL: 'https://custom.vocabflow.app' }
      )
    ).toBe(true);
  });

  it('blocks cross-site and foreign origin requests', () => {
    expect(
      isAllowedTtsRequestOrigin({
        'sec-fetch-site': 'cross-site',
        origin: 'https://evil.example',
        host: 'vocabflow.app'
      })
    ).toBe(false);
    expect(
      isAllowedTtsRequestOrigin({
        origin: 'https://evil.example',
        host: 'vocabflow.app'
      })
    ).toBe(false);
  });

  it('extracts first IP from x-forwarded-for or falls back to x-real-ip / unknown', () => {
    expect(extractClientIp({ 'x-forwarded-for': '203.0.113.10, 10.0.0.1' })).toBe('203.0.113.10');
    expect(extractClientIp({ 'x-real-ip': '198.51.100.7' })).toBe('198.51.100.7');
    expect(extractClientIp({})).toBe('unknown');
  });
});

describe('server/tts TtsMemoryCache', () => {
  it('evicts least-recently-used entries when maxEntries or maxBytes is exceeded', () => {
    const cache = new TtsMemoryCache({ maxEntries: 2, maxBytes: 10 });
    cache.set('k1', Buffer.alloc(4, 1));
    cache.set('k2', Buffer.alloc(4, 2));
    // Touch k1 so k2 becomes LRU
    expect(cache.get('k1')?.[0]).toBe(1);

    cache.set('k3', Buffer.alloc(4, 3));
    expect(cache.size).toBe(2);
    expect(cache.get('k2')).toBeNull();
    expect(cache.get('k1')).not.toBeNull();
    expect(cache.get('k3')).not.toBeNull();

    // Byte limit eviction
    cache.set('k4', Buffer.alloc(7, 4));
    expect(cache.bytes).toBeLessThanOrEqual(10);
    expect(cache.get('k4')?.[0]).toBe(4);
  });
});

describe('server/tts SlidingWindowRateLimiter', () => {
  it('allows up to maxRequests inside window, returns retryAfterSec when exceeded, then resets', () => {
    let now = 1_000_000;
    const limiter = new SlidingWindowRateLimiter({
      maxRequests: 2,
      windowMs: 60_000,
      now: () => now
    });

    expect(limiter.check('1.1.1.1')).toEqual({ allowed: true, retryAfterSec: 0 });
    now += 10_000;
    expect(limiter.check('1.1.1.1')).toEqual({ allowed: true, retryAfterSec: 0 });

    const blocked = limiter.check('1.1.1.1');
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBe(50);

    // Other IP is unaffected
    expect(limiter.check('2.2.2.2').allowed).toBe(true);

    // After window elapses past first hit, request is allowed again
    now += 50_001;
    expect(limiter.check('1.1.1.1').allowed).toBe(true);
  });
});

describe('server/tts synthesizeGoogleNeuralTts', () => {
  it('detects configuration from environment cleanly', () => {
    expect(isTtsConfigured({})).toBe(false);
    expect(isTtsConfigured({ GOOGLE_CLOUD_TTS_API_KEY: '   ' })).toBe(false);
    expect(isTtsConfigured({ GOOGLE_CLOUD_TTS_API_KEY: 'test-key' })).toBe(true);
  });

  it('sends Neural2 SSML request and decodes base64 MP3 buffer', async () => {
    const fakeMp3 = Buffer.from('FAKE_MP3_BYTES');
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      expect(body).toEqual({
        input: { ssml: '<speak>Tom &amp; Jerry</speak>' },
        voice: { languageCode: 'en-GB', name: 'en-GB-Neural2-A' },
        audioConfig: {
          audioEncoding: 'MP3',
          speakingRate: 1.0,
          sampleRateHertz: 24000
        }
      });
      return new Response(JSON.stringify({ audioContent: fakeMp3.toString('base64') }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    });

    const out = await synthesizeGoogleNeuralTts({
      text: 'Tom & Jerry',
      accent: 'en-GB',
      voice: 'en-GB-Neural2-A',
      apiKey: 'secret-key-123',
      fetchFn: fetchMock as unknown as typeof fetch
    });

    expect(out.equals(fakeMp3)).toBe(true);
  });

  it('redacts API key from error messages on HTTP failures', async () => {
    const secret = 'AIzaSECRET_KEY_XYZ';
    const fetchMock = vi.fn(
      async () => new Response(`Invalid key ${secret}`, { status: 403 })
    );

    await expect(
      synthesizeGoogleNeuralTts({
        text: 'Hello',
        accent: 'en-GB',
        voice: 'en-GB-Neural2-A',
        apiKey: secret,
        fetchFn: fetchMock as unknown as typeof fetch
      })
    ).rejects.toThrow(GoogleTtsError);

    try {
      await synthesizeGoogleNeuralTts({
        text: 'Hello',
        accent: 'en-GB',
        voice: 'en-GB-Neural2-A',
        apiKey: secret,
        fetchFn: fetchMock as unknown as typeof fetch
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      expect(msg).not.toContain(secret);
      expect(msg).toContain('[REDACTED]');
    }
  });
});
