import { describe, expect, it } from 'vitest';
import {
  computeIeltsReadinessTiers,
  computeRetention,
  computeSpellingAccuracy,
  computeTopSpellingMistakes,
  generateReadinessRecommendations
} from '../src/domain/stats';
import type { EffectiveCard, ReviewLog, UserSettings } from '../src/types/vocab';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 26, 12, 0, 0);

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
    tag: 'Oxford 3000: A1-A2',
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

function makeLog(overrides: Partial<ReviewLog> & { id: string; cardId: string }): ReviewLog {
  return {
    rating: 3,
    intervalAfter: 10,
    easeAfter: 2.5,
    reviewedAt: NOW - DAY_MS,
    ...overrides
  };
}

const BASE_SETTINGS: UserSettings = {
  accent: 'en-US',
  autoPlay: false,
  dailyNewLimit: 15,
  theme: 'system',
  desiredRetention: 0.9
};

describe('computeIeltsReadinessTiers', () => {
  it('computes mastered (>=21d), learning, and overall band readiness across 4 IELTS tiers only', () => {
    const cards: EffectiveCard[] = [
      // A1-A2: 2 total, 1 mastered, 1 learning
      makeCard({ id: 'ox3k:a1', deck: 'oxford3000', tag: 'Oxford 3000: A1-A2', isNew: false, interval: 25 }),
      makeCard({ id: 'ox3k:a2', deck: 'oxford3000', tag: 'Oxford 3000: A1-A2', isNew: false, interval: 10 }),
      // B1: 2 total, 2 mastered (100%)
      makeCard({ id: 'ox3k:b1a', deck: 'oxford3000', tag: 'Oxford 3000: B1', isNew: false, interval: 21 }),
      makeCard({ id: 'ox3k:b1b', deck: 'oxford3000', tag: 'Oxford 3000: B1', isNew: false, interval: 45 }),
      // B2: 2 total, 0 mastered, 2 new (0%)
      makeCard({ id: 'ox3k:b2a', deck: 'oxford3000', tag: 'Oxford 3000: B2', isNew: true, interval: 0 }),
      makeCard({ id: 'ox3k:b2b', deck: 'oxford3000', tag: 'Oxford 3000: B2', isNew: true, interval: 0 }),
      // IELTS Topics: 2 total, 1 mastered (50%)
      makeCard({ id: 'ielts:env:mitigate', deck: 'ielts4to6', tag: 'IELTS: Environment & Climate', isNew: false, interval: 30 }),
      makeCard({ id: 'ielts:edu:curriculum', deck: 'ielts4to6', tag: 'IELTS: Education & Learning', isNew: true, interval: 0 }),
      // Grade 11 & Custom deck: must be excluded from the 4 IELTS tiers
      makeCard({ id: 'g11:u1:muscle', deck: 'grade11', tag: 'Unit 1: Health', isNew: false, interval: 40 }),
      makeCard({ id: 'custom:1', deck: 'cdeck_123', tag: 'My deck', isNew: false, interval: 50 })
    ];

    const summary = computeIeltsReadinessTiers(cards);
    expect(summary.totalCards).toBe(8);
    expect(summary.totalMastered).toBe(4);
    expect(summary.totalStudied).toBe(5);

    const byId = Object.fromEntries(summary.tiers.map((t) => [t.id, t]));
    expect(byId.a1_a2).toMatchObject({ total: 2, mastered: 1, learning: 1, masteredPct: 50 });
    expect(byId.b1).toMatchObject({ total: 2, mastered: 2, learning: 0, masteredPct: 100 });
    expect(byId.b2).toMatchObject({ total: 2, mastered: 0, learning: 0, masteredPct: 0 });
    expect(byId.ielts_topics).toMatchObject({ total: 2, mastered: 1, learning: 0, masteredPct: 50 });

    // (50 + 100 + 0 + 50) / 4 = 50% -> estimatedBand = 4.0 + 0.5 * 2.0 = 5.0
    expect(summary.targetBand).toBe('6.0');
    expect(summary.tiers).toHaveLength(4);
    expect(summary.overallPct).toBe(50);
    expect(summary.estimatedBand).toBe(5.0);
  });

  it('adds 5th IELTS 6.5 tier and scales band to 6.5 when targetBand is 6.5', () => {
    const cards: EffectiveCard[] = [
      makeCard({ id: 'ox3k:a1', deck: 'oxford3000', tag: 'Oxford 3000: A1-A2', isNew: false, interval: 30 }),
      makeCard({ id: 'ox3k:b1', deck: 'oxford3000', tag: 'Oxford 3000: B1', isNew: false, interval: 30 }),
      makeCard({ id: 'ox3k:b2', deck: 'oxford3000', tag: 'Oxford 3000: B2', isNew: false, interval: 30 }),
      makeCard({ id: 'ielts:edu:curriculum', deck: 'ielts4to6', tag: 'IELTS: Education & Learning', isNew: false, interval: 30 }),
      makeCard({ id: 'ielts65:hedging:plausible', deck: 'ielts6to65', tag: 'IELTS 6.5: Hedging & Stance', isNew: true, interval: 0 })
    ];

    const summary65 = computeIeltsReadinessTiers(cards, { targetBand: '6.5' });
    expect(summary65.targetBand).toBe('6.5');
    expect(summary65.tiers).toHaveLength(5);
    expect(summary65.tiers[4]).toMatchObject({
      id: 'ielts_65',
      deckId: 'ielts6to65',
      total: 1,
      mastered: 0
    });
    // (100 + 100 + 100 + 100 + 0) / 5 = 80% -> 4.0 + 0.8 * 2.5 = 6.0
    expect(summary65.overallPct).toBe(80);
    expect(summary65.estimatedBand).toBe(6.0);

    const recs = generateReadinessRecommendations({
      readiness: summary65,
      retention7d: { totalReviews: 20, passedReviews: 19, retentionPct: 95 },
      retention30d: { totalReviews: 40, passedReviews: 38, retentionPct: 95 },
      spelling7d: { totalAttempts: 10, correctAttempts: 9, incorrectAttempts: 1, accuracyPct: 90 },
      spelling30d: { totalAttempts: 20, correctAttempts: 18, incorrectAttempts: 2, accuracyPct: 90 },
      topMistakesCount: 0,
      settings: { ...BASE_SETTINGS, targetBand: '6.5' }
    });
    expect(recs.some((r) => r.id === 'start_ielts_65' && r.actionType === 'focus_ielts_65')).toBe(true);
  });
});

