import { describe, expect, it, vi } from 'vitest';
import {
  buildCoachSnapshotData,
  buildCoachSnapshotFilename,
  COACH_CARD_HEIGHT,
  COACH_CARD_WIDTH,
  extractTopTroubledWords,
  formatCoachSnapshotText,
  renderCoachSnapshotToCanvas,
  sanitizeStudentName,
  wrapCanvasText
} from '../src/domain/coachExport';
import { computeWeeklyDigestSummary } from '../src/domain/weeklyDigest';
import type { EffectiveCard, PracticeSessionLog, ReviewLog } from '../src/types/vocab';

const NOW = new Date('2026-12-31T12:00:00Z').getTime();
const DAY_MS = 24 * 60 * 60 * 1000;

function makeCard(overrides: Partial<EffectiveCard> & { id: string; word: string }): EffectiveCard {
  return {
    deck: 'ielts4to6',
    pos: 'noun',
    ipa: '',
    meaning: 'nghĩa mẫu',
    exampleEn: '',
    exampleVi: '',
    note: '',
    tag: 'education',
    repetitions: 3,
    interval: 25,
    easeFactor: 2.5,
    nextReview: NOW + 2 * DAY_MS,
    isNew: false,
    lastReviewed: NOW - DAY_MS,
    createdAt: NOW - 30 * DAY_MS,
    isCatalog: true,
    isCustom: false,
    state: 'review',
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

function makeRichFixtures() {
  const cards: EffectiveCard[] = [
    makeCard({ id: 'c1', word: 'accommodate', lapses: 10, interval: 4 }),
    makeCard({ id: 'c2', word: 'phenomenon', lapses: 9, interval: 6 }),
    makeCard({ id: 'c3', word: 'environment', lapses: 2, interval: 10 }),
    makeCard({ id: 'c4', word: 'suspended-leech', lapses: 20, isSuspended: true }),
    makeCard({ id: 'c5', word: 'bureaucracy', lapses: 8, interval: 5 }),
    makeCard({ id: 'c6', word: 'conscientious', lapses: 8, interval: 3 }),
    makeCard({ id: 'c7', word: 'maintenance', lapses: 1, interval: 30 }),
    makeCard({ id: 'c8', word: 'curriculum', lapses: 1, interval: 28 }),
    makeCard({ id: 'c9', word: 'sustainable', lapses: 0, interval: 35 })
  ];

  const reviewLogs: ReviewLog[] = [
    // Current week logs (passed & failed, with spelling outcomes)
    {
      id: 'l1',
      cardId: 'c1',
      rating: 1,
      intervalAfter: 1,
      easeAfter: 2.2,
      reviewedAt: NOW - 1 * DAY_MS,
      mode: 'dictation',
      spellingCorrect: false
    },
    {
      id: 'l2',
      cardId: 'c1',
      rating: 3,
      intervalAfter: 4,
      easeAfter: 2.3,
      reviewedAt: NOW - 2 * DAY_MS,
      mode: 'dictation',
      spellingCorrect: false
    },
    {
      id: 'l3',
      cardId: 'c1',
      rating: 3,
      intervalAfter: 5,
      easeAfter: 2.4,
      reviewedAt: NOW - 3 * DAY_MS,
      mode: 'dictation',
      spellingCorrect: true
    },
    {
      id: 'l4',
      cardId: 'c3',
      rating: 1,
      intervalAfter: 2,
      easeAfter: 2.3,
      reviewedAt: NOW - 1 * DAY_MS,
      mode: 'cloze',
      spellingCorrect: false
    },
    {
      id: 'l5',
      cardId: 'c3',
      rating: 3,
      intervalAfter: 6,
      easeAfter: 2.4,
      reviewedAt: NOW - 2 * DAY_MS,
      mode: 'cloze',
      spellingCorrect: false
    },
    {
      id: 'l6',
      cardId: 'c3',
      rating: 3,
      intervalAfter: 10,
      easeAfter: 2.5,
      reviewedAt: NOW - 4 * DAY_MS,
      mode: 'cloze',
      spellingCorrect: true
    },
    {
      id: 'l7',
      cardId: 'c7',
      rating: 3,
      intervalAfter: 25,
      easeAfter: 2.5,
      reviewedAt: NOW - 1 * DAY_MS,
      mode: 'flashcard'
    },
    {
      id: 'l8',
      cardId: 'c8',
      rating: 4,
      intervalAfter: 28,
      easeAfter: 2.6,
      reviewedAt: NOW - 5 * DAY_MS,
      mode: 'dictation',
      spellingCorrect: true
    },
    // Previous week logs for delta calculations
    {
      id: 'p1',
      cardId: 'c9',
      rating: 3,
      intervalAfter: 35,
      easeAfter: 2.6,
      reviewedAt: NOW - 9 * DAY_MS,
      mode: 'flashcard'
    },
    {
      id: 'p2',
      cardId: 'c2',
      rating: 1,
      intervalAfter: 2,
      easeAfter: 2.1,
      reviewedAt: NOW - 10 * DAY_MS,
      mode: 'flashcard'
    }
  ];

  const practiceSessions: PracticeSessionLog[] = [
    {
      id: 'ps1',
      skill: 'listening',
      studyDate: '2026-12-28',
      weekKey: '2026-W53',
      totalItems: 10,
      correctItems: 8,
      accuracyPct: 80,
      durationSec: 180,
      qualified: true,
      basePoints: 1,
      completedAt: NOW - 3 * DAY_MS
    },
    {
      id: 'ps2',
      skill: 'speaking',
      studyDate: '2026-12-29',
      weekKey: '2026-W53',
      totalItems: 1,
      correctItems: 1,
      accuracyPct: 100,
      durationSec: 90,
      qualified: true,
      basePoints: 2,
      completedAt: NOW - 2 * DAY_MS
    },
    {
      id: 'ps3',
      skill: 'reading',
      studyDate: '2026-12-30',
      weekKey: '2026-W53',
      totalItems: 10,
      correctItems: 9,
      accuracyPct: 90,
      durationSec: 240,
      qualified: true,
      basePoints: 1,
      completedAt: NOW - 1 * DAY_MS
    },
    {
      id: 'ps4',
      skill: 'writing',
      studyDate: '2026-12-31',
      weekKey: '2026-W53',
      totalItems: 5,
      correctItems: 4,
      accuracyPct: 80,
      durationSec: 300,
      qualified: true,
      basePoints: 1.5,
      completedAt: NOW
    }
  ];

  const summary = computeWeeklyDigestSummary({
    logs: reviewLogs,
    cards,
    practiceSessions,
    streak: 7,
    longestStreak: 14,
    examDate: '2027-06-15',
    leechThreshold: 8,
    now: NOW
  });

  return { cards, reviewLogs, practiceSessions, summary };
}

function createMockCanvas() {
  const drawnTexts: string[] = [];
  const gradient = { addColorStop: vi.fn() };
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'round',
    lineJoin: 'round',
    font: '',
    textAlign: 'left',
    textBaseline: 'top',
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(),
    arcTo: vi.fn(),
    ellipse: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    setLineDash: vi.fn(),
    createLinearGradient: vi.fn(() => gradient),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    fillText: vi.fn((text: string) => {
      drawnTexts.push(text);
    })
  };

  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx)
  } as unknown as HTMLCanvasElement;

  return { canvas, ctx, drawnTexts };
}

