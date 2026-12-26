import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import { getStudyDayStartMs } from '../src/domain/date';
import {
  applyStudyActionToStreak,
  DAILY_STREAK_TARGET,
  DEBT_RECOVERY_COOLDOWN_DAYS,
  DEBT_RECOVERY_TARGET,
  evaluateStreakStatus,
  reconcileStreakForDay,
  SHIELD_FORGE_DAYS,
  type StreakCardInput
} from '../src/domain/streak';
import { VocabFlowDB } from '../src/storage/db';
import { VocabRepository } from '../src/storage/repository';
import type { EffectiveCard, UserStats } from '../src/types/vocab';

function makeLearnedCard(
  overrides: Partial<StreakCardInput> & { id?: string } = {}
): StreakCardInput {
  return {
    isNew: false,
    state: 'review',
    repetitions: 2,
    interval: 6,
    isSuspended: false,
    nextReview: new Date(2026, 11, 20, 4, 0, 0).getTime(),
    progressUpdatedAt: new Date(2026, 11, 19, 9, 0, 0).getTime(),
    ...overrides
  };
}

function makeStats(overrides: Partial<UserStats> = {}): UserStats {
  return {
    streak: 5,
    longestStreak: 5,
    lastStudyDate: '2026-12-25',
    todayDate: '2026-12-26',
    todayNewStudied: 0,
    todayReviewedCount: 0,
    todayQualifyingCount: 0,
    todayDuePassCount: 0,
    streakShields: 0,
    shieldProgressDays: 4,
    lastDebtRecoveryDate: null,
    lastShieldUsedDate: null,
    utcMigrationGracePending: false,
    ...overrides
  };
}

