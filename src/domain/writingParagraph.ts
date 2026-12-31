import rawParagraphs from '../data/writingParagraphs.json';
import type { EffectiveCard } from '../types/vocab';
import { buildClozeSentence } from './studyModes';
import {
  getLearnedFsrsCards,
  resolveGuidedTargets,
  type GuidedTargetWord,
  type GuidedTopicId
} from './writingGuided';
import type {
  Task1Focus,
  Task1Visual,
  WritingBand,
  WritingBandFilter
} from './writingTask2';

export type ParagraphTaskType = 'task2_peel' | 'task1_overview';
export type ParagraphTaskFilter = 'all' | ParagraphTaskType;

export interface PeelSlots {
  point: string;
  explain: string;
  example: string;
  link: string;
}

export interface WritingParagraphItem {
  id: string;
  taskType: ParagraphTaskType;
  topicId?: GuidedTopicId;
  topic: string;
  band: WritingBand;
  focus?: Task1Focus;
  visual?: Task1Visual;
  promptEn: string;
  promptVi: string;
  minWords: number;
  maxWords: number;
  minSentences: number;
  peelHintsVi: PeelSlots;
  fallbackTargets: string[];
  sampleBand6En: string;
  sampleNotesVi: string;
}

export type OfflineCriterionKey = 'taskResponse' | 'coherence' | 'lexical' | 'grammar';

export interface OfflineCriterionResult {
  key: OfflineCriterionKey;
  shortLabel: 'TR/TA' | 'CC' | 'LR' | 'GRA';
  labelVi: string;
  passed: boolean;
  summaryVi: string;
  detailVi: string;
}

export interface OfflineParagraphAnalysis {
  wordCount: number;
  sentenceCount: number;
  meetsWordRange: boolean;
  detectedLinkers: string[];
  overusedLinkers: Array<{ linker: string; count: number }>;
  matchedTargets: string[];
  repeatedWords: Array<{ word: string; count: number }>;
  complexMarkers: string[];
  punctuationOk: boolean;
  criteria: OfflineCriterionResult[];
  passedCount: number;
  isPassed: boolean;
}

export interface ParagraphDraftEntry {
  text: string;
  updatedAt: number;
  passed: boolean;
  passedCount: number;
}

export type ParagraphDraftMap = Record<string, ParagraphDraftEntry>;

export interface ParagraphWipEntry {
  inputMode: 'peel' | 'freeform';
  slots: PeelSlots;
  freeformText: string;
  updatedAt: number;
}

export type ParagraphWipMap = Record<string, ParagraphWipEntry>;

export const WRITING_PARAGRAPH_ITEMS = rawParagraphs as WritingParagraphItem[];
export const PARAGRAPH_DRAFTS_STORAGE_KEY = 'vf_writing_paragraph_drafts_v1';
export const PARAGRAPH_WIP_STORAGE_KEY = 'vf_writing_paragraph_wip_v1';
export const MAX_PARAGRAPH_DRAFT_LEN = 1500;
export const MIN_PARAGRAPH_ANALYZE_WORDS = 20;
const MAX_PEEL_SLOT_LEN = 400;
export const TASK1_FSRS_TAG = 'IELTS: Task 1 — Trends & Proportions';

export const EMPTY_PEEL_SLOTS: PeelSlots = {
  point: '',
  explain: '',
  example: '',
  link: ''
};

export const PEEL_STEP_META: Record<
  keyof PeelSlots,
  {
    badge: string;
    task1Badge: string;
    labelVi: string;
    task1LabelVi: string;
    placeholderEn: string;
    task1PlaceholderEn: string;
  }
> = {
  point: {
    badge: 'P',
    task1Badge: 'O',
    labelVi: 'Point · Luận điểm chính',
    task1LabelVi: 'Overview · Xu hướng chung',
    placeholderEn: 'First, ...',
    task1PlaceholderEn: 'Overall, ...'
  },
  explain: {
    badge: 'E',
    task1Badge: 'D1',
    labelVi: 'Explain · Giải thích lý do',
    task1LabelVi: 'Số liệu nổi bật nhất',
    placeholderEn: 'This is because ...',
    task1PlaceholderEn: 'Specifically, ...'
  },
  example: {
    badge: 'E',
    task1Badge: 'D2',
    labelVi: 'Example · Ví dụ cụ thể',
    task1LabelVi: 'So sánh / Đối lập',
    placeholderEn: 'For example, ...',
    task1PlaceholderEn: 'In contrast, ...'
  },
  link: {
    badge: 'L',
    task1Badge: 'D3',
    labelVi: 'Link · Chốt & nối ý',
    task1LabelVi: 'Điểm kết / Chi tiết phụ',
    placeholderEn: 'Therefore, ...',
    task1PlaceholderEn: 'Meanwhile, ...'
  }
};

