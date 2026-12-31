import { describe, expect, it } from 'vitest';
import {
  buildShuffledChunkIndices,
  buildWritingRetrySession,
  buildWritingSession,
  computeWritingSummary,
  evaluateSentenceBuild,
  evaluateWritingChoice,
  formatChunkForDisplay,
  WRITING_TASK2_ITEMS,
  type WritingBuildItem,
  type WritingChoiceItem,
  type WritingChoiceQuestion
} from '../src/domain/writingTask2';

describe('writingTask2 data integrity', () => {
  it('contains 45 unique items split evenly across 3 modes', () => {
    expect(WRITING_TASK2_ITEMS).toHaveLength(45);
    const ids = new Set(WRITING_TASK2_ITEMS.map((i) => i.id));
    expect(ids.size).toBe(45);

    const connectors = WRITING_TASK2_ITEMS.filter((i) => i.mode === 'connector');
    const avoidRepeat = WRITING_TASK2_ITEMS.filter((i) => i.mode === 'avoid_repeat');
    const sentenceBuild = WRITING_TASK2_ITEMS.filter((i) => i.mode === 'sentence_build');

    expect(connectors).toHaveLength(15);
    expect(avoidRepeat).toHaveLength(15);
    expect(sentenceBuild).toHaveLength(15);
  });

  it('has valid options/correctIndex for choice items and matching chunks for build items', () => {
    for (const item of WRITING_TASK2_ITEMS) {
      expect(item.fullSentenceEn.trim().length).toBeGreaterThan(10);
      expect(item.explainVi.trim().length).toBeGreaterThan(8);

      if (item.mode === 'sentence_build') {
        expect(item.chunks.length).toBeGreaterThanOrEqual(5);
        expect(new Set(item.chunks).size).toBe(item.chunks.length);
        expect(item.correctOrder.length).toBe(item.chunks.length);
        const built = item.correctOrder.map((idx) => item.chunks[idx]).join(' ');
        expect(built).toBe(item.fullSentenceEn);
      } else {
        expect(item.options).toHaveLength(4);
        expect(item.correctIndex).toBeGreaterThanOrEqual(0);
        expect(item.correctIndex).toBeLessThan(item.options.length);
      }
    }
  });

  it('fixes grammar issues in w-rep-04 and w-rep-10', () => {
    const rep04 = WRITING_TASK2_ITEMS.find((i) => i.id === 'w-rep-04');
    const rep10 = WRITING_TASK2_ITEMS.find((i) => i.id === 'w-rep-10');
    expect(rep04?.promptEn).toContain('to hear');
    expect(rep10?.promptEn).toContain('[the local food]');
  });
});

describe('writingTask2 logic', () => {
  it('filters and caps session count properly', () => {
    const session = buildWritingSession({
      modeFilter: 'connector',
      count: 5,
      rng: () => 0.42
    });
    expect(session).toHaveLength(5);
    expect(session.every((q) => q.item.mode === 'connector')).toBe(true);
  });

  it('shuffles sentence_build chunks away from the exact solved order', () => {
    const buildItem = WRITING_TASK2_ITEMS.find(
      (i): i is WritingBuildItem => i.mode === 'sentence_build'
    )!;
    const shuffled = buildShuffledChunkIndices(buildItem, () => 0.99);
    expect(shuffled.length).toBe(buildItem.chunks.length);
    expect(shuffled.every((v, idx) => v === buildItem.correctOrder[idx])).toBe(false);
  });

  it('evaluates choice and build answers accurately', () => {
    const choiceItem = WRITING_TASK2_ITEMS.find(
      (i): i is WritingChoiceItem => i.mode === 'connector'
    )!;
    expect(evaluateWritingChoice(choiceItem, choiceItem.correctIndex)).toBe(true);
    expect(evaluateWritingChoice(choiceItem, (choiceItem.correctIndex + 1) % 4)).toBe(false);

    const buildItem = WRITING_TASK2_ITEMS.find(
      (i): i is WritingBuildItem => i.mode === 'sentence_build'
    )!;
    expect(evaluateSentenceBuild(buildItem, buildItem.correctOrder)).toBe(true);
    expect(evaluateSentenceBuild(buildItem, [...buildItem.correctOrder].reverse())).toBe(false);
    expect(evaluateSentenceBuild(buildItem, buildItem.correctOrder.slice(0, 2))).toBe(false);
  });

  it('shuffles choice options while preserving correct answer mapping across seeds', () => {
    const positions = new Set<number>();
    const makeRng = (seed: number) => {
      let s = seed;
      return () => {
        s = (s * 16807) % 2147483647;
        return (s - 1) / 2147483646;
      };
    };

    for (let seed = 1; seed <= 20; seed += 1) {
      const session = buildWritingSession({
        modeFilter: 'avoid_repeat',
        count: 15,
        rng: makeRng(seed)
      }) as WritingChoiceQuestion[];

      for (const q of session) {
        expect(q.shuffledOptions).toHaveLength(4);
        expect([...q.shuffledOptions].sort()).toEqual([...q.item.options].sort());
        expect(q.shuffledOptions[q.correctIndex]).toBe(q.item.options[q.item.correctIndex]);
        expect(evaluateWritingChoice(q, q.correctIndex)).toBe(true);
        expect(evaluateWritingChoice(q, (q.correctIndex + 1) % 4)).toBe(false);
        positions.add(q.correctIndex);
      }
    }

    expect(positions.size).toBe(4);
  });

  it('formats sentence_build chunks by stripping trailing period and lowering regular starts', () => {
    expect(formatChunkForDisplay('Although online learning')).toBe('although online learning');
    expect(formatChunkForDisplay('can be reduced.')).toBe('can be reduced');
    expect(formatChunkForDisplay('In conclusion,')).toBe('in conclusion,');
    expect(formatChunkForDisplay('I strongly believe')).toBe('I strongly believe');
    expect(formatChunkForDisplay('English is useful.')).toBe('English is useful');
    expect(formatChunkForDisplay('IELTS candidates need')).toBe('IELTS candidates need');
  });

  it('computes summary and builds retry session', () => {
    const summary = computeWritingSummary([
      { itemId: '1', mode: 'connector', isCorrect: true },
      { itemId: '2', mode: 'avoid_repeat', isCorrect: false },
      { itemId: '3', mode: 'sentence_build', isCorrect: true }
    ]);
    expect(summary).toEqual({ total: 3, correct: 2, accuracyPct: 67 });

    const retry = buildWritingRetrySession([WRITING_TASK2_ITEMS[0], WRITING_TASK2_ITEMS[30]]);
    expect(retry).toHaveLength(2);
    expect(retry[1].item.mode).toBe('sentence_build');
  });
});
