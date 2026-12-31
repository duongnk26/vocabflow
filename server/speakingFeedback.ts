export const DEFAULT_GEMINI_MODEL = 'gemini-flash-latest';
export const FALLBACK_GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.1-flash-lite'] as const;

export const MAX_AUDIO_BYTES = 3 * 1024 * 1024; // 3 MB decoded (~4 MB base64 JSON)
export const MIN_AUDIO_BYTES = 200;
export const MIN_DURATION_MS = 400;
export const MAX_DURATION_MS = 180_000; // 3 minutes

export const ALLOWED_AUDIO_MIME_TYPES = [
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/mpeg',
  'audio/wav',
  'audio/aac',
  'audio/x-m4a'
] as const;

export type FeedbackAccent = 'en-GB' | 'en-US' | 'en-AU';

export interface ValidatedShadowingRequest {
  mode: 'shadowing';
  audioBase64: string;
  mimeType: string;
  durationMs: number;
  accent: FeedbackAccent;
  targetText: string;
  targetType: 'word' | 'sentence';
}

export interface ValidatedSpeakingRequest {
  mode: 'speaking';
  audioBase64: string;
  mimeType: string;
  durationMs: number;
  accent: FeedbackAccent;
  part: 'part2' | 'part3';
  prompt: string;
  bullets: string[];
  targetCollocations: string[];
}

export type ValidatedSpeakingFeedbackRequest =
  | ValidatedShadowingRequest
  | ValidatedSpeakingRequest;

export interface ShadowingWordFeedbackItem {
  word: string;
  status: 'correct' | 'warning' | 'missing';
  noteVi?: string;
}

export interface ShadowingFeedbackResult {
  mode: 'shadowing';
  overallScore: number;
  verdictLabel: string;
  transcript: string;
  wpm: number;
  words: ShadowingWordFeedbackItem[];
  pronunciationTipsVi: string[];
  encouragementVi: string;
  modelUsed: string;
}

export interface SpeakingRubricScoresResult {
  fluency: number;
  lexical: number;
  grammar: number;
  pronunciation: number;
}

export interface SpeakingUpgradedSentenceItem {
  original: string;
  upgraded: string;
  reasonVi: string;
}

export interface SpeakingFeedbackResult {
  mode: 'speaking';
  estimatedBand: number;
  scores: SpeakingRubricScoresResult;
  transcript: string;
  wordCount: number;
  wpm: number;
  detectedCollocations: string[];
  strengthsVi: string[];
  improvementsVi: string[];
  upgradedSentences: SpeakingUpgradedSentenceItem[];
  modelUsed: string;
}

export type GeminiFeedbackResponse = ShadowingFeedbackResult | SpeakingFeedbackResult;

export function getGeminiModel(env: NodeJS.ProcessEnv = process.env): string {
  return env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export function isGeminiConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.GEMINI_API_KEY?.trim());
}

export function normalizeAudioMimeType(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const base = raw.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!base) return null;
  if (!(ALLOWED_AUDIO_MIME_TYPES as readonly string[]).includes(base)) {
    return null;
  }
  return base === 'audio/x-m4a' ? 'audio/mp4' : base;
}

function normalizeAccent(raw: unknown): FeedbackAccent {
  if (raw === 'en-US' || raw === 'en-AU' || raw === 'en-GB') return raw;
  return 'en-GB';
}

function stripDataUrlPrefix(rawBase64: string): string {
  const trimmed = rawBase64.trim();
  const commaIdx = trimmed.indexOf(',');
  if (trimmed.startsWith('data:') && commaIdx !== -1) {
    return trimmed.slice(commaIdx + 1).replace(/\s+/g, '');
  }
  return trimmed.replace(/\s+/g, '');
}

