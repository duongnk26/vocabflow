import {
  getGeminiModel,
  getGeminiThinkingLevel,
  hasExplicitGeminiModel,
  requestGeminiJson,
  type GeminiThinkingLevel
} from './geminiClient.js';

export const MIN_WRITING_WORDS = 20;
export const MAX_WRITING_CHARS = 1500;
export const MAX_PROMPT_CHARS = 500;
export const MAX_VISUAL_SUMMARY_CHARS = 450;
export const WRITING_MAX_OUTPUT_TOKENS = 1_100;

export type WritingFeedbackTaskType = 'task2_peel' | 'task1_overview';
export type WritingFeedbackTargetBand = '4.5' | '5.5' | '6.0';
export type WritingErrorTag =
  | 'word_form'
  | 'active_passive'
  | 'cohesion'
  | 'grammar_accuracy';

export const VALID_WRITING_ERROR_TAGS: readonly WritingErrorTag[] = [
  'word_form',
  'active_passive',
  'cohesion',
  'grammar_accuracy'
];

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
  errorTags?: WritingErrorTag[];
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

function sanitizeErrorTags(raw: unknown): WritingErrorTag[] {
  if (!Array.isArray(raw)) return [];
  const validSet = new Set<string>(VALID_WRITING_ERROR_TAGS);
  const out: WritingErrorTag[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const tag = entry.trim();
    if (!validSet.has(tag) || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag as WritingErrorTag);
    if (out.length >= VALID_WRITING_ERROR_TAGS.length) break;
  }
  return out;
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

  const errorTags = sanitizeErrorTags(obj.errorTags);

  return {
    estimatedBand,
    scores,
    wordCount: countWords(text),
    strengthsVi,
    improvementsVi,
    sentenceUpgrades,
    upgradedParagraphEn,
    errorTags,
    modelUsed
  };
}

export function buildWritingPromptAndSchema(req: ValidatedWritingFeedbackRequest): {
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

  const rewriteBandLabel =
    req.targetBand === '4.5'
      ? 'Band 5.0–5.5'
      : req.targetBand === '5.5'
        ? 'Band 5.5–6.0'
        : 'Band 6.0–6.5';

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
      ? '- taskResponse (Task Achievement): clear overview, accurate key figures/comparisons matching the data summary (distinguish "%" vs "percentage points").'
      : '- taskResponse (Task Response): clear main point (Point), explanation, relevant example, and link back to the prompt.',
    '- coherence (Coherence & Cohesion): logical flow and natural referencing. Do NOT reward mechanical overuse of Firstly, Secondly, Moreover, or Furthermore at the start of every sentence.',
    '- lexical (Lexical Resource): prioritize accurate, natural collocations (e.g., raise awareness, reduce emissions, financial burden) over forced rare C2 words (never push plethora, ubiquitous, or myriad for Band 5.0–6.0 learners).',
    '- grammar (Grammatical Range & Accuracy): mix of simple and complex sentences, accurate word forms, active/passive voice, tenses, articles, subject-verb agreement, and punctuation.',
    '',
    'Instructions for output JSON (keep Vietnamese crisp for mobile reading while citing real errors):',
    '- All explanation fields (strengthsVi, improvementsVi, reasonVi) MUST be concise, natural Vietnamese.',
    '- strengthsVi: 2 items, 1 short sentence each (<= 15 Vietnamese words).',
    '- improvementsVi: 2–3 highest-impact actionable items citing real errors from the paragraph, 1 short sentence each (<= 18 Vietnamese words).',
    `- sentenceUpgrades: up to 2 highest-impact sentences from the learner (original -> natural ${rewriteBandLabel} upgraded, realistic for the learner's target band), with reasonVi in 1 short phrase (<= 14 Vietnamese words).`,
    `- upgradedParagraphEn: a clean ${rewriteBandLabel} rewrite preserving the learner's core ideas (60–80 words) using natural collocations rather than forced C2 vocabulary.`,
    '- errorTags: array containing ONLY recurring error categories genuinely observed in the learner\'s paragraph from ["word_form", "active_passive", "cohesion", "grammar_accuracy"]. Return [] if none apply.'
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
      'upgradedParagraphEn',
      'errorTags'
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
      upgradedParagraphEn: { type: 'STRING' },
      errorTags: {
        type: 'ARRAY',
        items: {
          type: 'STRING',
          enum: [...VALID_WRITING_ERROR_TAGS]
        }
      }
    }
  };

  return { prompt, responseSchema };
}

export interface CallGeminiWritingFeedbackOptions {
  req: ValidatedWritingFeedbackRequest;
  apiKey: string;
  model?: string;
  thinkingLevel?: GeminiThinkingLevel;
  allowFallbackModels?: boolean;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  attemptTimeoutMs?: number;
}

export async function callGeminiWritingFeedback(
  options: CallGeminiWritingFeedbackOptions
): Promise<WritingFeedbackResult> {
  const {
    req,
    apiKey,
    model = getGeminiModel(process.env, 'writing'),
    thinkingLevel = getGeminiThinkingLevel(),
    allowFallbackModels = !hasExplicitGeminiModel(process.env, 'writing'),
    fetchFn = fetch,
    timeoutMs = 26_000,
    attemptTimeoutMs = 10_000
  } = options;

  const { prompt, responseSchema } = buildWritingPromptAndSchema(req);

  const { parsed, modelUsed } = await requestGeminiJson({
    parts: [{ text: prompt }],
    responseSchema,
    apiKey,
    model,
    thinkingLevel,
    allowFallbackModels,
    fetchFn,
    timeoutMs,
    attemptTimeoutMs,
    maxOutputTokens: WRITING_MAX_OUTPUT_TOKENS,
    temperature: 0.2,
    notConfiguredMessage: 'AI writing feedback not configured'
  });

  return normalizeWritingFeedbackResponse(parsed, req.text, modelUsed);
}
