import { inferDeck, matchesUnitFilter } from './deckHelpers';
import type { ReadingHistoryMap } from './readingProgress';
import { buildClozeSentence } from './studyModes';
import type { DeckId, EffectiveCard } from '../types/vocab';

export type ParaphraseDirection = 'context_to_paraphrase' | 'paraphrase_to_word';
export type ParaphraseScope = 'current_deck' | 'all_ielts';
export type ParaphraseBandFilter = 'all' | '4.5-5.0' | '5.5' | '6.0' | '6.5';
export type ParaphraseTopicFilter = 'all' | string;

const CONTENT_STOPWORDS = new Set<string>([
  'with',
  'from',
  'that',
  'this',
  'into',
  'over',
  'more',
  'most',
  'some',
  'such',
  'make',
  'take',
  'have',
  'been',
  'also',
  'than',
  'then',
  'very',
  'when',
  'what',
  'ones',
  'your',
  'they',
  'them',
  'will'
]);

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

export function matchesParaphraseBand(
  card: EffectiveCard,
  bandFilter: ParaphraseBandFilter
): boolean {
  if (bandFilter === 'all') return true;
  if (bandFilter === '4.5-5.0') {
    return card.bandTarget === '4.5' || card.bandTarget === '5.0';
  }
  return card.bandTarget === bandFilter;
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

const TRAILING_PREP_RE =
  /\b(of|to|with|for|in|on|at|from|by|into|about|over|upon|against|between|through|under|towards?)$/;

function stemToken(tok: string): string {
  const t = tok.replace(/[^a-z]/g, '');
  if (t.endsWith('ies') && t.length > 4) return `${t.slice(0, -3)}y`;
  if (
    t.endsWith('es') &&
    t.length > 4 &&
    !t.endsWith('tes') &&
    !t.endsWith('res') &&
    !t.endsWith('nes') &&
    !t.endsWith('les') &&
    !t.endsWith('ces') &&
    !t.endsWith('ges') &&
    !t.endsWith('ves')
  ) {
    return t.slice(0, -2);
  }
  if (t.endsWith('s') && t.length > 4 && !t.endsWith('ss') && !t.endsWith('us') && !t.endsWith('is')) {
    return t.slice(0, -1);
  }
  if (t.endsWith('ing') && t.length > 5) return t.slice(0, -3);
  if (t.endsWith('ed') && t.length > 4) return t.slice(0, -2);
  return t;
}

export function endsWithTrailingPreposition(phrase: string): boolean {
  return TRAILING_PREP_RE.test(normalizePhrase(phrase));
}

function getContentTokens(phrase: string): string[] {
  return normalizePhrase(phrase)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 4 && !CONTENT_STOPWORDS.has(tok))
    .map(stemToken);
}

