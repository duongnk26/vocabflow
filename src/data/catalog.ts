import type { CatalogCard } from '../types/vocab';
import {
  buildGrade11StableId,
  buildOxfordStableId,
  extractUnitNumber,
  slugifyWord
} from './decks';
import { SEED_WORDS, type RawSeedWord } from './grade11';
import { OXFORD_3000_COMPLETE_3000 } from './oxford3000';

// Preserve v1 base timestamp ordering: Grade 11 words sit before Oxford 3000 words.
const GRADE11_BASE_ORDER = 1_000_000;
const OXFORD_BASE_ORDER = 2_000_000;

function toCatalogCard(
  raw: RawSeedWord,
  cardId: string,
  deck: 'grade11' | 'oxford3000',
  defaultOrder: number
): CatalogCard {
  return {
    cardId,
    deck,
    word: String(raw.word || '').trim(),
    pos: String(raw.pos || 'noun').trim(),
    ipa: String(raw.ipa || '').trim(),
    meaning: String(raw.meaning || '').trim(),
    exampleEn: String(raw.exampleEn || '').trim(),
    exampleVi: String(raw.exampleVi || '').trim(),
    note: '',
    tag: String(raw.tag || 'general').trim().replace(/^#/, ''),
    defaultOrder
  };
}

export interface StaticCatalog {
  allCards: CatalogCard[];
  grade11Cards: CatalogCard[];
  oxfordCards: CatalogCard[];
  byId: Map<string, CatalogCard>;
  grade11ByWordAndUnit: Map<string, CatalogCard>;
  grade11ByWord: Map<string, CatalogCard[]>;
  oxfordByWord: Map<string, CatalogCard>;
}

export function buildStaticCatalog(): StaticCatalog {
  const grade11Cards: CatalogCard[] = [];
  const oxfordCards: CatalogCard[] = [];
  const byId = new Map<string, CatalogCard>();
  const grade11ByWordAndUnit = new Map<string, CatalogCard>();
  const grade11ByWord = new Map<string, CatalogCard[]>();
  const oxfordByWord = new Map<string, CatalogCard>();

  SEED_WORDS.forEach((raw, idx) => {
    let cardId = raw.stableId || buildGrade11StableId(raw.word, raw.tag, idx);
    if (byId.has(cardId)) {
      cardId = `${cardId}-${idx}`;
    }
    const card = toCatalogCard(raw, cardId, 'grade11', GRADE11_BASE_ORDER + idx * 10);
    grade11Cards.push(card);
    byId.set(card.cardId, card);

    const unit = extractUnitNumber(card.tag) || 'misc';
    const lookupKeys = [card.word, ...(raw.legacyAliases || [])]
      .map((w) => w.toLowerCase().trim())
      .filter(Boolean);

    for (const wKey of new Set(lookupKeys)) {
      grade11ByWordAndUnit.set(`${wKey}::u${unit}`, card);
      const list = grade11ByWord.get(wKey) || [];
      list.push(card);
      grade11ByWord.set(wKey, list);
    }
  });

  OXFORD_3000_COMPLETE_3000.forEach((raw, idx) => {
    let cardId = buildOxfordStableId(raw.word, idx);
    if (byId.has(cardId)) {
      cardId = `${cardId}-${idx}`;
    }
    const card = toCatalogCard(raw, cardId, 'oxford3000', OXFORD_BASE_ORDER + idx * 10);
    oxfordCards.push(card);
    byId.set(card.cardId, card);

    const wKey = card.word.toLowerCase().trim();
    if (!oxfordByWord.has(wKey)) {
      oxfordByWord.set(wKey, card);
    }
  });

  return {
    allCards: [...grade11Cards, ...oxfordCards],
    grade11Cards,
    oxfordCards,
    byId,
    grade11ByWordAndUnit,
    grade11ByWord,
    oxfordByWord
  };
}

export const STATIC_CATALOG: StaticCatalog = buildStaticCatalog();

export function createCustomCardId(word: string): string {
  const slug = slugifyWord(word) || 'word';
  const rand = Math.random().toString(36).slice(2, 8);
  return `custom:${slug}:${Date.now()}_${rand}`;
}
