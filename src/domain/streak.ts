import {
  DEFAULT_DAY_ROLLOVER_HOUR,
  diffCalendarDays,
  getStudyDateStr,
  getStudyDayStartMs,
  getUtcDateStr
} from './date.js';
import type { EffectiveCard, Rating, UserStats } from '../types/vocab.js';

export const DAILY_STREAK_TARGET = 15;
export const DEBT_RECOVERY_TARGET = 30;
export const SHIELD_FORGE_DAYS = 14;
export const MAX_STREAK_SHIELDS = 1;
export const DEBT_RECOVERY_COOLDOWN_DAYS = 14;
export const MIN_LEARNED_FOR_LOW_DUE_SHORTCUT = 10;
export const MIN_PASSES_FOR_LOW_DUE_SHORTCUT = 5;

export type StreakMode = 'earned_today' | 'pending_today' | 'at_risk_debt' | 'broken_today' | 'idle';
export type StreakMilestone = 'none' | 'earned_daily' | 'earned_daily_and_shield' | 'rescued_debt';

export type StreakCardInput = Pick<
  EffectiveCard,
  'isNew' | 'state' | 'repetitions' | 'interval' | 'isSuspended' | 'nextReview'
> & {
  progressUpdatedAt?: number | null;
};

export interface DueSnapshotForStreak {
  activeLearnedCount: number;
  unresolvedDueTodayCount: number;
}

export interface StreakEvaluation {
  stats: UserStats;
  mode: StreakMode;
  targetCount: number;
  progressCount: number;
  remainingCount: number;
  isUsingDueShortcutDisplay: boolean;
  unresolvedDueTodayCount: number;
  activeLearnedCount: number;
  shieldSavedYesterday: boolean;
  cooldownRemainingDays: number;
  debtEligibleIfMissTomorrow: boolean;
}

export interface ReconcileResult {
  stats: UserStats;
  changed: boolean;
  shieldConsumedYesterday: boolean;
  streakBroken: boolean;
}

