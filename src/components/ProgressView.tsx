import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Target } from 'lucide-react';
import { DEFAULT_DAY_ROLLOVER_HOUR } from '../domain/date';
import { computeDeckDueCounts } from '../domain/deckHelpers';
import { computeWorkloadForecast, formatIsoDateVi } from '../domain/examPlanner';
import {
  formatPointsVi,
  type WeeklyIeltsProgress,
  type WeeklyRealTestProgress
} from '../domain/practiceMotivation';
import { MATURE_INTERVAL_DAYS } from '../domain/sm2';
import { computeIeltsReadinessTiers, sanitizeUserTargetBand } from '../domain/stats';
import { SHIELD_FORGE_DAYS, type StreakEvaluation } from '../domain/streak';
import { ExamPlannerCard } from './ExamPlannerCard';
import { ReadinessDashboard } from './ReadinessDashboard';
import { ReadingProgressCard } from './ReadingProgressCard';
import { WeeklyRecapCard } from './WeeklyRecapCard';
import type { ReadingLaunchConfig } from '../domain/readingProgress';
import type {
  BuiltInDeckId,
  CustomDeck,
  DeckId,
  EffectiveCard,
  PracticeSessionLog,
  ReviewLog,
  StudyAssignment,
  UserSettings
} from '../types/vocab';

interface ProgressViewProps {
  cards: EffectiveCard[];
  customDecks: CustomDeck[];
  reviewLogs: ReviewLog[];
  practiceSessions?: PracticeSessionLog[];
  studyAssignments?: StudyAssignment[];
  weeklyEval?: WeeklyIeltsProgress;
  realTestEval?: WeeklyRealTestProgress;
  streakEval: StreakEvaluation;
  settings: UserSettings;
  studentName?: string | null;
  activeStudyDeck: DeckId;
  highlightWeeklyRecap?: boolean;
  onUpdateSettings: (next: UserSettings) => Promise<void>;
  onOpenStreak: () => void;
  onJumpToTier: (deckId: BuiltInDeckId, unitFilter: string) => void;
  onPracticeMistakes: (cardIds: string[]) => void;
  onPracticeLeeches: (cardIds: string[], label: string) => void;
  onToggleSuspend: (card: EffectiveCard) => Promise<void>;
  onSaveMistakesToDeck: (cards: EffectiveCard[], targetDeckId?: DeckId) => Promise<void>;
  onOpenReading?: (config?: ReadingLaunchConfig) => void;
  onToast?: (msg: string) => void;
}

