import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  GeminiFeedbackError,
  getGeminiModel,
  hasExplicitGeminiModel,
  isGeminiConfigured
} from '../server/speakingFeedback.js';
import {
  extractClientIp,
  isAllowedTtsRequestOrigin,
  SlidingWindowRateLimiter
} from '../server/tts.js';
import {
  callGeminiWritingFeedback,
  validateWritingFeedbackRequest
} from '../server/writingFeedback.js';

const rateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 15,
  windowMs: 60_000
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  if (!isAllowedTtsRequestOrigin(req.headers)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }

  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'AI writing feedback not configured',
      code: 'not_configured'
    });
    return;
  }

  const validation = validateWritingFeedbackRequest(req.body);
  if (!validation.ok) {
    res.status(validation.status).json({ error: validation.error });
    return;
  }

  const clientIp = extractClientIp(req.headers);
  const limit = rateLimiter.check(clientIp);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    res.status(429).json({
      error: 'Too many feedback requests. Please try again shortly.',
      code: 'rate_limited'
    });
    return;
  }

  try {
    const result = await callGeminiWritingFeedback({
      req: validation.data,
      apiKey: process.env.GEMINI_API_KEY ?? '',
      model: getGeminiModel(process.env, 'writing'),
      allowFallbackModels: !hasExplicitGeminiModel(process.env, 'writing')
    });

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(result);
  } catch (err) {
    if (err instanceof GeminiFeedbackError) {
      res.status(err.status).json({
        error:
          err.status === 429
            ? 'AI service is temporarily busy. Please try again shortly.'
            : 'Failed to analyze paragraph.',
        code: err.status === 429 ? 'rate_limited' : 'provider_error'
      });
      return;
    }
    res.status(502).json({
      error: 'Failed to analyze paragraph.',
      code: 'provider_error'
    });
  }
}
