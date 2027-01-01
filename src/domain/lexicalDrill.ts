import { inferDeck, matchesUnitFilter } from './deckHelpers';
import { normalizePhrase, normalizePosGroup } from './paraphraseMatch';
import { buildClozeSentence } from './studyModes';
import type { DeckId, EffectiveCard } from '../types/vocab';

export type LexicalDrillMode = 'mixed' | 'collocation' | 'word_form';
export type ConcreteLexicalDrillMode = 'collocation' | 'word_form';
export type LexicalDrillScope = 'current_deck' | 'all_enriched';
export type LexicalInputMode = 'choice' | 'typing';

export interface WordFamilyEntry {
  form: string;
  pos: string | null;
}

export interface LexicalDrillOption {
  id: string;
  text: string;
  pos: string | null;
  isCorrect: boolean;
  sourceCardId?: string;
}

export interface LexicalDrillQuestion {
  id: string;
  mode: ConcreteLexicalDrillMode;
  card: EffectiveCard;
  before: string;
  after: string;
  fullText: string;
  correctAnswer: string;
  rootCue: string | null;
  hintVi: string;
  options: LexicalDrillOption[];
  familyEntries?: WordFamilyEntry[];
}

export interface LexicalDrillSession {
  questions: LexicalDrillQuestion[];
  eligibleCount: number;
  collocationEligible: number;
  wordFormEligible: number;
}

const DANGLING_WORDS = new Set<string>([
  'the',
  'a',
  'an',
  'in',
  'of',
  'to',
  'for',
  'with',
  'from',
  'on',
  'at',
  'by',
  'and',
  'or',
  'can',
  'are',
  'is',
  'was',
  'were',
  'has',
  'have',
  'had',
  'he',
  'she',
  'they',
  'we',
  'it',
  'his',
  'her',
  'their',
  'our',
  'my',
  'be',
  'been',
  'as',
  'that',
  'which',
  'who',
  'but',
  'if',
  'when',
  'while',
  'before',
  'after',
  'often',
  'much',
  'across',
  'more',
  'most',
  'very',
  'so',
  'really',
  'just',
  'only',
  'not',
  'no',
  'every',
  'some',
  'any',
  'all'
]);

const TEMPLATE_PREFIXES = [
  'help',
  'effectively',
  'promote',
  'significant',
  'improve',
  'academic',
  'environmental',
  'address',
  'major',
  'affect',
  'change',
  'highly',
  'increasingly',
  'growing',
  'need to',
  'in practice,'
] as const;

const TEMPLATE_SUFFIXES = ['factor', 'significantly'] as const;

const COMMON_PREFIX_RE = /^(?:under|over|non|mis|dis|un|in|im|il|ir|de|re|en)/i;

const TOKEN_RE = /[A-Za-z][A-Za-z'-]*/g;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function stripCommonPrefix(word: string): string {
  const lower = word.toLowerCase();
  const stripped = lower.replace(COMMON_PREFIX_RE, '');
  return stripped.length >= 3 ? stripped : lower;
}

function sharesThreeCharStem(a: string, b: string): boolean {
  const variantsA = Array.from(new Set([a.toLowerCase(), stripCommonPrefix(a)]));
  const variantsB = Array.from(new Set([b.toLowerCase(), stripCommonPrefix(b)]));

  for (const va of variantsA) {
    if (va.length < 3) continue;
    for (const vb of variantsB) {
      if (vb.length < 3) continue;
      const prefixLen = Math.min(3, va.length, vb.length);
      if (va.slice(0, prefixLen) === vb.slice(0, prefixLen)) return true;
      // Check shared 4-char substring for irregular/internal stem changes (e.g., analyze/analysis)
      const subLen = Math.min(4, va.length, vb.length);
      if (subLen >= 3) {
        for (let i = 0; i <= va.length - subLen; i++) {
          if (vb.includes(va.slice(i, i + subLen))) return true;
        }
      }
    }
  }
  return false;
}

function isTemplatedCollocation(phraseNorm: string, wordNorm: string): boolean {
  if (!wordNorm) return false;
  for (const prefix of TEMPLATE_PREFIXES) {
    if (phraseNorm === `${prefix} ${wordNorm}`) return true;
  }
  for (const suffix of TEMPLATE_SUFFIXES) {
    if (phraseNorm === `${wordNorm} ${suffix}`) return true;
  }
  return false;
}

