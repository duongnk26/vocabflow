import { beforeEach, describe, expect, it } from 'vitest';
import {
  attachAiFeedbackToLatestRevision,
  compareParagraphRevisions,
  listPortfolioEntries,
  MAX_PORTFOLIO_PROMPTS,
  MAX_REVISIONS_PER_PROMPT,
  readWritingPortfolio,
  recordParagraphRevision,
  WRITING_PORTFOLIO_STORAGE_KEY
} from '../src/domain/writingPortfolio';
import type { OfflineParagraphAnalysis } from '../src/domain/writingParagraph';
import type { WritingFeedback } from '../src/domain/writingFeedback';

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    key(index: number) {
      return [...data.keys()][index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    }
  };
}

function makeAnalysis(overrides: Partial<OfflineParagraphAnalysis> = {}): OfflineParagraphAnalysis {
  return {
    wordCount: 68,
    sentenceCount: 4,
    meetsWordRange: true,
    detectedLinkers: ['however', 'therefore'],
    overusedLinkers: [],
    matchedTargets: ['practical skills'],
    repeatedWords: [],
    complexMarkers: ['although'],
    punctuationOk: true,
    criteria: [
      {
        key: 'taskResponse',
        shortLabel: 'TR/TA',
        labelVi: 'Độ đầy đủ ý',
        passed: true,
        summaryVi: '68 từ · 4 câu',
        detailVi: 'Độ dài hợp lý.'
      },
      {
        key: 'coherence',
        shortLabel: 'CC',
        labelVi: 'Mạch lạc & từ nối',
        passed: true,
        summaryVi: '2 từ nối',
        detailVi: 'Tốt.'
      },
      {
        key: 'lexical',
        shortLabel: 'LR',
        labelVi: 'Từ vựng & tránh lặp',
        passed: false,
        summaryVi: '1/3 từ mục tiêu',
        detailVi: 'Lặp từ nội dung: “people” (3×).'
      },
      {
        key: 'grammar',
        shortLabel: 'GRA',
        labelVi: 'Ngữ pháp & câu phức',
        passed: true,
        summaryVi: '1 dấu hiệu câu phức',
        detailVi: 'Chuẩn.'
      }
    ],
    passedCount: 3,
    isPassed: true,
    ...overrides
  };
}

function makeAiFeedback(band: number): WritingFeedback {
  return {
    estimatedBand: band,
    scores: {
      taskResponse: band,
      coherence: band,
      lexical: band,
      grammar: band
    },
    wordCount: 68,
    strengthsVi: ['Ý rõ ràng'],
    improvementsVi: ['Đa dạng hóa từ vựng'],
    sentenceUpgrades: [],
    upgradedParagraphEn: 'Upgraded sample.',
    modelUsed: 'gemini-flash-latest'
  };
}

describe('writingPortfolio', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true
    });
  });

  it('creates v1, deduplicates identical text, and caps revisions at MAX_REVISIONS_PER_PROMPT', () => {
    const first = recordParagraphRevision({
      itemId: 'w-para-01',
      text: 'Draft version one text.',
      analysis: makeAnalysis({ passedCount: 2, isPassed: false }),
      nowMs: 1000
    });
    expect(first.savedVersion).toBe(1);
    expect(first.portfolio['w-para-01'].revisions).toHaveLength(1);

    // Same text updates in place without bumping version
    const dup = recordParagraphRevision({
      itemId: 'w-para-01',
      text: '  Draft version one text.  ',
      analysis: makeAnalysis({ passedCount: 3, isPassed: true }),
      nowMs: 2000
    });
    expect(dup.savedVersion).toBe(1);
    expect(dup.portfolio['w-para-01'].revisions).toHaveLength(1);
    expect(dup.portfolio['w-para-01'].revisions[0].passedCount).toBe(3);

    // Add v2, v3, v4 -> only keeps latest 3 (v2, v3, v4)
    recordParagraphRevision({
      itemId: 'w-para-01',
      text: 'Draft v2',
      analysis: makeAnalysis(),
      nowMs: 3000
    });
    recordParagraphRevision({
      itemId: 'w-para-01',
      text: 'Draft v3',
      analysis: makeAnalysis(),
      nowMs: 4000
    });
    const fourth = recordParagraphRevision({
      itemId: 'w-para-01',
      text: 'Draft v4',
      analysis: makeAnalysis({ passedCount: 4 }),
      nowMs: 5000
    });

    expect(fourth.savedVersion).toBe(4);
    const revs = fourth.portfolio['w-para-01'].revisions;
    expect(revs).toHaveLength(MAX_REVISIONS_PER_PROMPT);
    expect(revs.map((r) => r.version)).toEqual([2, 3, 4]);
  });

  it('prunes total prompts to MAX_PORTFOLIO_PROMPTS keeping most recent', () => {
    for (let i = 1; i <= MAX_PORTFOLIO_PROMPTS + 5; i += 1) {
      recordParagraphRevision({
        itemId: `w-para-${String(i).padStart(2, '0')}`,
        text: `Paragraph ${i}`,
        analysis: makeAnalysis(),
        nowMs: i * 1000
      });
    }
    const entries = listPortfolioEntries(readWritingPortfolio());
    expect(entries).toHaveLength(MAX_PORTFOLIO_PROMPTS);
    expect(entries[0].itemId).toBe(`w-para-${MAX_PORTFOLIO_PROMPTS + 5}`);
    expect(entries[entries.length - 1].itemId).toBe('w-para-06');
  });

  it('attaches AI feedback to the latest revision and computes comparison deltas', () => {
    recordParagraphRevision({
      itemId: 'w-para-02',
      text: 'First version with repeated people words.',
      analysis: makeAnalysis({
        wordCount: 55,
        passedCount: 2,
        isPassed: false,
        repeatedWords: [{ word: 'people', count: 3 }],
        matchedTargets: ['public transport']
      }),
      nowMs: 1000
    });
    attachAiFeedbackToLatestRevision('w-para-02', makeAiFeedback(5.0), 1100);

    recordParagraphRevision({
      itemId: 'w-para-02',
      text: 'Second improved version without repetition.',
      analysis: makeAnalysis({
        wordCount: 72,
        passedCount: 4,
        isPassed: true,
        repeatedWords: [],
        matchedTargets: ['public transport', 'carbon emissions']
      }),
      nowMs: 2000
    });
    const afterAi = attachAiFeedbackToLatestRevision('w-para-02', makeAiFeedback(5.5), 2100);

    const [v1, v2] = afterAi['w-para-02'].revisions;
    expect(v1.aiBand).toBe(5.0);
    expect(v2.aiBand).toBe(5.5);
    expect(v2.aiImprovementsVi).toEqual(['Đa dạng hóa từ vựng']);

    const cmp = compareParagraphRevisions(v1, v2);
    expect(cmp.wordDelta).toBe(17);
    expect(cmp.passedCriteriaDelta).toBe(2);
    expect(cmp.repeatedWordsDelta).toBe(-1);
    expect(cmp.matchedTargetsDelta).toBe(1);
    expect(cmp.aiBandDelta).toBe(0.5);
    expect(cmp.summaryLabelVi).toContain('+0.5');

    // Without AI band on one revision, aiBandDelta is null
    const noAiCmp = compareParagraphRevisions({ ...v1, aiBand: undefined }, v2);
    expect(noAiCmp.aiBandDelta).toBeNull();
  });

  it('recovers gracefully from malformed JSON in localStorage', () => {
    window.localStorage.setItem(WRITING_PORTFOLIO_STORAGE_KEY, '{not-valid-json');
    expect(readWritingPortfolio()).toEqual({});
  });
});
