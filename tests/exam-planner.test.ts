import { describe, expect, it } from 'vitest';
import { createBackupV2Payload, parseBackupJSON } from '../src/domain/backup';
import {
  computeExamPlan,
  computeLeechSummary,
  computeWorkloadForecast,
  EXAM_MASTERY_BUFFER_DAYS,
  isValidIsoDate,
  sanitizeExamDate,
  snapToPresetNewLimit
} from '../src/domain/examPlanner';
import { DEFAULT_DAY_ROLLOVER_HOUR, getStudyDayStartMs } from '../src/domain/date';
import type { EffectiveCard, UserSettings, UserStats } from '../src/types/vocab';

const DAY_MS = 24 * 60 * 60 * 1000;

function makeCard(overrides: Partial<EffectiveCard> & { id: string }): EffectiveCard {
  return {
    deck: 'ielts4to6',
    word: overrides.id,
    pos: 'noun',
    ipa: '',
    meaning: 'nghĩa',
    exampleEn: 'Example sentence.',
    exampleVi: 'Câu ví dụ.',
    note: '',
    tag: 'education',
    repetitions: 0,
    interval: 0,
    easeFactor: 2.5,
    nextReview: 0,
    isNew: true,
    lastReviewed: null,
    createdAt: 1,
    isCatalog: true,
    isCustom: false,
    state: 'new',
    stepIndex: 0,
    lapses: 0,
    stability: null,
    difficulty: null,
    isSuspended: false,
    buriedUntil: null,
    resetAt: null,
    ...overrides
  };
}

