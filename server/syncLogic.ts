import type {
  CardProgress,
  ReviewLog,
  UserCustomCard,
  UserSettings,
  UserStats
} from '../src/types/vocab.js';
import { diffCalendarDays } from '../src/domain/date.js';

export interface ProfileSnapshot {
  stats: UserStats;
  settings: UserSettings;
  updatedAt: number;
}

/**
 * Last-write-wins for card progress: prefer the most recent user action timestamp
 * (`max(lastReviewed, resetAt)`) so explicit progress resets are never overwritten
 * by older reviewed records from another device or the cloud.
 */
export function mergeCardProgress(a: CardProgress, b: CardProgress): CardProgress {
  const actionA = Math.max(a.lastReviewed ?? 0, a.resetAt ?? 0);
  const actionB = Math.max(b.lastReviewed ?? 0, b.resetAt ?? 0);
  if (actionA !== actionB) return actionB > actionA ? b : a;
  if (a.updatedAt !== b.updatedAt) return b.updatedAt > a.updatedAt ? b : a;
  if (a.repetitions !== b.repetitions) return b.repetitions > a.repetitions ? b : a;
  if (a.interval !== b.interval) return b.interval > a.interval ? b : a;
  return a;
}

/**
 * Last-write-wins for custom cards and catalog overrides (including soft deletes).
 */
export function mergeCustomCard(a: UserCustomCard, b: UserCustomCard): UserCustomCard {
  if (a.updatedAt !== b.updatedAt) return b.updatedAt > a.updatedAt ? b : a;
  // Tie-break deterministically: prefer non-deleted if timestamps match identically
  if (a.isDeleted !== b.isDeleted) return a.isDeleted ? b : a;
  return a;
}

/**
 * Merge user profiles while aggressively preserving multi-day streaks across devices.
 */
export function mergeUserProfile(a: ProfileSnapshot, b: ProfileSnapshot): ProfileSnapshot {
  const newest = b.updatedAt > a.updatedAt ? b : a;
  const older = b.updatedAt > a.updatedAt ? a : b;

  const dateA = a.stats.lastStudyDate;
  const dateB = b.stats.lastStudyDate;

  let streak = Math.max(a.stats.streak || 0, b.stats.streak || 0);
  let lastStudyDate = newest.stats.lastStudyDate;

  if (dateA && dateB) {
    const diff = diffCalendarDays(dateA, dateB);
    if (diff === 0) {
      lastStudyDate = dateA;
      streak = Math.max(a.stats.streak || 0, b.stats.streak || 0);
    } else if (Number.isFinite(diff) && Math.abs(diff) === 1) {
      lastStudyDate = diff > 0 ? dateB : dateA;
      streak = Math.max(a.stats.streak || 0, b.stats.streak || 0);
    } else if (Number.isFinite(diff)) {
      const moreRecent = diff > 0 ? b : a;
      lastStudyDate = moreRecent.stats.lastStudyDate;
      streak = moreRecent.stats.streak || 0;
    }
  } else {
    lastStudyDate = dateA || dateB || null;
  }

  const sameToday = a.stats.todayDate === b.stats.todayDate;
  const todayDate = newest.stats.todayDate;
  const todayNewStudied = sameToday
    ? Math.max(a.stats.todayNewStudied || 0, b.stats.todayNewStudied || 0)
    : newest.stats.todayNewStudied || 0;
  const todayReviewedCount = sameToday
    ? Math.max(a.stats.todayReviewedCount || 0, b.stats.todayReviewedCount || 0)
    : newest.stats.todayReviewedCount || 0;

  return {
    stats: {
      streak,
      lastStudyDate,
      todayDate,
      todayNewStudied,
      todayReviewedCount,
      utcMigrationGracePending:
        newest.stats.utcMigrationGracePending ?? older.stats.utcMigrationGracePending ?? false
    },
    settings: { ...newest.settings },
    updatedAt: Math.max(a.updatedAt, b.updatedAt)
  };
}

/**
 * Append-only union of review logs deduplicated by id.
 */
export function mergeReviewLogs(existing: ReviewLog[], incoming: ReviewLog[]): ReviewLog[] {
  const byId = new Map<string, ReviewLog>();
  for (const log of existing) {
    byId.set(log.id, log);
  }
  for (const log of incoming) {
    if (!byId.has(log.id)) {
      byId.set(log.id, log);
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.reviewedAt - b.reviewedAt);
}
