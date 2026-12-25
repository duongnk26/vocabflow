import { describe, expect, it } from 'vitest';
import { diffCalendarDays, getLocalDateStr, updateStreakOnStudy } from '../src/domain/date';
import { applyFuzzFactor, calculateSM2, formatIntervalDays } from '../src/domain/sm2';
import type { UserStats } from '../src/types/vocab';

describe('SM-2 algorithm', () => {
  it('handles rating 1 (Again) by resetting reps/interval and clamping easeFactor >= 1.3', () => {
    const res = calculateSM2(
      { repetitions: 5, interval: 20, easeFactor: 1.4, isNew: false },
      1,
      false,
      1_000_000
    );
    expect(res.repetitions).toBe(0);
    expect(res.interval).toBe(0);
    expect(res.easeFactor).toBeCloseTo(1.3, 5);
    expect(res.label).toBe('1 phút');
    expect(res.nextReview).toBe(1_060_000);
  });

  it('schedules new cards cleanly for Hard / Good / Easy', () => {
    const base = { repetitions: 0, interval: 0, easeFactor: 2.5, isNew: true };
    expect(calculateSM2(base, 2, false).label).toBe('12 giờ');
    expect(calculateSM2(base, 3, false).label).toBe('1 ngày');
    expect(calculateSM2(base, 4, false).label).toBe('4 ngày');
  });

  it('keeps fuzz factor inside expected bounds', () => {
    for (let i = 0; i < 50; i++) {
      const f = applyFuzzFactor(10, 3, true);
      expect(f).toBeGreaterThanOrEqual(8);
      expect(f).toBeLessThanOrEqual(12);
    }
    expect(applyFuzzFactor(10, 2, true, () => 0.99)).toBeLessThanOrEqual(10);
    expect(applyFuzzFactor(10, 4, true, () => 0)).toBeGreaterThanOrEqual(10);
  });

  it('formats intervals in Vietnamese', () => {
    expect(formatIntervalDays(0.5)).toBe('12 giờ');
    expect(formatIntervalDays(6)).toBe('6 ngày');
    expect(formatIntervalDays(45)).toBe('1.5 tháng');
  });
});

describe('Local date & streak preservation', () => {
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

  it('preserves a 32-day streak during UTC-to-local migration grace window at 01:00 AM', () => {
    // User last studied yesterday before 07:00 Vietnam time (recorded as 2 days earlier in UTC under v1)
    const now = new Date(2026, 11, 26, 1, 0, 0); // local 2026-12-26
    const stats: UserStats = {
      streak: 32,
      lastStudyDate: '2026-12-24', // 2 calendar days ago locally due to v1 UTC bug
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
