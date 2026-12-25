import type { UserStats } from '../types/vocab.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Local calendar date in YYYY-MM-DD format.
 * Fixes the v1 bug where toISOString().slice(0, 10) used UTC and caused
 * 00:00–06:59 Vietnam time (UTC+7) to be recorded as the previous day.
 */
export function getLocalDateStr(date: Date = new Date(), offsetDays = 0): string {
  const d = new Date(date.getTime());
  if (offsetDays !== 0) {
    d.setDate(d.getDate() + offsetDays);
  }
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * UTC calendar date in YYYY-MM-DD format. Used strictly for detecting
 * v1 -> v2 UTC-to-local streak grace transitions.
 */
export function getUtcDateStr(date: Date = new Date(), offsetDays = 0): string {
  const d = new Date(date.getTime());
  if (offsetDays !== 0) {
    d.setUTCDate(d.getUTCDate() + offsetDays);
  }
  return d.toISOString().slice(0, 10);
}

/**
 * Calendar day difference (toYmd - fromYmd) calculated at UTC midnight
 * so DST shifts never distort day counts.
 */
export function diffCalendarDays(fromYmd: string, toYmd: string): number {
  const fromParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fromYmd);
  const toParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(toYmd);
  if (!fromParts || !toParts) return Number.NaN;

  const fromMs = Date.UTC(Number(fromParts[1]), Number(fromParts[2]) - 1, Number(fromParts[3]));
  const toMs = Date.UTC(Number(toParts[1]), Number(toParts[2]) - 1, Number(toParts[3]));
  return Math.round((toMs - fromMs) / DAY_MS);
}

/**
 * Reset daily counters when the local calendar day changes, without touching streak.
 */
export function rollDailyCounters(stats: UserStats, now: Date = new Date()): UserStats {
  const todayLocal = getLocalDateStr(now);
  if (stats.todayDate === todayLocal) {
    return stats;
  }
  return {
    ...stats,
    todayDate: todayLocal,
    todayNewStudied: 0,
    todayReviewedCount: 0
  };
}

/**
 * Safely advance or preserve streak on a card review.
 * Includes a one-time UTC-to-local migration grace window so a user who
 * studied before 07:00 AM UTC+7 under v1 never loses a multi-day streak.
 */
export function updateStreakOnStudy(stats: UserStats, now: Date = new Date()): UserStats {
  const rolled = rollDailyCounters(stats, now);
  const todayLocal = getLocalDateStr(now);
  const currentStreak = Math.max(0, Number(rolled.streak || 0));
  const lastStudyDate = rolled.lastStudyDate;

  if (!lastStudyDate) {
    return {
      ...rolled,
      streak: Math.max(1, currentStreak),
      lastStudyDate: todayLocal,
      utcMigrationGracePending: false
    };
  }

  if (lastStudyDate === todayLocal) {
    return {
      ...rolled,
      streak: Math.max(1, currentStreak),
      utcMigrationGracePending: false
    };
  }

  const diff = diffCalendarDays(lastStudyDate, todayLocal);

  // Normal consecutive day
  if (diff === 1) {
    return {
      ...rolled,
      streak: currentStreak + 1,
      lastStudyDate: todayLocal,
      utcMigrationGracePending: false
    };
  }

  // Clock moved west or v1 UTC date was ahead of local date: never drop streak
  if (Number.isFinite(diff) && diff < 1) {
    return {
      ...rolled,
      streak: Math.max(1, currentStreak),
      lastStudyDate: diff === 0 ? todayLocal : lastStudyDate,
      utcMigrationGracePending: false
    };
  }

  // One-time grace window for migrating from v1 UTC dates to local timezone dates
  if (rolled.utcMigrationGracePending && currentStreak > 0) {
    const yesterdayUtc = getUtcDateStr(now, -1);
    const todayUtc = getUtcDateStr(now, 0);
    if (lastStudyDate === yesterdayUtc || lastStudyDate === todayUtc || diff === 2) {
      return {
        ...rolled,
        streak: currentStreak + 1,
        lastStudyDate: todayLocal,
        utcMigrationGracePending: false
      };
    }
  }

  // True gap (>= 2 days): restart streak at 1
  return {
    ...rolled,
    streak: 1,
    lastStudyDate: todayLocal,
    utcMigrationGracePending: false
  };
}

export function createDefaultStats(now: Date = new Date()): UserStats {
  return {
    streak: 0,
    lastStudyDate: null,
    todayDate: getLocalDateStr(now),
    todayNewStudied: 0,
    todayReviewedCount: 0,
    utcMigrationGracePending: false
  };
}
