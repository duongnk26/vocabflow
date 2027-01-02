import type { ParagraphTaskType } from './writingParagraph';
import type { Task1Visual, WritingBand } from './writingTask2';

export const WRITING_FEEDBACK_ENDPOINT = '/api/writing-feedback';
export const MAX_WRITING_FEEDBACK_CACHE_ENTRIES = 20;

const writingFeedbackCache = new Map<string, WritingFeedback>();

export function clearWritingFeedbackCache(): void {
  writingFeedbackCache.clear();
}

export type WritingFeedbackErrorCode =
  | 'offline'
  | 'not_configured'
  | 'rate_limited'
  | 'too_large'
  | 'invalid_input'
  | 'provider_error';

export interface WritingRubricScores {
  taskResponse: number;
  coherence: number;
  lexical: number;
  grammar: number;
}

export interface WritingUpgradedSentence {
  original: string;
  upgraded: string;
  reasonVi: string;
}

export type WritingErrorTag =
  | 'word_form'
  | 'active_passive'
  | 'cohesion'
  | 'grammar_accuracy';

export const WRITING_ERROR_TAG_LABELS: Record<WritingErrorTag, string> = {
  word_form: 'Lỗi từ loại',
  active_passive: 'Chủ/Bị động',
  cohesion: 'Liên kết ý',
  grammar_accuracy: 'Ngữ pháp'
};

export interface WritingFeedback {
  estimatedBand: number;
  scores: WritingRubricScores;
  wordCount: number;
  strengthsVi: string[];
  improvementsVi: string[];
  sentenceUpgrades: WritingUpgradedSentence[];
  upgradedParagraphEn: string;
  errorTags?: WritingErrorTag[];
  modelUsed: string;
}

export class WritingFeedbackError extends Error {
  readonly code: WritingFeedbackErrorCode;

  constructor(code: WritingFeedbackErrorCode, message?: string) {
    super(message ?? getWritingFeedbackErrorMessage(code));
    this.name = 'WritingFeedbackError';
    this.code = code;
  }
}

export function getWritingFeedbackErrorMessage(code: WritingFeedbackErrorCode): string {
  switch (code) {
    case 'offline':
      return 'Bạn đang ngoại tuyến. Kết quả chấm offline vẫn hiển thị bình thường; hãy kết nối mạng để AI chấm chi tiết nhé.';
    case 'not_configured':
      return 'Tính năng chấm AI chưa được kích hoạt trên môi trường này. Bạn vẫn dùng đầy đủ bộ chấm offline 4 tiêu chí nhé.';
    case 'rate_limited':
      return 'Bạn đang gửi yêu cầu hơi nhanh. Thử lại sau khoảng 1 phút nhé.';
    case 'too_large':
      return 'Đoạn văn hơi dài (tối đa 1.500 ký tự). Hãy rút gọn một chút trước khi gửi chấm AI.';
    case 'invalid_input':
      return 'Hãy viết ít nhất 20 từ trước khi gửi chấm AI Giám khảo nhé.';
    case 'provider_error':
    default:
      return 'Chưa phân tích được đoạn văn lúc này. Bạn thử bấm lại sau ít giây nhé.';
  }
}

export function formatTask1VisualSummary(visual?: Task1Visual): string {
  if (!visual) return '';
  const unit = visual.unit || '';
  const fmtVal = (v: number) => {
    if (unit === '$') return `$${v}`;
    if (unit === '00s') return (v * 100).toLocaleString('en-US');
    return `${v}${unit}`;
  };
  const rows = visual.points.map((p) => {
    if (typeof p.secondaryValue === 'number' && visual.seriesLabels) {
      return `${p.label}: ${visual.seriesLabels[0]}=${fmtVal(p.value)}, ${visual.seriesLabels[1]}=${fmtVal(p.secondaryValue)}`;
    }
    return `${p.label}: ${fmtVal(p.value)}`;
  });
  return `${visual.title} (${visual.type}) — ${rows.join('; ')}`;
}

export interface RequestWritingFeedbackParams {
  taskType: ParagraphTaskType;
  promptEn: string;
  text: string;
  targetBand?: WritingBand;
  targetWords?: readonly string[];
  visual?: Task1Visual;
  bypassCache?: boolean;
}

export function buildWritingFeedbackCacheKey(params: RequestWritingFeedbackParams): string {
  const normPrompt = params.promptEn.trim().replace(/\s+/g, ' ');
  const normText = params.text.trim().replace(/\s+/g, ' ');
  const normTargets = (params.targetWords ?? [])
    .map((w) => w.trim().replace(/\s+/g, ' ').toLowerCase())
    .filter(Boolean)
    .join(',');
  const visualSummary = formatTask1VisualSummary(params.visual);
  return JSON.stringify([
    params.taskType,
    normPrompt,
    normText,
    params.targetBand ?? '6.0',
    normTargets,
    visualSummary
  ]);
}

export async function requestWritingFeedback(
  params: RequestWritingFeedbackParams,
  fetchFn: typeof fetch = fetch
): Promise<WritingFeedback> {
  const cacheKey = buildWritingFeedbackCacheKey(params);
  if (!params.bypassCache) {
    const cached = writingFeedbackCache.get(cacheKey);
    if (cached) {
      writingFeedbackCache.delete(cacheKey);
      writingFeedbackCache.set(cacheKey, cached);
      return cached;
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new WritingFeedbackError('offline');
  }

  let res: Response;
  try {
    res = await fetchFn(WRITING_FEEDBACK_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        taskType: params.taskType,
        promptEn: params.promptEn,
        text: params.text,
        targetBand: params.targetBand ?? '6.0',
        targetWords: params.targetWords ? [...params.targetWords] : [],
        visualSummary: formatTask1VisualSummary(params.visual)
      })
    });
  } catch {
    throw new WritingFeedbackError('provider_error');
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    if (res.status === 404 || contentType.includes('text/html')) {
      throw new WritingFeedbackError('not_configured');
    }
    throw new WritingFeedbackError('provider_error');
  }

  const data = (await res.json().catch(() => ({}))) as { code?: string; error?: string };

  if (!res.ok) {
    if (res.status === 503 || res.status === 404 || data.code === 'not_configured') {
      throw new WritingFeedbackError('not_configured');
    }
    if (res.status === 429 || data.code === 'rate_limited') {
      throw new WritingFeedbackError('rate_limited');
    }
    if (res.status === 413) {
      throw new WritingFeedbackError('too_large');
    }
    if (res.status === 400) {
      throw new WritingFeedbackError('invalid_input');
    }
    throw new WritingFeedbackError('provider_error');
  }

  const result = data as WritingFeedback;
  writingFeedbackCache.delete(cacheKey);
  writingFeedbackCache.set(cacheKey, result);
  while (writingFeedbackCache.size > MAX_WRITING_FEEDBACK_CACHE_ENTRIES) {
    const oldestKey = writingFeedbackCache.keys().next().value;
    if (oldestKey === undefined) break;
    writingFeedbackCache.delete(oldestKey);
  }

  return result;
}
