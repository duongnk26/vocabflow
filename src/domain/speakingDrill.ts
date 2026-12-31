import speakingCueCardsData from '../data/speakingCueCards.json';
import speakingAudioManifest from '../data/speakingAudioManifest.json';
import type { EffectiveCard } from '../types/vocab';
import { registerStaticAudioManifest, type StaticAudioManifest } from './staticAudioManifest';

registerStaticAudioManifest(speakingAudioManifest as StaticAudioManifest);

export function buildSpeakingPart2AudioKey(cardId: string): string {
  return `speaking:p2:${cardId}`;
}

export function buildSpeakingPart3AudioKey(questionId: string): string {
  return `speaking:p3:${questionId}`;
}

export function buildSpeakingPart2SpokenText(
  prompt: string,
  bullets: readonly string[]
): string {
  return `${prompt} You should say: ${bullets.join('. ')}`;
}

const SPEAKING_TOPIC_TAG_MAP: Record<SpeakingTopicId, string> = {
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

export type SpeakingTopicId =
  | 'education'
  | 'environment'
  | 'work'
  | 'health'
  | 'technology'
  | 'society'
  | 'cities'
  | 'economy'
  | 'culture';

export type SpeakingMode = 'three_rounds' | 'exam';

export interface SpeakingPart3Question {
  id: string;
  questionEn: string;
  questionVi: string;
  frameEn: string;
  keyIdeaVi: string;
}

export interface SpeakingCueCard {
  id: string;
  topicId: SpeakingTopicId;
  titleEn: string;
  titleVi: string;
  prompt: string;
  bullets: [string, string, string, string];
  ideaHintsVi: string[];
  fallbackCollocations: string[];
  part3: [SpeakingPart3Question, SpeakingPart3Question, SpeakingPart3Question];
}

export interface TargetCollocation {
  text: string;
  source: 'learned' | 'suggested';
  meaningVi?: string;
}

export interface SpeakingHistoryEntry {
  count: number;
  lastPracticedAt: number;
  lastMode: SpeakingMode;
}

export type SpeakingHistoryMap = Record<string, SpeakingHistoryEntry>;

export const SPEAKING_CUE_CARDS: SpeakingCueCard[] = speakingCueCardsData as SpeakingCueCard[];

export const SPEAKING_TOPIC_ORDER: SpeakingTopicId[] = [
  'education',
  'environment',
  'work',
  'health',
  'technology',
  'society',
  'cities',
  'economy',
  'culture'
];

export const SPEAKING_TOPIC_META: Record<SpeakingTopicId, { labelVi: string; icon: string }> = {
  education: { labelVi: 'Giáo dục', icon: '🎓' },
  environment: { labelVi: 'Môi trường', icon: '🌿' },
  work: { labelVi: 'Công việc', icon: '💼' },
  health: { labelVi: 'Sức khỏe', icon: '💪' },
  technology: { labelVi: 'Công nghệ', icon: '📱' },
  society: { labelVi: 'Xã hội', icon: '🤝' },
  cities: { labelVi: 'Đô thị', icon: '🏙️' },
  economy: { labelVi: 'Kinh tế', icon: '💰' },
  culture: { labelVi: 'Văn hóa', icon: '🏮' }
};

export interface ThreeRoundConfig {
  round: 1 | 2 | 3;
  label: string;
  durationMs: number;
  durationLabel: string;
}

export const THREE_ROUNDS_CONFIG: readonly ThreeRoundConfig[] = [
  { round: 1, label: 'Lượt 1', durationMs: 150_000, durationLabel: '2:30' },
  { round: 2, label: 'Lượt 2', durationMs: 120_000, durationLabel: '2:00' },
  { round: 3, label: 'Lượt 3', durationMs: 90_000, durationLabel: '1:30' }
] as const;

export const EXAM_PREP_DURATION_MS = 60_000;
export const EXAM_PART2_DURATION_MS = 120_000;
export const EXAM_PART3_DURATION_MS = 60_000;

export interface SpeakingSelfCheckItem {
  id: string;
  label: string;
}

export const SPEAKING_SELF_CHECK_ITEMS: readonly SpeakingSelfCheckItem[] = [
  { id: 'smooth', label: 'Nói liền mạch, ít bị khựng lâu' },
  { id: 'phrases', label: 'Dùng được ít nhất 2 cụm từ gợi ý' },
  { id: 'linkers', label: 'Có từ nối ý (Firstly, Besides, So...)' },
  { id: 'complete', label: 'Đủ các ý trong đề và có ví dụ' }
] as const;

export const SPEAKING_HISTORY_STORAGE_KEY = 'vf_speaking_history_v1';

function normalizePhraseKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function getTopicLearnedCards(
  topicId: SpeakingTopicId,
  cards: EffectiveCard[]
): EffectiveCard[] {
  const expectedTag = SPEAKING_TOPIC_TAG_MAP[topicId];
  return cards
    .filter((c) => c.deck === 'ielts4to6' && !c.isSuspended && !c.isNew && c.tag === expectedTag)
    .sort((a, b) => {
      if (b.repetitions !== a.repetitions) return b.repetitions - a.repetitions;
      return (b.lastReviewed ?? 0) - (a.lastReviewed ?? 0);
    });
}

export function countLearnedTopicCollocations(
  topicId: SpeakingTopicId,
  cards: EffectiveCard[]
): number {
  return getTopicLearnedCards(topicId, cards).length;
}

export function resolveTargetCollocations(
  cueCard: SpeakingCueCard,
  cards: EffectiveCard[],
  limit = 6
): TargetCollocation[] {
  const results: TargetCollocation[] = [];
  const seen = new Set<string>();

  const learnedCards = getTopicLearnedCards(cueCard.topicId, cards);
  for (const card of learnedCards) {
    if (results.length >= limit) break;
    const candidate =
      card.collocations && card.collocations.length > 0 && card.collocations[0].trim()
        ? card.collocations[0].trim()
        : card.word.trim();
    const key = normalizePhraseKey(candidate);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    results.push({
      text: candidate,
      source: 'learned',
      meaningVi: card.meaning
    });
  }

  for (const phrase of cueCard.fallbackCollocations) {
    if (results.length >= limit) break;
    const trimmed = phrase.trim();
    const key = normalizePhraseKey(trimmed);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    results.push({
      text: trimmed,
      source: 'suggested'
    });
  }

  return results;
}

export function pickRandomCueCard(
  cueCards: SpeakingCueCard[],
  history: SpeakingHistoryMap,
  topicFilter: SpeakingTopicId | 'all',
  excludeId?: string,
  rng: () => number = Math.random
): SpeakingCueCard | null {
  const filtered =
    topicFilter === 'all' ? cueCards : cueCards.filter((c) => c.topicId === topicFilter);
  if (filtered.length === 0) return null;

  const withoutExcluded =
    excludeId && filtered.length > 1 ? filtered.filter((c) => c.id !== excludeId) : filtered;
  const unpracticed = withoutExcluded.filter((c) => !history[c.id]?.count);
  const pool = unpracticed.length > 0 ? unpracticed : withoutExcluded;
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(rng() * pool.length)));
  return pool[index] ?? null;
}

