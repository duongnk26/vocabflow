import type { DeckId, EffectiveCard } from '../types/vocab';

export function inferDeck(card: { deck?: string | null; tag?: string | null } | null | undefined): DeckId {
  if (card && (card.deck === 'grade11' || card.deck === 'oxford3000')) {
    return card.deck;
  }
  const tag = String(card?.tag || '').toLowerCase();
  if (tag.startsWith('unit ') || tag.includes('global success')) {
    return 'grade11';
  }
  return 'oxford3000';
}

export function matchesUnitFilter(card: { tag?: string | null }, unitId: string): boolean {
  if (!unitId || unitId === 'all') return true;
  const tag = String(card?.tag || '').toLowerCase();
  const target = String(unitId).toLowerCase();
  return tag.startsWith(target) || tag.includes(`: ${target}`);
}

export interface BuildQueueOptions {
  cards: EffectiveCard[];
  deckFilter: DeckId;
  unitFilter: string;
  dailyNewLimit: number;
  todayNewStudied: number;
  allowExtraStudy: boolean;
  now?: number;
}

export function buildStudyQueue(options: BuildQueueOptions): EffectiveCard[] {
  const {
    cards,
    deckFilter,
    unitFilter,
    dailyNewLimit,
    todayNewStudied,
    allowExtraStudy,
    now = Date.now()
  } = options;

  const deckCards = cards.filter((c) => inferDeck(c) === deckFilter);
  const filteredCards = deckCards.filter((c) => matchesUnitFilter(c, unitFilter));

  const dueReviews = filteredCards
    .filter((c) => !c.isNew && c.nextReview <= now)
    .sort((a, b) => a.nextReview - b.nextReview);

  const remainingNewQuota = Math.max(0, (dailyNewLimit || 15) - (todayNewStudied || 0));
  const newCards = filteredCards
    .filter((c) => c.isNew)
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(0, allowExtraStudy ? filteredCards.length : remainingNewQuota);

  let queue = [...dueReviews, ...newCards];

  if (queue.length === 0 && allowExtraStudy) {
    queue = filteredCards
      .filter((c) => !c.isNew)
      .sort((a, b) => a.nextReview - b.nextReview);
  }

  return queue;
}
