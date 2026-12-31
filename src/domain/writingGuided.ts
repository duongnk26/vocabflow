import { buildClozeSentence } from './studyModes';
import type { EffectiveCard } from '../types/vocab';

export type GuidedTopicId =
  | 'education'
  | 'environment'
  | 'work'
  | 'health'
  | 'technology'
  | 'society'
  | 'cities'
  | 'economy'
  | 'culture';

export interface WritingGuidedItem {
  id: string;
  mode: 'guided_write';
  topicId: GuidedTopicId;
  topic: string;
  band?: '4.5' | '5.5' | '6.0';
  promptEn: string;
  promptVi: string;
  structureNameVi: string;
  structureHintEn: string;
  fallbackTargets: string[];
  sampleAnswerEn: string;
  explainVi: string;
  isDynamicFsrs?: boolean;
}

export interface GuidedTargetWord {
  text: string;
  source: 'fsrs' | 'suggested';
  meaningVi?: string;
  matchCandidates: string[];
}

export interface GuidedWritingEvaluation {
  wordCount: number;
  meetsMinWords: boolean;
  matchedTargets: string[];
  meetsTargetWord: boolean;
  meetsPunctuation: boolean;
  isPassed: boolean;
}

export interface GuidedDraftEntry {
  text: string;
  updatedAt: number;
  passed: boolean;
}

export type GuidedDraftMap = Record<string, GuidedDraftEntry>;

export const WRITING_DRAFTS_STORAGE_KEY = 'vf_writing_drafts_v1';
export const GUIDED_MIN_WORDS = 10;
export const MAX_GUIDED_DRAFT_LEN = 500;

export const GUIDED_TOPIC_TAG_MAP: Record<GuidedTopicId, string> = {
  education: 'IELTS: Education & Learning',
  environment: 'IELTS: Environment & Climate',
  work: 'IELTS: Work & Career',
  health: 'IELTS: Health & Lifestyle',
  technology: 'IELTS: Technology & Media',
  society: 'IELTS: Society & Crime',
  cities: 'IELTS: Cities & Urbanization',
  economy: 'IELTS: Economy & Consumption',
  culture: 'IELTS: Culture & Heritage'
};

interface DynamicGrammarFrame {
  id: string;
  band: '4.5' | '5.5' | '6.0';
  structureNameVi: string;
  structureHintEn: string;
  promptEn: string;
  promptVi: string;
  sampleAnswerEn: string;
  explainVi: string;
}