function estimateBase64Bytes(base64: string): number {
  if (!base64) return 0;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

export function validateSpeakingFeedbackRequest(
  body: unknown
):
  | { ok: true; data: ValidatedSpeakingFeedbackRequest }
  | { ok: false; status: 400 | 413; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, status: 400, error: 'Invalid JSON request body.' };
  }

  const record = body as Record<string, unknown>;
  const mode = record.mode;
  if (mode !== 'shadowing' && mode !== 'speaking') {
    return { ok: false, status: 400, error: 'Mode must be "shadowing" or "speaking".' };
  }

  if (typeof record.audioBase64 !== 'string' || !record.audioBase64.trim()) {
    return { ok: false, status: 400, error: 'Missing audioBase64 payload.' };
  }

  const audioBase64 = stripDataUrlPrefix(record.audioBase64);
  if (!/^[A-Za-z0-9+/=]+$/.test(audioBase64)) {
    return { ok: false, status: 400, error: 'Invalid base64 audio encoding.' };
  }

  const audioBytes = estimateBase64Bytes(audioBase64);
  if (audioBytes < MIN_AUDIO_BYTES) {
    return {
      ok: false,
      status: 400,
      error: 'Recording is too short or empty. Please speak clearly and try again.'
    };
  }
  if (audioBytes > MAX_AUDIO_BYTES) {
    return {
      ok: false,
      status: 413,
      error: 'Recording exceeds the 3 MB size limit. Please record a shorter clip.'
    };
  }

  const mimeType =
    typeof record.mimeType === 'string' ? normalizeAudioMimeType(record.mimeType) : null;
  if (!mimeType) {
    return { ok: false, status: 400, error: 'Unsupported or missing audio mimeType.' };
  }

  const durationMs = Number(record.durationMs);
  if (!Number.isFinite(durationMs) || durationMs < MIN_DURATION_MS || durationMs > MAX_DURATION_MS) {
    return {
      ok: false,
      status: 400,
      error: `Recording duration must be between ${MIN_DURATION_MS}ms and ${MAX_DURATION_MS}ms.`
    };
  }

  const accent = normalizeAccent(record.accent);

  if (mode === 'shadowing') {
    const targetText =
      typeof record.targetText === 'string'
        ? record.targetText.trim().replace(/\s+/g, ' ')
        : '';
    if (!targetText || targetText.length > 400) {
      return {
        ok: false,
        status: 400,
        error: 'targetText is required and must be at most 400 characters.'
      };
    }
    const targetType = record.targetType === 'word' ? 'word' : 'sentence';
    return {
      ok: true,
      data: {
        mode: 'shadowing',
        audioBase64,
        mimeType,
        durationMs: Math.round(durationMs),
        accent,
        targetText,
        targetType
      }
    };
  }

  const part = record.part === 'part3' ? 'part3' : 'part2';
  const prompt =
    typeof record.prompt === 'string' ? record.prompt.trim().replace(/\s+/g, ' ') : '';
  if (!prompt || prompt.length > 600) {
    return {
      ok: false,
      status: 400,
      error: 'prompt is required and must be at most 600 characters.'
    };
  }

  const bullets = Array.isArray(record.bullets)
    ? record.bullets
        .filter((b): b is string => typeof b === 'string')
        .map((b) => b.trim())
        .filter(Boolean)
        .slice(0, 6)
    : [];

  const targetCollocations = Array.isArray(record.targetCollocations)
    ? record.targetCollocations
        .filter((c): c is string => typeof c === 'string')
        .map((c) => c.trim())
        .filter(Boolean)
        .slice(0, 12)
    : [];

  return {
    ok: true,
    data: {
      mode: 'speaking',
      audioBase64,
      mimeType,
      durationMs: Math.round(durationMs),
      accent,
      part,
      prompt,
      bullets,
      targetCollocations
    }
  };
}

export function computeWordCount(transcript: string): number {
  const cleaned = String(transcript ?? '').trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter((token) => /[A-Za-z0-9]/.test(token)).length;
}

export function computeWpm(wordCount: number, durationMs: number): number {
  if (!Number.isFinite(wordCount) || wordCount <= 0) return 0;
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 0;
  const minutes = durationMs / 60_000;
  return Math.round(wordCount / minutes);
}

export function roundToHalfBand(value: number): number {
  if (!Number.isFinite(value)) return 5.0;
  const clamped = Math.min(8.5, Math.max(4.0, value));
  return Math.round(clamped * 2) / 2;
}

