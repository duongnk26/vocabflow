import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CalendarClock,
  Check,
  Clock,
  Copy,
  Flame,
  ImageDown,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Trophy
} from 'lucide-react';
import {
  buildCoachSnapshotData,
  copyTextToClipboard,
  formatCoachSnapshotText,
  readStoredCoachStudentName
} from '../domain/coachExport';
import { DEFAULT_DAY_ROLLOVER_HOUR } from '../domain/date';
import {
  computeWeeklyDigestSummary,
  detectUserTimezone,
  normalizeNotificationSettings
} from '../domain/notifications';
import {
  CORE_IELTS_SKILLS,
  formatPointsVi
} from '../domain/practiceMotivation';
import { extractCompletedExternalTasksForWeek } from '../domain/studyAssignments';
import type { StreakEvaluation } from '../domain/streak';
import { CoachSnapshotModal } from './CoachSnapshotModal';
import type {
  CoreIeltsSkillId,
  EffectiveCard,
  PracticeSessionLog,
  ReviewLog,
  StudyAssignment,
  UserSettings
} from '../types/vocab';

const SKILL_SHORT_LABEL: Record<CoreIeltsSkillId, string> = {
  listening: 'Nghe',
  speaking: 'Nói',
  reading: 'Đọc',
  writing: 'Viết'
};

interface WeeklyRecapCardProps {
  cards: EffectiveCard[];
  reviewLogs: ReviewLog[];
  practiceSessions?: PracticeSessionLog[];
  studyAssignments?: StudyAssignment[];
  streakEval: StreakEvaluation;
  settings: UserSettings;
  studentName?: string | null;
  highlighted?: boolean;
  onPracticeLeeches?: (cardIds: string[], label: string) => void;
  onToast?: (msg: string) => void;
}

