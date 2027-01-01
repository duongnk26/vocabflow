export const READING_HISTORY_STORAGE_KEY = 'vf_reading_history_v1';

export type ReadingLastResult = 'correct' | 'wrong';
export type ReadingItemKind = 'paraphrase' | 'sentence' | 'passage' | 'question';

export interface ReadingItemHistoryEntry {
  kind: ReadingItemKind;
  attempts: number;
  correct: number;
  lastResult: ReadingLastResult;
  lastSeenAt: number;
  questionType?: string;
  band?: string;
}

export type ReadingHistoryMap = Record<string, ReadingItemHistoryEntry>;

export interface ReadingProgressStats {
  total: number;
  seen: number;
  mastered: number;
  missed: number;
}

export interface RecordReadingMeta {
  kind?: ReadingItemKind;
  questionType?: string;
  band?: string;
}

const VALID_KINDS = new Set<ReadingItemKind>(['paraphrase', 'sentence', 'passage', 'question']);

function getSafeStorage(explicit?: Storage): Storage | null {
  if (explicit) return explicit;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function readReadingHistory(storage?: Storage): ReadingHistoryMap {
  const target = getSafeStorage(storage);
  if (!target) return {};
  try {
    const raw = target.getItem(READING_HISTORY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: ReadingHistoryMap = {};
    for (const [id, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const obj = entry as Record<string, unknown>;
      const attempts =
        typeof obj.attempts === 'number' && Number.isFinite(obj.attempts)
          ? Math.max(0, Math.floor(obj.attempts))
          : 0;
      const rawCorrect =
        typeof obj.correct === 'number' && Number.isFinite(obj.correct)
          ? Math.max(0, Math.floor(obj.correct))
          : 0;
      const correct = Math.min(attempts, rawCorrect);
      const lastResult: ReadingLastResult | null =
        obj.lastResult === 'correct' || obj.lastResult === 'wrong' ? obj.lastResult : null;
      const lastSeenAt =
        typeof obj.lastSeenAt === 'number' && Number.isFinite(obj.lastSeenAt)
          ? obj.lastSeenAt
          : 0;
      const kind: ReadingItemKind =
        typeof obj.kind === 'string' && VALID_KINDS.has(obj.kind as ReadingItemKind)
          ? (obj.kind as ReadingItemKind)
          : 'paraphrase';
      if (attempts > 0 && lastResult !== null) {
        const clean: ReadingItemHistoryEntry = {
          kind,
          attempts,
          correct,
          lastResult,
          lastSeenAt
        };
        if (typeof obj.questionType === 'string' && obj.questionType.trim()) {
          clean.questionType = obj.questionType.trim();
        }
        if (typeof obj.band === 'string' && obj.band.trim()) {
          clean.band = obj.band.trim();
        }
        result[id] = clean;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function recordReadingItemResult(
  itemId: string,
  isCorrect: boolean,
  meta?: RecordReadingMeta,
  now: number = Date.now(),
  storage?: Storage
): ReadingHistoryMap {
  const current = readReadingHistory(storage);
  const existing = current[itemId];
  const nextEntry: ReadingItemHistoryEntry = {
    kind: meta?.kind ?? existing?.kind ?? 'paraphrase',
    attempts: (existing?.attempts ?? 0) + 1,
    correct: (existing?.correct ?? 0) + (isCorrect ? 1 : 0),
    lastResult: isCorrect ? 'correct' : 'wrong',
    lastSeenAt: now
  };
  const questionType = meta?.questionType ?? existing?.questionType;
  if (questionType && questionType.trim()) {
    nextEntry.questionType = questionType.trim();
  }
  const band = meta?.band ?? existing?.band;
  if (band && band.trim()) {
    nextEntry.band = band.trim();
  }

  const next: ReadingHistoryMap = {
    ...current,
    [itemId]: nextEntry
  };
  const target = getSafeStorage(storage);
  if (target) {
    try {
      target.setItem(READING_HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota / private mode errors
    }
  }
  return next;
}

export function computeReadingProgressStats(
  items: readonly { id: string }[],
  history: ReadingHistoryMap
): ReadingProgressStats {
  let seen = 0;
  let mastered = 0;
  let missed = 0;

  for (const item of items) {
    const entry = history[item.id];
    if (!entry) continue;
    seen += 1;
    if (entry.lastResult === 'correct') {
      mastered += 1;
    } else {
      missed += 1;
    }
  }

  return {
    total: items.length,
    seen,
    mastered,
    missed
  };
}
