import type { VercelRequest, VercelResponse } from '@vercel/node';
import { isDatabaseConfigured } from '../server/db/index.js';
import { getVapidConfig } from '../server/push.js';
import {
  getGeminiModel,
  getGeminiThinkingLevel,
  isGeminiConfigured
} from '../server/speakingFeedback.js';
import { isTtsConfigured } from '../server/tts.js';

export default function handler(_req: VercelRequest, res: VercelResponse): void {
  const dbConfigured = isDatabaseConfigured();
  const googleAuthEnabled = Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
  const vapid = getVapidConfig();
  res.status(200).json({
    ok: true,
    dbConfigured,
    googleAuthEnabled,
    pushConfigured: vapid !== null,
    vapidPublicKey: vapid?.publicKey ?? null,
    ttsConfigured: isTtsConfigured(),
    speakingFeedbackConfigured: isGeminiConfigured(),
    geminiModel: getGeminiModel(),
    geminiThinkingLevel: getGeminiThinkingLevel(),
    region: process.env.VERCEL_REGION ?? null
  });
}
