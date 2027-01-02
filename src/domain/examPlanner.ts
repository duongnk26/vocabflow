import {
  DEFAULT_DAY_ROLLOVER_HOUR,
  diffCalendarDays,
  getStudyDateStr
} from './date';
import { inferDeck } from './deckHelpers';
import {
  DEFAULT_LEECH_THRESHOLD,
  MATURE_INTERVAL_DAYS
} from './sm2';
import { computeFutureDueForecast, type ForecastDay } from './stats';
import type { EffectiveCard, ExamPaceScope, UserTargetBand } from '../types/vocab';

export const EXAM_MASTERY_BUFFER_DAYS = MATURE_INTERVAL_DAYS;
export const RECOMMENDED_MAX_NEW_PER_DAY = 50;
export const ESTIMATED_SECONDS_PER_REVIEW = 8;
export const WORKLOAD_MODERATE_THRESHOLD = 40;
export const WORKLOAD_HEAVY_THRESHOLD = 80;

export const NEW_CARD_LIMIT_STEPS = [5, 10, 15, 20, 25, 30, 40, 50] as const;

export type ExamPaceStatus =
  | 'unset'
  | 'exam_passed'
  | 'exam_today'
  | 'completed'
  | 'consolidation'
  | 'comfortable'
  | 'moderate'
  | 'intense';

export interface ExamPlanSummary {
  examDate: string | null;
  scope: ExamPaceScope;
  todayDate: string;
  daysRemaining: number | null;
  effectiveNewCardDays: number;
  bufferDays: number;
  totalCards: number;
  masteredCards: number;
  learningCards: number;
  remainingNewCards: number;
  masteredPct: number;
  recommendedNewPerDay: number | null;
  suggestedPresetLimit: number | null;
  paceStatus: ExamPaceStatus;
  projectedTotalDays: number | null;
}

export type WorkloadSeverity = 'light' | 'moderate' | 'heavy';

export interface WorkloadForecastDay extends ForecastDay {
  dayOfWeek: string;
  estimatedMinutes: number;
  severity: WorkloadSeverity;
  isToday: boolean;
  isExamDay: boolean;
}

export interface WorkloadForecastSummary {
  days: WorkloadForecastDay[];
  windowDays: number;
  totalDue: number;
  avgPerDay: number;
  todayCount: number;
  todayMinutes: number;
  peakDay: WorkloadForecastDay | null;
  overloadedDays: number;
  examDayInWindow: boolean;
}

export interface LeechSummary {
  threshold: number;
  atRiskThreshold: number;
  activeLeeches: EffectiveCard[];
  suspendedLeeches: EffectiveCard[];
  atRiskCards: EffectiveCard[];
  totalLeeches: number;
}

const VI_WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;

/**
 * Validate a strict YYYY-MM-DD calendar date string (rejects invalid dates like 2026-02-30).
 */
export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function sanitizeExamDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return isValidIsoDate(trimmed) ? trimmed : null;
}

export function sanitizeExamScope(value: unknown): ExamPaceScope {
  if (value === 'ielts_only' || value === 'ielts_65' || value === 'ielts_full' || value === 'all') {
    return value;
  }
  return 'ielts_only';
}

export function filterCardsForExamScope(
  cards: EffectiveCard[],
  scope: ExamPaceScope,
  targetBand: UserTargetBand = '6.0'
): EffectiveCard[] {
  return cards.filter((c) => {
    if (c.isSuspended) return false;
    if (scope === 'all') return true;
    const deck = inferDeck(c);
    if (scope === 'ielts_only') return deck === 'ielts4to6';
    if (scope === 'ielts_65') return deck === 'ielts6to65';
    return (
      deck === 'ielts4to6' ||
      deck === 'oxford3000' ||
      (targetBand === '6.5' && deck === 'ielts6to65')
    );
  });
}

/**
 * Snap a recommended daily new-card pace to the nearest clean limit step in [5, 50].
 */
export function snapToPresetNewLimit(recommended: number): number {
  const clamped = Math.max(5, Math.min(RECOMMENDED_MAX_NEW_PER_DAY, Math.ceil(recommended)));
  for (const step of NEW_CARD_LIMIT_STEPS) {
    if (step >= clamped) return step;
  }
  return RECOMMENDED_MAX_NEW_PER_DAY;
}

export function formatIsoDateVi(ymd: string): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!parts) return ymd;
  return `${parts[3]}/${parts[2]}/${parts[1]}`;
}

function getWeekdayLabelVi(ymd: string): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!parts) return '';
  const dt = new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])));
  return VI_WEEKDAYS[dt.getUTCDay()] ?? '';
}

/**
 * Compute exam countdown and realistic daily new-card pace with a 21-day FSRS
 * mastery buffer so newly introduced words have time to reach mature interval
 * before exam day.
 */
