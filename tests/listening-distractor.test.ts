import { describe, expect, it } from 'vitest';
import {
  buildDistractorRetrySession,
  buildDistractorSession,
  computeDistractorSummary,
  highlightPivotInText,
  LISTENING_DISTRACTOR_ITEMS,
  type DistractorTrapType
} from '../src/domain/listeningDistractor';

function makeSeededRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('listeningDistractors dataset invariants', () => {
  it('contains 45 unique items split evenly across all 3 trap types', () => {
    expect(LISTENING_DISTRACTOR_ITEMS).toHaveLength(45);

    const ids = new Set<string>();
    const trapCounts: Record<DistractorTrapType, number> = {
      self_correction: 0,
      speaker_disagreement: 0,
      criteria_elimination: 0
    };

    for (const item of LISTENING_DISTRACTOR_ITEMS) {
      expect(ids.has(item.id)).toBe(false);
      ids.add(item.id);
      trapCounts[item.trapType] += 1;

      expect(item.part === 'part3' || item.part === 'part4').toBe(true);
      expect(item.question.trim().length).toBeGreaterThan(0);
      expect(item.explanationVi.trim().length).toBeGreaterThan(0);
      expect(item.turns.length).toBeGreaterThan(0);

      expect(item.options).toHaveLength(4);
      const uniqueOpts = new Set(item.options.map((o) => o.trim().toLowerCase()));
      expect(uniqueOpts.size).toBe(4);
      for (const opt of item.options) {
        expect(opt.trim().length).toBeGreaterThan(0);
      }

      expect(item.correctIndex).toBeGreaterThanOrEqual(0);
      expect(item.correctIndex).toBeLessThanOrEqual(3);
      expect(item.distractorIndex).toBeGreaterThanOrEqual(0);
      expect(item.distractorIndex).toBeLessThanOrEqual(3);
      expect(item.correctIndex).not.toBe(item.distractorIndex);

      const pivotLower = item.pivotPhrase.trim().toLowerCase();
      expect(pivotLower.length).toBeGreaterThan(0);
      const matchedInTurn = item.turns.some((t) =>
        t.text.toLowerCase().includes(pivotLower)
      );
      expect(matchedInTurn, `pivotPhrase "${item.pivotPhrase}" missing in ${item.id}`).toBe(true);
    }

    expect(trapCounts.self_correction).toBe(15);
    expect(trapCounts.speaker_disagreement).toBe(15);
    expect(trapCounts.criteria_elimination).toBe(15);
  });
});

describe('listeningDistractor domain helpers', () => {
  it('filters by part and trapType and preserves option correctness after shuffling', () => {
    const rng = makeSeededRng(1234);
    const part3 = buildDistractorSession({
      partFilter: 'part3',
      trapFilter: 'speaker_disagreement',
      count: 10,
      rng
    });

    expect(part3.eligibleCount).toBe(15);
    expect(part3.questions).toHaveLength(10);

    for (const q of part3.questions) {
      expect(q.item.part).toBe('part3');
      expect(q.item.trapType).toBe('speaker_disagreement');
      expect(q.options).toHaveLength(4);

      const correctOpts = q.options.filter((o) => o.isCorrect);
      const distractorOpts = q.options.filter((o) => o.isDistractor);
      expect(correctOpts).toHaveLength(1);
      expect(distractorOpts).toHaveLength(1);
      expect(correctOpts[0].text).toBe(q.item.options[q.item.correctIndex]);
      expect(distractorOpts[0].text).toBe(q.item.options[q.item.distractorIndex]);
    }
  });

  it('deduplicates missed items in retry session', () => {
    const sample = LISTENING_DISTRACTOR_ITEMS.slice(0, 3);
    const retry = buildDistractorRetrySession([sample[0], sample[1], sample[0]], makeSeededRng(7));
    expect(retry).toHaveLength(2);
    expect(new Set(retry.map((q) => q.id))).toEqual(new Set([sample[0].id, sample[1].id]));
  });

  it('highlights pivot phrases case-insensitively and returns null when missing', () => {
    const seg = highlightPivotInText(
      'Actually, wait a second—we moved it to Friday.',
      'actually, WAIT a second'
    );
    expect(seg).toEqual({
      before: '',
      match: 'Actually, wait a second',
      after: '—we moved it to Friday.'
    });
    expect(highlightPivotInText('Plain sentence.', 'on second thought')).toBeNull();
  });

  it('computes summary stats accurately', () => {
    const summary = computeDistractorSummary([
      { itemId: '1', isCorrect: true, fellForDistractor: false },
      { itemId: '2', isCorrect: true, fellForDistractor: false },
      { itemId: '3', isCorrect: false, fellForDistractor: true },
      { itemId: '4', isCorrect: false, fellForDistractor: false }
    ]);

    expect(summary).toEqual({
      total: 4,
      correct: 2,
      fellForDistractor: 1,
      otherWrong: 1,
      accuracyPct: 50,
      trapsAvoided: 2
    });
  });
});
