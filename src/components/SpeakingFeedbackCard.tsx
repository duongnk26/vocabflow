import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  Sparkles
} from 'lucide-react';
import {
  getBandTone,
  getWpmAssessment,
  type SpeakingFeedback
} from '../domain/speakingFeedback';

interface SpeakingFeedbackCardProps {
  feedback: SpeakingFeedback;
  compact?: boolean;
}

const RUBRIC_LABELS: Array<{ key: keyof SpeakingFeedback['scores']; label: string }> = [
  { key: 'fluency', label: 'Trôi chảy' },
  { key: 'lexical', label: 'Từ vựng' },
  { key: 'grammar', label: 'Ngữ pháp' },
  { key: 'pronunciation', label: 'Phát âm' }
];

function getBandBarColor(score: number): string {
  if (score >= 6.5) return 'bg-emerald-500';
  if (score >= 5.5) return 'bg-indigo-500';
  return 'bg-amber-500';
}

function formatBand(value: number): string {
  return value.toFixed(1);
}

export function SpeakingFeedbackCard({ feedback, compact = false }: SpeakingFeedbackCardProps) {
  const [showTranscript, setShowTranscript] = useState(false);
  const bandTone = getBandTone(feedback.estimatedBand);
  const wpmMeta = getWpmAssessment(feedback.wpm);

  const bandBadgeClass =
    bandTone === 'emerald'
      ? 'bg-emerald-600 text-white'
      : bandTone === 'indigo'
        ? 'bg-indigo-600 text-white'
        : 'bg-amber-500 text-white';

  const wpmClass =
    wpmMeta.tone === 'emerald'
      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200/70 dark:border-emerald-800/60'
      : wpmMeta.tone === 'amber'
        ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200/70 dark:border-amber-800/60'
        : 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200/70 dark:border-sky-800/60';

  return (
    <div
      className={`rounded-2xl bg-gradient-to-br from-indigo-50/70 via-white to-sky-50/50 dark:from-slate-800/95 dark:via-slate-800/90 dark:to-indigo-950/40 border border-indigo-200/70 dark:border-indigo-800/60 ${
        compact ? 'p-3 space-y-2.5' : 'p-3.5 space-y-3'
      }`}
    >
      {/* Hero Band & Speed */}
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2.5">
          <div
            className={`px-3 py-1.5 rounded-xl text-sm font-extrabold tabular-nums shadow-2xs ${bandBadgeClass}`}
          >
            Band {formatBand(feedback.estimatedBand)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1 text-xs font-bold text-slate-900 dark:text-white">
              <Sparkles className="w-3.5 h-3.5 text-indigo-500 shrink-0" aria-hidden="true" />
              <span>Đánh giá AI Speaking</span>
            </div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Ước lượng tham khảo để tự luyện
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
            {feedback.wordCount} từ
          </span>
          {feedback.wpm > 0 && (
            <span
              className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold tabular-nums ${wpmClass}`}
            >
              {feedback.wpm} từ/phút · {wpmMeta.labelVi}
            </span>
          )}
        </div>
      </div>

      {/* 4 IELTS Rubric Bars */}
      <div className="grid grid-cols-2 gap-2">
        {RUBRIC_LABELS.map(({ key, label }) => {
          const score = feedback.scores[key];
          const pct = Math.min(100, Math.max(15, ((score - 3.5) / 5.0) * 100));
          return (
            <div
              key={key}
              className="rounded-xl bg-white/90 dark:bg-slate-900/60 border border-slate-200/60 dark:border-slate-700/60 px-2.5 py-2 space-y-1"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  {label}
                </span>
                <span className="text-[11px] font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {formatBand(score)}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-700 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${getBandBarColor(score)}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Auto-detected collocations */}
      {feedback.detectedCollocations.length > 0 && (
        <div className="space-y-1">
          <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
            Đã tự đánh dấu {feedback.detectedCollocations.length} cụm mục tiêu bạn nói được:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {feedback.detectedCollocations.map((phrase) => (
              <span
                key={phrase}
                className="px-2 py-0.5 rounded-full bg-emerald-100/90 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 text-[11px] font-semibold"
              >
                {phrase}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Strengths */}
      {feedback.strengthsVi.length > 0 && (
        <div className="space-y-1">
          <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Điểm làm tốt</span>
          </p>
          <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-200 leading-snug">
            {feedback.strengthsVi.map((item, idx) => (
              <li key={idx} className="pl-1">
                • {item}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Improvements */}
      {feedback.improvementsVi.length > 0 && (
        <div className="space-y-1">
          <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1">
            <Lightbulb className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Cần cải thiện</span>
          </p>
          <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-200 leading-snug">
            {feedback.improvementsVi.map((item, idx) => (
              <li key={idx} className="pl-1">
                • {item}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Upgraded Sentences */}
      {feedback.upgradedSentences.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
            Gợi ý diễn đạt nâng band
          </p>
          <div className="space-y-1.5">
            {feedback.upgradedSentences.map((item, idx) => (
              <div
                key={idx}
                className="rounded-xl bg-white/90 dark:bg-slate-900/60 border border-indigo-200/60 dark:border-indigo-800/50 p-2.5 space-y-1 text-xs"
              >
                <p className="text-slate-500 dark:text-slate-400 line-through decoration-slate-300 dark:decoration-slate-600">
                  {item.original}
                </p>
                <p className="text-indigo-700 dark:text-indigo-300 font-semibold flex items-start gap-1">
                  <ArrowRight className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                  <span>{item.upgraded}</span>
                </p>
                {item.reasonVi && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">{item.reasonVi}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Collapsible Transcript */}
      {feedback.transcript && (
        <div className="pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
          <button
            type="button"
            onClick={() => setShowTranscript((prev) => !prev)}
            className="w-full py-1 flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300"
          >
            <span>Bản chép lời (Transcript)</span>
            {showTranscript ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
          {showTranscript && (
            <p className="mt-1 rounded-xl bg-white/80 dark:bg-slate-900/50 border border-slate-200/60 dark:border-slate-700/60 p-2.5 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
              {feedback.transcript}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