describe('coachExport domain module', () => {
  it('maintains 100% numeric parity with computeWeeklyDigestSummary', () => {
    const { cards, reviewLogs, summary } = makeRichFixtures();
    const snapshot = buildCoachSnapshotData({
      summary,
      cards,
      reviewLogs,
      leechThreshold: 8,
      studentName: '  Nguyễn   Minh Tuấn  ',
      now: NOW
    });

    expect(snapshot.summary).toBe(summary);
    expect(snapshot.summary.weekKey).toBe(summary.weekKey);
    expect(snapshot.summary.rangeLabel).toBe(summary.rangeLabel);
    expect(snapshot.summary.totalReviews).toBe(summary.totalReviews);
    expect(snapshot.summary.reviewsDelta).toBe(summary.reviewsDelta);
    expect(snapshot.summary.activeDays).toBe(summary.activeDays);
    expect(snapshot.summary.retentionPct).toBe(summary.retentionPct);
    expect(snapshot.summary.retentionDelta).toBe(summary.retentionDelta);
    expect(snapshot.summary.newlyMasteredCount).toBe(summary.newlyMasteredCount);
    expect(snapshot.summary.totalMasteredCount).toBe(summary.totalMasteredCount);
    expect(snapshot.summary.spellingAccuracyPct).toBe(summary.spellingAccuracyPct);
    expect(snapshot.summary.spellingSampleCount).toBe(summary.spellingSampleCount);
    expect(snapshot.summary.currentStreak).toBe(summary.currentStreak);
    expect(snapshot.summary.longestStreak).toBe(summary.longestStreak);
    expect(snapshot.summary.ielts).toEqual(summary.ielts);
    expect(snapshot.summary.upcoming7dDueTotal).toBe(summary.upcoming7dDueTotal);
    expect(snapshot.summary.upcomingPeakDay).toEqual(summary.upcomingPeakDay);
    expect(snapshot.studentName).toBe('Nguyễn Minh Tuấn');
    expect(snapshot.fileName).toBe(`kiwivocab-coach-${summary.weekKey}.png`);
  });

  it('sanitizes student names and filenames safely', () => {
    expect(sanitizeStudentName('   ')).toBeNull();
    expect(sanitizeStudentName(null)).toBeNull();
    expect(sanitizeStudentName('a'.repeat(60))).toHaveLength(40);
    expect(buildCoachSnapshotFilename('2026-W53')).toBe('kiwivocab-coach-2026-W53.png');
    expect(buildCoachSnapshotFilename('../../weird key!')).toBe('kiwivocab-coach-weirdkey.png');
    expect(buildCoachSnapshotFilename('')).toBe('kiwivocab-coach-weekly.png');
  });

  it('merges active leeches and 7d spelling mistakes without duplicates and caps at 5', () => {
    const { cards, reviewLogs, summary } = makeRichFixtures();
    const troubled = extractTopTroubledWords({
      summary,
      cards,
      reviewLogs,
      leechThreshold: 8,
      now: NOW
    });

    expect(troubled).toHaveLength(5);
    // Suspended card must never appear
    expect(troubled.some((w) => w.word === 'suspended-leech')).toBe(false);
    // No duplicate cardIds
    expect(new Set(troubled.map((w) => w.cardId)).size).toBe(troubled.length);
    // Word appearing in both leech & spelling mistakes must be ranked first as 'both'
    expect(troubled[0].word).toBe('accommodate');
    expect(troubled[0].reason).toBe('both');
    expect(troubled[0].detailLabel).toContain('quên 10 lần');
    expect(troubled[0].detailLabel).toContain('2/3');
    // Pure spelling mistake appears with 'spelling' label
    const envItem = troubled.find((w) => w.word === 'environment');
    expect(envItem?.reason).toBe('spelling');
    expect(envItem?.detailLabel).toBe('sai chính tả 2/3');
  });

  it('falls back to summary.topLeechWords when cards array is omitted', () => {
    const { summary } = makeRichFixtures();
    const troubled = extractTopTroubledWords({ summary });
    expect(troubled.length).toBeGreaterThan(0);
    expect(troubled[0].detailLabel).toBe('từ hay quên');
    expect(troubled.map((t) => t.word)).toEqual(summary.topLeechWords);
  });

  it('formats complete Zalo/Messenger text including externalTasks hook', () => {
    const { cards, reviewLogs, summary } = makeRichFixtures();
    const snapshot = buildCoachSnapshotData({
      summary,
      cards,
      reviewLogs,
      leechThreshold: 8,
      studentName: 'Tuấn',
      externalTasks: [{ title: 'Cambridge 16 Test 1 Reading', scoreText: '28/40' }],
      now: NOW
    });

    const text = formatCoachSnapshotText(snapshot);
    expect(text).toContain('KIWIVOCAB — BÁO CÁO TUẦN');
    expect(text).toContain(summary.rangeLabel);
    expect(text).toContain(summary.weekKey);
    expect(text).toContain('Học viên: Tuấn');
    expect(text).toContain(`Còn ${summary.examDaysRemaining} ngày đến ngày thi IELTS`);
    expect(text).toContain('Chuỗi kỷ luật (Hardcore): 7 ngày');
    expect(text).toContain('Kỷ lục: 14');
    expect(text).toContain(`${summary.retentionPct}%`);
    expect(text).toContain('Chính tả (Dictation/Cloze)');
    expect(text).toContain('3 MỨC THƯỞNG ĐỘC LẬP');
    expect(text).toContain('5.5/6đ');
    expect(text).toContain('Cúp tuần Đề thật');
    expect(text).toContain('Nghe');
    expect(text).toContain('Nói');
    expect(text).toContain('Đọc');
    expect(text).toContain('Viết');
    expect(text).toContain('BÀI TẬP SÁCH NGOÀI (1)');
    expect(text).toContain('Cambridge 16 Test 1 Reading — 28/40');
    expect(text).toContain('TOP TỪ KHÓ CẦN CHÚ Ý');
    expect(text).toContain('accommodate');
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('NaN');
  });

  it('formats empty/new-student snapshot cleanly without NaN or undefined', () => {
    const emptySummary = computeWeeklyDigestSummary({
      logs: [],
      cards: [],
      practiceSessions: [],
      streak: 0,
      longestStreak: 0,
      now: NOW
    });
    const snapshot = buildCoachSnapshotData({ summary: emptySummary, now: NOW });
    const text = formatCoachSnapshotText(snapshot);

    expect(text).toContain('KIWIVOCAB — BÁO CÁO TUẦN');
    expect(text).toContain('0/7 ngày · 0 lượt ôn');
    expect(text).toContain('Chưa đủ dữ liệu');
    expect(text).toContain('Chưa có lượt luyện tuần này');
    expect(text).not.toContain('BÀI TẬP SÁCH NGOÀI');
    expect(text).not.toContain('TOP TỪ KHÓ CẦN CHÚ Ý');
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('NaN');
  });

  it('wraps long Vietnamese sentences and clamps with ellipsis', () => {
    const ctx = {
      measureText: (t: string) => ({ width: t.length * 10 })
    };
    const wrapped = wrapCanvasText(
      ctx,
      'Tuần này bạn giữ vững nhịp học rất tốt nhưng cần ôn kỹ những từ khó lặp lại trước khi thêm từ mới.',
      220,
      2
    );
    expect(wrapped).toHaveLength(2);
    expect(wrapped[1].endsWith('…')).toBe(true);
    expect(wrapCanvasText(ctx, '', 200)).toEqual([]);
  });

  it('renders 1080x1350 Canvas 2D card safely both without and with Path2D', () => {
    const { cards, reviewLogs, summary } = makeRichFixtures();
    const snapshot = buildCoachSnapshotData({
      summary,
      cards,
      reviewLogs,
      studentName: 'Tuấn',
      now: NOW
    });

    // Without Path2D (default jsdom)
    const { canvas: c1, drawnTexts: t1 } = createMockCanvas();
    renderCoachSnapshotToCanvas(snapshot, c1);
    expect(c1.width).toBe(COACH_CARD_WIDTH);
    expect(c1.height).toBe(COACH_CARD_HEIGHT);
    expect(t1).toContain(summary.rangeLabel);
    expect(t1).toContain(String(summary.totalReviews));
    expect(t1).toContain(`${summary.retentionPct}%`);
    expect(t1.some((line) => line.includes('5.5/6đ'))).toBe(true);
    expect(t1.some((line) => line.includes('Cúp tuần Đề thật'))).toBe(true);
    expect(t1.some((line) => line.includes('accommodate'))).toBe(true);
    expect(t1).toContain('KV');

    // With Path2D stubbed
    const originalPath2D = (globalThis as { Path2D?: unknown }).Path2D;
    (globalThis as { Path2D?: unknown }).Path2D = class MockPath2D {
      constructor(public d?: string) {}
    };
    try {
      const { canvas: c2, drawnTexts: t2 } = createMockCanvas();
      renderCoachSnapshotToCanvas(snapshot, c2);
      expect(c2.width).toBe(COACH_CARD_WIDTH);
      expect(c2.height).toBe(COACH_CARD_HEIGHT);
      expect(t2.some((line) => line.includes('Học viên: Tuấn'))).toBe(true);
      expect(t2).not.toContain('KV');
    } finally {
      (globalThis as { Path2D?: unknown }).Path2D = originalPath2D;
    }
  });
});
