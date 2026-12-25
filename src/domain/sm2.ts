import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating as FSRSRating,
  State as FSRSState,
  type Card as FSRSCard,
  type Grade
} from 'ts-fsrs';
import type { CardCategory, CardState, EffectiveCard, Rating } from '../types/vocab';
import { alignNextReviewToRollover, DEFAULT_DAY_ROLLOVER_HOUR } from './date';

export const MATURE_INTERVAL_DAYS = 21;
export const DEFAULT_MAX_INTERVAL_DAYS = 365;
export const DEFAULT_DESIRED_RETENTION = 0.9;
export const DEFAULT_LEECH_THRESHOLD = 8;

const DEFAULT_LEARNING_STEPS: ReadonlyArray<`${number}m`> = ['1m', '10m'];
const DEFAULT_RELEARNING_STEPS: ReadonlyArray<`${number}m`> = ['10m'];

export interface SM2Result {
  repetitions: number;
  interval: number;
  easeFactor: number;
  nextReview: number;
  label: string;
  // Anki / FSRS v6 fields
  state: CardState;
  stepIndex: number;
  lapses: number;
  stability: number;
  difficulty: number;
  becameLeech: boolean;
}

export interface SRSOptions {
  applyRandom?: boolean;
  now?: number;
  rolloverHour?: number;
  maxIntervalDays?: number;
  desiredRetention?: number;
  leechThreshold?: number;
}

const STATE_TO_FSRS: Record<CardState, FSRSState> = {
  new: FSRSState.New,
  learning: FSRSState.Learning,
  review: FSRSState.Review,
  relearning: FSRSState.Relearning
};

const FSRS_TO_STATE: Record<FSRSState, CardState> = {
  [FSRSState.New]: 'new',
  [FSRSState.Learning]: 'learning',
  [FSRSState.Review]: 'review',
  [FSRSState.Relearning]: 'relearning'
};

export function formatIntervalDays(days: number): string {
  if (days < 1) {
    const mins = Math.max(1, Math.round(days * 24 * 60));
    if (mins < 60) return `${mins} phút`;
    const hrs = Math.round(mins / 60);
    return `${hrs} giờ`;
  }
  if (days < 30) {
    const rounded = String(Math.round(days * 10) / 10).replace(/\.0$/, '');
    return `${rounded} ngày`;
  }
  if (days < 365) {
    const months = String(Math.round((days / 30) * 10) / 10).replace(/\.0$/, '');
    return `${months} tháng`;
  }
  const years = String(Math.round((days / 365) * 10) / 10).replace(/\.0$/, '');
  return `${years} năm`;
}

