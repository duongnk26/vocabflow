export const DEFAULT_GEMINI_MODEL = 'gemini-3.1-flash-lite';
export const FALLBACK_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3-flash-preview'
] as const;

export type GeminiThinkingLevel = 'minimal' | 'low' | 'medium' | 'high' | 'off';
export const DEFAULT_GEMINI_THINKING_LEVEL: GeminiThinkingLevel = 'low';
export type GeminiFeedbackScope = 'speaking' | 'writing';

const VALID_THINKING_LEVELS = new Set<GeminiThinkingLevel>([
  'minimal',
  'low',
  'medium',
  'high',
  'off'
]);

const GEMINI_25_THINKING_BUDGETS: Record<Exclude<GeminiThinkingLevel, 'off'>, number> = {
  minimal: 0,
  low: 256,
  medium: 1024,
  high: 4096
};

const MIN_REMAINING_RETRY_MS = 2_000;

export class GeminiFeedbackError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = 'GeminiFeedbackError';
    this.status = status;
  }
}

export function isGeminiConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.GEMINI_API_KEY?.trim());
}

export function getGeminiModel(
  env: NodeJS.ProcessEnv = process.env,
  scope?: GeminiFeedbackScope
): string {
  if (scope === 'writing') {
    const writingModel = env.GEMINI_WRITING_MODEL?.trim();
    if (writingModel) return writingModel;
  } else if (scope === 'speaking') {
    const speakingModel = env.GEMINI_SPEAKING_MODEL?.trim();
    if (speakingModel) return speakingModel;
  }
  return env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export function hasExplicitGeminiModel(
  env: NodeJS.ProcessEnv = process.env,
  scope?: GeminiFeedbackScope
): boolean {
  if (scope === 'writing' && env.GEMINI_WRITING_MODEL?.trim()) return true;
  if (scope === 'speaking' && env.GEMINI_SPEAKING_MODEL?.trim()) return true;
  return Boolean(env.GEMINI_MODEL?.trim());
}

export function getGeminiThinkingLevel(
  env: NodeJS.ProcessEnv = process.env
): GeminiThinkingLevel {
  const raw = env.GEMINI_THINKING_LEVEL?.trim().toLowerCase() ?? '';
  if (VALID_THINKING_LEVELS.has(raw as GeminiThinkingLevel)) {
    return raw as GeminiThinkingLevel;
  }
  return DEFAULT_GEMINI_THINKING_LEVEL;
}

export function buildThinkingConfigForModel(
  model: string,
  level: GeminiThinkingLevel
): Record<string, unknown> | undefined {
  if (level === 'off') return undefined;
  const m = model.trim().toLowerCase();
  if (/^gemini-3/.test(m) || m === 'gemini-flash-latest' || m === 'gemini-flash-lite-latest') {
    return { thinkingLevel: level };
  }
  if (/^gemini-2\.5/.test(m)) {
    return { thinkingBudget: GEMINI_25_THINKING_BUDGETS[level] };
  }
  return undefined;
}

export function extractCandidateJsonText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') {
    throw new GeminiFeedbackError('Gemini returned empty response', 502);
  }
  const candidates = (payload as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw new GeminiFeedbackError('Gemini returned no candidates', 502);
  }
  const first = candidates[0] as {
    content?: { parts?: Array<{ text?: unknown; thought?: unknown }> };
  };
  const parts = first?.content?.parts;
  if (!Array.isArray(parts)) {
    throw new GeminiFeedbackError('Gemini candidate missing content parts', 502);
  }
  const textPart = parts.find(
    (p) => p?.thought !== true && typeof p?.text === 'string' && p.text.trim().length > 0
  );
  if (!textPart || typeof textPart.text !== 'string') {
    throw new GeminiFeedbackError('Gemini candidate missing JSON text', 502);
  }
  return textPart.text.trim();
}

