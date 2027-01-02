import type { DeckSubFilter } from '../data/decks';
import { isBuiltInDeckId, isCustomDeckId } from './customDecks';
import { DEFAULT_DAY_ROLLOVER_HOUR, getStudyDateStr } from './date';
import { inferCardState } from './sm2';
import type {
  CustomDeck,
  DeckId,
  DeckLimitConfig,
  EffectiveCard,
  NewCardOrder,
  ReviewOrder,
  UserSettings
} from '../types/vocab';

export const DEFAULT_LEARN_AHEAD_MINUTES = 20;
export const DEFAULT_DAILY_REVIEW_LIMIT = 100;

const IELTS_BAND_SORT_RANK: Record<string, number> = {
  '4.5': 1,
  '5.0': 2,
  '5.5': 3,
  '6.0': 4,
  '6.5': 5
};

export function getIeltsBandRank(bandTarget?: EffectiveCard['bandTarget']): number {
  if (!bandTarget) return 6;
  return IELTS_BAND_SORT_RANK[bandTarget] ?? 6;
}

export function countCardWords(word: string): number {
  const tokens = String(word || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return Math.max(1, tokens.length);
}

/**
 * Sort unlearned (`new`) cards for the study queue:
 * - For `ielts4to6` / `ielts6to65`: lower bandTarget first (4.5 -> 5.0 -> 5.5 -> 6.0 -> 6.5),
 *   then single words before multi-word phrases (ascending word count),
 *   then stable catalog/creation order (`createdAt`).
 * - For all other decks (`oxford3000`, `grade11`, custom decks): preserve `createdAt` order.
 */
export function compareNewCards(
  a: EffectiveCard,
  b: EffectiveCard,
  deckFilter: DeckId
): number {
  if (deckFilter === 'ielts4to6' || deckFilter === 'ielts6to65') {
    const bandDiff = getIeltsBandRank(a.bandTarget) - getIeltsBandRank(b.bandTarget);
    if (bandDiff !== 0) return bandDiff;

    const wordCountDiff = countCardWords(a.word) - countCardWords(b.word);
    if (wordCountDiff !== 0) return wordCountDiff;
  }
  return a.createdAt - b.createdAt;
}

export function inferDeck(card: { deck?: string | null; tag?: string | null } | null | undefined): DeckId {
  if (card && (isBuiltInDeckId(card.deck) || isCustomDeckId(card.deck))) {
    return card.deck;
  }
  const tag = String(card?.tag || '').toLowerCase();
  if (tag.startsWith('unit ') || tag.includes('global success')) {
    return 'grade11';
  }
  if (tag.startsWith('ielts 6.5:')) {
    return 'ielts6to65';
  }
  if (tag.startsWith('ielts:') || tag.startsWith('ielts ')) {
    return 'ielts4to6';
  }
  return 'oxford3000';
}

export function extractCustomDeckTags(cards: EffectiveCard[]): DeckSubFilter[] {
  const seen = new Map<string, string>();
  for (const c of cards) {
    const raw = String(c.tag || '').trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, raw);
    }
  }
  if (seen.size < 2) return [];
  return Array.from(seen.entries()).map(([id, label]) => ({ id, label }));
}

function hasBoundaryAfter(str: string, endIndex: number): boolean {
  if (endIndex >= str.length) return true;
  return !/[a-z0-9]/i.test(str[endIndex]);
}

export function matchesUnitFilter(card: { tag?: string | null }, unitId: string): boolean {
  if (!unitId || unitId === 'all') return true;
  const tag = String(card?.tag || '').toLowerCase();
  const target = String(unitId).toLowerCase();
  if (tag.startsWith(target) && hasBoundaryAfter(tag, target.length)) {
    return true;
  }
  const needle = `: ${target}`;
  const idx = tag.indexOf(needle);
  if (idx !== -1 && hasBoundaryAfter(tag, idx + needle.length)) {
    return true;
  }
  return false;
}

