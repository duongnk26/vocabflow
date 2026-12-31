import {
  FALLBACK_GEMINI_MODELS,
  GeminiFeedbackError,
  getGeminiModel
} from './speakingFeedback.js';

export const MIN_WRITING_WORDS = 20;
export const MAX_WRITING_CHARS = 1500;
export const MAX_PROMPT_CHARS = 500;
export const MAX_VISUAL_SUMMARY_CHARS = 450;

export type WritingFeedbackTaskType = 'task2_peel' | 'task1_overview';
export type WritingFeedbackTargetBand = '4.5' | '5.5' | '6.0';

export interface ValidatedWritingFeedbackRequest {
  taskType: WritingFeedbackTaskType;
  promptEn: string;
  text: string;
  targetBand: WritingFeedbackTargetBand;
  targetWords: string[];
  visualSummary: string;
}

export interface WritingRubricScoresResult {
  taskResponse: number;
  coherence: number;
  lexical: number;
  grammar: number;
}

export interface WritingUpgradedSentenceItem {
  original: string;
  upgraded: string;
  reasonVi: string;
}

export interface WritingFeedbackResult {
  estimatedBand: number;
  scores: WritingRubricScoresResult;
  wordCount: number;
  strengthsVi: string[];
  improvementsVi: string[];
  sentenceUpgrades: WritingUpgradedSentenceItem[];
  upgradedParagraphEn: string;
  modelUsed: string;
}

function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

function roundToHalfBand(value: number): number {
  if (!Number.isFinite(value)) return 5.0;
  const clamped = Math.min(8.5, Math.max(3.5, value));
  return Math.round(clamped * 2) / 2;
}

function sanitizeStringArray(raw: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const cleaned = entry.trim().replace(/\s+/g, ' ').slice(0, maxLen);
    if (!cleaned) continue;
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

function normalizeTargetBand(raw: unknown): WritingFeedbackTargetBand {
  if (raw === '4.5' || raw === '5.5' || raw === '6.0') return raw;
  return '6.0';
}

export function validateWritingFeedbackRequest(
  body: unknown
):
  | { ok: true; data: ValidatedWritingFeedbackRequest }
  | { ok: false; status: 400 | 413; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, status: 400, error: 'Invalid JSON request body.' };
  }

  const record = body as Record<string, unknown>;
  const taskType = record.taskType;
  if (taskType !== 'task2_peel' && taskType !== 'task1_overview') {
    return {
      ok: false,
      status: 400,
      error: 'taskType must be "task2_peel" or "task1_overview".'
    };
  }

  const promptEn =
    typeof record.promptEn === 'string'
      ? record.promptEn.trim().replace(/\s+/g, ' ')
      : '';
  if (!promptEn || promptEn.length > MAX_PROMPT_CHARS) {
    return {
      ok: false,
      status: 400,
      error: `promptEn is required and must be at most ${MAX_PROMPT_CHARS} characters.`
    };
  }

  if (typeof record.text !== 'string' || !record.text.trim()) {
    return { ok: false, status: 400, error: 'text is required.' };
  }

  const text = record.text.trim().replace(/\s+/g, ' ');
  if (text.length > MAX_WRITING_CHARS) {
    return {
      ok: false,
      status: 413,
      error: `Paragraph exceeds the ${MAX_WRITING_CHARS}-character limit.`
    };
  }

  if (countWords(text) < MIN_WRITING_WORDS) {
    return {
      ok: false,
      status: 400,
      error: `Paragraph must contain at least ${MIN_WRITING_WORDS} words.`
    };
  }

  const targetBand = normalizeTargetBand(record.targetBand);
  const targetWords = sanitizeStringArray(record.targetWords, 6, 60);
  const visualSummary =
    typeof record.visualSummary === 'string'
      ? record.visualSummary.trim().replace(/\s+/g, ' ').slice(0, MAX_VISUAL_SUMMARY_CHARS)
      : '';

  return {
    ok: true,
    data: {
      taskType,
      promptEn,
      text,
      targetBand,
      targetWords,
      visualSummary
    }
  };
}

