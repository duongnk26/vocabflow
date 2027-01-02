import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';

interface PrecacheEntry {
  url: string;
  revision: string | null;
}

interface SwWindowClient {
  url: string;
  focused: boolean;
  focus(): Promise<SwWindowClient>;
  navigate?(url: string): Promise<SwWindowClient | null>;
  postMessage(message: unknown): void;
}

interface SwClients {
  matchAll(options?: { type?: string; includeUncontrolled?: boolean }): Promise<SwWindowClient[]>;
  openWindow(url: string): Promise<SwWindowClient | null>;
}

interface SwPushEvent extends Event {
  data: {
    json(): unknown;
    text(): string;
  } | null;
  waitUntil(promise: Promise<unknown>): void;
}

interface SwNotificationEvent extends Event {
  notification: Notification & {
    data?: { url?: string; kind?: string };
  };
  waitUntil(promise: Promise<unknown>): void;
}

interface SwScope {
  __WB_MANIFEST: Array<string | PrecacheEntry>;
  location: Location;
  navigator: Navigator & {
    setAppBadge?: (contents?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  clients: SwClients;
  registration: ServiceWorkerRegistration;
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install', listener: () => void): void;
  addEventListener(type: 'push', listener: (event: SwPushEvent) => void): void;
  addEventListener(type: 'notificationclick', listener: (event: SwNotificationEvent) => void): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
}

const sw = self as unknown as SwScope;

// Auto-update Service Worker immediately (matches registerType: 'autoUpdate')
sw.skipWaiting();
clientsClaim();

cleanupOutdatedCaches();
precacheAndRoute((self as unknown as SwScope).__WB_MANIFEST);

// SPA navigation fallback excluding /api/*
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api\//]
  })
);

// Always fetch API routes live
registerRoute(({ url }) => url.pathname.startsWith('/api/'), new NetworkOnly());

// Runtime-cache content-hashed lazy-loaded dataset chunks excluded from precache
registerRoute(
  ({ url, sameOrigin }) =>
    sameOrigin && /^\/assets\/.*-data-[^/]+\.js$/i.test(url.pathname),
  new CacheFirst({
    cacheName: 'vocabflow-lazy-data-chunks',
    plugins: [
      new CacheableResponsePlugin({
        statuses: [0, 200]
      }),
      new ExpirationPlugin({
        maxEntries: 30,
        maxAgeSeconds: 60 * 60 * 24 * 60
      })
    ]
  })
);

// Cache Google Fonts stylesheets & webfonts
registerRoute(
  /^https:\/\/fonts\.googleapis\.com\/.*/i,
  new StaleWhileRevalidate({
    cacheName: 'google-fonts-stylesheets',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 30
      })
    ]
  })
);

registerRoute(
  /^https:\/\/fonts\.gstatic\.com\/.*/i,
  new CacheFirst({
    cacheName: 'google-fonts-webfonts',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 20,
        maxAgeSeconds: 60 * 60 * 24 * 365
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200]
      })
    ]
  })
);

interface IncomingPushPayload {
  title?: string;
  body?: string;
  tag?: string;
  url?: string;
  badgeCount?: number;
  kind?: string;
}

sw.addEventListener('push', (event: SwPushEvent) => {
  let payload: IncomingPushPayload = {};
  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = parsed as IncomingPushPayload;
      }
    } catch {
      const text = event.data.text();
      if (text) payload = { body: text };
    }
  }

  const title = payload.title?.trim() || '🐰 KiwiVocab — Đến giờ ôn từ vựng';
  const body =
    payload.body?.trim() || 'Dành vài phút ôn tập thẻ FSRS hôm nay để giữ chuỗi kỷ luật nhé!';
  const tag = payload.tag?.trim() || 'kiwivocab-reminder';
  const url = payload.url?.trim() || '/?tab=study&source=push';
  const badgeCount =
    typeof payload.badgeCount === 'number' && Number.isFinite(payload.badgeCount)
      ? Math.max(0, Math.floor(payload.badgeCount))
      : undefined;

  const tasks: Promise<unknown>[] = [
    sw.registration.showNotification(title, {
      body,
      icon: '/icon.svg',
      badge: '/favicon.svg',
      tag,
      data: {
        url,
        kind: payload.kind || 'daily_reminder'
      }
    })
  ];

  if (badgeCount !== undefined && typeof sw.navigator?.setAppBadge === 'function') {
    tasks.push(
      badgeCount > 0
        ? sw.navigator.setAppBadge(badgeCount).catch(() => {})
        : sw.navigator.clearAppBadge?.().catch(() => {}) ?? Promise.resolve()
    );
  }

  event.waitUntil(Promise.all(tasks));
});

sw.addEventListener('notificationclick', (event: SwNotificationEvent) => {
  event.notification.close();
  const rawUrl = event.notification.data?.url || '/?tab=study';
  const targetUrl = new URL(rawUrl, sw.location.origin).toString();
  const kind = event.notification.data?.kind || 'daily_reminder';

  event.waitUntil(
    (async () => {
      const windowClients = await sw.clients.matchAll({
        type: 'window',
        includeUncontrolled: true
      });

      for (const client of windowClients) {
        if (client.url.startsWith(sw.location.origin)) {
          await client.focus();
          client.postMessage({
            type: 'KIWI_NOTIFICATION_CLICK',
            url: rawUrl,
            kind
          });
          return;
        }
      }

      await sw.clients.openWindow(targetUrl);
    })()
  );
});
