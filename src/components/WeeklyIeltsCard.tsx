import type { ReactNode } from 'react';
import { formatPointsVi, type WeeklyIeltsProgress } from '../domain/practiceMotivation';

interface WeeklyIeltsCardProps {
  weeklyEval: WeeklyIeltsProgress;
  recommendedLabel: string;
  recommendedDuration: string;
  recommendedIcon: ReactNode;
  recommendedIconClass: string;
  onStartRecommended: () => void;
  onOpenDetails: () => void;
}

export function WeeklyIeltsCard({
  weeklyEval,
  recommendedLabel,
  recommendedDuration,
  recommendedIcon,
  recommendedIconClass,
  onStartRecommended,
  onOpenDetails
}: WeeklyIeltsCardProps) {
  const {
    weeklyPoints,
    targetPoints,
    remainingPoints,
    progressPct,
    goalReached,
    todayCapReached,
    coreSkillsCount,
    allFourSkillsBalanced
  } = weeklyEval;

  const rightStatusText =
    goalReached && allFourSkillsBalanced
      ? 'Đủ 4 kỹ năng ✓'
      : goalReached
        ? `${coreSkillsCount}/4 kỹ năng`
        : todayCapReached
          ? `Đủ điểm hôm nay · ${coreSkillsCount}/4 kỹ năng`
          : `Thiếu ${formatPointsVi(remainingPoints)}đ · ${coreSkillsCount}/4 kỹ năng`;

  return (
    <div
      aria-label="Gợi ý luyện tập và tiến độ Sao tuần"
      className={`rounded-3xl border shadow-sm overflow-hidden transition-colors ${
        goalReached
          ? 'bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/70 dark:from-emerald-950/40 dark:via-slate-800/95 dark:to-teal-950/30 border-emerald-300/80 dark:border-emerald-700/70'
          : 'bg-gradient-to-br from-indigo-50 via-white to-violet-50/70 dark:from-indigo-950/55 dark:via-slate-800/95 dark:to-violet-950/40 border-indigo-200/80 dark:border-indigo-800/60'
      }`}
    >
      {/* Primary Action Row: Next Recommended Skill */}
      <div className="p-3.5 flex items-center gap-3">
        <div
          className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${recommendedIconClass}`}
        >
          {recommendedIcon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
            Gợi ý tiếp theo
          </div>
          <div className="text-base font-extrabold text-slate-900 dark:text-white leading-tight truncate mt-0.5">
            {recommendedLabel}{' '}
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
              · {recommendedDuration}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onStartRecommended}
          className="shrink-0 min-h-[40px] px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm shadow-indigo-500/20 transition active:scale-95"
        >
          Bắt đầu →
        </button>
      </div>

      {/* Slim Integrated ⭐ Weekly Progress Footer */}
      <button
        type="button"
        onClick={onOpenDetails}
        aria-label={`Tiến độ Sao tuần ${formatPointsVi(weeklyPoints)} trên ${targetPoints} điểm, chạm để xem chi tiết`}
        className="w-full px-3.5 py-2.5 bg-white/70 hover:bg-white/90 dark:bg-slate-900/45 dark:hover:bg-slate-900/60 border-t border-indigo-100 dark:border-indigo-800/40 text-left space-y-1.5 transition"
      >
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">
            {goalReached
              ? `⭐ Đạt ${formatPointsVi(weeklyPoints)}/${targetPoints}đ ✓`
              : `⭐ ${formatPointsVi(weeklyPoints)}/${targetPoints}đ tuần này`}
          </span>
          <span className="font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
            {rightStatusText}
          </span>
        </div>
        <div className="w-full h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-700/80 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              goalReached
                ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                : 'bg-gradient-to-r from-indigo-500 to-violet-400'
            }`}
            style={{ width: `${Math.min(100, Math.max(weeklyPoints > 0 ? 6 : 0, progressPct))}%` }}
          />
        </div>
      </button>
    </div>
  );
}
