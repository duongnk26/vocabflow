import { DEFAULT_DAY_ROLLOVER_HOUR, diffCalendarDays } from './date.js';
import {
  DAILY_STREAK_TARGET,
  DEBT_RECOVERY_TARGET,
  reconcileStreakForDay
} from './streak.js';
import type { NotificationSettings, UserSettings, UserStats } from '../types/vocab.js';

export const DEFAULT_REMINDER_TIME = '20:00';
export const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';
export const DEFAULT_QUIET_START = '23:00';
export const DEFAULT_QUIET_END = '07:00';

export const REMINDER_TIME_PRESETS = [
  { value: '07:30', label: '07:30 Sáng' },
  { value: '12:30', label: '12:30 Trưa' },
  { value: '20:00', label: '20:00 Tối' },
  { value: '21:30', label: '21:30 Đêm' }
] as const;

export type PushNotificationKind =
  | 'debt_recovery'
  | 'streak_rescue'
  | 'daily_reminder'
  | 'weekly_recap'
  | 'test';

export interface PushNotificationPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
  badgeCount?: number;
  kind: PushNotificationKind;
}

export interface LocalTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dateStr: string;
  minutesOfDay: number;
}

export function isValidTimeHHMM(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  return Boolean(match);
}

export function parseTimeToMinutes(hhmm: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) return 20 * 60;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isValidIanaTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string') return false;
  const trimmed = tz.trim();
  if (!trimmed || trimmed.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export function detectUserTimezone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isValidIanaTimeZone(resolved)) return resolved;
  } catch {
    // ignore
  }
  return DEFAULT_TIMEZONE;
}

export function normalizeNotificationSettings(
  raw: Partial<NotificationSettings> | null | undefined,
  fallbackTimezone?: string
): NotificationSettings {
  const tz = isValidIanaTimeZone(raw?.timezone)
    ? raw.timezone.trim()
    : isValidIanaTimeZone(fallbackTimezone)
      ? fallbackTimezone.trim()
      : detectUserTimezone();

  return {
    enabled: Boolean(raw?.enabled),
    dailyReminderTime: isValidTimeHHMM(raw?.dailyReminderTime)
      ? raw.dailyReminderTime.trim()
      : DEFAULT_REMINDER_TIME,
    timezone: tz,
    streakRescueEnabled: raw?.streakRescueEnabled ?? true,
    examAndLoadAlerts: raw?.examAndLoadAlerts ?? true,
    leechAlerts: raw?.leechAlerts ?? true,
    appBadgeEnabled: raw?.appBadgeEnabled ?? true,
    quietHoursStart: isValidTimeHHMM(raw?.quietHoursStart)
      ? raw.quietHoursStart.trim()
      : DEFAULT_QUIET_START,
    quietHoursEnd: isValidTimeHHMM(raw?.quietHoursEnd)
      ? raw.quietHoursEnd.trim()
      : DEFAULT_QUIET_END,
    quietHoursEnabled: raw?.quietHoursEnabled ?? true,
    smartReminderAuto: Boolean(raw?.smartReminderAuto),
    weeklyRecapEnabled: raw?.weeklyRecapEnabled ?? true,
    weeklyDigestDay: raw?.weeklyDigestDay === 'mon' ? 'mon' : 'sun'
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Convert an instant into wall-clock date/time components in a specific IANA timezone
 * using Intl.DateTimeFormat so DST transitions are handled accurately without manual offsets.
 */
export function getLocalTimePartsInZone(date: Date, timeZone: string): LocalTimeParts {
  const safeZone = isValidIanaTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });

  const parts = formatter.formatToParts(date);
  let year = date.getUTCFullYear();
  let month = date.getUTCMonth() + 1;
  let day = date.getUTCDate();
  let hour = date.getUTCHours();
  let minute = date.getUTCMinutes();

  for (const p of parts) {
    if (p.type === 'year') year = Number(p.value);
    else if (p.type === 'month') month = Number(p.value);
    else if (p.type === 'day') day = Number(p.value);
    else if (p.type === 'hour') hour = Number(p.value) % 24;
    else if (p.type === 'minute') minute = Number(p.value);
  }

  return {
    year,
    month,
    day,
    hour,
    minute,
    dateStr: `${year}-${pad2(month)}-${pad2(day)}`,
    minutesOfDay: hour * 60 + minute
  };
}

