import { useEffect, useState } from 'react';
import { Bell, Cloud } from 'lucide-react';
import type { StreakEvaluation } from '../domain/streak';
import { KiwiMascot } from './KiwiMascot';

export type SaveIndicatorState = 'saved_local' | 'saving' | 'synced' | 'syncing' | 'offline_pending' | 'error';

interface HeaderProps {
  streakEval: StreakEvaluation;
  status: SaveIndicatorState;
  userEmail: string | null;
  userImage?: string | null;
  unreadAlertCount: number;
  hasUrgentAlert: boolean;
  onOpenNotifications: () => void;
  onOpenAuth: () => void;
  onOpenStreak: () => void;
}

const STATUS_CONFIG: Record<
  SaveIndicatorState,
  { dot: string; text: string; label: string; showInlineLabel: boolean }
> = {
  saved_local: {
    dot: 'bg-emerald-500',
    text: 'text-emerald-600 dark:text-emerald-400',
    label: 'Đã lưu trên máy',
    showInlineLabel: false
  },
  saving: {
    dot: 'bg-amber-500 animate-save-dot',
    text: 'text-amber-600 dark:text-amber-400',
    label: 'Đang lưu...',
    showInlineLabel: true
  },
  synced: {
    dot: 'bg-sky-500',
    text: 'text-sky-600 dark:text-sky-400',
    label: 'Đã đồng bộ Cloud',
    showInlineLabel: false
  },
  syncing: {
    dot: 'bg-indigo-500 animate-save-dot',
    text: 'text-indigo-600 dark:text-indigo-400',
    label: 'Đang đồng bộ...',
    showInlineLabel: true
  },
  offline_pending: {
    dot: 'bg-amber-500',
    text: 'text-amber-600 dark:text-amber-400',
    label: 'Offline • Chờ đồng bộ',
    showInlineLabel: true
  },
  error: {
    dot: 'bg-rose-500',
    text: 'text-rose-600 dark:text-rose-400',
    label: 'Lỗi đồng bộ',
    showInlineLabel: true
  }
};

