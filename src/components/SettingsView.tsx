import { useCallback, useEffect, useMemo, useState } from 'react';
import { Cloud, CloudOff, Download, LogOut, RefreshCw, Trash2, Upload } from 'lucide-react';
import { formatCacheBytes, type AudioCacheStats } from '../domain/audioCache';
import { DEFAULT_DAY_ROLLOVER_HOUR } from '../domain/date';
import { computeDeckDueCounts, getDeckLimits } from '../domain/deckHelpers';
import {
  computeWorkloadForecast,
  formatIsoDateVi,
  NEW_CARD_LIMIT_STEPS
} from '../domain/examPlanner';
import {
  DEFAULT_DESIRED_RETENTION,
  DEFAULT_MAX_INTERVAL_DAYS,
  MATURE_INTERVAL_DAYS
} from '../domain/sm2';
import { SHIELD_FORGE_DAYS, type StreakEvaluation } from '../domain/streak';
import { clearAudioCache, getAudioCacheStats } from '../domain/tts';
import { ExamPlannerCard } from './ExamPlannerCard';
import { ReadinessDashboard } from './ReadinessDashboard';
import type {
  AudioSourcePreference,
  BuiltInDeckId,
  CustomDeck,
  DeckId,
  EffectiveCard,
  MigrationMetaRecord,
  NewCardOrder,
  ReviewLog,
  ReviewOrder,
  UserSettings
} from '../types/vocab';

