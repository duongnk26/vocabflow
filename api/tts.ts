import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  buildTtsCacheKey,
  extractClientIp,
  GoogleTtsError,
  isAllowedTtsRequestOrigin,
  isTtsConfigured,
  SlidingWindowRateLimiter,
  synthesizeGoogleNeuralTts,
  TtsMemoryCache,
  validateTtsRequest
} from '../server/tts.js';

const memoryCache = new TtsMemoryCache({
  maxEntries: 100,
  maxBytes: 12 * 1024 * 1024
});

const rateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 40,
  windowMs: 60_000
});

const CACHE_CONTROL_HEADER = 'public, max-age=86400, s-maxage=31536000, immutable';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  if (!isAllowedTtsRequestOrigin(req.headers)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }

  if (!isTtsConfigured()) {
    res.status(503).json({ error: 'TTS service not configured' });
    return;
  }

  if (req.method === 'HEAD') {
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).end();
    return;
  }

  const validation = validateTtsRequest({
    text: req.query.text,
    accent: req.query.accent,
    voice: req.query.voice
  });

  if (!validation.ok) {
    res.status(validation.status).json({ error: validation.error });
    return;
  }

  const { text, accent, voice } = validation;
  const cacheKey = buildTtsCacheKey(text, accent, voice);
  const cached = memoryCache.get(cacheKey);

  if (cached) {
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', String(cached.length));
    res.setHeader('Cache-Control', CACHE_CONTROL_HEADER);
    res.setHeader('X-TTS-Cache', 'HIT');
    res.setHeader('X-TTS-Voice', voice);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(cached);
    return;
  }

  const clientIp = extractClientIp(req.headers);
  const limit = rateLimiter.check(clientIp);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    res.status(429).json({ error: 'Too many TTS requests. Please try again shortly.' });
    return;
  }

  try {
    const audioBuffer = await synthesizeGoogleNeuralTts({
      text,
      accent,
      voice,
      apiKey: process.env.GOOGLE_CLOUD_TTS_API_KEY ?? ''
    });

    memoryCache.set(cacheKey, audioBuffer);

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', String(audioBuffer.length));
    res.setHeader('Cache-Control', CACHE_CONTROL_HEADER);
    res.setHeader('X-TTS-Cache', 'MISS');
    res.setHeader('X-TTS-Voice', voice);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(audioBuffer);
  } catch (err) {
    if (err instanceof GoogleTtsError) {
      res.status(err.status).json({
        error: err.status === 429 ? 'TTS provider rate limited' : 'TTS synthesis failed'
      });
      return;
    }
    res.status(502).json({ error: 'TTS synthesis failed' });
  }
}
