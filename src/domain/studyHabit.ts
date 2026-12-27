import { DEFAULT_DAY_ROLLOVER_HOUR } from './date.js';
import {
  DEFAULT_QUIET_END,
  DEFAULT_QUIET_START,
  DEFAULT_TIMEZONE,
  getLocalTimePartsInZone,
  getStudyDateInZone,
  isWithinQuietHours,
  parseTimeToMinutes
} from './notificationSchedule.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_GAP_MS = 30 * 60 * 1000;

export const HABIT_PRIMARY_WINDOW_DAYS = 14;
export const HABIT_FALLBACK_WINDOW_DAYS = 30;
export const HABIT_MIN_REVIEWS = 15;
export const HABIT_MIN_DISTINCT_DAYS = 3;
export const HABIT_HIGH_CONFIDENCE_REVIEWS = 45;
export const HABIT_HIGH_CONFIDENCE_DAYS = 5;
export const HABIT_BEST_RETENTION_MIN_SAMPLE = 10;

export type StudyHabitConfidence = 'low' | 'medium' | 'high';

export interface StudyHabitLogInput {
  reviewedAt: number;
  rating: number;
}

export interface BestRetentionWindow {
  startHour: number;
  endHour: number;
  label: string;
  retentionPct: number;
  sampleCount: number;
}

export interface StudyPeriodBreakdown {
  morning: number; // 05:00 - 10:59
  noon: number; // 11:00 - 13:59
  afternoon: number; // 14:00 - 17:59
  evening: number; // 18:00 - 04:59
}

export interface StudyHabitInsight {
  hasEnoughData: boolean;
  windowDaysUsed: number;
  sampleReviews: number;
  distinctDays: number;
  remainingReviewsNeeded: number;
  remainingDaysNeeded: number;
  confidence: StudyHabitConfidence;
  peakHabitTime: string | null;
  recommendedReminderTime: string | null;
  bestRetentionWindow: BestRetentionWindow | null;
  periodBreakdown: StudyPeriodBreakdown;
}

