import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  ChevronDown,
  Cloud,
  CloudOff,
  Download,
  LogOut,
  RefreshCw,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Upload
} from 'lucide-react';
import { formatCacheBytes, type AudioCacheStats } from '../domain/audioCache';
import { DEFAULT_DAY_ROLLOVER_HOUR } from '../domain/date';
import { getDeckLimits } from '../domain/deckHelpers';
import { NEW_CARD_LIMIT_STEPS } from '../domain/examPlanner';
import { sanitizeUserTargetBand } from '../domain/stats';
import { DEFAULT_DESIRED_RETENTION, DEFAULT_MAX_INTERVAL_DAYS } from '../domain/sm2';
import { clearAudioCache, getAudioCacheStats } from '../domain/tts';
import type {
  AudioSourcePreference,
  BuiltInDeckId,
  CustomDeck,
  MigrationMetaRecord,
  NewCardOrder,
  ReviewLog,
  ReviewOrder,
  UserSettings,
  UserTargetBand
} from '../types/vocab';
import { NotificationSettingsCard } from './NotificationSettingsCard';

interface SettingsViewProps {
  customDecks: CustomDeck[];
  reviewLogs: ReviewLog[];
  settings: UserSettings;
  isPersisted: boolean;
  migrationMeta: MigrationMetaRecord | null;
  user: { id: string; email: string; name: string; image?: string | null } | null;
  lastSyncedAt: number | null;
  isSyncing: boolean;
  syncError: string | null;
  cloudConfigured: boolean | null;
  pushConfigured: boolean | null;
  vapidPublicKey: string | null;
  onUpdateSettings: (next: UserSettings) => Promise<void>;
  onUpdateCustomDeck: (input: {
    id: string;
    name: string;
    dailyNewLimit: number;
    dailyReviewLimit: number;
  }) => Promise<unknown>;
  onOpenDeckManager: () => void;
  onExportBackup: () => Promise<void>;
  onImportFile: (file: File) => void;
  onOpenAuth: () => void;
  onSyncNow: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onToast?: (msg: string) => void;
}

function formatSyncTime(ts: number | null): string {
  if (!ts) return 'Chưa đồng bộ';
  try {
    return new Date(ts).toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit'
    });
  } catch {
    return new Date(ts).toISOString();
  }
}

