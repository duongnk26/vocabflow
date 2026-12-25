import { DEFAULT_DAY_ROLLOVER_HOUR, getStudyDateStr, getStudyDayStartMs } from './date';
import { inferCardState } from './sm2';
import type { EffectiveCard, ReviewLog } from '../types/vocab';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RetentionSummary {
  totalReviews: number;
  passedReviews: number;
  retentionPct: number | null;
}

export interface ForecastDay {
  dateStr: string;
  label: string;
  count: number;
}

export function computeRetention(
  logs: ReviewLog[],
  windowDays: number,
  now: number = Date.now()
): RetentionSummary {
  const cutoff = now - windowDays * DAY_MS;
  let totalReviews = 0;
  let passedReviews = 0;

  for (const log of logs) {
    if (log.reviewedAt < cutoff) continue;
    totalReviews++;
    if (log.rating >= 2) passedReviews++;
  }

  return {
    totalReviews,
    passedReviews,
    retentionPct: totalReviews > 0 ? Math.round((passedReviews / totalReviews) * 100) : null
  };
}

export function computeFutureDueForecast(
  cards: EffectiveCard[],
  days = 7,
  now: number = Date.now(),
  rolloverHour: number = DEFAULT_DAY_ROLLOVER_HOUR
): ForecastDay[] {
  const nowDate = new Date(now);
  const forecast: ForecastDay[] = [];

  for (let i = 0; i < days; i++) {
    const dateStr = getStudyDateStr(nowDate, rolloverHour, i);
    const dayStart = getStudyDayStartMs(nowDate, rolloverHour, i);
    const dayEnd = getStudyDayStartMs(nowDate, rolloverHour, i + 1);
    let count = 0;

    for (const c of cards) {
      if (c.isSuspended || c.isNew || inferCardState(c) === 'new') continue;
      if (i === 0) {
        if (c.nextReview < dayEnd) count++;
      } else {
        if (c.nextReview >= dayStart && c.nextReview < dayEnd) count++;
      }
    }

    const parts = dateStr.split('-');
    const shortLabel = i === 0 ? 'Nay' : i === 1 ? 'Mai' : `${parts[2]}/${parts[1]}`;
    forecast.push({ dateStr, label: shortLabel, count });
  }

  return forecast;
}
