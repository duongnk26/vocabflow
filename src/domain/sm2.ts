import type { CardCategory, EffectiveCard, Rating } from '../types/vocab';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SM2Result {
  repetitions: number;
  interval: number;
  easeFactor: number;
  nextReview: number;
  label: string;
}

export function formatIntervalDays(days: number): string {
  if (days < 1) {
    const mins = Math.max(1, Math.round(days * 24 * 60));
    if (mins < 60) return `${mins} phút`;
    const hrs = Math.round(mins / 60);
    return `${hrs} giờ`;
  }
  if (days < 30) {
    return `${Math.round(days * 10) / 10} ngày`.replace(/\.0$/, '');
  }
  const months = Math.round((days / 30) * 10) / 10;
  return `${String(months).replace(/\.0$/, '')} tháng`;
}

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

export function calculateSM2(
  card: Pick<EffectiveCard, 'repetitions' | 'interval' | 'easeFactor' | 'isNew'>,
  rating: Rating,
  applyRandom = true,
  now: number = Date.now(),
  rng: () => number = Math.random
): SM2Result {
  let repetitions = Number(card.repetitions || 0);
  let interval = Number(card.interval || 0);
  let easeFactor = Math.max(1.3, Number(card.easeFactor || 2.5));

  if (rating === 1) {
    repetitions = 0;
    interval = 0;
    easeFactor = Math.max(1.3, easeFactor - 0.2);
    return {
      repetitions,
      interval,
      easeFactor,
      nextReview: now + 60 * 1000,
      label: '1 phút'
    };
  }

  if (rating === 2) {
    easeFactor = Math.max(1.3, easeFactor - 0.15);
    if (card.isNew || repetitions === 0) {
      repetitions = 1;
      interval = 0.5;
    } else {
      interval = Math.max(1, applyFuzzFactor(interval * 1.2, 2, applyRandom, rng));
    }
  } else if (rating === 3) {
    if (card.isNew || repetitions === 0) {
      repetitions = 1;
      interval = 1;
    } else if (repetitions === 1) {
      repetitions = 2;
      interval = 6;
    } else {
      repetitions += 1;
      interval = applyFuzzFactor(interval * easeFactor, 3, applyRandom, rng);
    }
  } else if (rating === 4) {
    easeFactor = Math.min(3.2, easeFactor + 0.15);
    if (card.isNew || repetitions === 0) {
      repetitions = 2;
      interval = 4;
    } else {
      repetitions += 1;
      const baseEasy = Math.max(4, (interval || 1) * easeFactor * 1.3);
      interval = applyFuzzFactor(baseEasy, 4, applyRandom, rng);
    }
  }

  return {
    repetitions,
    interval,
    easeFactor,
    nextReview: now + interval * DAY_MS,
    label: formatIntervalDays(interval)
  };
}

export function getCardCategory(card: Pick<EffectiveCard, 'isNew' | 'interval'>): CardCategory {
  if (card.isNew) return 'unlearned';
  if (card.interval >= 14) return 'mastered';
  return 'learning';
}