function toNonNegInt(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

function isLearnedCard(card: StreakCardInput): boolean {
  return !card.isNew && card.state !== 'new';
}

function isDebtOffCooldown(lastDebtRecoveryDate: string | null | undefined, todayLocal: string): boolean {
  if (!lastDebtRecoveryDate) return true;
  const elapsed = diffCalendarDays(lastDebtRecoveryDate, todayLocal);
  if (!Number.isFinite(elapsed)) return true;
  return elapsed >= DEBT_RECOVERY_COOLDOWN_DAYS;
}

export function getDebtCooldownRemainingDays(
  lastDebtRecoveryDate: string | null | undefined,
  todayLocal: string
): number {
  if (!lastDebtRecoveryDate) return 0;
  const elapsed = diffCalendarDays(lastDebtRecoveryDate, todayLocal);
  if (!Number.isFinite(elapsed)) return 0;
  return Math.max(0, DEBT_RECOVERY_COOLDOWN_DAYS - elapsed);
}

/**
 * Normalize UserStats so legacy v1/v2 records and partial sync payloads
 * always conform to Hardcore Streak invariants.
 */
export function normalizeUserStats(
  raw: Partial<UserStats> | null | undefined,
  now: Date = new Date(),
  rolloverHour: number = DEFAULT_DAY_ROLLOVER_HOUR
): UserStats {
  const todayLocal = getStudyDateStr(now, rolloverHour);
  const streak = toNonNegInt(raw?.streak);
  const longestStreak = Math.max(streak, toNonNegInt(raw?.longestStreak));
  const rawShields = toNonNegInt(raw?.streakShields);
  const streakShields = Math.min(MAX_STREAK_SHIELDS, rawShields);
  const rawProgress = toNonNegInt(raw?.shieldProgressDays);
  const shieldProgressDays =
    streakShields >= MAX_STREAK_SHIELDS ? 0 : Math.min(SHIELD_FORGE_DAYS - 1, rawProgress);

  const todayDate = typeof raw?.todayDate === 'string' && raw.todayDate ? raw.todayDate : todayLocal;
  const todayNewStudied = toNonNegInt(raw?.todayNewStudied);
  const todayReviewedCount = toNonNegInt(raw?.todayReviewedCount);
  const todayQualifyingCount =
    raw?.todayQualifyingCount !== undefined
      ? toNonNegInt(raw.todayQualifyingCount)
      : todayDate === todayLocal
        ? todayReviewedCount
        : 0;
  const todayDuePassCount = toNonNegInt(raw?.todayDuePassCount);

  return {
    streak,
    longestStreak,
    lastStudyDate: typeof raw?.lastStudyDate === 'string' && raw.lastStudyDate ? raw.lastStudyDate : null,
    todayDate,
    todayNewStudied,
    todayReviewedCount,
    todayQualifyingCount,
    todayDuePassCount,
    todayNewByDeck: raw?.todayNewByDeck ? { ...raw.todayNewByDeck } : {},
    todayReviewedByDeck: raw?.todayReviewedByDeck ? { ...raw.todayReviewedByDeck } : {},
    streakShields,
    shieldProgressDays,
    lastDebtRecoveryDate:
      typeof raw?.lastDebtRecoveryDate === 'string' && raw.lastDebtRecoveryDate
        ? raw.lastDebtRecoveryDate
        : null,
    lastShieldUsedDate:
      typeof raw?.lastShieldUsedDate === 'string' && raw.lastShieldUsedDate
        ? raw.lastShieldUsedDate
        : null,
    lastComboBonusDate:
      typeof raw?.lastComboBonusDate === 'string' && raw.lastComboBonusDate
        ? raw.lastComboBonusDate
        : null,
    utcMigrationGracePending: Boolean(raw?.utcMigrationGracePending),
    brokenStreakCount: raw?.brokenStreakCount !== undefined ? toNonNegInt(raw.brokenStreakCount) : undefined,
    brokenStreakDate:
      typeof raw?.brokenStreakDate === 'string' && raw.brokenStreakDate ? raw.brokenStreakDate : null
  };
}

function isInDebtRecoveryState(stats: UserStats, todayLocal: string): boolean {
  if (stats.streak <= 0 || !stats.lastStudyDate) return false;
  const diff = diffCalendarDays(stats.lastStudyDate, todayLocal);
  if (diff !== 2) return false;
  if ((stats.streakShields ?? 0) >= 1) return false;
  if (stats.lastShieldUsedDate && stats.lastShieldUsedDate === stats.lastStudyDate) return false;
  return isDebtOffCooldown(stats.lastDebtRecoveryDate, todayLocal);
}

/**
 * Passively reconcile daily counters, Discipline Shield consumption, and expired streaks
 * on app boot/hydration and study-day rollover.
 */
export function reconcileStreakForDay(
  rawStats: Partial<UserStats> | null | undefined,
  now: Date = new Date(),
  rolloverHour: number = DEFAULT_DAY_ROLLOVER_HOUR
): ReconcileResult {
  const base = normalizeUserStats(rawStats, now, rolloverHour);
  const todayLocal = getStudyDateStr(now, rolloverHour);
  const yesterdayLocal = getStudyDateStr(now, rolloverHour, -1);

  let next: UserStats = { ...base };
  let changed = false;
  let shieldConsumedYesterday = false;
  let streakBroken = false;

  // 1. Roll daily counters if study day changed
  if (next.todayDate !== todayLocal) {
    next = {
      ...next,
      todayDate: todayLocal,
      todayNewStudied: 0,
      todayReviewedCount: 0,
      todayQualifyingCount: 0,
      todayDuePassCount: 0,
      todayNewByDeck: {},
      todayReviewedByDeck: {}
    };
    changed = true;
  }

  // Clear stale broken banner from earlier days
  if (next.brokenStreakDate && next.brokenStreakDate !== todayLocal) {
    next = {
      ...next,
      brokenStreakCount: undefined,
      brokenStreakDate: null
    };
    changed = true;
  }

  // 2. If no active streak or no lastStudyDate, enforce clean zeroed invariants
  if (!next.lastStudyDate || next.streak <= 0) {
    if (
      next.streak !== 0 ||
      next.lastStudyDate !== null ||
      (next.streakShields ?? 0) !== 0 ||
      (next.shieldProgressDays ?? 0) !== 0
    ) {
      next = {
        ...next,
        streak: 0,
        lastStudyDate: null,
        streakShields: 0,
        shieldProgressDays: 0,
        utcMigrationGracePending: false
      };
      changed = true;
    }
    return { stats: next, changed, shieldConsumedYesterday, streakBroken };
  }

  const diff = diffCalendarDays(next.lastStudyDate, todayLocal);

  // Invalid date format -> preserve conservatively without mutating streak
  if (!Number.isFinite(diff)) {
    return { stats: next, changed, shieldConsumedYesterday, streakBroken };
  }

  // Already earned today or clock moved west (timezone shift): never penalize
  if (diff <= 0) {
    if (next.utcMigrationGracePending) {
      next = { ...next, utcMigrationGracePending: false };
      changed = true;
    }
    return { stats: next, changed, shieldConsumedYesterday, streakBroken };
  }

  // Normal consecutive day (studied yesterday)
  if (diff === 1) {
    if (next.utcMigrationGracePending) {
      next = { ...next, utcMigrationGracePending: false };
      changed = true;
    }
    return { stats: next, changed, shieldConsumedYesterday, streakBroken };
  }

  // One-time UTC-to-local migration grace window (v1 -> v2 upgrade)
  if (next.utcMigrationGracePending && next.streak > 0) {
    const yesterdayUtc = getUtcDateStr(now, -1);
    const todayUtc = getUtcDateStr(now, 0);
    if (next.lastStudyDate === yesterdayUtc || next.lastStudyDate === todayUtc || diff === 2) {
      next = {
        ...next,
        lastStudyDate: yesterdayLocal,
        utcMigrationGracePending: false
      };
      changed = true;
      return { stats: next, changed, shieldConsumedYesterday, streakBroken };
    }
  }

  // Missed exactly 1 study day (yesterday)
  if (diff === 2) {
    // Path 1: Consume Discipline Shield automatically
    if ((next.streakShields ?? 0) >= 1) {
      next = {
        ...next,
        streakShields: 0,
        shieldProgressDays: 0,
        lastStudyDate: yesterdayLocal,
        lastShieldUsedDate: yesterdayLocal,
        utcMigrationGracePending: false
      };
      shieldConsumedYesterday = true;
      changed = true;
      return { stats: next, changed, shieldConsumedYesterday, streakBroken };
    }

    // Path 2: No shield — allow 2x Debt Recovery only if yesterday wasn't already shield-frozen & off cooldown
    const chainedAfterShield = Boolean(
      next.lastShieldUsedDate && next.lastShieldUsedDate === next.lastStudyDate
    );
    if (!chainedAfterShield && isDebtOffCooldown(next.lastDebtRecoveryDate, todayLocal)) {
      if ((next.shieldProgressDays ?? 0) !== 0 || next.utcMigrationGracePending) {
        next = {
          ...next,
          shieldProgressDays: 0,
          utcMigrationGracePending: false
        };
        changed = true;
      }
      return { stats: next, changed, shieldConsumedYesterday, streakBroken };
    }
  }

  // Path 3: Missed 2+ consecutive days, chained miss after shield, or missed while debt on cooldown -> RESET
  const prevStreak = next.streak;
  next = {
    ...next,
    longestStreak: Math.max(next.longestStreak ?? 0, prevStreak),
    streak: 0,
    streakShields: 0,
    shieldProgressDays: 0,
    lastStudyDate: null,
    brokenStreakCount: prevStreak,
    brokenStreakDate: todayLocal,
    utcMigrationGracePending: false
  };
  streakBroken = true;
  changed = true;
  return { stats: next, changed, shieldConsumedYesterday, streakBroken };
}

/**
 * Snapshot FSRS learned & due-today counts with anti-exploit rules:
 * - Buried cards due today still count as unresolved.
 * - Cards suspended today while due today still count as unresolved.
 * - Brand-new cards do not count as learned or due.
 */
export function computeDueSnapshotForStreak(
  cards: ReadonlyArray<StreakCardInput>,
  now: Date = new Date(),
  rolloverHour: number = DEFAULT_DAY_ROLLOVER_HOUR
): DueSnapshotForStreak {
  const todayStartMs = getStudyDayStartMs(now, rolloverHour, 0);
  const tomorrowStartMs = getStudyDayStartMs(now, rolloverHour, 1);

  let activeLearnedCount = 0;
  let unresolvedDueTodayCount = 0;

  for (const c of cards) {
    if (!isLearnedCard(c)) continue;

    if (!c.isSuspended) {
      activeLearnedCount += 1;
      if (c.nextReview < tomorrowStartMs) {
        // Includes buried cards so burying cannot cheat the due-clear shortcut
        unresolvedDueTodayCount += 1;
      }
    } else if (c.nextReview < tomorrowStartMs && (c.progressUpdatedAt ?? 0) >= todayStartMs) {
      // Anti-exploit: suspending a card today that was due today keeps it unresolved until tomorrow
      unresolvedDueTodayCount += 1;
    }
  }

  return { activeLearnedCount, unresolvedDueTodayCount };
}

export function evaluateStreakStatus(
  rawStats: Partial<UserStats> | null | undefined,
  cards: ReadonlyArray<StreakCardInput>,
  now: Date = new Date(),
  rolloverHour: number = DEFAULT_DAY_ROLLOVER_HOUR
): StreakEvaluation {
  const { stats } = reconcileStreakForDay(rawStats, now, rolloverHour);
  const todayLocal = getStudyDateStr(now, rolloverHour);
  const yesterdayLocal = getStudyDateStr(now, rolloverHour, -1);
  const dueSnapshot = computeDueSnapshotForStreak(cards, now, rolloverHour);

  const progressCount = stats.todayQualifyingCount ?? 0;
  const duePasses = stats.todayDuePassCount ?? 0;
  const cooldownRemainingDays = getDebtCooldownRemainingDays(stats.lastDebtRecoveryDate, todayLocal);
  const shieldSavedYesterday = Boolean(
    stats.lastShieldUsedDate &&
      stats.lastShieldUsedDate === yesterdayLocal &&
      stats.lastStudyDate !== todayLocal
  );

  let mode: StreakMode;
  let targetCount = DAILY_STREAK_TARGET;
  let isUsingDueShortcutDisplay = false;

  if (stats.streak > 0 && stats.lastStudyDate === todayLocal) {
    mode = 'earned_today';
  } else if (isInDebtRecoveryState(stats, todayLocal)) {
    mode = 'at_risk_debt';
    targetCount = DEBT_RECOVERY_TARGET;
  } else {
    if (stats.streak > 0) {
      mode = 'pending_today';
    } else if (stats.brokenStreakDate === todayLocal && (stats.brokenStreakCount ?? 0) > 0) {
      mode = 'broken_today';
    } else {
      mode = 'idle';
    }

    const remainingDue = dueSnapshot.unresolvedDueTodayCount;
    const dueTotalEstimated = duePasses + remainingDue;
    if (
      dueTotalEstimated > 0 &&
      dueTotalEstimated < DAILY_STREAK_TARGET &&
      dueSnapshot.activeLearnedCount >= MIN_LEARNED_FOR_LOW_DUE_SHORTCUT
    ) {
      targetCount = dueTotalEstimated;
      isUsingDueShortcutDisplay = true;
    }
  }

  const remainingCount = mode === 'earned_today' ? 0 : Math.max(0, targetCount - progressCount);
  const debtEligibleIfMissTomorrow =
    mode === 'earned_today'
      ? (stats.streakShields ?? 0) === 0 && cooldownRemainingDays === 0
      : stats.streak > 0 &&
        (stats.streakShields ?? 0) === 0 &&
        cooldownRemainingDays === 0 &&
        stats.lastShieldUsedDate !== stats.lastStudyDate;

  return {
    stats,
    mode,
    targetCount,
    progressCount,
    remainingCount,
    isUsingDueShortcutDisplay,
    unresolvedDueTodayCount: dueSnapshot.unresolvedDueTodayCount,
    activeLearnedCount: dueSnapshot.activeLearnedCount,
    shieldSavedYesterday,
    cooldownRemainingDays,
    debtEligibleIfMissTomorrow
  };
}

export function applyStudyActionToStreak(
  rawStats: Partial<UserStats> | null | undefined,
  params: {
    rating: Rating;
    wasExistingDueCard: boolean;
    isPractice?: boolean;
    cardsAfterAction: ReadonlyArray<StreakCardInput>;
    now?: Date;
    rolloverHour?: number;
  }
): { stats: UserStats; milestone: StreakMilestone } {
  const now = params.now ?? new Date();
  const rolloverHour = params.rolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const todayLocal = getStudyDateStr(now, rolloverHour);

  const { stats: reconciled } = reconcileStreakForDay(rawStats, now, rolloverHour);
  const isPass = params.rating >= 2;
  const next: UserStats = {
    ...reconciled,
    todayReviewedCount: params.isPractice
      ? reconciled.todayReviewedCount
      : reconciled.todayReviewedCount + 1,
    todayQualifyingCount: (reconciled.todayQualifyingCount ?? 0) + (isPass ? 1 : 0),
    todayDuePassCount:
      (reconciled.todayDuePassCount ?? 0) +
      (!params.isPractice && params.wasExistingDueCard && isPass ? 1 : 0)
  };

  // Failing a recall never advances streak or unlocks completion
  if (!isPass) {
    return { stats: next, milestone: 'none' };
  }

  // Already earned today's flame
  if (next.streak > 0 && next.lastStudyDate === todayLocal) {
    return { stats: next, milestone: 'none' };
  }

  const inDebt = isInDebtRecoveryState(reconciled, todayLocal);
  const dueSnapshot = computeDueSnapshotForStreak(params.cardsAfterAction, now, rolloverHour);

  const dueClearShortcut =
    !inDebt &&
    dueSnapshot.unresolvedDueTodayCount === 0 &&
    (next.todayDuePassCount ?? 0) >= 1 &&
    (dueSnapshot.activeLearnedCount >= MIN_LEARNED_FOR_LOW_DUE_SHORTCUT ||
      (next.todayQualifyingCount ?? 0) >= MIN_PASSES_FOR_LOW_DUE_SHORTCUT);

  const earned = inDebt
    ? (next.todayQualifyingCount ?? 0) >= DEBT_RECOVERY_TARGET
    : (next.todayQualifyingCount ?? 0) >= DAILY_STREAK_TARGET || dueClearShortcut;

  if (!earned) {
    return { stats: next, milestone: 'none' };
  }

  if (inDebt) {
    const newStreak = next.streak + 1;
    return {
      stats: {
        ...next,
        streak: newStreak,
        longestStreak: Math.max(next.longestStreak ?? 0, newStreak),
        lastStudyDate: todayLocal,
        lastDebtRecoveryDate: todayLocal,
        shieldProgressDays: 0,
        brokenStreakCount: undefined,
        brokenStreakDate: null,
        utcMigrationGracePending: false
      },
      milestone: 'rescued_debt'
    };
  }

  const newStreak = next.streak > 0 ? next.streak + 1 : 1;
  let streakShields = Math.min(MAX_STREAK_SHIELDS, next.streakShields ?? 0);
  let shieldProgressDays = next.shieldProgressDays ?? 0;
  let milestone: StreakMilestone = 'earned_daily';

  if (streakShields < MAX_STREAK_SHIELDS) {
    shieldProgressDays += 1;
    if (shieldProgressDays >= SHIELD_FORGE_DAYS) {
      streakShields = MAX_STREAK_SHIELDS;
      shieldProgressDays = 0;
      milestone = 'earned_daily_and_shield';
    }
  } else {
    shieldProgressDays = 0;
  }

  return {
    stats: {
      ...next,
      streak: newStreak,
      longestStreak: Math.max(next.longestStreak ?? 0, newStreak),
      lastStudyDate: todayLocal,
      streakShields,
      shieldProgressDays,
      brokenStreakCount: undefined,
      brokenStreakDate: null,
      utcMigrationGracePending: false
    },
    milestone
  };
}

/**
 * Award +1 Discipline Shield forge day (at most once per study date) when the
 * learner finishes BOTH today's Vocab Daily Streak and >= 1 qualified IELTS
 * practice session. Pure & order-independent (Vocab->IELTS or IELTS->Vocab).
 */
export function applyIeltsComboShieldBonus(
  rawStats: Partial<UserStats> | null | undefined,
  studyDateStr: string,
  now: Date = new Date(),
  rolloverHour: number = DEFAULT_DAY_ROLLOVER_HOUR
): { stats: UserStats; awarded: boolean; forgedShield: boolean } {
  const stats = normalizeUserStats(rawStats, now, rolloverHour);

  const earnedVocabToday = stats.streak > 0 && stats.lastStudyDate === studyDateStr;
  const alreadyAwardedToday = stats.lastComboBonusDate === studyDateStr;
  const shieldAlreadyFull = (stats.streakShields ?? 0) >= MAX_STREAK_SHIELDS;

  if (!earnedVocabToday || alreadyAwardedToday || shieldAlreadyFull) {
    return { stats, awarded: false, forgedShield: false };
  }

  let shieldProgressDays = (stats.shieldProgressDays ?? 0) + 1;
  let streakShields = stats.streakShields ?? 0;
  let forgedShield = false;

  if (shieldProgressDays >= SHIELD_FORGE_DAYS) {
    streakShields = MAX_STREAK_SHIELDS;
    shieldProgressDays = 0;
    forgedShield = true;
  }

  return {
    stats: {
      ...stats,
      streakShields,
      shieldProgressDays,
      lastComboBonusDate: studyDateStr
    },
    awarded: true,
    forgedShield
  };
}
