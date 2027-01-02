import type { ReadingHistoryMap } from './readingProgress';
import { areUsUkVariants, normalizeAnswer } from './studyModes';

export type ReadingBandLevel = '4.5' | '5.0' | '5.5' | '6.0' | '6.5';
export type ReadingBandFilter = 'all' | '4.5-5.0' | '5.5' | '6.0' | '6.5';

export type ReadingTopicId =
  | 'education'
  | 'environment'
  | 'work'
  | 'health'
  | 'technology'
  | 'society'
  | 'cities'
  | 'economy'
  | 'culture'
  | 'science'
  | 'history'
  | 'nature';

export type ReadingQuestionType = 'tfng' | 'gap_fill' | 'heading_match' | 'mcq_detail';
export type ReadingQuestionTypeFilter = 'all' | ReadingQuestionType;

export type TfngTrapType =
  | 'direct_contradiction'
  | 'false_vs_not_given'
  | 'qualifier_extreme'
  | 'cause_effect_swap'
  | 'time_or_scope_shift'
  | 'paraphrase_true';

export interface PassageSentence {
  id: string;
  text: string;
  paragraph?: number;
}

export interface ReadingKeyVocab {
  word: string;
  paraphraseInQuestion?: string;
  meaningVi: string;
}

export type ParaphraseBridgeRelation = 'paraphrase' | 'contradiction';

export interface ParaphraseBridge {
  passagePhrase: string;
  questionPhrase: string;
  relation?: ParaphraseBridgeRelation;
}

export interface BaseReadingQuestion {
  id: string;
  type: ReadingQuestionType;
  prompt: string;
  evidenceSentenceIds: string[];
  evidenceQuote: string;
  paraphraseMap?: ParaphraseBridge[];
  explanationVi: string;
}

export interface TfngQuestion extends BaseReadingQuestion {
  type: 'tfng';
  mode: 'tfng' | 'ynng';
  answer: 'TRUE' | 'FALSE' | 'NOT GIVEN' | 'YES' | 'NO';
  trapType: TfngTrapType;
}

export interface GapFillQuestion extends BaseReadingQuestion {
  type: 'gap_fill';
  maxWords: 1 | 2;
  sentenceBefore: string;
  sentenceAfter: string;
  expectedPosHint: string;
  acceptedAnswers: string[];
}

export interface HeadingMatchQuestion extends BaseReadingQuestion {
  type: 'heading_match';
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  detailTrapIndex: 0 | 1 | 2 | 3;
}

export interface McqDetailQuestion extends BaseReadingQuestion {
  type: 'mcq_detail';
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  distractorIndex: 0 | 1 | 2 | 3;
}

export type ReadingQuestion =
  | TfngQuestion
  | GapFillQuestion
  | HeadingMatchQuestion
  | McqDetailQuestion;

export interface ReadingPassageItem {
  id: string;
  topic: ReadingTopicId;
  band: ReadingBandLevel;
  title: string;
  wordCount: number;
  targetSeconds: number;
  sentences: PassageSentence[];
  questions: ReadingQuestion[];
  keyVocab: ReadingKeyVocab[];
}

export interface ShuffledReadingOption {
  id: string;
  text: string;
  isCorrect: boolean;
  isTrap: boolean;
}

export interface GapFillEvaluation {
  isCorrect: boolean;
  isEmpty: boolean;
  exceededWordLimit: boolean;
  userWordCount: number;
  matchedAnswer: string | null;
}

export interface QuoteHighlightSegment {
  before: string;
  match: string;
  after: string;
}

export interface PassageAnswerRecord {
  questionId: string;
  questionType: ReadingQuestionType;
  isCorrect: boolean;
  fellForTrap: boolean;
}

export interface PassageAttemptSummary {
  total: number;
  correct: number;
  accuracyPct: number;
  wpm: number;
  missedByType: Partial<Record<ReadingQuestionType, number>>;
  fellForTraps: number;
}