export function normalizeWritingFeedbackResponse(
  raw: unknown,
  text: string,
  modelUsed: string
): WritingFeedbackResult {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawScores =
    obj.scores && typeof obj.scores === 'object'
      ? (obj.scores as Record<string, unknown>)
      : {};

  const scores: WritingRubricScoresResult = {
    taskResponse: roundToHalfBand(Number(rawScores.taskResponse)),
    coherence: roundToHalfBand(Number(rawScores.coherence)),
    lexical: roundToHalfBand(Number(rawScores.lexical)),
    grammar: roundToHalfBand(Number(rawScores.grammar))
  };

  const estimatedBand = roundToHalfBand(
    (scores.taskResponse + scores.coherence + scores.lexical + scores.grammar) / 4
  );

  const strengthsVi = sanitizeStringArray(obj.strengthsVi, 3, 220);
  const improvementsVi = sanitizeStringArray(obj.improvementsVi, 3, 240);

  const sentenceUpgrades: WritingUpgradedSentenceItem[] = [];
  if (Array.isArray(obj.sentenceUpgrades)) {
    for (const item of obj.sentenceUpgrades.slice(0, 3)) {
      if (!item || typeof item !== 'object') continue;
      const s = item as Record<string, unknown>;
      const original = typeof s.original === 'string' ? s.original.trim().slice(0, 260) : '';
      const upgraded = typeof s.upgraded === 'string' ? s.upgraded.trim().slice(0, 320) : '';
      const reasonVi = typeof s.reasonVi === 'string' ? s.reasonVi.trim().slice(0, 220) : '';
      if (original && upgraded) {
        sentenceUpgrades.push({ original, upgraded, reasonVi });
      }
    }
  }

  const upgradedParagraphEn =
    typeof obj.upgradedParagraphEn === 'string'
      ? obj.upgradedParagraphEn.trim().slice(0, 1200)
      : '';

  return {
    estimatedBand,
    scores,
    wordCount: countWords(text),
    strengthsVi,
    improvementsVi,
    sentenceUpgrades,
    upgradedParagraphEn,
    modelUsed
  };
}

function buildWritingPromptAndSchema(req: ValidatedWritingFeedbackRequest): {
  prompt: string;
  responseSchema: Record<string, unknown>;
} {
  const isTask1 = req.taskType === 'task1_overview';
  const taskLabel = isTask1
    ? 'IELTS Writing Task 1 (Overview + Key Detail mini-paragraph)'
    : 'IELTS Writing Task 2 (Single PEEL body paragraph)';

  const visualLine =
    isTask1 && req.visualSummary
      ? `Chart/Table data summary (verify factual accuracy against this): ${req.visualSummary}`
      : '';

  const targetsLine =
    req.targetWords.length > 0
      ? `Suggested vocabulary targets for this task: ${req.targetWords.join(', ')}`
      : '';

  const prompt = [
    `You are a supportive, realistic IELTS Writing examiner coaching a Vietnamese learner aiming for Band ${req.targetBand} (currently between Band 4.0 and 6.5).`,
    `Task type: ${taskLabel}`,
    `Prompt: ${req.promptEn}`,
    visualLine,
    targetsLine,
    `Learner's paragraph:\n"""\n${req.text}\n"""`,
    '',
    'Score strictly and fairly using half-band increments (3.5 to 8.5) across:',
    isTask1
      ? '- taskResponse (Task Achievement): clear overview, accurate key figures/comparisons matching the data summary.'
      : '- taskResponse (Task Response): clear main point (Point), explanation, relevant example, and link back to the prompt.',
    '- coherence (Coherence & Cohesion): logical flow, appropriate linking words without overuse or mechanical repetition.',
    '- lexical (Lexical Resource): accurate collocations, paraphrasing, avoiding word repetition.',
    '- grammar (Grammatical Range & Accuracy): mix of simple and complex sentences, accurate tenses/articles/subject-verb agreement/punctuation.',
    '',
    'Instructions for output JSON:',
    '- All explanation fields (strengthsVi, improvementsVi, reasonVi) MUST be concise, natural Vietnamese.',
    '- Provide 2 strengthsVi and 2–3 concrete, actionable improvementsVi.',
    '- Provide up to 2–3 sentenceUpgrades quoting the learner\'s actual sentences (original), rewriting them naturally at Band 6.0–6.5 (upgraded), with a short Vietnamese reason (reasonVi).',
    '- Provide upgradedParagraphEn: a clean Band 6.0–6.5 rewrite preserving the learner\'s core ideas and keeping it concise (around 60–95 words).'
  ]
    .filter((line) => line !== '')
    .join('\n');

  const responseSchema = {
    type: 'OBJECT',
    required: [
      'scores',
      'strengthsVi',
      'improvementsVi',
      'sentenceUpgrades',
      'upgradedParagraphEn'
    ],
    properties: {
      scores: {
        type: 'OBJECT',
        required: ['taskResponse', 'coherence', 'lexical', 'grammar'],
        properties: {
          taskResponse: { type: 'NUMBER' },
          coherence: { type: 'NUMBER' },
          lexical: { type: 'NUMBER' },
          grammar: { type: 'NUMBER' }
        }
      },
      strengthsVi: {
        type: 'ARRAY',
        items: { type: 'STRING' }
      },
      improvementsVi: {
        type: 'ARRAY',
        items: { type: 'STRING' }
      },
      sentenceUpgrades: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          required: ['original', 'upgraded', 'reasonVi'],
          properties: {
            original: { type: 'STRING' },
            upgraded: { type: 'STRING' },
            reasonVi: { type: 'STRING' }
          }
        }
      },
      upgradedParagraphEn: { type: 'STRING' }
    }
  };

  return { prompt, responseSchema };
}

