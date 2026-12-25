import { describe, expect, it } from 'vitest';
import {
  alignNextReviewToRollover,
  diffCalendarDays,
  getLocalDateStr,
  getStudyDateStr,
  updateStreakOnStudy
} from '../src/domain/date';
import {
  applyFuzzFactor,
  calculateSM2,
  formatDurationMs,
  formatIntervalDays,
  getCardCategory,
  MATURE_INTERVAL_DAYS,
  previewAllRatings,
  scheduleCardFSRS
} from '../src/domain/sm2';
import type { UserStats } from '../src/types/vocab';

describe('FSRS v6 scheduling algorithm', () => {
  it('enforces monotonic Again < Hard < Good < Easy for a new card', () => {
    const now = new Date(2026, 11, 26, 9, 0, 0).getTime();
    const base = { repetitions: 0, interval: 0, easeFactor: 2.5, isNew: true, state: 'new' as const };
    const r1 = scheduleCardFSRS(base, 1, { applyRandom: false, now });
    const r2 = scheduleCardFSRS(base, 2, { applyRandom: false, now });
    const r3 = scheduleCardFSRS(base, 3, { applyRandom: false, now });
    const r4 = scheduleCardFSRS(base, 4, { applyRandom: false, now });

    expect(r1.nextReview).toBeLessThan(r2.nextReview);
    expect(r2.nextReview).toBeLessThan(r3.nextReview);
    expect(r3.nextReview).toBeLessThan(r4.nextReview);
    expect(r1.state).toBe('learning');
    expect(r3.state).toBe('learning');
    expect(r4.state).toBe('review');
    expect(r1.lapses).toBe(0);
  });

  it('graduates a learning card on second Good and aligns due date to 04:00 AM rollover', () => {
    const now = new Date(2026, 11, 26, 22, 30, 0).getTime();
    const newCard = { repetitions: 0, interval: 0, easeFactor: 2.5, isNew: true, state: 'new' as const };
    const step1 = scheduleCardFSRS(newCard, 3, { applyRandom: false, now, rolloverHour: 4 });
    expect(step1.state).toBe('learning');
    expect(step1.stepIndex).toBe(1);

    const step2Now = step1.nextReview;
    const step2 = scheduleCardFSRS(
      {
        repetitions: step1.repetitions,
        interval: step1.interval,
        easeFactor: step1.easeFactor,
        isNew: false,
        state: step1.state,
        stepIndex: step1.stepIndex,
        lapses: step1.lapses,
        stability: step1.stability,
        difficulty: step1.difficulty,
        lastReviewed: now,
        nextReview: step1.nextReview
      },
      3,
      { applyRandom: false, now: step2Now, rolloverHour: 4 }
    );
    expect(step2.state).toBe('review');
    expect(step2.interval).toBeGreaterThanOrEqual(1);
    const dueDate = new Date(step2.nextReview);
    expect(dueDate.getHours()).toBe(4);
    expect(dueDate.getMinutes()).toBe(0);
  });

  it('keeps Easy >= Good on a review card (fixes old SM-2 Easy 4d < Good 6d bug)', () => {
    const now = new Date(2026, 11, 26, 9, 0, 0).getTime();
    const reviewCard = {
      repetitions: 1,
      interval: 1,
      easeFactor: 2.5,
      isNew: false,
      state: 'review' as const,
      lastReviewed: now - 24 * 60 * 60 * 1000,
      nextReview: now
    };
    const good = scheduleCardFSRS(reviewCard, 3, { applyRandom: false, now });
    const easy = scheduleCardFSRS(reviewCard, 4, { applyRandom: false, now });
    expect(easy.interval).toBeGreaterThanOrEqual(good.interval);
    expect(easy.nextReview).toBeGreaterThanOrEqual(good.nextReview);
  });

  it('moves a forgotten review card to relearning and increments lapses without zeroing stability', () => {
    const now = new Date(2026, 11, 26, 10, 0, 0).getTime();
    const matureCard = {
      repetitions: 5,
      interval: 30,
      easeFactor: 2.5,
      isNew: false,
      state: 'review' as const,
      lapses: 0,
      stability: 30,
      difficulty: 5,
      lastReviewed: now - 30 * 24 * 60 * 60 * 1000,
      nextReview: now
    };
    const res = scheduleCardFSRS(matureCard, 1, { applyRandom: false, now });
    expect(res.state).toBe('relearning');
    expect(res.lapses).toBe(1);
    expect(res.stability).toBeGreaterThan(0);
    expect(res.label).toBe('10 phút');
  });

  it('triggers leech flag when lapses cross threshold', () => {
    const now = new Date(2026, 11, 26, 10, 0, 0).getTime();
    const card = {
      repetitions: 10,
      interval: 15,
      easeFactor: 1.5,
      isNew: false,
      state: 'review' as const,
      lapses: 7,
      stability: 15,
      difficulty: 8,
      lastReviewed: now - 15 * 24 * 60 * 60 * 1000,
      nextReview: now
    };
    const res = scheduleCardFSRS(card, 1, { applyRandom: false, now, leechThreshold: 8 });
    expect(res.lapses).toBe(8);
    expect(res.becameLeech).toBe(true);
  });

  it('returns preview labels for all 4 ratings and uses 21-day mature threshold', () => {
    const base = { repetitions: 0, interval: 0, easeFactor: 2.5, isNew: true };
    const previews = previewAllRatings(base);
    expect(previews[1]).toBeTruthy();
    expect(previews[2]).toBeTruthy();
    expect(previews[3]).toBeTruthy();
    expect(previews[4]).toBeTruthy();

    expect(MATURE_INTERVAL_DAYS).toBe(21);
    expect(getCardCategory({ isNew: false, interval: 14 })).toBe('learning');
    expect(getCardCategory({ isNew: false, interval: 21 })).toBe('mastered');
    expect(calculateSM2(base, 3, false).state).toBe('learning');
  });

  it('keeps fuzz factor helper inside expected bounds', () => {
    for (let i = 0; i < 50; i++) {
      const f = applyFuzzFactor(10, 3, true);
      expect(f).toBeGreaterThanOrEqual(8);
      expect(f).toBeLessThanOrEqual(12);
    }
    expect(applyFuzzFactor(10, 2, true, () => 0.99)).toBeLessThanOrEqual(10);
    expect(applyFuzzFactor(10, 4, true, () => 0)).toBeGreaterThanOrEqual(10);
  });

  it('formats intervals cleanly in Vietnamese including years', () => {
    expect(formatIntervalDays(0.5)).toBe('12 giờ');
    expect(formatIntervalDays(6)).toBe('6 ngày');
    expect(formatIntervalDays(45)).toBe('1.5 tháng');
    expect(formatIntervalDays(365)).toBe('1 năm');
    expect(formatDurationMs(10 * 60 * 1000)).toBe('10 phút');
  });
});

