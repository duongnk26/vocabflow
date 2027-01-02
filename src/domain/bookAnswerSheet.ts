import { areUsUkVariants, normalizeAnswer } from './studyModes.js';

export type BookQuestionType =
  | 'tfng'
  | 'ynng'
  | 'matching_info'
  | 'matching_features'
  | 'heading_match'
  | 'mcq'
  | 'gap_fill'
  | 'note_completion'
  | 'summary_bank';

export interface BookVocabItem {
  word: string;
  meaningVi: string;
  paraphraseInQuestion?: string;
}

export type BookSectionSliceId =
  | 'r-p1'
  | 'r-p2'
  | 'r-p3'
  | 'r-p12'
  | 'r-full'
  | 'l-p12'
  | 'l-p34'
  | 'l-full';

export interface BookSectionSliceOption {
  id: BookSectionSliceId;
  label: string;
  shortLabel: string;
  rangeLabel: string;
  recommendedMinutes: number;
  transferMinutes?: number;
  badge?: string;
}

export interface BookAnswerKeyItem {
  questionNumber: number;
  questionType: BookQuestionType;
  groupLabel?: string;
  options?: string[];
  multiSelect?: number;
  eitherOrderGroup?: string;
  wordLimit?: string;
  acceptedAnswers: string[];
  paraphraseTag?: string;
  vocabToSave?: BookVocabItem[];
  noteVi?: string;
}

export interface BookMilestone {
  atMinute: number;
  label: string;
}

export interface BookSectionSheet {
  bookId: string;
  bookTitle: string;
  testNumber: number;
  skill: 'reading' | 'listening';
  sectionId: string;
  label: string;
  recommendedMinutes: number;
  transferMinutes?: number;
  milestones?: BookMilestone[];
  isBlankSelfCheck?: boolean;
  isDemo?: boolean;
  strategyTipVi?: string;
  sliceStrategyTipsVi?: Partial<Record<BookSectionSliceId, string>>;
  items: BookAnswerKeyItem[];
}

export interface BookPack {
  bookId: string;
  bookTitle: string;
  edition?: string;
  tier: 'tier1_external_book' | 'demo_synthetic';
  disclaimerVi?: string;
  sections: BookSectionSheet[];
}

export interface BookPackManifestItem {
  bookId: string;
  bookTitle: string;
  subtitle: string;
  tier: 'tier1_external_book' | 'demo_synthetic';
  sectionCount: number;
  available: boolean;
  batchLabel?: string;
}

export interface BookQuestionTypeMeta {
  id: BookQuestionType;
  label: string;
  shortLabel: string;
  inputMode: 'tfng' | 'ynng' | 'chips' | 'text';
  defaultOptions?: string[];
  tipVi: string;
  errorTagBySkill: {
    reading: string;
    listening: string;
  };
}

export const BOOK_QUESTION_TYPE_ORDER: readonly BookQuestionType[] = [
  'tfng',
  'ynng',
  'matching_info',
  'matching_features',
  'heading_match',
  'mcq',
  'gap_fill',
  'note_completion',
  'summary_bank'
];

export const ROMAN_HEADING_OPTIONS: readonly string[] = [
  'i',
  'ii',
  'iii',
  'iv',
  'v',
  'vi',
  'vii',
  'viii',
  'ix',
  'x'
];

export const BOOK_QUESTION_TYPE_META: Record<BookQuestionType, BookQuestionTypeMeta> = {
  tfng: {
    id: 'tfng',
    label: 'True / False / Not Given',
    shortLabel: 'T/F/NG',
    inputMode: 'tfng',
    defaultOptions: ['TRUE', 'FALSE', 'NOT GIVEN'],
    tipVi: 'FALSE phải mâu thuẫn trực tiếp với bài đọc; thiếu thông tin là NOT GIVEN.',
    errorTagBySkill: { reading: 'T/F/NG', listening: 'Từ đồng nghĩa' }
  },
  ynng: {
    id: 'ynng',
    label: 'Yes / No / Not Given',
    shortLabel: 'Y/N/NG',
    inputMode: 'ynng',
    defaultOptions: ['YES', 'NO', 'NOT GIVEN'],
    tipVi: 'Soi kỹ quan điểm tác giả và các từ cực đoan (only, all, never, always).',
    errorTagBySkill: { reading: 'Y/N/NG', listening: 'Từ đồng nghĩa' }
  },
  matching_info: {
    id: 'matching_info',
    label: 'Matching Information',
    shortLabel: 'Match Info',
    inputMode: 'chips',
    defaultOptions: ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
    tipVi: 'Làm dạng này cuối cùng sau khi đã đọc quét làm các dạng khác của bài.',
    errorTagBySkill: { reading: 'Matching Info', listening: 'Từ đồng nghĩa' }
  },
  matching_features: {
    id: 'matching_features',
    label: 'Matching Features',
    shortLabel: 'Match Feat',
    inputMode: 'chips',
    defaultOptions: ['A', 'B', 'C', 'D', 'E', 'F'],
    tipVi: 'Khoanh tên riêng/mốc thời gian trong bài trước khi đối chiếu nhận định.',
    errorTagBySkill: { reading: 'Paraphrase', listening: 'Bẫy Distractor' }
  },
  heading_match: {
    id: 'heading_match',
    label: 'Matching Headings',
    shortLabel: 'Headings',
    inputMode: 'chips',
    defaultOptions: ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii'],
    tipVi: 'Bám ý bao quát của cả đoạn (câu đầu + câu cuối), tránh dính bẫy 1 từ lặp.',
    errorTagBySkill: { reading: 'Paraphrase', listening: 'Từ đồng nghĩa' }
  },
  mcq: {
    id: 'mcq',
    label: 'Multiple Choice',
    shortLabel: 'MCQ',
    inputMode: 'chips',
    defaultOptions: ['A', 'B', 'C', 'D'],
    tipVi: 'Loại phương án sai/quá đà trước; với Listening hãy cảnh giác người nói tự sửa ý.',
    errorTagBySkill: { reading: 'Paraphrase', listening: 'Bẫy Distractor' }
  },
  gap_fill: {
    id: 'gap_fill',
    label: 'Sentence / Summary Gap Fill',
    shortLabel: 'Gap Fill',
    inputMode: 'text',
    tipVi: 'Xác định loại từ cần điền (N/V/Adj/số) và sao chép đúng nguyên văn trong bài.',
    errorTagBySkill: { reading: 'Paraphrase', listening: 'Chính tả' }
  },
  note_completion: {
    id: 'note_completion',
    label: 'Note / Table / Form Completion',
    shortLabel: 'Notes',
    inputMode: 'text',
    tipVi: 'Kiểm tra kỹ giới hạn số từ (word limit), chính tả và dạng số ít/số nhiều.',
    errorTagBySkill: { reading: 'Paraphrase', listening: 'Chính tả' }
  },
  summary_bank: {
    id: 'summary_bank',
    label: 'Summary Completion (Word Bank)',
    shortLabel: 'Summary Bank',
    inputMode: 'chips',
    defaultOptions: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
    tipVi: 'Lọc theo loại từ ngữ pháp trước rồi mới đối chiếu nghĩa paraphrase.',
    errorTagBySkill: { reading: 'Paraphrase', listening: 'Từ đồng nghĩa' }
  }
};

export const WORD_LIMIT_PRESETS: readonly string[] = [
  'ONE WORD ONLY',
  'ONE WORD AND/OR A NUMBER',
  'NO MORE THAN TWO WORDS',
  'NO MORE THAN TWO WORDS AND/OR A NUMBER',
  'NO MORE THAN THREE WORDS',
  'NO MORE THAN THREE WORDS AND/OR A NUMBER',
  'A NUMBER ONLY'
];

export type BookAnswerReasonCode =
  | 'exact'
  | 'variant'
  | 'unanswered'
  | 'wrong_construct_tfng'
  | 'wrong_construct_ynng'
  | 'word_limit_exceeded'
  | 'incorrect';

export interface BookQuestionGradeResult {
  questionNumber: number;
  questionType: BookQuestionType;
  userAnswer: string;
  isCorrect: boolean;
  isUnanswered: boolean;
  matchedCanonical: string | null;
  displayAccepted: string;
  reasonCode: BookAnswerReasonCode;
  reasonVi?: string;
  item: BookAnswerKeyItem;
}

export interface QuestionTypeBreakdown {
  questionType: BookQuestionType;
  label: string;
  shortLabel: string;
  correct: number;
  total: number;
  accuracyPct: number;
  tipVi: string;
}

export interface BookSectionGradeResult {
  skill: 'reading' | 'listening';
  correctCount: number;
  totalCount: number;
  answeredCount: number;
  accuracyPct: number;
  estimatedBand: number | null;
  questionResults: BookQuestionGradeResult[];
  breakdownByType: QuestionTypeBreakdown[];
  suggestedErrorTags: string[];
  missedVocabItems: BookVocabItem[];
}

export type SelfCheckStatus = 'correct' | 'wrong' | 'unanswered';

export interface BlankSheetBlockConfig {
  id: string;
  startQ: number;
  endQ: number;
  questionType: BookQuestionType;
  wordLimit?: string;
  options?: string[];
  multiSelect?: number;
}

export type BlankSheetPresetId =
  | 'r-p1'
  | 'r-p2'
  | 'r-p3'
  | 'r-full'
  | 'l-p1'
  | 'l-p2'
  | 'l-p3'
  | 'l-p4'
  | 'l-full';