export function getDeckLimits(
  settings: UserSettings,
  deck: DeckId,
  customDecks?: ReadonlyArray<CustomDeck>
): DeckLimitConfig {
  if (isCustomDeckId(deck) && customDecks) {
    const found = customDecks.find((d) => d.id === deck && !d.isDeleted);
    if (found) {
      return {
        dailyNewLimit: Math.max(0, Number(found.dailyNewLimit ?? settings.dailyNewLimit ?? 15)),
        dailyReviewLimit: Math.max(0, Number(found.dailyReviewLimit ?? DEFAULT_DAILY_REVIEW_LIMIT))
      };
    }
  }
  const custom = settings.deckLimits?.[deck];
  return {
    dailyNewLimit: Math.max(0, Number(custom?.dailyNewLimit ?? settings.dailyNewLimit ?? 15)),
    dailyReviewLimit: Math.max(0, Number(custom?.dailyReviewLimit ?? DEFAULT_DAILY_REVIEW_LIMIT))
  };
}

export function isCardActiveOnStudyDay(card: EffectiveCard, todayStudyDate: string): boolean {
  if (card.isSuspended) return false;
  if (card.buriedUntil && card.buriedUntil >= todayStudyDate) return false;
  return true;
}

export function isIntradayLearningCard(card: EffectiveCard): boolean {
  const state = inferCardState(card);
  return state === 'learning' || state === 'relearning';
}

export function isDueReviewCard(card: EffectiveCard, now: number): boolean {
  const state = inferCardState(card);
  return state === 'review' && !card.isNew && card.nextReview <= now;
}

export interface DeckDueCounts {
  total: number;
  dueLearning: number;
  dueReview: number;
  dueTotal: number;
  newCount: number;
  suspendedCount: number;
}

/**
 * Unified Anki-style counter separating actual due cards (learning + review) from unlearned new cards.
 */
export function computeDeckDueCounts(
  cards: EffectiveCard[],
  now: number = Date.now(),
  rolloverHour: number = DEFAULT_DAY_ROLLOVER_HOUR
): DeckDueCounts {
  const todayStudyDate = getStudyDateStr(new Date(now), rolloverHour);
  let dueLearning = 0;
  let dueReview = 0;
  let newCount = 0;
  let suspendedCount = 0;

  for (const c of cards) {
    if (c.isSuspended) {
      suspendedCount++;
      continue;
    }
    if (c.buriedUntil && c.buriedUntil >= todayStudyDate) continue;

    const state = inferCardState(c);
    if (state === 'new' || c.isNew) {
      newCount++;
    } else if (state === 'learning' || state === 'relearning') {
      if (c.nextReview <= now) dueLearning++;
    } else if (c.nextReview <= now) {
      dueReview++;
    }
  }

  return {
    total: cards.length,
    dueLearning,
    dueReview,
    dueTotal: dueLearning + dueReview,
    newCount,
    suspendedCount
  };
}

export interface BuildQueueOptions {
  cards: EffectiveCard[];
  deckFilter: DeckId;
  unitFilter: string;
  dailyNewLimit: number;
  dailyReviewLimit?: number;
  todayNewStudied: number;
  todayReviewedCount?: number;
  extraNewCount?: number;
  learnAheadMinutes?: number;
  newCardOrder?: NewCardOrder;
  reviewOrder?: ReviewOrder;
  rolloverHour?: number;
  now?: number;
}

/**
 * Build an Anki-style study queue:
 * 1. Due intraday Learning / Relearning cards (highest priority, never capped by dailyReviewLimit)
 * 2. Due Review cards (capped by dailyReviewLimit)
 * 3. New cards (capped by dailyNewLimit + extraNewCount)
 * 4. If queue is empty, pull Learning / Relearning cards due within `learnAheadMinutes`
 */
