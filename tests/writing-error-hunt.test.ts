import { describe, expect, it } from 'vitest';
import rawErrorHunt from '../src/data/writingErrorHunt.json';
import {
  buildErrorHuntRetrySession,
  buildErrorHuntSession,
  computeErrorHuntSummary,
  evaluateErrorHuntTypedFix,
  joinErrorHuntSegments,
  type ErrorHuntCategory,
  type WritingErrorHuntItem
} from '../src/domain/writingErrorHunt';
import type { WritingHistoryMap } from '../src/domain/writingProgress';

const ITEMS = rawErrorHunt as WritingErrorHuntItem[];

describe('Writing Error Hunt dataset invariants', () => {
  it('contains exactly 60 items distributed 20/15/15/10 across the 4 target categories', () => {
    expect(ITEMS).toHaveLength(60);

    const ids = new Set<string>();
    const counts: Record<ErrorHuntCategory, number> = {
      word_form: 0,
      active_passive: 0,
      cohesion: 0,
      agreement_tense: 0
    };

    for (const item of ITEMS) {
      expect(ids.has(item.id)).toBe(false);
      ids.add(item.id);
      counts[item.category] += 1;

      expect(item.segments.length).toBeGreaterThanOrEqual(3);
      expect(item.errorSegmentIndex).toBeGreaterThanOrEqual(0);
      expect(item.errorSegmentIndex).toBeLessThan(item.segments.length);
      expect(item.options).toHaveLength(4);
      expect(new Set(item.options.map((o) => o.trim().toLowerCase())).size).toBe(4);
      expect(item.correctIndex).toBeGreaterThanOrEqual(0);
      expect(item.correctIndex).toBeLessThanOrEqual(3);

      const primary = item.options[item.correctIndex];
      expect(item.acceptedFixes).toContain(primary);

      const rebuiltSegments = [...item.segments];
      rebuiltSegments[item.errorSegmentIndex] = primary;
      expect(joinErrorHuntSegments(rebuiltSegments), `Sentence mismatch for ${item.id}`).toBe(
        item.correctedSentenceEn
      );
      expect(item.ruleTipVi.trim().length).toBeGreaterThan(0);
      expect(item.explainVi.trim().length).toBeGreaterThan(0);
    }

    expect(counts).toEqual({
      word_form: 20,
      active_passive: 15,
      cohesion: 15,
      agreement_tense: 10
    });
  });
});

describe('Writing Error Hunt domain engine', () => {
  it('prioritizes missed -> unseen -> oldest mastered items in session builder', () => {
    const subset = ITEMS.slice(0, 4);
    const history: WritingHistoryMap = {
      [subset[0].id]: { attempts: 2, correct: 2, lastResult: 'correct', lastSeenAt: 100 },
      [subset[1].id]: { attempts: 1, correct: 0, lastResult: 'wrong', lastSeenAt: 500 },
      [subset[2].id]: { attempts: 1, correct: 1, lastResult: 'correct', lastSeenAt: 900 }
    };

    const session = buildErrorHuntSession({
      items: subset,
      history,
      count: 4,
      rng: () => 0.41
    });

    expect(session.questions.map((q) => q.item.id)).toEqual([
      subset[1].id,
      subset[3].id,
      subset[0].id,
      subset[2].id
    ]);

    for (const q of session.questions) {
      expect(q.options).toHaveLength(4);
      expect(q.options.filter((o) => o.isCorrect)).toHaveLength(1);
    }

    const retry = buildErrorHuntRetrySession([subset[0], subset[1], subset[0]], () => 0.5);
    expect(retry).toHaveLength(2);
  });

  it('evaluates typed fixes fairly including accepted alternatives, punctuation, and US/UK spelling', () => {
    const wfItem = ITEMS.find((x) => x.id === 'eh:wf:01')!;
    expect(evaluateErrorHuntTypedFix('', wfItem).isEmpty).toBe(true);
    expect(evaluateErrorHuntTypedFix('  DEVELOPMENT  ', wfItem).isCorrect).toBe(true);
    expect(evaluateErrorHuntTypedFix('expansion', wfItem).isCorrect).toBe(true);
    expect(evaluateErrorHuntTypedFix('develop', wfItem).isCorrect).toBe(false);

    const coItem = ITEMS.find((x) => x.id === 'eh:co:05')!;
    expect(evaluateErrorHuntTypedFix('Consequently', coItem).isCorrect).toBe(true);
    expect(evaluateErrorHuntTypedFix('as a result,', coItem).isCorrect).toBe(true);

    const usUkMock: WritingErrorHuntItem = {
      ...wfItem,
      id: 'mock:usuk',
      options: ['organisation', 'organise', 'organising', 'organised'],
      correctIndex: 0,
      acceptedFixes: ['organisation']
    };
    expect(evaluateErrorHuntTypedFix('organization', usUkMock).isCorrect).toBe(true);
  });

  it('computes accurate 4-category diagnostic summary stats', () => {
    const summary = computeErrorHuntSummary([
      {
        itemId: 'eh:wf:01',
        category: 'word_form',
        isCorrect: true,
        spotAttempts: 1,
        wasAutoRevealed: false,
        fixIsCorrect: true
      },
      {
        itemId: 'eh:ap:01',
        category: 'active_passive',
        isCorrect: false,
        spotAttempts: 3,
        wasAutoRevealed: true,
        fixIsCorrect: true
      },
      {
        itemId: 'eh:co:01',
        category: 'cohesion',
        isCorrect: true,
        spotAttempts: 2,
        wasAutoRevealed: false,
        fixIsCorrect: true
      },
      {
        itemId: 'eh:at:01',
        category: 'agreement_tense',
        isCorrect: false,
        spotAttempts: 1,
        wasAutoRevealed: false,
        fixIsCorrect: false
      }
    ]);

    expect(summary.total).toBe(4);
    expect(summary.correct).toBe(2);
    expect(summary.accuracyPct).toBe(50);
    expect(summary.firstTrySpotCount).toBe(2);
    expect(summary.autoRevealedCount).toBe(1);
    expect(summary.byCategory).toEqual({
      word_form: { total: 1, correct: 1 },
      active_passive: { total: 1, correct: 0 },
      cohesion: { total: 1, correct: 1 },
      agreement_tense: { total: 1, correct: 0 }
    });
  });
});
