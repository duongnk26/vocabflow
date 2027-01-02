import { describe, expect, it, vi } from 'vitest';
import {
  computeSmartAlerts,
  computeWeeklyDigestSummary,
  evaluatePushNotificationForUser,
  formatWeeklyDigestShareText,
  generateReminderIcs,
  getLocalTimePartsInZone,
  getStudyDateInZone,
  isValidTimeHHMM,
  isWithinQuietHours,
  normalizeNotificationSettings
} from '../src/domain/notifications';
import { syncAppBadge, urlBase64ToUint8Array } from '../src/domain/pushClient';
import { evaluateStreakStatus } from '../src/domain/streak';
import { hashSubscriptionId, sanitizePushSubscriptionInput } from '../server/push';
import type { EffectiveCard, UserSettings, UserStats } from '../src/types/vocab';

function makeCard(overrides: Partial<EffectiveCard> = {}): EffectiveCard {
  return {
    id: overrides.id ?? 'card-1',
    deck: overrides.deck ?? 'ielts4to6',
    word: overrides.word ?? 'resilient',
    pos: 'adj',
    ipa: '/rɪˈzɪliənt/',
    meaning: 'kiên cường',
    exampleEn: 'She is resilient.',
    exampleVi: 'Cô ấy kiên cường.',
    note: '',
    tag: 'unit1',
    repetitions: overrides.repetitions ?? 2,
    interval: overrides.interval ?? 5,
    easeFactor: 2.5,
    nextReview: overrides.nextReview ?? Date.now() - 60_000,
    isNew: overrides.isNew ?? false,
    lastReviewed: overrides.lastReviewed ?? Date.now() - 86_400_000,
    createdAt: 1,
    isCatalog: true,
    isCustom: false,
    state: overrides.state ?? 'review',
    stepIndex: 0,
    lapses: overrides.lapses ?? 0,
    stability: 5,
    difficulty: 5,
    isSuspended: overrides.isSuspended ?? false,
    buriedUntil: null,
    resetAt: null,
    ...overrides
  };
}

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
      quietHoursStart: '23:00',
      quietHoursEnd: '07:00'
    },
    ...overrides
  };
}

describe('Notification schedule & timezone helpers', () => {
  it('validates HH:MM and evaluates overnight quiet hours accurately', () => {
    expect(isValidTimeHHMM('07:30')).toBe(true);
    expect(isValidTimeHHMM('23:59')).toBe(true);
    expect(isValidTimeHHMM('24:00')).toBe(false);
    expect(isValidTimeHHMM('9:00')).toBe(false);

    expect(isWithinQuietHours(23 * 60 + 15, '23:00', '07:00')).toBe(true);
    expect(isWithinQuietHours(2 * 60, '23:00', '07:00')).toBe(true);
    expect(isWithinQuietHours(7 * 60, '23:00', '07:00')).toBe(false);
    expect(isWithinQuietHours(20 * 60, '23:00', '07:00')).toBe(false);
  });

  it('computes wall-clock time and study date in Asia/Ho_Chi_Minh respecting 04:00 rollover', () => {
    // 2026-05-10 13:15 UTC == 2026-05-10 20:15 ICT (UTC+7)
    const eveningUtc = new Date('2026-05-10T13:15:00Z');
    const local = getLocalTimePartsInZone(eveningUtc, 'Asia/Ho_Chi_Minh');
    expect(local.dateStr).toBe('2026-05-10');
    expect(local.hour).toBe(20);
    expect(local.minute).toBe(15);
    expect(getStudyDateInZone(eveningUtc, 'Asia/Ho_Chi_Minh', 4)).toBe('2026-05-10');

    // 2026-05-10 19:30 UTC == 2026-05-11 02:30 ICT -> still belongs to 2026-05-10 study day!
    const lateNightUtc = new Date('2026-05-10T19:30:00Z');
    expect(getStudyDateInZone(lateNightUtc, 'Asia/Ho_Chi_Minh', 4)).toBe('2026-05-10');
  });

  it('normalizes partial notification settings safely', () => {
    const normalized = normalizeNotificationSettings({
      enabled: true,
      dailyReminderTime: 'invalid',
      timezone: 'Not/A_Zone'
    });
    expect(normalized.enabled).toBe(true);
    expect(normalized.dailyReminderTime).toBe('20:00');
    expect(normalized.streakRescueEnabled).toBe(true);
    expect(normalized.appBadgeEnabled).toBe(true);
  });
});