describe('Hardcore Discipline Streak engine', () => {
  it('requires 15 passed recalls and rejects Again (rating 1)', () => {
    const now = new Date(2026, 11, 26, 10, 0, 0);
    const tomorrowStart = getStudyDayStartMs(now, 4, 1);
    const cards = Array.from({ length: 20 }, () =>
      makeLearnedCard({ nextReview: now.getTime() - 1000 })
    );

    let stats = makeStats();
    // 20 failed ratings should give 0 qualifying passes and never earn the streak
    for (let i = 0; i < 20; i++) {
      const res = applyStudyActionToStreak(stats, {
        rating: 1,
        wasExistingDueCard: true,
        cardsAfterAction: cards,
        now
      });
      stats = res.stats;
      expect(res.milestone).toBe('none');
    }
    expect(stats.todayQualifyingCount).toBe(0);
    expect(stats.streak).toBe(5);

    // 14 passed recalls are still not enough while due cards remain
    for (let i = 0; i < DAILY_STREAK_TARGET - 1; i++) {
      const res = applyStudyActionToStreak(stats, {
        rating: 3,
        wasExistingDueCard: true,
        cardsAfterAction: cards,
        now
      });
      stats = res.stats;
      expect(res.milestone).toBe('none');
    }
    expect(stats.todayQualifyingCount).toBe(14);
    expect(stats.streak).toBe(5);

    // 15th passed recall earns the daily flame!
    cards[0] = makeLearnedCard({ nextReview: tomorrowStart + 1000 });
    const earned = applyStudyActionToStreak(stats, {
      rating: 2,
      wasExistingDueCard: true,
      cardsAfterAction: cards,
      now
    });
    expect(earned.milestone).toBe('earned_daily');
    expect(earned.stats.streak).toBe(6);
    expect(earned.stats.longestStreak).toBe(6);
    expect(earned.stats.lastStudyDate).toBe('2026-12-26');
    expect(earned.stats.shieldProgressDays).toBe(5);
  });

  it('allows 100% FSRS due-clear shortcut when < 15 due, with anti-exploit checks', () => {
    const now = new Date(2026, 11, 26, 10, 0, 0);
    const todayStart = getStudyDayStartMs(now, 4, 0);
    const tomorrowStart = getStudyDayStartMs(now, 4, 1);

    // Anti-exploit 1: Day-1 single Easy new card cannot trigger shortcut
    const singleNewCard: StreakCardInput[] = [
      makeLearnedCard({ isNew: false, state: 'review', nextReview: tomorrowStart + 1000 })
    ];
    const day1 = applyStudyActionToStreak(makeStats({ streak: 0, lastStudyDate: null, shieldProgressDays: 0 }), {
      rating: 4,
      wasExistingDueCard: false,
      cardsAfterAction: singleNewCard,
      now
    });
    expect(day1.milestone).toBe('none');
    expect(day1.stats.streak).toBe(0);

    // Anti-exploit 2: Burying or same-day suspending a due card keeps it unresolved
    const cardsWith12Learned = Array.from({ length: 12 }, (_, idx) =>
      makeLearnedCard({
        nextReview: idx < 2 ? now.getTime() - 1000 : tomorrowStart + 86_400_000,
        isSuspended: idx === 1,
        progressUpdatedAt: idx === 1 ? todayStart + 5_000 : todayStart - 86_400_000
      })
    );
    // Clear card 0, while card 1 was suspended TODAY -> still 1 unresolved due card
    cardsWith12Learned[0] = makeLearnedCard({ nextReview: tomorrowStart + 1000 });
    const blockedBySuspend = applyStudyActionToStreak(makeStats(), {
      rating: 3,
      wasExistingDueCard: true,
      cardsAfterAction: cardsWith12Learned,
      now
    });
    expect(blockedBySuspend.milestone).toBe('none');

    // Legit shortcut: user has >= 10 active learned cards and genuinely clears all due cards
    const legitCards = Array.from({ length: 12 }, (_, idx) =>
      makeLearnedCard({
        nextReview: idx === 0 ? tomorrowStart + 1000 : tomorrowStart + 86_400_000
      })
    );
    const legitEval = evaluateStreakStatus(
      makeStats(),
      [
        makeLearnedCard({ nextReview: now.getTime() - 1000 }),
        ...legitCards.slice(1)
      ],
      now
    );
    expect(legitEval.isUsingDueShortcutDisplay).toBe(true);
    expect(legitEval.targetCount).toBe(1);

    const legitPass = applyStudyActionToStreak(makeStats(), {
      rating: 3,
      wasExistingDueCard: true,
      cardsAfterAction: legitCards,
      now
    });
    expect(legitPass.milestone).toBe('earned_daily');
    expect(legitPass.stats.streak).toBe(6);
  });

  it('forges max 1 Discipline Shield after 14 clean days, never pre-banks a 2nd, and consumes it consistently', () => {
    let stats = makeStats({
      streak: 0,
      longestStreak: 0,
      lastStudyDate: null,
      streakShields: 0,
      shieldProgressDays: 0
    });
    const futureCards = Array.from({ length: 15 }, () =>
      makeLearnedCard({ nextReview: new Date(2027, 0, 20, 4, 0, 0).getTime() })
    );

    // Earn 14 consecutive clean days
    for (let d = 0; d < SHIELD_FORGE_DAYS; d++) {
      const dayNow = new Date(2026, 11, 1 + d, 9, 0, 0);
      for (let q = 0; q < DAILY_STREAK_TARGET; q++) {
        const res = applyStudyActionToStreak(stats, {
          rating: 3,
          wasExistingDueCard: false,
          isPractice: true,
          cardsAfterAction: futureCards,
          now: dayNow
        });
        stats = res.stats;
        if (d === SHIELD_FORGE_DAYS - 1 && q === DAILY_STREAK_TARGET - 1) {
          expect(res.milestone).toBe('earned_daily_and_shield');
        }
      }
    }
    expect(stats.streak).toBe(14);
    expect(stats.streakShields).toBe(1);
    expect(stats.shieldProgressDays).toBe(0);

    // Earn day 15 while holding 1 shield -> must NEVER pre-bank progress toward a 2nd shield
    const day15 = new Date(2026, 11, 15, 9, 0, 0);
    for (let q = 0; q < DAILY_STREAK_TARGET; q++) {
      stats = applyStudyActionToStreak(stats, {
        rating: 3,
        wasExistingDueCard: false,
        isPractice: true,
        cardsAfterAction: futureCards,
        now: day15
      }).stats;
    }
    expect(stats.streak).toBe(15);
    expect(stats.streakShields).toBe(1);
    expect(stats.shieldProgressDays).toBe(0);

    // Miss day 16, open on day 17 -> shield auto-consumes to protect streak
    const day17 = new Date(2026, 11, 17, 9, 0, 0);
    const recDay17 = reconcileStreakForDay(stats, day17);
    expect(recDay17.shieldConsumedYesterday).toBe(true);
    expect(recDay17.streakBroken).toBe(false);
    expect(recDay17.stats.streak).toBe(15);
    expect(recDay17.stats.streakShields).toBe(0);
    expect(recDay17.stats.lastStudyDate).toBe('2026-12-16');
    expect(recDay17.stats.lastShieldUsedDate).toBe('2026-12-16');

    // Time consistency: skipping day 17 too must match reconciling directly on day 18
    const day18 = new Date(2026, 11, 18, 9, 0, 0);
    const sequential = reconcileStreakForDay(recDay17.stats, day18);
    const direct = reconcileStreakForDay(stats, day18);
    expect(sequential.streakBroken).toBe(true);
    expect(direct.streakBroken).toBe(true);
    expect(sequential.stats.streak).toBe(0);
    expect(direct.stats.streak).toBe(0);
    expect(sequential.stats.longestStreak).toBe(15);
    expect(direct.stats.longestStreak).toBe(15);
    expect(sequential.stats.streakShields).toBe(0);
    expect(direct.stats.streakShields).toBe(0);
    expect(sequential.stats.lastStudyDate).toBeNull();
    expect(direct.stats.lastStudyDate).toBeNull();
  });

  it('triggers 2x Debt Recovery (30 passes, no shortcut) and enforces 14-day cooldown', () => {
    const day26 = new Date(2026, 11, 26, 10, 0, 0);
    const baseMissed = makeStats({
      streak: 12,
      longestStreak: 12,
      lastStudyDate: '2026-12-24', // missed 2026-12-25
      todayDate: '2026-12-24',
      streakShields: 0,
      shieldProgressDays: 9,
      lastDebtRecoveryDate: null
    });

    // Enters debt recovery mode and resets shield progress
    const evalDebt = evaluateStreakStatus(baseMissed, [], day26);
    expect(evalDebt.mode).toBe('at_risk_debt');
    expect(evalDebt.targetCount).toBe(DEBT_RECOVERY_TARGET);
    expect(evalDebt.stats.shieldProgressDays).toBe(0);

    // 29 passes including clearing all due cards is NOT enough (no shortcut in debt mode)
    let stats = evalDebt.stats;
    for (let i = 0; i < DEBT_RECOVERY_TARGET - 1; i++) {
      const res = applyStudyActionToStreak(stats, {
        rating: 3,
        wasExistingDueCard: i === 0,
        cardsAfterAction: [],
        now: day26
      });
      stats = res.stats;
      expect(res.milestone).toBe('none');
    }
    expect(stats.streak).toBe(12);

    // 30th pass rescues the streak and starts 14-day cooldown
    const rescued = applyStudyActionToStreak(stats, {
      rating: 4,
      wasExistingDueCard: false,
      isPractice: true,
      cardsAfterAction: [],
      now: day26
    });
    expect(rescued.milestone).toBe('rescued_debt');
    expect(rescued.stats.streak).toBe(13);
    expect(rescued.stats.longestStreak).toBe(13);
    expect(rescued.stats.lastDebtRecoveryDate).toBe('2026-12-26');
    expect(rescued.stats.shieldProgressDays).toBe(0);

    // Missing a day 5 days later (inside 14-day cooldown) resets strictly to 0
    const insideCooldown = new Date(2026, 11, 26 + 2, 10, 0, 0); // missed Dec 27
    const broken = reconcileStreakForDay(rescued.stats, insideCooldown);
    expect(broken.streakBroken).toBe(true);
    expect(broken.stats.streak).toBe(0);
    expect(broken.stats.longestStreak).toBe(13);
    expect(broken.stats.brokenStreakCount).toBe(13);

    // Off cooldown after 14 days
    const afterCooldown = new Date(2026, 11, 26 + DEBT_RECOVERY_COOLDOWN_DAYS, 10, 0, 0);
    const evalCooldown = evaluateStreakStatus(rescued.stats, [], afterCooldown);
    expect(evalCooldown.cooldownRemainingDays).toBe(0);
  });

  it('preserves streak during UTC-to-local migration grace window and west timezone shift', () => {
    const graceStats = makeStats({
      streak: 32,
      longestStreak: 32,
      lastStudyDate: '2026-12-24',
      todayDate: '2026-12-24',
      utcMigrationGracePending: true
    });
    const earlyMorning = new Date(2026, 11, 26, 5, 0, 0);
    const graceResult = reconcileStreakForDay(graceStats, earlyMorning);
    expect(graceResult.streakBroken).toBe(false);
    expect(graceResult.stats.streak).toBe(32);
    expect(graceResult.stats.lastStudyDate).toBe('2026-12-25');
    expect(graceResult.stats.utcMigrationGracePending).toBe(false);

    const westShift = reconcileStreakForDay(
      makeStats({ streak: 15, lastStudyDate: '2026-12-27', todayDate: '2026-12-26' }),
      new Date(2026, 11, 26, 9, 0, 0)
    );
    expect(westShift.streakBroken).toBe(false);
    expect(westShift.stats.streak).toBe(15);
  });

  it('supports Practice Mode passes without mutating FSRS progress and rolls back via undoReview', async () => {
    const testDb = new VocabFlowDB(`hardcore-streak-test-${Date.now()}`);
    const repo = new VocabRepository(testDb, STATIC_CATALOG);
    await repo.init();

    const nowMs = new Date(2026, 11, 26, 10, 0, 0).getTime();
    const firstCatalog = STATIC_CATALOG.grade11Cards[0];
    const card: EffectiveCard = {
      id: firstCatalog.cardId,
      deck: firstCatalog.deck,
      word: firstCatalog.word,
      pos: firstCatalog.pos,
      ipa: firstCatalog.ipa,
      meaning: firstCatalog.meaning,
      exampleEn: firstCatalog.exampleEn,
      exampleVi: firstCatalog.exampleVi,
      note: firstCatalog.note,
      tag: firstCatalog.tag,
      repetitions: 0,
      interval: 0,
      easeFactor: 2.5,
      nextReview: 0,
      isNew: true,
      lastReviewed: null,
      createdAt: firstCatalog.defaultOrder,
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
      progressUpdatedAt: null
    };

    // Normal review increments qualifying pass count and supports undo
    const reviewRes = await repo.recordReview(card, 3, nowMs, [card]);
    expect(reviewRes.stats.todayQualifyingCount).toBe(1);
    expect(reviewRes.stats.streak).toBe(0);

    await repo.undoReview(reviewRes.undoSnapshot, nowMs + 100);
    const afterUndo = await repo.loadHydrated();
    expect(afterUndo.stats.todayQualifyingCount).toBe(0);

    // Practice Mode passes advance todayQualifyingCount without creating cardProgress rows
    const beforeCount = await testDb.cardProgress.count();
    const practiceRes = await repo.recordPracticePass([card], nowMs + 200);
    const afterCount = await testDb.cardProgress.count();
    expect(practiceRes.stats.todayQualifyingCount).toBe(1);
    expect(afterCount).toBe(beforeCount);

    await testDb.delete();
  });
});
