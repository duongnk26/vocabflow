import type {
  CardProgress,
  CustomDeck,
  DeckId,
  PracticeSessionLog,
  ReviewLog,
  UserCustomCard,
  UserSettings,
  UserStats
} from '../src/types/vocab.js';
import { diffCalendarDays } from '../src/domain/date.js';
import { hasLexicalEnrichment } from '../src/domain/lexical.js';
import { MAX_STREAK_SHIELDS, normalizeUserStats } from '../src/domain/streak.js';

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
  // If both live at the same timestamp, prefer the one carrying lexical enrichment
  const aHasMeta = hasLexicalEnrichment(a) || a.bandTarget !== undefined;
  const bHasMeta = hasLexicalEnrichment(b) || b.bandTarget !== undefined;
  if (aHasMeta !== bHasMeta) return bHasMeta ? b : a;
  return a;
}

/**
 * Last-write-wins for custom decks (including soft deletes).
 */
export function mergeCustomDeck(a: CustomDeck, b: CustomDeck): CustomDeck {
  if (a.updatedAt !== b.updatedAt) return b.updatedAt > a.updatedAt ? b : a;
  if (a.isDeleted !== b.isDeleted) return a.isDeleted ? b : a;
  return a;
}

function pickLatestDate(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a && !b) return null;
  if (!a) return b ?? null;
  if (!b) return a;
  return a >= b ? a : b;
}

function mergeDeckCounters(
  a: Partial<Record<DeckId, number>> | undefined,
  b: Partial<Record<DeckId, number>> | undefined
): Partial<Record<DeckId, number>> {
  const out: Partial<Record<DeckId, number>> = {};
  const keys = new Set<DeckId>([
    ...((Object.keys(a || {}) as DeckId[])),
    ...((Object.keys(b || {}) as DeckId[]))
  ]);
  for (const k of keys) {
    out[k] = Math.max(Number(a?.[k] || 0), Number(b?.[k] || 0));
  }
  return out;
}

/**
 * Merge user profiles while preserving valid Hardcore Streaks across devices
 * and respecting explicit expired-streak breaks.
 */
