import type { BuiltInDeckId, CatalogCard } from '../types/vocab';
import {
  buildGrade11StableId,
  buildIeltsStableId,
  buildOxfordStableId,
  extractUnitNumber,
  slugifyWord
} from './decks';
import { SEED_WORDS, type RawSeedWord } from './grade11';
import type { RawIeltsSeedWord } from './ielts4to6';

// Preserve v1 base timestamp ordering: Grade 11 -> Oxford 3000 -> IELTS 4.0-6.0.
export const GRADE11_BASE_ORDER = 1_000_000;
export const OXFORD_BASE_ORDER = 2_000_000;
export const IELTS_BASE_ORDER = 3_000_000;

export const CATALOG_EXPECTED_COUNTS: Record<BuiltInDeckId, number> = {
  grade11: SEED_WORDS.length,
  oxford3000: 3446,
  ielts4to6: 682
};

function toCatalogCard(
  raw: RawSeedWord,
  cardId: string,
  deck: BuiltInDeckId,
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
    defaultOrder,
    ...(raw.collocations && raw.collocations.length > 0 ? { collocations: raw.collocations } : {}),
    ...(raw.synonyms && raw.synonyms.length > 0 ? { synonyms: raw.synonyms } : {}),
    ...(raw.wordFamily && raw.wordFamily.length > 0 ? { wordFamily: raw.wordFamily } : {}),
    ...(raw.bandTarget ? { bandTarget: raw.bandTarget } : {})
  };
}

export interface StaticCatalog {
  allCards: CatalogCard[];
  grade11Cards: CatalogCard[];
  oxfordCards: CatalogCard[];
  ieltsCards: CatalogCard[];
  byId: Map<string, CatalogCard>;
  grade11ByWordAndUnit: Map<string, CatalogCard>;
  grade11ByWord: Map<string, CatalogCard[]>;
  oxfordByWord: Map<string, CatalogCard>;
  ieltsByWord: Map<string, CatalogCard>;
}

export function assembleStaticCatalog(options?: {
  oxfordRows?: RawSeedWord[];
  ieltsRows?: RawIeltsSeedWord[];
}): StaticCatalog {
  const grade11Cards: CatalogCard[] = [];
  const oxfordCards: CatalogCard[] = [];
  const ieltsCards: CatalogCard[] = [];
  const byId = new Map<string, CatalogCard>();
  const grade11ByWordAndUnit = new Map<string, CatalogCard>();
  const grade11ByWord = new Map<string, CatalogCard[]>();
  const oxfordByWord = new Map<string, CatalogCard>();
  const ieltsByWord = new Map<string, CatalogCard>();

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

  if (options?.oxfordRows) {
    options.oxfordRows.forEach((raw, idx) => {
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
  }

  if (options?.ieltsRows) {
    options.ieltsRows.forEach((raw, idx) => {
      let cardId = buildIeltsStableId(raw.word, raw.topicId, idx);
      if (byId.has(cardId)) {
        cardId = `${cardId}-${idx}`;
      }
      const card = toCatalogCard(raw, cardId, 'ielts4to6', IELTS_BASE_ORDER + idx * 10);
      ieltsCards.push(card);
      byId.set(card.cardId, card);

      const wKey = card.word.toLowerCase().trim();
      if (!ieltsByWord.has(wKey)) {
        ieltsByWord.set(wKey, card);
      }
    });
  }

  return {
    allCards: [...grade11Cards, ...oxfordCards, ...ieltsCards],
    grade11Cards,
    oxfordCards,
    ieltsCards,
    byId,
    grade11ByWordAndUnit,
    grade11ByWord,
    oxfordByWord,
    ieltsByWord
  };
}

export function createCustomCardId(word: string): string {
  const slug = slugifyWord(word) || 'word';
  const rand = Math.random().toString(36).slice(2, 8);
  return `custom:${slug}:${Date.now()}_${rand}`;
}
