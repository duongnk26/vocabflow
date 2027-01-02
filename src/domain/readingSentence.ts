import {
  matchesReadingBand,
  type ReadingBandFilter,
  type ReadingBandLevel,
  type ReadingTopicId
} from './readingPassage';
import type { ReadingHistoryMap } from './readingProgress';

export type SentenceDrillType = 'sentence_paraphrase' | 'pronoun_reference';
export type SentenceDrillFilter = 'all' | SentenceDrillType;

export type SentenceTransformTag =
  | 'active_passive'
  | 'nominalization'
  | 'cause_effect'
  | 'concession_comparison'
  | 'pronoun_this'
  | 'pronoun_they_it'
  | 'pronoun_former_latter';

export interface SentenceSourceAttribution {
  source: string;
  license: string;
  url?: string;
  adapted?: boolean;
}

export interface ReadingSentenceItem {
  id: string;
  type: SentenceDrillType;
  band: ReadingBandLevel;
  topic: ReadingTopicId;
  transformTag: SentenceTransformTag;
  sentenceEn: string;
  targetPhrase: string;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  distractorTrapIndex: 0 | 1 | 2 | 3;
  explanationVi: string;
  sourceAttribution?: SentenceSourceAttribution;
}

export interface ReadingSentenceOption {
  id: string;
  text: string;
  isCorrect: boolean;
  isTrap: boolean;
}

export interface ReadingSentenceQuestion {
  id: string;
  item: ReadingSentenceItem;
  options: ReadingSentenceOption[];
}

export const SENTENCE_TRANSFORM_META: Record<SentenceTransformTag, { label: string }> = {
  active_passive: { label: 'Chủ động ↔ Bị động' },
  nominalization: { label: 'Danh từ hóa' },
  cause_effect: { label: 'Nguyên nhân – Kết quả' },
  concession_comparison: { label: 'Nhượng bộ / So sánh' },
  pronoun_this: { label: 'Quy chiếu: This / These' },
  pronoun_they_it: { label: 'Quy chiếu: They / It' },
  pronoun_former_latter: { label: 'Quy chiếu: Former / Latter' }
};

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function filterSentenceItems(
  items: readonly ReadingSentenceItem[],
  filters: {
    typeFilter?: SentenceDrillFilter;
    bandFilter?: ReadingBandFilter;
  }
): ReadingSentenceItem[] {
  const typeFilter = filters.typeFilter ?? 'all';
  const bandFilter = filters.bandFilter ?? 'all';

  return items.filter((item) => {
    if (typeFilter !== 'all' && item.type !== typeFilter) return false;
    if (!matchesReadingBand(item.band, bandFilter)) return false;
    return true;
  });
}

function toSentenceQuestion(
  item: ReadingSentenceItem,
  rng: () => number
): ReadingSentenceQuestion {
  const opts: ReadingSentenceOption[] = item.options.map((text, idx) => ({
    id: `${item.id}:opt:${idx}`,
    text,
    isCorrect: idx === item.correctIndex,
    isTrap: idx === item.distractorTrapIndex
  }));
  return {
    id: item.id,
    item,
    options: shuffleWithRng(opts, rng)
  };
}

export function buildSentenceLabSession(options: {
  items: readonly ReadingSentenceItem[];
  typeFilter?: SentenceDrillFilter;
  bandFilter?: ReadingBandFilter;
  history?: ReadingHistoryMap;
  count?: number;
  rng?: () => number;
}): {
  questions: ReadingSentenceQuestion[];
  eligibleCount: number;
} {
  const {
    items,
    typeFilter = 'all',
    bandFilter = 'all',
    history = {},
    count = 10,
    rng = Math.random
  } = options;

  const eligible = filterSentenceItems(items, { typeFilter, bandFilter });
  if (eligible.length === 0) {
    return { questions: [], eligibleCount: 0 };
  }

  const missed: ReadingSentenceItem[] = [];
  const unseen: ReadingSentenceItem[] = [];
  const mastered: ReadingSentenceItem[] = [];

  for (const item of eligible) {
    const entry = history[item.id];
    if (entry?.lastResult === 'wrong') missed.push(item);
    else if (!entry) unseen.push(item);
    else mastered.push(item);
  }

  const sortedMastered = shuffleWithRng(mastered, rng).sort(
    (a, b) => (history[a.id]?.lastSeenAt ?? 0) - (history[b.id]?.lastSeenAt ?? 0)
  );

  const ordered = [
    ...shuffleWithRng(missed, rng),
    ...shuffleWithRng(unseen, rng),
    ...sortedMastered
  ];

  return {
    questions: ordered.slice(0, Math.max(1, count)).map((item) => toSentenceQuestion(item, rng)),
    eligibleCount: eligible.length
  };
}

export function buildSentenceRetrySession(
  missedItems: readonly ReadingSentenceItem[],
  rng: () => number = Math.random
): ReadingSentenceQuestion[] {
  const deduped = Array.from(new Map(missedItems.map((item) => [item.id, item])).values());
  return shuffleWithRng(deduped, rng).map((item) => toSentenceQuestion(item, rng));
}