/**
 * Return local weekday in target IANA timezone (0 = Sunday, 1 = Monday, ..., 6 = Saturday).
 */
export function getLocalWeekdayInZone(date: Date, timeZone: string): number {
  const local = getLocalTimePartsInZone(date, timeZone);
  return new Date(Date.UTC(local.year, local.month - 1, local.day)).getUTCDay();
}

/**
 * Compute Anki-style study date string (YYYY-MM-DD) inside a target IANA timezone
 * respecting the user's rollover hour (default 04:00 local).
 */
export function getStudyDateInZone(
  date: Date,
  timeZone: string,
  rolloverHour: number = DEFAULT_DAY_ROLLOVER_HOUR
): string {
  const clampedRollover = Math.min(23, Math.max(0, Math.floor(rolloverHour)));
  const local = getLocalTimePartsInZone(date, timeZone);
  if (local.hour >= clampedRollover) {
    return local.dateStr;
  }
  const shifted = new Date(Date.UTC(local.year, local.month - 1, local.day - 1));
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

/**
 * Check if `minutesOfDay` falls within quiet hours (supports overnight ranges like 23:00 -> 07:00).
 */
export function isWithinQuietHours(
  minutesOfDay: number,
  quietStart?: string,
  quietEnd?: string
): boolean {
  if (!isValidTimeHHMM(quietStart) || !isValidTimeHHMM(quietEnd)) return false;
  const start = parseTimeToMinutes(quietStart);
  const end = parseTimeToMinutes(quietEnd);
  if (start === end) return false;
  if (start < end) {
    return minutesOfDay >= start && minutesOfDay < end;
  }
  // Overnight quiet window (e.g. 23:00 .. 07:00)
  return minutesOfDay >= start || minutesOfDay < end;
}

function isInScheduleWindow(
  currentMinutes: number,
  targetMinutes: number,
  windowMinutes: number
): boolean {
  const diff = (currentMinutes - targetMinutes + 1440) % 1440;
  return diff >= 0 && diff < windowMinutes;
}

export interface PushDispatchCandidateInput {
  stats: Partial<UserStats>;
  settings: UserSettings;
  timezone: string;
  dueCount: number;
  lastDailyNotifiedDate: string | null;
  lastRescueNotifiedDate: string | null;
  now?: Date;
  windowMinutes?: number;
}

export interface PushDispatchDecision {
  slot: 'daily' | 'rescue';
  studyDate: string;
  payload: PushNotificationPayload;
}

/**
 * Pure server-side decision engine for scheduled Web Push reminders.
 * - Automatically suppresses notifications if the user already earned today's streak.
 * - Respects user timezone, quiet hours, and idempotent per-study-date dedupe.
 * - Chooses between Daily Reminder, Streak Rescue, and 2x Debt Recovery.
 */
export function evaluatePushNotificationForUser(
  input: PushDispatchCandidateInput
): PushDispatchDecision | null {
  const now = input.now ?? new Date();
  const windowMinutes = Math.max(15, Math.min(120, input.windowMinutes ?? 45));
  const notif = normalizeNotificationSettings(input.settings.notifications, input.timezone);
  if (!notif.enabled) return null;

  const rolloverHour = input.settings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const tz = notif.timezone;
  const local = getLocalTimePartsInZone(now, tz);
  const studyDate = getStudyDateInZone(now, tz, rolloverHour);

  // Respect quiet hours (only when quietHoursEnabled is true)
  if (
    notif.quietHoursEnabled !== false &&
    isWithinQuietHours(local.minutesOfDay, notif.quietHoursStart, notif.quietHoursEnd)
  ) {
    return null;
  }

  // Reconcile stats against a synthetic local Date anchored at studyDate
  const [sy, sm, sd] = studyDate.split('-').map(Number);
  const syntheticStudyNow = new Date(sy, sm - 1, sd, Math.max(rolloverHour, 12), 0, 0, 0);
  const { stats } = reconcileStreakForDay(input.stats, syntheticStudyNow, rolloverHour);

  // Smart suppression: user already earned today's streak -> do NOT disturb
  if (stats.streak > 0 && stats.lastStudyDate === studyDate) {
    return null;
  }

  const dueCount = Math.max(0, Math.floor(input.dueCount));
  const progressCount = stats.todayDate === studyDate ? (stats.todayQualifyingCount ?? 0) : 0;
  const isDebtDay =
    stats.streak > 0 &&
    Boolean(stats.lastStudyDate) &&
    diffCalendarDays(stats.lastStudyDate!, studyDate) === 2 &&
    (stats.streakShields ?? 0) === 0;

  const reminderMinutes = parseTimeToMinutes(notif.dailyReminderTime);

  // Rescue window: 2 hours after daily reminder, capped at 22:00 if earlier, or 21:30 default
  const quietStartMinutes = isValidTimeHHMM(notif.quietHoursStart)
    ? parseTimeToMinutes(notif.quietHoursStart)
    : 23 * 60;
  const rescueTargetMinutes = Math.min(
    (reminderMinutes + 120) % 1440,
    quietStartMinutes > 90 ? quietStartMinutes - 60 : 22 * 60
  );

  // 1. Urgent Debt Recovery or Streak Rescue window
  if (
    notif.streakRescueEnabled &&
    stats.streak > 0 &&
    input.lastRescueNotifiedDate !== studyDate &&
    isInScheduleWindow(local.minutesOfDay, rescueTargetMinutes, windowMinutes)
  ) {
    if (isDebtDay) {
      const remaining = Math.max(1, DEBT_RECOVERY_TARGET - progressCount);
      return {
        slot: 'rescue',
        studyDate,
        payload: {
          kind: 'debt_recovery',
          title: `⚠️ Cứu chuỗi ${stats.streak} ngày trước khi quá muộn!`,
          body: `Còn thiếu ${remaining}/${DEBT_RECOVERY_TARGET} lượt nhớ hôm nay để trả nợ và giữ chuỗi.`,
          tag: `kiwivocab-rescue-${studyDate}`,
          url: '/?tab=study&source=push_rescue',
          badgeCount: Math.max(dueCount, remaining)
        }
      };
    }

    const remaining = Math.max(1, DAILY_STREAK_TARGET - progressCount);
    return {
      slot: 'rescue',
      studyDate,
      payload: {
        kind: 'streak_rescue',
        title: `🔥 Giữ chuỗi ${stats.streak} ngày hôm nay!`,
        body:
          dueCount > 0
            ? `Còn thiếu ${remaining} lượt nhớ (${dueCount} thẻ đến hạn). Chỉ mất vài phút thôi!`
            : `Còn thiếu ${remaining} lượt nhớ nữa để thắp lửa hôm nay.`,
        tag: `kiwivocab-rescue-${studyDate}`,
        url: '/?tab=study&source=push_rescue',
        badgeCount: Math.max(dueCount, remaining)
      }
    };
  }

  // 2. Daily reminder window
  if (
    input.lastDailyNotifiedDate !== studyDate &&
    isInScheduleWindow(local.minutesOfDay, reminderMinutes, windowMinutes)
  ) {
    const examDate = input.settings.examDate;
    const examDays =
      notif.examAndLoadAlerts && examDate ? diffCalendarDays(studyDate, examDate) : null;

    if (isDebtDay) {
      const remaining = Math.max(1, DEBT_RECOVERY_TARGET - progressCount);
      return {
        slot: 'daily',
        studyDate,
        payload: {
          kind: 'debt_recovery',
          title: `⚠️ Nhiệm vụ trả nợ cứu chuỗi ${stats.streak} ngày`,
          body: `Hôm qua bạn đã lỡ nhịp. Hoàn thành ${remaining} lượt nhớ hôm nay để cứu chuỗi nhé!`,
          tag: `kiwivocab-daily-${studyDate}`,
          url: '/?tab=study&source=push_daily',
          badgeCount: Math.max(dueCount, remaining)
        }
      };
    }

    let title = '🐰 Kiwi nhắc bạn ôn từ vựng';
    let body =
      dueCount > 0
        ? `Hôm nay có ${dueCount} thẻ đến hạn (~${Math.max(1, Math.round((dueCount * 8) / 60))} phút). Vào ôn ngay nhé!`
        : 'Dành 5 phút học thêm vài từ mới để giữ nhịp mỗi ngày nhé!';

    if (examDays !== null && Number.isFinite(examDays) && examDays >= 0 && examDays <= 21) {
      if (examDays === 0) {
        title = '🎯 Hôm nay là ngày thi!';
        body = 'Ôn nhanh vài từ trọng tâm để tự tin bước vào phòng thi nhé!';
      } else if (examDays <= 7) {
        title = `🎯 Còn ${examDays} ngày tới ngày thi!`;
        body =
          dueCount > 0
            ? `Đang có ${dueCount} thẻ đến hạn — ôn chắc ngay hôm nay nhé.`
            : 'Giữ nhịp ôn luyện nhẹ nhàng để nhớ sâu trước ngày thi!';
      } else if (examDays === 21) {
        title = '🎯 Còn 21 ngày tới kỳ thi!';
        body = 'Bước vào giai đoạn nước rút củng cố từ đã học cùng KiwiVocab.';
      }
    } else if (stats.streak > 0) {
      title = `🔥 Tiếp nối chuỗi ${stats.streak} ngày`;
    }

    return {
      slot: 'daily',
      studyDate,
      payload: {
        kind: 'daily_reminder',
        title,
        body,
        tag: `kiwivocab-daily-${studyDate}`,
        url: '/?tab=study&source=push_daily',
        badgeCount: dueCount
      }
    };
  }

  return null;
}

export interface WeeklyPushRecapInput {
  settings: UserSettings;
  timezone: string;
  weekKey: string;
  lastWeeklyNotifiedWeek: string | null;
  weeklyReviews: number;
  activeDays: number;
  retentionPct: number | null;
  newlyMasteredCount: number;
  dueCount: number;
  now?: Date;
  windowMinutes?: number;
}

export interface WeeklyPushRecapDecision {
  slot: 'weekly';
  weekKey: string;
  payload: PushNotificationPayload;
}

/**
 * Evaluate whether a subscribed device should receive the personalized Weekly Recap
 * Web Push (Sunday 20:00 or Monday 08:00 local time, once per ISO week).
 */
export function evaluateWeeklyPushRecapForUser(
  input: WeeklyPushRecapInput
): WeeklyPushRecapDecision | null {
  const now = input.now ?? new Date();
  const windowMinutes = Math.max(15, Math.min(120, input.windowMinutes ?? 45));
  const notif = normalizeNotificationSettings(input.settings.notifications, input.timezone);
  if (!notif.enabled || !notif.weeklyRecapEnabled) return null;
  if (input.lastWeeklyNotifiedWeek === input.weekKey) return null;
  if (input.weeklyReviews <= 0) return null;

  const tz = notif.timezone;
  const local = getLocalTimePartsInZone(now, tz);
  if (
    notif.quietHoursEnabled !== false &&
    isWithinQuietHours(local.minutesOfDay, notif.quietHoursStart, notif.quietHoursEnd)
  ) {
    return null;
  }

  const weekday = getLocalWeekdayInZone(now, tz);
  const targetWeekday = notif.weeklyDigestDay === 'mon' ? 1 : 0;
  const targetMinutes = notif.weeklyDigestDay === 'mon' ? 8 * 60 : 20 * 60;

  if (weekday !== targetWeekday) return null;
  if (!isInScheduleWindow(local.minutesOfDay, targetMinutes, windowMinutes)) return null;

  const retentionPart =
    input.retentionPct !== null ? ` • Nhớ ${input.retentionPct}%` : '';
  const masteredPart =
    input.newlyMasteredCount > 0 ? ` • +${input.newlyMasteredCount} từ thuộc dài hạn` : '';

  return {
    slot: 'weekly',
    weekKey: input.weekKey,
    payload: {
      kind: 'weekly_recap',
      title: `📊 Tổng kết tuần KiwiVocab (${input.activeDays}/7 ngày học)`,
      body: `Tuần qua bạn hoàn thành ${input.weeklyReviews} lượt ôn${retentionPart}${masteredPart}. Chạm để xem chi tiết!`,
      tag: `kiwivocab-weekly-${input.weekKey}`,
      url: '/?tab=progress&section=weekly-recap&source=push_weekly',
      badgeCount: Math.max(0, Math.floor(input.dueCount))
    }
  };
}