export const READING_TOPICS: ReadonlyArray<{ id: ReadingTopicId; label: string }> = [
  { id: 'education', label: 'Giáo dục' },
  { id: 'environment', label: 'Môi trường' },
  { id: 'work', label: 'Công việc' },
  { id: 'health', label: 'Sức khỏe' },
  { id: 'technology', label: 'Công nghệ' },
  { id: 'society', label: 'Xã hội' },
  { id: 'cities', label: 'Đô thị' },
  { id: 'economy', label: 'Kinh tế' },
  { id: 'culture', label: 'Văn hóa' },
  { id: 'science', label: 'Khoa học' },
  { id: 'history', label: 'Lịch sử' },
  { id: 'nature', label: 'Tự nhiên' }
];

export const READING_TOPIC_LABEL_MAP: Record<ReadingTopicId, string> = READING_TOPICS.reduce(
  (acc, item) => {
    acc[item.id] = item.label;
    return acc;
  },
  {} as Record<ReadingTopicId, string>
);

export const READING_QUESTION_TYPE_META: Record<
  ReadingQuestionType,
  { label: string; shortLabel: string; tipVi: string }
> = {
  tfng: {
    label: 'True / False / Not Given',
    shortLabel: 'T/F/NG',
    tipVi: 'FALSE = trái ngược trực tiếp; NOT GIVEN = không đủ thông tin khẳng định hay phủ định.'
  },
  gap_fill: {
    label: 'Điền từ từ đoạn văn',
    shortLabel: 'Điền từ',
    tipVi: 'Chép nguyên mẫu từ bài đọc, kiểm tra loại từ và tuyệt đối không vượt quá số từ tối đa.'
  },
  heading_match: {
    label: 'Chọn tiêu đề / Ý chính',
    shortLabel: 'Heading',
    tipVi: 'Chọn ý bao quát cả đoạn văn, tránh sập bẫy tiêu đề chỉ lặp lại 1 chi tiết phụ.'
  },
  mcq_detail: {
    label: 'Đọc chi tiết (MCQ)',
    shortLabel: 'Chi tiết',
    tipVi: 'Đối chiếu câu bằng chứng và loại bỏ phương án nói quá hoặc đổi nguyên nhân–kết quả.'
  }
};

export const TFNG_TRAP_META: Record<TfngTrapType, { label: string; tipVi: string }> = {
  direct_contradiction: {
    label: 'Trái ngược trực tiếp',
    tipVi: 'Bài đọc khẳng định thông tin đối lập trực tiếp (địa điểm, chi phí, chiều hướng, định nghĩa) với câu hỏi.'
  },
  false_vs_not_given: {
    label: 'Bẫy False vs Not Given',
    tipVi: 'Bài đọc không đề cập hoặc không đủ dữ kiện để kết luận đúng hay sai — đừng suy diễn thành FALSE.'
  },
  qualifier_extreme: {
    label: 'Bẫy từ định lượng cực đoan',
    tipVi: 'Cẩn thận các từ only / all / never / always / sole / purely / permanently / completely / entire / most.'
  },
  cause_effect_swap: {
    label: 'Bẫy đảo nguyên nhân – kết quả',
    tipVi: 'Kiểm tra kỹ yếu tố nào gây ra yếu tố nào trong bài đọc.'
  },
  time_or_scope_shift: {
    label: 'Bẫy mốc thời gian / phạm vi',
    tipVi: 'Đối chiếu xem nhận định đúng cho quá khứ hay hiện tại, một nhóm hay tất cả.'
  },
  paraphrase_true: {
    label: 'Diễn đạt lại đồng nghĩa',
    tipVi: 'Thông tin đúng nhưng được viết lại bằng cấu trúc và từ vựng khác.'
  }
};