describe('computeSpellingAccuracy & computeTopSpellingMistakes', () => {
  it('calculates 7d and 30d spelling accuracy from dictation/cloze logs only', () => {
    const logs: ReviewLog[] = [
      // Within 7d (dictation & cloze): 3 correct, 1 wrong -> 75%
      makeLog({ id: '1', cardId: 'c1', mode: 'dictation', spellingCorrect: true, reviewedAt: NOW - DAY_MS }),
      makeLog({ id: '2', cardId: 'c2', mode: 'cloze', spellingCorrect: true, reviewedAt: NOW - 2 * DAY_MS }),
      makeLog({ id: '3', cardId: 'c3', mode: 'dictation', spellingCorrect: true, reviewedAt: NOW - 3 * DAY_MS }),
      makeLog({ id: '4', cardId: 'c4', mode: 'cloze', spellingCorrect: false, reviewedAt: NOW - 4 * DAY_MS }),
      // Ignored: flashcard / vi_to_en / missing spellingCorrect
      makeLog({ id: '5', cardId: 'c5', mode: 'flashcard', reviewedAt: NOW - DAY_MS }),
      makeLog({ id: '6', cardId: 'c6', mode: 'vi_to_en', spellingCorrect: false, reviewedAt: NOW - DAY_MS }),
      // Older than 7d but within 30d: 1 wrong -> 30d total = 5 (3/5 = 60%)
      makeLog({ id: '7', cardId: 'c4', mode: 'dictation', spellingCorrect: false, reviewedAt: NOW - 15 * DAY_MS }),
      // Older than 30d: excluded
      makeLog({ id: '8', cardId: 'c4', mode: 'dictation', spellingCorrect: false, reviewedAt: NOW - 40 * DAY_MS })
    ];

    expect(computeSpellingAccuracy(logs, 7, NOW)).toEqual({
      totalAttempts: 4,
      correctAttempts: 3,
      incorrectAttempts: 1,
      accuracyPct: 75
    });

    expect(computeSpellingAccuracy(logs, 30, NOW)).toEqual({
      totalAttempts: 5,
      correctAttempts: 3,
      incorrectAttempts: 2,
      accuracyPct: 60
    });

    expect(computeSpellingAccuracy([], 7, NOW).accuracyPct).toBeNull();
  });

  it('ranks top misspelled active cards by wrongCount DESC, accuracyPct ASC, lastWrongAt DESC', () => {
    const cards = [
      makeCard({ id: 'c1', word: 'accommodation' }),
      makeCard({ id: 'c2', word: 'environment' }),
      makeCard({ id: 'c3', word: 'achieve' })
    ];

    const logs: ReviewLog[] = [
      // c1: 2 wrong / 3 attempts (33%)
      makeLog({ id: '1', cardId: 'c1', mode: 'dictation', spellingCorrect: false, reviewedAt: NOW - DAY_MS }),
      makeLog({ id: '2', cardId: 'c1', mode: 'dictation', spellingCorrect: false, reviewedAt: NOW - 2 * DAY_MS }),
      makeLog({ id: '3', cardId: 'c1', mode: 'cloze', spellingCorrect: true, reviewedAt: NOW - 3 * DAY_MS }),
      // c2: 2 wrong / 2 attempts (0%) -> should rank ABOVE c1 (same wrongCount, lower accuracyPct)
      makeLog({ id: '4', cardId: 'c2', mode: 'dictation', spellingCorrect: false, reviewedAt: NOW - 5 * DAY_MS }),
      makeLog({ id: '5', cardId: 'c2', mode: 'cloze', spellingCorrect: false, reviewedAt: NOW - 6 * DAY_MS }),
      // c3: 0 wrong -> excluded
      makeLog({ id: '6', cardId: 'c3', mode: 'dictation', spellingCorrect: true, reviewedAt: NOW - DAY_MS }),
      // deleted card -> excluded
      makeLog({ id: '7', cardId: 'deleted_card', mode: 'dictation', spellingCorrect: false, reviewedAt: NOW - DAY_MS })
    ];

    const top = computeTopSpellingMistakes(logs, cards, { windowDays: 30, limit: 10, now: NOW });
    expect(top.map((t) => t.cardId)).toEqual(['c2', 'c1']);
    expect(top[0]).toMatchObject({ wrongCount: 2, totalAttempts: 2, accuracyPct: 0 });
    expect(top[1]).toMatchObject({ wrongCount: 2, totalAttempts: 3, accuracyPct: 33 });
  });
});