export function computeExamPlan(
  cards: EffectiveCard[],
  options?: {
    examDate?: string | null;
    scope?: ExamPaceScope;
    targetBand?: UserTargetBand;
    now?: number;
    rolloverHour?: number;
    currentNewLimit?: number;
  }
): ExamPlanSummary {
  const now = options?.now ?? Date.now();
  const rolloverHour = options?.rolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const scope = sanitizeExamScope(options?.scope);
  const targetBand: UserTargetBand = options?.targetBand === '6.5' ? '6.5' : '6.0';
  const examDate = sanitizeExamDate(options?.examDate);
  const todayDate = getStudyDateStr(new Date(now), rolloverHour);

  const scopedCards = filterCardsForExamScope(cards, scope, targetBand);
  let masteredCards = 0;
  let learningCards = 0;
  let remainingNewCards = 0;

  for (const c of scopedCards) {
    if (c.isNew) {
      remainingNewCards++;
    } else if (c.interval >= MATURE_INTERVAL_DAYS) {
      masteredCards++;
    } else {
      learningCards++;
    }
  }

  const totalCards = scopedCards.length;
  const masteredPct =
    totalCards > 0 ? Math.round((masteredCards / totalCards) * 1000) / 10 : 0;

  const currentLimit = Math.max(1, options?.currentNewLimit ?? 15);
  const projectedTotalDays =
    remainingNewCards > 0
      ? Math.ceil(remainingNewCards / currentLimit) + EXAM_MASTERY_BUFFER_DAYS
      : learningCards > 0
        ? EXAM_MASTERY_BUFFER_DAYS
        : 0;

  if (!examDate) {
    return {
      examDate: null,
      scope,
      todayDate,
      daysRemaining: null,
      effectiveNewCardDays: 0,
      bufferDays: EXAM_MASTERY_BUFFER_DAYS,
      totalCards,
      masteredCards,
      learningCards,
      remainingNewCards,
      masteredPct,
      recommendedNewPerDay: null,
      suggestedPresetLimit: null,
      paceStatus: 'unset',
      projectedTotalDays
    };
  }

  const daysRemaining = diffCalendarDays(todayDate, examDate);
  const effectiveNewCardDays = Math.max(0, daysRemaining - EXAM_MASTERY_BUFFER_DAYS);

  if (daysRemaining < 0) {
    return {
      examDate,
      scope,
      todayDate,
      daysRemaining,
      effectiveNewCardDays: 0,
      bufferDays: EXAM_MASTERY_BUFFER_DAYS,
      totalCards,
      masteredCards,
      learningCards,
      remainingNewCards,
      masteredPct,
      recommendedNewPerDay: null,
      suggestedPresetLimit: null,
      paceStatus: 'exam_passed',
      projectedTotalDays
    };
  }

  if (daysRemaining === 0) {
    return {
      examDate,
      scope,
      todayDate,
      daysRemaining: 0,
      effectiveNewCardDays: 0,
      bufferDays: EXAM_MASTERY_BUFFER_DAYS,
      totalCards,
      masteredCards,
      learningCards,
      remainingNewCards,
      masteredPct,
      recommendedNewPerDay: 0,
      suggestedPresetLimit: null,
      paceStatus: 'exam_today',
      projectedTotalDays
    };
  }

  if (remainingNewCards === 0) {
    return {
      examDate,
      scope,
      todayDate,
      daysRemaining,
      effectiveNewCardDays,
      bufferDays: EXAM_MASTERY_BUFFER_DAYS,
      totalCards,
      masteredCards,
      learningCards,
      remainingNewCards: 0,
      masteredPct,
      recommendedNewPerDay: 0,
      suggestedPresetLimit: null,
      paceStatus: 'completed',
      projectedTotalDays
    };
  }

  if (effectiveNewCardDays <= 0) {
    return {
      examDate,
      scope,
      todayDate,
      daysRemaining,
      effectiveNewCardDays: 0,
      bufferDays: EXAM_MASTERY_BUFFER_DAYS,
      totalCards,
      masteredCards,
      learningCards,
      remainingNewCards,
      masteredPct,
      recommendedNewPerDay: 0,
      suggestedPresetLimit: 5,
      paceStatus: 'consolidation',
      projectedTotalDays
    };
  }

  const recommendedNewPerDay = Math.ceil(remainingNewCards / effectiveNewCardDays);
  const suggestedPresetLimit = snapToPresetNewLimit(recommendedNewPerDay);
  const paceStatus: ExamPaceStatus =
    recommendedNewPerDay <= 15
      ? 'comfortable'
      : recommendedNewPerDay <= 30
        ? 'moderate'
        : 'intense';

  return {
    examDate,
    scope,
    todayDate,
    daysRemaining,
    effectiveNewCardDays,
    bufferDays: EXAM_MASTERY_BUFFER_DAYS,
    totalCards,
    masteredCards,
    learningCards,
    remainingNewCards,
    masteredPct,
    recommendedNewPerDay,
    suggestedPresetLimit,
    paceStatus,
    projectedTotalDays
  };
}

