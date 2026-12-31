import {
  CheckCircle2,
  HeartHandshake,
  ShieldCheck,
  Sparkles,
  Trophy,
  Zap
} from 'lucide-react';
import {
  formatPointsVi,
  QUALITY_GATE_MIN_ACCURACY_PCT,
  SPEAKING_MIN_DURATION_SEC,
  type PracticeSessionRewardDelta
} from '../domain/practiceMotivation';
import { PRACTICE_SKILL_META } from '../domain/practiceHub';

interface PracticeRewardBannerProps {
  delta: PracticeSessionRewardDelta | null;
}

export function PracticeRewardBanner({ delta }: PracticeRewardBannerProps) {
  if (!delta) return null;

  const skillLabel = PRACTICE_SKILL_META[delta.skill].label;

  // Case 1: Did not pass Quality Gate (<60% or Speaking <15s without recording)
  if (!delta.qualified) {
    return (
      <div className="rounded-2xl p-3.5 bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 text-left space-y-1.5">
        <div className="flex items-center gap-2 text-xs font-extrabold text-amber-800 dark:text-amber-200">
          <HeartHandshake className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Chưa tính điểm tuần lần này (0đ)</span>
        </div>
        <p className="text-xs text-amber-900/85 dark:text-amber-100/85 leading-relaxed">
          {delta.skill === 'speaking' ? (
            <>
              Hãy thu âm ít nhất <strong>1 lượt</strong> hoặc nói tối thiểu{' '}
              <strong>{SPEAKING_MIN_DURATION_SEC} giây</strong> để nhận{' '}
              <strong>+2đ</strong> mục tiêu tuần nhé!
            </>
          ) : (
            <>
              Bạn đạt <strong>{delta.accuracyPct}%</strong> — cần đạt từ{' '}
              <strong>{QUALITY_GATE_MIN_ACCURACY_PCT}%</strong> trở lên để tính điểm tuần. Bấm{' '}
              <strong>làm lại câu sai</strong> ngay bên dưới để nắm chắc bài và ghi điểm!
            </>
          )}
        </p>
      </div>
    );
  }

  // Case 2: Qualified, but daily cap already reached
  if (delta.cappedOut) {
    return (
      <div className="rounded-2xl p-3.5 bg-sky-50/90 dark:bg-sky-950/35 border border-sky-200/80 dark:border-sky-800/60 text-left space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-sky-800 dark:text-sky-200">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Buổi {skillLabel} tuyệt vời!</span>
          </span>
          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-900/60 text-sky-700 dark:text-sky-300 tabular-nums">
            Đã đạt trần 3đ/ngày
          </span>
        </div>
        <p className="text-xs text-sky-900/85 dark:text-sky-100/85 leading-relaxed">
          Lịch sử đã được lưu. Hôm nay bạn đã đủ tối đa <strong>3đ tuần</strong> — mai luyện tiếp để giữ nhịp đều đặn nhé!
        </p>
        {(delta.justBalancedFourSkills || delta.comboShieldAwarded) && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {delta.justBalancedFourSkills && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold">
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                <span>Đủ 4 kỹ năng tuần!</span>
              </span>
            )}
            {delta.comboShieldAwarded && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 text-[11px] font-extrabold">
                <Zap className="w-3 h-3" aria-hidden="true" />
                <span>
                  {delta.comboShieldForged
                    ? 'Rèn xong 1 Khiên kỷ luật!'
                    : 'Combo +1 ngày rèn Khiên'}
                </span>
              </span>
            )}
          </div>
        )}
      </div>
    );
  }

  // Case 3: Qualified and earned points toward weekly goal
  const afterPct = Math.min(100, Math.round((delta.afterWeeklyPoints / Math.max(1, delta.targetPoints)) * 100));
  const goalReachedNow = delta.afterWeeklyPoints >= delta.targetPoints;

  return (
    <div
      className={`rounded-2xl p-3.5 border text-left space-y-2.5 ${
        goalReachedNow
          ? 'bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-200/90 dark:border-emerald-800/60'
          : 'bg-indigo-50/85 dark:bg-indigo-950/35 border-indigo-200/80 dark:border-indigo-800/60'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-extrabold ${
            goalReachedNow
              ? 'text-emerald-800 dark:text-emerald-200'
              : 'text-indigo-800 dark:text-indigo-200'
          }`}
        >
          {goalReachedNow ? (
            <Trophy className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>Mục tiêu tuần IELTS</span>
        </span>
        <span
          className={`text-xs font-extrabold px-2.5 py-0.5 rounded-full tabular-nums ${
            goalReachedNow
              ? 'bg-emerald-600 text-white'
              : 'bg-indigo-600 text-white'
          }`}
        >
          +{formatPointsVi(delta.pointsAdded)}đ {skillLabel}
        </span>
      </div>

      {/* Weekly points progress bar */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] font-bold tabular-nums text-slate-600 dark:text-slate-300">
          <span>
            {formatPointsVi(delta.beforeWeeklyPoints)} →{' '}
            <strong className="text-slate-900 dark:text-white">
              {formatPointsVi(delta.afterWeeklyPoints)}/{delta.targetPoints}đ
            </strong>
          </span>
          <span>{afterPct}%</span>
        </div>
        <div className="w-full h-2 rounded-full bg-white/80 dark:bg-slate-900/70 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              goalReachedNow
                ? 'bg-gradient-to-r from-emerald-500 to-teal-500'
                : 'bg-gradient-to-r from-indigo-500 to-violet-500'
            }`}
            style={{ width: `${Math.max(4, afterPct)}%` }}
          />
        </div>
        {delta.partiallyCapped && (
          <p className="text-[10px] font-medium text-sky-700 dark:text-sky-300">
            Tính +{formatPointsVi(delta.pointsAdded)}đ (đã chạm trần 3đ hôm nay).
          </p>
        )}
      </div>

      {/* Milestone badges */}
      {(delta.justReachedWeeklyGoal ||
        delta.justBalancedFourSkills ||
        delta.comboShieldAwarded) && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {delta.justReachedWeeklyGoal && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 text-[11px] font-extrabold">
              <Trophy className="w-3 h-3" aria-hidden="true" />
              <span>Chốt mốc 6/6đ tuần!</span>
            </span>
          )}
          {delta.justBalancedFourSkills && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-violet-100 dark:bg-violet-900/60 text-violet-800 dark:text-violet-200 text-[11px] font-extrabold">
              <Sparkles className="w-3 h-3" aria-hidden="true" />
              <span>Sáng đủ 4 kỹ năng!</span>
            </span>
          )}
          {delta.comboShieldAwarded && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-[11px] font-extrabold">
              {delta.comboShieldForged ? (
                <ShieldCheck className="w-3 h-3" aria-hidden="true" />
              ) : (
                <Zap className="w-3 h-3" aria-hidden="true" />
              )}
              <span>
                {delta.comboShieldForged
                  ? 'Rèn xong 1 Khiên kỷ luật!'
                  : 'Combo +1 ngày rèn Khiên'}
              </span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