describe('Exam Planner — date validation & pace calculator', () => {
  it('validates strict ISO YYYY-MM-DD calendar dates', () => {
    expect(isValidIsoDate('2026-08-15')).toBe(true);
    expect(isValidIsoDate('2028-02-29')).toBe(true); // leap year
    expect(isValidIsoDate('2026-02-29')).toBe(false); // non-leap year
    expect(isValidIsoDate('2026-02-30')).toBe(false);
    expect(isValidIsoDate('15/08/2026')).toBe(false);
    expect(sanitizeExamDate(' 2026-09-01 ')).toBe('2026-09-01');
    expect(sanitizeExamDate('')).toBeNull();
    expect(sanitizeExamDate(null)).toBeNull();
  });

  it('computes daily new-card pace with 21-day mastery buffer', () => {
    const now = new Date(2026, 4, 1, 10, 0, 0).getTime(); // 2026-05-01 10:00 local
    // 51 days away => 30 effective new-card days (51 - 21)
    const examDate = '2026-06-21';

    const cards: EffectiveCard[] = [
      ...Array.from({ length: 300 }, (_, i) => makeCard({ id: `ielts-new-${i}`, deck: 'ielts4to6', isNew: true })),
      ...Array.from({ length: 50 }, (_, i) =>
        makeCard({ id: `ielts-m-${i}`, deck: 'ielts4to6', isNew: false, state: 'review', interval: 30 })
      ),
      // Suspended card should be excluded
      makeCard({ id: 'ielts-susp', deck: 'ielts4to6', isNew: true, isSuspended: true }),
      // Oxford card should be excluded under ielts_only, included under ielts_full
      makeCard({ id: 'ox-new', deck: 'oxford3000', isNew: true })
    ];

    const plan = computeExamPlan(cards, {
      examDate,
      scope: 'ielts_only',
      now,
      rolloverHour: DEFAULT_DAY_ROLLOVER_HOUR
    });

    expect(plan.daysRemaining).toBe(51);
    expect(plan.bufferDays).toBe(EXAM_MASTERY_BUFFER_DAYS);
    expect(plan.effectiveNewCardDays).toBe(30);
    expect(plan.remainingNewCards).toBe(300);
    expect(plan.masteredCards).toBe(50);
    expect(plan.recommendedNewPerDay).toBe(10); // ceil(300 / 30)
    expect(plan.suggestedPresetLimit).toBe(10);
    expect(plan.paceStatus).toBe('comfortable');

    const fullPlan = computeExamPlan(cards, {
      examDate,
      scope: 'ielts_full',
      now,
      rolloverHour: DEFAULT_DAY_ROLLOVER_HOUR
    });
    expect(fullPlan.remainingNewCards).toBe(301);
    expect(fullPlan.recommendedNewPerDay).toBe(11); // ceil(301 / 30)
    expect(fullPlan.suggestedPresetLimit).toBe(15);

    const with65Cards: EffectiveCard[] = [
      ...cards,
      makeCard({ id: 'i65-1', deck: 'ielts6to65', isNew: true }),
      makeCard({ id: 'i65-2', deck: 'ielts6to65', isNew: true })
    ];
    const plan65Only = computeExamPlan(with65Cards, {
      examDate,
      scope: 'ielts_65',
      targetBand: '6.5',
      now
    });
    expect(plan65Only.remainingNewCards).toBe(2);

    const full60 = computeExamPlan(with65Cards, {
      examDate,
      scope: 'ielts_full',
      targetBand: '6.0',
      now
    });
    expect(full60.remainingNewCards).toBe(301);

    const full65 = computeExamPlan(with65Cards, {
      examDate,
      scope: 'ielts_full',
      targetBand: '6.5',
      now
    });
    expect(full65.remainingNewCards).toBe(303);
  });

  it('switches to consolidation phase within the final 21 days', () => {
    const now = new Date(2026, 4, 1, 10, 0, 0).getTime(); // 2026-05-01
    const cards = [makeCard({ id: 'ielts-1', deck: 'ielts4to6', isNew: true })];

    const plan = computeExamPlan(cards, {
      examDate: '2026-05-15', // 14 days remaining <= 21
      scope: 'ielts_only',
      now
    });

    expect(plan.daysRemaining).toBe(14);
    expect(plan.effectiveNewCardDays).toBe(0);
    expect(plan.recommendedNewPerDay).toBe(0);
    expect(plan.paceStatus).toBe('consolidation');
  });

  it('handles unset, exam_today, exam_passed, completed, and intense paces', () => {
    const now = new Date(2026, 4, 10, 10, 0, 0).getTime(); // 2026-05-10
    const oneNew = [makeCard({ id: 'c1', isNew: true })];
    const allDone = [makeCard({ id: 'c2', isNew: false, state: 'review', interval: 25 })];

    expect(computeExamPlan(oneNew, { examDate: null, now }).paceStatus).toBe('unset');
    expect(computeExamPlan(oneNew, { examDate: '2026-05-10', now }).paceStatus).toBe('exam_today');
    expect(computeExamPlan(oneNew, { examDate: '2026-05-09', now }).paceStatus).toBe('exam_passed');
    expect(computeExamPlan(allDone, { examDate: '2026-07-01', now }).paceStatus).toBe('completed');

    // 400 new cards in 10 effective days => 40/day => intense
    const manyNew = Array.from({ length: 400 }, (_, i) => makeCard({ id: `n-${i}`, isNew: true }));
    const intense = computeExamPlan(manyNew, { examDate: '2026-06-10', now }); // 31 days => 10 eff
    expect(intense.recommendedNewPerDay).toBe(40);
    expect(intense.paceStatus).toBe('intense');
    expect(snapToPresetNewLimit(40)).toBe(40);
    expect(snapToPresetNewLimit(120)).toBe(50);
  });
});