export interface BlankSheetPresetMeta {
  id: BlankSheetPresetId;
  skill: 'reading' | 'listening';
  shortLabel: string;
  label: string;
  questionCount: number;
  startQuestion: number;
  recommendedMinutes: number;
  transferMinutes?: number;
  milestones?: BookMilestone[];
  defaultBlocks: Array<Omit<BlankSheetBlockConfig, 'id'>>;
}

export const BLANK_SHEET_PRESETS: readonly BlankSheetPresetMeta[] = [
  {
    id: 'r-p1',
    skill: 'reading',
    shortLabel: 'P1 · 15p',
    label: 'Reading Passage 1 (Q1–13)',
    questionCount: 13,
    startQuestion: 1,
    recommendedMinutes: 15,
    defaultBlocks: [
      { startQ: 1, endQ: 6, questionType: 'tfng' },
      { startQ: 7, endQ: 13, questionType: 'note_completion', wordLimit: 'ONE WORD ONLY' }
    ]
  },
  {
    id: 'r-p2',
    skill: 'reading',
    shortLabel: 'P2 · 20p',
    label: 'Reading Passage 2 (Q14–26)',
    questionCount: 13,
    startQuestion: 14,
    recommendedMinutes: 20,
    defaultBlocks: [
      { startQ: 14, endQ: 18, questionType: 'matching_info' },
      { startQ: 19, endQ: 22, questionType: 'matching_features' },
      { startQ: 23, endQ: 26, questionType: 'gap_fill', wordLimit: 'ONE WORD ONLY' }
    ]
  },
  {
    id: 'r-p3',
    skill: 'reading',
    shortLabel: 'P3 · 25p',
    label: 'Reading Passage 3 (Q27–40)',
    questionCount: 14,
    startQuestion: 27,
    recommendedMinutes: 25,
    defaultBlocks: [
      { startQ: 27, endQ: 31, questionType: 'ynng' },
      { startQ: 32, endQ: 36, questionType: 'mcq' },
      { startQ: 37, endQ: 40, questionType: 'summary_bank' }
    ]
  },
  {
    id: 'r-full',
    skill: 'reading',
    shortLabel: 'Full · 60p',
    label: 'Full Reading Test (Q1–40)',
    questionCount: 40,
    startQuestion: 1,
    recommendedMinutes: 60,
    milestones: [
      { atMinute: 15, label: 'Chốt P1 (15p)' },
      { atMinute: 35, label: 'Chốt P2 (35p)' },
      { atMinute: 60, label: 'Hết giờ P3 (60p)' }
    ],
    defaultBlocks: [
      { startQ: 1, endQ: 6, questionType: 'tfng' },
      { startQ: 7, endQ: 13, questionType: 'note_completion', wordLimit: 'ONE WORD ONLY' },
      { startQ: 14, endQ: 19, questionType: 'matching_info' },
      { startQ: 20, endQ: 26, questionType: 'gap_fill', wordLimit: 'ONE WORD ONLY' },
      { startQ: 27, endQ: 31, questionType: 'ynng' },
      { startQ: 32, endQ: 36, questionType: 'mcq' },
      { startQ: 37, endQ: 40, questionType: 'summary_bank' }
    ]
  },
  {
    id: 'l-p1',
    skill: 'listening',
    shortLabel: 'Part 1 · 8p',
    label: 'Listening Part 1 (Q1–10)',
    questionCount: 10,
    startQuestion: 1,
    recommendedMinutes: 8,
    defaultBlocks: [
      { startQ: 1, endQ: 10, questionType: 'note_completion', wordLimit: 'ONE WORD AND/OR A NUMBER' }
    ]
  },
  {
    id: 'l-p2',
    skill: 'listening',
    shortLabel: 'Part 2 · 8p',
    label: 'Listening Part 2 (Q11–20)',
    questionCount: 10,
    startQuestion: 11,
    recommendedMinutes: 8,
    defaultBlocks: [
      { startQ: 11, endQ: 15, questionType: 'mcq' },
      { startQ: 16, endQ: 20, questionType: 'matching_features' }
    ]
  },
  {
    id: 'l-p3',
    skill: 'listening',
    shortLabel: 'Part 3 · 8p',
    label: 'Listening Part 3 (Q21–30)',
    questionCount: 10,
    startQuestion: 21,
    recommendedMinutes: 8,
    defaultBlocks: [
      { startQ: 21, endQ: 26, questionType: 'mcq' },
      { startQ: 27, endQ: 30, questionType: 'matching_features' }
    ]
  },
  {
    id: 'l-p4',
    skill: 'listening',
    shortLabel: 'Part 4 · 8p',
    label: 'Listening Part 4 (Q31–40)',
    questionCount: 10,
    startQuestion: 31,
    recommendedMinutes: 8,
    defaultBlocks: [
      { startQ: 31, endQ: 40, questionType: 'note_completion', wordLimit: 'ONE WORD ONLY' }
    ]
  },
  {
    id: 'l-full',
    skill: 'listening',
    shortLabel: 'Full · 30+10p',
    label: 'Full Listening Test (Q1–40)',
    questionCount: 40,
    startQuestion: 1,
    recommendedMinutes: 30,
    transferMinutes: 10,
    milestones: [
      { atMinute: 30, label: 'Hết audio · 10p chuyển đáp án' },
      { atMinute: 40, label: 'Hết giờ làm bài' }
    ],
    defaultBlocks: [
      { startQ: 1, endQ: 10, questionType: 'note_completion', wordLimit: 'ONE WORD AND/OR A NUMBER' },
      { startQ: 11, endQ: 15, questionType: 'mcq' },
      { startQ: 16, endQ: 20, questionType: 'matching_features' },
      { startQ: 21, endQ: 26, questionType: 'mcq' },
      { startQ: 27, endQ: 30, questionType: 'matching_features' },
      { startQ: 31, endQ: 40, questionType: 'note_completion', wordLimit: 'ONE WORD ONLY' }
    ]
  }
];

export const BOOK_SHEET_WIP_STORAGE_KEY = 'vocabflow_book_sheet_wip_v1';

export interface BookSheetWipDraft {
  sheet: BookSectionSheet;
  answers: Record<number, string>;
  flagged: number[];
  startedAtMs: number | null;
  elapsedBeforePauseSec: number;
  isRunning: boolean;
  assignmentId?: string | null;
  savedAtMs: number;
}

const MAX_EXPANSIONS = 16;

function splitOutsideParens(raw: string, delimiter: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '(') depth += 1;
    else if (ch === ')' && depth > 0) depth -= 1;
    if (ch === delimiter && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

function expandOptionalParens(raw: string): string[] {
  const results: string[] = [];
  const queue: string[] = [raw];

  while (queue.length > 0 && results.length < MAX_EXPANSIONS) {
    const cur = queue.shift()!;
    const match = /\(([^()]+)\)/.exec(cur);
    if (!match) {
      const cleaned = cur.replace(/\s+/g, ' ').trim();
      if (cleaned) results.push(cleaned);
      continue;
    }
    const before = cur.slice(0, match.index);
    const inside = match[1];
    const after = cur.slice(match.index + match[0].length);

    // Without optional segment
    queue.push(`${before}${after}`);
    // With optional segment (respect slash choices inside parens, e.g. "(a/the)")
    const innerChoices = inside.split('/').map((s) => s.trim()).filter(Boolean);
    for (const choice of innerChoices.length > 0 ? innerChoices : ['']) {
      queue.push(`${before}${choice}${after}`);
    }
  }

  return Array.from(new Set(results.map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean)));
}

/**
 * Expand Cambridge answer-key notation into all accepted surface forms:
 * - "(the) museum" -> ["museum", "the museum"]
 * - "colour(s)" -> ["colour", "colours"]
 * - "19 / nineteen" -> ["19", "nineteen"]
 * - "color/colour" -> ["color", "colour"]
 */
export function expandCambridgeAnswerNotation(raw: string): string[] {
  const input = String(raw || '').trim();
  if (!input) return [];

  const slashBranches = splitOutsideParens(input, '/')
    .map((s) => s.trim())
    .filter(Boolean);

  const expanded = new Set<string>();
  for (const branch of slashBranches) {
    for (const variant of expandOptionalParens(branch)) {
      if (expanded.size >= MAX_EXPANSIONS) break;
      expanded.add(variant);
    }
    if (expanded.size >= MAX_EXPANSIONS) break;
  }

  return Array.from(expanded);
}

// --- Number, Ordinal, Currency, Percent & Date Equivalence ---

const UNITS_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19
};

const TENS_WORDS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90
};

const SCALE_WORDS: Record<string, number> = {
  hundred: 100,
  thousand: 1_000,
  million: 1_000_000,
  billion: 1_000_000_000
};

const ORDINAL_WORDS: Record<string, number> = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
  eleventh: 11,
  twelfth: 12,
  thirteenth: 13,
  fourteenth: 14,
  fifteenth: 15,
  sixteenth: 16,
  seventeenth: 17,
  eighteenth: 18,
  nineteenth: 19,
  twentieth: 20,
  'twenty-first': 21,
  'twenty first': 21,
  'twenty-second': 22,
  'twenty second': 22,
  'twenty-third': 23,
  'twenty third': 23,
  'twenty-fourth': 24,
  'twenty fourth': 24,
  'twenty-fifth': 25,
  'twenty fifth': 25,
  'twenty-sixth': 26,
  'twenty sixth': 26,
  'twenty-seventh': 27,
  'twenty seventh': 27,
  'twenty-eighth': 28,
  'twenty eighth': 28,
  'twenty-ninth': 29,
  'twenty ninth': 29,
  thirtieth: 30,
  'thirty-first': 31,
  'thirty first': 31
};