/**
 * Filters out auto-generated template noise and clipped sentence fragments
 * from a card's collocations list.
 */
export function getCleanCollocations(card: EffectiveCard): string[] {
  if (!Array.isArray(card.collocations) || card.collocations.length === 0) return [];
  const wordNorm = normalizePhrase(card.word);
  const seen = new Set<string>();
  const out: string[] = [];

  for (const raw of card.collocations) {
    if (typeof raw !== 'string') continue;
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;

    const words = cleaned.split(/\s+/);
    if (words.length < 2 || words.length > 6) continue;

    const lowerWords = words.map((w) => w.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, ''));
    const first = lowerWords[0];
    const last = lowerWords[lowerWords.length - 1];
    if (!first || !last) continue;
    if (DANGLING_WORDS.has(first) || DANGLING_WORDS.has(last)) continue;

    const norm = cleaned.toLowerCase();
    if (isTemplatedCollocation(norm, wordNorm)) continue;
    if (seen.has(norm)) continue;

    seen.add(norm);
    out.push(cleaned);
  }

  return out;
}

/**
 * Parses a word-family entry like `"sustainable (adj)"` into `{ form, pos }`.
 */
export function parseWordFamilyEntry(raw: string): WordFamilyEntry | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;

  const match = trimmed.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (match) {
    const form = match[1].trim();
    const pos = match[2].trim().toLowerCase() || null;
    if (!form) return null;
    return { form, pos };
  }

  return { form: trimmed, pos: null };
}

/**
 * Cleans and validates a card's word family entries, filtering out bogus
 * short-stem matches such as `bee/being`, `leg/legal`, `fat/fatal`.
 */
export function getCleanWordFamily(card: EffectiveCard): WordFamilyEntry[] {
  if (!Array.isArray(card.wordFamily) || card.wordFamily.length === 0) return [];

  const cardTokens = card.word
    .toLowerCase()
    .split(/[\s/]+/)
    .map((t) => t.replace(/^[^a-z]+|[^a-z]+$/g, ''))
    .filter((t) => t.length >= 2);
  const isSingleLongWord = cardTokens.length === 1 && cardTokens[0].length >= 5;
  const maxTokenLen = cardTokens.reduce((max, t) => Math.max(max, t.length), 0);

  const seen = new Set<string>();
  const out: WordFamilyEntry[] = [];

  for (const raw of card.wordFamily) {
    const entry = parseWordFamilyEntry(raw);
    if (!entry) continue;

    const formLower = entry.form.toLowerCase();
    if (!/^[a-z]+(?:-[a-z]+)*$/i.test(entry.form)) continue;
    if (entry.form.length < 3) continue;

    // Reject bogus short-stem matches like bee/being, leg/legal, fatal/fat, mayor/may, lab/labor
    if (isSingleLongWord && entry.form.length <= 3) continue;
    if (cardTokens.length > 1 && maxTokenLen >= 5 && entry.form.length <= 3) continue;

    if (cardTokens.length > 0 && !cardTokens.some((tok) => sharesThreeCharStem(entry.form, tok))) {
      continue;
    }

    if (seen.has(formLower)) continue;
    seen.add(formLower);
    out.push(entry);
  }

  return out;
}

interface TokenSpan {
  text: string;
  start: number;
  end: number;
}

function tokenizeSpans(text: string): TokenSpan[] {
  const spans: TokenSpan[] = [];
  const re = new RegExp(TOKEN_RE.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    spans.push({
      text: m[0],
      start: m.index,
      end: m.index + m[0].length
    });
  }
  return spans;
}

function isBasicInflectionMatch(token: string, baseWord: string): boolean {
  const t = token.toLowerCase();
  const b = baseWord.toLowerCase();
  if (t === b) return true;
  if (b.length < 3) return false;
  const candidates = new Set<string>([
    `${b}s`,
    `${b}es`,
    `${b}ed`,
    `${b}d`,
    `${b}ing`,
    `${b}er`,
    `${b}ers`,
    `${b}ly`
  ]);
  if (b.endsWith('y') && b.length >= 4) {
    const stem = b.slice(0, -1);
    candidates.add(`${stem}ies`);
    candidates.add(`${stem}ied`);
  }
  if (b.endsWith('e') && b.length >= 4) {
    const stem = b.slice(0, -1);
    candidates.add(`${stem}ing`);
    candidates.add(`${stem}ed`);
    candidates.add(`${stem}er`);
    candidates.add(`${stem}ers`);
  }
  if (candidates.has(t)) return true;
  // Also allow stem-only doubling for CVC verbs like drop/dropped, curb/curbing
  if (t.startsWith(b) && t.length <= b.length + 4 && /^[a-z]+$/.test(t)) {
    const tail = t.slice(b.length);
    if (/^(s|es|ed|d|ing|er|ers|ly|n|en|al|ion|ation|tion)$/.test(tail)) return true;
    if (tail.length >= 2 && tail[0] === b[b.length - 1] && /^(ed|ing|er)$/.test(tail.slice(1))) {
      return true;
    }
  }
  return false;
}