describe('generateReadinessRecommendations', () => {
  it('triggers low_retention (<85%), low_spelling (<75%), and foundation_first (A1-A2 weak + heavy B2)', () => {
    const cards: EffectiveCard[] = [
      // 100 A1-A2 cards, only 5 mastered (5%)
      ...Array.from({ length: 100 }, (_, i) =>
        makeCard({
          id: `ox3k:a1_${i}`,
          deck: 'oxford3000',
          tag: 'Oxford 3000: A1-A2',
          isNew: i >= 5,
          interval: i < 5 ? 30 : 0
        })
      ),
      // 20 B2 cards studied
      ...Array.from({ length: 20 }, (_, i) =>
        makeCard({
          id: `ox3k:b2_${i}`,
          deck: 'oxford3000',
          tag: 'Oxford 3000: B2',
          isNew: false,
          interval: 5
        })
      )
    ];

    const logs: ReviewLog[] = [
      // 10 reviews in 7d: 7 passed (70% < 85%)
      ...Array.from({ length: 10 }, (_, i) =>
        makeLog({
          id: `r_${i}`,
          cardId: 'ox3k:a1_0',
          rating: i < 7 ? 3 : 1,
          mode: i < 6 ? 'dictation' : 'flashcard',
          ...(i < 6 ? { spellingCorrect: i < 3 } : {}), // 3/6 = 50% < 75%
          reviewedAt: NOW - DAY_MS
        })
      )
    ];

    const readiness = computeIeltsReadinessTiers(cards);
    const ret7 = computeRetention(logs, 7, NOW);
    const ret30 = computeRetention(logs, 30, NOW);
    const spell7 = computeSpellingAccuracy(logs, 7, NOW);
    const spell30 = computeSpellingAccuracy(logs, 30, NOW);

    const recs = generateReadinessRecommendations({
      readiness,
      retention7d: ret7,
      retention30d: ret30,
      spelling7d: spell7,
      spelling30d: spell30,
      topMistakesCount: 3,
      settings: BASE_SETTINGS
    });

    const ids = recs.map((r) => r.id);
    expect(ids).toContain('low_retention');
    expect(ids).toContain('low_spelling');
    expect(ids).toContain('foundation_first');
    expect(ids).not.toContain('on_track');
  });

  it('returns on_track when retention >= 85% and spelling >= 75% with balanced foundation', () => {
    const cards: EffectiveCard[] = [
      makeCard({ id: 'ox3k:a1_0', deck: 'oxford3000', tag: 'Oxford 3000: A1-A2', isNew: false, interval: 30 })
    ];
    const logs: ReviewLog[] = Array.from({ length: 12 }, (_, i) =>
      makeLog({
        id: `ok_${i}`,
        cardId: 'ox3k:a1_0',
        rating: 3,
        mode: 'dictation',
        spellingCorrect: i < 10, // 83% >= 75%
        reviewedAt: NOW - DAY_MS
      })
    );

    const recs = generateReadinessRecommendations({
      readiness: computeIeltsReadinessTiers(cards),
      retention7d: computeRetention(logs, 7, NOW),
      retention30d: computeRetention(logs, 30, NOW),
      spelling7d: computeSpellingAccuracy(logs, 7, NOW),
      spelling30d: computeSpellingAccuracy(logs, 30, NOW),
      topMistakesCount: 1,
      settings: BASE_SETTINGS
    });

    expect(recs.map((r) => r.id)).toEqual(['on_track']);
  });
});