export interface RequestGeminiJsonOptions {
  parts: unknown[];
  responseSchema: Record<string, unknown>;
  apiKey: string;
  model: string;
  thinkingLevel?: GeminiThinkingLevel;
  allowFallbackModels: boolean;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  attemptTimeoutMs?: number;
  maxOutputTokens?: number;
  temperature?: number;
  notConfiguredMessage?: string;
}

export async function requestGeminiJson(
  options: RequestGeminiJsonOptions
): Promise<{ parsed: unknown; modelUsed: string }> {
  const {
    parts,
    responseSchema,
    apiKey,
    model,
    thinkingLevel = getGeminiThinkingLevel(),
    allowFallbackModels,
    fetchFn = fetch,
    timeoutMs = 26_000,
    attemptTimeoutMs,
    maxOutputTokens,
    temperature = 0.2,
    notConfiguredMessage = 'AI feedback not configured'
  } = options;

  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new GeminiFeedbackError(notConfiguredMessage, 503);
  }

  const modelsToTry = allowFallbackModels
    ? [model, ...FALLBACK_GEMINI_MODELS.filter((m) => m !== model)]
    : [model];

  const deadline = Date.now() + timeoutMs;
  let lastError: GeminiFeedbackError | null = null;

  for (let i = 0; i < modelsToTry.length; i++) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) break;

    const activeModel = modelsToTry[i];
    const hasNextModel = i < modelsToTry.length - 1;
    const perAttemptMs =
      hasNextModel && attemptTimeoutMs
        ? Math.min(attemptTimeoutMs, remainingMs)
        : remainingMs;

    const thinkingConfig = buildThinkingConfigForModel(activeModel, thinkingLevel);
    const generationConfig: Record<string, unknown> = {
      temperature,
      responseMimeType: 'application/json',
      responseSchema
    };
    if (thinkingConfig) {
      generationConfig.thinkingConfig = thinkingConfig;
    }
    if (typeof maxOutputTokens === 'number' && Number.isFinite(maxOutputTokens) && maxOutputTokens > 0) {
      generationConfig.maxOutputTokens = Math.round(maxOutputTokens);
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(activeModel)}:generateContent?key=${encodeURIComponent(trimmedKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), perAttemptMs);

    let res: Response;
    try {
      res = await fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8'
        },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig
        }),
        signal: controller.signal
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'network error';
      const isTimeout =
        controller.signal.aborted || (err instanceof Error && err.name === 'AbortError');
      const wrapped = new GeminiFeedbackError(
        `Gemini request failed: ${rawMsg.replaceAll(trimmedKey, '[REDACTED]')}`,
        502
      );
      if (isTimeout && hasNextModel && deadline - Date.now() >= MIN_REMAINING_RETRY_MS) {
        lastError = wrapped;
        continue;
      }
      throw wrapped;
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
        const finishReason = (
          payload as { candidates?: Array<{ finishReason?: unknown }> }
        )?.candidates?.[0]?.finishReason;
        if (finishReason === 'MAX_TOKENS') {
          throw new GeminiFeedbackError('Gemini feedback truncated at maxOutputTokens', 502);
        }
        throw new GeminiFeedbackError('Gemini returned malformed JSON feedback', 502);
      }
      return { parsed, modelUsed: activeModel };
    }

    const bodyText = await res.text().catch(() => '');
    const safeBody = bodyText.replaceAll(trimmedKey, '[REDACTED]').slice(0, 260);
    const isRetryableStatus = res.status === 404 || (res.status >= 500 && res.status <= 504);

    if (isRetryableStatus && hasNextModel && deadline - Date.now() >= MIN_REMAINING_RETRY_MS) {
      lastError = new GeminiFeedbackError(
        `Gemini model "${activeModel}" failed (HTTP ${res.status}): ${safeBody}`,
        502
      );
      continue;
    }

    const status = res.status === 429 ? 429 : 502;
    throw new GeminiFeedbackError(`Gemini HTTP ${res.status}: ${safeBody}`, status);
  }

  throw lastError ?? new GeminiFeedbackError('Gemini request failed', 502);
}
