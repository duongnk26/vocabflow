import { useEffect } from 'react';
import { Flame, Shield, Trophy, Zap } from 'lucide-react';
import {
  DAILY_STREAK_TARGET,
  DEBT_RECOVERY_COOLDOWN_DAYS,
  DEBT_RECOVERY_TARGET,
  MAX_STREAK_SHIELDS,
  MIN_LEARNED_FOR_LOW_DUE_SHORTCUT,
  SHIELD_FORGE_DAYS,
  type StreakEvaluation
} from '../domain/streak';

interface StreakModalProps {
  open: boolean;
  streakEval: StreakEvaluation;
  onClose: () => void;
  onGoToStudy: () => void;
}

export function StreakModal({ open, streakEval, onClose, onGoToStudy }: StreakModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const {
    stats,
    mode,
    targetCount,
    progressCount,
    remainingCount,
    isUsingDueShortcutDisplay,
    unresolvedDueTodayCount,
    activeLearnedCount,
    shieldSavedYesterday,
    cooldownRemainingDays
  } = streakEval;

  const hasShield = (stats.streakShields ?? 0) >= MAX_STREAK_SHIELDS;
  const shieldProgress = stats.shieldProgressDays ?? 0;
  const missionPct =
    mode === 'earned_today'
      ? 100
      : Math.min(100, Math.round((progressCount / Math.max(1, targetCount)) * 100));
  const shieldPct = hasShield
    ? 100
    : Math.min(100, Math.round((shieldProgress / SHIELD_FORGE_DAYS) * 100));

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="streak-modal-title"
        style={{ paddingBottom: 'max(16px, var(--sab))' }}
        className="sheet-enter w-full max-w-[440px] max-h-[92dvh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-5 flex flex-col shadow-2xl border-t sm:border border-slate-200 dark:border-slate-800 space-y-4 overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Flame
              className={`w-5 h-5 ${
                mode === 'at_risk_debt'
                  ? 'text-rose-500'
                  : mode === 'earned_today'
                    ? 'text-amber-500'
                    : 'text-slate-400'
              }`}
            />
            <h3 id="streak-modal-title" className="text-base font-extrabold">
              Chuỗi Kỷ Luật (Hardcore)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
          >
            ✕
          </button>
        </div>

        {/* Hero stats: Current & Longest */}
        <div className="grid grid-cols-2 gap-2.5">
          <div
            className={`p-3.5 rounded-2xl border text-center ${
              mode === 'at_risk_debt'
                ? 'bg-rose-50/80 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800'
                : mode === 'earned_today'
                  ? 'bg-amber-50/80 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800'
                  : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200/80 dark:border-slate-700'
            }`}
          >
            <div className="text-3xl font-extrabold leading-none text-slate-900 dark:text-white">
              🔥 {stats.streak}
            </div>
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-1.5">
              {mode === 'earned_today'
                ? 'Đã giữ vững hôm nay'
                : mode === 'at_risk_debt'
                  ? 'Đang nguy cơ đứt!'
                  : 'Chuỗi hiện tại'}
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/50 text-center">
            <div className="text-3xl font-extrabold leading-none text-indigo-700 dark:text-indigo-300 flex items-center justify-center gap-1">
              <Trophy className="w-5 h-5" />
              <span>{stats.longestStreak ?? stats.streak}</span>
            </div>
            <div className="text-[11px] font-semibold text-indigo-700/80 dark:text-indigo-300/80 mt-1.5">
              Kỷ lục cao nhất
            </div>
          </div>
        </div>

        {/* Status alert banners */}
        {mode === 'at_risk_debt' && (
          <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
            <strong>⚠️ Báo động trả nợ gấp đôi!</strong> Bạn đã lỡ hôm qua mà không có Khiên. Hoàn thành đủ{' '}
            <strong>{DEBT_RECOVERY_TARGET} lượt nhớ đúng (Khó/Tốt/Dễ)</strong> trước giờ sang ngày mới để cứu chuỗi{' '}
            <strong>{stats.streak} ngày</strong>. Không trả đủ sẽ reset về 0.
          </div>
        )}

        {shieldSavedYesterday && mode !== 'earned_today' && (
          <div className="p-3 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-xs text-sky-900 dark:text-sky-200 leading-relaxed">
            <strong>🛡️ Khiên kỷ luật đã cứu bạn hôm qua!</strong> Hiện bạn còn <strong>0 khiên</strong>. Hãy hoàn thành mục tiêu hôm nay — nếu tiếp tục nghỉ hôm nay chuỗi sẽ đứt ngay.
          </div>
        )}

        {mode === 'broken_today' && (
          <div className="p-3 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            Chuỗi <strong>{stats.brokenStreakCount ?? 0} ngày</strong> đã bị đặt lại về 0 do nghỉ quá hạn. Kỷ lục cao nhất vẫn được lưu giữ — bắt đầu lại chuỗi mới ngay hôm nay nhé!
          </div>
        )}

        {/* Today's mission */}
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-800 dark:text-slate-100">
              {mode === 'at_risk_debt'
                ? 'Nhiệm vụ Trả nợ hôm nay (2×)'
                : 'Nhiệm vụ hôm nay'}
            </span>
            <span className="font-extrabold text-indigo-600 dark:text-indigo-400">
              {mode === 'earned_today' ? 'Hoàn thành ✓' : `${progressCount}/${targetCount} lượt nhớ`}
            </span>
          </div>
          <div className="w-full h-2.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                mode === 'at_risk_debt'
                  ? 'bg-gradient-to-r from-rose-500 to-orange-500'
                  : mode === 'earned_today'
                    ? 'bg-gradient-to-r from-emerald-500 to-teal-500'
                    : 'bg-gradient-to-r from-indigo-500 to-violet-500'
              }`}
              style={{ width: `${missionPct}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {mode === 'earned_today'
              ? `Hôm nay đã thắp lửa thành công (${progressCount} lượt nhớ đúng). Hẹn gặp bạn ngày mai!`
              : mode === 'at_risk_debt'
                ? `Còn thiếu ${remainingCount} lượt nhớ đúng (Khó/Tốt/Dễ). Có thể dùng Ôn tự do — không áp dụng đường tắt dọn ít thẻ.`
                : isUsingDueShortcutDisplay
                  ? `Còn ${unresolvedDueTodayCount} thẻ FSRS đến hạn. Vì bạn đã học ${activeLearnedCount} thẻ, chỉ cần dọn sạch 100% thẻ đến hạn hôm nay (không Bury/Suspend gian lận) là tính chuỗi!`
                  : `Đạt ${DAILY_STREAK_TARGET} lượt nhớ đúng (Khó/Tốt/Dễ) — bấm "Quên" không được tính. Hoặc dọn sạch 100% thẻ FSRS đến hạn nếu có < ${DAILY_STREAK_TARGET} thẻ (yêu cầu ≥ ${MIN_LEARNED_FOR_LOW_DUE_SHORTCUT} thẻ đã học).`}
          </p>
        </div>

        {/* Discipline Shield */}
        <div className="p-3.5 rounded-2xl bg-sky-50/50 dark:bg-sky-950/25 border border-sky-200/70 dark:border-sky-800/50 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-sky-500" />
              <span>Khiên kỷ luật (tối đa {MAX_STREAK_SHIELDS})</span>
            </span>
            <span className="font-extrabold text-sky-700 dark:text-sky-300">
              {hasShield ? '1/1 Sẵn sàng' : `${shieldProgress}/${SHIELD_FORGE_DAYS} ngày`}
            </span>
          </div>
          <div className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-sky-500 to-cyan-400 rounded-full transition-all duration-300"
              style={{ width: `${shieldPct}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {hasShield
              ? 'Đang có 1 khiên dự phòng (không tích trữ khiên thứ 2). Khi lỡ đúng 1 ngày, khiên tự động kích hoạt để giữ chuỗi; nghỉ tiếp ngày thứ 2 sẽ đứt.'
              : `Học chuẩn ${SHIELD_FORGE_DAYS} ngày liên tiếp không lỡ nhịp để tự rèn 1 khiên (không thể mua). Dùng Trả nợ 2× sẽ reset tiến trình rèn khiên về 0.`}
          </p>
        </div>

        {/* Debt Recovery Cooldown */}
        <div className="p-3.5 rounded-2xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-800/40 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-amber-500" />
              <span>Trả nợ 2× (Cơ hội cuối)</span>
            </span>
            <span
              className={`font-extrabold ${
                cooldownRemainingDays > 0
                  ? 'text-slate-500 dark:text-slate-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {cooldownRemainingDays > 0
                ? `Hồi chiêu ${cooldownRemainingDays} ngày`
                : 'Sẵn sàng'}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Nếu không có Khiên và lỡ đúng 1 ngày, bạn được cứu chuỗi bằng{' '}
            <strong>{DEBT_RECOVERY_TARGET} lượt nhớ đúng</strong> trong ngày kế tiếp (hồi chiêu{' '}
            {DEBT_RECOVERY_COOLDOWN_DAYS} ngày giữa 2 lần dùng).
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            onClose();
            if (mode !== 'earned_today') onGoToStudy();
          }}
          className={`w-full py-3 rounded-2xl font-bold text-sm transition active:scale-[0.98] ${
            mode === 'at_risk_debt'
              ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-md shadow-rose-500/20'
              : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-500/20'
          }`}
        >
          {mode === 'earned_today'
            ? 'Đóng'
            : mode === 'at_risk_debt'
              ? `Vào trả nợ ngay (còn ${remainingCount} lượt)`
              : `Học ngay để giữ chuỗi (còn ${remainingCount} lượt)`}
        </button>
      </div>
    </div>
  );
}