const BAND_ORDER: Record<ReadingBandLevel, number> = {
  '4.5': 0,
  '5.0': 1,
  '5.5': 2,
  '6.0': 3,
  '6.5': 4
};

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function matchesReadingBand(
  band: ReadingBandLevel,
  filter: ReadingBandFilter
): boolean {
  if (filter === 'all') return true;
  if (filter === '4.5-5.0') return band === '4.5' || band === '5.0';
  return band === filter;
}

export function filterPassages(
  passages: readonly ReadingPassageItem[],
  filters: {
    bandFilter?: ReadingBandFilter;
    topicFilter?: 'all' | ReadingTopicId;
    questionTypeFilter?: ReadingQuestionTypeFilter;
  }
): ReadingPassageItem[] {
  const bandFilter = filters.bandFilter ?? 'all';
  const topicFilter = filters.topicFilter ?? 'all';
  const questionTypeFilter = filters.questionTypeFilter ?? 'all';

  return passages.filter((p) => {
    if (!matchesReadingBand(p.band, bandFilter)) return false;
    if (topicFilter !== 'all' && p.topic !== topicFilter) return false;
    if (
      questionTypeFilter !== 'all' &&
      !p.questions.some((q) => q.type === questionTypeFilter)
    ) {
      return false;
    }
    return true;
  });
}

/**
 * Smart picker: missed passages -> unseen passages (easier band first, shuffled within band)
 * -> oldest mastered passage.
 */
export function pickNextPassage(
  passages: readonly ReadingPassageItem[],
  history: ReadingHistoryMap,
  excludeId?: string,
  rng: () => number = Math.random
): ReadingPassageItem | null {
  if (passages.length === 0) return null;
  const pool =
    excludeId && passages.length > 1
      ? passages.filter((p) => p.id !== excludeId)
      : [...passages];

  const missed: ReadingPassageItem[] = [];
  const unseen: ReadingPassageItem[] = [];
  const mastered: ReadingPassageItem[] = [];

  for (const p of pool) {
    const entry = history[p.id];
    if (entry?.lastResult === 'wrong') missed.push(p);
    else if (!entry) unseen.push(p);
    else mastered.push(p);
  }

  if (missed.length > 0) {
    return shuffleWithRng(missed, rng)[0];
  }

  if (unseen.length > 0) {
    const sorted = shuffleWithRng(unseen, rng).sort(
      (a, b) => BAND_ORDER[a.band] - BAND_ORDER[b.band]
    );
    return sorted[0];
  }

  const sortedMastered = shuffleWithRng(mastered, rng).sort(
    (a, b) => (history[a.id]?.lastSeenAt ?? 0) - (history[b.id]?.lastSeenAt ?? 0)
  );
  return sortedMastered[0] ?? pool[0] ?? null;
}

export function buildShuffledChoiceOptions(
  question: HeadingMatchQuestion | McqDetailQuestion,
  rng: () => number = Math.random
): ShuffledReadingOption[] {
  const trapIndex =
    question.type === 'heading_match'
      ? question.detailTrapIndex
      : question.distractorIndex;
  const opts: ShuffledReadingOption[] = question.options.map((text, idx) => ({
    id: `${question.id}:opt:${idx}`,
    text,
    isCorrect: idx === question.correctIndex,
    isTrap: idx === trapIndex
  }));
  return shuffleWithRng(opts, rng);
}