const DYNAMIC_GRAMMAR_FRAMES: readonly DynamicGrammarFrame[] = [
  {
    id: 'although',
    band: '5.5',
    structureNameVi: 'Mệnh đề nhượng bộ (Although)',
    structureHintEn: 'Although ..., many people still ...',
    promptEn: 'Write 1 sentence expressing a contrast using at least one FSRS word below.',
    promptVi: 'Viết 1 câu nêu ý tương phản có dùng ít nhất 1 từ vựng FSRS bạn đã học bên dưới.',
    sampleAnswerEn: 'Although modern lifestyles are convenient, many residents still struggle to keep healthy daily routines.',
    explainVi: 'Mở đầu bằng “Although” (không kèm “but”) để tạo câu phức đối lập tự nhiên.'
  },
  {
    id: 'not-only',
    band: '6.0',
    structureNameVi: 'Cấu trúc song song (Not only ... but also ...)',
    structureHintEn: 'X not only ... but also ...',
    promptEn: 'Write 1 sentence showing two benefits or effects using at least one FSRS word below.',
    promptVi: 'Viết 1 câu nêu 2 lợi ích hoặc tác động bằng cấu trúc “not only ... but also ...”.',
    sampleAnswerEn: 'Daily reading not only broadens students’ vocabulary but also improves their writing confidence.',
    explainVi: 'Hai động từ/cụm đứng sau “not only” và “but also” cần cùng dạng ngữ pháp.'
  },
  {
    id: 'because-of',
    band: '5.5',
    structureNameVi: 'Cụm nguyên nhân (Because of + N)',
    structureHintEn: 'Because of ..., more people ...',
    promptEn: 'Write 1 cause-and-effect sentence incorporating at least one FSRS word below.',
    promptVi: 'Viết 1 câu nguyên nhân – kết quả có lồng ghép ít nhất 1 từ FSRS bên dưới.',
    sampleAnswerEn: 'Because of rapid urban growth, many commuters spend over an hour in traffic every day.',
    explainVi: 'Lưu ý sau “Because of” dùng cụm danh từ, không dùng một mệnh đề S + V.'
  },
  {
    id: 'cond-2',
    band: '6.0',
    structureNameVi: 'Câu điều kiện loại 2 (If ... would ...)',
    structureHintEn: 'If governments ..., people would ...',
    promptEn: 'Write 1 hypothetical solution sentence using at least one FSRS word below.',
    promptVi: 'Viết 1 câu giả định giải pháp có dùng ít nhất 1 từ FSRS bên dưới.',
    sampleAnswerEn: 'If cities invested more in green spaces, residents would feel much less stressed after work.',
    explainVi: 'Dùng “If + S + V2/were, S + would + V” để nêu giải pháp mang tính giả định.'
  },
  {
    id: 'passive-so-that',
    band: '5.5',
    structureNameVi: 'Bị động + mục đích (should be + V3 so that)',
    structureHintEn: '... should be ... so that ... can ...',
    promptEn: 'Write 1 recommendation sentence using passive voice and an FSRS word below.',
    promptVi: 'Viết 1 câu đề xuất dùng câu bị động và ít nhất 1 từ FSRS bên dưới.',
    sampleAnswerEn: 'Clean water should be protected strictly so that future generations can live safely.',
    explainVi: 'Câu bị động khuyết thiếu kết hợp “so that” giúp câu khách quan hơn khi viết IELTS.'
  },
  {
    id: 'which-clause',
    band: '6.0',
    structureNameVi: 'Mệnh đề quan hệ nối ý (, which ...)',
    structureHintEn: '..., which helps / causes ...',
    promptEn: 'Write 1 sentence explaining a consequence using “, which” and an FSRS word below.',
    promptVi: 'Viết 1 câu nối hệ quả bằng “, which” có lồng ghép ít nhất 1 từ FSRS bên dưới.',
    sampleAnswerEn: 'Many students practice speaking daily, which gradually builds their fluency and confidence.',
    explainVi: 'Dùng “, which + V(s)” thay cho cả mệnh đề phía trước để nâng điểm ngữ pháp.'
  },
  {
    id: 'essential-for',
    band: '5.5',
    structureNameVi: 'Cấu trúc nhấn mạnh (It is essential for ... to ...)',
    structureHintEn: 'It is essential for ... to ...',
    promptEn: 'Write 1 formal opinion sentence using at least one FSRS word below.',
    promptVi: 'Viết 1 câu nêu quan điểm trang trọng có dùng ít nhất 1 từ FSRS bên dưới.',
    sampleAnswerEn: 'It is essential for young workers to keep learning new digital skills throughout their careers.',
    explainVi: '“It is essential for + O + to V” giúp tránh lặp lại “I think” ở đầu câu.'
  },
  {
    id: 'while',
    band: '4.5',
    structureNameVi: 'Mệnh đề đối lập (While ...)',
    structureHintEn: 'While ..., ...',
    promptEn: 'Write 1 sentence comparing two groups or habits using an FSRS word below.',
    promptVi: 'Viết 1 câu so sánh hai nhóm hoặc thói quen có dùng ít nhất 1 từ FSRS bên dưới.',
    sampleAnswerEn: 'While some learners prefer studying alone, others learn faster in small discussion groups.',
    explainVi: 'Dùng “While” ở đầu câu để đặt hai ý khác biệt cạnh nhau thật gọn gàng.'
  },
  {
    id: 'two-sided',
    band: '4.5',
    structureNameVi: 'Hai mặt vấn đề (On the one hand ... On the other hand ...)',
    structureHintEn: 'On the one hand, ... On the other hand, ...',
    promptEn: 'Write 2 short sentences showing a balanced view with at least one FSRS word below.',
    promptVi: 'Viết 2 câu ngắn nêu hai mặt của vấn đề có dùng ít nhất 1 từ FSRS bên dưới.',
    sampleAnswerEn: 'On the one hand, technology saves time. On the other hand, it can distract students easily.',
    explainVi: 'Cặp liên từ này rất rõ ràng khi cần trình bày góc nhìn cân bằng.'
  },
  {
    id: 'by-ving',
    band: '5.5',
    structureNameVi: 'Cấu trúc phương thức (By + V-ing, ...)',
    structureHintEn: 'By + V-ing ..., people can ...',
    promptEn: 'Write 1 practical action sentence using “By + V-ing” and an FSRS word below.',
    promptVi: 'Viết 1 câu nêu cách hành động bằng “By + V-ing” có dùng ít nhất 1 từ FSRS bên dưới.',
    sampleAnswerEn: 'By reviewing vocabulary every morning, learners can remember difficult phrases much longer.',
    explainVi: '“By + V-ing” nối trực tiếp cách làm ở đầu câu với kết quả ở mệnh đề chính.'
  }
];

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

function normalizePhraseKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function cardToTargetWord(card: EffectiveCard): GuidedTargetWord {
  const firstColloc = card.collocations?.find((c) => {
    const wc = c.trim().split(/\s+/).filter(Boolean).length;
    return wc >= 1 && wc <= 4;
  });
  const display = firstColloc ? firstColloc.trim() : card.word.trim();
  const candidates = [display, card.word.trim()].filter(
    (v, i, arr) => Boolean(v) && arr.findIndex((x) => normalizePhraseKey(x) === normalizePhraseKey(v)) === i
  );
  return {
    text: display,
    source: 'fsrs',
    meaningVi: card.meaning,
    matchCandidates: candidates
  };
}

export function getLearnedFsrsCards(cards: readonly EffectiveCard[]): EffectiveCard[] {
  return cards.filter((c) => !c.isNew && !c.isSuspended);
}

export function resolveGuidedTargets(
  item: WritingGuidedItem,
  cards: readonly EffectiveCard[] = [],
  rng: () => number = Math.random
): GuidedTargetWord[] {
  const results: GuidedTargetWord[] = [];
  const seen = new Set<string>();

  if (!item.isDynamicFsrs && cards.length > 0) {
    const expectedTag = GUIDED_TOPIC_TAG_MAP[item.topicId];
    const matching = cards
      .filter((c) => c.deck === 'ielts4to6' && !c.isNew && !c.isSuspended && c.tag === expectedTag)
      .sort((a, b) => {
        if ((b.lapses ?? 0) !== (a.lapses ?? 0)) return (b.lapses ?? 0) - (a.lapses ?? 0);
        return (b.lastReviewed ?? 0) - (a.lastReviewed ?? 0);
      });

    const topPool = matching.length > 4 ? seededShuffle(matching.slice(0, 6), rng) : matching;
    for (const card of topPool) {
      if (results.length >= 2) break;
      const target = cardToTargetWord(card);
      const key = normalizePhraseKey(target.text);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      results.push(target);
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

export function buildDynamicFsrsGuidedPrompts(
  cards: readonly EffectiveCard[],
  count: number,
  rng: () => number = Math.random
): Array<{ item: WritingGuidedItem; targets: GuidedTargetWord[] }> {
  const learnedAll = getLearnedFsrsCards(cards);
  if (learnedAll.length < 2 || count <= 0) return [];

  const ieltsLearned = learnedAll.filter((c) => c.deck === 'ielts4to6');
  const pool = ieltsLearned.length >= 2 ? ieltsLearned : learnedAll;

  // Prioritize cards with lapses (harder words) or recently reviewed
  const prioritized = seededShuffle(
    [...pool].sort((a, b) => {
      if ((b.lapses ?? 0) !== (a.lapses ?? 0)) return (b.lapses ?? 0) - (a.lapses ?? 0);
      return (b.lastReviewed ?? 0) - (a.lastReviewed ?? 0);
    }).slice(0, Math.min(pool.length, Math.max(12, count * 3))),
    rng
  );

  const frames = seededShuffle(DYNAMIC_GRAMMAR_FRAMES, rng);
  const actualCount = Math.min(count, Math.max(1, frames.length));
  const out: Array<{ item: WritingGuidedItem; targets: GuidedTargetWord[] }> = [];

  for (let i = 0; i < actualCount; i += 1) {
    const frame = frames[i % frames.length];
    const targets: GuidedTargetWord[] = [];
    const seen = new Set<string>();
    const offset = (i * 2) % prioritized.length;
    for (let j = 0; j < prioritized.length && targets.length < 3; j += 1) {
      const card = prioritized[(offset + j) % prioritized.length];
      const target = cardToTargetWord(card);
      const key = normalizePhraseKey(target.text);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      targets.push(target);
    }

    if (targets.length < 2) break;

    out.push({
      item: {
        id: `w-gde-fsrs-${frame.id}`,
        mode: 'guided_write',
        topicId: 'education',
        topic: 'FSRS Dynamic',
        band: frame.band,
        promptEn: frame.promptEn,
        promptVi: frame.promptVi,
        structureNameVi: frame.structureNameVi,
        structureHintEn: frame.structureHintEn,
        fallbackTargets: targets.map((t) => t.text),
        sampleAnswerEn: frame.sampleAnswerEn,
        explainVi: frame.explainVi,
        isDynamicFsrs: true
      },
      targets
    });
  }

  return out;
}

export function evaluateGuidedWriting(
  draft: string,
  targets: readonly GuidedTargetWord[]
): GuidedWritingEvaluation {
  const trimmed = draft.trim();
  const wordCount = (trimmed.match(/[A-Za-z0-9']+/g) ?? []).length;
  const meetsMinWords = wordCount >= GUIDED_MIN_WORDS;

  const matchedTargets: string[] = [];
  for (const target of targets) {
    const matched = target.matchCandidates.some((candidate) => {
      const clean = candidate.trim();
      if (!clean) return false;
      return Boolean(buildClozeSentence(clean, trimmed));
    });
    if (matched) matchedTargets.push(target.text);
  }

  const meetsTargetWord = matchedTargets.length >= 1;
  const meetsPunctuation = /^[A-Z]/.test(trimmed) && /[.!?]$/.test(trimmed);
  const isPassed = meetsMinWords && meetsTargetWord && meetsPunctuation;

  return {
    wordCount,
    meetsMinWords,
    matchedTargets,
    meetsTargetWord,
    meetsPunctuation,
    isPassed
  };
}

function getSafeStorage(explicit?: Storage): Storage | null {
  if (explicit) return explicit;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function readGuidedDrafts(storage?: Storage): GuidedDraftMap {
  const target = getSafeStorage(storage);
  if (!target) return {};
  try {
    const raw = target.getItem(WRITING_DRAFTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: GuidedDraftMap = {};
    for (const [id, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const obj = entry as Record<string, unknown>;
      const text = typeof obj.text === 'string' ? obj.text.trim().slice(0, MAX_GUIDED_DRAFT_LEN) : '';
      const updatedAt =
        typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0;
      const passed = Boolean(obj.passed);
      if (text) {
        out[id] = { text, updatedAt, passed };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveGuidedDraft(
  itemId: string,
  text: string,
  passed: boolean,
  now: number = Date.now(),
  storage?: Storage
): GuidedDraftMap {
  const current = readGuidedDrafts(storage);
  const trimmed = text.trim().slice(0, MAX_GUIDED_DRAFT_LEN);
  if (!trimmed) return current;
  const next: GuidedDraftMap = {
    ...current,
    [itemId]: { text: trimmed, updatedAt: now, passed }
  };
  const target = getSafeStorage(storage);
  if (target) {
    try {
      target.setItem(WRITING_DRAFTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota / private mode errors
    }
  }
  return next;
}