/**
 * Compute an N-day (default 14-day) FSRS due-card workload forecast with time
 * estimates, load severity, peak day, and exam-day marker.
 */
export function computeWorkloadForecast(
  cards: EffectiveCard[],
  options?: {
    days?: number;
    now?: number;
    rolloverHour?: number;
    examDate?: string | null;
    dailyReviewLimit?: number;
  }
): WorkloadForecastSummary {
  const windowDays = Math.max(1, Math.min(30, options?.days ?? 14));
  const now = options?.now ?? Date.now();
  const rolloverHour = options?.rolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const examDate = sanitizeExamDate(options?.examDate);
  const heavyThreshold = Math.min(
    Math.max(20, options?.dailyReviewLimit ?? WORKLOAD_HEAVY_THRESHOLD),
    WORKLOAD_HEAVY_THRESHOLD
  );
  const moderateThreshold = Math.min(WORKLOAD_MODERATE_THRESHOLD, Math.floor(heavyThreshold * 0.6));

  const raw = computeFutureDueForecast(cards, windowDays, now, rolloverHour);

  let totalDue = 0;
  let overloadedDays = 0;
  let peakDay: WorkloadForecastDay | null = null;
  let examDayInWindow = false;

  const days: WorkloadForecastDay[] = raw.map((entry, idx) => {
    const estimatedMinutes =
      entry.count > 0 ? Math.max(1, Math.round((entry.count * ESTIMATED_SECONDS_PER_REVIEW) / 60)) : 0;
    const severity: WorkloadSeverity =
      entry.count >= heavyThreshold
        ? 'heavy'
        : entry.count >= moderateThreshold
          ? 'moderate'
          : 'light';
    const isExamDay = Boolean(examDate && entry.dateStr === examDate);
    if (isExamDay) examDayInWindow = true;
    if (severity === 'heavy') overloadedDays++;

    totalDue += entry.count;

    const enriched: WorkloadForecastDay = {
      ...entry,
      dayOfWeek: getWeekdayLabelVi(entry.dateStr),
      estimatedMinutes,
      severity,
      isToday: idx === 0,
      isExamDay
    };

    if (!peakDay || enriched.count > peakDay.count) {
      peakDay = enriched;
    }

    return enriched;
  });

  const todayEntry = days[0];
  return {
    days,
    windowDays,
    totalDue,
    avgPerDay: Math.round((totalDue / windowDays) * 10) / 10,
    todayCount: todayEntry?.count ?? 0,
    todayMinutes: todayEntry?.estimatedMinutes ?? 0,
    peakDay: peakDay && (peakDay as WorkloadForecastDay).count > 0 ? peakDay : null,
    overloadedDays,
    examDayInWindow
  };
}

/**
 * Identify Leech cards (`lapses >= leechThreshold`) and early-warning at-risk
 * cards so learners can run focused rescue drills before cards pile up.
 */
export function computeLeechSummary(
  cards: EffectiveCard[],
  leechThreshold: number = DEFAULT_LEECH_THRESHOLD
): LeechSummary {
  const threshold = Math.max(2, Math.floor(leechThreshold || DEFAULT_LEECH_THRESHOLD));
  const atRiskThreshold = Math.max(3, Math.ceil(threshold * 0.5));

  const activeLeeches: EffectiveCard[] = [];
  const suspendedLeeches: EffectiveCard[] = [];
  const atRiskCards: EffectiveCard[] = [];

  for (const c of cards) {
    const lapses = c.lapses ?? 0;
    if (lapses >= threshold) {
      if (c.isSuspended) {
        suspendedLeeches.push(c);
      } else {
        activeLeeches.push(c);
      }
    } else if (!c.isSuspended && lapses >= atRiskThreshold) {
      atRiskCards.push(c);
    }
  }

  const sortBySeverity = (a: EffectiveCard, b: EffectiveCard) => {
    if (b.lapses !== a.lapses) return b.lapses - a.lapses;
    if (a.interval !== b.interval) return a.interval - b.interval;
    return a.word.localeCompare(b.word);
  };

  activeLeeches.sort(sortBySeverity);
  suspendedLeeches.sort(sortBySeverity);
  atRiskCards.sort(sortBySeverity);

  return {
    threshold,
    atRiskThreshold,
    activeLeeches,
    suspendedLeeches,
    atRiskCards,
    totalLeeches: activeLeeches.length + suspendedLeeches.length
  };
}
