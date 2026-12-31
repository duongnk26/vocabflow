import rawItems from '../data/writingTask2.json';
import type { WritingHistoryMap } from './writingProgress';

export type WritingMode = 'connector' | 'avoid_repeat' | 'sentence_build';
export type WritingModeFilter = 'all' | WritingMode;
export type WritingBand = '4.5' | '5.5' | '6.0';
export type WritingBandFilter = 'all' | WritingBand;

export interface WritingChoiceItem {
  id: string;
  mode: 'connector' | 'avoid_repeat';
  topic: string;
  band?: WritingBand;
  promptEn: string;
  promptVi: string;
  options: string[];
  correctIndex: number;
  fullSentenceEn: string;
  explainVi: string;
}

export interface WritingBuildItem {
  id: string;
  mode: 'sentence_build';
  topic: string;
  band?: WritingBand;
  promptEn: string;
  promptVi: string;
  chunks: string[];
  correctOrder: number[];
  fullSentenceEn: string;
  explainVi: string;
}

export type WritingItem = WritingChoiceItem | WritingBuildItem;

export interface WritingBuildQuestion {
  item: WritingBuildItem;
  shuffledChunkIndices: number[];
}

export interface WritingChoiceQuestion {
  item: WritingChoiceItem;
  shuffledOptions: string[];
  correctIndex: number;
}

export type WritingQuestion = WritingChoiceQuestion | WritingBuildQuestion;

export interface WritingAnswerRecord {
  itemId: string;
  mode: WritingMode;
  isCorrect: boolean;
}

export interface WritingSummary {
  total: number;
  correct: number;
  accuracyPct: number;
}

export const WRITING_MODE_META: Record<WritingMode, { label: string }> = {
  connector: { label: 'Từ nối' },
  avoid_repeat: { label: 'Tránh lặp' },
  sentence_build: { label: 'Ghép câu' }
};

export const WRITING_TASK2_ITEMS: WritingItem[] = rawItems as WritingItem[];

function seededShuffle<T>(arr: readonly T[], rng: () => number = Math.random): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function buildShuffledChunkIndices(
  item: WritingBuildItem,
  rng: () => number = Math.random
): number[] {
  const indices = item.chunks.map((_, idx) => idx);
  if (indices.length <= 1) return indices;
  let shuffled = seededShuffle(indices, rng);
  const isSameAsCorrect = (arr: number[]) =>
    arr.every((val, idx) => val === item.correctOrder[idx]);
  let attempts = 0;
  while (isSameAsCorrect(shuffled) && attempts < 6) {
    shuffled = seededShuffle(indices, rng);
    attempts += 1;
  }
  if (isSameAsCorrect(shuffled)) {
    shuffled = [...indices.slice(1), indices[0]];
  }
  return shuffled;
}

const PROPER_NOUN_KEEP_UPPER = new Set(['I', 'IELTS', 'English', 'Vietnam', 'Vietnamese']);

export function formatChunkForDisplay(chunk: string): string {
  const trimmed = chunk.trim().replace(/\.+$/, '');
  if (!trimmed || !/^[A-Z]/.test(trimmed)) return trimmed;
  const firstWord = trimmed.split(/\s+/)[0].replace(/[,;:!?]+$/, '');
  if (PROPER_NOUN_KEEP_UPPER.has(firstWord) || /^[A-Z]{2,}$/.test(firstWord)) {
    return trimmed;
  }
  return trimmed[0].toLowerCase() + trimmed.slice(1);
}

export function buildShuffledChoiceQuestion(
  item: WritingChoiceItem,
  rng: () => number = Math.random
): WritingChoiceQuestion {
  const indices = item.options.map((_, idx) => idx);
  const order = seededShuffle(indices, rng);
  return {
    item,
    shuffledOptions: order.map((idx) => item.options[idx]),
    correctIndex: order.indexOf(item.correctIndex)
  };
}

function toQuestion(item: WritingItem, rng: () => number = Math.random): WritingQuestion {
  if (item.mode === 'sentence_build') {
    return { item, shuffledChunkIndices: buildShuffledChunkIndices(item, rng) };
  }
  return buildShuffledChoiceQuestion(item, rng);
}

export function filterWritingItems(params: {
  items?: readonly WritingItem[];
  modeFilter: WritingModeFilter;
  bandFilter?: WritingBandFilter;
}): WritingItem[] {
  const { items = WRITING_TASK2_ITEMS, modeFilter, bandFilter = 'all' } = params;
  return items.filter((item) => {
    if (modeFilter !== 'all' && item.mode !== modeFilter) return false;
    if (bandFilter !== 'all' && (item.band ?? '5.5') !== bandFilter) return false;
    return true;
  });
}

export function buildWritingSession(params: {
  items?: readonly WritingItem[];
  modeFilter: WritingModeFilter;
  bandFilter?: WritingBandFilter;
  history?: WritingHistoryMap;
  count: number;
  rng?: () => number;
}): WritingQuestion[] {
  const {
    items = WRITING_TASK2_ITEMS,
    modeFilter,
    bandFilter = 'all',
    history,
    count,
    rng = Math.random
  } = params;
  const pool = filterWritingItems({ items, modeFilter, bandFilter });
  const targetCount = Math.max(0, count);

  let picked: WritingItem[];
  if (!history || Object.keys(history).length === 0) {
    picked = seededShuffle(pool, rng).slice(0, targetCount);
  } else {
    const missed: WritingItem[] = [];
    const unseen: WritingItem[] = [];
    const mastered: WritingItem[] = [];
    for (const item of pool) {
      const entry = history[item.id];
      if (!entry) {
        unseen.push(item);
      } else if (entry.lastResult === 'wrong') {
        missed.push(item);
      } else {
        mastered.push(item);
      }
    }
    const missedOrdered = seededShuffle(missed, rng);
    const unseenOrdered = seededShuffle(unseen, rng);
    const masteredOrdered = seededShuffle(mastered, rng).sort(
      (a, b) => (history[a.id]?.lastSeenAt ?? 0) - (history[b.id]?.lastSeenAt ?? 0)
    );
    picked = [...missedOrdered, ...unseenOrdered, ...masteredOrdered].slice(0, targetCount);
  }

  return picked.map((item) => toQuestion(item, rng));
}

export function buildWritingRetrySession(
  missedItems: readonly WritingItem[],
  rng: () => number = Math.random
): WritingQuestion[] {
  return missedItems.map((item) => toQuestion(item, rng));
}

export function evaluateWritingChoice(
  target: Pick<WritingChoiceItem, 'correctIndex'>,
  selectedIndex: number
): boolean {
  return selectedIndex === target.correctIndex;
}

export function evaluateSentenceBuild(item: WritingBuildItem, pickedIndices: readonly number[]): boolean {
  if (pickedIndices.length !== item.correctOrder.length) return false;
  return item.correctOrder.every((expectedIdx, pos) => pickedIndices[pos] === expectedIdx);
}

export function computeWritingSummary(records: readonly WritingAnswerRecord[]): WritingSummary {
  const total = records.length;
  const correct = records.filter((r) => r.isCorrect).length;
  const accuracyPct = total === 0 ? 0 : Math.round((correct / total) * 100);
  return { total, correct, accuracyPct };
}
