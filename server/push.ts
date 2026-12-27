import { createHash } from 'node:crypto';
import * as webpush from 'web-push';
import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { getDb, isDatabaseConfigured } from './db/index.js';
import { cardProgress, pushSubscriptions, reviewLogs, userProfiles } from './db/schema.js';
import {
  evaluatePushNotificationForUser,
  evaluateWeeklyPushRecapForUser,
  getLocalWeekdayInZone,
  isValidIanaTimeZone,
  normalizeNotificationSettings,
  type PushNotificationPayload
} from '../src/domain/notificationSchedule.js';
import {
  computeWeeklyDigestSummary,
  getIsoWeekKeyInZone,
  type WeeklyDigestLogInput
} from '../src/domain/weeklyDigest.js';

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface SanitizedPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export function getVapidConfig(): VapidConfig | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  const rawSubject = process.env.VAPID_SUBJECT?.trim();
  const subject =
    rawSubject && (rawSubject.startsWith('mailto:') || rawSubject.startsWith('https://'))
      ? rawSubject
      : 'mailto:support@kiwivocab.app';
  return { publicKey, privateKey, subject };
}

export function isPushConfigured(): boolean {
  return getVapidConfig() !== null;
}

export function hashSubscriptionId(endpoint: string): string {
  return createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
}

export function sanitizePushSubscriptionInput(raw: unknown): SanitizedPushSubscription | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
  };
  const endpoint = typeof obj.endpoint === 'string' ? obj.endpoint.trim() : '';
  const p256dh = typeof obj.keys?.p256dh === 'string' ? obj.keys.p256dh.trim() : '';
  const auth = typeof obj.keys?.auth === 'string' ? obj.keys.auth.trim() : '';

  if (!endpoint || !p256dh || !auth) return null;
  if (endpoint.length > 2048 || p256dh.length > 512 || auth.length > 256) return null;

  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== 'https:') return null;
  } catch {
    return null;
  }

  return { endpoint, p256dh, auth };
}

export function sanitizeTimezone(raw: unknown): string {
  return isValidIanaTimeZone(raw) ? raw.trim() : 'Asia/Ho_Chi_Minh';
}

export interface SendPushResult {
  ok: boolean;
  expired: boolean;
  statusCode?: number;
  error?: string;
}

export async function sendWebPushToSubscription(
  sub: SanitizedPushSubscription,
  payload: PushNotificationPayload
): Promise<SendPushResult> {
  const vapid = getVapidConfig();
  if (!vapid) {
    return { ok: false, expired: false, error: 'VAPID keys are not configured.' };
  }

  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

  try {
    const res = await webpush.sendNotification(
      {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.p256dh,
          auth: sub.auth
        }
      },
      JSON.stringify(payload),
      {
        TTL: 60 * 60 * 4,
        urgency: payload.kind === 'debt_recovery' || payload.kind === 'streak_rescue' ? 'high' : 'normal'
      }
    );
    return { ok: true, expired: false, statusCode: res.statusCode };
  } catch (err: unknown) {
    const statusCode =
      typeof err === 'object' && err !== null && 'statusCode' in err
        ? Number((err as { statusCode?: unknown }).statusCode)
        : undefined;
    const expired = statusCode === 404 || statusCode === 410;
    const message = err instanceof Error ? err.message : 'Push delivery failed';
    return { ok: false, expired, statusCode, error: message };
  }
}

export interface DispatchSummary {
  skipped: boolean;
  reason?: string;
  checked: number;
  sent: number;
  cleaned: number;
  failed: number;
}

/**
 * Evaluate all subscribed devices and dispatch due Daily Reminders / Streak Rescues.
 * Designed for idempotent execution every 30 minutes via Vercel Schedules.
 */