function normalizeForMatch(text: string): string {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectUsedCollocations(
  transcript: string,
  targetCollocations: readonly string[],
  aiDetected: readonly string[] = []
): string[] {
  if (!targetCollocations || targetCollocations.length === 0) return [];
  const normTranscript = ` ${normalizeForMatch(transcript)} `;
  const aiSet = new Set(aiDetected.map((c) => normalizeForMatch(c)).filter(Boolean));
  const matched: string[] = [];
  const seen = new Set<string>();

  for (const collocation of targetCollocations) {
    const clean = collocation.trim();
    const norm = normalizeForMatch(clean);
    if (!norm || seen.has(norm)) continue;

    const directHit = normTranscript.includes(` ${norm} `);
    const aiHit = aiSet.has(norm);
    if (directHit || aiHit) {
      seen.add(norm);
      matched.push(clean);
    }
  }

  return matched;
}

function sanitizeStringArray(raw: unknown, maxItems: number, maxLen = 220): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function clampScore(value: unknown, fallback = 65): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(0, Math.round(n)));
}

export function buildShadowingPromptAndSchema(req: ValidatedShadowingRequest): {
  prompt: string;
  responseSchema: Record<string, unknown>;
} {
  const accentLabel =
    req.accent === 'en-US'
      ? 'American English'
      : req.accent === 'en-AU'
        ? 'Australian English'
        : 'British English';

  const prompt = [
    `You are a supportive, sharp IELTS pronunciation coach for Vietnamese learners.`,
    `Listen carefully to the user's audio recording and compare it directly against the target ${req.targetType}:`,
    `TARGET: "${req.targetText}"`,
    `TARGET ACCENT: ${accentLabel}`,
    ``,
    `Instructions:`,
    `1. Transcribe verbatim what you ACTUALLY heard (do NOT silently copy the target if the learner skipped, mispronounced, or swapped a word).`,
    `2. Give an overallScore (0-100) reflecting clarity, stress, vowel/consonant accuracy, and ending sounds (-s, -ed, final consonants).`,
    `3. Give a short Vietnamese verdictLabel (2-4 words, e.g., "Rất rõ ràng", "Khá tốt", "Cần luyện thêm").`,
    `4. For EVERY word in the target text (in order), mark status as:`,
    `   - "correct": clear and intelligible`,
    `   - "warning": stressed wrongly, unclear vowel, dropped ending sound (-s/-ed), or slight mispronunciation`,
    `   - "missing": skipped or completely unrecognizable`,
    `   Include a concise Vietnamese noteVi for "warning" or "missing" words (empty string for "correct").`,
    `5. Give 1-3 concise, practical Vietnamese tips in pronunciationTipsVi tailored to Vietnamese speakers.`,
    `6. End with 1 short warm encouragementVi sentence in Vietnamese.`
  ].join('\n');

  const responseSchema = {
    type: 'OBJECT',
    properties: {
      overallScore: { type: 'INTEGER' },
      verdictLabel: { type: 'STRING' },
      transcript: { type: 'STRING' },
      words: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            word: { type: 'STRING' },
            status: { type: 'STRING', enum: ['correct', 'warning', 'missing'] },
            noteVi: { type: 'STRING' }
          },
          required: ['word', 'status']
        }
      },
      pronunciationTipsVi: {
        type: 'ARRAY',
        items: { type: 'STRING' }
      },
      encouragementVi: { type: 'STRING' }
    },
    required: ['overallScore', 'verdictLabel', 'transcript', 'words', 'pronunciationTipsVi', 'encouragementVi']
  };

  return { prompt, responseSchema };
}

