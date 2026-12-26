import { inferDeck, matchesUnitFilter } from './deckHelpers';
import { buildClozeSentence } from './studyModes';
import type { DeckId, EffectiveCard } from '../types/vocab';

export type ParaphraseDirection = 'context_to_paraphrase' | 'paraphrase_to_word';
export type ParaphraseScope = 'current_deck' | 'all_ielts';

export interface ParaphraseOption {
  id: string;
  text: string;
  isCorrect: boolean;
  sourceCardId: string;
  sourceWord: string;
  sourceMeaning: string;
}

export interface ParaphraseContextHighlight {
  before: string;
  matchedText: string;
  after: string;
}

export interface ParaphraseQuestion {
  id: string;
  card: EffectiveCard;
  direction: ParaphraseDirection;
  promptText: string;
  contextHighlight: ParaphraseContextHighlight | null;
  correctAnswer: string;
  options: ParaphraseOption[];
}

export function normalizePhrase(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

export function normalizePosGroup(pos: string): string {
  const p = String(pos || '').toLowerCase().trim();
  if (p.includes('verb')) return 'verb';
  if (p.includes('noun')) return 'noun';
  if (p.includes('adj')) return 'adj';
  if (p.includes('adv')) return 'adv';
  return 'phrase';
}

export function getCleanSynonyms(card: EffectiveCard): string[] {
  if (!Array.isArray(card.synonyms) || card.synonyms.length === 0) return [];
  const wordNorm = normalizePhrase(card.word);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of card.synonyms) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    const norm = normalizePhrase(clean);
    if (!norm || norm === wordNorm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(clean);
  }
  return out;
}

export function getParaphraseEligibleCards(cards: EffectiveCard[]): EffectiveCard[] {
  return cards.filter((c) => !c.isSuspended && getCleanSynonyms(c).length > 0);
}

export function countEligibleInScope(
  cards: EffectiveCard[],
  deckFilter: DeckId,
  unitFilter: string
): number {
  return getParaphraseEligibleCards(cards).filter(
    (c) => inferDeck(c) === deckFilter && matchesUnitFilter(c, unitFilter)
  ).length;
}

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildForbiddenSet(card: EffectiveCard): Set<string> {
  const set = new Set<string>();
  const wNorm = normalizePhrase(card.word);
  if (wNorm) set.add(wNorm);
  for (const s of getCleanSynonyms(card)) {
    const sNorm = normalizePhrase(s);
    if (sNorm) set.add(sNorm);
  }
  return set;
}

function cardsCollideSemantically(targetForbidden: Set<string>, candidate: EffectiveCard): boolean {
  const candWord = normalizePhrase(candidate.word);
  if (candWord && targetForbidden.has(candWord)) return true;
  for (const s of getCleanSynonyms(candidate)) {
    if (targetForbidden.has(normalizePhrase(s))) return true;
  }
  return false;
}

function pickDistractors(
  target: EffectiveCard,
  distractorPool: EffectiveCard[],
  direction: ParaphraseDirection,
  correctNorm: string,
  rng: () => number
): ParaphraseOption[] {
  const forbidden = buildForbiddenSet(target);
  const targetPos = normalizePosGroup(target.pos);
  const targetTag = normalizePhrase(target.tag);

  // Partition non-colliding candidates into 4 plausibility tiers
  const tier1: EffectiveCard[] = []; // same POS + same topic
  const tier2: EffectiveCard[] = []; // same POS
  const tier3: EffectiveCard[] = []; // same topic
  const tier4: EffectiveCard[] = []; // fallback

  for (const cand of distractorPool) {
    if (cand.id === target.id) continue;
    if (cardsCollideSemantically(forbidden, cand)) continue;

    const samePos = normalizePosGroup(cand.pos) === targetPos;
    const sameTag = Boolean(targetTag) && normalizePhrase(cand.tag) === targetTag;

    if (samePos && sameTag) tier1.push(cand);
    else if (samePos) tier2.push(cand);
    else if (sameTag) tier3.push(cand);
    else tier4.push(cand);
  }

  const orderedCandidates = [
    ...shuffleWithRng(tier1, rng),
    ...shuffleWithRng(tier2, rng),
    ...shuffleWithRng(tier3, rng),
    ...shuffleWithRng(tier4, rng)
  ];

  const usedTexts = new Set<string>([correctNorm, ...forbidden]);
  const distractors: ParaphraseOption[] = [];

  for (const cand of orderedCandidates) {
    if (distractors.length >= 3) break;

    let optionText = '';
    if (direction === 'context_to_paraphrase') {
      const syns = shuffleWithRng(getCleanSynonyms(cand), rng);
      const valid = syns.find((s) => !usedTexts.has(normalizePhrase(s)));
      if (!valid) continue;
      optionText = valid;
    } else {
      const w = cand.word.trim();
      if (!w || usedTexts.has(normalizePhrase(w))) continue;
      optionText = w;
    }

    const optNorm = normalizePhrase(optionText);
    usedTexts.add(optNorm);
    distractors.push({
      id: `opt:${cand.id}:${distractors.length}`,
      text: optionText,
      isCorrect: false,
      sourceCardId: cand.id,
      sourceWord: cand.word,
      sourceMeaning: cand.meaning
    });
  }

  return distractors;
}

