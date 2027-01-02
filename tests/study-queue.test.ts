import { describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import {
  buildPracticeQueue,
  buildStudyQueue,
  compareNewCards,
  computeDeckDueCounts,
  countCardWords,
  getIeltsBandRank,
  matchesUnitFilter
} from '../src/domain/deckHelpers';
import { getStudyDateStr } from '../src/domain/date';
import { computeFutureDueForecast, computeRetention } from '../src/domain/stats';
import type { EffectiveCard, ReviewLog } from '../src/types/vocab';

function makeCard(overrides: Partial<EffectiveCard> & { id: string }): EffectiveCard {
  return {
    deck: 'oxford3000',
    word: overrides.id,
    pos: 'noun',
    ipa: '',
    meaning: 'nghĩa',
    exampleEn: '',
    exampleVi: '',
    note: '',
    tag: 'oxford3000: b1',
    repetitions: 0,
    interval: 0,
    easeFactor: 2.5,
    nextReview: 0,
    isNew: true,
    lastReviewed: null,
    createdAt: 1,
    isCatalog: true,
    isCustom: false,
    state: 'new',
    stepIndex: 0,
    lapses: 0,
    stability: null,
    difficulty: null,
    isSuspended: false,
    buriedUntil: null,
    resetAt: null,
    ...overrides
  };
}

describe('Anki-style study queue', () => {
  const now = new Date(2026, 11, 26, 10, 0, 0).getTime();
  const todayStr = getStudyDateStr(new Date(now), 4);

  it('prioritizes due learning/relearning -> due reviews -> new cards', () => {
    const cards = [
      makeCard({ id: 'new1', isNew: true, state: 'new', createdAt: 1 }),
      makeCard({ id: 'rev1', isNew: false, state: 'review', interval: 5, nextReview: now - 10_000 }),
      makeCard({ id: 'lrn1', isNew: false, state: 'relearning', interval: 0.007, nextReview: now - 5_000 })
    ];
    const res = buildStudyQueue({
      cards,
      deckFilter: 'oxford3000',
      unitFilter: 'all',
      dailyNewLimit: 10,
      todayNewStudied: 0,
      now
    });
    expect(res.queue.map((c) => c.id)).toEqual(['lrn1', 'rev1', 'new1']);
  });

  it('filters out suspended cards and cards buried for today', () => {
    const cards = [
      makeCard({ id: 'active', isNew: false, state: 'review', interval: 5, nextReview: now - 1_000 }),
      makeCard({ id: 'sus', isNew: false, state: 'review', interval: 5, nextReview: now - 1_000, isSuspended: true }),
      makeCard({ id: 'buried', isNew: false, state: 'review', interval: 5, nextReview: now - 1_000, buriedUntil: todayStr })
    ];
    const counts = computeDeckDueCounts(cards, now, 4);
    expect(counts.dueReview).toBe(1);
    expect(counts.suspendedCount).toBe(1);

    const res = buildStudyQueue({
      cards,
      deckFilter: 'oxford3000',
      unitFilter: 'all',
      dailyNewLimit: 10,
      todayNewStudied: 0,
      now
    });
    expect(res.queue.map((c) => c.id)).toEqual(['active']);
  });

  it('pulls learning cards due within learnAheadMinutes when queue is empty', () => {
    const cards = [
      makeCard({
        id: 'ahead',
        isNew: false,
        state: 'learning',
        nextReview: now + 10 * 60 * 1000
      }),
      makeCard({
        id: 'tooFar',
        isNew: false,
        state: 'learning',
        nextReview: now + 45 * 60 * 1000
      })
    ];
    const res = buildStudyQueue({
      cards,
      deckFilter: 'oxford3000',
      unitFilter: 'all',
      dailyNewLimit: 10,
      todayNewStudied: 10,
      learnAheadMinutes: 20,
      now
    });
    expect(res.queue.map((c) => c.id)).toEqual(['ahead']);
  });

  it('respects dailyReviewLimit and newCardOrder', () => {
    const cards = [
      makeCard({ id: 'r1', isNew: false, state: 'review', interval: 10, nextReview: now - 5_000 }),
      makeCard({ id: 'r2', isNew: false, state: 'review', interval: 2, nextReview: now - 1_000 }),
      makeCard({ id: 'n1', isNew: true, state: 'new', createdAt: 1 })
    ];
    const res = buildStudyQueue({
      cards,
      deckFilter: 'oxford3000',
      unitFilter: 'all',
      dailyNewLimit: 5,
      dailyReviewLimit: 1,
      todayNewStudied: 0,
      todayReviewedCount: 0,
      newCardOrder: 'new_first',
      reviewOrder: 'interval_asc',
      now
    });
    expect(res.queue.map((c) => c.id)).toEqual(['n1', 'r2']);
  });

  it('builds practice queue strictly from non-new active cards', () => {
    const cards = [
      makeCard({ id: 'n1', isNew: true, state: 'new' }),
      makeCard({ id: 'r1', isNew: false, state: 'review', nextReview: now + 5 * 86_400_000 })
    ];
    const practice = buildPracticeQueue(cards, 'oxford3000', 'all', 10, now, 4);
    expect(practice.map((c) => c.id)).toEqual(['r1']);
  });

  it('sorts ielts4to6 new cards from easy to hard: lower band -> single words -> createdAt', () => {
    const cards = [
      makeCard({
        id: 'pursue',
        deck: 'ielts4to6',
        word: 'pursue higher education',
        tag: 'IELTS: Education & Learning',
        bandTarget: '5.5',
        createdAt: 1
      }),
      makeCard({
        id: 'tertiary',
        deck: 'ielts4to6',
        word: 'tertiary education',
        tag: 'IELTS: Education & Learning',
        bandTarget: '6.0',
        createdAt: 2
      }),
      makeCard({
        id: 'distance',
        deck: 'ielts4to6',
        word: 'distance learning',
        tag: 'IELTS: Education & Learning',
        bandTarget: '5.0',
        createdAt: 3
      }),
      makeCard({
        id: 'tuition',
        deck: 'ielts4to6',
        word: 'tuition',
        tag: 'IELTS: Education & Learning',
        bandTarget: '5.0',
        createdAt: 4
      }),
      makeCard({
        id: 'scholarship',
        deck: 'ielts4to6',
        word: 'scholarship',
        tag: 'IELTS: Education & Learning',
        bandTarget: '5.0',
        createdAt: 5
      }),
      makeCard({
        id: 'graduate',
        deck: 'ielts4to6',
        word: 'graduate',
        tag: 'IELTS: Education & Learning',
        bandTarget: '4.5',
        createdAt: 6
      }),
      makeCard({
        id: 'syllabus',
        deck: 'ielts4to6',
        word: 'syllabus',
        tag: 'IELTS: Education & Learning',
        bandTarget: '5.5',
        createdAt: 7
      }),
      makeCard({
        id: 'customNoBand',
        deck: 'ielts4to6',
        word: 'customword',
        tag: 'IELTS: Education & Learning',
        bandTarget: undefined,
        createdAt: 0
      })
    ];

    const res = buildStudyQueue({
      cards,
      deckFilter: 'ielts4to6',
      unitFilter: 'all',
      dailyNewLimit: 10,
      todayNewStudied: 0,
      now
    });

    expect(res.queue.map((c) => c.id)).toEqual([
      'graduate',
      'tuition',
      'scholarship',
      'distance',
      'syllabus',
      'pursue',
      'tertiary',
      'customNoBand'
    ]);

    expect(getIeltsBandRank('4.5')).toBe(1);
    expect(getIeltsBandRank('6.0')).toBe(4);
    expect(getIeltsBandRank('6.5')).toBe(5);
    expect(getIeltsBandRank(undefined)).toBe(6);
    expect(countCardWords('pursue higher education')).toBe(3);
    expect(countCardWords('long-term')).toBe(1);
  });

  it('preserves createdAt order for oxford3000 and grade11 even when bandTarget differs', () => {
    const oxA = makeCard({
      id: 'ox1',
      deck: 'oxford3000',
      word: 'you',
      bandTarget: undefined,
      createdAt: 1
    });
    const oxB = makeCard({
      id: 'ox2',
      deck: 'oxford3000',
      word: 'environment',
      bandTarget: '5.0',
      createdAt: 2
    });
    expect(compareNewCards(oxA, oxB, 'oxford3000')).toBeLessThan(0);

    const g11A = makeCard({
      id: 'g1',
      deck: 'grade11',
      word: 'generation gap',
      tag: 'Unit 1: A Long and Healthy Life',
      bandTarget: '5.5',
      createdAt: 1
    });
    const g11B = makeCard({
      id: 'g2',
      deck: 'grade11',
      word: 'diet',
      tag: 'Unit 2: The Generation Gap',
      bandTarget: '4.5',
      createdAt: 2
    });
    expect(compareNewCards(g11A, g11B, 'grade11')).toBeLessThan(0);
  });

  it('serves real IELTS catalog cards starting with Band 4.5-5.0 single words', () => {
    const ieltsEffective: EffectiveCard[] = STATIC_CATALOG.ieltsCards.map((c) =>
      makeCard({
        id: c.cardId,
        deck: 'ielts4to6',
        word: c.word,
        tag: c.tag,
        bandTarget: c.bandTarget,
        createdAt: c.defaultOrder
      })
    );

    const res = buildStudyQueue({
      cards: ieltsEffective,
      deckFilter: 'ielts4to6',
      unitFilter: 'all',
      dailyNewLimit: 15,
      todayNewStudied: 0,
      now
    });

    expect(res.queue).toHaveLength(15);
    expect(res.queue[0].word).toBe('graduate');
    expect(res.queue[0].bandTarget).toBe('4.5');
    for (const card of res.queue) {
      expect(['4.5', '5.0']).toContain(card.bandTarget);
      expect(countCardWords(card.word)).toBe(1);
    }

    // Topic filter keeps easy-to-hard ordering inside a single topic
    const eduRes = buildStudyQueue({
      cards: ieltsEffective,
      deckFilter: 'ielts4to6',
      unitFilter: 'IELTS: Education & Learning',
      dailyNewLimit: 7,
      todayNewStudied: 0,
      now
    });
    expect(eduRes.queue.map((c) => c.word)).toEqual([
      'graduate',
      'tuition',
      'scholarship',
      'enroll',
      'qualify',
      'mentor',
      'distance learning'
    ]);
  });

  it('matches Unit 1 without matching Unit 10', () => {
    expect(matchesUnitFilter({ tag: 'Unit 1: A long and healthy life' }, 'unit 1')).toBe(true);
    expect(matchesUnitFilter({ tag: 'Unit 10: The ecosystem' }, 'unit 1')).toBe(false);
    expect(matchesUnitFilter({ tag: 'Unit 10: The ecosystem' }, 'unit 10')).toBe(true);
    expect(matchesUnitFilter({ tag: 'Oxford 3000: A1-A2' }, 'a1-a2')).toBe(true);
    expect(matchesUnitFilter({ tag: 'IELTS: Task 1' }, 'task 1')).toBe(true);
  });
});

describe('Retention & forecast stats', () => {
  it('computes retention percentage and 7-day forecast', () => {
    const now = new Date(2026, 11, 26, 10, 0, 0).getTime();
    const logs: ReviewLog[] = [
      { id: '1', cardId: 'a', rating: 3, intervalAfter: 3, easeAfter: 2.5, reviewedAt: now - 1000 },
      { id: '2', cardId: 'b', rating: 1, intervalAfter: 0, easeAfter: 2.3, reviewedAt: now - 2000 },
      { id: '3', cardId: 'c', rating: 4, intervalAfter: 8, easeAfter: 2.6, reviewedAt: now - 3000 },
      { id: '4', cardId: 'd', rating: 2, intervalAfter: 2, easeAfter: 2.4, reviewedAt: now - 4000 }
    ];
    const ret = computeRetention(logs, 7, now);
    expect(ret.totalReviews).toBe(4);
    expect(ret.passedReviews).toBe(3);
    expect(ret.retentionPct).toBe(75);

    const cards = [
      makeCard({ id: 'today', isNew: false, state: 'review', nextReview: now - 1000 }),
      makeCard({
        id: 'tomorrow',
        isNew: false,
        state: 'review',
        nextReview: new Date(2026, 11, 27, 4, 0, 0).getTime()
      })
    ];
    const forecast = computeFutureDueForecast(cards, 7, now, 4);
    expect(forecast).toHaveLength(7);
    expect(forecast[0].count).toBe(1);
    expect(forecast[1].count).toBe(1);
  });
});
