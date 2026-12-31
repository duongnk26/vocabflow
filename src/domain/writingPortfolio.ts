import type {
  WritingFeedback,
  WritingRubricScores,
  WritingUpgradedSentence
} from './writingFeedback';
import {
  MAX_PARAGRAPH_DRAFT_LEN,
  type OfflineParagraphAnalysis
} from './writingParagraph';

export const WRITING_PORTFOLIO_STORAGE_KEY = 'vf_writing_portfolio_v1';
export const MAX_PORTFOLIO_PROMPTS = 30;
export const MAX_REVISIONS_PER_PROMPT = 3;

export interface ParagraphRevisionSnapshot {
  version: number;
  text: string;
  createdAt: number;
  wordCount: number;
  passedCount: number;
  passed: boolean;
  repeatedWordsCount: number;
  matchedTargetsCount: number;
  offlineTipsVi: string[];
  aiBand?: number;
  aiScores?: WritingRubricScores;
  aiImprovementsVi?: string[];
  aiSentenceUpgrades?: WritingUpgradedSentence[];
}

export interface ParagraphPortfolioEntry {
  itemId: string;
  updatedAt: number;
  revisions: ParagraphRevisionSnapshot[];
}

export type WritingPortfolioMap = Record<string, ParagraphPortfolioEntry>;

export interface RevisionComparison {
  prevVersion: number;
  currVersion: number;
  wordDelta: number;
  passedCriteriaDelta: number;
  repeatedWordsDelta: number;
  matchedTargetsDelta: number;
  aiBandDelta: number | null;
  summaryLabelVi: string;
}

function savePortfolio(portfolio: WritingPortfolioMap): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(WRITING_PORTFOLIO_STORAGE_KEY, JSON.stringify(portfolio));
  } catch {
    // Ignore storage quota errors
  }
}

function sanitizeRubricScores(raw: unknown): WritingRubricScores | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const taskResponse = Number(obj.taskResponse);
  const coherence = Number(obj.coherence);
  const lexical = Number(obj.lexical);
  const grammar = Number(obj.grammar);
  if (
    !Number.isFinite(taskResponse) ||
    !Number.isFinite(coherence) ||
    !Number.isFinite(lexical) ||
    !Number.isFinite(grammar)
  ) {
    return undefined;
  }
  return { taskResponse, coherence, lexical, grammar };
}

function sanitizeRevision(raw: unknown): ParagraphRevisionSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.text !== 'string' || !obj.text.trim()) return null;

  const rev: ParagraphRevisionSnapshot = {
    version: typeof obj.version === 'number' && obj.version >= 1 ? Math.floor(obj.version) : 1,
    text: obj.text.slice(0, MAX_PARAGRAPH_DRAFT_LEN),
    createdAt: typeof obj.createdAt === 'number' ? obj.createdAt : Date.now(),
    wordCount: typeof obj.wordCount === 'number' ? obj.wordCount : 0,
    passedCount: typeof obj.passedCount === 'number' ? obj.passedCount : 0,
    passed: Boolean(obj.passed),
    repeatedWordsCount: typeof obj.repeatedWordsCount === 'number' ? obj.repeatedWordsCount : 0,
    matchedTargetsCount: typeof obj.matchedTargetsCount === 'number' ? obj.matchedTargetsCount : 0,
    offlineTipsVi: Array.isArray(obj.offlineTipsVi)
      ? obj.offlineTipsVi.filter((t): t is string => typeof t === 'string').slice(0, 4)
      : []
  };

  if (typeof obj.aiBand === 'number' && Number.isFinite(obj.aiBand)) {
    rev.aiBand = obj.aiBand;
  }
  const scores = sanitizeRubricScores(obj.aiScores);
  if (scores) {
    rev.aiScores = scores;
  }
  if (Array.isArray(obj.aiImprovementsVi)) {
    rev.aiImprovementsVi = obj.aiImprovementsVi
      .filter((t): t is string => typeof t === 'string')
      .slice(0, 3);
  }
  if (Array.isArray(obj.aiSentenceUpgrades)) {
    const upgrades = obj.aiSentenceUpgrades
      .filter((item): item is WritingUpgradedSentence => {
        if (!item || typeof item !== 'object') return false;
        const up = item as Record<string, unknown>;
        return (
          typeof up.original === 'string' &&
          up.original.trim().length > 0 &&
          typeof up.upgraded === 'string' &&
          up.upgraded.trim().length > 0 &&
          typeof up.reasonVi === 'string'
        );
      })
      .map((item) => ({
        original: item.original,
        upgraded: item.upgraded,
        reasonVi: item.reasonVi
      }))
      .slice(0, 3);
    if (upgrades.length > 0) {
      rev.aiSentenceUpgrades = upgrades;
    }
  }

  return rev;
}

