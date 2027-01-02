import { Check, ChevronRight } from 'lucide-react';
import {
  CORE_IELTS_SKILLS,
  formatPointsVi,
  SKILL_BASE_POINTS,
  type WeeklyIeltsProgress
} from '../domain/practiceMotivation';
import type { CoreIeltsSkillId, PracticeSkillId } from '../types/vocab';

interface WeeklyIeltsCardProps {
  weeklyEval: WeeklyIeltsProgress;
  onSelectSkill: (skillId: PracticeSkillId) => void;
  onOpenDetails: () => void;
}

const CORE_SKILL_LABELS: Record<CoreIeltsSkillId, string> = {
  listening: 'Nghe',
  speaking: 'Nói',
  reading: 'Đọc',
  writing: 'Viết'
};

const CORE_SKILL_ACTIVE_CLASS: Record<CoreIeltsSkillId, string> = {
  listening:
    'bg-sky-50 dark:bg-sky-950/60 border-sky-300/80 dark:border-sky-700/70 text-sky-700 dark:text-sky-300',
  speaking:
    'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300/80 dark:border-indigo-700/70 text-indigo-700 dark:text-indigo-300',
  reading:
    'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300/80 dark:border-emerald-700/70 text-emerald-700 dark:text-emerald-300',
  writing:
    'bg-amber-50 dark:bg-amber-950/60 border-amber-300/80 dark:border-amber-700/70 text-amber-700 dark:text-amber-300'
};

export function WeeklyIeltsCard({
  weeklyEval,
  onSelectSkill,
  onOpenDetails
}: WeeklyIeltsCardProps) {
  const {
    weeklyPoints,
    targetPoints,
    remainingPoints,
    progressPct,
    goalReached,
    todayPointsCounted,
    dailyCapPoints,
    todayCapReached,
    coreSkillsCompleted,
    coreSkillsCount,
    allFourSkillsBalanced
  } = weeklyEval;

  // Compact SVG progress ring geometry
  const size = 54;
  const strokeWidth = 5.5;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.min(100, Math.max(0, progressPct)) / 100);

  const summarySubtitle = goalReached
    ? `Đạt Sao tuần ✓ · Hôm nay ${formatPointsVi(todayPointsCounted)}/${dailyCapPoints}đ`
    : todayCapReached
      ? `Đủ trần ${dailyCapPoints}đ hôm nay · Mai tính tiếp`
      : `Thiếu ${formatPointsVi(remainingPoints)}đ · Hôm nay ${formatPointsVi(todayPointsCounted)}/${dailyCapPoints}đ`;

  return (
    <section
      aria-label="Mục tiêu tuần IELTS"
      className={`rounded-3xl p-3.5 border shadow-sm space-y-3 transition-colors ${
        goalReached
          ? 'bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/70 dark:from-emerald-950/40 dark:via-slate-800/95 dark:to-teal-950/30 border-emerald-300/80 dark:border-emerald-700/70'
          : 'bg-white dark:bg-slate-800/95 border-slate-200/85 dark:border-slate-700/80'
      }`}
    >
      {/* Compact Row 1: Progress ring + concise status + Details sheet trigger */}
      <div className="flex items-center gap-3">
        <div className="relative w-[54px] h-[54px] shrink-0 flex items-center justify-center">
          <svg
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            className="-rotate-90"
            aria-hidden="true"
          >
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              strokeWidth={strokeWidth}
              className="stroke-slate-200/85 dark:stroke-slate-700/80"
            />
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className={`transition-all duration-500 ease-out ${
                goalReached
                  ? 'stroke-emerald-500 dark:stroke-emerald-400'
                  : 'stroke-indigo-600 dark:stroke-indigo-400'
              }`}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
            <span
              className={`text-sm font-extrabold tabular-nums ${
                goalReached
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {formatPointsVi(weeklyPoints)}
            </span>
            <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 tabular-nums mt-0.5">
              /{targetPoints}đ
            </span>
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <h2 className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white">
              Mục tiêu tuần
            </h2>
            <span
              className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full tabular-nums ${
                allFourSkillsBalanced && goalReached
                  ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                  : goalReached
                    ? 'bg-teal-100 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300'
                    : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
              }`}
            >
              {allFourSkillsBalanced && goalReached
                ? 'Đủ 4 kỹ năng'
                : goalReached
                  ? 'Đạt Sao ✓'
                  : `${progressPct}%`}
            </span>
          </div>
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums truncate">
            {summarySubtitle}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenDetails}
          aria-label="Xem 3 mức thưởng và chỉnh mục tiêu tuần"
          className="min-h-[36px] px-2.5 rounded-xl bg-slate-100/90 hover:bg-slate-200/80 dark:bg-slate-700/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-200 text-[11px] font-bold inline-flex items-center gap-0.5 shrink-0 transition active:scale-95"
        >
          <span>Chi tiết</span>
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Compact Row 2: 4-Skill Balance Pills (Interactive quick-launch) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-slate-500 dark:text-slate-400">
            Cân bằng 4 kỹ năng tuần
          </span>
          <span
            className={`font-extrabold tabular-nums ${
              allFourSkillsBalanced
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {coreSkillsCount}/4{allFourSkillsBalanced ? ' ✓' : ''}
          </span>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {CORE_IELTS_SKILLS.map((skill) => {
            const done = coreSkillsCompleted[skill];
            const pts = SKILL_BASE_POINTS[skill];
            return (
              <button
                key={skill}
                type="button"
                onClick={() => onSelectSkill(skill)}
                aria-label={
                  done
                    ? `${CORE_SKILL_LABELS[skill]} đã hoàn thành trong tuần, chạm để luyện thêm`
                    : `Luyện ${CORE_SKILL_LABELS[skill]}, cộng ${formatPointsVi(pts)} điểm tuần`
                }
                className={`min-h-[42px] py-1.5 px-1 rounded-2xl border flex flex-col items-center justify-center gap-0.5 transition active:scale-95 ${
                  done
                    ? CORE_SKILL_ACTIVE_CLASS[skill]
                    : 'bg-slate-50/90 dark:bg-slate-900/60 border-dashed border-slate-300/90 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-indigo-300 dark:hover:border-indigo-700'
                }`}
              >
                <span className="text-[11px] font-extrabold leading-none inline-flex items-center gap-0.5">
                  {done && <Check className="w-3 h-3 shrink-0" strokeWidth={3} aria-hidden="true" />}
                  <span>{CORE_SKILL_LABELS[skill]}</span>
                </span>
                <span
                  className={`text-[10px] font-bold tabular-nums leading-none mt-0.5 ${
                    done ? 'opacity-80' : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {done ? 'Xong' : `+${formatPointsVi(pts)}đ`}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