function buildCollocationForbiddenSet(target: EffectiveCard, correctAnswer: string): Set<string> {
  const set = new Set<string>();
  set.add(normalizePhrase(correctAnswer));
  set.add(normalizePhrase(target.word));
  if (Array.isArray(target.synonyms)) {
    for (const s of target.synonyms) {
      const n = normalizePhrase(s);
      if (n) set.add(n);
    }
  }
  return set;
}

function pickCollocationDistractors(
  target: EffectiveCard,
  correctAnswer: string,
  distractorPool: EffectiveCard[],
  rng: () => number
): LexicalDrillOption[] {
  const forbidden = buildCollocationForbiddenSet(target, correctAnswer);
  const targetPos = normalizePosGroup(target.pos);
  const targetTag = normalizePhrase(target.tag);
  const correctLower = correctAnswer.toLowerCase();

  const tier1: EffectiveCard[] = []; // same POS + same topic
  const tier2: EffectiveCard[] = []; // same POS
  const tier3: EffectiveCard[] = []; // same topic
  const tier4: EffectiveCard[] = []; // fallback

  for (const cand of distractorPool) {
    if (cand.id === target.id) continue;
    const candWord = cand.word.trim();
    if (!candWord || /\s/.test(candWord)) continue; // single-word only
    if (candWord.length < 3) continue;
    const candLower = candWord.toLowerCase();
    if (forbidden.has(candLower) || candLower === correctLower) continue;
    if (
      Array.isArray(cand.synonyms) &&
      cand.synonyms.some((s) => {
        const sn = normalizePhrase(s);
        return sn === correctLower || sn === normalizePhrase(target.word);
      })
    ) {
      continue;
    }

    const samePos = normalizePosGroup(cand.pos) === targetPos;
    const sameTag = Boolean(targetTag) && normalizePhrase(cand.tag) === targetTag;
    if (samePos && sameTag) tier1.push(cand);
    else if (samePos) tier2.push(cand);
    else if (sameTag) tier3.push(cand);
    else tier4.push(cand);
  }

  const ordered = [
    ...shuffleWithRng(tier1, rng),
    ...shuffleWithRng(tier2, rng),
    ...shuffleWithRng(tier3, rng),
    ...shuffleWithRng(tier4, rng)
  ];

  const usedTexts = new Set<string>([correctLower, ...forbidden]);
  const distractors: LexicalDrillOption[] = [];

  for (const cand of ordered) {
    if (distractors.length >= 3) break;
    const text = cand.word.trim();
    const norm = text.toLowerCase();
    if (usedTexts.has(norm)) continue;
    usedTexts.add(norm);
    distractors.push({
      id: `ld:${target.id}:col:d:${cand.id}`,
      text,
      pos: cand.pos || null,
      isCorrect: false,
      sourceCardId: cand.id
    });
  }

  // Secondary fallback: extract single content words from clean collocations in the pool
  if (distractors.length < 3) {
    const extraWords: Array<{ text: string; cardId: string; pos: string | null }> = [];
    for (const cand of shuffleWithRng(distractorPool, rng)) {
      if (cand.id === target.id) continue;
      for (const col of getCleanCollocations(cand)) {
        for (const span of tokenizeSpans(col)) {
          const low = span.text.toLowerCase();
          if (low.length < 3 || DANGLING_WORDS.has(low)) continue;
          if (usedTexts.has(low)) continue;
          extraWords.push({ text: span.text.toLowerCase(), cardId: cand.id, pos: null });
        }
      }
    }
    for (const extra of shuffleWithRng(extraWords, rng)) {
      if (distractors.length >= 3) break;
      const norm = extra.text.toLowerCase();
      if (usedTexts.has(norm)) continue;
      usedTexts.add(norm);
      distractors.push({
        id: `ld:${target.id}:col:ex:${distractors.length}`,
        text: extra.text,
        pos: extra.pos,
        isCorrect: false,
        sourceCardId: extra.cardId
      });
    }
  }

  return distractors;
}