export function readWritingPortfolio(): WritingPortfolioMap {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(WRITING_PORTFOLIO_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: WritingPortfolioMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const entry = value as Record<string, unknown>;
      const rawRevs = Array.isArray(entry.revisions) ? entry.revisions : [];
      const revisions = rawRevs
        .map(sanitizeRevision)
        .filter((r): r is ParagraphRevisionSnapshot => r !== null)
        .slice(-MAX_REVISIONS_PER_PROMPT);
      if (revisions.length === 0) continue;
      out[key] = {
        itemId: typeof entry.itemId === 'string' && entry.itemId ? entry.itemId : key,
        updatedAt:
          typeof entry.updatedAt === 'number'
            ? entry.updatedAt
            : revisions[revisions.length - 1].createdAt,
        revisions
      };
    }
    return out;
  } catch {
    return {};
  }
}

function prunePortfolio(portfolio: WritingPortfolioMap): WritingPortfolioMap {
  const entries = Object.values(portfolio);
  if (entries.length <= MAX_PORTFOLIO_PROMPTS) return portfolio;
  const keep = entries
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_PORTFOLIO_PROMPTS);
  const pruned: WritingPortfolioMap = {};
  for (const entry of keep) {
    pruned[entry.itemId] = entry;
  }
  return pruned;
}

export function recordParagraphRevision(params: {
  itemId: string;
  text: string;
  analysis: OfflineParagraphAnalysis;
  nowMs?: number;
}): { portfolio: WritingPortfolioMap; savedVersion: number } {
  const nowMs = params.nowMs ?? Date.now();
  const normalizedText = params.text.trim().slice(0, MAX_PARAGRAPH_DRAFT_LEN);
  const offlineTipsVi = params.analysis.criteria
    .filter((c) => !c.passed)
    .map((c) => c.detailVi)
    .slice(0, 4);

  const current = readWritingPortfolio();
  const existing = current[params.itemId];
  const prevRevisions = existing?.revisions ?? [];
  const latest = prevRevisions[prevRevisions.length - 1];

  let nextRevisions: ParagraphRevisionSnapshot[];
  let savedVersion: number;

  if (latest && latest.text === normalizedText) {
    savedVersion = latest.version;
    const updatedLatest: ParagraphRevisionSnapshot = {
      ...latest,
      createdAt: nowMs,
      wordCount: params.analysis.wordCount,
      passedCount: params.analysis.passedCount,
      passed: params.analysis.isPassed,
      repeatedWordsCount: params.analysis.repeatedWords.length,
      matchedTargetsCount: params.analysis.matchedTargets.length,
      offlineTipsVi
    };
    nextRevisions = [...prevRevisions.slice(0, -1), updatedLatest];
  } else {
    savedVersion = (latest?.version ?? 0) + 1;
    const newRev: ParagraphRevisionSnapshot = {
      version: savedVersion,
      text: normalizedText,
      createdAt: nowMs,
      wordCount: params.analysis.wordCount,
      passedCount: params.analysis.passedCount,
      passed: params.analysis.isPassed,
      repeatedWordsCount: params.analysis.repeatedWords.length,
      matchedTargetsCount: params.analysis.matchedTargets.length,
      offlineTipsVi
    };
    nextRevisions = [...prevRevisions, newRev].slice(-MAX_REVISIONS_PER_PROMPT);
  }

  const nextPortfolio = prunePortfolio({
    ...current,
    [params.itemId]: {
      itemId: params.itemId,
      updatedAt: nowMs,
      revisions: nextRevisions
    }
  });

  savePortfolio(nextPortfolio);
  return { portfolio: nextPortfolio, savedVersion };
}

