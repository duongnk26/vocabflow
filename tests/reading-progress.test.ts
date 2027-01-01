import { describe, expect, it } from 'vitest';
import {
  computeReadingProgressStats,
  READING_HISTORY_STORAGE_KEY,
  readReadingHistory,
  recordReadingItemResult
} from '../src/domain/readingProgress';

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    }
  };
}

describe('Reading per-item progress store', () => {
  it('returns empty map for missing or corrupt storage', () => {
    const storage = makeMemoryStorage();
    expect(readReadingHistory(storage)).toEqual({});

    storage.setItem(READING_HISTORY_STORAGE_KEY, '{not valid json');
    expect(readReadingHistory(storage)).toEqual({});

    storage.setItem(READING_HISTORY_STORAGE_KEY, '[]');
    expect(readReadingHistory(storage)).toEqual({});

    storage.setItem(
      READING_HISTORY_STORAGE_KEY,
      JSON.stringify({
        bad1: { attempts: 0, correct: 0, lastResult: 'correct', lastSeenAt: 1 },
        bad2: { attempts: 2, correct: 1, lastResult: 'invalid', lastSeenAt: 1 },
        good: {
          kind: 'question',
          questionType: 'tfng',
          band: '5.5',
          attempts: 3,
          correct: 99,
          lastResult: 'wrong',
          lastSeenAt: 100
        }
      })
    );
    expect(readReadingHistory(storage)).toEqual({
      good: {
        kind: 'question',
        questionType: 'tfng',
        band: '5.5',
        attempts: 3,
        correct: 3,
        lastResult: 'wrong',
        lastSeenAt: 100
      }
    });
  });

  it('records attempts, preserves metadata, and computes progress stats', () => {
    const storage = makeMemoryStorage();

    recordReadingItemResult(
      'ielts:env:mitigate',
      false,
      { kind: 'paraphrase', questionType: 'paraphrase', band: '6.0' },
      1000,
      storage
    );
    let history = recordReadingItemResult('ielts:env:mitigate', true, undefined, 2000, storage);

    expect(history['ielts:env:mitigate']).toEqual({
      kind: 'paraphrase',
      questionType: 'paraphrase',
      band: '6.0',
      attempts: 2,
      correct: 1,
      lastResult: 'correct',
      lastSeenAt: 2000
    });

    history = recordReadingItemResult(
      'ielts:edu:literacy',
      false,
      { kind: 'paraphrase', band: '5.5' },
      3000,
      storage
    );

    const stats = computeReadingProgressStats(
      [{ id: 'ielts:env:mitigate' }, { id: 'ielts:edu:literacy' }, { id: 'ielts:work:commute' }],
      history
    );
    expect(stats).toEqual({
      total: 3,
      seen: 2,
      mastered: 1,
      missed: 1
    });
  });
});