export function buildSpeakingPromptAndSchema(req: ValidatedSpeakingRequest): {
  prompt: string;
  responseSchema: Record<string, unknown>;
} {
  const partLabel = req.part === 'part3' ? 'IELTS Speaking Part 3' : 'IELTS Speaking Part 2';
  const bulletSection =
    req.bullets.length > 0
      ? `Cue card points:\n${req.bullets.map((b) => `- ${b}`).join('\n')}`
      : '';
  const collocationSection =
    req.targetCollocations.length > 0
      ? `Target collocations to detect (only include ones the speaker genuinely used or very closely inflected):\n${req.targetCollocations.map((c) => `- ${c}`).join('\n')}`
      : '';

  const prompt = [
    `You are an encouraging, experienced IELTS Speaking examiner coaching a Vietnamese learner (target Band 4.0 to 6.5+).`,
    `Listen to the user's audio recording for ${partLabel}.`,
    `PROMPT: "${req.prompt}"`,
    bulletSection,
    collocationSection,
    ``,
    `Instructions:`,
    `1. Transcribe verbatim what the learner ACTUALLY said (including noticeable hesitations only if helpful, keep text readable). If the audio is mostly silent or unintelligible, return an empty transcript.`,
    `2. Score the 4 official IELTS Speaking criteria honestly in 0.5 increments between 4.0 and 8.5:`,
    `   - fluency (Fluency & Coherence)`,
    `   - lexical (Lexical Resource)`,
    `   - grammar (Grammatical Range & Accuracy)`,
    `   - pronunciation (Pronunciation — based on actual audio: clarity, word stress, intonation, final sounds)`,
    `3. List detectedCollocations matching the exact strings from the Target collocations list that the speaker used.`,
    `4. Give 2 short strengthsVi in Vietnamese.`,
    `5. Give 2-3 specific, actionable improvementsVi in Vietnamese (mention real pronunciation, grammar, or coherence observations from the audio).`,
    `6. Give 1-2 upgradedSentences showing: original (a sentence the learner said), upgraded (natural Band 6.5+ IELTS rewrite), and reasonVi (short Vietnamese explanation).`,
    `Be realistic, constructive, and concise for mobile reading.`
  ]
    .filter(Boolean)
    .join('\n');

  const responseSchema = {
    type: 'OBJECT',
    properties: {
      transcript: { type: 'STRING' },
      scores: {
        type: 'OBJECT',
        properties: {
          fluency: { type: 'NUMBER' },
          lexical: { type: 'NUMBER' },
          grammar: { type: 'NUMBER' },
          pronunciation: { type: 'NUMBER' }
        },
        required: ['fluency', 'lexical', 'grammar', 'pronunciation']
      },
      detectedCollocations: {
        type: 'ARRAY',
        items: { type: 'STRING' }
      },
      strengthsVi: {
        type: 'ARRAY',
        items: { type: 'STRING' }
      },
      improvementsVi: {
        type: 'ARRAY',
        items: { type: 'STRING' }
      },
      upgradedSentences: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            original: { type: 'STRING' },
            upgraded: { type: 'STRING' },
            reasonVi: { type: 'STRING' }
          },
          required: ['original', 'upgraded', 'reasonVi']
        }
      }
    },
    required: ['transcript', 'scores', 'detectedCollocations', 'strengthsVi', 'improvementsVi', 'upgradedSentences']
  };

  return { prompt, responseSchema };
}

export function normalizeShadowingResponse(
  raw: unknown,
  req: ValidatedShadowingRequest,
  modelUsed: string
): ShadowingFeedbackResult {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const transcript = typeof obj.transcript === 'string' ? obj.transcript.trim() : '';
  const overallScore = clampScore(obj.overallScore, 60);
  const verdictFallback =
    overallScore >= 85 ? 'Rất rõ ràng' : overallScore >= 65 ? 'Khá tốt' : 'Cần luyện thêm';
  const verdictLabel =
    typeof obj.verdictLabel === 'string' && obj.verdictLabel.trim()
      ? obj.verdictLabel.trim().slice(0, 40)
      : verdictFallback;

  const words: ShadowingWordFeedbackItem[] = [];
  if (Array.isArray(obj.words)) {
    for (const item of obj.words.slice(0, 60)) {
      if (!item || typeof item !== 'object') continue;
      const w = item as Record<string, unknown>;
      const word = typeof w.word === 'string' ? w.word.trim() : '';
      if (!word) continue;
      const status: 'correct' | 'warning' | 'missing' =
        w.status === 'correct' || w.status === 'warning' || w.status === 'missing'
          ? w.status
          : 'warning';
      const noteVi =
        status !== 'correct' && typeof w.noteVi === 'string' && w.noteVi.trim()
          ? w.noteVi.trim().slice(0, 180)
          : undefined;
      words.push(noteVi ? { word, status, noteVi } : { word, status });
    }
  }

  const wordCount = computeWordCount(transcript);
  const wpm = req.targetType === 'sentence' ? computeWpm(wordCount, req.durationMs) : 0;
  const pronunciationTipsVi = sanitizeStringArray(obj.pronunciationTipsVi, 3, 220);
  const encouragementVi =
    typeof obj.encouragementVi === 'string' && obj.encouragementVi.trim()
      ? obj.encouragementVi.trim().slice(0, 180)
      : 'Tiếp tục luyện đọc to mỗi ngày nhé, bạn sẽ tiến bộ rất nhanh!';

  return {
    mode: 'shadowing',
    overallScore,
    verdictLabel,
    transcript,
    wpm,
    words,
    pronunciationTipsVi,
    encouragementVi,
    modelUsed
  };
}