export function buildStudyQueue(options: BuildQueueOptions): {
  queue: EffectiveCard[];
  nextLearningDueAt: number | null;
  dueLearningCount: number;
  dueReviewCount: number;
  newInQueueCount: number;
} {
  const {
    cards,
    deckFilter,
    unitFilter,
    dailyNewLimit,
    dailyReviewLimit = DEFAULT_DAILY_REVIEW_LIMIT,
    todayNewStudied,
    todayReviewedCount = 0,
    extraNewCount = 0,
    learnAheadMinutes = DEFAULT_LEARN_AHEAD_MINUTES,
    newCardOrder = 'reviews_first',
    reviewOrder = 'due_asc',
    rolloverHour = DEFAULT_DAY_ROLLOVER_HOUR,
    now = Date.now()
  } = options;

  const todayStudyDate = getStudyDateStr(new Date(now), rolloverHour);

  const scoped = cards.filter(
    (c) =>
      inferDeck(c) === deckFilter &&
      matchesUnitFilter(c, unitFilter) &&
      isCardActiveOnStudyDay(c, todayStudyDate)
  );

  // 1. Intraday learning / relearning
  const allLearning = scoped
    .filter((c) => !c.isNew && isIntradayLearningCard(c))
    .sort((a, b) => a.nextReview - b.nextReview);

  const dueLearning = allLearning.filter((c) => c.nextReview <= now);
  const futureLearning = allLearning.filter((c) => c.nextReview > now);
  const nextLearningDueAt = futureLearning.length > 0 ? futureLearning[0].nextReview : null;

  // 2. Due Review cards (capped by dailyReviewLimit)
  const remainingReviewQuota = Math.max(0, dailyReviewLimit - todayReviewedCount);
  const dueReviewsAll = scoped.filter((c) => isDueReviewCard(c, now));
  const sortedReviews = [...dueReviewsAll].sort((a, b) => {
    if (reviewOrder === 'interval_asc') {
      if (a.interval !== b.interval) return a.interval - b.interval;
    }
    return a.nextReview - b.nextReview;
  });
  const dueReviews = sortedReviews.slice(0, remainingReviewQuota);

  // 3. New cards (capped by dailyNewLimit + extraNewCount)
  const remainingNewQuota = Math.max(0, dailyNewLimit - todayNewStudied) + Math.max(0, extraNewCount);
  const newCards = scoped
    .filter((c) => c.isNew || inferCardState(c) === 'new')
    .sort((a, b) => compareNewCards(a, b, deckFilter))
    .slice(0, remainingNewQuota);

  // Combine reviews & new cards according to newCardOrder preference
  let mainCards: EffectiveCard[];
  if (newCardOrder === 'new_first') {
    mainCards = [...newCards, ...dueReviews];
  } else if (newCardOrder === 'mix' && newCards.length > 0 && dueReviews.length > 0) {
    mainCards = [];
    const ratio = Math.max(1, Math.round(dueReviews.length / newCards.length));
    let rIdx = 0;
    let nIdx = 0;
    while (rIdx < dueReviews.length || nIdx < newCards.length) {
      for (let k = 0; k < ratio && rIdx < dueReviews.length; k++) {
        mainCards.push(dueReviews[rIdx++]);
      }
      if (nIdx < newCards.length) {
        mainCards.push(newCards[nIdx++]);
      }
    }
  } else {
    mainCards = [...dueReviews, ...newCards];
  }

  let queue: EffectiveCard[] = [...dueLearning, ...mainCards];

  // 4. Learn Ahead: if queue is empty, pull learning cards due within learnAheadMinutes
  if (queue.length === 0 && futureLearning.length > 0 && learnAheadMinutes > 0) {
    const learnAheadCutoff = now + learnAheadMinutes * 60 * 1000;
    const aheadCards = futureLearning.filter((c) => c.nextReview <= learnAheadCutoff);
    if (aheadCards.length > 0) {
      queue = aheadCards;
    }
  }

  return {
    queue,
    nextLearningDueAt,
    dueLearningCount: dueLearning.length,
    dueReviewCount: dueReviews.length,
    newInQueueCount: newCards.length
  };
}

/**
 * Build a practice (cram) queue for reviewing ahead without mutating SRS schedules.
 */
export function buildPracticeQueue(
  cards: EffectiveCard[],
  deckFilter: DeckId,
  unitFilter: string,
  limit = 20,
  now: number = Date.now(),
  rolloverHour: number = DEFAULT_DAY_ROLLOVER_HOUR
): EffectiveCard[] {
  const todayStudyDate = getStudyDateStr(new Date(now), rolloverHour);
  return cards
    .filter(
      (c) =>
        inferDeck(c) === deckFilter &&
        matchesUnitFilter(c, unitFilter) &&
        isCardActiveOnStudyDay(c, todayStudyDate) &&
        !c.isNew
    )
    .sort((a, b) => a.nextReview - b.nextReview)
    .slice(0, limit);
}