export function buildParaphraseQuestion(
  target: EffectiveCard,
  distractorPool: EffectiveCard[],
  direction: ParaphraseDirection,
  rng: () => number = Math.random
): ParaphraseQuestion | null {
  const syns = getCleanSynonyms(target);
  if (syns.length === 0) return null;

  const chosenSyn = syns[Math.floor(rng() * syns.length)] || syns[0];
  const correctAnswer =
    direction === 'context_to_paraphrase' ? chosenSyn : target.word.trim();
  const promptText =
    direction === 'context_to_paraphrase' ? target.word.trim() : chosenSyn;

  const correctNorm = normalizePhrase(correctAnswer);
  if (!correctNorm) return null;

  const distractors = pickDistractors(target, distractorPool, direction, correctNorm, rng);
  if (distractors.length < 3) return null;

  const correctOption: ParaphraseOption = {
    id: `opt:${target.id}:correct`,
    text: correctAnswer,
    isCorrect: true,
    sourceCardId: target.id,
    sourceWord: target.word,
    sourceMeaning: target.meaning
  };

  const options = shuffleWithRng([correctOption, ...distractors], rng);

  const cloze =
    direction === 'context_to_paraphrase' && target.exampleEn
      ? buildClozeSentence(target.word, target.exampleEn)
      : null;

  return {
    id: `pm:${target.id}:${direction}:${Math.floor(rng() * 1e6)}`,
    card: target,
    direction,
    promptText,
    contextHighlight: cloze
      ? {
          before: cloze.before,
          matchedText: cloze.matchedText,
          after: cloze.after
        }
      : null,
    correctAnswer,
    options
  };
}

export interface BuildParaphraseSessionOptions {
  allCards: EffectiveCard[];
  deckFilter: DeckId;
  unitFilter: string;
  scope: ParaphraseScope;
  count?: number;
  rng?: () => number;
}

export function buildParaphraseSession(options: BuildParaphraseSessionOptions): {
  questions: ParaphraseQuestion[];
  effectiveScope: ParaphraseScope;
  totalEligibleInScope: number;
} {
  const {
    allCards,
    deckFilter,
    unitFilter,
    scope,
    count = 10,
    rng = Math.random
  } = options;

  const allEligible = getParaphraseEligibleCards(allCards);
  const scopedEligible = allEligible.filter(
    (c) => inferDeck(c) === deckFilter && matchesUnitFilter(c, unitFilter)
  );

  const effectiveScope: ParaphraseScope =
    scope === 'current_deck' && scopedEligible.length > 0 ? 'current_deck' : 'all_ielts';

  const sourcePool = effectiveScope === 'current_deck' ? scopedEligible : allEligible;
  if (sourcePool.length === 0) {
    return { questions: [], effectiveScope, totalEligibleInScope: 0 };
  }

  // Prioritize active learning/review cards while keeping variety via shuffle
  const activeCards = shuffleWithRng(
    sourcePool.filter((c) => !c.isNew),
    rng
  );
  const newCards = shuffleWithRng(
    sourcePool.filter((c) => c.isNew),
    rng
  );
  const ordered = [...activeCards, ...newCards];

  const questions: ParaphraseQuestion[] = [];
  for (const card of ordered) {
    if (questions.length >= count) break;
    // 70% context_to_paraphrase, 30% paraphrase_to_word
    const direction: ParaphraseDirection =
      questions.length % 10 === 2 || questions.length % 10 === 6 || questions.length % 10 === 9
        ? 'paraphrase_to_word'
        : 'context_to_paraphrase';

    const q = buildParaphraseQuestion(card, allEligible, direction, rng);
    if (q) questions.push(q);
  }

  return {
    questions,
    effectiveScope,
    totalEligibleInScope: sourcePool.length
  };
}

export function buildRetrySession(
  missedCards: EffectiveCard[],
  allCards: EffectiveCard[],
  rng: () => number = Math.random
): ParaphraseQuestion[] {
  const allEligible = getParaphraseEligibleCards(allCards);
  const uniqueMissed = Array.from(new Map(missedCards.map((c) => [c.id, c])).values());
  const questions: ParaphraseQuestion[] = [];

  for (const card of shuffleWithRng(uniqueMissed, rng)) {
    const q = buildParaphraseQuestion(card, allEligible, 'context_to_paraphrase', rng);
    if (q) questions.push(q);
  }

  return questions;
}