const MONTH_MAP: Record<string, string> = {
  january: 'january',
  jan: 'january',
  february: 'february',
  feb: 'february',
  march: 'march',
  mar: 'march',
  april: 'april',
  apr: 'april',
  may: 'may',
  june: 'june',
  jun: 'june',
  july: 'july',
  jul: 'july',
  august: 'august',
  aug: 'august',
  september: 'september',
  sep: 'september',
  sept: 'september',
  october: 'october',
  oct: 'october',
  november: 'november',
  nov: 'november',
  december: 'december',
  dec: 'december'
};

const ALL_NUMBER_WORDS = new Set<string>([
  ...Object.keys(UNITS_WORDS),
  ...Object.keys(TENS_WORDS),
  ...Object.keys(SCALE_WORDS),
  ...Object.keys(ORDINAL_WORDS).filter((k) => !k.includes(' '))
]);

function parseNumericValue(raw: string): number | null {
  const s = normalizeAnswer(raw, false).replace(/,/g, '');
  if (!s) return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  const ordMatch = /^(\d+)(?:st|nd|rd|th)$/.exec(s);
  if (ordMatch) {
    return Number(ordMatch[1]);
  }
  if (s in ORDINAL_WORDS) {
    return ORDINAL_WORDS[s];
  }

  // English cardinal words (e.g. "nineteen", "twenty-five", "two hundred", "one million")
  const tokens = s
    .replace(/-/g, ' ')
    .split(/\s+/)
    .filter((t) => t && t !== 'and');
  if (tokens.length === 0) return null;

  let total = 0;
  let current = 0;
  for (const tok of tokens) {
    if (tok in UNITS_WORDS) {
      current += UNITS_WORDS[tok];
    } else if (tok in TENS_WORDS) {
      current += TENS_WORDS[tok];
    } else if (tok === 'hundred') {
      current = (current === 0 ? 1 : current) * 100;
    } else if (tok === 'thousand' || tok === 'million' || tok === 'billion') {
      total += (current === 0 ? 1 : current) * SCALE_WORDS[tok];
      current = 0;
    } else {
      return null;
    }
  }
  return total + current;
}

function parseCurrency(raw: string): { unit: string; value: number } | null {
  const s = raw.trim().toLowerCase().replace(/,/g, '');
  const symMatch = /^(£|\$|€)\s*(\d+(?:\.\d+)?)$/.exec(s);
  if (symMatch) {
    const unit = symMatch[1] === '£' ? 'gbp' : symMatch[1] === '$' ? 'usd' : 'eur';
    return { unit, value: Number(symMatch[2]) };
  }
  const wordMatch = /^(.+?)\s+(pounds?|dollars?|euros?|gbp|usd|eur)$/.exec(s);
  if (wordMatch) {
    const val = parseNumericValue(wordMatch[1]);
    if (val === null) return null;
    const rawUnit = wordMatch[2];
    const unit = rawUnit.startsWith('pound') || rawUnit === 'gbp'
      ? 'gbp'
      : rawUnit.startsWith('dollar') || rawUnit === 'usd'
        ? 'usd'
        : 'eur';
    return { unit, value: val };
  }
  return null;
}

function parsePercent(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/,/g, '');
  const m = /^(.+?)\s*(%|percent|per\s+cent)$/.exec(s);
  if (!m) return null;
  return parseNumericValue(m[1]);
}

function parseSimpleDate(raw: string): { day: number; month: string } | null {
  const s = normalizeAnswer(raw, false).replace(/,/g, '');
  const parts = s.split(/\s+/).filter((p) => p && p !== 'of');
  if (parts.length !== 2) return null;

  const [a, b] = parts;
  if (a in MONTH_MAP) {
    const day = parseNumericValue(b);
    if (day !== null && day >= 1 && day <= 31 && Number.isInteger(day)) {
      return { day, month: MONTH_MAP[a] };
    }
  }
  if (b in MONTH_MAP) {
    const day = parseNumericValue(a);
    if (day !== null && day >= 1 && day <= 31 && Number.isInteger(day)) {
      return { day, month: MONTH_MAP[b] };
    }
  }
  return null;
}

function parseSimpleTime(raw: string): { hour: number; minute: number } | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  const m = /^(\d{1,2})[.:](\d{2})(?:\s*(?:am|pm|a\.m\.|p\.m\.))?$/.exec(s);
  if (m) {
    const hour = Number(m[1]);
    const minute = Number(m[2]);
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) return { hour, minute };
  }
  const halfMatch = /^(?:half(?:\s+past)?|½|3½)\s*(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)?$/.exec(s);
  if (halfMatch) {
    if (s.startsWith('3½')) return { hour: 3, minute: 30 };
    if (halfMatch[1]) {
      const h = parseNumericValue(halfMatch[1]);
      if (h !== null && h >= 1 && h <= 12 && Number.isInteger(h)) return { hour: h, minute: 30 };
    }
  }
  const wordsMatch = /^(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[\s-]+thirty$/.exec(s);
  if (wordsMatch) {
    const h = parseNumericValue(wordsMatch[1]);
    if (h !== null) return { hour: h, minute: 30 };
  }
  return null;
}

export function areEquivalentNumericOrDate(a: string, b: string): boolean {
  // Exact comma-stripped numeric compare (e.g. "1,500" == "1500") or word <-> digit
  const na = parseNumericValue(a);
  const nb = parseNumericValue(b);
  if (na !== null && nb !== null && na === nb) return true;

  // Spaced phone numbers (e.g. "0412 665 903" == "0412665903")
  if (PHONE_NUMBER_RE.test(a.trim()) && PHONE_NUMBER_RE.test(b.trim())) {
    const da = a.replace(/\D/g, '');
    const db = b.replace(/\D/g, '');
    if (da && da === db) return true;
  }

  // Times (e.g. "3.30" == "3:30" == "half 3" == "three thirty" == "3½")
  const ta = parseSimpleTime(a);
  const tb = parseSimpleTime(b);
  if (ta && tb && ta.hour === tb.hour && ta.minute === tb.minute) return true;

  // Currency (e.g. "£15" == "15 pounds" == "fifteen pounds")
  const ca = parseCurrency(a);
  const cb = parseCurrency(b);
  if (ca && cb && ca.unit === cb.unit && ca.value === cb.value) return true;

  // Percentage (e.g. "50%" == "50 percent" == "50 per cent")
  const pa = parsePercent(a);
  const pb = parsePercent(b);
  if (pa !== null && pb !== null && pa === pb) return true;

  // Dates (e.g. "14 June" == "June 14" == "14th June")
  const da = parseSimpleDate(a);
  const db = parseSimpleDate(b);
  if (da && db && da.day === db.day && da.month === db.month) return true;

  return false;
}

// --- IELTS Word Limit Parser & Token Counter ---

export interface ParsedWordLimit {
  maxWords: number;
  allowNumber: boolean;
  maxNumbers: number;
  numbersOnly: boolean;
  label: string;
}

const LIMIT_WORD_TO_INT: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  '1': 1,
  '2': 2,
  '3': 3,
  '4': 4
};

export function parseWordLimit(wordLimit?: string): ParsedWordLimit | null {
  const raw = (wordLimit ?? '').trim();
  if (!raw) return null;
  const upper = raw.toUpperCase().replace(/\s+/g, ' ');

  if (/^A NUMBER ONLY$/.test(upper) || /^ONE NUMBER ONLY$/.test(upper)) {
    return { maxWords: 0, allowNumber: true, maxNumbers: 1, numbersOnly: true, label: upper };
  }

  const allowNumber = upper.includes('AND/OR A NUMBER') || upper.includes('OR A NUMBER');
  const maxMatch = /(?:NO MORE THAN\s+)?(ONE|TWO|THREE|FOUR|1|2|3|4)\s+WORDS?/.exec(upper);
  if (maxMatch) {
    const n = LIMIT_WORD_TO_INT[maxMatch[1].toLowerCase()] ?? 1;
    return {
      maxWords: n,
      allowNumber,
      maxNumbers: allowNumber ? 1 : 0,
      numbersOnly: false,
      label: upper
    };
  }

  return null;
}

function isNumericToken(token: string): boolean {
  const clean = token.replace(/,/g, '').replace(/[()]/g, '');
  return /^(?:£|\$|€)?\d+(?:[.:/]\d+)?(?:%|st|nd|rd|th|am|pm|kg|km|cm|mm|m|g|l|p)?$/i.test(clean);
}

const UK_POSTCODE_RE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;
const PHONE_NUMBER_RE = /^\+?\d[\d\s\-()]{5,}\d$/;
const UNICODE_FRACTION_RE = /^(?:\d+\s*)?[¼½¾]$/;
const SPOKEN_TIME_RE =
  /^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[\s-]+thirty$|^half(?:\s+past)?\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)$/i;