export function buildCollocationQuestion(
  target: EffectiveCard,
  distractorPool: EffectiveCard[],
  rng: () => number = Math.random
): LexicalDrillQuestion | null {
  const collocs = getCleanCollocations(target);
  if (collocs.length === 0) return null;

  const phrase = collocs[Math.floor(rng() * collocs.length)] || collocs[0];
  const spans = tokenizeSpans(phrase);
  if (spans.length < 2) return null;

  const wordTrimmed = target.word.trim();
  const isSingleWord = !/\s/.test(wordTrimmed);
  let targetSpan: TokenSpan | undefined;

  if (isSingleWord) {
    targetSpan = spans.find((s) => isBasicInflectionMatch(s.text, wordTrimmed));
  }

  if (!targetSpan) {
    targetSpan = spans.find(
      (s) => s.text.length >= 3 && !DANGLING_WORDS.has(s.text.toLowerCase())
    );
  }

  if (!targetSpan) return null;

  const before = phrase.slice(0, targetSpan.start);
  const after = phrase.slice(targetSpan.end);
  if (!before.trim() && !after.trim()) return null;

  const correctAnswer = targetSpan.text;
  const distractors = pickCollocationDistractors(target, correctAnswer, distractorPool, rng);
  if (distractors.length < 3) return null;

  const correctOption: LexicalDrillOption = {
    id: `ld:${target.id}:col:correct`,
    text: correctAnswer,
    pos: target.pos || null,
    isCorrect: true,
    sourceCardId: target.id
  };

  return {
    id: `ld:${target.id}:col:${Math.floor(rng() * 1e6)}`,
    mode: 'collocation',
    card: target,
    before,
    after,
    fullText: phrase,
    correctAnswer,
    rootCue: null,
    hintVi: target.meaning,
    options: shuffleWithRng([correctOption, ...distractors], rng)
  };
}

function findMatchingFamilyEntry(
  correctAnswer: string,
  family: WordFamilyEntry[]
): WordFamilyEntry | null {
  const lower = correctAnswer.toLowerCase();
  const exact = family.find((e) => e.form.toLowerCase() === lower);
  if (exact) return exact;

  // Match inflected forms (e.g., emission -> emissions, mitigate -> mitigated)
  const inflected = family.find((e) => isBasicInflectionMatch(lower, e.form));
  if (inflected) return inflected;

  // Fallback longest shared prefix >= 4 chars
  let best: WordFamilyEntry | null = null;
  let bestScore = 0;
  for (const e of family) {
    const ef = e.form.toLowerCase();
    let i = 0;
    while (i < ef.length && i < lower.length && ef[i] === lower[i]) i++;
    if (i >= 4 && i > bestScore) {
      bestScore = i;
      best = e;
    }
  }
  return best;
}

function pickRootCue(correctAnswer: string, family: WordFamilyEntry[]): string | null {
  const lower = correctAnswer.toLowerCase();
  const others = family.filter(
    (e) => e.form.toLowerCase() !== lower && !isBasicInflectionMatch(lower, e.form)
  );
  // If every other entry is an inflection, still prefer a distinct form string
  const pool =
    others.length > 0 ? others : family.filter((e) => e.form.toLowerCase() !== lower);
  if (pool.length === 0) return null;

  const isVerb = (p: string | null) => p === 'v' || p === 'verb';
  const isNoun = (p: string | null) => p === 'n' || p === 'noun';

  const verb = pool.find((e) => isVerb(e.pos));
  if (verb) return verb.form.toUpperCase();

  const noun = pool.find((e) => isNoun(e.pos));
  if (noun) return noun.form.toUpperCase();

  const shortest = [...pool].sort((a, b) => a.form.length - b.form.length)[0];
  return shortest ? shortest.form.toUpperCase() : null;
}

