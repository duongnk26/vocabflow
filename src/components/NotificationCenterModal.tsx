import { useEffect, useId, useRef } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  CalendarPlus,
  CheckCheck,
  Flame,
  Settings,
  Sparkles,
  X
} from 'lucide-react';
import {
  generateReminderIcs,
  normalizeNotificationSettings,
  type SmartAlert,
  type SmartAlertAction
} from '../domain/notifications';
import { downloadReminderIcs, getPushCapability } from '../domain/pushClient';
import type { UserSettings } from '../types/vocab';
import { KiwiMascot } from './KiwiMascot';

interface NotificationCenterModalProps {
  open: boolean;
  alerts: SmartAlert[];
  dismissedIds: Set<string>;
  settings: UserSettings;
  isLoggedIn: boolean;
  pushConfigured: boolean | null;
  showPushNudge: boolean;
  onClose: () => void;
  onAction: (action: SmartAlertAction) => void;
  onDismissAlert: (id: string) => void;
  onDismissAll: () => void;
  onDismissPushNudge: () => void;
  onOpenSettings: () => void;
  onToast?: (msg: string) => void;
}

export function NotificationCenterModal({
  open,
  alerts,
  dismissedIds,
  settings,
  isLoggedIn,
  pushConfigured,
  showPushNudge,
  onClose,
  onAction,
  onDismissAlert,
  onDismissAll,
  onDismissPushNudge,
  onOpenSettings,
  onToast
}: NotificationCenterModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Progressive enhancement fallback for light-dismiss when closedby="any" isn't supported (e.g. Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const visibleAlerts = alerts.filter((a) => !a.dismissible || !dismissedIds.has(a.id));
  const dismissibleCount = visibleAlerts.filter((a) => a.dismissible).length;
  const notifSettings = normalizeNotificationSettings(settings.notifications);
  const pushCap = getPushCapability();

  const handleDownloadIcs = () => {
    const ics = generateReminderIcs({
      dailyReminderTime: notifSettings.dailyReminderTime,
      timezone: notifSettings.timezone,
      examDate: settings.examDate,
      appUrl: typeof window !== 'undefined' ? window.location.origin : undefined
    });
    downloadReminderIcs(ics);
    onToast?.('Đã tải file lịch nhắc (.ics) — mở file để thêm vào Lịch!');
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={onClose}
      style={{ paddingBottom: 'max(16px, var(--sab))' }}
      className="study-sheet-dialog fixed inset-x-0 bottom-0 sm:inset-0 m-auto sm:my-auto mb-0 w-full max-w-[440px] max-h-[86dvh] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl p-0 shadow-2xl border-t sm:border border-slate-200 dark:border-slate-800 overflow-hidden"
    >
      <div className="flex flex-col max-h-[86dvh]">
        {/* Header */}
        <div className="px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Bell className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
            <h1 id={titleId} className="text-base font-extrabold truncate">
              Thông báo thông minh
            </h1>
            {visibleAlerts.length > 0 && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300">
                {visibleAlerts.length}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {dismissibleCount > 0 && (
              <button
                type="button"
                onClick={onDismissAll}
                className="px-2.5 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 transition"
                title="Đánh dấu đã xem tất cả"
              >
                <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Đã xem</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng thông báo"
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 transition"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {visibleAlerts.length === 0 ? (
            <div className="py-6 flex flex-col items-center text-center space-y-2.5">
              <KiwiMascot size={64} expression="happy" showGlasses aria-label="Kiwi hài lòng" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  Mọi thứ đều ổn áp!
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-[280px] leading-relaxed">
                  Không có cảnh báo khẩn hay thẻ tồn đọng nào cần xử lý lúc này.
                </p>
              </div>
            </div>
          ) : (
            visibleAlerts.map((alert) => {
              const styleBySeverity =
                alert.severity === 'urgent'
                  ? 'bg-rose-50/90 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/80'
                  : alert.severity === 'warning'
                    ? 'bg-amber-50/80 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/70'
                    : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200/80 dark:border-slate-700/80';

              const iconColor =
                alert.severity === 'urgent'
                  ? 'text-rose-600 dark:text-rose-400'
                  : alert.severity === 'warning'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-indigo-600 dark:text-indigo-400';

              const ctaClass =
                alert.severity === 'urgent'
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : alert.severity === 'warning'
                    ? 'bg-amber-600 hover:bg-amber-700 text-white'
                    : 'bg-indigo-600 hover:bg-indigo-700 text-white';

              return (
                <div
                  key={alert.id}
                  className={`p-3.5 rounded-2xl border space-y-2.5 ${styleBySeverity}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      {alert.severity === 'urgent' ? (
                        <AlertTriangle className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} aria-hidden="true" />
                      ) : alert.kind === 'streak_pending' ? (
                        <Flame className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} aria-hidden="true" />
                      ) : (
                        <Sparkles className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} aria-hidden="true" />
                      )}
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug">
                          {alert.title}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {alert.body}
                        </p>
                      </div>
                    </div>

                    {alert.dismissible && (
                      <button
                        type="button"
                        onClick={() => onDismissAlert(alert.id)}
                        aria-label="Ẩn thông báo này"
                        className="w-6 h-6 rounded-full hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center text-slate-400 shrink-0"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onAction(alert.action);
                    }}
                    className={`w-full py-2 px-3 rounded-xl text-xs font-bold transition active:scale-[0.98] ${ctaClass}`}
                  >
                    {alert.actionLabel}
                  </button>
                </div>
              );
            })
          )}

          {/* Gentle Web Push nudge (non-blocking, only when relevant) */}
          {showPushNudge && !notifSettings.enabled && (
            <div className="p-3.5 rounded-2xl bg-gradient-to-br from-indigo-50 to-violet-50/70 dark:from-indigo-950/40 dark:to-violet-950/30 border border-indigo-200/80 dark:border-indigo-800/60 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <BellRing className="w-4 h-4 text-indigo-600 dark:text-indigo-400 mt-0.5 shrink-0" aria-hidden="true" />
                  <div className="space-y-0.5">
                    <div className="text-xs font-extrabold text-indigo-950 dark:text-indigo-100">
                      Bật nhắc học ngoài ứng dụng?
                    </div>
                    <p className="text-[11px] text-indigo-900/80 dark:text-indigo-200/80 leading-relaxed">
                      {pushCap.needsPwaInstall
                        ? 'Cài KiwiVocab ra Màn hình chính để nhận thông báo đẩy trên iOS, hoặc dùng Lịch nhắc (.ics).'
                        : isLoggedIn && pushConfigured !== false
                          ? 'Nhận nhắc đúng giờ khi bạn chưa đủ 15 lượt hôm nay — tự động hủy nhắc nếu đã học xong.'
                          : 'Đăng nhập Cloud để nhận Web Push đẩy về điện thoại, hoặc tải Lịch nhắc (.ics) dùng offline.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onDismissPushNudge}
                  aria-label="Ẩn gợi ý bật thông báo"
                  className="w-6 h-6 rounded-full hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center text-indigo-400 shrink-0"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
                className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition active:scale-[0.98]"
              >
                Thiết lập nhắc học
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-2 shrink-0 bg-slate-50/70 dark:bg-slate-900/90">
          <button
            type="button"
            onClick={handleDownloadIcs}
            className="py-2.5 px-3 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
          >
            <CalendarPlus className="w-3.5 h-3.5 text-indigo-500 shrink-0" aria-hidden="true" />
            <span>Thêm lịch (.ics)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenSettings();
            }}
            className="py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
          >
            <Settings className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Cài đặt nhắc</span>
          </button>
        </div>
      </div>
    </dialog>
  );
}
