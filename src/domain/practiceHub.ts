import type { CoreIeltsSkillId, PracticeSkillId } from '../types/vocab.js';

export type { CoreIeltsSkillId, PracticeSkillId };

export interface PracticeSkillRecord {
  lastPracticedDate: string | null; // YYYY-MM-DD (studyDateStr)
  sessionsCount: number;
}

export type PracticeHistoryMap = Record<PracticeSkillId, PracticeSkillRecord>;

export interface PracticeSkillMeta {
  id: PracticeSkillId;
  label: string;
  durationLabel: string;
  subtitle?: string;
}

export const PRACTICE_HUB_STORAGE_KEY = 'kiwi_practice_hub_v1';

export const PRACTICE_SKILL_ORDER: PracticeSkillId[] = [
  'listening',
  'speaking',
  'reading',
  'writing',
  'colloc'
];

export const CORE_SKILL_IDS: PracticeSkillId[] = [
  'listening',
  'speaking',
  'reading',
  'writing'
];

export const PRACTICE_SKILL_META: Record<PracticeSkillId, PracticeSkillMeta> = {
  listening: {
    id: 'listening',
    label: 'Nghe',
    durationLabel: '3 phút',
    subtitle: 'Bắt bẫy Part 3–4'
  },
  speaking: {
    id: 'speaking',
    label: 'Nói',
    durationLabel: '3 phút',
    subtitle: 'Cue card · Part 2–3'
  },
  reading: {
    id: 'reading',
    label: 'Đọc',
    durationLabel: '3–6 phút',
    subtitle: 'Đoạn ngắn · Paraphrase'
  },
  writing: {
    id: 'writing',
    label: 'Viết',
    durationLabel: '4–7 phút',
    subtitle: 'Câu · Task 1 · Đoạn'
  },
  colloc: { id: 'colloc', label: 'Cụm từ & Họ từ', durationLabel: '3 phút' }
};

export function createEmptyPracticeHistory(): PracticeHistoryMap {
  return {
    listening: { lastPracticedDate: null, sessionsCount: 0 },
    speaking: { lastPracticedDate: null, sessionsCount: 0 },
    reading: { lastPracticedDate: null, sessionsCount: 0 },
    writing: { lastPracticedDate: null, sessionsCount: 0 },
    colloc: { lastPracticedDate: null, sessionsCount: 0 }
  };
}

function normalizeRecord(raw: unknown): PracticeSkillRecord {
  if (!raw || typeof raw !== 'object') {
    return { lastPracticedDate: null, sessionsCount: 0 };
  }
  const obj = raw as { lastPracticedDate?: unknown; sessionsCount?: unknown };
  const lastPracticedDate =
    typeof obj.lastPracticedDate === 'string' && obj.lastPracticedDate.trim().length > 0
      ? obj.lastPracticedDate
      : null;
  const sessionsCount =
    typeof obj.sessionsCount === 'number' && Number.isFinite(obj.sessionsCount) && obj.sessionsCount > 0
      ? Math.floor(obj.sessionsCount)
      : 0;
  return { lastPracticedDate, sessionsCount };
}

export function readPracticeHistory(storage?: Storage): PracticeHistoryMap {
  const base = createEmptyPracticeHistory();
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return base;
    const raw = store.getItem(PRACTICE_HUB_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<Record<PracticeSkillId, unknown>>;
    if (!parsed || typeof parsed !== 'object') return base;
    for (const id of PRACTICE_SKILL_ORDER) {
      base[id] = normalizeRecord(parsed[id]);
    }
    return base;
  } catch {
    return base;
  }
}

export function recordPracticeCompletion(
  skillId: PracticeSkillId,
  studyDateStr: string,
  storage?: Storage
): PracticeHistoryMap {
  const current = readPracticeHistory(storage);
  const prev = current[skillId];
  const next: PracticeHistoryMap = {
    ...current,
    [skillId]: {
      lastPracticedDate: studyDateStr,
      sessionsCount: prev.sessionsCount + 1
    }
  };
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (store) {
      store.setItem(PRACTICE_HUB_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
  return next;
}

export function getRecommendedPracticeSkill(
  history: PracticeHistoryMap,
  studyDateStr: string,
  availableSkills: readonly PracticeSkillId[] = PRACTICE_SKILL_ORDER
): PracticeSkillId {
  const candidates = PRACTICE_SKILL_ORDER.filter((id) => availableSkills.includes(id));
  if (candidates.length === 0) return 'listening';

  const notDoneToday = candidates.filter((id) => history[id]?.lastPracticedDate !== studyDateStr);
  if (notDoneToday.length === 0) {
    return candidates[0];
  }

  // Prefer never-practiced skills first (in PRACTICE_SKILL_ORDER), then oldest date.
  let best = notDoneToday[0];
  for (let i = 1; i < notDoneToday.length; i += 1) {
    const id = notDoneToday[i];
    const bestDate = history[best]?.lastPracticedDate ?? null;
    const curDate = history[id]?.lastPracticedDate ?? null;
    if (bestDate === null) continue;
    if (curDate === null) {
      best = id;
    } else if (curDate < bestDate) {
      best = id;
    }
  }
  return best;
}

export function countCompletedToday(
  history: PracticeHistoryMap,
  studyDateStr: string,
  availableSkills: readonly PracticeSkillId[] = PRACTICE_SKILL_ORDER
): number {
  return availableSkills.filter((id) => history[id]?.lastPracticedDate === studyDateStr).length;
}
