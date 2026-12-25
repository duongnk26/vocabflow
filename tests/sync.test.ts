import { describe, expect, it } from 'vitest';
import {
  mergeCardProgress,
  mergeCustomCard,
  mergeReviewLogs,
  mergeUserProfile
} from '../server/syncLogic';
import type { CardProgress, ReviewLog, UserCustomCard } from '../src/types/vocab';

describe('Cloud sync conflict resolution', () => {
  it('merges cardProgress using newest lastReviewed timestamp', () => {
    const older: CardProgress = {
      cardId: 'ox3k:achieve',
      repetitions: 2,
      interval: 6,
      easeFactor: 2.5,
      nextReview: 1000,
      isNew: false,
      lastReviewed: 500,
      updatedAt: 500
    };
    const newer: CardProgress = {
      ...older,
      repetitions: 3,
      interval: 15,
      lastReviewed: 900,
      updatedAt: 900
    };
    expect(mergeCardProgress(older, newer)).toBe(newer);
    expect(mergeCardProgress(newer, older)).toBe(newer);
  });

  it('preserves an explicit progress reset over older reviewed cloud data', () => {
    const cloudReviewed: CardProgress = {
      cardId: 'ox3k:achieve',
      repetitions: 5,
      interval: 25,
      easeFactor: 2.5,
      nextReview: 999999,
      isNew: false,
      lastReviewed: 1000,
      updatedAt: 1000
    };
    const localReset: CardProgress = {
      cardId: 'ox3k:achieve',
      repetitions: 0,
      interval: 0,
      easeFactor: 2.5,
      nextReview: 2000,
      isNew: true,
      lastReviewed: null,
      updatedAt: 2000,
      resetAt: 2000,
      state: 'new'
    };
    expect(mergeCardProgress(cloudReviewed, localReset)).toBe(localReset);
    expect(mergeCardProgress(localReset, cloudReviewed)).toBe(localReset);
  });

  it('merges userCustomCards by updatedAt including soft deletes', () => {
    const live: UserCustomCard = {
      cardId: 'custom:1',
      deck: 'oxford3000',
      word: 'test',
      pos: 'noun',
      ipa: '',
      meaning: 'thử nghiệm',
      exampleEn: '',
      exampleVi: '',
      note: '',
      tag: 'general',
      isOverride: false,
      isDeleted: false,
      createdAt: 100,
      updatedAt: 200
    };
    const deletedLater: UserCustomCard = {
      ...live,
      isDeleted: true,
      updatedAt: 300
    };
    expect(mergeCustomCard(live, deletedLater).isDeleted).toBe(true);
    expect(mergeCustomCard(deletedLater, live).isDeleted).toBe(true);
  });

  it('preserves the higher streak across adjacent or identical study dates', () => {
    const local = {
      stats: {
        streak: 32,
        lastStudyDate: '2026-12-25',
        todayDate: '2026-12-25',
        todayNewStudied: 5,
        todayReviewedCount: 15
      },
      settings: { accent: 'en-US' as const, autoPlay: false, dailyNewLimit: 15, theme: 'system' as const },
      updatedAt: 1000
    };
    const freshDevice = {
      stats: {
        streak: 1,
        lastStudyDate: '2026-12-26',
        todayDate: '2026-12-26',
        todayNewStudied: 2,
        todayReviewedCount: 3
      },
      settings: { accent: 'en-GB' as const, autoPlay: true, dailyNewLimit: 25, theme: 'dark' as const },
      updatedAt: 2000
    };
    const merged = mergeUserProfile(local, freshDevice);
    expect(merged.stats.streak).toBe(32);
    expect(merged.stats.lastStudyDate).toBe('2026-12-26');
    expect(merged.settings.accent).toBe('en-GB');
  });

  it('deduplicates append-only reviewLogs by id', () => {
    const a: ReviewLog = { id: 'r1', cardId: 'ox3k:a', rating: 3, intervalAfter: 1, easeAfter: 2.5, reviewedAt: 10 };
    const b: ReviewLog = { id: 'r2', cardId: 'ox3k:b', rating: 4, intervalAfter: 4, easeAfter: 2.65, reviewedAt: 20 };
    const union = mergeReviewLogs([a], [a, b]);
    expect(union).toHaveLength(2);
    expect(union.map((r) => r.id)).toEqual(['r1', 'r2']);
  });
});