export function mergeUserProfile(a: ProfileSnapshot, b: ProfileSnapshot): ProfileSnapshot {
  const statsA = normalizeUserStats(a.stats);
  const statsB = normalizeUserStats(b.stats);
  const newest = b.updatedAt > a.updatedAt ? { ...b, stats: statsB } : { ...a, stats: statsA };
  const older = b.updatedAt > a.updatedAt ? { ...a, stats: statsA } : { ...b, stats: statsB };

  const dateA = statsA.lastStudyDate;
  const dateB = statsB.lastStudyDate;

  const lastDebtRecoveryDate = pickLatestDate(
    statsA.lastDebtRecoveryDate,
    statsB.lastDebtRecoveryDate
  );
  const lastShieldUsedDate = pickLatestDate(statsA.lastShieldUsedDate, statsB.lastShieldUsedDate);
  const lastComboBonusDate = pickLatestDate(statsA.lastComboBonusDate, statsB.lastComboBonusDate);

  let streak = 0;
  let lastStudyDate: string | null = null;
  let streakShields = 0;
  let shieldProgressDays = 0;
  let brokenStreakCount: number | undefined;
  let brokenStreakDate: string | null = null;

  if (dateA && dateB) {
    const diff = diffCalendarDays(dateA, dateB);
    if (diff === 0) {
      lastStudyDate = dateA;
      streak = Math.max(statsA.streak, statsB.streak);
      const shieldSpentOnDate = Boolean(lastShieldUsedDate && lastShieldUsedDate === dateA);
      if (shieldSpentOnDate) {
        streakShields = 0;
        shieldProgressDays = 0;
      } else {
        streakShields = Math.min(
          MAX_STREAK_SHIELDS,
          Math.max(statsA.streakShields ?? 0, statsB.streakShields ?? 0)
        );
        shieldProgressDays =
          streakShields >= MAX_STREAK_SHIELDS
            ? 0
            : Math.max(statsA.shieldProgressDays ?? 0, statsB.shieldProgressDays ?? 0);
      }
    } else if (Number.isFinite(diff) && Math.abs(diff) === 1) {
      const moreRecent = diff > 0 ? statsB : statsA;
      lastStudyDate = moreRecent.lastStudyDate;
      streak = Math.max(statsA.streak, statsB.streak);
      const shieldSpentOnDate = Boolean(lastShieldUsedDate && lastShieldUsedDate === lastStudyDate);
      if (shieldSpentOnDate) {
        streakShields = 0;
        shieldProgressDays = 0;
      } else {
        streakShields = Math.min(MAX_STREAK_SHIELDS, moreRecent.streakShields ?? 0);
        shieldProgressDays =
          streakShields >= MAX_STREAK_SHIELDS ? 0 : (moreRecent.shieldProgressDays ?? 0);
      }
    } else if (Number.isFinite(diff)) {
      const moreRecent = diff > 0 ? statsB : statsA;
      lastStudyDate = moreRecent.lastStudyDate;
      streak = moreRecent.streak;
      streakShields = Math.min(MAX_STREAK_SHIELDS, moreRecent.streakShields ?? 0);
      shieldProgressDays =
        streakShields >= MAX_STREAK_SHIELDS ? 0 : (moreRecent.shieldProgressDays ?? 0);
    }
  } else if (dateA || dateB) {
    const active = dateA ? statsA : statsB;
    const empty = dateA ? statsB : statsA;
    const explicitBreakOnNewest = Boolean(
      empty === newest.stats &&
        empty.streak === 0 &&
        empty.brokenStreakDate &&
        active.lastStudyDate &&
        empty.brokenStreakDate >= active.lastStudyDate
    );

    if (explicitBreakOnNewest) {
      streak = 0;
      lastStudyDate = null;
      streakShields = 0;
      shieldProgressDays = 0;
      brokenStreakCount = empty.brokenStreakCount;
      brokenStreakDate = empty.brokenStreakDate ?? null;
    } else {
      streak = active.streak;
      lastStudyDate = active.lastStudyDate;
      streakShields = Math.min(MAX_STREAK_SHIELDS, active.streakShields ?? 0);
      shieldProgressDays =
        streakShields >= MAX_STREAK_SHIELDS ? 0 : (active.shieldProgressDays ?? 0);
    }
  } else {
    brokenStreakCount = newest.stats.brokenStreakCount;
    brokenStreakDate = newest.stats.brokenStreakDate ?? null;
  }

  const longestStreak = Math.max(
    statsA.longestStreak ?? 0,
    statsB.longestStreak ?? 0,
    statsA.streak,
    statsB.streak,
    streak
  );

  const sameToday = statsA.todayDate === statsB.todayDate;
  const todayDate = newest.stats.todayDate;
  const todayNewStudied = sameToday
    ? Math.max(statsA.todayNewStudied, statsB.todayNewStudied)
    : newest.stats.todayNewStudied;
  const todayReviewedCount = sameToday
    ? Math.max(statsA.todayReviewedCount, statsB.todayReviewedCount)
    : newest.stats.todayReviewedCount;
  const todayQualifyingCount = sameToday
    ? Math.max(statsA.todayQualifyingCount ?? 0, statsB.todayQualifyingCount ?? 0)
    : (newest.stats.todayQualifyingCount ?? 0);
  const todayDuePassCount = sameToday
    ? Math.max(statsA.todayDuePassCount ?? 0, statsB.todayDuePassCount ?? 0)
    : (newest.stats.todayDuePassCount ?? 0);
  const todayNewByDeck = sameToday
    ? mergeDeckCounters(statsA.todayNewByDeck, statsB.todayNewByDeck)
    : { ...(newest.stats.todayNewByDeck || {}) };
  const todayReviewedByDeck = sameToday
    ? mergeDeckCounters(statsA.todayReviewedByDeck, statsB.todayReviewedByDeck)
    : { ...(newest.stats.todayReviewedByDeck || {}) };

  return {
    stats: {
      streak,
      longestStreak,
      lastStudyDate,
      todayDate,
      todayNewStudied,
      todayReviewedCount,
      todayQualifyingCount,
      todayDuePassCount,
      todayNewByDeck,
      todayReviewedByDeck,
      streakShields,
      shieldProgressDays,
      lastDebtRecoveryDate,
      lastShieldUsedDate,
      lastComboBonusDate,
      brokenStreakCount,
      brokenStreakDate,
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

/**
 * Append-only union of IELTS practice session logs deduplicated by id.
 */
export function mergePracticeSessions(
  existing: PracticeSessionLog[],
  incoming: PracticeSessionLog[]
): PracticeSessionLog[] {
  const byId = new Map<string, PracticeSessionLog>();
  for (const s of existing) {
    byId.set(s.id, s);
  }
  for (const s of incoming) {
    if (!byId.has(s.id)) {
      byId.set(s.id, s);
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.completedAt - b.completedAt);
}
