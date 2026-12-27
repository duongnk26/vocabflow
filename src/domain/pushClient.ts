import { detectUserTimezone } from './notificationSchedule';

export type BrowserNotificationPermission = 'default' | 'granted' | 'denied' | 'unsupported';

export interface PushCapability {
  supported: boolean;
  permission: BrowserNotificationPermission;
  isIos: boolean;
  isStandalone: boolean;
  needsPwaInstall: boolean;
  badgingSupported: boolean;
}

interface BadgingNavigator {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
  standalone?: boolean;
}

const DISMISSED_ALERTS_KEY = 'kiwivocab_dismissed_alerts_v1';
const PUSH_NUDGE_DISMISSED_KEY = 'kiwivocab_push_nudge_dismissed_v1';

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isClassicIos = /iPad|iPhone|iPod/i.test(ua);
  const isIpadOs = navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1;
  return isClassicIos || isIpadOs;
}

export function isStandalonePwaMode(): boolean {
  if (typeof window === 'undefined') return false;
  const matchStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone = (window.navigator as BadgingNavigator).standalone === true;
  return matchStandalone || iosStandalone;
}

export function getPushCapability(): PushCapability {
  const isIos = isIosDevice();
  const isStandalone = isStandalonePwaMode();
  const needsPwaInstall = isIos && !isStandalone;

  const hasNotification = typeof window !== 'undefined' && 'Notification' in window;
  const hasSw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const hasPushManager = typeof window !== 'undefined' && 'PushManager' in window;
  const badgingSupported =
    typeof navigator !== 'undefined' &&
    typeof (navigator as BadgingNavigator).setAppBadge === 'function';

  const supported = hasNotification && hasSw && hasPushManager && !needsPwaInstall;
  const permission: BrowserNotificationPermission = hasNotification
    ? Notification.permission
    : 'unsupported';

  return {
    supported,
    permission,
    isIos,
    isStandalone,
    needsPwaInstall,
    badgingSupported
  };
}

/**
 * Sync the PWA app-icon badge (when supported by browser/OS) with the due count.
 */
export async function syncAppBadge(dueCount: number, enabled: boolean): Promise<void> {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as BadgingNavigator;
  try {
    if (!enabled || dueCount <= 0) {
      if (typeof nav.clearAppBadge === 'function') {
        await nav.clearAppBadge();
      }
      return;
    }
    if (typeof nav.setAppBadge === 'function') {
      await nav.setAppBadge(Math.min(999, Math.max(0, Math.floor(dueCount))));
    }
  } catch {
    // Gracefully ignore unsupported platforms or permission constraints
  }
}

/**
 * Convert a URL-safe Base64 VAPID public key to Uint8Array for pushManager.subscribe().
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function getReadyServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (!existing) return null;
    return await navigator.serviceWorker.ready;
  } catch {
    return null;
  }
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  const reg = await getReadyServiceWorkerRegistration();
  if (!reg || !reg.pushManager) return null;
  try {
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export interface SubscribePushResult {
  ok: boolean;
  endpoint?: string;
  error?: string;
}

export async function subscribeDeviceToWebPush(
  vapidPublicKey: string,
  timezone: string = detectUserTimezone()
): Promise<SubscribePushResult> {
  const cap = getPushCapability();
  if (cap.needsPwaInstall) {
    return {
      ok: false,
      error: 'Trên iPhone/iPad, hãy cài KiwiVocab ra Màn hình chính trước khi bật thông báo đẩy.'
    };
  }
  if (!cap.supported) {
    return {
      ok: false,
      error: 'Trình duyệt này chưa hỗ trợ Web Push. Bạn có thể dùng Lịch nhắc (.ics) bên dưới.'
    };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    return {
      ok: false,
      error: 'Bạn đã từ chối quyền thông báo. Hãy bật lại trong cài đặt trình duyệt.'
    };
  }

  const reg = await getReadyServiceWorkerRegistration();
  if (!reg) {
    return {
      ok: false,
      error:
        'Service Worker chưa sẵn sàng (chế độ dev local không bật SW). Hãy mở bản deploy HTTPS hoặc bản build PWA.'
    };
  }

  try {
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey)
      });
    }

    const serialized = sub.toJSON();
    const res = await fetch('/api/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        action: 'subscribe',
        subscription: serialized,
        timezone,
        userAgent: navigator.userAgent.slice(0, 200)
      })
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        error: body.error || `Không thể đăng ký thông báo đẩy (${res.status}).`
      };
    }

    return { ok: true, endpoint: sub.endpoint };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Không thể bật thông báo đẩy trên thiết bị này.'
    };
  }
}

export async function unsubscribeDeviceFromWebPush(): Promise<{ ok: boolean; error?: string }> {
  try {
    const sub = await getExistingPushSubscription();
    const endpoint = sub?.endpoint;

    if (sub) {
      await sub.unsubscribe().catch(() => {});
    }

    if (endpoint) {
      await fetch('/api/push', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ endpoint })
      }).catch(() => {});
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Không thể tắt thông báo đẩy.'
    };
  }
}

export async function sendTestWebPush(
  endpoint?: string
): Promise<{ ok: boolean; sentCount?: number; error?: string }> {
  try {
    const res = await fetch('/api/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        action: 'test',
        endpoint
      })
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      sentCount?: number;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: body.error || `Lỗi gửi thử (${res.status})` };
    }
    return { ok: true, sentCount: body.sentCount ?? 1 };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Không thể kết nối máy chủ gửi thử.'
    };
  }
}

export interface ServerPushStatus {
  configured: boolean;
  vapidPublicKey: string | null;
  subscriptionCount: number;
  deviceSubscribed: boolean;
}

export async function fetchServerPushStatus(
  endpoint?: string | null
): Promise<ServerPushStatus | null> {
  try {
    const qs = endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : '';
    const res = await fetch(`/api/push${qs}`, {
      credentials: 'include',
      cache: 'no-store'
    });
    if (!res.ok) return null;
    return (await res.json()) as ServerPushStatus;
  } catch {
    return null;
  }
}

/**
 * Trigger a clean client-side download of a generated .ics calendar file.
 */
export function downloadReminderIcs(
  icsContent: string,
  filename = 'kiwivocab-study-reminder.ics'
): void {
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface DismissedStore {
  studyDate: string;
  ids: string[];
}

export function readDismissedAlertIds(studyDate: string): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(DISMISSED_ALERTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as Partial<DismissedStore>;
    if (parsed.studyDate !== studyDate || !Array.isArray(parsed.ids)) return new Set();
    return new Set(parsed.ids.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

export function saveDismissedAlertIds(studyDate: string, ids: Set<string>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const payload: DismissedStore = {
      studyDate,
      ids: Array.from(ids)
    };
    localStorage.setItem(DISMISSED_ALERTS_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

export function isPushNudgeDismissed(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(PUSH_NUDGE_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissPushNudge(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PUSH_NUDGE_DISMISSED_KEY, '1');
    }
  } catch {
    // ignore
  }
}
