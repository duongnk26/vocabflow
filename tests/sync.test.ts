import { describe, expect, it } from 'vitest';
import {
  mergeCardProgress,
  mergeCustomCard,
  mergeCustomDeck,
  mergePracticeSessions,
  mergeReviewLogs,
  mergeUserProfile
} from '../server/syncLogic';
import type {
  CardProgress,
  CustomDeck,
  PracticeSessionLog,
  ReviewLog,
  UserCustomCard
} from '../src/types/vocab';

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

    // Same timestamp tie-break prefers card carrying lexical enrichment
    const enrichedSameTs: UserCustomCard = {
      ...live,
      collocations: ['run a test', 'pass a test'],
      bandTarget: '5.5'
    };
    expect(mergeCustomCard(live, enrichedSameTs).collocations).toEqual(['run a test', 'pass a test']);
    expect(mergeCustomCard(enrichedSameTs, live).collocations).toEqual(['run a test', 'pass a test']);
  });

  it('merges customDecks by updatedAt including soft deletes and deterministic tie-break', () => {
    const live: CustomDeck = {
      id: 'deck:cambridge-16',
      name: 'Cambridge 16',
      icon: '📖',
      color: 'emerald',
      description: 'Reading',
      dailyNewLimit: 15,
      dailyReviewLimit: 100,
      isDeleted: false,
      createdAt: 100,
      updatedAt: 200
    };
    const renamedLater: CustomDeck = {
      ...live,
      name: 'Cambridge 16 — Reading',
      updatedAt: 300
    };
    const deletedLater: CustomDeck = {
      ...live,
      isDeleted: true,
      updatedAt: 400
    };
    const deletedSameTs: CustomDeck = {
      ...live,
      isDeleted: true,
      updatedAt: 200
    };

    expect(mergeCustomDeck(live, renamedLater).name).toBe('Cambridge 16 — Reading');
    expect(mergeCustomDeck(renamedLater, deletedLater).isDeleted).toBe(true);
    expect(mergeCustomDeck(live, deletedSameTs).isDeleted).toBe(false);
    expect(mergeCustomDeck(deletedSameTs, live).isDeleted).toBe(false);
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

  it('merges hardcore streak fields, respects cooldown dates and explicit breaks, and preserves cloud streak on empty login', () => {
    const baseSettings = {
      accent: 'en-US' as const,
      autoPlay: false,
      dailyNewLimit: 15,
      theme: 'system' as const
    };

    // 1. Fresh empty device login preserves active cloud streak & shield
    const cloudActive = {
      stats: {
        streak: 18,
        longestStreak: 25,
        lastStudyDate: '2026-12-25',
        todayDate: '2026-12-26',
        todayNewStudied: 0,
        todayReviewedCount: 0,
        todayQualifyingCount: 6,
        todayDuePassCount: 4,
        streakShields: 1,
        shieldProgressDays: 0,
        lastDebtRecoveryDate: '2026-12-01',
        lastShieldUsedDate: null
      },
      settings: baseSettings,
      updatedAt: 1000
    };
    const emptyFreshDevice = {
      stats: {
        streak: 0,
        longestStreak: 0,
        lastStudyDate: null,
        todayDate: '2026-12-26',
        todayNewStudied: 0,
        todayReviewedCount: 0,
        todayQualifyingCount: 0,
        todayDuePassCount: 0,
        streakShields: 0,
        shieldProgressDays: 0,
        lastDebtRecoveryDate: null,
        lastShieldUsedDate: null
      },
      settings: baseSettings,
      updatedAt: 2000
    };
    const mergedFresh = mergeUserProfile(cloudActive, emptyFreshDevice);
    expect(mergedFresh.stats.streak).toBe(18);
    expect(mergedFresh.stats.longestStreak).toBe(25);
    expect(mergedFresh.stats.streakShields).toBe(1);
    expect(mergedFresh.stats.todayQualifyingCount).toBe(6);
    expect(mergedFresh.stats.todayDuePassCount).toBe(4);
    expect(mergedFresh.stats.lastDebtRecoveryDate).toBe('2026-12-01');

    // 2. Explicit streak break on newer device resets active streak while preserving longestStreak
    const brokenNewer = {
      stats: {
        streak: 0,
        longestStreak: 25,
        lastStudyDate: null,
        todayDate: '2026-12-29',
        todayNewStudied: 0,
        todayReviewedCount: 0,
        streakShields: 0,
        shieldProgressDays: 0,
        brokenStreakCount: 18,
        brokenStreakDate: '2026-12-29'
      },
      settings: baseSettings,
      updatedAt: 5000
    };
    const mergedBreak = mergeUserProfile(cloudActive, brokenNewer);
    expect(mergedBreak.stats.streak).toBe(0);
    expect(mergedBreak.stats.lastStudyDate).toBeNull();
    expect(mergedBreak.stats.streakShields).toBe(0);
    expect(mergedBreak.stats.longestStreak).toBe(25);
    expect(mergedBreak.stats.brokenStreakCount).toBe(18);
  });

  it('merges append-only practiceSessions without duplicates and preserves lastComboBonusDate', () => {
    const s1: PracticeSessionLog = {
      id: 'ps_1',
      skill: 'listening',
      studyDate: '2026-12-30',
      weekKey: '2026-W53',
      totalItems: 10,
      correctItems: 8,
      accuracyPct: 80,
      durationSec: 120,
      qualified: true,
      basePoints: 1,
      completedAt: 1000
    };
    const s2: PracticeSessionLog = {
      id: 'ps_2',
      skill: 'speaking',
      studyDate: '2026-12-31',
      weekKey: '2026-W53',
      totalItems: 1,
      correctItems: 1,
      accuracyPct: 100,
      durationSec: 90,
      qualified: true,
      basePoints: 2,
      completedAt: 2000
    };

    const merged = mergePracticeSessions([s2, s1], [s1]);
    expect(merged.map((s) => s.id)).toEqual(['ps_1', 'ps_2']);

    const baseSettings = {
      accent: 'en-US' as const,
      autoPlay: false,
      dailyNewLimit: 15,
      theme: 'system' as const
    };
    const profileMerged = mergeUserProfile(
      {
        stats: {
          streak: 5,
          lastStudyDate: '2026-12-31',
          todayDate: '2026-12-31',
          todayNewStudied: 0,
          todayReviewedCount: 15,
          lastComboBonusDate: '2026-12-30'
        },
        settings: baseSettings,
        updatedAt: 1000
      },
      {
        stats: {
          streak: 5,
          lastStudyDate: '2026-12-31',
          todayDate: '2026-12-31',
          todayNewStudied: 0,
          todayReviewedCount: 15,
          lastComboBonusDate: '2026-12-31'
        },
        settings: baseSettings,
        updatedAt: 2000
      }
    );
    expect(profileMerged.stats.lastComboBonusDate).toBe('2026-12-31');
  });
});