export function formatDurationMs(ms: number): string {
  const safeMs = Math.max(60_000, ms);
  const mins = Math.round(safeMs / 60_000);
  if (mins < 60) return `${mins} phút`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} giờ`;
  const days = safeMs / (24 * 60 * 60 * 1000);
  return formatIntervalDays(days);
}

/**
 * Legacy helper kept for backward compatibility and existing tests.
 */
export function applyFuzzFactor(
  intervalDays: number,
  rating: Rating,
  applyRandom = true,
  rng: () => number = Math.random
): number {
  if (!applyRandom || intervalDays < 3) {
    return intervalDays;
  }
  let fuzzRatio = 0.08;
  if (intervalDays < 7) fuzzRatio = 0.25;
  else if (intervalDays < 30) fuzzRatio = 0.15;

  const minBound = Math.max(2, Math.round(intervalDays * (1 - fuzzRatio)));
  const maxBound = Math.max(minBound + 1, Math.round(intervalDays * (1 + fuzzRatio)));
  const fuzzed = minBound + Math.floor(rng() * (maxBound - minBound + 1));

  if (rating === 2) return Math.min(intervalDays, fuzzed);
  if (rating === 4) return Math.max(intervalDays, fuzzed);
  return fuzzed;
}

/**
 * Convert legacy SM-2 ease factor (1.3..3.2) to an initial FSRS difficulty (1..10).
 */
function easeFactorToDifficulty(easeFactor: number): number {
  const ef = Math.max(1.3, Math.min(3.2, Number(easeFactor || 2.5)));
  const mapped = 5 + (2.5 - ef) * 3;
  return Math.max(1, Math.min(10, Math.round(mapped * 10000) / 10000));
}

/**
 * Keep a legacy easeFactor estimate in sync for analytics / backward compatibility.
 */
function difficultyToEaseFactor(difficulty: number): number {
  const d = Math.max(1, Math.min(10, difficulty));
  const ef = 2.5 + (5 - d) / 3;
  return Math.max(1.3, Math.min(3.2, Math.round(ef * 100) / 100));
}

export type SchedulableCard = Pick<
  EffectiveCard,
  'repetitions' | 'interval' | 'easeFactor' | 'isNew'
> &
  Partial<
    Pick<
      EffectiveCard,
      'nextReview' | 'lastReviewed' | 'state' | 'stepIndex' | 'lapses' | 'stability' | 'difficulty'
    >
  >;

export function inferCardState(card: SchedulableCard): CardState {
  if (card.state) return card.state;
  if (card.isNew) return 'new';
  if (Number(card.interval || 0) >= 1) return 'review';
  if (Number(card.repetitions || 0) === 0 && Number(card.lapses || 0) > 0) return 'relearning';
  return 'learning';
}

function toFSRSCard(card: SchedulableCard, now: number): FSRSCard {
  const state = inferCardState(card);
  if (state === 'new' || card.isNew) {
    return createEmptyCard(new Date(now));
  }

  const intervalDays = Math.max(0, Number(card.interval || 0));
  const hasFsrsMemory =
    typeof card.stability === 'number' &&
    Number.isFinite(card.stability) &&
    card.stability > 0 &&
    typeof card.difficulty === 'number' &&
    Number.isFinite(card.difficulty) &&
    card.difficulty > 0;

  const stability = hasFsrsMemory
    ? (card.stability as number)
    : Math.max(0.5, intervalDays >= 1 ? intervalDays : 1);
  const difficulty = hasFsrsMemory
    ? (card.difficulty as number)
    : easeFactorToDifficulty(card.easeFactor);

  const lastReviewMs =
    typeof card.lastReviewed === 'number' && Number.isFinite(card.lastReviewed) && card.lastReviewed > 0
      ? card.lastReviewed
      : now - Math.max(1, intervalDays) * 24 * 60 * 60 * 1000;

  const dueMs =
    typeof card.nextReview === 'number' && Number.isFinite(card.nextReview) && card.nextReview > 0
      ? card.nextReview
      : now;

  return {
    due: new Date(dueMs),
    stability,
    difficulty,
    scheduled_days: Math.round(intervalDays),
    reps: Math.max(0, Number(card.repetitions || 0)),
    lapses: Math.max(0, Number(card.lapses || 0)),
    learning_steps: Math.max(0, Number(card.stepIndex || 0)),
    state: STATE_TO_FSRS[state],
    last_review: new Date(lastReviewMs)
  };
}

function createScheduler(options: SRSOptions = {}) {
  const desiredRetention = Math.max(
    0.7,
    Math.min(0.97, options.desiredRetention ?? DEFAULT_DESIRED_RETENTION)
  );
  const maxInterval = Math.max(30, Math.round(options.maxIntervalDays ?? DEFAULT_MAX_INTERVAL_DAYS));
  const enableFuzz = options.applyRandom ?? true;

  return fsrs(
    generatorParameters({
      request_retention: desiredRetention,
      maximum_interval: maxInterval,
      enable_fuzz: enableFuzz,
      enable_short_term: true,
      learning_steps: [...DEFAULT_LEARNING_STEPS],
      relearning_steps: [...DEFAULT_RELEARNING_STEPS]
    })
  );
}

/**
 * Schedule a card review using FSRS v6 (via ts-fsrs) with Anki-compatible
 * learning/relearning steps and 04:00 AM local day rollover for day-based intervals.
 */
export function scheduleCardFSRS(
  card: SchedulableCard,
  rating: Rating,
  options: SRSOptions = {}
): SM2Result {
  const now = options.now ?? Date.now();
  const rolloverHour = options.rolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const leechThreshold = options.leechThreshold ?? DEFAULT_LEECH_THRESHOLD;
  const prevLapses = Math.max(0, Number(card.lapses || 0));

  const scheduler = createScheduler(options);
  const fsrsCard = toFSRSCard(card, now);
  const grade = rating as unknown as Grade;
  const result = scheduler.next(fsrsCard, new Date(now), grade);
  const nextCard = result.card;

  const nextState = FSRS_TO_STATE[nextCard.state] ?? 'review';
  const isDayInterval = nextState === 'review' || nextCard.scheduled_days >= 1;
  const dueMs = nextCard.due.getTime();
  const rawDurationMs = Math.max(60_000, dueMs - now);

  const interval = isDayInterval
    ? Math.max(1, nextCard.scheduled_days || Math.round(rawDurationMs / (24 * 60 * 60 * 1000)))
    : Math.max(0, rawDurationMs / (24 * 60 * 60 * 1000));

  const nextReview = isDayInterval
    ? alignNextReviewToRollover(now, interval, rolloverHour)
    : dueMs;

  const label = isDayInterval ? formatIntervalDays(interval) : formatDurationMs(rawDurationMs);
  const becameLeech =
    rating === 1 && nextCard.lapses > prevLapses && nextCard.lapses >= leechThreshold && prevLapses < leechThreshold;

  return {
    repetitions: nextCard.reps,
    interval,
    easeFactor: difficultyToEaseFactor(nextCard.difficulty),
    nextReview,
    label,
    state: nextState,
    stepIndex: nextCard.learning_steps,
    lapses: nextCard.lapses,
    stability: Math.round(nextCard.stability * 10000) / 10000,
    difficulty: Math.round(nextCard.difficulty * 10000) / 10000,
    becameLeech
  };
}

/**
 * Preview next intervals for all 4 rating buttons without fuzz.
 */
export function previewAllRatings(
  card: SchedulableCard,
  options: Omit<SRSOptions, 'applyRandom'> = {}
): Record<Rating, string> {
  const now = options.now ?? Date.now();
  const rolloverHour = options.rolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const scheduler = createScheduler({ ...options, applyRandom: false });
  const fsrsCard = toFSRSCard(card, now);
  const repeated = scheduler.repeat(fsrsCard, new Date(now));

  const makeLabel = (r: Grade): string => {
    const nextCard = repeated[r].card;
    const nextState = FSRS_TO_STATE[nextCard.state] ?? 'review';
    const isDayInterval = nextState === 'review' || nextCard.scheduled_days >= 1;
    if (isDayInterval) {
      const days = Math.max(1, nextCard.scheduled_days || 1);
      // Ensure label reflects actual day count
      return formatIntervalDays(days);
    }
    const rawDurationMs = Math.max(60_000, nextCard.due.getTime() - now);
    void rolloverHour;
    return formatDurationMs(rawDurationMs);
  };

  return {
    1: makeLabel(FSRSRating.Again),
    2: makeLabel(FSRSRating.Hard),
    3: makeLabel(FSRSRating.Good),
    4: makeLabel(FSRSRating.Easy)
  };
}

/**
 * Backward-compatible entry point delegating directly to FSRS v6.
 */
export function calculateSM2(
  card: SchedulableCard,
  rating: Rating,
  applyRandom = true,
  now: number = Date.now(),
  _rng: () => number = Math.random
): SM2Result {
  return scheduleCardFSRS(card, rating, { applyRandom, now });
}

export function isLeechCard(
  card: Pick<EffectiveCard, 'lapses'>,
  threshold: number = DEFAULT_LEECH_THRESHOLD
): boolean {
  return Number(card.lapses || 0) >= Math.max(2, threshold);
}

export function getCardCategory(
  card: Pick<EffectiveCard, 'isNew' | 'interval'> & Partial<Pick<EffectiveCard, 'state'>>
): CardCategory {
  if (card.isNew || card.state === 'new') return 'unlearned';
  if (card.interval >= MATURE_INTERVAL_DAYS) return 'mastered';
  return 'learning';
}
