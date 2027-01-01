import { useMemo } from 'react';
import { AlertTriangle, BookOpen, CheckCircle2, Info } from 'lucide-react';
import {
  computeReadingAnalytics,
  readReadingHistory,
  type ReadingLaunchConfig
} from '../domain/readingProgress';

interface ReadingProgressCardProps {
  onOpenReading?: (config?: ReadingLaunchConfig) => void;
}

const BAND_BAR_COLOR: Record<'4.5-5.0' | '5.5' | '6.0', string> = {
  '4.5-5.0': 'from-emerald-500 to-teal-400',
  '5.5': 'from-sky-500 to-cyan-400',
  '6.0': 'from-indigo-500 to-violet-500'
};

export function ReadingProgressCard({ onOpenReading }: ReadingProgressCardProps) {
  const analytics = useMemo(() => computeReadingAnalytics(readReadingHistory()), []);
  const rec = analytics.recommendation;

  const recToneClass =
    rec.severity === 'warning'
      ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/60 text-amber-950 dark:text-amber-100'
      : rec.severity === 'success'
        ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-800/60 text-emerald-950 dark:text-emerald-100'
        : 'bg-sky-50/80 dark:bg-sky-950/30 border-sky-200/80 dark:border-sky-800/60 text-sky-950 dark:text-sky-100';

  const RecIcon =
    rec.severity === 'warning'
      ? AlertTriangle
      : rec.severity === 'success'
        ? CheckCircle2
        : Info;

  return (
    <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <BookOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
            Tiến độ IELTS Reading
          </h2>
        </div>
        <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60 shrink-0 tabular-nums">
          Đã đọc {analytics.passagesSeen}/{analytics.passagesTotal} đoạn
        </span>
      </div>

      {/* 3 Band Buckets */}
      <div className="grid grid-cols-3 gap-2">
        {analytics.bandProgress.map((bp) => {
          const pct = Math.round((bp.mastered / Math.max(1, bp.total)) * 100);
          return (
            <div
              key={bp.bandKey}
              className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 space-y-1.5"
            >
              <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 truncate">
                {bp.label}
              </div>
              <div className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums leading-none">
                {bp.mastered}/{bp.total}
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full bg-gradient-to-r ${BAND_BAR_COLOR[bp.bandKey]} transition-all duration-500`}
                  style={{ width: `${Math.min(100, Math.max(bp.mastered > 0 ? 6 : 0, pct))}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* 6 Reading Skill Accuracies */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Độ chính xác theo dạng bài
          </span>
          {analytics.overallAccuracyPct !== null && (
            <span className="font-bold text-slate-600 dark:text-slate-300 tabular-nums">
              TB: {analytics.overallAccuracyPct}% ({analytics.overallAttempts} lượt)
            </span>
          )}
        </div>
        <div className="grid grid-cols-3 gap-1.5 text-center">
          {analytics.skillMetrics.map((m) => {
            const valColor =
              m.accuracyPct === null
                ? 'text-slate-400'
                : m.accuracyPct >= 75
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : m.accuracyPct >= 60
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-rose-600 dark:text-rose-400';
            return (
              <div
                key={m.key}
                className="py-2 px-1.5 rounded-xl bg-slate-50/90 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800"
              >
                <div className={`text-sm font-extrabold tabular-nums ${valColor}`}>
                  {m.accuracyPct === null ? '—' : `${m.accuracyPct}%`}
                </div>
                <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {m.label}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Actionable Recommendation */}
      <div className={`p-3 rounded-2xl border space-y-2 ${recToneClass}`}>
        <div className="flex items-start gap-2">
          <RecIcon className="w-4 h-4 shrink-0 mt-0.5 opacity-85" />
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-bold leading-snug">{rec.title}</div>
            <p className="text-[11px] opacity-85 leading-relaxed">{rec.description}</p>
          </div>
        </div>
        {onOpenReading && (
          <button
            type="button"
            onClick={() => onOpenReading(rec.launchConfig)}
            className="w-full py-2 px-3 rounded-xl bg-white/90 hover:bg-white dark:bg-slate-900/80 dark:hover:bg-slate-900 text-xs font-bold text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60 transition active:scale-[0.98]"
          >
            {rec.actionLabel}
          </button>
        )}
      </div>
    </div>
  );
}
