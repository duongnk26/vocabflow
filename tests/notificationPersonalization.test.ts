import { describe, expect, it } from 'vitest';
import {
  analyzeStudyHabit,
  circularMinutesDiff,
  computeSmartAlerts,
  computeWeeklyDigestSummary,
  evaluatePushNotificationForUser,
  evaluateWeeklyPushRecapForUser,
  formatWeeklyDigestShareText,
  getIsoWeekKeyInZone
} from '../src/domain/notifications';
import { evaluateStreakStatus } from '../src/domain/streak';
import type { EffectiveCard, ReviewLog, UserSettings, UserStats } from '../src/types/vocab';

const DAY_MS = 24 * 60 * 60 * 1000;

function makeSettings(overrides: Partial<UserSettings> = {}): UserSettings {
  return {
    accent: 'en-US',
    autoPlay: false,
    dailyNewLimit: 15,
    theme: 'system',
    dayRolloverHour: 4,
    notifications: {
      enabled: true,
      dailyReminderTime: '20:00',
      timezone: 'Asia/Ho_Chi_Minh',
      streakRescueEnabled: true,
      examAndLoadAlerts: true,
      leechAlerts: true,
      appBadgeEnabled: true,
      quietHoursEnabled: true,
      quietHoursStart: '23:00',
      quietHoursEnd: '07:00',
      smartReminderAuto: false,
      weeklyRecapEnabled: true,
      weeklyDigestDay: 'sun'
    },
    ...overrides
  };
}

function makeCard(overrides: Partial<EffectiveCard> = {}): EffectiveCard {
  return {
    id: overrides.id ?? 'card-1',
    deck: overrides.deck ?? 'ielts4to6',
    word: overrides.word ?? 'ubiquitous',
    pos: 'adj',
    ipa: '/juːˈbɪk.wɪ.təs/',
    meaning: 'có mặt khắp nơi',
    exampleEn: 'Smartphones are ubiquitous.',
    exampleVi: 'Điện thoại thông minh có mặt khắp nơi.',
    note: '',
    tag: 'unit1',
    repetitions: overrides.repetitions ?? 3,
    interval: overrides.interval ?? 5,
    easeFactor: 2.5,
    nextReview: overrides.nextReview ?? Date.now() + DAY_MS,
    isNew: overrides.isNew ?? false,
    lastReviewed: overrides.lastReviewed ?? Date.now() - DAY_MS,
    createdAt: 1,
    isCatalog: true,
    isCustom: false,
    state: overrides.state ?? 'review',
    stepIndex: 0,
    lapses: overrides.lapses ?? 0,
    stability: 6,
    difficulty: 5,
    isSuspended: overrides.isSuspended ?? false,
    buriedUntil: null,
    resetAt: null,
    ...overrides
  };
}

/** Create UTC ms for an Asia/Ho_Chi_Minh (UTC+7) wall-clock timestamp */
function ictMs(year: number, month: number, day: number, hour: number, minute: number): number {
  return Date.UTC(year, month - 1, day, hour - 7, minute, 0, 0);
}