export function normalizeSpeakingResponse(
  raw: unknown,
  req: ValidatedSpeakingRequest,
  modelUsed: string
): SpeakingFeedbackResult {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const transcript = typeof obj.transcript === 'string' ? obj.transcript.trim() : '';
  const wordCount = computeWordCount(transcript);
  const wpm = computeWpm(wordCount, req.durationMs);

  const rawScores =
    obj.scores && typeof obj.scores === 'object' ? (obj.scores as Record<string, unknown>) : {};
  const scores: SpeakingRubricScoresResult = {
    fluency: roundToHalfBand(Number(rawScores.fluency)),
    lexical: roundToHalfBand(Number(rawScores.lexical)),
    grammar: roundToHalfBand(Number(rawScores.grammar)),
    pronunciation: roundToHalfBand(Number(rawScores.pronunciation))
  };

  const estimatedBand = roundToHalfBand(
    (scores.fluency + scores.lexical + scores.grammar + scores.pronunciation) / 4
  );

  const aiDetected = sanitizeStringArray(obj.detectedCollocations, 12, 120);
  const detectedCollocations = detectUsedCollocations(
    transcript,
    req.targetCollocations,
    aiDetected
  );

  const strengthsVi = sanitizeStringArray(obj.strengthsVi, 3, 220);
  const improvementsVi = sanitizeStringArray(obj.improvementsVi, 3, 240);

  const upgradedSentences: SpeakingUpgradedSentenceItem[] = [];
  if (Array.isArray(obj.upgradedSentences)) {
    for (const item of obj.upgradedSentences.slice(0, 3)) {
      if (!item || typeof item !== 'object') continue;
      const s = item as Record<string, unknown>;
      const original = typeof s.original === 'string' ? s.original.trim().slice(0, 260) : '';
      const upgraded = typeof s.upgraded === 'string' ? s.upgraded.trim().slice(0, 300) : '';
      const reasonVi = typeof s.reasonVi === 'string' ? s.reasonVi.trim().slice(0, 220) : '';
      if (original && upgraded) {
        upgradedSentences.push({ original, upgraded, reasonVi });
      }
    }
  }

  return {
    mode: 'speaking',
    estimatedBand,
    scores,
    transcript,
    wordCount,
    wpm,
    detectedCollocations,
    strengthsVi,
    improvementsVi,
    upgradedSentences,
    modelUsed
  };
}

export class GeminiFeedbackError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = 'GeminiFeedbackError';
    this.status = status;
  }
}

export interface CallGeminiAudioFeedbackOptions {
  req: ValidatedSpeakingFeedbackRequest;
  apiKey: string;
  model?: string;
  allowFallbackModels?: boolean;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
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

export async function callGeminiAudioFeedback(
  options: CallGeminiAudioFeedbackOptions
): Promise<GeminiFeedbackResponse> {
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
    throw new GeminiFeedbackError('AI speaking feedback not configured', 503);
  }

  const { prompt, responseSchema } =
    req.mode === 'shadowing'
      ? buildShadowingPromptAndSchema(req)
      : buildSpeakingPromptAndSchema(req);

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
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType: req.mimeType,
                    data: req.audioBase64
                  }
                }
              ]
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
      return req.mode === 'shadowing'
        ? normalizeShadowingResponse(parsed, req, activeModel)
        : normalizeSpeakingResponse(parsed, req, activeModel);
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