describe('Local date, day rollover & streak preservation', () => {
  it('treats 01:30 AM local time as the previous study day with rolloverHour=4', () => {
    const earlyMorning = new Date(2026, 11, 26, 1, 30, 0);
    expect(getStudyDateStr(earlyMorning, 4)).toBe('2026-12-25');
    const afterRollover = new Date(2026, 11, 26, 4, 0, 0);
    expect(getStudyDateStr(afterRollover, 4)).toBe('2026-12-26');
  });

  it('aligns future day-based reviews to 04:00 AM local time', () => {
    const lateNight = new Date(2026, 11, 26, 22, 45, 0).getTime();
    const aligned = new Date(alignNextReviewToRollover(lateNight, 1, 4));
    expect(getLocalDateStr(aligned)).toBe('2026-12-27');
    expect(aligned.getHours()).toBe(4);
    expect(aligned.getMinutes()).toBe(0);
  });

  it('computes calendar day differences independently of DST', () => {
    expect(diffCalendarDays('2026-12-25', '2026-12-26')).toBe(1);
    expect(diffCalendarDays('2026-12-24', '2026-12-26')).toBe(2);
    expect(diffCalendarDays('2026-12-26', '2026-12-26')).toBe(0);
    expect(diffCalendarDays('2026-12-27', '2026-12-26')).toBe(-1);
  });

  it('increments a 32-day streak on consecutive days', () => {
    const now = new Date(2026, 11, 26, 8, 30, 0);
    const stats: UserStats = {
      streak: 32,
      lastStudyDate: '2026-12-25',
      todayDate: '2026-12-25',
      todayNewStudied: 10,
      todayReviewedCount: 30
    };
    const next = updateStreakOnStudy(stats, now);
    expect(next.streak).toBe(33);
    expect(next.lastStudyDate).toBe('2026-12-26');
    expect(next.todayNewStudied).toBe(0);
    expect(next.todayReviewedCount).toBe(0);
  });

  it('preserves a 32-day streak during UTC-to-local migration grace window at 05:00 AM', () => {
    const now = new Date(2026, 11, 26, 5, 0, 0);
    const stats: UserStats = {
      streak: 32,
      lastStudyDate: '2026-12-24',
      todayDate: '2026-12-24',
      todayNewStudied: 5,
      todayReviewedCount: 15,
      utcMigrationGracePending: true
    };
    const next = updateStreakOnStudy(stats, now);
    expect(next.streak).toBe(33);
    expect(next.lastStudyDate).toBe(getLocalDateStr(now));
    expect(next.utcMigrationGracePending).toBe(false);
  });

  it('never drops streak if lastStudyDate is ahead due to timezone shift', () => {
    const now = new Date(2026, 11, 26, 9, 0, 0);
    const stats: UserStats = {
      streak: 32,
      lastStudyDate: '2026-12-27',
      todayDate: '2026-12-26',
      todayNewStudied: 2,
      todayReviewedCount: 5
    };
    const next = updateStreakOnStudy(stats, now);
    expect(next.streak).toBe(32);
  });

  it('resets streak to 1 only after a genuine multi-day gap without grace flag', () => {
    const now = new Date(2026, 11, 26, 9, 0, 0);
    const stats: UserStats = {
      streak: 32,
      lastStudyDate: '2026-12-20',
      todayDate: '2026-12-20',
      todayNewStudied: 0,
      todayReviewedCount: 0,
      utcMigrationGracePending: false
    };
    const next = updateStreakOnStudy(stats, now);
    expect(next.streak).toBe(1);
    expect(next.lastStudyDate).toBe('2026-12-26');
  });
});