export function countAnswerWords(raw: string): number {
  const cleaned = normalizeAnswer(raw);
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function evaluateGapFillAnswer(
  userInput: string,
  question: GapFillQuestion
): GapFillEvaluation {
  const normalizedUser = normalizeAnswer(userInput);
  if (!normalizedUser) {
    return {
      isCorrect: false,
      isEmpty: true,
      exceededWordLimit: false,
      userWordCount: 0,
      matchedAnswer: null
    };
  }

  const userWordCount = normalizedUser.split(/\s+/).filter(Boolean).length;
  if (userWordCount > question.maxWords) {
    return {
      isCorrect: false,
      isEmpty: false,
      exceededWordLimit: true,
      userWordCount,
      matchedAnswer: null
    };
  }

  for (const candidate of question.acceptedAnswers) {
    const normalizedCand = normalizeAnswer(candidate);
    if (!normalizedCand) continue;
    if (normalizedUser === normalizedCand || areUsUkVariants(normalizedUser, normalizedCand)) {
      return {
        isCorrect: true,
        isEmpty: false,
        exceededWordLimit: false,
        userWordCount,
        matchedAnswer: candidate
      };
    }
  }

  return {
    isCorrect: false,
    isEmpty: false,
    exceededWordLimit: false,
    userWordCount,
    matchedAnswer: null
  };
}

export function highlightQuoteInSentence(
  sentenceText: string,
  quote: string
): QuoteHighlightSegment | null {
  const cleanText = String(sentenceText ?? '');
  const cleanQuote = String(quote ?? '').trim();
  if (!cleanText || !cleanQuote) return null;

  const idx = cleanText.toLowerCase().indexOf(cleanQuote.toLowerCase());
  if (idx === -1) return null;

  return {
    before: cleanText.slice(0, idx),
    match: cleanText.slice(idx, idx + cleanQuote.length),
    after: cleanText.slice(idx + cleanQuote.length)
  };
}

const PARAGRAPH_PIVOT_RE =
  /^(However|In contrast|By contrast|Nevertheless|Yet|Still|Of course|Fortunately|In response|Instead|In practice|Meanwhile|At the same time|Over time|As a result|Consequently|Surprisingly|Even so|Rather than|For centuries|On the other hand|To mitigate|When |While |Although |Because )/i;

export function groupPassageParagraphs(
  sentences: readonly PassageSentence[]
): PassageSentence[][] {
  if (sentences.length === 0) return [];

  if (sentences.some((s) => typeof s.paragraph === 'number')) {
    const groups: PassageSentence[][] = [];
    let currentGroupNum: number | undefined;
    for (const s of sentences) {
      const pNum = typeof s.paragraph === 'number' ? s.paragraph : 0;
      if (groups.length === 0 || pNum !== currentGroupNum) {
        groups.push([s]);
        currentGroupNum = pNum;
      } else {
        groups[groups.length - 1].push(s);
      }
    }
    return groups;
  }

  if (sentences.length < 4) {
    return [[...sentences]];
  }

  const candidates = [3, 2, 4].filter((i) => i >= 2 && i <= sentences.length - 2);
  const pivotIdx = candidates.find((i) => PARAGRAPH_PIVOT_RE.test(sentences[i].text));
  const splitIdx = pivotIdx ?? Math.ceil(sentences.length / 2);

  return [sentences.slice(0, splitIdx), sentences.slice(splitIdx)];
}

export function computeReadingWpm(wordCount: number, durationSec: number): number {
  if (wordCount <= 0 || durationSec <= 0) return 0;
  const effectiveSec = Math.max(10, durationSec);
  const wpm = Math.round((wordCount / effectiveSec) * 60);
  return Math.max(10, Math.min(600, wpm));
}

export function computePassageAttemptSummary(
  records: readonly PassageAnswerRecord[],
  wordCount: number,
  durationSec: number
): PassageAttemptSummary {
  const total = records.length;
  let correct = 0;
  let fellForTraps = 0;
  const missedByType: Partial<Record<ReadingQuestionType, number>> = {};

  for (const r of records) {
    if (r.isCorrect) {
      correct += 1;
    } else {
      missedByType[r.questionType] = (missedByType[r.questionType] ?? 0) + 1;
      if (r.fellForTrap) fellForTraps += 1;
    }
  }

  return {
    total,
    correct,
    accuracyPct: total > 0 ? Math.round((correct / total) * 100) : 0,
    wpm: computeReadingWpm(wordCount, durationSec),
    missedByType,
    fellForTraps
  };
}