export function countIeltsTokens(raw: string): { wordCount: number; numberCount: number; totalCount: number } {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[’‘]/g, "'")
    .replace(/^[.,!?;:"()[\]{}]+|[.,!?;:"()[\]{}]+$/g, '');
  if (!cleaned) return { wordCount: 0, numberCount: 0, totalCount: 0 };

  // UK alphanumeric postcodes (e.g. "DW30 7YZ" / "DW307YZ"), phone numbers ("0412 665 903"),
  // Unicode fractions ("½", "3½"), and official IELTS spoken clock times ("two thirty", "half 3")
  // count as 1 number token per Cambridge answer-key conventions.
  if (
    UK_POSTCODE_RE.test(cleaned) ||
    PHONE_NUMBER_RE.test(cleaned) ||
    UNICODE_FRACTION_RE.test(cleaned) ||
    SPOKEN_TIME_RE.test(cleaned)
  ) {
    return { wordCount: 0, numberCount: 1, totalCount: 1 };
  }

  // Treat "per cent" as 1 token when preceded by a number? Keep standard whitespace split.
  const parts = cleaned.split(/\s+/).filter(Boolean);
  let wordCount = 0;
  let numberCount = 0;
  for (const part of parts) {
    const stripped = part.replace(/^[.,!?;:"'()[\]{}]+|[.,!?;:"'()[\]{}]+$/g, '');
    if (!stripped) continue;
    if (isNumericToken(stripped)) {
      numberCount += 1;
    } else {
      wordCount += 1;
    }
  }
  return { wordCount, numberCount, totalCount: wordCount + numberCount };
}

export interface WordLimitCheck {
  ok: boolean;
  wordCount: number;
  numberCount: number;
  limitLabel?: string;
  parsed: ParsedWordLimit | null;
  reasonVi?: string;
}

export function checkWordLimit(raw: string, wordLimit?: string): WordLimitCheck {
  const counts = countIeltsTokens(raw);
  const parsed = parseWordLimit(wordLimit);
  if (!parsed) {
    return { ok: true, wordCount: counts.wordCount, numberCount: counts.numberCount, parsed: null };
  }
  if (counts.totalCount === 0) {
    return {
      ok: true,
      wordCount: 0,
      numberCount: 0,
      limitLabel: parsed.label,
      parsed
    };
  }

  if (parsed.numbersOnly) {
    const validNum =
      parseNumericValue(raw) !== null || parseCurrency(raw) !== null || parsePercent(raw) !== null;
    return {
      ok: validNum && counts.numberCount <= 1,
      wordCount: counts.wordCount,
      numberCount: counts.numberCount,
      limitLabel: parsed.label,
      parsed,
      reasonVi:
        validNum && counts.numberCount <= 1
          ? undefined
          : `Giới hạn là ${parsed.label} — chỉ nhập một con số.`
    };
  }

  if (!parsed.allowNumber) {
    // Allow written-out number words as words, or reject digit tokens if strictly words only
    const ok = counts.numberCount === 0 && counts.wordCount <= parsed.maxWords;
    return {
      ok,
      wordCount: counts.wordCount,
      numberCount: counts.numberCount,
      limitLabel: parsed.label,
      parsed,
      reasonVi: ok
        ? undefined
        : counts.numberCount > 0
          ? `Giới hạn ${parsed.label} không cho phép dùng chữ số.`
          : `Vượt giới hạn ${parsed.label} (bạn gõ ${counts.wordCount} từ).`
    };
  }

  // AND/OR A NUMBER: e.g. ONE WORD AND/OR A NUMBER -> up to 1 word AND up to 1 number.
  // Also accept written-out cardinal/ordinal word (e.g. "nineteen") cleanly.
  const ok = counts.wordCount <= parsed.maxWords && counts.numberCount <= parsed.maxNumbers;
  return {
    ok,
    wordCount: counts.wordCount,
    numberCount: counts.numberCount,
    limitLabel: parsed.label,
    parsed,
    reasonVi: ok
      ? undefined
      : counts.numberCount > parsed.maxNumbers
        ? `Giới hạn ${parsed.label}: tối đa ${parsed.maxNumbers} con số.`
        : `Vượt giới hạn ${parsed.label} (bạn gõ ${counts.wordCount} từ).`
  };
}

export function isSingleNumberWord(raw: string): boolean {
  const lower = normalizeAnswer(raw, false).replace(/-/g, ' ');
  return lower.split(/\s+/).every((t) => ALL_NUMBER_WORDS.has(t));
}

// --- Grading Engine ---

function normalizeTfng(raw: string): 'TRUE' | 'FALSE' | 'NOT GIVEN' | 'YES' | 'NO' | '' {
  const clean = normalizeAnswer(raw, true).toUpperCase();
  if (!clean) return '';
  if (clean === 'T' || clean === 'TRUE') return 'TRUE';
  if (clean === 'F' || clean === 'FALSE') return 'FALSE';
  if (clean === 'NG' || clean === 'NOT GIVEN' || clean === 'NOTGIVEN') return 'NOT GIVEN';
  if (clean === 'Y' || clean === 'YES') return 'YES';
  if (clean === 'N' || clean === 'NO') return 'NO';
  return '';
}

function normalizeLettersSet(raw: string): string[] {
  const upper = String(raw || '').toUpperCase().trim();
  if (!upper) return [];
  const tokens = upper
    .split(/[\s,/&+]+/)
    .map((t) => t.replace(/[^A-Z]/g, ''))
    .filter(Boolean);
  return Array.from(new Set(tokens)).sort();
}

export function formatAcceptedDisplay(item: BookAnswerKeyItem): string {
  if (item.multiSelect && item.multiSelect > 1) {
    return item.acceptedAnswers.join(' / ');
  }
  return item.acceptedAnswers.slice(0, 3).join(' / ');
}

export function gradeBookAnswer(
  item: BookAnswerKeyItem,
  rawUserAnswer: string
): BookQuestionGradeResult {
  const userTrimmed = String(rawUserAnswer || '').trim();
  const displayAccepted = formatAcceptedDisplay(item);

  if (!userTrimmed) {
    return {
      questionNumber: item.questionNumber,
      questionType: item.questionType,
      userAnswer: '',
      isCorrect: false,
      isUnanswered: true,
      matchedCanonical: null,
      displayAccepted,
      reasonCode: 'unanswered',
      reasonVi: 'Bạn bỏ trống câu này.',
      item
    };
  }

  // 1. TRUE / FALSE / NOT GIVEN
  if (item.questionType === 'tfng') {
    const u = normalizeTfng(userTrimmed);
    if (u === 'YES' || u === 'NO') {
      return {
        questionNumber: item.questionNumber,
        questionType: item.questionType,
        userAnswer: userTrimmed.toUpperCase(),
        isCorrect: false,
        isUnanswered: false,
        matchedCanonical: null,
        displayAccepted,
        reasonCode: 'wrong_construct_tfng',
        reasonVi: 'Dạng T/F/NG phải dùng TRUE / FALSE / NOT GIVEN (không dùng YES / NO).',
        item
      };
    }
    const accepted = item.acceptedAnswers.map((a) => normalizeTfng(a));
    const ok = Boolean(u) && accepted.includes(u);
    return {
      questionNumber: item.questionNumber,
      questionType: item.questionType,
      userAnswer: u || userTrimmed.toUpperCase(),
      isCorrect: ok,
      isUnanswered: false,
      matchedCanonical: ok ? u : null,
      displayAccepted,
      reasonCode: ok ? 'exact' : 'incorrect',
      item
    };
  }

  // 2. YES / NO / NOT GIVEN
  if (item.questionType === 'ynng') {
    const u = normalizeTfng(userTrimmed);
    if (u === 'TRUE' || u === 'FALSE') {
      return {
        questionNumber: item.questionNumber,
        questionType: item.questionType,
        userAnswer: userTrimmed.toUpperCase(),
        isCorrect: false,
        isUnanswered: false,
        matchedCanonical: null,
        displayAccepted,
        reasonCode: 'wrong_construct_ynng',
        reasonVi: 'Dạng Y/N/NG phải dùng YES / NO / NOT GIVEN (không dùng TRUE / FALSE).',
        item
      };
    }
    const accepted = item.acceptedAnswers.map((a) => normalizeTfng(a));
    const ok = Boolean(u) && accepted.includes(u);
    return {
      questionNumber: item.questionNumber,
      questionType: item.questionType,
      userAnswer: u || userTrimmed.toUpperCase(),
      isCorrect: ok,
      isUnanswered: false,
      matchedCanonical: ok ? u : null,
      displayAccepted,
      reasonCode: ok ? 'exact' : 'incorrect',
      item
    };
  }

  // 3. Matching Headings (lowercase Roman numerals)
  if (item.questionType === 'heading_match') {
    const u = normalizeAnswer(userTrimmed, true).toLowerCase();
    const accepted = item.acceptedAnswers.map((a) => normalizeAnswer(a, true).toLowerCase());
    const ok = Boolean(u) && accepted.includes(u);
    return {
      questionNumber: item.questionNumber,
      questionType: item.questionType,
      userAnswer: u,
      isCorrect: ok,
      isUnanswered: false,
      matchedCanonical: ok ? u : null,
      displayAccepted,
      reasonCode: ok ? 'exact' : 'incorrect',
      item
    };
  }

  // 4. Letter-choice types: matching_info, matching_features, summary_bank, mcq
  if (
    item.questionType === 'matching_info' ||
    item.questionType === 'matching_features' ||
    item.questionType === 'summary_bank' ||
    item.questionType === 'mcq'
  ) {
    if (item.multiSelect && item.multiSelect > 1) {
      const uSet = normalizeLettersSet(userTrimmed);
      const uKey = uSet.join(',');
      const ok = item.acceptedAnswers.some(
        (ans) => normalizeLettersSet(ans).join(',') === uKey
      );
      return {
        questionNumber: item.questionNumber,
        questionType: item.questionType,
        userAnswer: uKey,
        isCorrect: ok,
        isUnanswered: false,
        matchedCanonical: ok ? uKey : null,
        displayAccepted,
        reasonCode: ok ? 'exact' : 'incorrect',
        reasonVi:
          !ok && uSet.length !== item.multiSelect
            ? `Câu này yêu cầu chọn đúng ${item.multiSelect} đáp án.`
            : undefined,
        item
      };
    }

    const u = userTrimmed.toUpperCase().replace(/[^A-Z]/g, '');
    const accepted = item.acceptedAnswers.map((a) => a.toUpperCase().replace(/[^A-Z]/g, ''));
    const ok = Boolean(u) && accepted.includes(u);
    return {
      questionNumber: item.questionNumber,
      questionType: item.questionType,
      userAnswer: u || userTrimmed.toUpperCase(),
      isCorrect: ok,
      isUnanswered: false,
      matchedCanonical: ok ? u : null,
      displayAccepted,
      reasonCode: ok ? 'exact' : 'incorrect',
      item
    };
  }

  // 5. Text completion types: gap_fill, note_completion
  const limitCheck = checkWordLimit(userTrimmed, item.wordLimit);
  if (!limitCheck.ok) {
    return {
      questionNumber: item.questionNumber,
      questionType: item.questionType,
      userAnswer: userTrimmed,
      isCorrect: false,
      isUnanswered: false,
      matchedCanonical: null,
      displayAccepted,
      reasonCode: 'word_limit_exceeded',
      reasonVi: limitCheck.reasonVi,
      item
    };
  }

  const uNorm = normalizeAnswer(userTrimmed, false);
  const uNoHyphen = normalizeAnswer(userTrimmed, true);

  const candidates = new Set<string>();
  for (const rawAcc of item.acceptedAnswers) {
    for (const expanded of expandCambridgeAnswerNotation(rawAcc)) {
      candidates.add(expanded);
    }
  }

  for (const cand of candidates) {
    const cNorm = normalizeAnswer(cand, false);
    const cNoHyphen = normalizeAnswer(cand, true);
    if (uNorm === cNorm || uNoHyphen === cNoHyphen) {
      return {
        questionNumber: item.questionNumber,
        questionType: item.questionType,
        userAnswer: userTrimmed,
        isCorrect: true,
        isUnanswered: false,
        matchedCanonical: cand,
        displayAccepted,
        reasonCode: 'exact',
        item
      };
    }
  }

  for (const cand of candidates) {
    if (areUsUkVariants(userTrimmed, cand)) {
      return {
        questionNumber: item.questionNumber,
        questionType: item.questionType,
        userAnswer: userTrimmed,
        isCorrect: true,
        isUnanswered: false,
        matchedCanonical: cand,
        displayAccepted,
        reasonCode: 'variant',
        reasonVi: 'Đúng (biến thể chính tả Anh – Mỹ).',
        item
      };
    }
    if (areEquivalentNumericOrDate(userTrimmed, cand)) {
      return {
        questionNumber: item.questionNumber,
        questionType: item.questionType,
        userAnswer: userTrimmed,
        isCorrect: true,
        isUnanswered: false,
        matchedCanonical: cand,
        displayAccepted,
        reasonCode: 'variant',
        reasonVi: 'Đúng (biến thể số / ngày / tiền tệ).',
        item
      };
    }
  }

  return {
    questionNumber: item.questionNumber,
    questionType: item.questionType,
    userAnswer: userTrimmed,
    isCorrect: false,
    isUnanswered: false,
    matchedCanonical: null,
    displayAccepted,
    reasonCode: 'incorrect',
    item
  };
}

/**
 * Reference Academic IELTS 40-question raw score -> band estimate.
 * Treated strictly as an approximate diagnostic guide (Cambridge conversion varies slightly per test).
 */
export function estimateAcademicBand(
  skill: 'reading' | 'listening',
  rawScore: number,
  totalQuestions: number
): number | null {
  if (totalQuestions !== 40) return null;
  const s = Math.max(0, Math.min(40, Math.round(rawScore)));
  if (skill === 'reading') {
    if (s >= 39) return 9.0;
    if (s >= 37) return 8.5;
    if (s >= 35) return 8.0;
    if (s >= 33) return 7.5;
    if (s >= 30) return 7.0;
    if (s >= 27) return 6.5;
    if (s >= 23) return 6.0;
    if (s >= 19) return 5.5;
    if (s >= 15) return 5.0;
    if (s >= 13) return 4.5;
    if (s >= 10) return 4.0;
    if (s >= 8) return 3.5;
    if (s >= 6) return 3.0;
    if (s >= 4) return 2.5;
    return 2.0;
  }

  // Listening
  if (s >= 39) return 9.0;
  if (s >= 37) return 8.5;
  if (s >= 35) return 8.0;
  if (s >= 32) return 7.5;
  if (s >= 30) return 7.0;
  if (s >= 26) return 6.5;
  if (s >= 23) return 6.0;
  if (s >= 18) return 5.5;
  if (s >= 16) return 5.0;
  if (s >= 13) return 4.5;
  if (s >= 10) return 4.0;
  if (s >= 8) return 3.5;
  if (s >= 6) return 3.0;
  if (s >= 4) return 2.5;
  return 2.0;
}

export function gradeBookSection(
  sheet: BookSectionSheet,
  answers: Record<number, string>,
  options?: {
    selfCheckMap?: Record<number, SelfCheckStatus>;
    officialKeyOverrides?: Record<number, string>;
    flagged?: readonly number[];
  }
): BookSectionGradeResult {
  const selfCheckMap = options?.selfCheckMap;
  const officialKeyOverrides = options?.officialKeyOverrides;
  const flaggedSet = new Set(options?.flagged ?? []);

  // Pre-compute either-order pools keyed by item.eitherOrderGroup
  const eitherOrderState = new Map<
    string,
    { remainingPool: string[]; fullSet: Set<string>; displayAccepted: string }
  >();
  if (!sheet.isBlankSelfCheck) {
    const grouped = new Map<string, BookAnswerKeyItem[]>();
    for (const it of sheet.items) {
      if (!it.eitherOrderGroup) continue;
      const arr = grouped.get(it.eitherOrderGroup) ?? [];
      arr.push(it);
      grouped.set(it.eitherOrderGroup, arr);
    }
    for (const [groupKey, groupItems] of grouped.entries()) {
      groupItems.sort((a, b) => a.questionNumber - b.questionNumber);
      const pool = groupItems[0].acceptedAnswers
        .map((a) => a.toUpperCase().replace(/[^A-Z]/g, ''))
        .filter(Boolean);
      eitherOrderState.set(groupKey, {
        remainingPool: [...pool],
        fullSet: new Set(pool),
        displayAccepted: `${pool.join(', ')} (không phân biệt thứ tự)`
      });
    }
  }

  // Sort evaluation order for either-order consistency while preserving output order
  const resultByQ = new Map<number, BookQuestionGradeResult>();
  const orderedForEval = [...sheet.items].sort((a, b) => a.questionNumber - b.questionNumber);
  for (const item of orderedForEval) {
    const userRaw = answers[item.questionNumber] ?? '';
    if (sheet.isBlankSelfCheck) {
      const status = selfCheckMap?.[item.questionNumber] ?? (userRaw.trim() ? 'wrong' : 'unanswered');
      const isUnanswered = status === 'unanswered' && !userRaw.trim();
      const isCorrect = status === 'correct';
      const overrideKey = officialKeyOverrides?.[item.questionNumber]?.trim();
      resultByQ.set(item.questionNumber, {
        questionNumber: item.questionNumber,
        questionType: item.questionType,
        userAnswer: userRaw.trim(),
        isCorrect,
        isUnanswered,
        matchedCanonical: isCorrect ? userRaw.trim() || overrideKey || null : null,
        displayAccepted: overrideKey || (isCorrect ? userRaw.trim() : ''),
        reasonCode: isCorrect ? 'exact' : isUnanswered ? 'unanswered' : 'incorrect',
        reasonVi: isUnanswered ? 'Bạn bỏ trống câu này.' : undefined,
        item
      });
      continue;
    }

    if (item.eitherOrderGroup) {
      const state = eitherOrderState.get(item.eitherOrderGroup)!;
      const userTrimmed = String(userRaw || '').trim();
      if (!userTrimmed) {
        resultByQ.set(item.questionNumber, {
          questionNumber: item.questionNumber,
          questionType: item.questionType,
          userAnswer: '',
          isCorrect: false,
          isUnanswered: true,
          matchedCanonical: null,
          displayAccepted: state.displayAccepted,
          reasonCode: 'unanswered',
          reasonVi: 'Bạn bỏ trống câu này.',
          item
        });
        continue;
      }

      const u = userTrimmed.toUpperCase().replace(/[^A-Z]/g, '');
      const poolIdx = state.remainingPool.indexOf(u);
      if (poolIdx >= 0) {
        state.remainingPool.splice(poolIdx, 1);
        resultByQ.set(item.questionNumber, {
          questionNumber: item.questionNumber,
          questionType: item.questionType,
          userAnswer: u,
          isCorrect: true,
          isUnanswered: false,
          matchedCanonical: u,
          displayAccepted: state.displayAccepted,
          reasonCode: 'exact',
          item
        });
      } else if (state.fullSet.has(u)) {
        resultByQ.set(item.questionNumber, {
          questionNumber: item.questionNumber,
          questionType: item.questionType,
          userAnswer: u,
          isCorrect: false,
          isUnanswered: false,
          matchedCanonical: null,
          displayAccepted: state.displayAccepted,
          reasonCode: 'incorrect',
          reasonVi: 'Trùng đáp án với câu cùng cặp (mỗi chữ cái chỉ được tính 1 lần).',
          item
        });
      } else {
        resultByQ.set(item.questionNumber, {
          questionNumber: item.questionNumber,
          questionType: item.questionType,
          userAnswer: u || userTrimmed.toUpperCase(),
          isCorrect: false,
          isUnanswered: false,
          matchedCanonical: null,
          displayAccepted: state.displayAccepted,
          reasonCode: 'incorrect',
          item
        });
      }
      continue;
    }

    resultByQ.set(item.questionNumber, gradeBookAnswer(item, userRaw));
  }

  const questionResults: BookQuestionGradeResult[] = sheet.items.map(
    (item) => resultByQ.get(item.questionNumber)!
  );

  const totalCount = questionResults.length;
  const correctCount = questionResults.filter((r) => r.isCorrect).length;
  const answeredCount = questionResults.filter((r) => !r.isUnanswered).length;
  const accuracyPct = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

  // Group breakdown by questionType sorted weakest-first
  const typeBuckets = new Map<BookQuestionType, { correct: number; total: number }>();
  for (const r of questionResults) {
    const b = typeBuckets.get(r.questionType) ?? { correct: 0, total: 0 };
    b.total += 1;
    if (r.isCorrect) b.correct += 1;
    typeBuckets.set(r.questionType, b);
  }

  const breakdownByType: QuestionTypeBreakdown[] = Array.from(typeBuckets.entries())
    .map(([questionType, stats]) => {
      const meta = BOOK_QUESTION_TYPE_META[questionType];
      return {
        questionType,
        label: meta.label,
        shortLabel: meta.shortLabel,
        correct: stats.correct,
        total: stats.total,
        accuracyPct: stats.total > 0 ? Math.round((stats.correct / stats.total) * 100) : 0,
        tipVi: meta.tipVi
      };
    })
    .sort((a, b) => a.accuracyPct - b.accuracyPct || b.total - a.total);

  // Suggest top 1-3 error tags from weakest types with misses
  const tagSet = new Set<string>();
  for (const b of breakdownByType) {
    if (b.correct < b.total) {
      tagSet.add(BOOK_QUESTION_TYPE_META[b.questionType].errorTagBySkill[sheet.skill]);
    }
    if (tagSet.size >= 3) break;
  }

  // Deduplicate missed / flagged vocab items
  const vocabSeen = new Set<string>();
  const missedVocabItems: BookVocabItem[] = [];
  for (const r of questionResults) {
    if (r.isCorrect && !flaggedSet.has(r.questionNumber)) continue;
    for (const v of r.item.vocabToSave ?? []) {
      const key = v.word.trim().toLowerCase();
      if (!key || vocabSeen.has(key)) continue;
      vocabSeen.add(key);
      missedVocabItems.push({
        word: v.word.trim(),
        meaningVi: v.meaningVi.trim(),
        ...(v.paraphraseInQuestion ? { paraphraseInQuestion: v.paraphraseInQuestion.trim() } : {})
      });
    }
  }

  return {
    skill: sheet.skill,
    correctCount,
    totalCount,
    answeredCount,
    accuracyPct,
    estimatedBand: estimateAcademicBand(sheet.skill, correctCount, totalCount),
    questionResults,
    breakdownByType,
    suggestedErrorTags: Array.from(tagSet),
    missedVocabItems
  };
}

// --- Canonical 40-question Book Section Slicing ---

const SLICE_DEFS: Record<
  BookSectionSliceId,
  {
    skill: 'reading' | 'listening';
    startQ: number;
    endQ: number;
    titlePart: string;
    shortLabel: string;
    rangeLabel: string;
    recommendedMinutes: number;
    transferMinutes?: number;
    badge?: string;
    milestones?: BookMilestone[];
  }
> = {
  'r-p1': {
    skill: 'reading',
    startQ: 1,
    endQ: 13,
    titlePart: 'Passage 1',
    shortLabel: 'Passage 1',
    rangeLabel: 'Q1–13',
    recommendedMinutes: 15
  },
  'r-p2': {
    skill: 'reading',
    startQ: 14,
    endQ: 26,
    titlePart: 'Passage 2',
    shortLabel: 'Passage 2',
    rangeLabel: 'Q14–26',
    recommendedMinutes: 20
  },
  'r-p3': {
    skill: 'reading',
    startQ: 27,
    endQ: 40,
    titlePart: 'Passage 3',
    shortLabel: 'Passage 3',
    rangeLabel: 'Q27–40',
    recommendedMinutes: 25
  },
  'r-p12': {
    skill: 'reading',
    startQ: 1,
    endQ: 26,
    titlePart: 'Passage 1 + 2',
    shortLabel: 'Passage 1 + 2',
    rangeLabel: 'Q1–26',
    recommendedMinutes: 35,
    badge: '🏆 Cúp tuần'
  },
  'r-full': {
    skill: 'reading',
    startQ: 1,
    endQ: 40,
    titlePart: 'Full Reading Test',
    shortLabel: 'Full Reading Test',
    rangeLabel: 'Q1–40',
    recommendedMinutes: 60,
    badge: '🏆 Cúp tuần · Band',
    milestones: [
      { atMinute: 15, label: 'Chốt P1 (15p)' },
      { atMinute: 35, label: 'Chốt P2 (35p)' },
      { atMinute: 60, label: 'Hết giờ P3 (60p)' }
    ]
  },
  'l-p12': {
    skill: 'listening',
    startQ: 1,
    endQ: 20,
    titlePart: 'Part 1 + 2',
    shortLabel: 'Part 1 + 2',
    rangeLabel: 'Q1–20',
    recommendedMinutes: 20
  },
  'l-p34': {
    skill: 'listening',
    startQ: 21,
    endQ: 40,
    titlePart: 'Part 3 + 4',
    shortLabel: 'Part 3 + 4',
    rangeLabel: 'Q21–40',
    recommendedMinutes: 20
  },
  'l-full': {
    skill: 'listening',
    startQ: 1,
    endQ: 40,
    titlePart: 'Full Listening Test',
    shortLabel: 'Full Listening Test',
    rangeLabel: 'Q1–40',
    recommendedMinutes: 30,
    transferMinutes: 10,
    badge: '🏆 Cúp tuần · Band',
    milestones: [
      { atMinute: 30, label: 'Hết audio · 10p chuyển đáp án' },
      { atMinute: 40, label: 'Hết giờ làm bài' }
    ]
  }
};

export function getAvailableSlicesForSection(fullSection: BookSectionSheet): BookSectionSliceOption[] {
  if (fullSection.items.length !== 40) return [];
  const ids: BookSectionSliceId[] =
    fullSection.skill === 'reading'
      ? ['r-p1', 'r-p2', 'r-p3', 'r-p12', 'r-full']
      : ['l-p12', 'l-p34', 'l-full'];
  return ids.map((id) => {
    const def = SLICE_DEFS[id];
    return {
      id,
      label: `${def.shortLabel} (${def.rangeLabel})`,
      shortLabel: def.shortLabel,
      rangeLabel: def.rangeLabel,
      recommendedMinutes: def.recommendedMinutes,
      ...(def.transferMinutes ? { transferMinutes: def.transferMinutes } : {}),
      ...(def.badge ? { badge: def.badge } : {})
    };
  });
}

export function buildBookSubSection(
  fullSection: BookSectionSheet,
  sliceId: BookSectionSliceId
): BookSectionSheet {
  const def = SLICE_DEFS[sliceId];
  const isFull = sliceId.endsWith('-full');
  const slicedItems = fullSection.items.filter(
    (it) => it.questionNumber >= def.startQ && it.questionNumber <= def.endQ
  );
  const shortBook = fullSection.bookTitle.replace(/^Cambridge IELTS (\d+).*/, 'Cambridge $1');
  const skillLabel = fullSection.skill === 'reading' ? 'Reading' : 'Listening';
  const label =
    fullSection.testNumber > 0
      ? `${shortBook} · Test ${fullSection.testNumber} · ${skillLabel} — ${def.titlePart}`
      : `${fullSection.label} — ${def.titlePart}`;

  const tip = fullSection.sliceStrategyTipsVi?.[sliceId] ?? fullSection.strategyTipVi;

  return {
    ...fullSection,
    sectionId: isFull ? fullSection.sectionId : `${fullSection.sectionId}--${sliceId}`,
    label,
    recommendedMinutes: def.recommendedMinutes,
    ...(def.transferMinutes ? { transferMinutes: def.transferMinutes } : { transferMinutes: undefined }),
    ...(def.milestones ? { milestones: def.milestones } : { milestones: undefined }),
    ...(tip ? { strategyTipVi: tip } : {}),
    items: slicedItems
  };
}

// --- 1-Tap Cam → App Repair Drill Resolver ---

export type BookRepairDrillTarget =
  | {
      kind: 'reading_passage';
      questionTypeFilter: 'tfng' | 'gap_fill';
      ctaLabel: string;
      descriptionVi: string;
    }
  | {
      kind: 'sentence_lab';
      ctaLabel: string;
      descriptionVi: string;
    }
  | {
      kind: 'paraphrase_65';
      ctaLabel: string;
      descriptionVi: string;
    }
  | {
      kind: 'listening_distractors';
      partFilter: 'part3' | 'part4' | 'all';
      bandFilter: '6.0-6.5';
      ctaLabel: string;
      descriptionVi: string;
    }
  | {
      kind: 'dictation_cam_listening';
      ctaLabel: string;
      descriptionVi: string;
    };

export function resolveBookRepairDrill(
  questionType: BookQuestionType,
  skill: 'reading' | 'listening',
  sectionId?: string
): BookRepairDrillTarget {
  if (questionType === 'tfng') {
    return {
      kind: 'reading_passage',
      questionTypeFilter: 'tfng',
      ctaLabel: 'Vá lỗi T/F/NG trên app →',
      descriptionVi: 'Mở ngay Reading micro-passage lọc sẵn dạng T/F/NG để rèn ranh giới FALSE vs NOT GIVEN.'
    };
  }
  if (questionType === 'ynng') {
    return {
      kind: 'sentence_lab',
      ctaLabel: 'Mở Sentence Lab →',
      descriptionVi: 'Rèn đọc hiểu câu phức, quy chiếu đại từ và sắc thái quan điểm tác giả.'
    };
  }
  if (questionType === 'mcq') {
    if (skill === 'listening') {
      const partFilter: 'part3' | 'part4' | 'all' =
        sectionId?.includes('l-p34') ? 'part3' : 'all';
      return {
        kind: 'listening_distractors',
        partFilter,
        bandFilter: '6.0-6.5',
        ctaLabel: 'Luyện Bẫy Listening Part 3–4 →',
        descriptionVi: 'Tập trung bắt bẫy tự sửa ý, bác bỏ quan điểm và loại trừ điều kiện.'
      };
    }
    return {
      kind: 'paraphrase_65',
      ctaLabel: 'Luyện Paraphrase Match 6.5 →',
      descriptionVi: 'Tăng tốc nhận diện từ đồng nghĩa & cách diễn đạt lại ở mức Band 6.5.'
    };
  }
  if (questionType === 'gap_fill' || questionType === 'note_completion') {
    if (skill === 'listening') {
      return {
        kind: 'dictation_cam_listening',
        ctaLabel: 'Luyện Dictation (Cam Listening) →',
        descriptionVi: 'Chép chính tả trực tiếp các từ dễ sai từ deck Cam Listening — Spelling & Traps.'
      };
    }
    return {
      kind: 'reading_passage',
      questionTypeFilter: 'gap_fill',
      ctaLabel: 'Luyện Reading Điền từ →',
      descriptionVi: 'Mở ngay Reading micro-passage lọc sẵn dạng điền từ & giới hạn số từ.'
    };
  }
  return {
    kind: 'paraphrase_65',
    ctaLabel: 'Luyện Paraphrase Match 6.5 →',
    descriptionVi: 'Khớp cặp đồng nghĩa / paraphrase học thuật thường gặp trong Matching & Heading.'
  };
}

// --- Blank Timed Sheet Builder ---

export interface BuildBlankSheetConfig {
  presetId: BlankSheetPresetId;
  bookTitle?: string;
  blocks?: BlankSheetBlockConfig[];
}

export function buildBlankTimedSheet(config: BuildBlankSheetConfig): BookSectionSheet {
  const preset =
    BLANK_SHEET_PRESETS.find((p) => p.id === config.presetId) ?? BLANK_SHEET_PRESETS[0];
  const blocks =
    config.blocks && config.blocks.length > 0
      ? config.blocks
      : preset.defaultBlocks.map((b, i) => ({ ...b, id: `blk_${i}` }));

  const items: BookAnswerKeyItem[] = [];
  for (const block of blocks) {
    const start = Math.max(1, Math.floor(block.startQ));
    const end = Math.max(start, Math.floor(block.endQ));
    const groupLabel =
      start === end ? `Question ${start}` : `Questions ${start}–${end}`;
    const meta = BOOK_QUESTION_TYPE_META[block.questionType];
    for (let q = start; q <= end; q += 1) {
      items.push({
        questionNumber: q,
        questionType: block.questionType,
        groupLabel,
        options:
          block.options && block.options.length > 0
            ? block.options
            : meta.defaultOptions
              ? [...meta.defaultOptions]
              : undefined,
        ...(block.multiSelect && block.multiSelect > 1 ? { multiSelect: block.multiSelect } : {}),
        ...(block.wordLimit ? { wordLimit: block.wordLimit } : {}),
        acceptedAnswers: []
      });
    }
  }

  items.sort((a, b) => a.questionNumber - b.questionNumber);
  const cleanTitle = (config.bookTitle ?? '').trim() || 'Phiếu trắng Cambridge';

  return {
    bookId: 'blank-custom',
    bookTitle: cleanTitle,
    testNumber: 0,
    skill: preset.skill,
    sectionId: `blank-${preset.id}`,
    label: cleanTitle === 'Phiếu trắng Cambridge' ? preset.label : `${cleanTitle} · ${preset.label}`,
    recommendedMinutes: preset.recommendedMinutes,
    ...(preset.transferMinutes ? { transferMinutes: preset.transferMinutes } : {}),
    ...(preset.milestones ? { milestones: preset.milestones } : {}),
    isBlankSelfCheck: true,
    items
  };
}

// --- WIP Persistence & Wall-Clock Timer ---

export function computeElapsedSeconds(draft: BookSheetWipDraft, nowMs: number = Date.now()): number {
  const base = Math.max(0, Math.floor(draft.elapsedBeforePauseSec || 0));
  if (!draft.isRunning || draft.startedAtMs === null) {
    return base;
  }
  const deltaSec = Math.max(0, Math.floor((nowMs - draft.startedAtMs) / 1000));
  return base + deltaSec;
}

export function formatTimerMmSs(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function readBookSheetWip(storage?: Storage): BookSheetWipDraft | null {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return null;
    const raw = store.getItem(BOOK_SHEET_WIP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BookSheetWipDraft>;
    if (!parsed || typeof parsed !== 'object' || !parsed.sheet || !Array.isArray(parsed.sheet.items)) {
      return null;
    }
    return {
      sheet: parsed.sheet,
      answers: parsed.answers && typeof parsed.answers === 'object' ? parsed.answers : {},
      flagged: Array.isArray(parsed.flagged)
        ? parsed.flagged.filter((n): n is number => typeof n === 'number')
        : [],
      startedAtMs: typeof parsed.startedAtMs === 'number' ? parsed.startedAtMs : null,
      elapsedBeforePauseSec:
        typeof parsed.elapsedBeforePauseSec === 'number' && Number.isFinite(parsed.elapsedBeforePauseSec)
          ? Math.max(0, parsed.elapsedBeforePauseSec)
          : 0,
      isRunning: Boolean(parsed.isRunning),
      assignmentId: typeof parsed.assignmentId === 'string' ? parsed.assignmentId : null,
      savedAtMs: typeof parsed.savedAtMs === 'number' ? parsed.savedAtMs : Date.now()
    };
  } catch {
    return null;
  }
}

export function saveBookSheetWip(draft: BookSheetWipDraft, storage?: Storage): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return;
    store.setItem(BOOK_SHEET_WIP_STORAGE_KEY, JSON.stringify({ ...draft, savedAtMs: Date.now() }));
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

export function clearBookSheetWip(storage?: Storage): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return;
    store.removeItem(BOOK_SHEET_WIP_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

// --- Plain-Language Labels, Paraphrase Bridge & Cambridge Weekly Roadmap ---

export const BOOK_QUESTION_TYPE_VI: Record<BookQuestionType, string> = {
  tfng: 'Đúng / Sai / Không nhắc',
  ynng: 'Đúng / Sai / Không nhắc',
  matching_info: 'Nối thông tin',
  matching_features: 'Nối đặc điểm',
  heading_match: 'Nối tiêu đề',
  mcq: 'Trắc nghiệm',
  gap_fill: 'Điền từ',
  note_completion: 'Điền từ',
  summary_bank: 'Chọn từ điền đoạn'
};

export function formatWordLimitVi(wordLimit?: string): string | null {
  const parsed = parseWordLimit(wordLimit);
  if (!parsed) return null;
  if (parsed.numbersOnly) return 'Chỉ điền 1 số';
  if (parsed.allowNumber) {
    return parsed.maxWords === 1 ? 'Tối đa 1 từ / số' : `Tối đa ${parsed.maxWords} từ / số`;
  }
  return parsed.maxWords === 1 ? 'Tối đa 1 từ' : `Tối đa ${parsed.maxWords} từ`;
}

export interface ParsedParaphraseBridge {
  inQuestion: string;
  inPassage: string;
  relation: 'Cùng nghĩa' | 'Ngược ý' | 'Không nhắc';
}

export function parseParaphraseBridge(paraphraseTag?: string): ParsedParaphraseBridge | null {
  const raw = (paraphraseTag ?? '').trim();
  if (!raw) return null;

  if (/\bnot mentioned\b/i.test(raw) || /không nhắc/i.test(raw)) {
    const clean = raw.replace(/\s*\([^)]*not mentioned[^)]*\)\s*/i, '').trim() || raw;
    return { inQuestion: clean, inPassage: 'Bài không nhắc tới', relation: 'Không nhắc' };
  }

  const vsIdx = raw.search(/\s+vs\.?\s+/i);
  if (vsIdx > 0) {
    const left = raw.slice(0, vsIdx).trim();
    const right = raw.slice(vsIdx).replace(/^\s+vs\.?\s+/i, '').trim();
    if (left && right) {
      return { inQuestion: left, inPassage: right, relation: 'Ngược ý' };
    }
  }

  const eqMatch = /\s*(?:↔|<->|=)\s*/.exec(raw);
  if (eqMatch && eqMatch.index > 0) {
    const left = raw.slice(0, eqMatch.index).trim();
    const right = raw.slice(eqMatch.index + eqMatch[0].length).trim();
    if (left && right) {
      return { inQuestion: left, inPassage: right, relation: 'Cùng nghĩa' };
    }
  }

  return { inQuestion: raw, inPassage: '', relation: 'Cùng nghĩa' };
}

export const BOOK_SHEET_HISTORY_STORAGE_KEY = 'vocabflow_book_sheet_history_v1';

export interface BookSheetCompletionRecord {
  sectionId: string;
  bookId: string;
  testNumber: number;
  skill: 'reading' | 'listening';
  sliceId: BookSectionSliceId;
  correctCount: number;
  totalCount: number;
  accuracyPct: number;
  estimatedBand: number | null;
  completedAt: number;
}

export function readBookSheetHistory(storage?: Storage): BookSheetCompletionRecord[] {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return [];
    const raw = store.getItem(BOOK_SHEET_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is BookSheetCompletionRecord =>
        Boolean(r) &&
        typeof r.bookId === 'string' &&
        typeof r.testNumber === 'number' &&
        (r.skill === 'reading' || r.skill === 'listening')
    );
  } catch {
    return [];
  }
}

