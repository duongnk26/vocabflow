import { areUsUkVariants } from './studyModes';
import type { WritingHistoryMap } from './writingProgress';

export type ErrorHuntCategory =
  | 'word_form'
  | 'active_passive'
  | 'cohesion'
  | 'agreement_tense';

export type ErrorHuntCategoryFilter = 'all' | ErrorHuntCategory;
export type ErrorHuntBand = '5.5' | '6.0' | '6.5';
export type ErrorHuntBandFilter = 'all' | ErrorHuntBand;
export type ErrorHuntAnswerMode = 'choice' | 'type';

export interface WritingErrorHuntItem {
  id: string;
  category: ErrorHuntCategory;
  band: ErrorHuntBand;
  topic: string;
  segments: string[];
  errorSegmentIndex: number;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  acceptedFixes: string[];
  correctedSentenceEn: string;
  ruleTipVi: string;
  explainVi: string;
}

export interface ErrorHuntOption {
  id: string;
  text: string;
  isCorrect: boolean;
}

export interface ErrorHuntQuestion {
  id: string;
  item: WritingErrorHuntItem;
  options: ErrorHuntOption[];
}

export interface ErrorHuntRecord {
  itemId: string;
  category: ErrorHuntCategory;
  isCorrect: boolean;
  spotAttempts: number;
  wasAutoRevealed: boolean;
  fixIsCorrect: boolean;
}

export interface ErrorHuntCategoryStat {
  total: number;
  correct: number;
}

export interface ErrorHuntSummary {
  total: number;
  correct: number;
  accuracyPct: number;
  firstTrySpotCount: number;
  autoRevealedCount: number;
  byCategory: Record<ErrorHuntCategory, ErrorHuntCategoryStat>;
}

export const ERROR_HUNT_CATEGORIES: readonly ErrorHuntCategory[] = [
  'word_form',
  'active_passive',
  'cohesion',
  'agreement_tense'
];

export const ERROR_HUNT_CATEGORY_META: Record<
  ErrorHuntCategory,
  {
    label: string;
    shortLabel: string;
    tipVi: string;
    badgeClass: string;
    barClass: string;
  }
> = {
  word_form: {
    label: 'Từ loại (N / V / Adj / Adv)',
    shortLabel: 'Từ loại',
    tipVi: 'Soi kỹ vị trí sau mạo từ, tính từ, giới từ hoặc động từ nối để chọn đúng loại từ.',
    badgeClass:
      'bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 border-violet-200/80 dark:border-violet-800/60',
    barClass: 'bg-violet-500'
  },
  active_passive: {
    label: 'Chủ động / Bị động',
    shortLabel: 'Chủ/Bị động',
    tipVi: 'Kiểm tra chủ ngữ tự thực hiện hành động hay chịu tác động (be + V3/ed).',
    badgeClass:
      'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200/80 dark:border-sky-800/60',
    barClass: 'bg-sky-500'
  },
  cohesion: {
    label: 'Liên kết & Từ nối',
    shortLabel: 'Liên kết',
    tipVi: 'Chú ý quan hệ logic giữa 2 vế (tương phản, nguyên nhân, kết quả) và cách đi kèm giới từ/mệnh đề.',
    badgeClass:
      'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60',
    barClass: 'bg-amber-500'
  },
  agreement_tense: {
    label: 'Hòa hợp S–V & Chia thì',
    shortLabel: 'Hòa hợp & Thì',
    tipVi: 'Tìm đúng chủ ngữ chính (tránh nhầm cụm giới từ ở giữa) và dấu mốc thời gian của câu.',
    badgeClass:
      'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60',
    barClass: 'bg-emerald-500'
  }
};

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function joinErrorHuntSegments(segments: readonly string[]): string {
  return segments
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+([.,;:?!])/g, '$1');
}

export function filterErrorHuntItems(
  items: readonly WritingErrorHuntItem[],
  filters: {
    categoryFilter?: ErrorHuntCategoryFilter;
    bandFilter?: ErrorHuntBandFilter;
  }
): WritingErrorHuntItem[] {
  const categoryFilter = filters.categoryFilter ?? 'all';
  const bandFilter = filters.bandFilter ?? 'all';
  return items.filter((item) => {
    if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
    if (bandFilter !== 'all' && item.band !== bandFilter) return false;
    return true;
  });
}

function toErrorHuntQuestion(
  item: WritingErrorHuntItem,
  rng: () => number
): ErrorHuntQuestion {
  const rawOptions: ErrorHuntOption[] = item.options.map((text, idx) => ({
    id: `${item.id}:opt:${idx}`,
    text,
    isCorrect: idx === item.correctIndex
  }));
  return {
    id: item.id,
    item,
    options: shuffleWithRng(rawOptions, rng)
  };
}

