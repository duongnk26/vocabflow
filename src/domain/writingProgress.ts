export const WRITING_HISTORY_STORAGE_KEY = 'vf_writing_history_v1';

export type WritingLastResult = 'correct' | 'wrong';

export interface WritingItemHistoryEntry {
  attempts: number;
  correct: number;
  lastResult: WritingLastResult;
  lastSeenAt: number;
}

export type WritingHistoryMap = Record<string, WritingItemHistoryEntry>;

export interface WritingProgressStats {
  total: number;
  seen: number;
  mastered: number;
  missed: number;
}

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

export function readWritingHistory(storage?: Storage): WritingHistoryMap {
  const target = getSafeStorage(storage);
  if (!target) return {};
  try {
    const raw = target.getItem(WRITING_HISTORY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: WritingHistoryMap = {};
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
      const lastResult: WritingLastResult | null =
        obj.lastResult === 'correct' || obj.lastResult === 'wrong' ? obj.lastResult : null;
      const lastSeenAt =
        typeof obj.lastSeenAt === 'number' && Number.isFinite(obj.lastSeenAt)
          ? obj.lastSeenAt
          : 0;
      if (attempts > 0 && lastResult !== null) {
        result[id] = { attempts, correct, lastResult, lastSeenAt };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function recordWritingItemResult(
  itemId: string,
  isCorrect: boolean,
  now: number = Date.now(),
  storage?: Storage
): WritingHistoryMap {
  const current = readWritingHistory(storage);
  const existing = current[itemId];
  const next: WritingHistoryMap = {
    ...current,
    [itemId]: {
      attempts: (existing?.attempts ?? 0) + 1,
      correct: (existing?.correct ?? 0) + (isCorrect ? 1 : 0),
      lastResult: isCorrect ? 'correct' : 'wrong',
      lastSeenAt: now
    }
  };
  const target = getSafeStorage(storage);
  if (target) {
    try {
      target.setItem(WRITING_HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota / private mode errors
    }
  }
  return next;
}

export function computeWritingProgressStats(
  items: readonly { id: string }[],
  history: WritingHistoryMap
): WritingProgressStats {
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