export function attachAiFeedbackToLatestRevision(
  itemId: string,
  feedback: WritingFeedback,
  nowMs: number = Date.now()
): WritingPortfolioMap {
  const current = readWritingPortfolio();
  const existing = current[itemId];
  if (!existing || existing.revisions.length === 0) {
    return current;
  }

  const latest = existing.revisions[existing.revisions.length - 1];
  const updatedLatest: ParagraphRevisionSnapshot = {
    ...latest,
    aiBand: feedback.estimatedBand,
    aiScores: feedback.scores,
    aiImprovementsVi: feedback.improvementsVi.slice(0, 3),
    aiSentenceUpgrades: feedback.sentenceUpgrades.slice(0, 3)
  };

  const nextPortfolio: WritingPortfolioMap = {
    ...current,
    [itemId]: {
      ...existing,
      updatedAt: nowMs,
      revisions: [...existing.revisions.slice(0, -1), updatedLatest]
    }
  };

  savePortfolio(nextPortfolio);
  return nextPortfolio;
}

export function compareParagraphRevisions(
  prev: ParagraphRevisionSnapshot,
  curr: ParagraphRevisionSnapshot
): RevisionComparison {
  const wordDelta = curr.wordCount - prev.wordCount;
  const passedCriteriaDelta = curr.passedCount - prev.passedCount;
  const repeatedWordsDelta = curr.repeatedWordsCount - prev.repeatedWordsCount;
  const matchedTargetsDelta = curr.matchedTargetsCount - prev.matchedTargetsCount;
  const aiBandDelta =
    typeof prev.aiBand === 'number' && typeof curr.aiBand === 'number'
      ? Math.round((curr.aiBand - prev.aiBand) * 10) / 10
      : null;

  let summaryLabelVi = 'Bản mới đã được lưu — thử tối ưu thêm từ nối hoặc từ vựng nhé.';
  if (
    (aiBandDelta !== null && aiBandDelta > 0) ||
    passedCriteriaDelta > 0 ||
    repeatedWordsDelta < 0 ||
    matchedTargetsDelta > 0
  ) {
    summaryLabelVi =
      aiBandDelta !== null && aiBandDelta > 0
        ? `Tiến bộ rõ rệt! AI Band tăng +${aiBandDelta.toFixed(1)}`
        : 'Bản sửa có cải thiện rõ rệt so với bản trước!';
  } else if (
    (aiBandDelta !== null && aiBandDelta < 0) ||
    passedCriteriaDelta < 0 ||
    repeatedWordsDelta > 0
  ) {
    summaryLabelVi = 'Bản này giảm nhẹ một vài chỉ số — bạn có thể xem lại gợi ý để tinh chỉnh.';
  } else if (curr.passed && prev.passed) {
    summaryLabelVi = 'Phong độ ổn định — tiếp tục giữ chất lượng bài viết nhé!';
  }

  return {
    prevVersion: prev.version,
    currVersion: curr.version,
    wordDelta,
    passedCriteriaDelta,
    repeatedWordsDelta,
    matchedTargetsDelta,
    aiBandDelta,
    summaryLabelVi
  };
}

export function listPortfolioEntries(
  portfolio: WritingPortfolioMap
): ParagraphPortfolioEntry[] {
  return Object.values(portfolio).sort((a, b) => b.updatedAt - a.updatedAt);
}
