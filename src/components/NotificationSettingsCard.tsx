import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  CalendarPlus,
  ChevronDown,
  Clock,
  Globe,
  Moon,
  Send,
  Smartphone,
  Sparkles
} from 'lucide-react';
import {
  analyzeStudyHabit,
  detectUserTimezone,
  generateReminderIcs,
  normalizeNotificationSettings,
  REMINDER_TIME_PRESETS
} from '../domain/notifications';
import {
  downloadReminderIcs,
  fetchServerPushStatus,
  getExistingPushSubscription,
  getPushCapability,
  sendTestWebPush,
  subscribeDeviceToWebPush,
  unsubscribeDeviceFromWebPush
} from '../domain/pushClient';
import type { NotificationSettings, ReviewLog, UserSettings } from '../types/vocab';

interface NotificationSettingsCardProps {
  settings: UserSettings;
  reviewLogs: ReviewLog[];
  user: { id: string; email: string; name: string } | null;
  pushConfigured: boolean | null;
  vapidPublicKey: string | null;
  onUpdateSettings: (next: UserSettings) => Promise<void>;
  onOpenAuth: () => void;
  onToast?: (msg: string) => void;
}

export function NotificationSettingsCard({
  settings,
  reviewLogs,
  user,
  pushConfigured,
  vapidPublicKey,
  onUpdateSettings,
  onOpenAuth,
  onToast
}: NotificationSettingsCardProps) {
  const idPrefix = useId();
  const detectedTz = useMemo(() => detectUserTimezone(), []);
  const notif = useMemo(
    () => normalizeNotificationSettings(settings.notifications, detectedTz),
    [settings.notifications, detectedTz]
  );

  const habitInsight = useMemo(
    () =>
      analyzeStudyHabit(reviewLogs, {
        timezone: notif.timezone,
        rolloverHour: settings.dayRolloverHour,
        quietHoursEnabled: notif.quietHoursEnabled,
        quietHoursStart: notif.quietHoursStart,
        quietHoursEnd: notif.quietHoursEnd
      }),
    [
      reviewLogs,
      notif.timezone,
      notif.quietHoursEnabled,
      notif.quietHoursStart,
      notif.quietHoursEnd,
      settings.dayRolloverHour
    ]
  );

  const [capability, setCapability] = useState(() => getPushCapability());
  const [deviceSubscribed, setDeviceSubscribed] = useState(false);
  const [deviceEndpoint, setDeviceEndpoint] = useState<string | null>(null);
  const [serverSubCount, setServerSubCount] = useState(0);
  const [resolvedVapidKey, setResolvedVapidKey] = useState<string | null>(vapidPublicKey);
  const [resolvedConfigured, setResolvedConfigured] = useState<boolean | null>(pushConfigured);
  const [busyPush, setBusyPush] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);

  useEffect(() => {
    setResolvedVapidKey(vapidPublicKey);
    setResolvedConfigured(pushConfigured);
  }, [vapidPublicKey, pushConfigured]);

  const refreshPushState = useCallback(async () => {
    setCapability(getPushCapability());
    const localSub = await getExistingPushSubscription();
    const localEndpoint = localSub?.endpoint ?? null;
    setDeviceEndpoint(localEndpoint);

    if (!user) {
      setDeviceSubscribed(false);
      setServerSubCount(0);
      return;
    }

    const status = await fetchServerPushStatus(localEndpoint);
    if (status) {
      setResolvedConfigured(status.configured);
      setResolvedVapidKey(status.vapidPublicKey);
      setServerSubCount(status.subscriptionCount);
      setDeviceSubscribed(Boolean(localEndpoint && status.deviceSubscribed));
    } else {
      setDeviceSubscribed(Boolean(localEndpoint && notif.enabled));
    }
  }, [user, notif.enabled]);

  useEffect(() => {
    void refreshPushState();
  }, [refreshPushState]);

  const patchNotifications = useCallback(
    async (patch: Partial<NotificationSettings>) => {
      const merged: NotificationSettings = {
        ...notif,
        ...patch
      };
      await onUpdateSettings({
        ...settings,
        notifications: merged
      });
    },
    [notif, onUpdateSettings, settings]
  );

  const handleToggleWebPush = async () => {
    if (busyPush) return;
    setPushError(null);

    if (!user) {
      onOpenAuth();
      return;
    }

    if (deviceSubscribed && notif.enabled) {
      setBusyPush(true);
      try {
        const res = await unsubscribeDeviceFromWebPush();
        if (!res.ok && res.error) {
          setPushError(res.error);
          return;
        }
        setDeviceSubscribed(false);
        setDeviceEndpoint(null);
        await patchNotifications({ enabled: false });
        onToast?.('Đã tắt thông báo đẩy trên thiết bị này.');
      } finally {
        setBusyPush(false);
      }
      return;
    }

    if (!resolvedConfigured || !resolvedVapidKey) {
      setPushError(
        'Máy chủ chưa cấu hình khóa VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY. Bạn vẫn có thể dùng Lịch nhắc (.ics) bên dưới.'
      );
      return;
    }

    setBusyPush(true);
    try {
      const subRes = await subscribeDeviceToWebPush(resolvedVapidKey, detectedTz);
      setCapability(getPushCapability());
      if (!subRes.ok) {
        setPushError(subRes.error || 'Không thể bật thông báo đẩy.');
        return;
      }
      setDeviceSubscribed(true);
      setDeviceEndpoint(subRes.endpoint ?? null);
      await patchNotifications({
        enabled: true,
        timezone: detectedTz
      });
      onToast?.('Đã bật thông báo đẩy thông minh!');
      void refreshPushState();
    } finally {
      setBusyPush(false);
    }
  };

  const handleSendTest = async () => {
    if (sendingTest) return;
    setPushError(null);
    setSendingTest(true);
    try {
      const res = await sendTestWebPush(deviceEndpoint ?? undefined);
      if (!res.ok) {
        setPushError(res.error || 'Không gửi được thông báo thử.');
        return;
      }
      onToast?.('Đã gửi thông báo thử! Kiểm tra thanh thông báo thiết bị.');
    } finally {
      setSendingTest(false);
    }
  };

  const handleDownloadIcs = () => {
    const ics = generateReminderIcs({
      dailyReminderTime: notif.dailyReminderTime,
      timezone: notif.timezone,
      examDate: settings.examDate,
      appUrl: typeof window !== 'undefined' ? window.location.origin : undefined
    });
    downloadReminderIcs(ics);
    onToast?.('Đã tải file lịch nhắc (.ics) — mở để thêm vào Lịch!');
  };

  const statusPill = (() => {
    if (deviceSubscribed && notif.enabled) {
      return {
        label: 'Đang bật',
        cls: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
      };
    }
    if (capability.needsPwaInstall) {
      return {
        label: 'Cần cài PWA',
        cls: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
      };
    }
    if (capability.permission === 'denied') {
      return {
        label: 'Đã chặn',
        cls: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
      };
    }
    if (!user) {
      return {
        label: 'Cần đăng nhập',
        cls: 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-600'
      };
    }
    if (resolvedConfigured === false) {
      return {
        label: 'Chưa cấu hình VAPID',
        cls: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
      };
    }
    return {
      label: 'Đang tắt',
      cls: 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-600'
    };
  })();

  const toggleRow = (
    id: string,
    title: string,
    desc: string,
    checked: boolean,
    onChange: (next: boolean) => void
  ) => (
    <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-700/60">
      <label htmlFor={id} className="cursor-pointer pr-2 min-w-0">
        <div className="text-sm font-medium">{title}</div>
        <div className="text-xs text-slate-400">{desc}</div>
      </label>
      <div className="relative inline-flex items-center shrink-0">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="sr-only peer"
        />
        <label
          htmlFor={id}
          aria-hidden="true"
          className="w-11 h-6 bg-slate-200 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-500 rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600 cursor-pointer"
        />
      </div>
    </div>
  );

  return (
    <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {deviceSubscribed && notif.enabled ? (
            <BellRing className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
          ) : (
            <Bell className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
          )}
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
            Thông báo & Nhắc học
          </h2>
        </div>
        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${statusPill.cls}`}>
          {statusPill.label}
        </span>
      </div>

      {/* Web Push primary control */}
      <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/60 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
              Thông báo đẩy Web Push (PWA)
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Nhắc đúng giờ ngay cả khi đóng app. <strong>Tự động hủy nhắc</strong> nếu hôm nay bạn đã hoàn thành mục tiêu chuỗi.
            </p>
          </div>
        </div>

        {capability.needsPwaInstall && (
          <div className="p-2.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2 leading-relaxed">
            <Smartphone className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Trên iPhone/iPad, hãy bấm <strong>Chia sẻ → Thêm vào MH chính</strong> rồi mở app từ màn hình chính để bật Web Push.
            </span>
          </div>
        )}

        {pushError && (
          <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[11px] text-rose-700 dark:text-rose-300 font-medium leading-relaxed">
            {pushError}
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            disabled={busyPush || capability.needsPwaInstall}
            onClick={() => void handleToggleWebPush()}
            className={`flex-1 py-2.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-[0.98] disabled:opacity-50 ${
              deviceSubscribed && notif.enabled
                ? 'bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100'
                : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs shadow-indigo-500/20'
            }`}
          >
            {deviceSubscribed && notif.enabled ? (
              <>
                <BellOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{busyPush ? 'Đang tắt...' : 'Tắt Push trên máy này'}</span>
              </>
            ) : !user ? (
              <>
                <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Đăng nhập để bật Push</span>
              </>
            ) : (
              <>
                <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{busyPush ? 'Đang kích hoạt...' : 'Bật thông báo đẩy'}</span>
              </>
            )}
          </button>

          {deviceSubscribed && notif.enabled && (
            <button
              type="button"
              disabled={sendingTest}
              onClick={() => void handleSendTest()}
              className="py-2.5 px-3 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-indigo-600 dark:text-indigo-300 font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-[0.98] disabled:opacity-50 shrink-0"
              title="Gửi thử 1 thông báo về thiết bị này"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{sendingTest ? 'Đang gửi...' : 'Gửi thử'}</span>
            </button>
          )}
        </div>

        {user && serverSubCount > 0 && (
          <div className="text-[11px] text-slate-400 flex items-center justify-between gap-2">
            <span>Đang kích hoạt trên {serverSubCount} thiết bị</span>
            <span className="inline-flex items-center gap-1">
              <Globe className="w-3 h-3" aria-hidden="true" />
              {notif.timezone}
            </span>
          </div>
        )}
      </div>

      {/* Daily Reminder Time Picker */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={`${idPrefix}-reminder-time`} className="flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <div>
              <div className="text-sm font-medium">Giờ nhắc hằng ngày</div>
              <div className="text-xs text-slate-400">Tự động nhận múi giờ {notif.timezone}</div>
            </div>
          </label>
          <input
            id={`${idPrefix}-reminder-time`}
            type="time"
            value={notif.dailyReminderTime}
            onChange={(e) => {
              if (e.target.value) {
                void patchNotifications({
                  dailyReminderTime: e.target.value,
                  timezone: detectedTz
                });
              }
            }}
            className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500 shrink-0"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {REMINDER_TIME_PRESETS.map((preset) => {
            const active = notif.dailyReminderTime === preset.value;
            return (
              <button
                key={preset.value}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  void patchNotifications({
                    dailyReminderTime: preset.value,
                    timezone: detectedTz
                  })
                }
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                  active
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Smart Study-Hour Recommendation Banner */}
        {habitInsight.hasEnoughData &&
        habitInsight.recommendedReminderTime &&
        habitInsight.peakHabitTime ? (
          <div className="p-2.5 rounded-2xl bg-indigo-50/75 dark:bg-indigo-950/35 border border-indigo-200/70 dark:border-indigo-800/50 flex items-center justify-between gap-2.5">
            <div className="flex items-start gap-2 min-w-0">
              <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 mt-0.5 shrink-0" aria-hidden="true" />
              <div className="min-w-0 space-y-0.5">
                <div className="text-[11px] font-bold text-indigo-950 dark:text-indigo-100 leading-snug">
                  Thói quen {habitInsight.windowDaysUsed} ngày qua: hay học lúc ~{habitInsight.peakHabitTime}
                </div>
                <div className="text-[11px] text-indigo-900/75 dark:text-indigo-200/75 leading-relaxed">
                  {habitInsight.bestRetentionWindow
                    ? `Nhớ tốt nhất khung ${habitInsight.bestRetentionWindow.label} (${habitInsight.bestRetentionWindow.retentionPct}%).`
                    : `Gợi ý nhắc trước 15 phút (${habitInsight.recommendedReminderTime}) để dễ vào nhịp.`}
                </div>
              </div>
            </div>
            {notif.dailyReminderTime !== habitInsight.recommendedReminderTime ? (
              <button
                type="button"
                onClick={() => {
                  void patchNotifications({
                    dailyReminderTime: habitInsight.recommendedReminderTime!,
                    timezone: detectedTz
                  });
                  onToast?.(`Đã đổi giờ nhắc sang ${habitInsight.recommendedReminderTime}!`);
                }}
                className="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shrink-0 transition active:scale-95"
              >
                Áp dụng {habitInsight.recommendedReminderTime}
              </button>
            ) : (
              <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 shrink-0">
                ✓ Đã khớp
              </span>
            )}
          </div>
        ) : (
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <Sparkles className="w-3 h-3 text-indigo-400 shrink-0" aria-hidden="true" />
            <span>
              {habitInsight.remainingReviewsNeeded > 0
                ? `Ôn thêm ${habitInsight.remainingReviewsNeeded} lượt để Kiwi tự gợi ý giờ nhắc theo thói quen.`
                : `Học thêm ${habitInsight.remainingDaysNeeded} ngày nữa để mở khóa gợi ý giờ nhắc thông minh.`}
            </span>
          </div>
        )}
      </div>

      {/* Granular notification toggles */}
      <div className="space-y-2.5">
        {toggleRow(
          `${idPrefix}-streak-rescue`,
          'Nhắc cứu chuỗi gấp 🔥',
          'Nhắc thêm buổi tối nếu sắp hết ngày mà chưa đủ lượt nhớ',
          notif.streakRescueEnabled,
          (checked) => void patchNotifications({ streakRescueEnabled: checked })
        )}

        {toggleRow(
          `${idPrefix}-exam-load`,
          'Cảnh báo ngày thi & tải ôn cao',
          'Báo mốc 21 ngày nước rút, tuần cuối trước thi & ngày > 40 thẻ',
          notif.examAndLoadAlerts,
          (checked) => void patchNotifications({ examAndLoadAlerts: checked })
        )}

        {toggleRow(
          `${idPrefix}-leech-alerts`,
          'Nhắc giải cứu từ khó (Leech)',
          'Gợi ý phiên ôn nhanh khi có thẻ hay quên lặp lại',
          notif.leechAlerts,
          (checked) => void patchNotifications({ leechAlerts: checked })
        )}

        {toggleRow(
          `${idPrefix}-weekly-recap`,
          'Tổng kết tuần (In-App & Push) 📊',
          'Tóm tắt lượt ôn, tỷ lệ nhớ & dự báo tải tuần mới',
          notif.weeklyRecapEnabled ?? true,
          (checked) => void patchNotifications({ weeklyRecapEnabled: checked })
        )}

        {(notif.weeklyRecapEnabled ?? true) && (
          <div className="flex items-center justify-between gap-2 pl-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Lịch gửi Push tổng kết
            </span>
            <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-900/70 p-0.5 shrink-0">
              {(
                [
                  { value: 'sun', label: 'CN 20:00' },
                  { value: 'mon', label: 'T2 08:00' }
                ] as const
              ).map((opt) => {
                const active = (notif.weeklyDigestDay ?? 'sun') === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void patchNotifications({ weeklyDigestDay: opt.value })}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                      active
                        ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {toggleRow(
          `${idPrefix}-app-badge`,
          'Hiện số thẻ trên icon App',
          capability.badgingSupported
            ? 'Hiển thị số thẻ đến hạn trên biểu tượng KiwiVocab'
            : 'Chỉ hiển thị trên trình duyệt/PWA có hỗ trợ App Badge',
          notif.appBadgeEnabled,
          (checked) => void patchNotifications({ appBadgeEnabled: checked })
        )}
      </div>

      {/* Advanced Personalization: Quiet Hours & Smart Auto-Adjust */}
      <details className="kiwi-disclosure rounded-2xl bg-slate-50/80 dark:bg-slate-900/45 border border-slate-200/70 dark:border-slate-700/60 overflow-hidden">
        <summary className="px-3 py-2.5 flex items-center justify-between gap-2 select-none cursor-pointer">
          <span className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
            <Moon className="w-3.5 h-3.5 text-indigo-500 shrink-0" aria-hidden="true" />
            <span>Tùy chỉnh nâng cao (Giờ yên tĩnh & Tự thích ứng)</span>
          </span>
          <ChevronDown className="disclosure-chevron w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
        </summary>

        <div className="px-3 pb-3 space-y-2.5">
          {toggleRow(
            `${idPrefix}-smart-auto`,
            'Tự điều chỉnh giờ nhắc theo thói quen',
            'Tự động cập nhật giờ nhắc khi thói quen 14 ngày ổn định (độ tin cậy cao)',
            Boolean(notif.smartReminderAuto),
            (checked) => void patchNotifications({ smartReminderAuto: checked })
          )}

          {toggleRow(
            `${idPrefix}-quiet-hours`,
            'Giờ yên tĩnh (Quiet Hours)',
            'Không gửi Web Push trong khung giờ nghỉ ngơi',
            notif.quietHoursEnabled ?? true,
            (checked) => void patchNotifications({ quietHoursEnabled: checked })
          )}

          {(notif.quietHoursEnabled ?? true) && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Bắt đầu yên tĩnh
                </span>
                <input
                  type="time"
                  value={notif.quietHoursStart ?? '23:00'}
                  onChange={(e) => {
                    if (e.target.value) {
                      void patchNotifications({ quietHoursStart: e.target.value });
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Kết thúc yên tĩnh
                </span>
                <input
                  type="time"
                  value={notif.quietHoursEnd ?? '07:00'}
                  onChange={(e) => {
                    if (e.target.value) {
                      void patchNotifications({ quietHoursEnd: e.target.value });
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>
            </div>
          )}
        </div>
      </details>

      {/* Offline Calendar Fallback (.ics) */}
      <div className="pt-2.5 border-t border-slate-100 dark:border-slate-700/60 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
            Lịch nhắc ngoại tuyến (.ics)
          </div>
          <div className="text-[11px] text-slate-400">
            Không cần đăng nhập — thêm vào Apple / Google Calendar
          </div>
        </div>
        <button
          type="button"
          onClick={handleDownloadIcs}
          className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/80 dark:hover:bg-slate-700 text-indigo-600 dark:text-indigo-300 text-xs font-bold inline-flex items-center gap-1.5 transition active:scale-95 shrink-0"
        >
          <CalendarPlus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Tải .ics</span>
        </button>
      </div>
    </div>
  );
}