export interface AnalyzeStudyHabitOptions {
  timezone?: string;
  rolloverHour?: number;
  quietHoursEnabled?: boolean;
  quietHoursStart?: string;
  quietHoursEnd?: string;
  now?: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatMinutesHHMM(minutesOfDay: number): string {
  const normalized = ((Math.floor(minutesOfDay) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

/**
 * Shortest circular minute distance between two HH:MM strings (0..720).
 */
export function circularMinutesDiff(aHHMM: string, bHHMM: string): number {
  const a = parseTimeToMinutes(aHHMM);
  const b = parseTimeToMinutes(bHHMM);
  const raw = Math.abs(a - b);
  return Math.min(raw, 1440 - raw);
}

/**
 * Analyze user's recent review timestamps in their local IANA timezone to discover:
 * - Typical session-start habit peak (with recency decay & circular 30m smoothing)
 * - Suggested daily reminder time (15m before habit peak, outside quiet hours)
 * - Best 2-hour retention window
 * - Morning / Noon / Afternoon / Evening activity breakdown
 */
export function analyzeStudyHabit(
  logs: StudyHabitLogInput[],
  options: AnalyzeStudyHabitOptions = {}
): StudyHabitInsight {
  const now = options.now ?? Date.now();
  const timezone = options.timezone || DEFAULT_TIMEZONE;
  const rolloverHour = options.rolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const quietEnabled = options.quietHoursEnabled ?? true;
  const quietStart = options.quietHoursStart ?? DEFAULT_QUIET_START;
  const quietEnd = options.quietHoursEnd ?? DEFAULT_QUIET_END;

  const cutoff14 = now - HABIT_PRIMARY_WINDOW_DAYS * DAY_MS;
  const cutoff30 = now - HABIT_FALLBACK_WINDOW_DAYS * DAY_MS;

  const logs14 = logs.filter((l) => l.reviewedAt >= cutoff14 && l.reviewedAt <= now);
  const useFallback = logs14.length < HABIT_MIN_REVIEWS;
  const windowDaysUsed = useFallback ? HABIT_FALLBACK_WINDOW_DAYS : HABIT_PRIMARY_WINDOW_DAYS;
  const activeLogs = (
    useFallback ? logs.filter((l) => l.reviewedAt >= cutoff30 && l.reviewedAt <= now) : logs14
  )
    .slice()
    .sort((a, b) => a.reviewedAt - b.reviewedAt);

  const sampleReviews = activeLogs.length;
  const daySet = new Set<string>();
  const rawWeights = new Array<number>(48).fill(0);
  const retentionBuckets = Array.from({ length: 12 }, () => ({ total: 0, passed: 0 }));
  const periodCounts = { morning: 0, noon: 0, afternoon: 0, evening: 0 };

  let prevReviewedAt: number | null = null;

  for (const log of activeLogs) {
    const d = new Date(log.reviewedAt);
    const local = getLocalTimePartsInZone(d, timezone);
    const studyDate = getStudyDateInZone(d, timezone, rolloverHour);
    daySet.add(studyDate);

    const ageDays = Math.max(0, (now - log.reviewedAt) / DAY_MS);
    const recencyWeight = ageDays <= 7 ? 1.5 : ageDays <= 14 ? 1.0 : 0.6;
    const isSessionStart =
      prevReviewedAt === null || log.reviewedAt - prevReviewedAt >= SESSION_GAP_MS;
    const sessionBonus = isSessionStart ? 2.0 : 1.0;

    const slot = Math.min(47, Math.max(0, Math.floor(local.minutesOfDay / 30)));
    rawWeights[slot] += recencyWeight * sessionBonus;
    prevReviewedAt = log.reviewedAt;

    // 2-hour retention window
    const twoHourIdx = Math.floor(local.hour / 2);
    retentionBuckets[twoHourIdx].total += 1;
    if (log.rating >= 2) {
      retentionBuckets[twoHourIdx].passed += 1;
    }

    // Period breakdown
    if (local.hour >= 5 && local.hour < 11) periodCounts.morning += 1;
    else if (local.hour >= 11 && local.hour < 14) periodCounts.noon += 1;
    else if (local.hour >= 14 && local.hour < 18) periodCounts.afternoon += 1;
    else periodCounts.evening += 1;
  }

  const distinctDays = daySet.size;
  const hasEnoughData =
    sampleReviews >= HABIT_MIN_REVIEWS && distinctDays >= HABIT_MIN_DISTINCT_DAYS;

  const toPct = (count: number) =>
    sampleReviews > 0 ? Math.round((count / sampleReviews) * 100) : 0;

  const periodBreakdown: StudyPeriodBreakdown = {
    morning: toPct(periodCounts.morning),
    noon: toPct(periodCounts.noon),
    afternoon: toPct(periodCounts.afternoon),
    evening: toPct(periodCounts.evening)
  };

  // Best 2-hour retention window
  let bestRetentionWindow: BestRetentionWindow | null = null;
  for (let i = 0; i < retentionBuckets.length; i++) {
    const b = retentionBuckets[i];
    if (b.total < HABIT_BEST_RETENTION_MIN_SAMPLE) continue;
    const pct = Math.round((b.passed / b.total) * 100);
    if (
      !bestRetentionWindow ||
      pct > bestRetentionWindow.retentionPct ||
      (pct === bestRetentionWindow.retentionPct && b.total > bestRetentionWindow.sampleCount)
    ) {
      const startHour = i * 2;
      const endHour = (startHour + 2) % 24;
      bestRetentionWindow = {
        startHour,
        endHour,
        label: `${pad2(startHour)}:00–${pad2(endHour === 0 ? 24 : endHour)}:00`,
        retentionPct: pct,
        sampleCount: b.total
      };
    }
  }

  if (!hasEnoughData) {
    return {
      hasEnoughData: false,
      windowDaysUsed,
      sampleReviews,
      distinctDays,
      remainingReviewsNeeded: Math.max(0, HABIT_MIN_REVIEWS - sampleReviews),
      remainingDaysNeeded: Math.max(0, HABIT_MIN_DISTINCT_DAYS - distinctDays),
      confidence: 'low',
      peakHabitTime: null,
      recommendedReminderTime: null,
      bestRetentionWindow,
      periodBreakdown
    };
  }

  // Circular smoothing [0.25, 1.0, 0.25] across 48 half-hour slots
  const smoothed = rawWeights.map((_, idx) => {
    const prev = rawWeights[(idx + 47) % 48];
    const curr = rawWeights[idx];
    const next = rawWeights[(idx + 1) % 48];
    return 0.25 * prev + curr + 0.25 * next;
  });

  let bestNonQuietSlot = -1;
  let bestNonQuietScore = -1;
  let bestOverallSlot = 0;
  let bestOverallScore = -1;

  for (let slot = 0; slot < 48; slot++) {
    const score = smoothed[slot];
    if (score > bestOverallScore) {
      bestOverallScore = score;
      bestOverallSlot = slot;
    }
    const slotCenterMin = slot * 30 + 15;
    const inQuiet = quietEnabled && isWithinQuietHours(slotCenterMin, quietStart, quietEnd);
    if (!inQuiet && score > bestNonQuietScore) {
      bestNonQuietScore = score;
      bestNonQuietSlot = slot;
    }
  }

  const chosenSlot = bestNonQuietSlot >= 0 && bestNonQuietScore > 0 ? bestNonQuietSlot : bestOverallSlot;
  const peakMinutes = chosenSlot * 30;
  let reminderMinutes = (peakMinutes - 15 + 1440) % 1440;

  if (quietEnabled && isWithinQuietHours(reminderMinutes, quietStart, quietEnd)) {
    reminderMinutes = peakMinutes;
  }

  const confidence: StudyHabitConfidence =
    sampleReviews >= HABIT_HIGH_CONFIDENCE_REVIEWS && distinctDays >= HABIT_HIGH_CONFIDENCE_DAYS
      ? 'high'
      : 'medium';

  return {
    hasEnoughData: true,
    windowDaysUsed,
    sampleReviews,
    distinctDays,
    remainingReviewsNeeded: 0,
    remainingDaysNeeded: 0,
    confidence,
    peakHabitTime: formatMinutesHHMM(peakMinutes),
    recommendedReminderTime: formatMinutesHHMM(reminderMinutes),
    bestRetentionWindow,
    periodBreakdown
  };
}