describe('Phase 3 — Smart Study-Hour Habit Analysis', () => {
  it('reports insufficient data when fewer than 15 reviews or fewer than 3 distinct days', () => {
    const now = ictMs(2026, 5, 10, 21, 0);
    const logs: ReviewLog[] = Array.from({ length: 10 }, (_, idx) => ({
      id: `l-${idx}`,
      cardId: `c-${idx}`,
      rating: 3,
      intervalAfter: 4,
      easeAfter: 2.5,
      reviewedAt: ictMs(2026, 5, 9 + (idx % 2), 20, idx)
    }));

    const insight = analyzeStudyHabit(logs, { timezone: 'Asia/Ho_Chi_Minh', now });
    expect(insight.hasEnoughData).toBe(false);
    expect(insight.confidence).toBe('low');
    expect(insight.remainingReviewsNeeded).toBe(5);
    expect(insight.remainingDaysNeeded).toBe(1);
    expect(insight.recommendedReminderTime).toBeNull();
  });

  it('detects evening habit peak with high confidence, circular smoothing, and best retention window', () => {
    const now = ictMs(2026, 5, 10, 22, 0);
    const logs: ReviewLog[] = [];

    // 6 days of 8 reviews each around 20:25-20:38 ICT (48 reviews total -> high confidence)
    for (let d = 0; d < 6; d++) {
      for (let i = 0; i < 8; i++) {
        logs.push({
          id: `eve-${d}-${i}`,
          cardId: `card-${i}`,
          rating: i === 0 ? 1 : 3, // 87.5% pass in 20:00-22:00
          intervalAfter: 10,
          easeAfter: 2.5,
          reviewedAt: ictMs(2026, 5, 5 + d, 20, 25 + i * 2)
        });
      }
    }

    // Also add 12 morning reviews at 08:00-08:30 with 100% pass -> best retention window should be 08:00-10:00
    for (let i = 0; i < 12; i++) {
      logs.push({
        id: `morn-${i}`,
        cardId: `mcard-${i}`,
        rating: 4,
        intervalAfter: 14,
        easeAfter: 2.6,
        reviewedAt: ictMs(2026, 5, 8 + (i % 2), 8, 10 + i)
      });
    }

    const insight = analyzeStudyHabit(logs, {
      timezone: 'Asia/Ho_Chi_Minh',
      quietHoursEnabled: true,
      quietHoursStart: '23:00',
      quietHoursEnd: '07:00',
      now
    });

    expect(insight.hasEnoughData).toBe(true);
    expect(insight.confidence).toBe('high');
    expect(insight.peakHabitTime).toBe('20:30');
    expect(insight.recommendedReminderTime).toBe('20:15');
    expect(insight.bestRetentionWindow?.label).toBe('08:00–10:00');
    expect(insight.bestRetentionWindow?.retentionPct).toBe(100);
    expect(circularMinutesDiff('20:00', '20:15')).toBe(15);
    expect(circularMinutesDiff('23:50', '00:10')).toBe(20);
  });

  it('avoids quiet hours when selecting recommended reminder slot unless quiet hours are disabled', () => {
    const now = ictMs(2026, 5, 10, 22, 0);
    const logs: ReviewLog[] = [];

    // Heavy late-night reviews at 23:30 (inside default 23:00-07:00 quiet hours) + moderate afternoon at 15:00
    for (let d = 0; d < 4; d++) {
      for (let i = 0; i < 6; i++) {
        logs.push({
          id: `late-${d}-${i}`,
          cardId: `c-${i}`,
          rating: 3,
          intervalAfter: 5,
          easeAfter: 2.5,
          reviewedAt: ictMs(2026, 5, 6 + d, 23, 30 + i)
        });
      }
      for (let i = 0; i < 3; i++) {
        logs.push({
          id: `aft-${d}-${i}`,
          cardId: `a-${i}`,
          rating: 3,
          intervalAfter: 5,
          easeAfter: 2.5,
          reviewedAt: ictMs(2026, 5, 6 + d, 15, 0 + i)
        });
      }
    }

    const withQuiet = analyzeStudyHabit(logs, {
      timezone: 'Asia/Ho_Chi_Minh',
      quietHoursEnabled: true,
      quietHoursStart: '23:00',
      quietHoursEnd: '07:00',
      now
    });
    expect(withQuiet.peakHabitTime).toBe('15:00');
    expect(withQuiet.recommendedReminderTime).toBe('14:45');

    const withoutQuiet = analyzeStudyHabit(logs, {
      timezone: 'Asia/Ho_Chi_Minh',
      quietHoursEnabled: false,
      quietHoursStart: '23:00',
      quietHoursEnd: '07:00',
      now
    });
    expect(withoutQuiet.peakHabitTime).toBe('23:30');
    expect(withoutQuiet.recommendedReminderTime).toBe('23:15');
  });
});