export function ProgressView({
  cards,
  customDecks,
  reviewLogs,
  practiceSessions = [],
  studyAssignments = [],
  weeklyEval,
  realTestEval,
  streakEval,
  settings,
  studentName = null,
  activeStudyDeck,
  highlightWeeklyRecap = false,
  onUpdateSettings,
  onOpenStreak,
  onJumpToTier,
  onPracticeMistakes,
  onPracticeLeeches,
  onToggleSuspend,
  onSaveMistakesToDeck,
  onOpenReading,
  onToast
}: ProgressViewProps) {
  const [forecastWindow, setForecastWindow] = useState<7 | 14>(7);
  const [selectedForecastDate, setSelectedForecastDate] = useState<string | null>(null);

  useEffect(() => {
    if (!highlightWeeklyRecap) return;
    const el = document.getElementById('weekly-recap-section');
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [highlightWeeklyRecap]);

  const now = Date.now();
  const rolloverHour = settings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const deckCounts = useMemo(
    () => computeDeckDueCounts(cards, now, rolloverHour),
    [cards, now, rolloverHour]
  );
  const total = cards.length;
  const mastered = useMemo(
    () => cards.filter((c) => !c.isNew && c.interval >= MATURE_INTERVAL_DAYS).length,
    [cards]
  );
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

  const targetBand = sanitizeUserTargetBand(settings.targetBand);
  const isIeltsFocused =
    activeStudyDeck === 'ielts4to6' ||
    activeStudyDeck === 'ielts6to65' ||
    activeStudyDeck === 'oxford3000';
  const ieltsBandPreview = useMemo(() => {
    if (isIeltsFocused) return null;
    return computeIeltsReadinessTiers(cards, { targetBand }).estimatedBand.toFixed(1);
  }, [cards, isIeltsFocused, targetBand]);

  return (
    <section className="flex-1 overflow-y-auto p-4 space-y-4 pb-8">
      {/* Overview + Streak + Forecast */}
      <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3.5">
        <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
          Tổng quan học tập
        </h2>

        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-100 dark:border-slate-800">
            <div className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {total}
            </div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
              Tổng số từ
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/40">
            <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {mastered}
            </div>
            <div className="text-[11px] font-medium text-emerald-700/80 dark:text-emerald-300/80 mt-0.5">
              Đã thuộc
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/40">
            <div className="text-2xl font-extrabold text-indigo-600 dark:text-indigo-400 tabular-nums">
              {due}
            </div>
            <div className="text-[11px] font-medium text-indigo-700/80 dark:text-indigo-300/80 mt-0.5">
              Đến hạn ôn
            </div>
          </div>
        </div>

        {/* 3-Tier Independent Rewards Summary Strip */}
        {(weeklyEval || realTestEval) && (
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-2.5 rounded-2xl bg-orange-50/80 dark:bg-orange-950/30 border border-orange-200/70 dark:border-orange-800/50">
              <div className="text-xs font-extrabold text-orange-700 dark:text-orange-300 tabular-nums">
                🔥 {streakEval.stats.streak}d
              </div>
              <div className="text-[10px] font-semibold text-orange-800/80 dark:text-orange-200/80 mt-0.5">
                Streak ngày
              </div>
            </div>
            <div className="p-2.5 rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/50">
              <div className="text-xs font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums">
                ⭐ {weeklyEval ? `${formatPointsVi(weeklyEval.weeklyPoints)}/${weeklyEval.targetPoints}đ` : '0/6đ'}
              </div>
              <div className="text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/80 mt-0.5 tabular-nums">
                Tổng {weeklyEval?.totalAppStars ?? 0} Sao
              </div>
            </div>
            <div className="p-2.5 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50">
              <div className="text-xs font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
                🏆 {realTestEval ? `${realTestEval.completedThisWeek}/${realTestEval.targetPerWeek}` : '0/2'}
              </div>
              <div className="text-[10px] font-semibold text-amber-800/80 dark:text-amber-200/80 mt-0.5 tabular-nums">
                Tổng {realTestEval?.totalCups ?? 0} Cúp
              </div>
            </div>
          </div>
        )}

        {/* Streak Summary */}
        <button
          type="button"
          onClick={onOpenStreak}
          className="w-full p-3 rounded-2xl bg-amber-50/60 hover:bg-amber-50 dark:bg-amber-950/25 dark:hover:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/50 text-left transition active:scale-[0.99]"
        >
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-bold text-amber-900 dark:text-amber-200">
              🔥 Chuỗi kỷ luật: {streakEval.stats.streak} ngày (Kỷ lục:{' '}
              {streakEval.stats.longestStreak ?? streakEval.stats.streak})
            </span>
            <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 shrink-0">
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

        {/* Workload Forecast (7d default for readability; 14d horizontally scrollable) */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-700/70 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Dự báo tải ôn ({forecastWindow} ngày tới)
            </div>
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-900/80 p-0.5">
              {([7, 14] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setForecastWindow(w)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                    forecastWindow === w
                      ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {w} ngày
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-center">
            <div className="py-1.5 px-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800">
              <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 tabular-nums">
                ~{workload.avgPerDay}/ngày
              </div>
              <div className="text-[10px] font-medium text-slate-400">TB tải ôn</div>
            </div>
            <div className="py-1.5 px-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800">
              <div className="text-xs font-extrabold text-indigo-600 dark:text-indigo-400 tabular-nums">
                {workload.todayMinutes > 0 ? `~${workload.todayMinutes} phút` : '0 phút'}
              </div>
              <div className="text-[10px] font-medium text-slate-400">Hôm nay</div>
            </div>
            <div className="py-1.5 px-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800">
              <div
                className={`text-xs font-extrabold tabular-nums ${
                  workload.peakDay && workload.peakDay.severity === 'heavy'
                    ? 'text-rose-600 dark:text-rose-400'
                    : workload.peakDay && workload.peakDay.severity === 'moderate'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {workload.peakDay ? `${workload.peakDay.count} (${workload.peakDay.label})` : '0'}
              </div>
              <div className="text-[10px] font-medium text-slate-400">Cao điểm</div>
            </div>
          </div>

          {/* Interactive Bar Chart — full width on 7d, cleanly scrollable on 14d */}
          <div className="overflow-x-auto no-scrollbar -mx-1 px-1">
            <div
              className={`grid gap-1.5 items-end h-24 pt-1 ${
                forecastWindow === 14 ? 'grid-cols-14 min-w-[600px]' : 'grid-cols-7'
              }`}
            >
              {workload.days.map((d) => {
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

                return (
                  <button
                    key={d.dateStr}
                    type="button"
                    onClick={() => setSelectedForecastDate(d.dateStr)}
                    title={`${d.dayOfWeek} ${formatIsoDateVi(d.dateStr)}: ${d.count} thẻ (~${d.estimatedMinutes} phút)`}
                    className={`flex flex-col items-center justify-end h-full gap-1 px-0.5 py-1 rounded-lg transition ${
                      isSelected
                        ? 'ring-1 ring-indigo-500/70 bg-indigo-50/70 dark:bg-indigo-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 leading-none tabular-nums">
                      {d.isExamDay ? '🎯' : d.count}
                    </span>
                    <div className="w-full flex-1 flex items-end px-1">
                      <div
                        className={`w-full rounded-t-md transition-all ${barColor}`}
                        style={{ height: `${barHeight}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-medium text-slate-400 leading-none truncate max-w-full">
                      {d.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedForecastDay && (
            <div className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300">
              <span>
                <strong>
                  {selectedForecastDay.isToday
                    ? 'Hôm nay'
                    : `${selectedForecastDay.dayOfWeek} ${formatIsoDateVi(selectedForecastDay.dateStr)}`}
                </strong>
                {selectedForecastDay.isExamDay && ' • 🎯 Ngày thi'}
              </span>
              <span className="font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                {selectedForecastDay.count} thẻ
                {selectedForecastDay.estimatedMinutes > 0 && ` (~${selectedForecastDay.estimatedMinutes}p)`}
              </span>
            </div>
          )}

          {workload.overloadedDays > 0 && (
            <div className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 rounded-xl px-3 py-2 leading-relaxed">
              Có <strong>{workload.overloadedDays} ngày tải cao</strong> (≥80 thẻ ôn) trong {forecastWindow} ngày tới. Nên tạm giảm từ mới nếu thấy mệt.
            </div>
          )}
        </div>
      </div>

      {/* Weekly Personalized Recap (100% offline) */}
      <WeeklyRecapCard
        cards={cards}
        reviewLogs={reviewLogs}
        practiceSessions={practiceSessions}
        studyAssignments={studyAssignments}
        streakEval={streakEval}
        settings={settings}
        studentName={studentName}
        highlighted={highlightWeeklyRecap}
        onPracticeLeeches={onPracticeLeeches}
        onToast={onToast}
      />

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

      {/* IELTS Reading Progress & Actionable Recommendations */}
      <ReadingProgressCard onOpenReading={onOpenReading} />

      {/* IELTS 4.0 -> 6.0 / 6.5 Readiness Dashboard (auto-expanded when on IELTS/Oxford, collapsible otherwise) */}
      {isIeltsFocused ? (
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
      ) : (
        <details className="kiwi-disclosure bg-white dark:bg-slate-800/90 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 shadow-sm overflow-hidden">
          <summary className="px-4 py-3.5 flex items-center justify-between gap-2 select-none">
            <span className="flex items-center gap-2 min-w-0">
              <Target className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
              <span className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                Lộ trình IELTS 4.0 → {targetBand}
              </span>
            </span>
            <span className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300">
                Band ~{ieltsBandPreview}
              </span>
              <ChevronDown className="disclosure-chevron w-4 h-4 text-slate-400" aria-hidden="true" />
            </span>
          </summary>
          <div className="px-1 pb-1">
            <ReadinessDashboard
              cards={cards}
              customDecks={customDecks}
              reviewLogs={reviewLogs}
              settings={settings}
              now={now}
              embedded
              onUpdateSettings={onUpdateSettings}
              onJumpToTier={onJumpToTier}
              onPracticeMistakes={onPracticeMistakes}
              onSaveMistakesToDeck={onSaveMistakesToDeck}
              onToast={onToast}
            />
          </div>
        </details>
      )}
    </section>
  );
}