export function buildWordFormQuestion(
  target: EffectiveCard,
  rng: () => number = Math.random
): LexicalDrillQuestion | null {
  const cleanFamily = getCleanWordFamily(target);
  if (cleanFamily.length < 2) return null;

  const sentence = String(target.exampleEn || '').trim();
  if (!sentence) return null;

  let cloze = buildClozeSentence(target.word, sentence);
  if (!cloze) {
    for (const entry of cleanFamily) {
      const candidateCloze = buildClozeSentence(entry.form, sentence);
      if (candidateCloze) {
        cloze = candidateCloze;
        break;
      }
    }
  }
  if (!cloze) return null;

  const correctAnswer = cloze.matchedText.trim();
  if (!correctAnswer) return null;

  const matchedEntry = findMatchingFamilyEntry(correctAnswer, cleanFamily);
  const usedForms = new Set<string>([correctAnswer.toLowerCase()]);
  if (matchedEntry) {
    usedForms.add(matchedEntry.form.toLowerCase());
  }

  const distractorEntries = shuffleWithRng(
    cleanFamily.filter((e) => !usedForms.has(e.form.toLowerCase())),
    rng
  );

  const options: LexicalDrillOption[] = [
    {
      id: `ld:${target.id}:wf:correct`,
      text: correctAnswer,
      pos: matchedEntry?.pos ?? null,
      isCorrect: true,
      sourceCardId: target.id
    }
  ];

  const optionTextsSeen = new Set<string>([correctAnswer.toLowerCase()]);
  for (const entry of distractorEntries) {
    if (options.length >= 4) break;
    const key = entry.form.toLowerCase();
    if (optionTextsSeen.has(key)) continue;
    optionTextsSeen.add(key);
    options.push({
      id: `ld:${target.id}:wf:d:${key}`,
      text: entry.form,
      pos: entry.pos,
      isCorrect: false
    });
  }

  if (options.length < 2) return null;

  const rootCue = pickRootCue(correctAnswer, cleanFamily);
  const hintVi = String(target.exampleVi || '').trim() || target.meaning;

  // Ensure matchedText uses an exact slice inside sentence cleanly for TTS
  const safeFullText = sentence.replace(
    new RegExp(escapeRegex(cloze.matchedText)),
    cloze.matchedText
  );

  return {
    id: `ld:${target.id}:wf:${Math.floor(rng() * 1e6)}`,
    mode: 'word_form',
    card: target,
    before: cloze.before,
    after: cloze.after,
    fullText: safeFullText,
    correctAnswer,
    rootCue,
    hintVi,
    options: shuffleWithRng(options, rng),
    familyEntries: cleanFamily
  };
}

export function isCollocationEligible(card: EffectiveCard): boolean {
  return !card.isSuspended && getCleanCollocations(card).length > 0;
}

export function isWordFormEligible(card: EffectiveCard): boolean {
  if (card.isSuspended) return false;
  if (!String(card.exampleEn || '').trim()) return false;
  const family = getCleanWordFamily(card);
  if (family.length < 2) return false;
  if (buildClozeSentence(card.word, card.exampleEn)) return true;
  return family.some((entry) => Boolean(buildClozeSentence(entry.form, card.exampleEn)));
}

export function countLexicalDrillEligible(
  cards: EffectiveCard[],
  deckFilter: DeckId,
  unitFilter: string
): { total: number; collocation: number; wordForm: number } {
  let collocation = 0;
  let wordForm = 0;
  let total = 0;

  for (const c of cards) {
    if (c.isSuspended) continue;
    if (inferDeck(c) !== deckFilter || !matchesUnitFilter(c, unitFilter)) continue;
    const hasCol = isCollocationEligible(c);
    const hasWf = isWordFormEligible(c);
    if (hasCol) collocation++;
    if (hasWf) wordForm++;
    if (hasCol || hasWf) total++;
  }

  return { total, collocation, wordForm };
}

export interface BuildLexicalDrillSessionOptions {
  allCards: EffectiveCard[];
  deckFilter: DeckId;
  unitFilter: string;
  scope: LexicalDrillScope;
  mode: LexicalDrillMode;
  count?: number;
  rng?: () => number;
}

function prioritizeAndShuffle(cards: EffectiveCard[], rng: () => number): EffectiveCard[] {
  const active = shuffleWithRng(
    cards.filter((c) => !c.isNew),
    rng
  );
  const fresh = shuffleWithRng(
    cards.filter((c) => c.isNew),
    rng
  );
  return [...active, ...fresh];
}