describe('Phase 3 — Weekly Digest Summary & Weekly Push Recap', () => {
  it('computes 7-day vs previous 7-day metrics, newly mastered count, leeches, and upcoming peak', () => {
    const now = ictMs(2026, 5, 10, 20, 0); // Sunday 20:00 ICT
    const logs: ReviewLog[] = [
      // Previous week (days -10..-8): 4 reviews, 2 passed (50%), card-old already matured
      { id: 'p1', cardId: 'card-old', rating: 3, intervalAfter: 25, easeAfter: 2.5, reviewedAt: now - 10 * DAY_MS },
      { id: 'p2', cardId: 'card-x', rating: 1, intervalAfter: 1, easeAfter: 2.3, reviewedAt: now - 9 * DAY_MS },
      { id: 'p3', cardId: 'card-y', rating: 1, intervalAfter: 1, easeAfter: 2.3, reviewedAt: now - 8 * DAY_MS },
      { id: 'p4', cardId: 'card-z', rating: 3, intervalAfter: 5, easeAfter: 2.5, reviewedAt: now - 8 * DAY_MS + 60_000 },
      // Current week (past 7 days across 4 distinct days): 10 reviews, 9 passed (90%)
      // card-new1 and card-new2 cross >= 21d for the first time; card-old was already mature
      { id: 'c1', cardId: 'card-old', rating: 4, intervalAfter: 40, easeAfter: 2.6, reviewedAt: now - 4 * DAY_MS },
      { id: 'c2', cardId: 'card-new1', rating: 3, intervalAfter: 22, easeAfter: 2.5, reviewedAt: now - 3 * DAY_MS, mode: 'dictation', spellingCorrect: true },
      { id: 'c3', cardId: 'card-new2', rating: 3, intervalAfter: 24, easeAfter: 2.5, reviewedAt: now - 2 * DAY_MS, mode: 'dictation', spellingCorrect: false },
      { id: 'c4', cardId: 'card-a', rating: 3, intervalAfter: 7, easeAfter: 2.5, reviewedAt: now - 2 * DAY_MS + 60_000 },
      { id: 'c5', cardId: 'card-b', rating: 3, intervalAfter: 7, easeAfter: 2.5, reviewedAt: now - 1 * DAY_MS },
      { id: 'c6', cardId: 'card-c', rating: 3, intervalAfter: 7, easeAfter: 2.5, reviewedAt: now - 1 * DAY_MS + 60_000 },
      { id: 'c7', cardId: 'card-d', rating: 3, intervalAfter: 7, easeAfter: 2.5, reviewedAt: now - 1 * DAY_MS + 120_000 },
      { id: 'c8', cardId: 'card-e', rating: 3, intervalAfter: 7, easeAfter: 2.5, reviewedAt: now - 10_000 },
      { id: 'c9', cardId: 'card-f', rating: 3, intervalAfter: 7, easeAfter: 2.5, reviewedAt: now - 5_000 },
      { id: 'c10', cardId: 'card-g', rating: 1, intervalAfter: 1, easeAfter: 2.2, reviewedAt: now - 1_000 }
    ];

    const cards: EffectiveCard[] = [
      makeCard({ id: 'card-old', word: 'resilient', interval: 40, nextReview: now + 30 * DAY_MS }),
      makeCard({ id: 'card-new1', word: 'pragmatic', interval: 22, nextReview: now + 2 * DAY_MS }),
      makeCard({ id: 'card-leech1', word: 'ephemeral', interval: 2, lapses: 9, nextReview: now + 2 * DAY_MS }),
      makeCard({ id: 'card-leech2', word: 'ubiquitous', interval: 3, lapses: 11, nextReview: now + 2 * DAY_MS })
    ];

    const summary = computeWeeklyDigestSummary({
      logs,
      cards,
      streak: 8,
      longestStreak: 14,
      timezone: 'Asia/Ho_Chi_Minh',
      rolloverHour: 4,
      leechThreshold: 8,
      now
    });

    expect(summary.totalReviews).toBe(10);
    expect(summary.prevWeekReviews).toBe(4);
    expect(summary.reviewsDelta).toBe(6);
    expect(summary.activeDays).toBe(5);
    expect(summary.retentionPct).toBe(90);
    expect(summary.prevRetentionPct).toBe(50);
    expect(summary.retentionDelta).toBe(40);
    expect(summary.newlyMasteredCount).toBe(2);
    expect(summary.totalMasteredCount).toBe(2);
    expect(summary.spellingAccuracyPct).toBe(50);
    expect(summary.activeLeechCount).toBe(2);
    expect(summary.topLeechWords[0]).toBe('ubiquitous');
    expect(summary.upcoming7dDueTotal).toBe(3);
    expect(summary.upcomingPeakDay?.count).toBe(3);

    const shareText = formatWeeklyDigestShareText(summary);
    expect(shareText).toContain('Tổng kết tuần');
    expect(shareText).toContain('90%');
    expect(shareText).toContain('+2');
  });

  it('evaluates weekly push recap on Sunday 20:00 or Monday 08:00 and dedupes by ISO week key', () => {
    // 2026-05-10 is Sunday
    const sunEvening = new Date(ictMs(2026, 5, 10, 20, 15));
    const weekKey = getIsoWeekKeyInZone(sunEvening, 'Asia/Ho_Chi_Minh');
    expect(weekKey).toMatch(/^2026-W\d{2}$/);

    const decision = evaluateWeeklyPushRecapForUser({
      settings: makeSettings(),
      timezone: 'Asia/Ho_Chi_Minh',
      weekKey,
      lastWeeklyNotifiedWeek: null,
      weeklyReviews: 85,
      activeDays: 6,
      retentionPct: 91,
      newlyMasteredCount: 12,
      dueCount: 9,
      now: sunEvening
    });

    expect(decision).not.toBeNull();
    expect(decision?.payload.kind).toBe('weekly_recap');
    expect(decision?.payload.url).toContain('section=weekly-recap');
    expect(decision?.payload.body).toContain('85 lượt ôn');
    expect(decision?.payload.body).toContain('Nhớ 91%');

    // Repeat run in same week -> deduped
    const repeat = evaluateWeeklyPushRecapForUser({
      settings: makeSettings(),
      timezone: 'Asia/Ho_Chi_Minh',
      weekKey,
      lastWeeklyNotifiedWeek: weekKey,
      weeklyReviews: 85,
      activeDays: 6,
      retentionPct: 91,
      newlyMasteredCount: 12,
      dueCount: 9,
      now: sunEvening
    });
    expect(repeat).toBeNull();

    // Monday 08:10 ICT when user chooses weeklyDigestDay: 'mon'
    const monMorning = new Date(ictMs(2026, 5, 11, 8, 10));
    const monWeekKey = getIsoWeekKeyInZone(monMorning, 'Asia/Ho_Chi_Minh');
    const monDecision = evaluateWeeklyPushRecapForUser({
      settings: makeSettings({
        notifications: {
          ...makeSettings().notifications!,
          weeklyDigestDay: 'mon'
        }
      }),
      timezone: 'Asia/Ho_Chi_Minh',
      weekKey: monWeekKey,
      lastWeeklyNotifiedWeek: null,
      weeklyReviews: 40,
      activeDays: 4,
      retentionPct: 88,
      newlyMasteredCount: 5,
      dueCount: 10,
      now: monMorning
    });
    expect(monDecision).not.toBeNull();
    expect(monDecision?.payload.kind).toBe('weekly_recap');
  });

  it('allows night daily push when quietHoursEnabled is explicitly disabled', () => {
    const lateNight = new Date(ictMs(2026, 5, 10, 23, 20));
    const decision = evaluatePushNotificationForUser({
      stats: {
        streak: 4,
        lastStudyDate: '2026-05-09',
        todayDate: '2026-05-10',
        todayQualifyingCount: 0
      },
      settings: makeSettings({
        notifications: {
          ...makeSettings().notifications!,
          dailyReminderTime: '23:15',
          quietHoursEnabled: false
        }
      }),
      timezone: 'Asia/Ho_Chi_Minh',
      dueCount: 8,
      lastDailyNotifiedDate: null,
      lastRescueNotifiedDate: null,
      now: lateNight
    });

    expect(decision).not.toBeNull();
    expect(decision?.payload.kind).toBe('daily_reminder');
  });

  it('surfaces weekly_recap and smart_time_suggestion alerts in Notification Center when appropriate', () => {
    // Sunday 20:00 ICT
    const now = ictMs(2026, 5, 10, 20, 0);
    const logs: ReviewLog[] = [];
    // 50 reviews across 5 days at 08:30 ICT (far from configured 20:00 -> drift >= 60m)
    for (let d = 0; d < 5; d++) {
      for (let i = 0; i < 10; i++) {
        logs.push({
          id: `st-${d}-${i}`,
          cardId: `card-${i}`,
          rating: 3,
          intervalAfter: 12,
          easeAfter: 2.5,
          reviewedAt: ictMs(2026, 5, 6 + d, 8, 30 + i)
        });
      }
    }

    const cards = [makeCard({ id: 'card-1', nextReview: now + DAY_MS })];
    const stats: UserStats = {
      streak: 5,
      longestStreak: 5,
      lastStudyDate: '2026-05-10',
      todayDate: '2026-05-10',
      todayNewStudied: 0,
      todayReviewedCount: 15,
      todayQualifyingCount: 15,
      todayDuePassCount: 5
    };
    const streakEval = evaluateStreakStatus(stats, cards, new Date(now), 4);
    const settings = makeSettings();

    const alerts = computeSmartAlerts({ cards, streakEval, settings, reviewLogs: logs, now });
    const kinds = alerts.map((a) => a.kind);
    expect(kinds).toContain('weekly_recap');
    expect(kinds).toContain('smart_time_suggestion');

    const smartAlert = alerts.find((a) => a.kind === 'smart_time_suggestion');
    expect(smartAlert?.action).toEqual({ type: 'apply_smart_time', recommendedTime: '08:15' });

    // When smartReminderAuto is enabled, manual suggestion alert should be suppressed
    const autoSettings = makeSettings({
      notifications: {
        ...settings.notifications!,
        smartReminderAuto: true
      }
    });
    const alertsAuto = computeSmartAlerts({
      cards,
      streakEval,
      settings: autoSettings,
      reviewLogs: logs,
      now
    });
    expect(alertsAuto.map((a) => a.kind)).not.toContain('smart_time_suggestion');
  });
});