describe('evaluatePushNotificationForUser (server scheduler logic)', () => {
  it('suppresses notifications when user already earned today streak', () => {
    const decision = evaluatePushNotificationForUser({
      stats: {
        streak: 7,
        lastStudyDate: '2026-05-10',
        todayDate: '2026-05-10',
        todayQualifyingCount: 15
      },
      settings: makeSettings(),
      timezone: 'Asia/Ho_Chi_Minh',
      dueCount: 12,
      lastDailyNotifiedDate: null,
      lastRescueNotifiedDate: null,
      now: new Date('2026-05-10T13:10:00Z') // 20:10 ICT
    });

    expect(decision).toBeNull();
  });

  it('sends daily reminder in matching local window and dedupes on repeat runs', () => {
    const baseInput = {
      stats: {
        streak: 5,
        lastStudyDate: '2026-05-09',
        todayDate: '2026-05-10',
        todayQualifyingCount: 3
      },
      settings: makeSettings(),
      timezone: 'Asia/Ho_Chi_Minh',
      dueCount: 18,
      lastDailyNotifiedDate: null as string | null,
      lastRescueNotifiedDate: null as string | null,
      now: new Date('2026-05-10T13:15:00Z') // 20:15 ICT
    };

    const first = evaluatePushNotificationForUser(baseInput);
    expect(first).not.toBeNull();
    expect(first?.slot).toBe('daily');
    expect(first?.studyDate).toBe('2026-05-10');
    expect(first?.payload.kind).toBe('daily_reminder');
    expect(first?.payload.body).toContain('18 thẻ đến hạn');

    const second = evaluatePushNotificationForUser({
      ...baseInput,
      lastDailyNotifiedDate: '2026-05-10'
    });
    expect(second).toBeNull();
  });

  it('sends streak rescue 2 hours after daily reminder if still not studied', () => {
    const decision = evaluatePushNotificationForUser({
      stats: {
        streak: 12,
        lastStudyDate: '2026-05-09',
        todayDate: '2026-05-10',
        todayQualifyingCount: 9
      },
      settings: makeSettings(),
      timezone: 'Asia/Ho_Chi_Minh',
      dueCount: 6,
      lastDailyNotifiedDate: '2026-05-10',
      lastRescueNotifiedDate: null,
      now: new Date('2026-05-10T15:10:00Z') // 22:10 ICT
    });

    expect(decision).not.toBeNull();
    expect(decision?.slot).toBe('rescue');
    expect(decision?.payload.kind).toBe('streak_rescue');
    expect(decision?.payload.title).toContain('12 ngày');
    expect(decision?.payload.body).toContain('6 lượt nhớ');
  });

  it('sends 2x debt recovery alert when yesterday was missed without shield', () => {
    const decision = evaluatePushNotificationForUser({
      stats: {
        streak: 10,
        lastStudyDate: '2026-05-08',
        todayDate: '2026-05-10',
        todayQualifyingCount: 5,
        streakShields: 0
      },
      settings: makeSettings(),
      timezone: 'Asia/Ho_Chi_Minh',
      dueCount: 25,
      lastDailyNotifiedDate: null,
      lastRescueNotifiedDate: null,
      now: new Date('2026-05-10T13:05:00Z') // 20:05 ICT
    });

    expect(decision).not.toBeNull();
    expect(decision?.payload.kind).toBe('debt_recovery');
    expect(decision?.payload.body).toContain('25 lượt nhớ');
  });

  it('respects quiet hours and does not fire at night', () => {
    const decision = evaluatePushNotificationForUser({
      stats: {
        streak: 5,
        lastStudyDate: '2026-05-09',
        todayDate: '2026-05-10',
        todayQualifyingCount: 0
      },
      settings: makeSettings({
        notifications: {
          enabled: true,
          dailyReminderTime: '23:15',
          timezone: 'Asia/Ho_Chi_Minh',
          streakRescueEnabled: true,
          examAndLoadAlerts: true,
          leechAlerts: true,
          appBadgeEnabled: true,
          quietHoursStart: '23:00',
          quietHoursEnd: '07:00'
        }
      }),
      timezone: 'Asia/Ho_Chi_Minh',
      dueCount: 10,
      lastDailyNotifiedDate: null,
      lastRescueNotifiedDate: null,
      now: new Date('2026-05-10T16:20:00Z') // 23:20 ICT
    });

    expect(decision).toBeNull();
  });
});

