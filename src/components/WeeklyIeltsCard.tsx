import {
  Check,
  Flame,
  HelpCircle,
  Star,
  Trophy,
  Zap
} from 'lucide-react';
import {
  CORE_IELTS_SKILLS,
  formatPointsVi,
  getWeeklyIeltsStatusMessage,
  SKILL_BASE_POINTS,
  type WeeklyIeltsProgress,
  type WeeklyRealTestProgress
} from '../domain/practiceMotivation';
import { MAX_STREAK_SHIELDS, type StreakEvaluation } from '../domain/streak';
import type { CoreIeltsSkillId, PracticeSkillId, WeeklyRealTestTarget } from '../types/vocab';

interface WeeklyIeltsCardProps {
  weeklyEval: WeeklyIeltsProgress;
  realTestEval: WeeklyRealTestProgress;
  streakEval: StreakEvaluation;
  onSelectSkill: (skillId: PracticeSkillId) => void;
  onChangeRealTestTarget: (target: WeeklyRealTestTarget | null) => void;
  onOpenHelp: () => void;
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
  realTestEval,
  streakEval,
  onSelectSkill,
  onChangeRealTestTarget,
  onOpenHelp
}: WeeklyIeltsCardProps) {
  const {
    weeklyPoints,
    targetPoints,
    progressPct,
    goalReached,
    todayPointsCounted,
    dailyCapPoints,
    todayCapReached,
    coreSkillsCompleted,
    coreSkillsCount,
    allFourSkillsBalanced,
    weeklyStreak,
    totalAppStars
  } = weeklyEval;

  const hasFullShield = (streakEval.stats.streakShields ?? 0) >= MAX_STREAK_SHIELDS;
  const comboAlreadyAwardedToday =
    streakEval.stats.lastComboBonusDate === weeklyEval.todayStudyDate;
  const statusMsg = getWeeklyIeltsStatusMessage(weeklyEval);

  // SVG progress ring geometry
  const size = 76;
  const strokeWidth = 7;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.min(100, Math.max(0, progressPct)) / 100);

  return (
    <section
      aria-label="Mục tiêu tuần IELTS"
      className={`rounded-3xl p-4 border shadow-sm space-y-3.5 transition-colors ${
        goalReached
          ? 'bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/70 dark:from-emerald-950/40 dark:via-slate-800/95 dark:to-teal-950/30 border-emerald-300/80 dark:border-emerald-700/70'
          : 'bg-white dark:bg-slate-800/95 border-slate-200/85 dark:border-slate-700/80'
      }`}
    >
      {/* Top bar: 3-Tier Independent Rewards Header + Help */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          <h2 className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
            3 mức thưởng
          </h2>
          <span
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-50 dark:bg-orange-950/50 border border-orange-200/80 dark:border-orange-800/60 text-[10px] font-extrabold text-orange-700 dark:text-orange-300 tabular-nums shrink-0"
            title="Mức 1: Chuỗi ngày học từ vựng FSRS"
          >
            <Flame className="w-3 h-3" aria-hidden="true" />
            <span>{streakEval.stats.streak}d</span>
          </span>
          <span
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/60 text-[10px] font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums shrink-0"
            title={`Mức 2: Tổng ${totalAppStars} Sao tuần App`}
          >
            <Star className="w-3 h-3" aria-hidden="true" />
            <span>{totalAppStars}</span>
          </span>
          <span
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-800/60 text-[10px] font-extrabold text-amber-700 dark:text-amber-300 tabular-nums shrink-0"
            title={`Mức 3: Tổng ${realTestEval.totalCups} Cúp tuần Đề thật`}
          >
            <Trophy className="w-3 h-3" aria-hidden="true" />
            <span>{realTestEval.totalCups}</span>
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenHelp}
          aria-label="Quy tắc 3 mức thưởng độc lập"
          className="w-8 h-8 rounded-xl bg-slate-100/90 dark:bg-slate-700/70 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 flex items-center justify-center shrink-0 transition active:scale-95"
        >
          <HelpCircle className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Ring + Adaptive Goal-Gradient Copy */}
      <div className="flex items-center gap-3.5">
        <div className="relative w-[76px] h-[76px] shrink-0 flex items-center justify-center">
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
              className={`text-lg font-extrabold tabular-nums ${
                goalReached
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {formatPointsVi(weeklyPoints)}
            </span>
            <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 tabular-nums mt-0.5">
              /{targetPoints}đ
            </span>
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-extrabold text-slate-900 dark:text-white">
              ⭐ Sao tuần App
            </span>
            <span
              className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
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
            {weeklyStreak > 0 && (
              <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                · Chuỗi {weeklyStreak} tuần
              </span>
            )}
          </div>
          <p className="text-xs font-medium text-slate-600 dark:text-slate-300 leading-relaxed">
            {statusMsg}
          </p>
        </div>
      </div>

      {/* 4-Skill Balance Pills (Interactive quick-launch) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-bold text-slate-500 dark:text-slate-400">
            Cân bằng 4 kỹ năng tuần
          </span>
          <span
            className={`font-extrabold tabular-nums ${
              allFourSkillsBalanced
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {coreSkillsCount}/4{allFourSkillsBalanced ? ' 🌟' : ''}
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
                className={`py-2 px-1 rounded-2xl border flex flex-col items-center justify-center gap-0.5 transition active:scale-95 ${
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

      {/* Footer strip: Daily cap + Combo Shield */}
      <div
        className={`rounded-2xl px-3 py-2 flex items-center justify-between gap-2 text-[11px] border ${
          todayCapReached
            ? 'bg-sky-50/80 dark:bg-sky-950/35 border-sky-200/80 dark:border-sky-800/60 text-sky-800 dark:text-sky-200'
            : 'bg-slate-50/90 dark:bg-slate-900/60 border-slate-200/70 dark:border-slate-700/70 text-slate-600 dark:text-slate-300'
        }`}
      >
        <span className="font-semibold tabular-nums truncate">
          {todayCapReached
            ? `Hôm nay ${formatPointsVi(todayPointsCounted)}/${dailyCapPoints}đ · Đã tối đa ngày`
            : `Hôm nay: ${formatPointsVi(todayPointsCounted)}/${dailyCapPoints}đ tuần`}
        </span>

        <span
          className={`inline-flex items-center gap-1 font-bold shrink-0 ${
            comboAlreadyAwardedToday
              ? 'text-emerald-600 dark:text-emerald-400'
              : hasFullShield
                ? 'text-slate-400 dark:text-slate-500'
                : 'text-amber-600 dark:text-amber-400'
          }`}
        >
          <Zap className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>
            {comboAlreadyAwardedToday
              ? 'Combo +1 Khiên ✓'
              : hasFullShield
                ? 'Khiên đầy 1/1'
                : 'Combo +1 Khiên'}
          </span>
        </span>
      </div>

      {todayCapReached && (
        <p className="text-[11px] text-sky-700/90 dark:text-sky-300/90 leading-relaxed -mt-1 px-0.5">
          Bạn vẫn có thể luyện thêm thoải mái (lịch sử vẫn lưu), nhưng điểm Sao tuần sẽ tính tiếp vào ngày mai để giữ nhịp đều đặn nhé.
        </p>
      )}

      {/* Tier 3: 🏆 Weekly Real-Test Cup (Independent from 6pt App Stars) */}
      <div
        className={`rounded-2xl p-3 border space-y-2 ${
          realTestEval.goalReached
            ? 'bg-amber-50/90 dark:bg-amber-950/35 border-amber-300/80 dark:border-amber-700/70'
            : 'bg-slate-50/90 dark:bg-slate-900/60 border-slate-200/80 dark:border-slate-700/80'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Trophy
              className={`w-3.5 h-3.5 shrink-0 ${
                realTestEval.goalReached
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
              Cúp tuần Đề thật
            </span>
            <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
              GĐ {realTestEval.phase}
              {realTestEval.targetSource === 'manual' ? ' · tay' : ''}
            </span>
          </div>
          <span className="text-xs font-extrabold text-amber-700 dark:text-amber-300 tabular-nums shrink-0">
            {realTestEval.completedThisWeek}/{realTestEval.targetPerWeek} bài
          </span>
        </div>

        <div className="w-full h-2 rounded-full bg-slate-200/80 dark:bg-slate-700/80 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              realTestEval.goalReached
                ? 'bg-gradient-to-r from-amber-500 to-orange-500'
                : 'bg-gradient-to-r from-teal-500 to-emerald-500'
            }`}
            style={{ width: `${Math.max(realTestEval.completedThisWeek > 0 ? 8 : 0, realTestEval.progressPct)}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
            Cam + Writing giấy (≥30p) · Chuỗi {realTestEval.cupStreak} tuần
          </span>
          <div className="inline-flex items-center gap-1" role="group" aria-label="Chỉnh mục tiêu Cúp tuần">
            {([null, 2, 3, 4] as const).map((opt) => {
              const active =
                opt === null
                  ? realTestEval.targetSource === 'auto'
                  : realTestEval.targetSource === 'manual' && realTestEval.targetPerWeek === opt;
              return (
                <button
                  key={opt === null ? 'auto' : String(opt)}
                  type="button"
                  onClick={() => onChangeRealTestTarget(opt)}
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold border transition tabular-nums ${
                    active
                      ? 'bg-amber-600 border-amber-600 text-white'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {opt === null ? 'Auto' : opt}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
