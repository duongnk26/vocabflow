import { describe, expect, it } from 'vitest';
import {
  computeReadingAnalytics,
  computeReadingProgressStats,
  READING_HISTORY_STORAGE_KEY,
  readReadingHistory,
  recordReadingItemResult,
  type ReadingHistoryMap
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

  it('computes Reading analytics and adapts recommendations to weakest skill and band progression', () => {
    // 1. Empty history -> start Band 4.5-5.0
    const empty = computeReadingAnalytics({});
    expect(empty.passagesSeen).toBe(0);
    expect(empty.overallAccuracyPct).toBeNull();
    expect(empty.recommendation.launchConfig).toEqual({
      workspace: 'passage',
      bandFilter: '4.5-5.0'
    });

    // 2. Weak TFNG (< 70%, >= 2 attempts) -> target TFNG
    const weakTfng: ReadingHistoryMap = {
      'rp:edu:01': { kind: 'passage', band: '4.5', attempts: 1, correct: 0, lastResult: 'wrong', lastSeenAt: 1 },
      'rp:edu:01:q1': { kind: 'question', questionType: 'tfng', band: '4.5', attempts: 2, correct: 1, lastResult: 'wrong', lastSeenAt: 2 },
      'rp:edu:01:q3': { kind: 'question', questionType: 'gap_fill', band: '4.5', attempts: 2, correct: 2, lastResult: 'correct', lastSeenAt: 3 }
    };
    const tfngRes = computeReadingAnalytics(weakTfng);
    expect(tfngRes.recommendation.severity).toBe('warning');
    expect(tfngRes.recommendation.launchConfig).toEqual({
      workspace: 'passage',
      questionTypeFilter: 'tfng'
    });
    expect(tfngRes.skillMetrics.find((m) => m.key === 'tfng')?.accuracyPct).toBe(50);

    // 3. Strong passage questions but weak Sentence Lab -> route to drill/sentence
    const weakSentence: ReadingHistoryMap = {
      'rp:edu:01': { kind: 'passage', band: '5.0', attempts: 1, correct: 1, lastResult: 'correct', lastSeenAt: 1 },
      'rp:edu:01:q1': { kind: 'question', questionType: 'tfng', band: '5.0', attempts: 2, correct: 2, lastResult: 'correct', lastSeenAt: 2 },
      'rs:sp:01': { kind: 'sentence', questionType: 'sentence_paraphrase', band: '5.0', attempts: 3, correct: 1, lastResult: 'wrong', lastSeenAt: 3 }
    };
    const sentRes = computeReadingAnalytics(weakSentence);
    expect(sentRes.recommendation.launchConfig).toEqual({
      workspace: 'drill',
      drillSubMode: 'sentence'
    });

    // 4. Band 4.5-5.0 mastered >= 8 -> advance to Band 5.5
    const bandDone: ReadingHistoryMap = {};
    for (let i = 0; i < 8; i++) {
      bandDone[`rp:low:${i}`] = {
        kind: 'passage',
        band: i % 2 === 0 ? '4.5' : '5.0',
        attempts: 1,
        correct: 1,
        lastResult: 'correct',
        lastSeenAt: i
      };
    }
    expect(computeReadingAnalytics(bandDone).recommendation.launchConfig).toEqual({
      workspace: 'passage',
      bandFilter: '5.5'
    });

    // 5. Band 5.5 also mastered >= 8 -> advance to Band 6.0
    for (let i = 0; i < 8; i++) {
      bandDone[`rp:mid:${i}`] = {
        kind: 'passage',
        band: '5.5',
        attempts: 1,
        correct: 1,
        lastResult: 'correct',
        lastSeenAt: 100 + i
      };
    }
    expect(computeReadingAnalytics(bandDone).recommendation.launchConfig).toEqual({
      workspace: 'passage',
      bandFilter: '6.0'
    });
  });
});
