import { useEffect, useState } from 'react';
import { Cloud, Moon, Sun } from 'lucide-react';
import type { StreakEvaluation } from '../domain/streak';
import { KiwiMascot } from './KiwiMascot';

export type SaveIndicatorState = 'saved_local' | 'saving' | 'synced' | 'syncing' | 'offline_pending' | 'error';

interface HeaderProps {
  streakEval: StreakEvaluation;
  status: SaveIndicatorState;
  userEmail: string | null;
  userImage?: string | null;
  onToggleTheme: () => void;
  onOpenAuth: () => void;
  onOpenStreak: () => void;
}

const STATUS_CONFIG: Record<SaveIndicatorState, { dot: string; text: string; label: string }> = {
  saved_local: {
    dot: 'bg-emerald-500 animate-save-dot',
    text: 'text-emerald-600 dark:text-emerald-400',
    label: 'Đã lưu trên máy'
  },
  saving: {
    dot: 'bg-amber-500 animate-save-dot',
    text: 'text-amber-600 dark:text-amber-400',
    label: 'Đang lưu...'
  },
  synced: {
    dot: 'bg-sky-500',
    text: 'text-sky-600 dark:text-sky-400',
    label: 'Đã đồng bộ Cloud'
  },
  syncing: {
    dot: 'bg-indigo-500 animate-save-dot',
    text: 'text-indigo-600 dark:text-indigo-400',
    label: 'Đang đồng bộ...'
  },
  offline_pending: {
    dot: 'bg-amber-500',
    text: 'text-amber-600 dark:text-amber-400',
    label: 'Offline • Chờ đồng bộ'
  },
  error: {
    dot: 'bg-rose-500',
    text: 'text-rose-600 dark:text-rose-400',
    label: 'Lỗi lưu bộ nhớ'
  }
};

export function Header({
  streakEval,
  status,
  userEmail,
  userImage,
  onToggleTheme,
  onOpenAuth,
  onOpenStreak
}: HeaderProps) {
  const cfg = STATUS_CONFIG[status];
  const initial = userEmail ? userEmail.charAt(0).toUpperCase() : null;
  const [imgFailed, setImgFailed] = useState(false);

  const { stats, mode, progressCount, targetCount } = streakEval;
  const hasShield = (stats.streakShields ?? 0) > 0;

  let badgeClass =
    'bg-slate-100 dark:bg-slate-800 border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300';
  let badgeTitle = 'Xem chi tiết chuỗi kỷ luật';
  let badgeLabel = `0 • ${progressCount}/${targetCount}`;
  let badgeIcon = '🔥';

  if (mode === 'earned_today') {
    badgeClass =
      'bg-amber-50 dark:bg-amber-950/60 border-amber-300/80 dark:border-amber-700/70 text-amber-700 dark:text-amber-300 shadow-xs';
    badgeTitle = `Đã giữ vững chuỗi ${stats.streak} ngày hôm nay!`;
    badgeLabel = `${stats.streak}`;
  } else if (mode === 'at_risk_debt') {
    badgeClass =
      'bg-rose-50 dark:bg-rose-950/70 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 animate-pulse';
    badgeTitle = `Nguy cơ đứt chuỗi! Hoàn thành ${progressCount}/${targetCount} lượt nhớ để trả nợ`;
    badgeIcon = '⚠️';
    badgeLabel = `🔥 ${stats.streak} • ${progressCount}/${targetCount}`;
  } else if (mode === 'pending_today') {
    badgeClass =
      'bg-amber-50/40 dark:bg-amber-950/25 border-amber-200/70 dark:border-amber-800/50 text-amber-700/80 dark:text-amber-300/80';
    badgeTitle = `Chưa thắp lửa hôm nay: ${progressCount}/${targetCount} lượt nhớ`;
    badgeLabel = `${stats.streak} • ${progressCount}/${targetCount}`;
  } else if (mode === 'broken_today') {
    badgeClass =
      'bg-slate-100 dark:bg-slate-800 border-rose-200 dark:border-rose-900/70 text-slate-600 dark:text-slate-300';
    badgeTitle = `Chuỗi ${stats.brokenStreakCount ?? 0} ngày đã đứt. Bắt đầu lại hôm nay!`;
    badgeLabel = `0 • ${progressCount}/${targetCount}`;
  }

  useEffect(() => {
    setImgFailed(false);
  }, [userImage]);

  return (
    <header
      style={{ paddingTop: 'max(12px, var(--sat))' }}
      className="px-4 pb-3 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between shrink-0 z-20"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-9 h-9 rounded-xl overflow-hidden shadow-md shadow-violet-500/20 shrink-0">
          <KiwiMascot size={36} backdrop sticker showGlasses aria-label="KiwiVocab" />
        </div>
        <div className="min-w-0">
          <h1 className="text-base font-bold tracking-tight leading-none">KiwiVocab</h1>
          <div className={`flex items-center gap-1.5 mt-1 text-[11px] font-medium ${cfg.text}`}>
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dot}`} />
            <span className="truncate">{cfg.label}</span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenStreak}
          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition active:scale-95 ${badgeClass}`}
          title={badgeTitle}
          aria-label={badgeTitle}
        >
          <span>{badgeIcon}</span>
          <span>{badgeLabel}</span>
          {hasShield && <span title="Đang có 1 Khiên kỷ luật">🛡️</span>}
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
            <Cloud className="w-4 h-4" />
          )}
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Đổi giao diện Sáng/Tối"
          className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 transition active:scale-95"
        >
          <Sun className="w-4 h-4 hidden dark:block" />
          <Moon className="w-4 h-4 block dark:hidden" />
        </button>
      </div>
    </header>
  );
}