interface SettingsViewProps {
  cards: EffectiveCard[];
  customDecks: CustomDeck[];
  reviewLogs: ReviewLog[];
  streakEval: StreakEvaluation;
  settings: UserSettings;
  isPersisted: boolean;
  migrationMeta: MigrationMetaRecord | null;
  user: { id: string; email: string; name: string; image?: string | null } | null;
  lastSyncedAt: number | null;
  isSyncing: boolean;
  syncError: string | null;
  cloudConfigured: boolean | null;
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
  onOpenStreak: () => void;
  onSyncNow: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onJumpToTier: (deckId: BuiltInDeckId, unitFilter: string) => void;
  onPracticeMistakes: (cardIds: string[]) => void;
  onPracticeLeeches: (cardIds: string[], label: string) => void;
  onToggleSuspend: (card: EffectiveCard) => Promise<void>;
  onSaveMistakesToDeck: (cards: EffectiveCard[], targetDeckId?: DeckId) => Promise<void>;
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
  cards,
  customDecks,
  reviewLogs,
  streakEval,
  settings,
  isPersisted,
  migrationMeta,
  user,
  lastSyncedAt,
  isSyncing,
  syncError,
  cloudConfigured,
  onUpdateSettings,
  onUpdateCustomDeck,
  onOpenDeckManager,
  onExportBackup,
  onImportFile,
  onOpenAuth,
  onOpenStreak,
  onSyncNow,
  onSignOut,
  onJumpToTier,
  onPracticeMistakes,
  onPracticeLeeches,
  onToggleSuspend,
  onSaveMistakesToDeck,
  onToast
}: SettingsViewProps) {
  const [forecastWindow, setForecastWindow] = useState<7 | 14>(14);
  const [selectedForecastDate, setSelectedForecastDate] = useState<string | null>(null);

  const now = Date.now();
  const rolloverHour = settings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const deckCounts = computeDeckDueCounts(cards, now, rolloverHour);
  const total = cards.length;
  const mastered = cards.filter((c) => !c.isNew && c.interval >= MATURE_INTERVAL_DAYS).length;
  const due = deckCounts.dueTotal;

  const workload = useMemo(
    () =>
      computeWorkloadForecast(cards, {
        days: forecastWindow,
        now,
        rolloverHour,
        examDate: settings.examDate
      }),
    [cards, forecastWindow, now, rolloverHour, settings.examDate]
  );
  const maxForecast = Math.max(1, ...workload.days.map((d) => d.count));
  const selectedForecastDay = useMemo(
    () =>
      workload.days.find((d) => d.dateStr === selectedForecastDate) ??
      workload.days[0] ??
      null,
    [workload.days, selectedForecastDate]
  );

  const g11Limits = getDeckLimits(settings, 'grade11');
  const oxLimits = getDeckLimits(settings, 'oxford3000');
  const ieltsLimits = getDeckLimits(settings, 'ielts4to6');

  const updateDeckLimit = (
    deck: 'grade11' | 'oxford3000' | 'ielts4to6',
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

  return (
    <section className="flex-1 overflow-y-auto p-4 space-y-4 pb-8">
      {/* Cloud Account & Sync Card */}
      <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {user ? (
              <Cloud className="w-4 h-4 text-sky-500" />
            ) : (
              <CloudOff className="w-4 h-4 text-slate-400" />
            )}
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
              Tài khoản & Đồng bộ Cloud (Neon)
            </h2>
          </div>
          {cloudConfigured === false && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
              Chưa cấu hình DB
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
                  Lần đồng bộ gần nhất: <strong className="text-slate-700 dark:text-slate-200">{formatSyncTime(lastSyncedAt)}</strong>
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
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{isSyncing ? 'Đang đồng bộ...' : 'Đồng bộ ngay'}</span>
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="py-2.5 px-3.5 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200 font-semibold text-xs flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
              >
                <LogOut className="w-3.5 h-3.5" />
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
              Không bắt buộc đăng nhập để học. Khi đăng nhập, toàn bộ <strong>chuỗi ngày (streak)</strong>, tiến trình ôn tập và từ tự thêm trên máy này sẽ được <strong>tự động sao lưu & gộp lên Cloud</strong>.
            </p>
            <button
              type="button"
              onClick={onOpenAuth}
              className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
            >
              <Cloud className="w-4 h-4" />
              <span>Đăng nhập / Tạo tài khoản đồng bộ</span>
            </button>
          </div>
        )}
      </div>

      {/* Stats Overview */}
      <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm">
        <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-3">
          Thống kê học tập cá nhân
        </h2>
        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-100 dark:border-slate-800">
            <div className="text-2xl font-extrabold text-slate-900 dark:text-white">{total}</div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
              Tổng số từ
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/40">
            <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
              {mastered}
            </div>
            <div className="text-[11px] font-medium text-emerald-700/80 dark:text-emerald-300/80 mt-0.5">
              Đã thuộc (≥{MATURE_INTERVAL_DAYS}d)
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/40">
            <div className="text-2xl font-extrabold text-indigo-600 dark:text-indigo-400">{due}</div>
            <div className="text-[11px] font-medium text-indigo-700/80 dark:text-indigo-300/80 mt-0.5">
              Đến hạn ôn
            </div>
          </div>
        </div>

        {/* Hardcore Streak Summary */}
        <button
          type="button"
          onClick={onOpenStreak}
          className="mt-3 w-full p-3 rounded-2xl bg-amber-50/60 hover:bg-amber-50 dark:bg-amber-950/25 dark:hover:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/50 text-left transition active:scale-[0.99]"
        >
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-bold text-amber-900 dark:text-amber-200">
              🔥 Chuỗi kỷ luật: {streakEval.stats.streak} ngày (Kỷ lục: {streakEval.stats.longestStreak ?? streakEval.stats.streak})
            </span>
            <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
              Chi tiết →
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 gap-2 flex-wrap">
            <span>
              🛡️ Khiên:{' '}
              <strong>
                {(streakEval.stats.streakShields ?? 0) > 0
                  ? '1/1 Sẵn sàng'
                  : `${streakEval.stats.shieldProgressDays ?? 0}/${SHIELD_FORGE_DAYS} ngày`}
              </strong>
            </span>
            <span>
              ⚡ Trả nợ 2×:{' '}
              <strong>
                {streakEval.cooldownRemainingDays > 0
                  ? `Hồi chiêu ${streakEval.cooldownRemainingDays} ngày`
                  : 'Sẵn sàng'}
              </strong>
            </span>
          </div>
        </button>

        {/* 14-day / 7-day FSRS Workload Forecast */}
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-700/70 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Dự báo tải ôn FSRS ({forecastWindow} ngày tới)
            </div>
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-900/80 p-0.5">
              {([7, 14] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setForecastWindow(w)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition ${
                    forecastWindow === w
                      ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {w}N
                </button>
              ))}
            </div>
          </div>

          {/* Workload Summary Pills */}
          <div className="grid grid-cols-3 gap-1.5 text-center">
            <div className="py-1.5 px-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800">
              <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                ~{workload.avgPerDay}/ngày
              </div>
              <div className="text-[9px] font-medium text-slate-400">TB tải ôn</div>
            </div>
            <div className="py-1.5 px-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800">
              <div className="text-xs font-extrabold text-indigo-600 dark:text-indigo-400">
                {workload.todayMinutes > 0 ? `~${workload.todayMinutes} phút` : '0 phút'}
              </div>
              <div className="text-[9px] font-medium text-slate-400">Ước tính hôm nay</div>
            </div>
            <div className="py-1.5 px-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800">
              <div
                className={`text-xs font-extrabold ${
                  workload.peakDay && workload.peakDay.severity === 'heavy'
                    ? 'text-rose-600 dark:text-rose-400'
                    : workload.peakDay && workload.peakDay.severity === 'moderate'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {workload.peakDay ? `${workload.peakDay.count} (${workload.peakDay.label})` : '0'}
              </div>
              <div className="text-[9px] font-medium text-slate-400">Ngày cao điểm</div>
            </div>
          </div>

          {/* Interactive Bar Chart */}
          <div
            className={`grid gap-1 items-end h-20 pt-1 ${
              forecastWindow === 14 ? 'grid-cols-14' : 'grid-cols-7'
            }`}
          >
            {workload.days.map((d, idx) => {
              const barHeight = Math.max(
                d.count > 0 ? 14 : 4,
                Math.round((d.count / maxForecast) * 100)
              );
              const isSelected = selectedForecastDay?.dateStr === d.dateStr;
              const barColor =
                d.count === 0
                  ? 'bg-slate-200 dark:bg-slate-700'
                  : d.severity === 'heavy'
                    ? 'bg-gradient-to-t from-rose-500 to-orange-400'
                    : d.severity === 'moderate'
                      ? 'bg-gradient-to-t from-amber-500 to-yellow-400'
                      : 'bg-gradient-to-t from-indigo-500 to-violet-400';

              const showXLabel =
                forecastWindow === 7 || idx === 0 || idx === 6 || idx === 13 || d.isExamDay;

              return (
                <button
                  key={d.dateStr}
                  type="button"
                  onClick={() => setSelectedForecastDate(d.dateStr)}
                  title={`${d.dayOfWeek} ${formatIsoDateVi(d.dateStr)}: ${d.count} thẻ (~${d.estimatedMinutes} phút)`}
                  className={`flex flex-col items-center justify-end h-full gap-0.5 rounded-md transition ${
                    isSelected ? 'ring-1 ring-indigo-500/70 bg-indigo-50/60 dark:bg-indigo-950/40' : ''
                  }`}
                >
                  <span className="text-[8px] font-bold text-slate-500 dark:text-slate-400 leading-none">
                    {d.isExamDay ? '🎯' : forecastWindow === 7 || d.count > 0 ? d.count : ''}
                  </span>
                  <div className="w-full flex-1 flex items-end px-0.5">
                    <div
                      className={`w-full rounded-t-sm transition-all ${barColor}`}
                      style={{ height: `${barHeight}%` }}
                    />
                  </div>
                  <span className="text-[8px] text-slate-400 leading-none truncate max-w-full">
                    {showXLabel ? d.label : ''}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Selected Day Detail */}
          {selectedForecastDay && (
            <div className="flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300">
              <span>
                <strong>
                  {selectedForecastDay.isToday
                    ? 'Hôm nay'
                    : `${selectedForecastDay.dayOfWeek} ${formatIsoDateVi(selectedForecastDay.dateStr)}`}
                </strong>
                {selectedForecastDay.isExamDay && ' • 🎯 Ngày thi'}
              </span>
              <span className="font-bold text-indigo-600 dark:text-indigo-400">
                {selectedForecastDay.count} thẻ
                {selectedForecastDay.estimatedMinutes > 0 && ` (~${selectedForecastDay.estimatedMinutes}p)`}
              </span>
            </div>
          )}

          {workload.overloadedDays > 0 && (
            <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 rounded-xl px-2.5 py-1.5 leading-relaxed">
              Có <strong>{workload.overloadedDays} ngày tải cao</strong> (≥80 thẻ ôn) trong {forecastWindow} ngày tới. Nên tạm giảm từ mới nếu thấy mệt.
            </div>
          )}
        </div>

        <div className="mt-3.5 pt-3 border-t border-slate-100 dark:border-slate-700/70 flex items-center justify-between text-xs gap-2">
          <span className="text-slate-500 dark:text-slate-400">Bộ nhớ thiết bị:</span>
          <span className="font-semibold text-emerald-600 dark:text-emerald-400 text-right">
            {isPersisted ? 'IndexedDB v2 • Đã khóa bền vững' : 'IndexedDB v2 • Tự động lưu'}
          </span>
        </div>

        {migrationMeta && migrationMeta.source !== 'fresh' && (
          <div className="mt-2 text-[11px] text-slate-400">
            Đã bảo toàn dữ liệu từ v1 ({migrationMeta.source}): {migrationMeta.migratedProgressCount} thẻ đang học,{' '}
            {migrationMeta.migratedCustomCount} từ tùy chỉnh.
          </div>
        )}
      </div>

      {/* Exam Countdown, Pace Calculator & Leech Rescue */}
      <ExamPlannerCard
        cards={cards}
        settings={settings}
        now={now}
        onUpdateSettings={onUpdateSettings}
        onPracticeLeeches={onPracticeLeeches}
        onToggleSuspend={onToggleSuspend}
        onToast={onToast}
      />

      {/* IELTS 4.0 -> 6.0 Readiness Dashboard */}
      <ReadinessDashboard
        cards={cards}
        customDecks={customDecks}
        reviewLogs={reviewLogs}
        settings={settings}
        now={now}
        onUpdateSettings={onUpdateSettings}
        onJumpToTier={onJumpToTier}
        onPracticeMistakes={onPracticeMistakes}
        onSaveMistakesToDeck={onSaveMistakesToDeck}
        onToast={onToast}
      />

      {/* Backup & Restore Card */}
      <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3">
        <div>
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
            Sao lưu & Khôi phục trên điện thoại
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
            Dữ liệu tự động lưu mỗi lần chạm. Hỗ trợ khôi phục cả file sao lưu <strong>v1 cũ</strong> lẫn <strong>v2 mới</strong>.
          </p>
        </div>

        <button
          type="button"
          onClick={onExportBackup}
          className="w-full py-3.5 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
        >
          <Upload className="w-4 h-4" />
          <span>Sao lưu dữ liệu (Export JSON v2)</span>
        </button>

        <div className="pt-1">
          <label className="w-full py-3.5 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/80 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition active:scale-[0.98]">
            <Download className="w-4 h-4" />
            <span>Khôi phục từ file (.json)</span>
            <input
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

      {/* Study Preferences */}
      <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3.5">
        <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">Tùy chỉnh học tập</h2>

        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-medium">Giọng phát âm ưu tiên</div>
            <div className="text-xs text-slate-400">Anh - Mỹ (US) hoặc Anh - Anh (UK)</div>
          </div>
          <select
            value={settings.accent}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                accent: e.target.value === 'en-GB' ? 'en-GB' : 'en-US'
              })
            }
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none"
          >
            <option value="en-US">🇺🇸 Anh - Mỹ</option>
            <option value="en-GB">🇬🇧 Anh - Anh</option>
          </select>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-700/60">
          <div className="pr-2">
            <div className="text-sm font-medium">Nguồn phát âm</div>
            <div className="text-xs text-slate-400">
              Audio từ điển tự nhiên khi có mạng, tự chuyển offline khi mất mạng
            </div>
          </div>
          <select
            value={settings.audioSource ?? 'online_first'}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                audioSource: (e.target.value === 'offline_only'
                  ? 'offline_only'
                  : 'online_first') as AudioSourcePreference
              })
            }
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none shrink-0"
          >
            <option value="online_first">🌐 Audio tự nhiên</option>
            <option value="offline_only">📱 Giọng thiết bị</option>
          </select>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-700/60 gap-2">
          <div className="min-w-0">
            <div className="text-sm font-medium">Bộ nhớ đệm phát âm</div>
            <div className="text-xs text-slate-400">
              {audioCacheStats && (audioCacheStats.entryCount > 0 || audioCacheStats.metadataCount > 0)
                ? `Đã lưu ${audioCacheStats.entryCount} file • ${formatCacheBytes(audioCacheStats.totalBytes)} / ${formatCacheBytes(audioCacheStats.maxBytes)}`
                : 'Chưa lưu file audio nào trên thiết bị'}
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
            <Trash2 className="w-3.5 h-3.5" />
            <span>{clearingAudioCache ? 'Đang xóa...' : 'Xóa cache'}</span>
          </button>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-700/60">
          <div>
            <div className="text-sm font-medium">Tự động phát âm khi mở thẻ</div>
            <div className="text-xs text-slate-400">Đọc ngay từ tiếng Anh ở mặt trước</div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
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
            <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600" />
          </label>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-700/60">
          <div>
            <div className="text-sm font-medium">Chấm chính tả Anh-Mỹ / Anh-Anh</div>
            <div className="text-xs text-slate-400">Khi gõ từ ở bài Nghe & Điền từ</div>
          </div>
          <select
            value={settings.spellingTolerance ?? 'us_uk'}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                spellingTolerance: e.target.value === 'strict' ? 'strict' : 'us_uk'
              })
            }
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none"
          >
            <option value="us_uk">Linh hoạt US & UK</option>
            <option value="strict">Chính xác tuyệt đối</option>
          </select>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-700/60">
          <div>
            <div className="text-sm font-medium">Giờ sang ngày học mới</div>
            <div className="text-xs text-slate-400">Mặc định 04:00 sáng như Anki</div>
          </div>
          <select
            value={String(rolloverHour)}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                dayRolloverHour: Number(e.target.value)
              })
            }
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none"
          >
            <option value="0">00:00</option>
            <option value="3">03:00</option>
            <option value="4">04:00</option>
            <option value="5">05:00</option>
            <option value="6">06:00</option>
          </select>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-700/60">
          <div>
            <div className="text-sm font-medium">Thứ tự học từ mới / ôn cũ</div>
            <div className="text-xs text-slate-400">Cách sắp xếp thẻ trong phiên học</div>
          </div>
          <select
            value={settings.newCardOrder ?? 'reviews_first'}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                newCardOrder: e.target.value as NewCardOrder
              })
            }
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none"
          >
            <option value="reviews_first">Ôn trước, mới sau</option>
            <option value="mix">Xen kẽ</option>
            <option value="new_first">Mới trước, ôn sau</option>
          </select>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-700/60">
          <div>
            <div className="text-sm font-medium">Ưu tiên thẻ ôn tập</div>
            <div className="text-xs text-slate-400">Thứ tự các thẻ Review đến hạn</div>
          </div>
          <select
            value={settings.reviewOrder ?? 'due_asc'}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                reviewOrder: e.target.value as ReviewOrder
              })
            }
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none"
          >
            <option value="due_asc">Quá hạn lâu trước</option>
            <option value="interval_asc">Khoảng ngắn trước</option>
          </select>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-700/60">
          <div>
            <div className="text-sm font-medium">Mục tiêu tỷ lệ nhớ (FSRS)</div>
            <div className="text-xs text-slate-400">Cao hơn = ôn dày hơn, nhớ chắc hơn</div>
          </div>
          <select
            value={String(settings.desiredRetention ?? DEFAULT_DESIRED_RETENTION)}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                desiredRetention: Number(e.target.value)
              })
            }
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none"
          >
            <option value="0.85">85% (Nhẹ)</option>
            <option value="0.9">90% (Chuẩn)</option>
            <option value="0.95">95% (Rất chắc)</option>
          </select>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-700/60">
          <div>
            <div className="text-sm font-medium">Khoảng ôn tối đa</div>
            <div className="text-xs text-slate-400">Trần khoảng cách giữa 2 lần ôn</div>
          </div>
          <select
            value={String(settings.maxIntervalDays ?? DEFAULT_MAX_INTERVAL_DAYS)}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                maxIntervalDays: Number(e.target.value)
              })
            }
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none"
          >
            <option value="180">6 tháng</option>
            <option value="365">1 năm</option>
            <option value="730">2 năm</option>
          </select>
        </div>

        {/* Per-deck limits */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-700/60 space-y-2.5">
          <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
            Hạn mức riêng theo bộ từ (Mới / Ôn mỗi ngày)
          </div>
          <div className="grid grid-cols-1 gap-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold">🎯 IELTS 4.0 → 6.0</span>
              <div className="flex items-center gap-1.5">
                <select
                  value={String(ieltsLimits.dailyNewLimit)}
                  onChange={(e) =>
                    updateDeckLimit('ielts4to6', { dailyNewLimit: Number(e.target.value) })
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
                  value={String(ieltsLimits.dailyReviewLimit)}
                  onChange={(e) =>
                    updateDeckLimit('ielts4to6', { dailyReviewLimit: Number(e.target.value) })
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
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold">📘 Tiếng Anh 11</span>
              <div className="flex items-center gap-1.5">
                <select
                  value={String(g11Limits.dailyNewLimit)}
                  onChange={(e) =>
                    updateDeckLimit('grade11', { dailyNewLimit: Number(e.target.value) })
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
                  value={String(g11Limits.dailyReviewLimit)}
                  onChange={(e) =>
                    updateDeckLimit('grade11', { dailyReviewLimit: Number(e.target.value) })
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
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold">🌍 Oxford 3000</span>
              <div className="flex items-center gap-1.5">
                <select
                  value={String(oxLimits.dailyNewLimit)}
                  onChange={(e) =>
                    updateDeckLimit('oxford3000', { dailyNewLimit: Number(e.target.value) })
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
                  value={String(oxLimits.dailyReviewLimit)}
                  onChange={(e) =>
                    updateDeckLimit('oxford3000', { dailyReviewLimit: Number(e.target.value) })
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
            {customDecks.map((deck) => (
              <div key={deck.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold truncate">
                  {deck.icon} {deck.name}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <select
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
            className="w-full py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/70 text-xs font-bold text-indigo-600 dark:text-indigo-400 transition"
          >
            + Quản lý / Tạo bộ từ tùy chỉnh ({customDecks.length})
          </button>
        </div>
      </div>

      {/* PWA Install Guide */}
      <div className="bg-gradient-to-br from-indigo-50 to-violet-50 dark:from-indigo-950/40 dark:to-violet-950/30 rounded-3xl p-4 border border-indigo-200/70 dark:border-indigo-800/50 space-y-2.5">
        <div className="flex items-center gap-2">
          <span className="text-lg">📱</span>
          <h2 className="text-sm font-bold text-indigo-950 dark:text-indigo-200">
            Cài ra màn hình chính như App gốc
          </h2>
        </div>
        <div className="text-xs text-indigo-900/80 dark:text-indigo-200/80 space-y-2 leading-relaxed">
          <p>
            <strong>iPhone (Safari):</strong> Bấm nút <strong>Chia sẻ (Share)</strong> ở thanh dưới cùng → kéo xuống chọn <strong>Thêm vào MH chính (Add to Home Screen)</strong>.
          </p>
          <p>
            <strong>Android (Chrome):</strong> Bấm biểu tượng <strong>3 chấm (⋮)</strong> ở góc trên phải → chọn <strong>Thêm vào màn hình chính / Cài đặt ứng dụng</strong>.
          </p>
          <p className="text-[11px] opacity-80">
            * Mở từ màn hình chính giúp khóa dữ liệu chống dọn cache và hiển thị toàn màn hình không vướng thanh địa chỉ.
          </p>
        </div>
      </div>
    </section>
  );
}