export function buildLexicalDrillSession(
  options: BuildLexicalDrillSessionOptions
): LexicalDrillSession {
  const {
    allCards,
    deckFilter,
    unitFilter,
    scope,
    mode,
    count = 10,
    rng = Math.random
  } = options;

  const activeAll = allCards.filter((c) => !c.isSuspended);
  const scopedPool =
    scope === 'current_deck'
      ? activeAll.filter(
          (c) => inferDeck(c) === deckFilter && matchesUnitFilter(c, unitFilter)
        )
      : activeAll;

  const colPool = prioritizeAndShuffle(scopedPool.filter(isCollocationEligible), rng);
  const wfPool = prioritizeAndShuffle(scopedPool.filter(isWordFormEligible), rng);

  const collocationEligible = colPool.length;
  const wordFormEligible = wfPool.length;
  const eligibleIds = new Set<string>([
    ...colPool.map((c) => c.id),
    ...wfPool.map((c) => c.id)
  ]);

  const questions: LexicalDrillQuestion[] = [];
  const usedIds = new Set<string>();

  if (mode === 'collocation') {
    for (const card of colPool) {
      if (questions.length >= count) break;
      const q = buildCollocationQuestion(card, activeAll, rng);
      if (q) {
        questions.push(q);
        usedIds.add(card.id);
      }
    }
  } else if (mode === 'word_form') {
    for (const card of wfPool) {
      if (questions.length >= count) break;
      const q = buildWordFormQuestion(card, rng);
      if (q) {
        questions.push(q);
        usedIds.add(card.id);
      }
    }
  } else {
    // Mixed: interleave collocation and word_form roughly 50/50
    let colIdx = 0;
    let wfIdx = 0;
    let wantCol = true;

    while (questions.length < count && (colIdx < colPool.length || wfIdx < wfPool.length)) {
      let added = false;

      if (wantCol) {
        while (colIdx < colPool.length) {
          const card = colPool[colIdx++];
          if (usedIds.has(card.id)) continue;
          const q = buildCollocationQuestion(card, activeAll, rng);
          if (q) {
            questions.push(q);
            usedIds.add(card.id);
            added = true;
            break;
          }
        }
        if (!added) {
          while (wfIdx < wfPool.length) {
            const card = wfPool[wfIdx++];
            if (usedIds.has(card.id)) continue;
            const q = buildWordFormQuestion(card, rng);
            if (q) {
              questions.push(q);
              usedIds.add(card.id);
              added = true;
              break;
            }
          }
        }
      } else {
        while (wfIdx < wfPool.length) {
          const card = wfPool[wfIdx++];
          if (usedIds.has(card.id)) continue;
          const q = buildWordFormQuestion(card, rng);
          if (q) {
            questions.push(q);
            usedIds.add(card.id);
            added = true;
            break;
          }
        }
        if (!added) {
          while (colIdx < colPool.length) {
            const card = colPool[colIdx++];
            if (usedIds.has(card.id)) continue;
            const q = buildCollocationQuestion(card, activeAll, rng);
            if (q) {
              questions.push(q);
              usedIds.add(card.id);
              added = true;
              break;
            }
          }
        }
      }

      if (!added) break;
      wantCol = !wantCol;
    }
  }

  return {
    questions,
    eligibleCount: eligibleIds.size,
    collocationEligible,
    wordFormEligible
  };
}

export function buildLexicalRetrySession(
  missedCards: EffectiveCard[],
  allCards: EffectiveCard[],
  mode: LexicalDrillMode,
  rng: () => number = Math.random
): LexicalDrillQuestion[] {
  const activeAll = allCards.filter((c) => !c.isSuspended);
  const uniqueMissed = Array.from(new Map(missedCards.map((c) => [c.id, c])).values());
  const questions: LexicalDrillQuestion[] = [];

  let toggleCol = true;
  for (const card of shuffleWithRng(uniqueMissed, rng)) {
    let q: LexicalDrillQuestion | null = null;
    if (mode === 'collocation') {
      q = buildCollocationQuestion(card, activeAll, rng);
    } else if (mode === 'word_form') {
      q = buildWordFormQuestion(card, rng);
    } else {
      if (toggleCol) {
        q = buildCollocationQuestion(card, activeAll, rng) ?? buildWordFormQuestion(card, rng);
      } else {
        q = buildWordFormQuestion(card, rng) ?? buildCollocationQuestion(card, activeAll, rng);
      }
      toggleCol = !toggleCol;
    }
    if (q) questions.push(q);
  }

  return questions;
}
