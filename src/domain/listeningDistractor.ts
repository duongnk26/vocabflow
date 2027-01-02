import rawItems from '../data/listeningDistractors.json';
import listeningAudioManifest from '../data/listeningAudioManifest.json';
import { registerStaticAudioManifest, type StaticAudioManifest } from './staticAudioManifest';

registerStaticAudioManifest(listeningAudioManifest as StaticAudioManifest);

export type DistractorTrapType =
  | 'self_correction'
  | 'speaker_disagreement'
  | 'criteria_elimination';

export type ListeningPartFilter = 'all' | 'part3' | 'part4';
export type ListeningBandFilter = 'all' | '5.0-5.5' | '6.0-6.5';
export type TrapFilter = 'all' | DistractorTrapType;

export interface DialogueTurn {
  speaker: 'A' | 'B';
  speakerLabel: string;
  text: string;
}

export interface ListeningDistractorItem {
  id: string;
  part: 'part3' | 'part4';
  topic: string;
  band: '5.0' | '5.5' | '6.0' | '6.5';
  trapType: DistractorTrapType;
  question: string;
  turns: DialogueTurn[];
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  distractorIndex: 0 | 1 | 2 | 3;
  pivotPhrase: string;
  explanationVi: string;
}

export interface DistractorOption {
  id: string;
  text: string;
  isCorrect: boolean;
  isDistractor: boolean;
}

export interface DistractorQuestion {
  id: string;
  item: ListeningDistractorItem;
  options: DistractorOption[];
}

export interface DistractorAnswerRecord {
  itemId: string;
  isCorrect: boolean;
  fellForDistractor: boolean;
}

export interface DistractorSummary {
  total: number;
  correct: number;
  fellForDistractor: number;
  otherWrong: number;
  accuracyPct: number;
  trapsAvoided: number;
}

export interface PivotHighlightSegment {
  before: string;
  match: string;
  after: string;
}

export const LISTENING_DISTRACTOR_ITEMS = rawItems as ListeningDistractorItem[];

export const TRAP_TYPE_META: Record<
  DistractorTrapType,
  { label: string; shortLabel: string; description: string }
> = {
  self_correction: {
    label: 'Tự sửa ý',
    shortLabel: 'Tự sửa ý',
    description: 'Người nói nhắc đáp án đầu nhưng đính chính ngay sau đó.'
  },
  speaker_disagreement: {
    label: 'Bác bỏ & chốt ý (Part 3)',
    shortLabel: 'Bác bỏ ý',
    description: 'Người A đề xuất nhưng Người B/Tutor phản biện rồi đổi phương án.'
  },
  criteria_elimination: {
    label: 'Loại trừ điều kiện',
    shortLabel: 'Loại trừ',
    description: 'Loại các phương án vi phạm tiêu chí ngân sách, thời gian, quy mô.'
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

function buildQuestionFromItem(
  item: ListeningDistractorItem,
  rng: () => number
): DistractorQuestion {
  const rawOptions: DistractorOption[] = item.options.map((text, idx) => ({
    id: `${item.id}:opt:${idx}`,
    text,
    isCorrect: idx === item.correctIndex,
    isDistractor: idx === item.distractorIndex
  }));

  return {
    id: item.id,
    item,
    options: shuffleWithRng(rawOptions, rng)
  };
}

export function buildDistractorSession(params: {
  items?: readonly ListeningDistractorItem[];
  partFilter?: ListeningPartFilter;
  bandFilter?: ListeningBandFilter;
  trapFilter?: TrapFilter;
  count?: number;
  rng?: () => number;
}): { questions: DistractorQuestion[]; eligibleCount: number } {
  const source = params.items ?? LISTENING_DISTRACTOR_ITEMS;
  const partFilter = params.partFilter ?? 'all';
  const bandFilter = params.bandFilter ?? 'all';
  const trapFilter = params.trapFilter ?? 'all';
  const count = Math.max(1, params.count ?? 10);
  const rng = params.rng ?? Math.random;

  const eligible = source.filter((item) => {
    if (partFilter !== 'all' && item.part !== partFilter) return false;
    if (bandFilter === '5.0-5.5' && item.band !== '5.0' && item.band !== '5.5') return false;
    if (bandFilter === '6.0-6.5' && item.band !== '6.0' && item.band !== '6.5') return false;
    if (trapFilter !== 'all' && item.trapType !== trapFilter) return false;
    return true;
  });

  const picked = shuffleWithRng(eligible, rng).slice(0, count);
  return {
    questions: picked.map((item) => buildQuestionFromItem(item, rng)),
    eligibleCount: eligible.length
  };
}

export function buildDistractorRetrySession(
  missedItems: readonly ListeningDistractorItem[],
  rng: () => number = Math.random
): DistractorQuestion[] {
  if (missedItems.length === 0) return [];
  const deduped = Array.from(new Map(missedItems.map((item) => [item.id, item])).values());
  return shuffleWithRng(deduped, rng).map((item) => buildQuestionFromItem(item, rng));
}

export function highlightPivotInText(
  text: string,
  pivotPhrase: string
): PivotHighlightSegment | null {
  const cleanText = String(text ?? '');
  const cleanPivot = String(pivotPhrase ?? '').trim();
  if (!cleanText || !cleanPivot) return null;

  const lowerText = cleanText.toLowerCase();
  const lowerPivot = cleanPivot.toLowerCase();
  const idx = lowerText.indexOf(lowerPivot);
  if (idx === -1) return null;

  return {
    before: cleanText.slice(0, idx),
    match: cleanText.slice(idx, idx + cleanPivot.length),
    after: cleanText.slice(idx + cleanPivot.length)
  };
}

export function computeDistractorSummary(
  records: readonly DistractorAnswerRecord[]
): DistractorSummary {
  const total = records.length;
  let correct = 0;
  let fellForDistractor = 0;
  let otherWrong = 0;

  for (const r of records) {
    if (r.isCorrect) {
      correct += 1;
    } else if (r.fellForDistractor) {
      fellForDistractor += 1;
    } else {
      otherWrong += 1;
    }
  }

  return {
    total,
    correct,
    fellForDistractor,
    otherWrong,
    accuracyPct: total > 0 ? Math.round((correct / total) * 100) : 0,
    trapsAvoided: correct
  };
}