export function recordBookSheetCompletion(
  record: BookSheetCompletionRecord,
  storage?: Storage
): BookSheetCompletionRecord[] {
  const existing = readBookSheetHistory(storage);
  const next = [record, ...existing].slice(0, 120);
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    store?.setItem(BOOK_SHEET_HISTORY_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export interface CambridgeRoadmapItem {
  key: string;
  bookId: 'cambridge-18' | 'cambridge-19' | 'cambridge-20' | 'cambridge-21';
  bookShort: string;
  bookFull: string;
  testNumber: 1 | 2 | 3 | 4;
  skill: 'reading' | 'listening';
  skillLabelVi: string;
  sliceId: BookSectionSliceId;
  minutes: number;
  questionCount: number;
  detailLine: string;
  docPath: string;
  status: 'done' | 'next' | 'pending';
  lastResult?: BookSheetCompletionRecord;
}

export interface CambridgeWeeklyPlan {
  recommended: CambridgeRoadmapItem;
  altSkillItem: CambridgeRoadmapItem | null;
  weeklyQueue: CambridgeRoadmapItem[];
  bookCompletedCounts: Record<string, number>;
}

const BOOK_SHORT_NAMES: Record<CambridgeRoadmapItem['bookId'], { short: string; full: string }> = {
  'cambridge-18': { short: 'Cam 18', full: 'Cambridge 18' },
  'cambridge-19': { short: 'Cam 19', full: 'Cambridge 19' },
  'cambridge-20': { short: 'Cam 20', full: 'Cambridge 20' },
  'cambridge-21': { short: 'Cam 21', full: 'Cambridge 21' }
};

function makeRoadmapItem(
  bookId: CambridgeRoadmapItem['bookId'],
  testNumber: 1 | 2 | 3 | 4,
  skill: 'reading' | 'listening',
  sliceId: BookSectionSliceId,
  lastResult?: BookSheetCompletionRecord
): CambridgeRoadmapItem {
  const names = BOOK_SHORT_NAMES[bookId];
  const def = SLICE_DEFS[sliceId];
  const questionCount = def.endQ - def.startQ + 1;
  const skillLabelVi = skill === 'reading' ? 'Đọc' : 'Nghe';
  const sliceShortVi =
    sliceId === 'r-p12'
      ? 'Bài 1 + 2'
      : sliceId === 'r-full'
        ? 'Cả 3 bài'
        : sliceId === 'l-full'
          ? 'Đề đầy đủ'
          : def.shortLabel;

  return {
    key: `${bookId}:t${testNumber}:${skill}:${sliceId}`,
    bookId,
    bookShort: names.short,
    bookFull: names.full,
    testNumber,
    skill,
    skillLabelVi,
    sliceId,
    minutes: def.recommendedMinutes,
    questionCount,
    detailLine: `${sliceShortVi} · ${questionCount} câu · ${def.recommendedMinutes} phút`,
    docPath: `Tập ${names.full} → Test ${testNumber} → ${skill === 'reading' ? 'Reading' : 'Listening'}`,
    status: lastResult ? 'done' : 'pending',
    lastResult
  };
}

/**
 * Deterministic Cambridge study roadmap aligned with the 24-week IELTS 5.0 -> 6.5 plan:
 * - Phase 1 (2/wk): Cam 18 (Reading Bài 1+2 35p & Listening Full 30p), then Cam 19
 * - Phase 2 (3/wk): Cam 19 -> Cam 18 (Reading Bài 1+2 / Full & Listening Full)
 * - Phase 3 (4/wk): Cam 20 -> Cam 21 (Full Reading 60p & Full Listening 30p)
 */
export function buildCambridgeWeeklyPlan(options: {
  phase: 1 | 2 | 3;
  targetPerWeek: number;
  history: readonly BookSheetCompletionRecord[];
}): CambridgeWeeklyPlan {
  const { phase, history } = options;
  const targetCount = Math.max(2, Math.min(4, Math.round(options.targetPerWeek || 2)));

  // Index latest completion per (bookId, testNumber, skill)
  const latestByTestSkill = new Map<string, BookSheetCompletionRecord>();
  const completedSectionsByBook = new Map<string, Set<string>>();
  for (const rec of history) {
    const k = `${rec.bookId}:t${rec.testNumber}:${rec.skill}`;
    const prev = latestByTestSkill.get(k);
    if (!prev || rec.completedAt > prev.completedAt) {
      latestByTestSkill.set(k, rec);
    }
    let set = completedSectionsByBook.get(rec.bookId);
    if (!set) {
      set = new Set();
      completedSectionsByBook.set(rec.bookId, set);
    }
    set.add(`t${rec.testNumber}:${rec.skill}`);
  }

  const bookOrder: readonly CambridgeRoadmapItem['bookId'][] =
    phase === 3
      ? ['cambridge-20', 'cambridge-21', 'cambridge-19', 'cambridge-18']
      : phase === 2
        ? ['cambridge-19', 'cambridge-18', 'cambridge-20', 'cambridge-21']
        : ['cambridge-18', 'cambridge-19', 'cambridge-20', 'cambridge-21'];

  const readingSlice: BookSectionSliceId = phase === 3 ? 'r-full' : 'r-p12';

  const sequence: CambridgeRoadmapItem[] = [];
  for (const bookId of bookOrder) {
    for (const testNumber of [1, 2, 3, 4] as const) {
      const rKey = `${bookId}:t${testNumber}:reading`;
      const lKey = `${bookId}:t${testNumber}:listening`;
      sequence.push(makeRoadmapItem(bookId, testNumber, 'reading', readingSlice, latestByTestSkill.get(rKey)));
      sequence.push(makeRoadmapItem(bookId, testNumber, 'listening', 'l-full', latestByTestSkill.get(lKey)));
    }
  }

  const firstPendingIdx = sequence.findIndex((item) => item.status !== 'done');
  const nextIdx = firstPendingIdx >= 0 ? firstPendingIdx : 0;
  const recommended: CambridgeRoadmapItem = { ...sequence[nextIdx], status: 'next' };

  const altSkill: 'reading' | 'listening' = recommended.skill === 'reading' ? 'listening' : 'reading';
  const altFound =
    sequence.find((it) => it.skill === altSkill && it.status !== 'done') ??
    sequence.find((it) => it.skill === altSkill) ??
    null;
  const altSkillItem = altFound ? { ...altFound } : null;

  // Build this week's queue: include up to 1 most recently done item + upcoming items to fill targetCount
  const queue: CambridgeRoadmapItem[] = [];
  const startSlice = Math.max(0, nextIdx - (firstPendingIdx > 0 ? 1 : 0));
  for (let i = startSlice; i < sequence.length && queue.length < targetCount; i += 1) {
    const it = sequence[i];
    queue.push(i === nextIdx ? recommended : it);
  }

  const bookCompletedCounts: Record<string, number> = {
    'cambridge-18': completedSectionsByBook.get('cambridge-18')?.size ?? 0,
    'cambridge-19': completedSectionsByBook.get('cambridge-19')?.size ?? 0,
    'cambridge-20': completedSectionsByBook.get('cambridge-20')?.size ?? 0,
    'cambridge-21': completedSectionsByBook.get('cambridge-21')?.size ?? 0
  };

  return {
    recommended,
    altSkillItem,
    weeklyQueue: queue,
    bookCompletedCounts
  };
}