export function Header({
  streakEval,
  status,
  userEmail,
  userImage,
  unreadAlertCount,
  hasUrgentAlert,
  onOpenNotifications,
  onOpenAuth,
  onOpenStreak
}: HeaderProps) {
  const cfg = STATUS_CONFIG[status];
  const initial = userEmail ? userEmail.charAt(0).toUpperCase() : null;
  const [imgFailed, setImgFailed] = useState(false);

  const { stats, mode, progressCount, targetCount, shieldSavedYesterday } = streakEval;
  const hasShield = (stats.streakShields ?? 0) > 0;
  const showShieldSaved = mode !== 'at_risk_debt' && shieldSavedYesterday && mode !== 'earned_today';

  let badgeClass =
    'bg-slate-100/90 dark:bg-slate-800/90 border-slate-200/80 dark:border-slate-700/80 text-slate-600 dark:text-slate-300';
  let badgeTitle = 'Xem chi tiết chuỗi kỷ luật';
  let badgeLabel = `0 · ${progressCount}/${targetCount}`;
  let showAlertDot = false;

  if (mode === 'earned_today') {
    badgeClass =
      'bg-amber-50 dark:bg-amber-950/50 border-amber-300/70 dark:border-amber-700/60 text-amber-700 dark:text-amber-300';
    badgeTitle = `Đã giữ vững chuỗi ${stats.streak} ngày hôm nay!`;
    badgeLabel = `${stats.streak}`;
  } else if (mode === 'at_risk_debt') {
    badgeClass =
      'bg-amber-50 dark:bg-amber-950/55 border-amber-300/90 dark:border-amber-700/70 text-amber-800 dark:text-amber-200';
    badgeTitle = `Trả nợ cứu chuỗi ${stats.streak} ngày: ${progressCount}/${targetCount} lượt nhớ. Chạm để xem chi tiết.`;
    badgeLabel = `${stats.streak} · ${progressCount}/${targetCount}`;
    showAlertDot = true;
  } else if (mode === 'pending_today') {
    badgeClass =
      'bg-amber-50/40 dark:bg-amber-950/25 border-amber-200/70 dark:border-amber-800/50 text-amber-700/85 dark:text-amber-300/85';
    badgeTitle = `Chưa thắp lửa hôm nay: ${progressCount}/${targetCount} lượt nhớ`;
    badgeLabel = `${stats.streak} · ${progressCount}/${targetCount}`;
  } else if (mode === 'broken_today') {
    badgeClass =
      'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300';
    badgeTitle = `Chuỗi ${stats.brokenStreakCount ?? 0} ngày đã đứt. Bắt đầu lại hôm nay!`;
    badgeLabel = `0 · ${progressCount}/${targetCount}`;
  }

  useEffect(() => {
    setImgFailed(false);
  }, [userImage]);

  return (
    <header
      style={{ paddingTop: 'max(10px, var(--sat))' }}
      className="px-4 pb-2.5 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/80 flex items-center justify-between gap-2 shrink-0 z-20"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-xl overflow-hidden shadow-sm shadow-violet-500/20 shrink-0">
          <KiwiMascot size={32} backdrop sticker showGlasses aria-label="KiwiVocab" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h1 className="text-[15px] font-bold tracking-tight leading-none text-slate-900 dark:text-white">
              KiwiVocab
            </h1>
            {!cfg.showInlineLabel && (
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 opacity-85 ${cfg.dot}`}
                title={cfg.label}
                aria-label={cfg.label}
              />
            )}
          </div>
          {cfg.showInlineLabel && (
            <div className={`flex items-center gap-1 mt-0.5 text-[10px] font-medium ${cfg.text}`}>
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dot}`} aria-hidden="true" />
              <span className="truncate">{cfg.label}</span>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenStreak}
          className={`flex items-center gap-1.5 px-2.5 h-9 rounded-xl border text-xs font-bold transition active:scale-95 ${badgeClass}`}
          title={badgeTitle}
          aria-label={badgeTitle}
        >
          {showAlertDot && (
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-save-dot shrink-0" aria-hidden="true" />
          )}
          <span aria-hidden="true">🔥</span>
          <span>{badgeLabel}</span>
          {(hasShield || showShieldSaved) && (
            <span aria-hidden="true" title={showShieldSaved ? 'Khiên đã cứu chuỗi hôm qua' : 'Đang có 1 Khiên kỷ luật'}>
              🛡️
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenNotifications}
          aria-label={
            unreadAlertCount > 0
              ? `Thông báo (${unreadAlertCount} mục mới)`
              : 'Thông báo thông minh'
          }
          title={
            unreadAlertCount > 0
              ? `Thông báo (${unreadAlertCount} mục cần chú ý)`
              : 'Thông báo thông minh'
          }
          className="relative w-9 h-9 rounded-xl flex items-center justify-center bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition active:scale-95"
        >
          <Bell className="w-4 h-4" aria-hidden="true" />
          {unreadAlertCount > 0 && (
            <span
              className={`absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-extrabold text-white flex items-center justify-center ring-2 ring-white dark:ring-slate-900 ${
                hasUrgentAlert ? 'bg-rose-500 animate-save-dot' : 'bg-indigo-600'
              }`}
            >
              {unreadAlertCount > 9 ? '9+' : unreadAlertCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenAuth}
          aria-label={userEmail ? `Tài khoản ${userEmail}` : 'Đăng nhập đồng bộ Cloud'}
          title={userEmail ? `Đang đăng nhập: ${userEmail}` : 'Đăng nhập đồng bộ Cloud'}
          className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-extrabold transition active:scale-95 overflow-hidden ${
            userEmail
              ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/30'
              : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300'
          }`}
        >
          {userImage && !imgFailed ? (
            <img
              src={userImage}
              alt={userEmail ?? 'Avatar'}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover rounded-xl"
            />
          ) : initial ? (
            initial
          ) : (
            <Cloud className="w-4 h-4" aria-hidden="true" />
          )}
        </button>
      </div>
    </header>
  );
}