export async function dispatchScheduledNotifications(
  now: Date = new Date()
): Promise<DispatchSummary> {
  if (!isDatabaseConfigured()) {
    return { skipped: true, reason: 'database_not_configured', checked: 0, sent: 0, cleaned: 0, failed: 0 };
  }
  if (!isPushConfigured()) {
    return { skipped: true, reason: 'vapid_not_configured', checked: 0, sent: 0, cleaned: 0, failed: 0 };
  }

  const db = getDb();
  const rows = await db
    .select({
      subscription: pushSubscriptions,
      profile: userProfiles
    })
    .from(pushSubscriptions)
    .innerJoin(userProfiles, eq(pushSubscriptions.userId, userProfiles.userId));

  if (rows.length === 0) {
    return { skipped: false, checked: 0, sent: 0, cleaned: 0, failed: 0 };
  }

  const userIds = Array.from(new Set(rows.map((r) => r.subscription.userId)));
  const nowMs = now.getTime();

  // Compute due card counts per subscribed user in a single grouped SQL query
  const dueRows = await db
    .select({
      userId: cardProgress.userId,
      dueCount: sql<number>`count(*)::int`
    })
    .from(cardProgress)
    .where(
      and(
        inArray(cardProgress.userId, userIds),
        eq(cardProgress.isSuspended, false),
        eq(cardProgress.isNew, false),
        lte(cardProgress.nextReview, nowMs)
      )
    )
    .groupBy(cardProgress.userId);

  const dueMap = new Map<string, number>();
  for (const r of dueRows) {
    dueMap.set(r.userId, Number(r.dueCount) || 0);
  }

  // Pre-filter users eligible for a Weekly Push Recap in this run to avoid unnecessary DB queries
  const weeklyCandidateUserIds = new Set<string>();
  for (const row of rows) {
    const notif = normalizeNotificationSettings(row.profile.settings.notifications, row.subscription.timezone);
    if (!notif.enabled || !notif.weeklyRecapEnabled) continue;
    const weekKey = getIsoWeekKeyInZone(now, notif.timezone);
    if (row.subscription.lastWeeklyNotifiedWeek === weekKey) continue;
    const weekday = getLocalWeekdayInZone(now, notif.timezone);
    const targetWeekday = notif.weeklyDigestDay === 'mon' ? 1 : 0;
    if (weekday === targetWeekday) {
      weeklyCandidateUserIds.add(row.subscription.userId);
    }
  }

  const weeklyLogsByUser = new Map<string, WeeklyDigestLogInput[]>();
  if (weeklyCandidateUserIds.size > 0) {
    const cutoff14Ms = nowMs - 14 * 24 * 60 * 60 * 1000;
    const recentLogs = await db
      .select({
        userId: reviewLogs.userId,
        cardId: reviewLogs.cardId,
        rating: reviewLogs.rating,
        intervalAfter: reviewLogs.intervalAfter,
        reviewedAt: reviewLogs.reviewedAt
      })
      .from(reviewLogs)
      .where(
        and(
          inArray(reviewLogs.userId, Array.from(weeklyCandidateUserIds)),
          gte(reviewLogs.reviewedAt, cutoff14Ms)
        )
      );

    for (const log of recentLogs) {
      const bucket = weeklyLogsByUser.get(log.userId) ?? [];
      bucket.push({
        cardId: log.cardId,
        rating: log.rating,
        intervalAfter: log.intervalAfter,
        reviewedAt: log.reviewedAt
      });
      weeklyLogsByUser.set(log.userId, bucket);
    }
  }

  let sent = 0;
  let cleaned = 0;
  let failed = 0;

  for (const row of rows) {
    const sub = row.subscription;
    const profile = row.profile;
    const dueCount = dueMap.get(sub.userId) ?? 0;

    let subExpired = false;

    const decision = evaluatePushNotificationForUser({
      stats: {
        streak: profile.streak,
        longestStreak: profile.longestStreak,
        lastStudyDate: profile.lastStudyDate,
        todayDate: profile.todayDate,
        todayNewStudied: profile.todayNewStudied,
        todayReviewedCount: profile.todayReviewedCount,
        todayQualifyingCount: profile.todayQualifyingCount,
        todayDuePassCount: profile.todayDuePassCount,
        streakShields: profile.streakShields,
        shieldProgressDays: profile.shieldProgressDays,
        lastDebtRecoveryDate: profile.lastDebtRecoveryDate,
        lastShieldUsedDate: profile.lastShieldUsedDate
      },
      settings: profile.settings,
      timezone: sub.timezone,
      dueCount,
      lastDailyNotifiedDate: sub.lastDailyNotifiedDate,
      lastRescueNotifiedDate: sub.lastRescueNotifiedDate,
      now
    });

    if (decision) {
      const delivery = await sendWebPushToSubscription(
        {
          endpoint: sub.endpoint,
          p256dh: sub.p256dh,
          auth: sub.auth
        },
        decision.payload
      );

      if (delivery.ok) {
        sent += 1;
        await db
          .update(pushSubscriptions)
          .set(
            decision.slot === 'rescue'
              ? { lastRescueNotifiedDate: decision.studyDate, updatedAt: nowMs }
              : { lastDailyNotifiedDate: decision.studyDate, updatedAt: nowMs }
          )
          .where(eq(pushSubscriptions.id, sub.id));
      } else if (delivery.expired) {
        subExpired = true;
        cleaned += 1;
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
      } else {
        failed += 1;
      }
    }

    // Weekly Recap Push (skip if subscription was just cleaned or user already received a daily push in the exact same tick)
    if (!subExpired && !decision && weeklyCandidateUserIds.has(sub.userId)) {
      const notif = normalizeNotificationSettings(profile.settings.notifications, sub.timezone);
      const weekKey = getIsoWeekKeyInZone(now, notif.timezone);
      const userLogs = weeklyLogsByUser.get(sub.userId) ?? [];
      if (userLogs.length > 0) {
        const digest = computeWeeklyDigestSummary({
          logs: userLogs,
          cards: [],
          streak: profile.streak,
          longestStreak: profile.longestStreak,
          timezone: notif.timezone,
          rolloverHour: profile.settings.dayRolloverHour,
          leechThreshold: profile.settings.leechThreshold,
          examDate: profile.settings.examDate,
          quietHoursEnabled: notif.quietHoursEnabled,
          quietHoursStart: notif.quietHoursStart,
          quietHoursEnd: notif.quietHoursEnd,
          now: nowMs
        });

        const weeklyDecision = evaluateWeeklyPushRecapForUser({
          settings: profile.settings,
          timezone: sub.timezone,
          weekKey,
          lastWeeklyNotifiedWeek: sub.lastWeeklyNotifiedWeek,
          weeklyReviews: digest.totalReviews,
          activeDays: digest.activeDays,
          retentionPct: digest.retentionPct,
          newlyMasteredCount: digest.newlyMasteredCount,
          dueCount,
          now
        });

        if (weeklyDecision) {
          const delivery = await sendWebPushToSubscription(
            {
              endpoint: sub.endpoint,
              p256dh: sub.p256dh,
              auth: sub.auth
            },
            weeklyDecision.payload
          );

          if (delivery.ok) {
            sent += 1;
            await db
              .update(pushSubscriptions)
              .set({ lastWeeklyNotifiedWeek: weeklyDecision.weekKey, updatedAt: nowMs })
              .where(eq(pushSubscriptions.id, sub.id));
          } else if (delivery.expired) {
            cleaned += 1;
            await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
          } else {
            failed += 1;
          }
        }
      }
    }
  }

  return {
    skipped: false,
    checked: rows.length,
    sent,
    cleaned,
    failed
  };
}