function extractCandidateJsonText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') {
    throw new GeminiFeedbackError('Gemini returned empty response', 502);
  }
  const candidates = (payload as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw new GeminiFeedbackError('Gemini returned no candidates', 502);
  }
  const first = candidates[0] as { content?: { parts?: Array<{ text?: unknown }> } };
  const parts = first?.content?.parts;
  if (!Array.isArray(parts)) {
    throw new GeminiFeedbackError('Gemini candidate missing content parts', 502);
  }
  const textPart = parts.find((p) => typeof p?.text === 'string' && p.text.trim().length > 0);
  if (!textPart || typeof textPart.text !== 'string') {
    throw new GeminiFeedbackError('Gemini candidate missing JSON text', 502);
  }
  return textPart.text.trim();
}

export interface CallGeminiWritingFeedbackOptions {
  req: ValidatedWritingFeedbackRequest;
  apiKey: string;
  model?: string;
  allowFallbackModels?: boolean;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export async function callGeminiWritingFeedback(
  options: CallGeminiWritingFeedbackOptions
): Promise<WritingFeedbackResult> {
  const {
    req,
    apiKey,
    model = getGeminiModel(),
    allowFallbackModels = !process.env.GEMINI_MODEL?.trim(),
    fetchFn = fetch,
    timeoutMs = 28_000
  } = options;

  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new GeminiFeedbackError('AI writing feedback not configured', 503);
  }

  const { prompt, responseSchema } = buildWritingPromptAndSchema(req);
  const modelsToTry = allowFallbackModels
    ? [model, ...FALLBACK_GEMINI_MODELS.filter((m) => m !== model)]
    : [model];

  let lastError: GeminiFeedbackError | null = null;

  for (let i = 0; i < modelsToTry.length; i++) {
    const activeModel = modelsToTry[i];
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(activeModel)}:generateContent?key=${encodeURIComponent(trimmedKey)}`;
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
          contents: [
            {
              parts: [{ text: prompt }]
            }
          ],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
            responseSchema
          }
        }),
        signal: controller.signal
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'network error';
      throw new GeminiFeedbackError(
        `Gemini request failed: ${rawMsg.replaceAll(trimmedKey, '[REDACTED]')}`,
        502
      );
    } finally {
      clearTimeout(timer);
    }

    if (res.ok) {
      const payload = (await res.json()) as unknown;
      const jsonText = extractCandidateJsonText(payload);
      let parsed: unknown;
      try {
        parsed = JSON.parse(jsonText);
      } catch {
        throw new GeminiFeedbackError('Gemini returned malformed JSON feedback', 502);
      }
      return normalizeWritingFeedbackResponse(parsed, req.text, activeModel);
    }

    const bodyText = await res.text().catch(() => '');
    const safeBody = bodyText.replaceAll(trimmedKey, '[REDACTED]').slice(0, 260);
    if (res.status === 404 && i < modelsToTry.length - 1) {
      lastError = new GeminiFeedbackError(
        `Gemini model "${activeModel}" not found (HTTP 404)`,
        502
      );
      continue;
    }

    const status = res.status === 429 ? 429 : 502;
    throw new GeminiFeedbackError(`Gemini HTTP ${res.status}: ${safeBody}`, status);
  }

  throw lastError ?? new GeminiFeedbackError('Gemini request failed', 502);
}
