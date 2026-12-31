import rawItems from '../data/writingTask2.json';

export type WritingMode = 'connector' | 'avoid_repeat' | 'sentence_build';
export type WritingModeFilter = 'all' | WritingMode;

export interface WritingChoiceItem {
  id: string;
  mode: 'connector' | 'avoid_repeat';
  topic: string;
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

export function buildWritingSession(params: {
  items?: readonly WritingItem[];
  modeFilter: WritingModeFilter;
  count: number;
  rng?: () => number;
}): WritingQuestion[] {
  const { items = WRITING_TASK2_ITEMS, modeFilter, count, rng = Math.random } = params;
  const pool =
    modeFilter === 'all' ? items : items.filter((item) => item.mode === modeFilter);
  const picked = seededShuffle(pool, rng).slice(0, Math.max(0, count));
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