export function getRecordingFileExtension(mimeType: string): 'm4a' | 'ogg' | 'webm' {
  const lower = mimeType.toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) return 'm4a';
  if (lower.includes('ogg')) return 'ogg';
  return 'webm';
}

function slugifySegment(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function buildRecordingFilename(cueCardId: string, label: string, mimeType: string): string {
  const idPart = slugifySegment(cueCardId) || 'topic';
  const labelPart = slugifySegment(label) || 'audio';
  const ext = getRecordingFileExtension(mimeType);
  return `speaking-${idPart}-${labelPart}.${ext}`;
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

export function readSpeakingHistory(storage?: Storage): SpeakingHistoryMap {
  const target = getSafeStorage(storage);
  if (!target) return {};
  try {
    const raw = target.getItem(SPEAKING_HISTORY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: SpeakingHistoryMap = {};
    for (const [id, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const obj = entry as Record<string, unknown>;
      const count = typeof obj.count === 'number' && Number.isFinite(obj.count) ? Math.max(0, Math.floor(obj.count)) : 0;
      const lastPracticedAt =
        typeof obj.lastPracticedAt === 'number' && Number.isFinite(obj.lastPracticedAt)
          ? obj.lastPracticedAt
          : 0;
      const lastMode: SpeakingMode = obj.lastMode === 'exam' ? 'exam' : 'three_rounds';
      if (count > 0) {
        result[id] = { count, lastPracticedAt, lastMode };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function recordSpeakingCompletion(
  cueCardId: string,
  mode: SpeakingMode,
  now: number = Date.now(),
  storage?: Storage
): SpeakingHistoryMap {
  const current = readSpeakingHistory(storage);
  const existing = current[cueCardId];
  const next: SpeakingHistoryMap = {
    ...current,
    [cueCardId]: {
      count: (existing?.count ?? 0) + 1,
      lastPracticedAt: now,
      lastMode: mode
    }
  };
  const target = getSafeStorage(storage);
  if (target) {
    try {
      target.setItem(SPEAKING_HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota / private mode errors
    }
  }
  return next;
}