export function sharesContentToken(a: string, b: string): boolean {
  const aTokens = new Set(getContentTokens(a));
  if (aTokens.size === 0) return false;
  return getContentTokens(b).some((tok) => aTokens.has(tok));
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

function buildTwoHopForbiddenTerms(
  target: EffectiveCard,
  pool: EffectiveCard[]
): Set<string> {
  const oneHop = buildForbiddenSet(target);
  const twoHop = new Set<string>(oneHop);
  for (const cand of pool) {
    if (cand.id === target.id) continue;
    if (!cardsCollideSemantically(oneHop, cand)) continue;
    const candWord = normalizePhrase(cand.word);
    if (candWord) twoHop.add(candWord);
    for (const s of getCleanSynonyms(cand)) {
      const sNorm = normalizePhrase(s);
      if (sNorm) twoHop.add(sNorm);
    }
  }
  return twoHop;
}

function cardsCollideSemantically(targetForbidden: Set<string>, candidate: EffectiveCard): boolean {
  const candWord = normalizePhrase(candidate.word);
  if (candWord && targetForbidden.has(candWord)) return true;
  for (const s of getCleanSynonyms(candidate)) {
    if (targetForbidden.has(normalizePhrase(s))) return true;
  }
  return false;
}

function selectDistractorsWithForbidden(
  target: EffectiveCard,
  distractorPool: EffectiveCard[],
  direction: ParaphraseDirection,
  correctAnswer: string,
  correctNorm: string,
  surroundingContext: string,
  forbidden: Set<string>,
  rng: () => number
): ParaphraseOption[] {
  const targetPos = normalizePosGroup(target.pos);
  const targetTag = normalizePhrase(target.tag);
  const expectedTrailingPrep = endsWithTrailingPreposition(correctAnswer);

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
  const usedCardIds = new Set<string>();
  const distractors: ParaphraseOption[] = [];

  const getOptionCandidates = (cand: EffectiveCard): string[] => {
    if (direction === 'context_to_paraphrase') {
      return shuffleWithRng(getCleanSynonyms(cand), rng);
    }
    const w = cand.word.trim();
    return w ? [w] : [];
  };

  // Pass 1 (strict): avoid sharing stems with correctAnswer or surroundingContext, match trailing prep
  for (const cand of orderedCandidates) {
    if (distractors.length >= 3) break;

    const valid = getOptionCandidates(cand).find((opt) => {
      if (usedTexts.has(normalizePhrase(opt))) return false;
      if (sharesContentToken(opt, correctAnswer)) return false;
      if (
        direction === 'context_to_paraphrase' &&
        surroundingContext &&
        sharesContentToken(opt, surroundingContext)
      ) {
        return false;
      }
      if (endsWithTrailingPreposition(opt) !== expectedTrailingPrep) return false;
      return true;
    });
    if (!valid) continue;

    usedTexts.add(normalizePhrase(valid));
    usedCardIds.add(cand.id);
    distractors.push({
      id: `opt:${cand.id}:${distractors.length}`,
      text: valid,
      isCorrect: false,
      sourceCardId: cand.id,
      sourceWord: cand.word,
      sourceMeaning: cand.meaning
    });
  }

  // Pass 2 (relaxed fallback for tiny synthetic pools): prefer options without answer stem overlap
  if (distractors.length < 3) {
    for (const avoidAnswerStem of [true, false]) {
      if (distractors.length >= 3) break;
      for (const cand of orderedCandidates) {
        if (distractors.length >= 3) break;
        if (usedCardIds.has(cand.id)) continue;

        const valid = getOptionCandidates(cand).find((opt) => {
          if (usedTexts.has(normalizePhrase(opt))) return false;
          if (avoidAnswerStem && sharesContentToken(opt, correctAnswer)) return false;
          return true;
        });
        if (!valid) continue;

        usedTexts.add(normalizePhrase(valid));
        usedCardIds.add(cand.id);
        distractors.push({
          id: `opt:${cand.id}:${distractors.length}`,
          text: valid,
          isCorrect: false,
          sourceCardId: cand.id,
          sourceWord: cand.word,
          sourceMeaning: cand.meaning
        });
      }
    }
  }

  return distractors;
}

function pickDistractors(
  target: EffectiveCard,
  distractorPool: EffectiveCard[],
  direction: ParaphraseDirection,
  correctAnswer: string,
  correctNorm: string,
  surroundingContext: string,
  rng: () => number
): ParaphraseOption[] {
  const twoHopForbidden = buildTwoHopForbiddenTerms(target, distractorPool);
  const strict = selectDistractorsWithForbidden(
    target,
    distractorPool,
    direction,
    correctAnswer,
    correctNorm,
    surroundingContext,
    twoHopForbidden,
    rng
  );
  if (strict.length >= 3) return strict;

  // Fallback for tiny synthetic pools: relax to direct 1-hop exclusion
  const oneHopForbidden = buildForbiddenSet(target);
  return selectDistractorsWithForbidden(
    target,
    distractorPool,
    direction,
    correctAnswer,
    correctNorm,
    surroundingContext,
    oneHopForbidden,
    rng
  );
}

export function buildParaphraseQuestion(
  target: EffectiveCard,
  distractorPool: EffectiveCard[],
  direction: ParaphraseDirection,
  rng: () => number = Math.random
): ParaphraseQuestion | null {
  const syns = getCleanSynonyms(target);
  if (syns.length === 0) return null;

  const cloze = target.exampleEn ? buildClozeSentence(target.word, target.exampleEn) : null;
  const surroundingContext = cloze ? `${cloze.before} ${cloze.after}` : '';

  const nonLeakingBoth = syns.filter(
    (s) =>
      !sharesContentToken(target.word, s) &&
      (!surroundingContext || !sharesContentToken(surroundingContext, s))
  );
  const nonLeakingWord = syns.filter((s) => !sharesContentToken(target.word, s));
  const candidateSyns =
    nonLeakingBoth.length > 0
      ? nonLeakingBoth
      : nonLeakingWord.length > 0
        ? nonLeakingWord
        : syns;
  const chosenSyn = candidateSyns[Math.floor(rng() * candidateSyns.length)] || candidateSyns[0];
  const correctAnswer =
    direction === 'context_to_paraphrase' ? chosenSyn : target.word.trim();
  const promptText =
    direction === 'context_to_paraphrase' ? target.word.trim() : chosenSyn;

  const correctNorm = normalizePhrase(correctAnswer);
  if (!correctNorm) return null;

  const distractors = pickDistractors(
    target,
    distractorPool,
    direction,
    correctAnswer,
    correctNorm,
    surroundingContext,
    rng
  );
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
  bandFilter?: ParaphraseBandFilter;
  topicFilter?: ParaphraseTopicFilter;
  history?: ReadingHistoryMap;
  count?: number;
  rng?: () => number;
}

export function buildParaphraseSession(options: BuildParaphraseSessionOptions): {
  questions: ParaphraseQuestion[];
  effectiveScope: ParaphraseScope;
  totalEligibleInScope: number;
  filteredEligibleCount: number;
} {
  const {
    allCards,
    deckFilter,
    unitFilter,
    scope,
    bandFilter = 'all',
    topicFilter = 'all',
    history = {},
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
    return {
      questions: [],
      effectiveScope,
      totalEligibleInScope: 0,
      filteredEligibleCount: 0
    };
  }

  const filteredPool = sourcePool.filter((c) => {
    if (!matchesParaphraseBand(c, bandFilter)) return false;
    if (topicFilter !== 'all' && !matchesUnitFilter(c, topicFilter)) return false;
    return true;
  });

  if (filteredPool.length === 0) {
    return {
      questions: [],
      effectiveScope,
      totalEligibleInScope: sourcePool.length,
      filteredEligibleCount: 0
    };
  }

  // Smart picker priority: missed -> unseen active FSRS -> unseen new -> mastered (oldest first)
  const missed: EffectiveCard[] = [];
  const unseenActive: EffectiveCard[] = [];
  const unseenNew: EffectiveCard[] = [];
  const mastered: EffectiveCard[] = [];

  for (const card of filteredPool) {
    const entry = history[card.id];
    if (entry?.lastResult === 'wrong') {
      missed.push(card);
    } else if (!entry) {
      if (!card.isNew) unseenActive.push(card);
      else unseenNew.push(card);
    } else {
      mastered.push(card);
    }
  }

  // Shuffle mastered first to randomize ties, then sort oldest lastSeenAt first
  const sortedMastered = shuffleWithRng(mastered, rng).sort(
    (a, b) => (history[a.id]?.lastSeenAt ?? 0) - (history[b.id]?.lastSeenAt ?? 0)
  );

  const ordered = [
    ...shuffleWithRng(missed, rng),
    ...shuffleWithRng(unseenActive, rng),
    ...shuffleWithRng(unseenNew, rng),
    ...sortedMastered
  ];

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
    totalEligibleInScope: sourcePool.length,
    filteredEligibleCount: filteredPool.length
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
