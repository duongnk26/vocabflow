import type { VercelRequest, VercelResponse } from '@vercel/node';
import { fromNodeHeaders } from 'better-auth/node';
import { and, eq } from 'drizzle-orm';
import { getAuth } from '../server/auth.js';
import { getDb, isDatabaseConfigured } from '../server/db/index.js';
import { pushSubscriptions } from '../server/db/schema.js';
import {
  getVapidConfig,
  hashSubscriptionId,
  sanitizePushSubscriptionInput,
  sanitizeTimezone,
  sendWebPushToSubscription
} from '../server/push.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (!isDatabaseConfigured()) {
    res.status(503).json({ error: 'DATABASE_URL is not configured.' });
    return;
  }

  const auth = getAuth();
  const sessionResult = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers)
  });

  if (!sessionResult?.user?.id) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const userId = sessionResult.user.id;
  const db = getDb();
  const vapid = getVapidConfig();

  try {
    if (req.method === 'GET') {
      const subs = await db
        .select({
          id: pushSubscriptions.id,
          endpoint: pushSubscriptions.endpoint
        })
        .from(pushSubscriptions)
        .where(eq(pushSubscriptions.userId, userId));

      const queryEndpoint =
        typeof req.query.endpoint === 'string' ? req.query.endpoint.trim() : null;

      res.status(200).json({
        configured: vapid !== null,
        vapidPublicKey: vapid?.publicKey ?? null,
        subscriptionCount: subs.length,
        deviceSubscribed: queryEndpoint
          ? subs.some((s) => s.endpoint === queryEndpoint)
          : subs.length > 0
      });
      return;
    }

    if (req.method === 'POST') {
      const body = (req.body || {}) as {
        action?: string;
        subscription?: unknown;
        timezone?: unknown;
        userAgent?: unknown;
        endpoint?: unknown;
      };

      if (body.action === 'test') {
        if (!vapid) {
          res.status(503).json({
            error: 'Máy chủ chưa cấu hình VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY.'
          });
          return;
        }

        const targetEndpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : null;
        const subs = targetEndpoint
          ? await db
              .select()
              .from(pushSubscriptions)
              .where(
                and(
                  eq(pushSubscriptions.userId, userId),
                  eq(pushSubscriptions.endpoint, targetEndpoint)
                )
              )
          : await db
              .select()
              .from(pushSubscriptions)
              .where(eq(pushSubscriptions.userId, userId));

        if (subs.length === 0) {
          res.status(404).json({
            error: 'Thiết bị này chưa đăng ký nhận thông báo đẩy.'
          });
          return;
        }

        let sentCount = 0;
        let lastError: string | undefined;

        for (const sub of subs) {
          const outcome = await sendWebPushToSubscription(
            {
              endpoint: sub.endpoint,
              p256dh: sub.p256dh,
              auth: sub.auth
            },
            {
              kind: 'test',
              title: '🐰 KiwiVocab — Thông báo đã sẵn sàng!',
              body: 'Bạn sẽ nhận nhắc ôn đúng giờ khi chưa hoàn thành mục tiêu học hôm nay.',
              tag: 'kiwivocab-test',
              url: '/?tab=study&source=push_test'
            }
          );

          if (outcome.ok) {
            sentCount += 1;
          } else if (outcome.expired) {
            await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
            lastError = 'Đăng ký thông báo trên thiết bị này đã hết hạn, vui lòng bật lại.';
          } else {
            lastError = outcome.error;
          }
        }

        if (sentCount === 0) {
          res.status(502).json({
            error: lastError || 'Không gửi được thông báo thử.'
          });
          return;
        }

        res.status(200).json({ ok: true, sentCount });
        return;
      }

      // Default POST action: subscribe / refresh device subscription
      if (!vapid) {
        res.status(503).json({
          error: 'Máy chủ chưa cấu hình VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY.'
        });
        return;
      }

      const sub = sanitizePushSubscriptionInput(body.subscription);
      if (!sub) {
        res.status(400).json({ error: 'Thông tin đăng ký Web Push không hợp lệ.' });
        return;
      }

      const nowMs = Date.now();
      const id = hashSubscriptionId(sub.endpoint);
      const timezone = sanitizeTimezone(body.timezone);
      const userAgent =
        typeof body.userAgent === 'string' ? body.userAgent.trim().slice(0, 200) : '';

      await db
        .insert(pushSubscriptions)
        .values({
          id,
          userId,
          endpoint: sub.endpoint,
          p256dh: sub.p256dh,
          auth: sub.auth,
          timezone,
          userAgent,
          lastDailyNotifiedDate: null,
          lastRescueNotifiedDate: null,
          lastWeeklyNotifiedWeek: null,
          createdAt: nowMs,
          updatedAt: nowMs
        })
        .onConflictDoUpdate({
          target: pushSubscriptions.endpoint,
          set: {
            userId,
            p256dh: sub.p256dh,
            auth: sub.auth,
            timezone,
            userAgent,
            updatedAt: nowMs
          }
        });

      res.status(200).json({ ok: true, id });
      return;
    }

    if (req.method === 'DELETE') {
      const body = (req.body || {}) as { endpoint?: unknown; all?: unknown };
      if (body.all === true) {
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
        res.status(200).json({ ok: true });
        return;
      }

      const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
      if (!endpoint) {
        res.status(400).json({ error: 'Thiếu endpoint cần hủy đăng ký.' });
        return;
      }

      await db
        .delete(pushSubscriptions)
        .where(
          and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint))
        );

      res.status(200).json({ ok: true });
      return;
    }

    res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('[api/push] Error:', err);
    res.status(500).json({ error: 'Push API error.' });
  }
}