export function buildErrorHuntSession(options: {
  items: readonly WritingErrorHuntItem[];
  categoryFilter?: ErrorHuntCategoryFilter;
  bandFilter?: ErrorHuntBandFilter;
  history?: WritingHistoryMap;
  count?: number;
  rng?: () => number;
}): {
  questions: ErrorHuntQuestion[];
  eligibleCount: number;
} {
  const {
    items,
    categoryFilter = 'all',
    bandFilter = 'all',
    history = {},
    count = 10,
    rng = Math.random
  } = options;

  const eligible = filterErrorHuntItems(items, { categoryFilter, bandFilter });
  if (eligible.length === 0) {
    return { questions: [], eligibleCount: 0 };
  }

  const missed: WritingErrorHuntItem[] = [];
  const unseen: WritingErrorHuntItem[] = [];
  const mastered: WritingErrorHuntItem[] = [];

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
    questions: ordered
      .slice(0, Math.max(1, count))
      .map((item) => toErrorHuntQuestion(item, rng)),
    eligibleCount: eligible.length
  };
}

export function buildErrorHuntRetrySession(
  missedItems: readonly WritingErrorHuntItem[],
  rng: () => number = Math.random
): ErrorHuntQuestion[] {
  const deduped = Array.from(new Map(missedItems.map((item) => [item.id, item])).values());
  return shuffleWithRng(deduped, rng).map((item) => toErrorHuntQuestion(item, rng));
}

function normalizeFixText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ');
}

function stripTrailingClausePunctuation(text: string): string {
  return text.replace(/[.,;:]+$/g, '').trim();
}

function matchesWithUsUk(candidate: string, expected: string): boolean {
  if (candidate === expected) return true;
  const candWords = candidate.split(' ');
  const expWords = expected.split(' ');
  if (candWords.length !== expWords.length) return false;

  return candWords.every((cw, idx) => {
    const ew = expWords[idx];
    if (cw === ew) return true;
    const cwClean = cw.replace(/^[("'[]+|[.,;:?!)"'\]]+$/g, '');
    const ewClean = ew.replace(/^[("'[]+|[.,;:?!)"'\]]+$/g, '');
    if (!cwClean || !ewClean) return false;
    return areUsUkVariants(cwClean, ewClean);
  });
}

export function evaluateErrorHuntTypedFix(
  rawInput: string,
  item: WritingErrorHuntItem
): {
  isCorrect: boolean;
  isEmpty: boolean;
  matchedFix?: string;
} {
  const normalizedInput = normalizeFixText(rawInput);
  if (!normalizedInput) {
    return { isCorrect: false, isEmpty: true };
  }

  const inputNoPunct = stripTrailingClausePunctuation(normalizedInput);
  const candidates =
    item.acceptedFixes.length > 0 ? item.acceptedFixes : [item.options[item.correctIndex]];
  const segmentHasTrailingPunct = /[.,;:]+$/.test(
    item.segments[item.errorSegmentIndex]?.trim() ?? ''
  );

  for (const fix of candidates) {
    const normFix = normalizeFixText(fix);
    if (matchesWithUsUk(normalizedInput, normFix)) {
      return { isCorrect: true, isEmpty: false, matchedFix: fix };
    }
    if (segmentHasTrailingPunct) {
      const fixNoPunct = stripTrailingClausePunctuation(normFix);
      if (inputNoPunct && matchesWithUsUk(inputNoPunct, fixNoPunct)) {
        return { isCorrect: true, isEmpty: false, matchedFix: fix };
      }
    }
  }

  return { isCorrect: false, isEmpty: false };
}

export function computeErrorHuntSummary(
  records: readonly ErrorHuntRecord[]
): ErrorHuntSummary {
  const byCategory: Record<ErrorHuntCategory, ErrorHuntCategoryStat> = {
    word_form: { total: 0, correct: 0 },
    active_passive: { total: 0, correct: 0 },
    cohesion: { total: 0, correct: 0 },
    agreement_tense: { total: 0, correct: 0 }
  };

  let correct = 0;
  let firstTrySpotCount = 0;
  let autoRevealedCount = 0;

  for (const rec of records) {
    byCategory[rec.category].total += 1;
    if (rec.isCorrect) {
      correct += 1;
      byCategory[rec.category].correct += 1;
    }
    if (!rec.wasAutoRevealed && rec.spotAttempts === 1) {
      firstTrySpotCount += 1;
    }
    if (rec.wasAutoRevealed) {
      autoRevealedCount += 1;
    }
  }

  const total = records.length;
  return {
    total,
    correct,
    accuracyPct: total > 0 ? Math.round((correct / total) * 100) : 0,
    firstTrySpotCount,
    autoRevealedCount,
    byCategory
  };
}
