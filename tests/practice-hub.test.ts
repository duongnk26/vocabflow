import { describe, expect, it } from 'vitest';
import {
  countCompletedToday,
  createEmptyPracticeHistory,
  getRecommendedPracticeSkill,
  PRACTICE_HUB_STORAGE_KEY,
  readPracticeHistory,
  recordPracticeCompletion
} from '../src/domain/practiceHub';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    }
  };
}

describe('practiceHub', () => {
  it('picks the first available skill when history is empty', () => {
    const history = createEmptyPracticeHistory();
    expect(getRecommendedPracticeSkill(history, '2026-12-31')).toBe('listening');
  });

  it('skips skills already completed today and respects availableSkills', () => {
    const history = createEmptyPracticeHistory();
    history.listening = { lastPracticedDate: '2026-12-31', sessionsCount: 1 };
    history.speaking = { lastPracticedDate: '2026-12-31', sessionsCount: 1 };
    history.reading = { lastPracticedDate: '2026-12-31', sessionsCount: 1 };

    // Phase 1: writing not yet available → should jump to colloc
    expect(
      getRecommendedPracticeSkill(history, '2026-12-31', [
        'listening',
        'speaking',
        'reading',
        'colloc'
      ])
    ).toBe('colloc');

    // Phase 2: writing available → should pick writing before colloc
    expect(getRecommendedPracticeSkill(history, '2026-12-31')).toBe('writing');
  });

  it('prefers the skill practiced longest ago when all skills have prior history', () => {
    const history = createEmptyPracticeHistory();
    history.listening = { lastPracticedDate: '2026-12-30', sessionsCount: 2 };
    history.speaking = { lastPracticedDate: '2026-12-28', sessionsCount: 1 };
    history.reading = { lastPracticedDate: '2026-12-25', sessionsCount: 3 };
    history.writing = { lastPracticedDate: '2026-12-29', sessionsCount: 1 };
    history.colloc = { lastPracticedDate: '2026-12-27', sessionsCount: 1 };

    expect(getRecommendedPracticeSkill(history, '2026-12-31')).toBe('reading');
  });

  it('falls back to the first available skill when all skills are done today', () => {
    const history = createEmptyPracticeHistory();
    for (const id of ['listening', 'speaking', 'reading', 'writing', 'colloc'] as const) {
      history[id] = { lastPracticedDate: '2026-12-31', sessionsCount: 1 };
    }
    expect(getRecommendedPracticeSkill(history, '2026-12-31')).toBe('listening');
    expect(countCompletedToday(history, '2026-12-31')).toBe(5);
  });

  it('persists and reads completions safely in storage', () => {
    const storage = createMemoryStorage();
    recordPracticeCompletion('speaking', '2026-12-31', storage);
    recordPracticeCompletion('speaking', '2026-12-31', storage);
    const loaded = readPracticeHistory(storage);
    expect(loaded.speaking).toEqual({
      lastPracticedDate: '2026-12-31',
      sessionsCount: 2
    });
    expect(loaded.listening.sessionsCount).toBe(0);

    // Handles corrupted JSON gracefully
    storage.setItem(PRACTICE_HUB_STORAGE_KEY, '{bad-json');
    expect(readPracticeHistory(storage).speaking.sessionsCount).toBe(0);
  });
});