describe('14-day FSRS Workload Forecast', () => {
  it('computes 14-day counts, peak day, time estimates, overload count, and exam marker', () => {
    const nowDate = new Date(2026, 4, 1, 10, 0, 0);
    const now = nowDate.getTime();
    const day0Start = getStudyDayStartMs(nowDate, DEFAULT_DAY_ROLLOVER_HOUR, 0);
    const day3Start = getStudyDayStartMs(nowDate, DEFAULT_DAY_ROLLOVER_HOUR, 3);
    const day10Start = getStudyDayStartMs(nowDate, DEFAULT_DAY_ROLLOVER_HOUR, 10);

    const cards: EffectiveCard[] = [
      // 15 overdue / due today
      ...Array.from({ length: 15 }, (_, i) =>
        makeCard({
          id: `today-${i}`,
          isNew: false,
          state: 'review',
          interval: 5,
          nextReview: day0Start + 1000
        })
      ),
      // 85 due on day +3 (heavy overload)
      ...Array.from({ length: 85 }, (_, i) =>
        makeCard({
          id: `d3-${i}`,
          isNew: false,
          state: 'review',
          interval: 10,
          nextReview: day3Start + 60_000
        })
      ),
      // 5 due on day +10
      ...Array.from({ length: 5 }, (_, i) =>
        makeCard({
          id: `d10-${i}`,
          isNew: false,
          state: 'review',
          interval: 14,
          nextReview: day10Start + 60_000
        })
      ),
      // Ignored: new card and suspended card
      makeCard({ id: 'new-ignored', isNew: true, nextReview: day0Start }),
      makeCard({
        id: 'susp-ignored',
        isNew: false,
        state: 'review',
        isSuspended: true,
        nextReview: day0Start
      }),
      // Outside 14-day window
      makeCard({
        id: 'far-future',
        isNew: false,
        state: 'review',
        nextReview: now + 20 * DAY_MS
      })
    ];

    const summary = computeWorkloadForecast(cards, {
      days: 14,
      now,
      rolloverHour: DEFAULT_DAY_ROLLOVER_HOUR,
      examDate: '2026-05-11' // day +10
    });

    expect(summary.days).toHaveLength(14);
    expect(summary.todayCount).toBe(15);
    expect(summary.todayMinutes).toBe(2); // 15 * 8s = 120s = 2m
    expect(summary.totalDue).toBe(105);
    expect(summary.peakDay?.count).toBe(85);
    expect(summary.peakDay?.severity).toBe('heavy');
    expect(summary.overloadedDays).toBe(1);
    expect(summary.examDayInWindow).toBe(true);
    expect(summary.days[10]?.isExamDay).toBe(true);
  });
});

describe('Leech Rescue Summary & Backup round-trip', () => {
  it('separates active leeches, suspended leeches, and at-risk cards sorted by lapses', () => {
    const cards: EffectiveCard[] = [
      makeCard({ id: 'leech-a', word: 'alleviate', isNew: false, state: 'review', lapses: 8, interval: 4 }),
      makeCard({ id: 'leech-b', word: 'ubiquitous', isNew: false, state: 'review', lapses: 12, interval: 2 }),
      makeCard({ id: 'leech-susp', word: 'ephemeral', isNew: false, state: 'review', lapses: 9, isSuspended: true }),
      makeCard({ id: 'risk-1', word: 'mitigate', isNew: false, state: 'review', lapses: 5, interval: 3 }),
      makeCard({ id: 'healthy', word: 'improve', isNew: false, state: 'review', lapses: 1, interval: 20 })
    ];

    const summary = computeLeechSummary(cards, 8);
    expect(summary.totalLeeches).toBe(3);
    expect(summary.activeLeeches.map((c) => c.id)).toEqual(['leech-b', 'leech-a']);
    expect(summary.suspendedLeeches.map((c) => c.id)).toEqual(['leech-susp']);
    expect(summary.atRiskCards.map((c) => c.id)).toEqual(['risk-1']);
  });

  it('preserves examDate and examScope in Backup v2 JSON round-trip', () => {
    const stats: UserStats = {
      streak: 5,
      lastStudyDate: '2026-05-01',
      todayDate: '2026-05-01',
      todayNewStudied: 10,
      todayReviewedCount: 20
    };
    const settings: UserSettings = {
      accent: 'en-US',
      autoPlay: true,
      dailyNewLimit: 15,
      theme: 'system',
      examDate: '2026-08-20',
      examScope: 'ielts_only'
    };

    const payload = createBackupV2Payload({
      stats,
      settings,
      progress: [],
      customCards: [],
      reviewLogs: []
    });
    const parsed = parseBackupJSON(JSON.stringify(payload));
    expect(parsed.settings.examDate).toBe('2026-08-20');
    expect(parsed.settings.examScope).toBe('ielts_only');
  });
});