const ACADEMIC_LINKERS: readonly string[] = [
  'on the other hand',
  'on the one hand',
  'in addition',
  'as a result',
  'in contrast',
  'by contrast',
  'for example',
  'for instance',
  'in summary',
  'in conclusion',
  'however',
  'therefore',
  'moreover',
  'furthermore',
  'consequently',
  'specifically',
  'meanwhile',
  'similarly',
  'besides',
  'overall',
  'firstly',
  'first',
  'secondly',
  'finally',
  'although',
  'whereas',
  'while',
  'thus',
  'hence'
];

const COMPLEX_MARKERS: readonly string[] = [
  'even though',
  'in spite of',
  'in order to',
  'provided that',
  'not only',
  'so that',
  'although',
  'whereas',
  'because',
  'despite',
  'unless',
  'while',
  'since',
  'which',
  'where',
  'when',
  'who',
  'if'
];

const STOPWORDS = new Set<string>([
  'that',
  'this',
  'with',
  'from',
  'they',
  'them',
  'their',
  'there',
  'these',
  'those',
  'have',
  'been',
  'were',
  'will',
  'would',
  'could',
  'should',
  'about',
  'into',
  'more',
  'most',
  'many',
  'some',
  'such',
  'also',
  'than',
  'then',
  'when',
  'what',
  'which',
  'while',
  'where',
  'very',
  'much',
  'make',
  'made',
  'only',
  'over',
  'between',
  'during',
  'after',
  'before',
  'because',
  'through',
  'both',
  'each',
  'other',
  'even',
  'still',
  'just',
  'well',
  'your',
  'without',
  'under',
  'across',
  'along',
  'around',
  'since',
  'until',
  'against',
  'among',
  'does',
  'used',
  'using'
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizePhraseKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function countParagraphWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function countParagraphSentences(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned
    .split(/[.!?]+/)
    .map((seg) => seg.trim())
    .filter((seg) => countParagraphWords(seg) >= 2).length;
}

export function composePeelParagraph(slots: PeelSlots): string {
  const parts: string[] = [];
  for (const key of ['point', 'explain', 'example', 'link'] as const) {
    const trimmed = slots[key].trim().replace(/\s+/g, ' ');
    if (!trimmed) continue;
    const ended = /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
    parts.push(ended);
  }
  return parts.join(' ');
}

export function filterParagraphItems(
  items: readonly WritingParagraphItem[],
  taskFilter: ParagraphTaskFilter,
  bandFilter: WritingBandFilter
): WritingParagraphItem[] {
  return items.filter((item) => {
    if (taskFilter !== 'all' && item.taskType !== taskFilter) return false;
    if (bandFilter !== 'all' && item.band !== bandFilter) return false;
    return true;
  });
}

export function resolveParagraphTargets(
  item: WritingParagraphItem,
  cards: readonly EffectiveCard[] = [],
  rng: () => number = Math.random
): GuidedTargetWord[] {
  if (item.taskType === 'task2_peel' && item.topicId) {
    return resolveGuidedTargets(
      {
        id: item.id,
        mode: 'guided_write',
        topicId: item.topicId,
        topic: item.topic,
        band: item.band,
        promptEn: item.promptEn,
        promptVi: item.promptVi,
        structureNameVi: 'PEEL',
        structureHintEn: '',
        fallbackTargets: item.fallbackTargets,
        sampleAnswerEn: item.sampleBand6En,
        explainVi: item.sampleNotesVi
      },
      cards,
      rng
    );
  }

  // Task 1: pull up to 2 learned FSRS cards tagged Task 1, then fill to 3 with fallbackTargets
  const results: GuidedTargetWord[] = [];
  const seen = new Set<string>();

  if (cards.length > 0) {
    const matching = getLearnedFsrsCards(cards)
      .filter((c) => c.deck === 'ielts4to6' && c.tag === TASK1_FSRS_TAG)
      .sort((a, b) => {
        if ((b.lapses ?? 0) !== (a.lapses ?? 0)) return (b.lapses ?? 0) - (a.lapses ?? 0);
        return (b.lastReviewed ?? 0) - (a.lastReviewed ?? 0);
      });

    for (const card of matching) {
      if (results.length >= 2) break;
      const firstColloc = card.collocations?.find((c) => {
        const wc = countParagraphWords(c);
        return wc >= 1 && wc <= 4;
      });
      const display = (firstColloc ?? card.word).trim();
      const key = normalizePhraseKey(display);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      results.push({
        text: display,
        source: 'fsrs',
        meaningVi: card.meaning,
        matchCandidates: [display, card.word.trim()].filter(
          (v, idx, arr) =>
            Boolean(v) &&
            arr.findIndex((x) => normalizePhraseKey(x) === normalizePhraseKey(v)) === idx
        )
      });
    }
  }

  for (const phrase of item.fallbackTargets) {
    if (results.length >= 3) break;
    const trimmed = phrase.trim();
    const key = normalizePhraseKey(trimmed);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    results.push({
      text: trimmed,
      source: 'suggested',
      matchCandidates: [trimmed]
    });
  }

  return results;
}

export function matchParagraphTargets(
  text: string,
  targets: readonly GuidedTargetWord[]
): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  const lower = cleaned.toLowerCase();
  const matched: string[] = [];

  for (const target of targets) {
    const hit = target.matchCandidates.some((candidate) => {
      const candTrim = candidate.trim();
      if (!candTrim) return false;
      const candLower = candTrim.toLowerCase();
      if (candLower.includes(' ')) {
        const re = new RegExp(`\\b${escapeRegExp(candLower)}\\b`, 'i');
        return re.test(lower);
      }
      // Reuse existing cloze matcher (handles basic word inflections)
      if (buildClozeSentence(cleaned, candTrim) !== null) return true;
      const re = new RegExp(`\\b${escapeRegExp(candLower)}\\b`, 'i');
      return re.test(lower);
    });
    if (hit) matched.push(target.text);
  }

  return matched;
}

function detectPhraseCounts(
  text: string,
  phrases: readonly string[]
): Array<{ phrase: string; count: number }> {
  // Mask matched longer phrases so e.g. "in addition" or "for example" don't double-count substrings
  let working = text.toLowerCase();
  const found: Array<{ phrase: string; count: number }> = [];

  const sorted = [...phrases].sort((a, b) => b.length - a.length);
  for (const phrase of sorted) {
    const re = new RegExp(`\\b${escapeRegExp(phrase)}\\b`, 'gi');
    const matches = working.match(re);
    if (matches && matches.length > 0) {
      found.push({ phrase, count: matches.length });
      working = working.replace(re, ' ');
    }
  }
  return found;
}

function detectRepeatedContentWords(text: string): Array<{ word: string; count: number }> {
  const tokens = text.toLowerCase().match(/\b[a-z]{4,}\b/g) ?? [];
  const counts = new Map<string, number>();
  for (const token of tokens) {
    if (STOPWORDS.has(token)) continue;
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= 3)
    .sort((a, b) => b[1] - a[1])
    .map(([word, count]) => ({ word, count }));
}

export function analyzeParagraphOffline(
  text: string,
  item: WritingParagraphItem,
  targets: readonly GuidedTargetWord[]
): OfflineParagraphAnalysis {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  const wordCount = countParagraphWords(cleaned);
  const sentenceCount = countParagraphSentences(cleaned);
  const maxAllowed = item.maxWords + 25;
  const meetsWordRange = wordCount >= item.minWords && wordCount <= maxAllowed;

  const linkerCounts = detectPhraseCounts(cleaned, ACADEMIC_LINKERS);
  const detectedLinkers = linkerCounts.map((l) => l.phrase);
  const overusedLinkers = linkerCounts
    .filter((l) => l.count >= 2)
    .map((l) => ({ linker: l.phrase, count: l.count }));

  const matchedTargets = matchParagraphTargets(cleaned, targets);
  const repeatedWords = detectRepeatedContentWords(cleaned);

  const complexFound = detectPhraseCounts(cleaned, COMPLEX_MARKERS);
  const complexMarkers = complexFound.map((c) => c.phrase);
  const punctuationOk = /^[A-Z0-9]/.test(cleaned) && /[.!?]$/.test(cleaned);

  // Criterion 1: TR/TA
  const trPassed = meetsWordRange && sentenceCount >= item.minSentences;
  const trDetail = (() => {
    if (wordCount < item.minWords) {
      return `Thiếu ${item.minWords - wordCount} từ. Hãy thêm lý do hoặc ví dụ ngắn để đủ ${item.minWords}–${item.maxWords} từ.`;
    }
    if (wordCount > maxAllowed) {
      return `Đoạn hơi dài (${wordCount} từ, nên gọn khoảng ${item.minWords}–${item.maxWords} từ). Thử cắt ý lặp hoặc gộp câu.`;
    }
    if (sentenceCount < item.minSentences) {
      return `Mới có ${sentenceCount} câu — nên tách thành ít nhất ${item.minSentences} câu rõ ý (${item.taskType === 'task1_overview' ? 'Overview + Chi tiết' : 'Point / Explain / Example / Link'}).`;
    }
    return `Độ dài hợp lý (${wordCount} từ, ${sentenceCount} câu), đúng khung ${item.minWords}–${item.maxWords} từ.`;
  })();

  // Criterion 2: CC
  const ccPassed = detectedLinkers.length >= 1 && overusedLinkers.length === 0;
  const ccDetail = (() => {
    if (detectedLinkers.length === 0) {
      return `Chưa thấy từ nối học thuật (ví dụ: ${item.taskType === 'task1_overview' ? 'Overall, In contrast, Meanwhile' : 'However, For example, Therefore'}).`;
    }
    if (overusedLinkers.length > 0) {
      const list = overusedLinkers.map((o) => `“${o.linker}” (${o.count}×)`).join(', ');
      return `Dùng lặp từ nối: ${list}. Hãy thay bằng từ đồng nghĩa để mạch văn tự nhiên hơn.`;
    }
    return `Đã dùng ${detectedLinkers.length} từ nối đa dạng: ${detectedLinkers.slice(0, 4).join(', ')}.`;
  })();

  // Criterion 3: LR
  const lrPassed = matchedTargets.length >= 1 && repeatedWords.length === 0;
  const lrDetail = (() => {
    const parts: string[] = [];
    if (matchedTargets.length === 0) {
      parts.push('Chưa lồng ghép từ mục tiêu nào trong danh sách gợi ý.');
    } else {
      parts.push(`Đã dùng ${matchedTargets.length}/${targets.length} từ mục tiêu (${matchedTargets.join(', ')}).`);
    }
    if (repeatedWords.length > 0) {
      const list = repeatedWords
        .slice(0, 3)
        .map((r) => `“${r.word}” (${r.count}×)`)
        .join(', ');
      parts.push(`Lặp từ nội dung: ${list} — thử dùng đại từ hoặc từ đồng nghĩa.`);
    } else if (matchedTargets.length >= 1) {
      parts.push('Không phát hiện lặp từ nội dung quá 2 lần.');
    }
    return parts.join(' ');
  })();

  // Criterion 4: GRA
  const graPassed = punctuationOk && complexMarkers.length >= 1;
  const graDetail = (() => {
    if (!punctuationOk) {
      return 'Hãy đảm bảo đầu đoạn viết hoa và kết thúc câu bằng dấu chấm (.).';
    }
    if (complexMarkers.length === 0) {
      return 'Chưa thấy cấu trúc câu phức (ví dụ: although, because, while, whereas, which, if). Thêm 1 câu phức sẽ dễ chạm Band 6.0.';
    }
    return `Viết hoa/dấu câu chuẩn và có cấu trúc câu phức (${complexMarkers.slice(0, 3).join(', ')}).`;
  })();

  const criteria: OfflineCriterionResult[] = [
    {
      key: 'taskResponse',
      shortLabel: 'TR/TA',
      labelVi: item.taskType === 'task1_overview' ? 'Hoàn thành số liệu' : 'Độ đầy đủ ý',
      passed: trPassed,
      summaryVi: `${wordCount} từ · ${sentenceCount} câu`,
      detailVi: trDetail
    },
    {
      key: 'coherence',
      shortLabel: 'CC',
      labelVi: 'Mạch lạc & từ nối',
      passed: ccPassed,
      summaryVi: `${detectedLinkers.length} từ nối`,
      detailVi: ccDetail
    },
    {
      key: 'lexical',
      shortLabel: 'LR',
      labelVi: 'Từ vựng & tránh lặp',
      passed: lrPassed,
      summaryVi: `${matchedTargets.length}/${targets.length} từ mục tiêu`,
      detailVi: lrDetail
    },
    {
      key: 'grammar',
      shortLabel: 'GRA',
      labelVi: 'Ngữ pháp & câu phức',
      passed: graPassed,
      summaryVi:
        complexMarkers.length > 0 ? `${complexMarkers.length} dấu hiệu câu phức` : 'Chưa có câu phức',
      detailVi: graDetail
    }
  ];

  const passedCount = criteria.filter((c) => c.passed).length;
  const isPassed = passedCount >= 3 && wordCount >= item.minWords;

  return {
    wordCount,
    sentenceCount,
    meetsWordRange,
    detectedLinkers,
    overusedLinkers,
    matchedTargets,
    repeatedWords,
    complexMarkers,
    punctuationOk,
    criteria,
    passedCount,
    isPassed
  };
}

export function readParagraphDrafts(): ParagraphDraftMap {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(PARAGRAPH_DRAFTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: ParagraphDraftMap = {};
    for (const [id, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Partial<ParagraphDraftEntry>;
      if (typeof rec.text !== 'string') continue;
      out[id] = {
        text: rec.text.slice(0, MAX_PARAGRAPH_DRAFT_LEN),
        updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : Date.now(),
        passed: Boolean(rec.passed),
        passedCount: typeof rec.passedCount === 'number' ? rec.passedCount : 0
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function saveParagraphDraft(
  itemId: string,
  text: string,
  passed: boolean,
  passedCount: number,
  nowMs: number = Date.now()
): ParagraphDraftMap {
  const current = readParagraphDrafts();
  const next: ParagraphDraftMap = {
    ...current,
    [itemId]: {
      text: text.trim().slice(0, MAX_PARAGRAPH_DRAFT_LEN),
      updatedAt: nowMs,
      passed,
      passedCount
    }
  };
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(PARAGRAPH_DRAFTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors on restricted storage
    }
  }
  return next;
}

export function splitTextIntoPeelSlots(text: string): PeelSlots {
  const cleaned = text.trim();
  if (!cleaned) return { ...EMPTY_PEEL_SLOTS };

  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length === 0) return { ...EMPTY_PEEL_SLOTS };

  return {
    point: sentences[0] ?? '',
    explain: sentences[1] ?? '',
    example: sentences[2] ?? '',
    link: sentences.length >= 4 ? sentences.slice(3).join(' ') : ''
  };
}

function normalizePeelSlots(raw: unknown): PeelSlots {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...EMPTY_PEEL_SLOTS };
  }
  const obj = raw as Partial<Record<keyof PeelSlots, unknown>>;
  return {
    point: typeof obj.point === 'string' ? obj.point.slice(0, MAX_PEEL_SLOT_LEN) : '',
    explain: typeof obj.explain === 'string' ? obj.explain.slice(0, MAX_PEEL_SLOT_LEN) : '',
    example: typeof obj.example === 'string' ? obj.example.slice(0, MAX_PEEL_SLOT_LEN) : '',
    link: typeof obj.link === 'string' ? obj.link.slice(0, MAX_PEEL_SLOT_LEN) : ''
  };
}

function writeParagraphWips(map: ParagraphWipMap): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(PARAGRAPH_WIP_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota errors on restricted storage
  }
}

export function readParagraphWips(): ParagraphWipMap {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(PARAGRAPH_WIP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: ParagraphWipMap = {};
    for (const [id, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const rec = entry as Partial<ParagraphWipEntry>;
      const inputMode = rec.inputMode === 'freeform' ? 'freeform' : 'peel';
      const slots = normalizePeelSlots(rec.slots);
      const freeformText =
        typeof rec.freeformText === 'string'
          ? rec.freeformText.slice(0, MAX_PARAGRAPH_DRAFT_LEN)
          : '';
      out[id] = {
        inputMode,
        slots,
        freeformText,
        updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : Date.now()
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function saveParagraphWip(
  itemId: string,
  entry: Omit<ParagraphWipEntry, 'updatedAt'>,
  nowMs: number = Date.now()
): ParagraphWipMap {
  const current = readParagraphWips();
  const slots = normalizePeelSlots(entry.slots);
  const freeformText = entry.freeformText.slice(0, MAX_PARAGRAPH_DRAFT_LEN);
  const hasContent =
    composePeelParagraph(slots).length > 0 || freeformText.trim().length > 0;

  if (!hasContent) {
    if (!(itemId in current)) return current;
    const next = { ...current };
    delete next[itemId];
    writeParagraphWips(next);
    return next;
  }

  const next: ParagraphWipMap = {
    ...current,
    [itemId]: {
      inputMode: entry.inputMode === 'freeform' ? 'freeform' : 'peel',
      slots,
      freeformText,
      updatedAt: nowMs
    }
  };
  writeParagraphWips(next);
  return next;
}

export function clearParagraphWip(itemId: string): ParagraphWipMap {
  const current = readParagraphWips();
  if (!(itemId in current)) return current;
  const next = { ...current };
  delete next[itemId];
  writeParagraphWips(next);
  return next;
}