export function WeeklyRecapCard({
  cards,
  reviewLogs,
  practiceSessions = [],
  studyAssignments = [],
  streakEval,
  settings,
  studentName = null,
  highlighted = false,
  onPracticeLeeches,
  onToast
}: WeeklyRecapCardProps) {
  const [copied, setCopied] = useState(false);
  const [coachModalOpen, setCoachModalOpen] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const detectedTz = useMemo(() => detectUserTimezone(), []);
  const notif = useMemo(
    () => normalizeNotificationSettings(settings.notifications, detectedTz),
    [settings.notifications, detectedTz]
  );

  const summary = useMemo(
    () =>
      computeWeeklyDigestSummary({
        logs: reviewLogs,
        cards,
        practiceSessions,
        streak: streakEval.stats.streak,
        longestStreak: streakEval.stats.longestStreak ?? streakEval.stats.streak,
        timezone: notif.timezone,
        rolloverHour: settings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR,
        leechThreshold: settings.leechThreshold,
        examDate: settings.examDate,
        weeklyRealTestTarget: settings.weeklyRealTestTarget,
        quietHoursEnabled: notif.quietHoursEnabled,
        quietHoursStart: notif.quietHoursStart,
        quietHoursEnd: notif.quietHoursEnd
      }),
    [
      reviewLogs,
      cards,
      practiceSessions,
      streakEval.stats.streak,
      streakEval.stats.longestStreak,
      notif.timezone,
      notif.quietHoursEnabled,
      notif.quietHoursStart,
      notif.quietHoursEnd,
      settings.dayRolloverHour,
      settings.leechThreshold,
      settings.examDate,
      settings.weeklyRealTestTarget
    ]
  );

  const weeklyExternalTasks = useMemo(
    () => extractCompletedExternalTasksForWeek(studyAssignments, summary.weekKey),
    [studyAssignments, summary.weekKey]
  );

  const handleCopySummary = async () => {
    const resolvedStudentName = readStoredCoachStudentName() ?? studentName;
    const coachSnapshot = buildCoachSnapshotData({
      summary,
      cards,
      reviewLogs,
      leechThreshold: settings.leechThreshold,
      studentName: resolvedStudentName,
      streakMode: streakEval.mode,
      externalTasks: weeklyExternalTasks
    });
    const text = formatCoachSnapshotText(coachSnapshot);
    const ok = await copyTextToClipboard(text);
    if (!ok) {
      onToast?.('Không thể sao chép trên trình duyệt này.');
      return;
    }
    setCopied(true);
    onToast?.('Đã sao chép báo cáo tuần cho Zalo/Messenger!');
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
  };

  const renderDeltaBadge = (delta: number | null, suffix = '') => {
    if (delta === null || delta === 0) return null;
    const positive = delta > 0;
    return (
      <span
        className={`inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
          positive
            ? 'bg-emerald-100/90 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
            : 'bg-rose-100/90 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300'
        }`}
      >
        {positive ? (
          <TrendingUp className="w-2.5 h-2.5" aria-hidden="true" />
        ) : (
          <TrendingDown className="w-2.5 h-2.5" aria-hidden="true" />
        )}
        {positive ? `+${delta}${suffix}` : `${delta}${suffix}`}
      </span>
    );
  };

  return (
    <div
      id="weekly-recap-section"
      className={`bg-white dark:bg-slate-800/90 rounded-3xl p-4 border shadow-sm space-y-3.5 transition-all ${
        highlighted
          ? 'border-indigo-400 dark:border-indigo-500 ring-2 ring-indigo-500/20'
          : 'border-slate-200/80 dark:border-slate-700/80'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <BarChart3 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
            Tổng kết 7 ngày qua
          </h2>
        </div>
        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700/80 text-slate-600 dark:text-slate-300 shrink-0">
          {summary.rangeLabel}
        </span>
      </div>

      {/* Headline */}
      <div className="p-3 rounded-2xl bg-gradient-to-br from-indigo-50/90 to-violet-50/70 dark:from-indigo-950/40 dark:to-violet-950/30 border border-indigo-200/70 dark:border-indigo-800/50 space-y-1">
        <div className="text-xs font-extrabold text-indigo-950 dark:text-indigo-100 leading-snug">
          {summary.headline}
        </div>
        <p className="text-[11px] text-indigo-900/80 dark:text-indigo-200/80 leading-relaxed">
          {summary.coachingTip}
        </p>
      </div>

      {/* 4 core weekly stats */}
      <div className="grid grid-cols-2 gap-2">
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 space-y-1">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Lượt ôn tuần qua
            </span>
            {summary.prevWeekReviews > 0 && renderDeltaBadge(summary.reviewsDelta)}
          </div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
            {summary.totalReviews}
          </div>
        </div>

        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 space-y-1">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Ngày hoạt động
            </span>
            <Flame className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
          </div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
            {summary.activeDays}
            <span className="text-xs font-semibold text-slate-400">/7 ngày</span>
          </div>
        </div>

        <div className="p-3 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-100 dark:border-emerald-900/40 space-y-1">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-medium text-emerald-800/80 dark:text-emerald-300/80">
              Tỷ lệ nhớ (7d)
            </span>
            {renderDeltaBadge(summary.retentionDelta, '%')}
          </div>
          <div className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {summary.retentionPct !== null ? `${summary.retentionPct}%` : '—'}
          </div>
        </div>

        <div className="p-3 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/25 border border-indigo-100 dark:border-indigo-900/40 space-y-1">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-medium text-indigo-800/80 dark:text-indigo-300/80">
              Từ mới thuộc
            </span>
            <span className="text-[10px] font-semibold text-indigo-500/90 dark:text-indigo-300/80">
              Tổng {summary.totalMasteredCount}
            </span>
          </div>
          <div className="text-xl font-extrabold text-indigo-600 dark:text-indigo-400 tabular-nums">
            +{summary.newlyMasteredCount}
          </div>
        </div>
      </div>

      {/* 3-Tier Independent Rewards block (for teacher/self reward check) */}
      {(summary.ielts || summary.realTest) && (
        <div
          className={`p-3 rounded-2xl border space-y-2.5 ${
            summary.ielts?.rewardTier === 'balanced_master'
              ? 'bg-emerald-50/75 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-800/60'
              : summary.ielts?.goalReached
                ? 'bg-teal-50/70 dark:bg-teal-950/25 border-teal-200/75 dark:border-teal-800/55'
                : 'bg-slate-50/90 dark:bg-slate-900/60 border-slate-200/70 dark:border-slate-700/70'
          }`}
        >
          {summary.ielts && (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Trophy
                    className={`w-3.5 h-3.5 shrink-0 ${
                      summary.ielts.goalReached
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-indigo-500 dark:text-indigo-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                    ⭐ Sao tuần App
                  </span>
                </div>
                <span
                  className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full shrink-0 ${
                    summary.ielts.rewardTier === 'balanced_master'
                      ? 'bg-emerald-600 text-white'
                      : summary.ielts.goalReached
                        ? 'bg-teal-600 text-white'
                        : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {summary.ielts.rewardTier === 'balanced_master'
                    ? 'Đủ 4 kỹ năng 🌟'
                    : summary.ielts.goalReached
                      ? 'Đạt Sao ✓'
                      : 'Chưa đạt 6đ'}
                </span>
              </div>

              <div className="flex items-center justify-between text-xs gap-2">
                <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                  <strong className="text-slate-900 dark:text-white">
                    {formatPointsVi(summary.ielts.weeklyPoints)}/{summary.ielts.targetPoints}đ
                  </strong>{' '}
                  • Tổng {summary.ielts.totalAppStars} ⭐
                </span>
                <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 tabular-nums shrink-0">
                  Chuỗi App: {summary.ielts.weeklyStreak} tuần
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {CORE_IELTS_SKILLS.map((skill) => {
                  const done = summary.ielts!.coreSkillsCompleted[skill];
                  return (
                    <div
                      key={skill}
                      className={`py-1 px-1.5 rounded-lg text-center text-[10px] font-bold border ${
                        done
                          ? 'bg-white dark:bg-slate-800 border-emerald-300/80 dark:border-emerald-700/70 text-emerald-700 dark:text-emerald-300'
                          : 'bg-white/50 dark:bg-slate-800/40 border-dashed border-slate-300/70 dark:border-slate-700 text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {done ? '✅' : '○'} {SKILL_SHORT_LABEL[skill]}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {summary.realTest && (
            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                🏆 Cúp tuần Đề thật:{' '}
                <strong className="text-amber-700 dark:text-amber-300">
                  {summary.realTest.completedThisWeek}/{summary.realTest.targetPerWeek}
                </strong>{' '}
                bài ≥30p
              </span>
              <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 tabular-nums shrink-0">
                Tổng {summary.realTest.totalCups} 🏆 · {summary.realTest.cupStreak} tuần
              </span>
            </div>
          )}
        </div>
      )}

      {/* Completed External Book / Paper Tasks (v2.4) */}
      {weeklyExternalTasks.length > 0 && (
        <div className="p-3 rounded-2xl bg-sky-50/65 dark:bg-sky-950/25 border border-sky-200/75 dark:border-sky-800/55 space-y-1.5">
          <div className="text-xs font-extrabold text-sky-900 dark:text-sky-200">
            📚 Bài sách ngoài đã nộp tuần này ({weeklyExternalTasks.length})
          </div>
          <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-200">
            {weeklyExternalTasks.map((task, idx) => (
              <li key={`${task.title}-${idx}`} className="flex items-start justify-between gap-2">
                <span className="min-w-0 truncate">• {task.title}</span>
                {task.scoreText && (
                  <span className="font-bold text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
                    {task.scoreText}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Personalized insights strip */}
      <div className="space-y-2 pt-1 text-xs">
        {summary.habit.hasEnoughData && summary.habit.peakHabitTime && (
          <div className="flex items-start gap-2 text-slate-600 dark:text-slate-300">
            <Clock className="w-3.5 h-3.5 text-indigo-500 mt-0.5 shrink-0" aria-hidden="true" />
            <div className="leading-relaxed">
              Thói quen học: hay bắt đầu lúc{' '}
              <strong className="text-slate-900 dark:text-white">
                ~{summary.habit.peakHabitTime}
              </strong>
              {summary.habit.bestRetentionWindow && (
                <>
                  {' '}
                  • Nhớ tốt nhất khung{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {summary.habit.bestRetentionWindow.label} ({summary.habit.bestRetentionWindow.retentionPct}%)
                  </strong>
                </>
              )}
            </div>
          </div>
        )}

        <div className="flex items-start gap-2 text-slate-600 dark:text-slate-300">
          <CalendarClock className="w-3.5 h-3.5 text-sky-500 mt-0.5 shrink-0" aria-hidden="true" />
          <div className="leading-relaxed">
            Dự báo 7 ngày tới:{' '}
            <strong className="text-slate-900 dark:text-white">
              {summary.upcoming7dDueTotal} thẻ
            </strong>
            {summary.upcomingPeakDay && (
              <>
                {' '}
                (cao điểm {summary.upcomingPeakDay.label}:{' '}
                <strong>{summary.upcomingPeakDay.count}</strong> thẻ)
              </>
            )}
          </div>
        </div>

        {summary.spellingSampleCount > 0 && summary.spellingAccuracyPct !== null && (
          <div className="flex items-start gap-2 text-slate-600 dark:text-slate-300">
            <Sparkles className="w-3.5 h-3.5 text-violet-500 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              Chính tả (Dictation/Cloze):{' '}
              <strong className="text-slate-900 dark:text-white">
                {summary.spellingAccuracyPct}%
              </strong>{' '}
              <span className="text-slate-400">({summary.spellingSampleCount} lượt)</span>
            </div>
          </div>
        )}

        {summary.activeLeechCount > 0 && onPracticeLeeches && summary.topLeechIds.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-700/60 flex items-center justify-between gap-2">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 min-w-0 truncate">
              Từ khó tuần này:{' '}
              <strong className="text-slate-700 dark:text-slate-200">
                {summary.topLeechWords.join(', ')}
                {summary.activeLeechCount > summary.topLeechWords.length ? '...' : ''}
              </strong>
            </div>
            <button
              type="button"
              onClick={() =>
                onPracticeLeeches(
                  summary.topLeechIds,
                  `🩹 Giải cứu từ khó (${summary.topLeechIds.length} từ)`
                )
              }
              className="px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-[11px] font-bold shrink-0 transition active:scale-95"
            >
              Giải cứu {summary.topLeechIds.length} từ
            </button>
          </div>
        )}
      </div>

      {/* Coach Snapshot (1-tap export) */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-700/70 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setCoachModalOpen(true)}
          className="flex-1 min-h-[44px] px-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition active:scale-[0.98]"
        >
          <ImageDown className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Xuất báo cáo tuần</span>
        </button>
        <button
          type="button"
          onClick={() => void handleCopySummary()}
          aria-label="Sao chép báo cáo tuần cho Zalo hoặc Messenger"
          className="min-h-[44px] px-3.5 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition active:scale-[0.98]"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
              <span className="text-emerald-600 dark:text-emerald-400">Đã chép</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Chép Zalo</span>
            </>
          )}
        </button>
      </div>

      <CoachSnapshotModal
        open={coachModalOpen}
        summary={summary}
        cards={cards}
        reviewLogs={reviewLogs}
        leechThreshold={settings.leechThreshold}
        streakMode={streakEval.mode}
        externalTasks={weeklyExternalTasks}
        defaultStudentName={studentName}
        onClose={() => setCoachModalOpen(false)}
        onToast={onToast}
      />
    </div>
  );
}