describe('computeSmartAlerts & .ics calendar generator', () => {
  it('prioritizes urgent debt recovery, exam milestone, and leech rescue alerts', () => {
    const now = new Date(2026, 4, 10, 20, 30, 0).getTime();
    const cards: EffectiveCard[] = [
      makeCard({ id: 'c1', word: 'ubiquitous', lapses: 9, nextReview: now - 1000 }),
      makeCard({ id: 'c2', word: 'ephemeral', lapses: 8, nextReview: now - 1000 })
    ];
    const stats: UserStats = {
      streak: 14,
      longestStreak: 14,
      lastStudyDate: '2026-05-08',
      todayDate: '2026-05-10',
      todayNewStudied: 0,
      todayReviewedCount: 4,
      todayQualifyingCount: 4,
      todayDuePassCount: 2,
      streakShields: 0
    };
    const settings = makeSettings({ examDate: '2026-05-15' });
    const streakEval = evaluateStreakStatus(stats, cards, new Date(now), 4);

    const alerts = computeSmartAlerts({ cards, streakEval, settings, now });
    const kinds = alerts.map((a) => a.kind);

    expect(kinds).toContain('debt_recovery');
    expect(kinds).toContain('exam_milestone');
    expect(kinds).toContain('leech_rescue');
    expect(alerts[0].severity).toBe('urgent');
    expect(alerts[0].dismissible).toBe(false);
  });

  it('generates valid RFC 5545 .ics reminder file with daily recurrence and exam event', () => {
    const ics = generateReminderIcs({
      dailyReminderTime: '20:30',
      timezone: 'Asia/Ho_Chi_Minh',
      examDate: '2026-06-20',
      appUrl: 'https://kiwivocab.app',
      now: new Date(2026, 4, 10, 10, 0, 0)
    });

    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('RRULE:FREQ=DAILY');
    expect(ics).toContain('TZID=Asia/Ho_Chi_Minh');
    expect(ics).toContain('DTSTART;VALUE=DATE:20260620');
    expect(ics).toContain('BEGIN:VALARM');
    expect(ics).toContain('END:VCALENDAR');
  });
});

describe('Push sanitization, VAPID key decode & App Badging', () => {
  it('sanitizes Web Push subscriptions and rejects non-HTTPS endpoints', () => {
    expect(
      sanitizePushSubscriptionInput({
        endpoint: 'http://insecure.example/push',
        keys: { p256dh: 'abc', auth: 'def' }
      })
    ).toBeNull();

    const valid = sanitizePushSubscriptionInput({
      endpoint: 'https://fcm.googleapis.com/fcm/send/sample-token',
      keys: { p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa', auth: 'tBHItJI5svbpez7KI4CCXg' }
    });
    expect(valid).not.toBeNull();
    expect(hashSubscriptionId(valid!.endpoint)).toHaveLength(32);
  });

  it('decodes URL-safe Base64 VAPID keys to Uint8Array and syncs App Badge safely', async () => {
    const bytes = urlBase64ToUint8Array('SGVsbG8');
    expect(Array.from(bytes)).toEqual([72, 101, 108, 108, 111]);

    const setAppBadge = vi.fn().mockResolvedValue(undefined);
    const clearAppBadge = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis.navigator, 'setAppBadge', {
      value: setAppBadge,
      configurable: true
    });
    Object.defineProperty(globalThis.navigator, 'clearAppBadge', {
      value: clearAppBadge,
      configurable: true
    });

    await syncAppBadge(12, true);
    expect(setAppBadge).toHaveBeenCalledWith(12);

    await syncAppBadge(12, false);
    expect(clearAppBadge).toHaveBeenCalledTimes(1);

    await syncAppBadge(0, true);
    expect(clearAppBadge).toHaveBeenCalledTimes(2);
  });

  it('includes IELTS weekly points and 4-skill balance in weekly digest share text', () => {
    const now = new Date('2026-12-31T12:00:00Z').getTime();
    const summary = computeWeeklyDigestSummary({
      logs: [],
      cards: [],
      practiceSessions: [
        {
          id: 'p1',
          skill: 'listening',
          studyDate: '2026-12-28',
          weekKey: '2026-W53',
          totalItems: 10,
          correctItems: 8,
          accuracyPct: 80,
          durationSec: 120,
          qualified: true,
          basePoints: 1,
          completedAt: now - 3 * 86400_000
        },
        {
          id: 'p2',
          skill: 'speaking',
          studyDate: '2026-12-29',
          weekKey: '2026-W53',
          totalItems: 1,
          correctItems: 1,
          accuracyPct: 100,
          durationSec: 60,
          qualified: true,
          basePoints: 2,
          completedAt: now - 2 * 86400_000
        },
        {
          id: 'p3',
          skill: 'reading',
          studyDate: '2026-12-30',
          weekKey: '2026-W53',
          totalItems: 10,
          correctItems: 9,
          accuracyPct: 90,
          durationSec: 120,
          qualified: true,
          basePoints: 1,
          completedAt: now - 86400_000
        },
        {
          id: 'p4',
          skill: 'writing',
          studyDate: '2026-12-31',
          weekKey: '2026-W53',
          totalItems: 5,
          correctItems: 4,
          accuracyPct: 80,
          durationSec: 180,
          qualified: true,
          basePoints: 1.5,
          completedAt: now
        }
      ],
      streak: 7,
      longestStreak: 14,
      now
    });

    expect(summary.ielts?.weeklyPoints).toBe(5.5);
    expect(summary.ielts?.allFourSkillsBalanced).toBe(true);
    const shareText = formatWeeklyDigestShareText(summary);
    expect(shareText).toContain('Sao tuần App: 5.5/6đ');
    expect(shareText).toContain('Cúp tuần Đề thật');
    expect(shareText).toContain('Cân bằng 4 kỹ năng');
  });
});
