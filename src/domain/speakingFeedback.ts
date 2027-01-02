import type { AccentPreference } from '../types/vocab';

export const SPEAKING_FEEDBACK_ENDPOINT = '/api/speaking-feedback';

export type SpeakingFeedbackErrorCode =
  | 'offline'
  | 'not_configured'
  | 'rate_limited'
  | 'too_large'
  | 'invalid_audio'
  | 'provider_error';

export interface ShadowingWordFeedback {
  word: string;
  status: 'correct' | 'warning' | 'missing';
  noteVi?: string;
}

export interface ShadowingFeedback {
  mode: 'shadowing';
  overallScore: number;
  verdictLabel: string;
  transcript: string;
  wpm: number;
  words: ShadowingWordFeedback[];
  pronunciationTipsVi: string[];
  encouragementVi: string;
  modelUsed: string;
}

export interface SpeakingRubricScores {
  fluency: number;
  lexical: number;
  grammar: number;
  pronunciation: number;
}

export interface SpeakingUpgradedSentence {
  original: string;
  upgraded: string;
  reasonVi: string;
}

export interface SpeakingFeedback {
  mode: 'speaking';
  estimatedBand: number;
  scores: SpeakingRubricScores;
  transcript: string;
  wordCount: number;
  wpm: number;
  detectedCollocations: string[];
  strengthsVi: string[];
  improvementsVi: string[];
  upgradedSentences: SpeakingUpgradedSentence[];
  modelUsed: string;
}

export class SpeakingFeedbackError extends Error {
  readonly code: SpeakingFeedbackErrorCode;

  constructor(code: SpeakingFeedbackErrorCode, message?: string) {
    super(message ?? getSpeakingFeedbackErrorMessage(code));
    this.name = 'SpeakingFeedbackError';
    this.code = code;
  }
}

export function getSpeakingFeedbackErrorMessage(code: SpeakingFeedbackErrorCode): string {
  switch (code) {
    case 'offline':
      return 'Bạn đang ngoại tuyến. Hãy kết nối mạng để AI chấm phát âm nhé.';
    case 'not_configured':
      return 'Tính năng chấm AI chưa được kích hoạt trên môi trường này. Bạn vẫn có thể nghe lại và so sánh bình thường.';
    case 'rate_limited':
      return 'Bạn đang gửi yêu cầu hơi nhanh. Thử lại sau khoảng 1 phút nhé.';
    case 'too_large':
      return 'Bản ghi hơi dài để gửi chấm nhanh (tối đa 3 MB). Bạn thử ghi ngắn hơn nhé.';
    case 'invalid_audio':
      return 'Bản ghi quá ngắn hoặc chưa rõ tiếng. Hãy đọc rõ hơn và thu lại nhé.';
    case 'provider_error':
    default:
      return 'Chưa phân tích được bản ghi lúc này. Bạn thử bấm lại sau ít giây nhé.';
  }
}

export function getWpmAssessment(wpm: number): {
  labelVi: string;
  tone: 'emerald' | 'amber' | 'sky';
} {
  if (wpm <= 0) {
    return { labelVi: 'Đang đo', tone: 'sky' };
  }
  if (wpm < 100) {
    return { labelVi: 'Hơi chậm', tone: 'amber' };
  }
  if (wpm <= 165) {
    return { labelVi: 'Tốc độ tự nhiên', tone: 'emerald' };
  }
  return { labelVi: 'Hơi nhanh', tone: 'amber' };
}

export function getShadowingScoreTone(score: number): 'emerald' | 'amber' | 'rose' {
  if (score >= 82) return 'emerald';
  if (score >= 60) return 'amber';
  return 'rose';
}

export function getBandTone(band: number): 'emerald' | 'indigo' | 'amber' {
  if (band >= 6.5) return 'emerald';
  if (band >= 5.5) return 'indigo';
  return 'amber';
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Failed to encode audio blob'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('Failed to read audio blob'));
    reader.readAsDataURL(blob);
  });
}

async function postSpeakingFeedback<T>(payload: Record<string, unknown>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new SpeakingFeedbackError('offline');
  }

  let res: Response;
  try {
    res = await fetch(SPEAKING_FEEDBACK_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  } catch {
    throw new SpeakingFeedbackError('provider_error');
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    // Plain vite dev SPA fallback returns HTML for /api/*
    if (res.status === 404 || contentType.includes('text/html')) {
      throw new SpeakingFeedbackError('not_configured');
    }
    throw new SpeakingFeedbackError('provider_error');
  }

  const data = (await res.json().catch(() => ({}))) as { code?: string; error?: string };

  if (!res.ok) {
    if (res.status === 503 || res.status === 404 || data.code === 'not_configured') {
      throw new SpeakingFeedbackError('not_configured');
    }
    if (res.status === 429 || data.code === 'rate_limited') {
      throw new SpeakingFeedbackError('rate_limited');
    }
    if (res.status === 413) {
      throw new SpeakingFeedbackError('too_large');
    }
    if (res.status === 400) {
      throw new SpeakingFeedbackError('invalid_audio');
    }
    throw new SpeakingFeedbackError('provider_error');
  }

  return data as T;
}

export async function requestShadowingFeedback(params: {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  targetText: string;
  targetType: 'word' | 'sentence';
  accent: AccentPreference;
}): Promise<ShadowingFeedback> {
  const audioBase64 = await blobToBase64(params.blob);
  return postSpeakingFeedback<ShadowingFeedback>({
    mode: 'shadowing',
    audioBase64,
    mimeType: params.mimeType || params.blob.type || 'audio/webm',
    durationMs: params.durationMs,
    targetText: params.targetText,
    targetType: params.targetType,
    accent: params.accent
  });
}

export async function requestSpeakingFeedback(params: {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  part: 'part2' | 'part3';
  prompt: string;
  bullets?: readonly string[];
  targetCollocations?: readonly string[];
  targetBand?: '5.0' | '5.5' | '6.0';
  accent: AccentPreference;
}): Promise<SpeakingFeedback> {
  const audioBase64 = await blobToBase64(params.blob);
  return postSpeakingFeedback<SpeakingFeedback>({
    mode: 'speaking',
    audioBase64,
    mimeType: params.mimeType || params.blob.type || 'audio/webm',
    durationMs: params.durationMs,
    part: params.part,
    prompt: params.prompt,
    bullets: params.bullets ? [...params.bullets] : [],
    targetCollocations: params.targetCollocations ? [...params.targetCollocations] : [],
    ...(params.targetBand ? { targetBand: params.targetBand } : {}),
    accent: params.accent
  });
}
