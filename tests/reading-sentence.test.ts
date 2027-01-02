import { describe, expect, it } from 'vitest';
import rawSentences from '../src/data/readingSentences.json';
import {
  buildSentenceLabSession,
  buildSentenceRetrySession,
  filterSentenceItems,
  type ReadingSentenceItem
} from '../src/domain/readingSentence';
import type { ReadingHistoryMap } from '../src/domain/readingProgress';

const ITEMS = rawSentences as ReadingSentenceItem[];

describe('Reading Sentence Lab domain engine', () => {
  it('filters by drill type and band level', () => {
    const para = filterSentenceItems(ITEMS, { typeFilter: 'sentence_paraphrase' });
    const ref = filterSentenceItems(ITEMS, { typeFilter: 'pronoun_reference' });
    expect(para.length).toBeGreaterThanOrEqual(38);
    expect(ref.length).toBeGreaterThanOrEqual(26);
    expect(ITEMS.length).toBeGreaterThanOrEqual(64);

    const low = filterSentenceItems(ITEMS, { bandFilter: '4.5-5.0' });
    expect(low.length).toBeGreaterThanOrEqual(8);
    expect(low.every((x) => x.band === '4.5' || x.band === '5.0')).toBe(true);

    const band65 = filterSentenceItems(ITEMS, { bandFilter: '6.5' });
    expect(band65.length).toBeGreaterThanOrEqual(16);
    expect(band65.every((x) => x.band === '6.5')).toBe(true);
  });

  it('orders questions by smart picker priority and shuffles 4 unique options', () => {
    const subset = ITEMS.slice(0, 4);
    const history: ReadingHistoryMap = {
      [subset[0].id]: {
        kind: 'sentence',
        attempts: 2,
        correct: 2,
        lastResult: 'correct',
        lastSeenAt: 100
      },
      [subset[1].id]: {
        kind: 'sentence',
        attempts: 1,
        correct: 0,
        lastResult: 'wrong',
        lastSeenAt: 500
      },
      [subset[2].id]: {
        kind: 'sentence',
        attempts: 1,
        correct: 1,
        lastResult: 'correct',
        lastSeenAt: 900
      }
      // subset[3] is unseen
    };

    const session = buildSentenceLabSession({
      items: subset,
      history,
      count: 4,
      rng: () => 0.41
    });

    expect(session.questions.map((q) => q.item.id)).toEqual([
      subset[1].id, // missed
      subset[3].id, // unseen
      subset[0].id, // mastered oldest
      subset[2].id  // mastered newest
    ]);

    for (const q of session.questions) {
      expect(q.options).toHaveLength(4);
      expect(q.options.filter((o) => o.isCorrect)).toHaveLength(1);
      expect(q.options.filter((o) => o.isTrap)).toHaveLength(1);
    }

    const retry = buildSentenceRetrySession([subset[0], subset[1], subset[0]], () => 0.5);
    expect(retry).toHaveLength(2);
  });

  it('validates targetPhrase presence in every curated Sentence Lab item', () => {
    for (const item of ITEMS) {
      expect(
        item.sentenceEn.toLowerCase(),
        `${item.id} missing targetPhrase "${item.targetPhrase}"`
      ).toContain(item.targetPhrase.toLowerCase());
      expect(item.options).toHaveLength(4);
      expect(item.correctIndex).not.toBe(item.distractorTrapIndex);
    }
  });
});