export function SettingsView({
  customDecks,
  reviewLogs,
  settings,
  isPersisted,
  migrationMeta,
  user,
  lastSyncedAt,
  isSyncing,
  syncError,
  cloudConfigured,
  pushConfigured,
  vapidPublicKey,
  onUpdateSettings,
  onUpdateCustomDeck,
  onOpenDeckManager,
  onExportBackup,
  onImportFile,
  onOpenAuth,
  onSyncNow,
  onSignOut,
  onToast
}: SettingsViewProps) {
  const idPrefix = useId();
  const rolloverHour = settings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;

  const g11Limits = getDeckLimits(settings, 'grade11');
  const oxLimits = getDeckLimits(settings, 'oxford3000');
  const ieltsLimits = getDeckLimits(settings, 'ielts4to6');
  const ielts65Limits = getDeckLimits(settings, 'ielts6to65');
  const targetBand: UserTargetBand = sanitizeUserTargetBand(settings.targetBand);

  const updateDeckLimit = (
    deck: BuiltInDeckId,
    patch: Partial<{ dailyNewLimit: number; dailyReviewLimit: number }>
  ) => {
    const current = getDeckLimits(settings, deck);
    void onUpdateSettings({
      ...settings,
      deckLimits: {
        ...(settings.deckLimits || {}),
        [deck]: { ...current, ...patch }
      }
    });
  };

  const [avatarFailed, setAvatarFailed] = useState(false);
  const [audioCacheStats, setAudioCacheStats] = useState<AudioCacheStats | null>(null);
  const [clearingAudioCache, setClearingAudioCache] = useState(false);

  const isStandalonePwa = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const matchStandalone =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches;
    const iosStandalone = (window.navigator as { standalone?: boolean }).standalone === true;
    return matchStandalone || iosStandalone;
  }, []);

  const refreshAudioCacheStats = useCallback(async () => {
    try {
      const next = await getAudioCacheStats();
      setAudioCacheStats(next);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.image]);

  useEffect(() => {
    void refreshAudioCacheStats();
  }, [refreshAudioCacheStats]);

  const handleClearAudioCache = async () => {
    if (clearingAudioCache) return;
    setClearingAudioCache(true);
    try {
      await clearAudioCache();
      await refreshAudioCacheStats();
      onToast?.('Đã xóa bộ nhớ đệm phát âm!');
    } finally {
      setClearingAudioCache(false);
    }
  };

  const segmentedBtn = (active: boolean) =>
    `px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
      active
        ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
        : 'text-slate-500 dark:text-slate-400'
    }`;

  return (
    <section className="flex-1 overflow-y-auto p-4 space-y-4 pb-8">
      {/* 1. Cloud Account & Sync */}
      <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {user ? (
              <Cloud className="w-4 h-4 text-sky-500" aria-hidden="true" />
            ) : (
              <CloudOff className="w-4 h-4 text-slate-400" aria-hidden="true" />
            )}
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
              Tài khoản & Đồng bộ Cloud
            </h2>
          </div>
          {cloudConfigured === false && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
              Chưa bật Cloud
            </span>
          )}
        </div>

        {user ? (
          <div className="space-y-3">
            <div className="p-3 rounded-2xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800/50 text-xs flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-indigo-600 text-white font-extrabold text-sm flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                {user.image && !avatarFailed ? (
                  <img
                    src={user.image}
                    alt={user.name || user.email}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  (user.name || user.email).charAt(0).toUpperCase()
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="font-bold text-slate-900 dark:text-white truncate">{user.name}</div>
                <div className="text-slate-600 dark:text-slate-300 truncate">{user.email}</div>
                <div className="text-slate-500 dark:text-slate-400">
                  Đồng bộ gần nhất:{' '}
                  <strong className="text-slate-700 dark:text-slate-200">
                    {formatSyncTime(lastSyncedAt)}
                  </strong>
                </div>
                {syncError && (
                  <div className="text-rose-600 dark:text-rose-400 font-medium pt-0.5">{syncError}</div>
                )}
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={isSyncing}
                onClick={onSyncNow}
                className="flex-1 py-2.5 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{isSyncing ? 'Đang đồng bộ...' : 'Đồng bộ ngay'}</span>
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="py-2.5 px-3.5 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200 font-semibold text-xs flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Đăng xuất</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Đăng xuất không xóa dữ liệu đang lưu trên thiết bị này.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Không bắt buộc đăng nhập để học. Khi đăng nhập, toàn bộ <strong>chuỗi ngày</strong>, tiến trình ôn tập và từ tự thêm sẽ <strong>tự động đồng bộ giữa các thiết bị</strong>.
            </p>
            <button
              type="button"
              onClick={onOpenAuth}
              className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
            >
              <Cloud className="w-4 h-4" aria-hidden="true" />
              <span>Đăng nhập / Tạo tài khoản đồng bộ</span>
            </button>
          </div>
        )}
      </div>

      {/* 1b. Notifications & Smart Reminders */}
      <NotificationSettingsCard
        settings={settings}
        reviewLogs={reviewLogs}
        user={user}
        pushConfigured={pushConfigured}
        vapidPublicKey={vapidPublicKey}
        onUpdateSettings={onUpdateSettings}
        onOpenAuth={onOpenAuth}
        onToast={onToast}
      />

      {/* 2. Everyday Preferences */}
      <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3.5">
        <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">Cài đặt chung</h2>

        {/* Theme */}
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-medium">Giao diện</div>
            <div className="text-xs text-slate-400">Sáng, Tối hoặc theo thiết bị</div>
          </div>
          <div role="group" aria-label="Giao diện" className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-900/80 p-1 shrink-0">
            {(
              [
                ['system', 'Tự động'],
                ['light', 'Sáng'],
                ['dark', 'Tối']
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={settings.theme === val}
                onClick={() => onUpdateSettings({ ...settings, theme: val })}
                className={segmentedBtn(settings.theme === val)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Accent */}
        <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-700/60">
          <div>
            <div className="text-sm font-medium">Giọng phát âm</div>
            <div className="text-xs text-slate-400">Ưu tiên giọng đọc tiếng Anh</div>
          </div>
          <div role="group" aria-label="Giọng phát âm" className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-900/80 p-1 shrink-0">
            {(
              [
                ['en-US', '🇺🇸 Mỹ'],
                ['en-GB', '🇬🇧 Anh']
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={settings.accent === val}
                onClick={() => onUpdateSettings({ ...settings, accent: val })}
                className={segmentedBtn(settings.accent === val)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Audio Source */}
        <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-700/60">
          <div className="min-w-0">
            <div className="text-sm font-medium">Nguồn phát âm</div>
            <div className="text-xs text-slate-400">Tự chuyển offline khi mất mạng</div>
          </div>
          <div role="group" aria-label="Nguồn phát âm" className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-900/80 p-1 shrink-0">
            {(
              [
                ['online_first', 'Tự nhiên'],
                ['offline_only', 'Giọng máy']
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={(settings.audioSource ?? 'online_first') === val}
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    audioSource: val as AudioSourcePreference
                  })
                }
                className={segmentedBtn((settings.audioSource ?? 'online_first') === val)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Target IELTS Band */}
        <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-700/60">
          <div className="min-w-0">
            <div className="text-sm font-medium">Mục tiêu Band IELTS</div>
            <div className="text-xs text-slate-400">
              Bật 6.5 để mở thêm nấc từ học thuật P3/P4 trên tiến độ
            </div>
          </div>
          <div role="group" aria-label="Mục tiêu Band IELTS" className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-900/80 p-1 shrink-0">
            {(
              [
                ['6.0', '🎯 6.0'],
                ['6.5', '🚀 6.5']
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={targetBand === val}
                onClick={() => onUpdateSettings({ ...settings, targetBand: val })}
                className={segmentedBtn(targetBand === val)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Auto-play toggle */}
        <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-700/60">
          <label htmlFor={`${idPrefix}-autoplay`} className="cursor-pointer pr-2">
            <div className="text-sm font-medium">Tự động phát âm khi mở thẻ</div>
            <div className="text-xs text-slate-400">Đọc ngay từ tiếng Anh ở mặt trước</div>
          </label>
          <div className="relative inline-flex items-center shrink-0">
            <input
              id={`${idPrefix}-autoplay`}
              name="autoPlay"
              type="checkbox"
              checked={settings.autoPlay}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  autoPlay: e.target.checked
                })
              }
              className="sr-only peer"
            />
            <label
              htmlFor={`${idPrefix}-autoplay`}
              aria-hidden="true"
              className="w-11 h-6 bg-slate-200 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-500 rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600 cursor-pointer"
            />
          </div>
        </div>
      </div>

      {/* 3. Daily Limits per Deck */}
      <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3">
        <div>
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
            Hạn mức học mỗi ngày
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Số từ mới và thẻ ôn tối đa mỗi ngày cho từng bộ từ
          </p>
        </div>

        <div className="space-y-2.5">
          {[
            { id: 'ielts4to6' as const, label: '🎯 IELTS 4.0 → 6.0', limits: ieltsLimits },
            { id: 'ielts6to65' as const, label: '🚀 IELTS 6.0 → 6.5', limits: ielts65Limits },
            { id: 'grade11' as const, label: '📘 Tiếng Anh 11', limits: g11Limits },
            { id: 'oxford3000' as const, label: '🌍 Oxford 3000', limits: oxLimits }
          ].map((deck) => (
            <div key={deck.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                {deck.label}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <select
                  id={`${idPrefix}-${deck.id}-new`}
                  name={`${deck.id}_new_limit`}
                  aria-label={`Số từ mới mỗi ngày cho ${deck.label}`}
                  value={String(deck.limits.dailyNewLimit)}
                  onChange={(e) =>
                    updateDeckLimit(deck.id, { dailyNewLimit: Number(e.target.value) })
                  }
                  className="px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 font-semibold outline-none"
                >
                  {NEW_CARD_LIMIT_STEPS.map((n) => (
                    <option key={n} value={String(n)}>
                      {n} mới
                    </option>
                  ))}
                </select>
                <select
                  id={`${idPrefix}-${deck.id}-rev`}
                  name={`${deck.id}_review_limit`}
                  aria-label={`Số thẻ ôn mỗi ngày cho ${deck.label}`}
                  value={String(deck.limits.dailyReviewLimit)}
                  onChange={(e) =>
                    updateDeckLimit(deck.id, { dailyReviewLimit: Number(e.target.value) })
                  }
                  className="px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 font-semibold outline-none"
                >
                  <option value="50">50 ôn</option>
                  <option value="100">100 ôn</option>
                  <option value="200">200 ôn</option>
                  <option value="999">∞ ôn</option>
                </select>
              </div>
            </div>
          ))}

          {customDecks.map((deck) => (
            <div key={deck.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                {deck.icon} {deck.name}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <select
                  id={`${idPrefix}-${deck.id}-new`}
                  name={`${deck.id}_new_limit`}
                  aria-label={`Số từ mới mỗi ngày cho ${deck.name}`}
                  value={String(deck.dailyNewLimit)}
                  onChange={(e) =>
                    void onUpdateCustomDeck({
                      id: deck.id,
                      name: deck.name,
                      dailyNewLimit: Number(e.target.value),
                      dailyReviewLimit: deck.dailyReviewLimit
                    })
                  }
                  className="px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 font-semibold outline-none"
                >
                  <option value="5">5 mới</option>
                  <option value="10">10 mới</option>
                  <option value="15">15 mới</option>
                  <option value="25">25 mới</option>
                  <option value="50">50 mới</option>
                </select>
                <select
                  id={`${idPrefix}-${deck.id}-rev`}
                  name={`${deck.id}_review_limit`}
                  aria-label={`Số thẻ ôn mỗi ngày cho ${deck.name}`}
                  value={String(deck.dailyReviewLimit)}
                  onChange={(e) =>
                    void onUpdateCustomDeck({
                      id: deck.id,
                      name: deck.name,
                      dailyNewLimit: deck.dailyNewLimit,
                      dailyReviewLimit: Number(e.target.value)
                    })
                  }
                  className="px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 font-semibold outline-none"
                >
                  <option value="50">50 ôn</option>
                  <option value="100">100 ôn</option>
                  <option value="200">200 ôn</option>
                  <option value="999">∞ ôn</option>
                </select>
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={onOpenDeckManager}
          className="w-full py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/70 text-xs font-bold text-indigo-600 dark:text-indigo-400 transition active:scale-[0.99]"
        >
          + Quản lý / Tạo bộ từ tùy chỉnh ({customDecks.length})
        </button>
      </div>

      {/* 4. Advanced Settings (Progressive Disclosure via native <details>) */}
      <details className="kiwi-disclosure bg-white dark:bg-slate-800/90 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 shadow-sm overflow-hidden">
        <summary className="px-4 py-3.5 flex items-center justify-between gap-2 select-none">
          <span className="flex items-center gap-2 min-w-0">
            <SlidersHorizontal className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
            <span className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
              Cài đặt nâng cao (Lịch ôn & Bộ nhớ)
            </span>
          </span>
          <ChevronDown className="disclosure-chevron w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
        </summary>

        <div className="px-4 pb-4 pt-1 space-y-3 border-t border-slate-100 dark:border-slate-700/60">
          <div className="flex items-center justify-between gap-2 pt-2">
            <label htmlFor={`${idPrefix}-spelling`} className="pr-2">
              <div className="text-sm font-medium">Chấm chính tả US / UK</div>
              <div className="text-xs text-slate-400">Khi làm bài Nghe & Điền từ</div>
            </label>
            <select
              id={`${idPrefix}-spelling`}
              name="spellingTolerance"
              value={settings.spellingTolerance ?? 'us_uk'}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  spellingTolerance: e.target.value === 'strict' ? 'strict' : 'us_uk'
                })
              }
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none shrink-0"
            >
              <option value="us_uk">Linh hoạt US & UK</option>
              <option value="strict">Chính xác tuyệt đối</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/60">
            <label htmlFor={`${idPrefix}-rollover`} className="pr-2">
              <div className="text-sm font-medium">Giờ sang ngày học mới</div>
              <div className="text-xs text-slate-400">Mặc định 04:00 sáng</div>
            </label>
            <select
              id={`${idPrefix}-rollover`}
              name="dayRolloverHour"
              value={String(rolloverHour)}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  dayRolloverHour: Number(e.target.value)
                })
              }
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none shrink-0"
            >
              <option value="0">00:00</option>
              <option value="3">03:00</option>
              <option value="4">04:00</option>
              <option value="5">05:00</option>
              <option value="6">06:00</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/60">
            <label htmlFor={`${idPrefix}-new-order`} className="pr-2">
              <div className="text-sm font-medium">Thứ tự học mới / ôn cũ</div>
              <div className="text-xs text-slate-400">Cách sắp xếp thẻ trong phiên</div>
            </label>
            <select
              id={`${idPrefix}-new-order`}
              name="newCardOrder"
              value={settings.newCardOrder ?? 'reviews_first'}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  newCardOrder: e.target.value as NewCardOrder
                })
              }
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none shrink-0"
            >
              <option value="reviews_first">Ôn trước, mới sau</option>
              <option value="mix">Xen kẽ</option>
              <option value="new_first">Mới trước, ôn sau</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/60">
            <label htmlFor={`${idPrefix}-review-order`} className="pr-2">
              <div className="text-sm font-medium">Ưu tiên thẻ ôn tập</div>
              <div className="text-xs text-slate-400">Thứ tự các thẻ đến hạn</div>
            </label>
            <select
              id={`${idPrefix}-review-order`}
              name="reviewOrder"
              value={settings.reviewOrder ?? 'due_asc'}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  reviewOrder: e.target.value as ReviewOrder
                })
              }
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none shrink-0"
            >
              <option value="due_asc">Quá hạn lâu trước</option>
              <option value="interval_asc">Khoảng ngắn trước</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/60">
            <label htmlFor={`${idPrefix}-retention`} className="pr-2">
              <div className="text-sm font-medium">Mục tiêu tỷ lệ nhớ (FSRS)</div>
              <div className="text-xs text-slate-400">Cao hơn = ôn dày hơn, nhớ chắc hơn</div>
            </label>
            <select
              id={`${idPrefix}-retention`}
              name="desiredRetention"
              value={String(settings.desiredRetention ?? DEFAULT_DESIRED_RETENTION)}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  desiredRetention: Number(e.target.value)
                })
              }
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none shrink-0"
            >
              <option value="0.85">85% (Nhẹ)</option>
              <option value="0.9">90% (Chuẩn)</option>
              <option value="0.95">95% (Rất chắc)</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/60">
            <label htmlFor={`${idPrefix}-max-interval`} className="pr-2">
              <div className="text-sm font-medium">Khoảng ôn tối đa</div>
              <div className="text-xs text-slate-400">Trần khoảng cách giữa 2 lần ôn</div>
            </label>
            <select
              id={`${idPrefix}-max-interval`}
              name="maxIntervalDays"
              value={String(settings.maxIntervalDays ?? DEFAULT_MAX_INTERVAL_DAYS)}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  maxIntervalDays: Number(e.target.value)
                })
              }
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none shrink-0"
            >
              <option value="180">6 tháng</option>
              <option value="365">1 năm</option>
              <option value="730">2 năm</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/60">
            <div className="min-w-0">
              <div className="text-sm font-medium">Bộ nhớ đệm phát âm</div>
              <div className="text-xs text-slate-400">
                {audioCacheStats && (audioCacheStats.entryCount > 0 || audioCacheStats.metadataCount > 0)
                  ? `Đã lưu ${audioCacheStats.entryCount} file • ${formatCacheBytes(audioCacheStats.totalBytes)} / ${formatCacheBytes(audioCacheStats.maxBytes)}`
                  : 'Chưa lưu file audio nào trên máy'}
              </div>
            </div>
            <button
              type="button"
              disabled={
                clearingAudioCache ||
                !audioCacheStats ||
                (audioCacheStats.entryCount === 0 && audioCacheStats.metadataCount === 0)
              }
              onClick={() => void handleClearAudioCache()}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 dark:bg-slate-700/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition active:scale-95 shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{clearingAudioCache ? 'Đang xóa...' : 'Xóa cache'}</span>
            </button>
          </div>

          {/* Storage health footer */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-700/60 space-y-1 text-[11px] text-slate-400">
            <div className="flex items-center justify-between gap-2">
              <span>Lưu trữ ngoại tuyến:</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                {isPersisted ? 'Đã khóa bền vững' : 'Tự động lưu trên máy'}
              </span>
            </div>
            {migrationMeta && migrationMeta.source !== 'fresh' && (
              <div>
                Đã chuyển dữ liệu cũ: {migrationMeta.migratedProgressCount} thẻ đang học,{' '}
                {migrationMeta.migratedCustomCount} từ tự thêm.
              </div>
            )}
          </div>
        </div>
      </details>

      {/* 5. Backup & Restore */}
      <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3">
        <div>
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
            Sao lưu & Khôi phục
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
            Dữ liệu tự động lưu sau mỗi thẻ. Hỗ trợ mọi file sao lưu từ các phiên bản trước.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onExportBackup}
            className="py-3 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm shadow-indigo-500/20 transition active:scale-[0.98]"
          >
            <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Xuất bản sao lưu</span>
          </button>

          <label
            htmlFor={`${idPrefix}-import-file`}
            className="py-3 px-3 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/80 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition active:scale-[0.98]"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Khôi phục file</span>
            <input
              id={`${idPrefix}-import-file`}
              name="backupFile"
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportFile(file);
                e.target.value = '';
              }}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* 6. PWA Install Guide (hidden when already installed in standalone mode) */}
      {!isStandalonePwa && (
        <details className="kiwi-disclosure bg-gradient-to-br from-indigo-50/90 to-violet-50/80 dark:from-indigo-950/35 dark:to-violet-950/25 rounded-3xl border border-indigo-200/70 dark:border-indigo-800/50 overflow-hidden">
          <summary className="px-4 py-3.5 flex items-center justify-between gap-2 select-none">
            <span className="flex items-center gap-2 min-w-0">
              <Smartphone className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
              <span className="text-sm font-bold text-indigo-950 dark:text-indigo-200 truncate">
                Cài ra màn hình chính như App
              </span>
            </span>
            <ChevronDown className="disclosure-chevron w-4 h-4 text-indigo-500 shrink-0" aria-hidden="true" />
          </summary>
          <div className="px-4 pb-4 text-xs text-indigo-900/80 dark:text-indigo-200/80 space-y-2 leading-relaxed">
            <p>
              <strong>iPhone (Safari):</strong> Bấm <strong>Chia sẻ (Share)</strong> ở thanh dưới cùng → chọn <strong>Thêm vào MH chính</strong>.
            </p>
            <p>
              <strong>Android (Chrome):</strong> Bấm biểu tượng <strong>3 chấm (⋮)</strong> ở góc trên phải → chọn <strong>Cài đặt ứng dụng</strong>.
            </p>
            <p className="text-[11px] opacity-80">
              Mở từ màn hình chính giúp toàn màn hình không vướng thanh địa chỉ và bảo vệ dữ liệu offline tốt hơn.
            </p>
          </div>
        </details>
      )}
    </section>
  );
}
