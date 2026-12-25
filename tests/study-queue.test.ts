import { describe, expect, it } from 'vitest';
import {
  buildPracticeQueue,
  buildStudyQueue,
  computeDeckDueCounts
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
