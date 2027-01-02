import { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Lightbulb,
  Sparkles,
  Volume2
} from 'lucide-react';
import { getBandTone } from '../domain/speakingFeedback';
import { WRITING_ERROR_TAG_LABELS, type WritingFeedback } from '../domain/writingFeedback';
import type { ParagraphTaskType } from '../domain/writingParagraph';

interface WritingFeedbackCardProps {
  feedback: WritingFeedback;
  taskType: ParagraphTaskType;
  onSpeak?: (text: string) => void;
}

function getBandBarColor(score: number): string {
  if (score >= 6.5) return 'bg-emerald-500';
  if (score >= 5.5) return 'bg-indigo-500';
  return 'bg-amber-500';
}

function formatBand(value: number): string {
  return value.toFixed(1);
}

export function WritingFeedbackCard({
  feedback,
  taskType,
  onSpeak
}: WritingFeedbackCardProps) {
  const [showRewrite, setShowRewrite] = useState(false);
  const bandTone = getBandTone(feedback.estimatedBand);

  const bandBadgeClass =
    bandTone === 'emerald'
      ? 'bg-emerald-600 text-white'
      : bandTone === 'indigo'
        ? 'bg-indigo-600 text-white'
        : 'bg-amber-500 text-white';

  const rubricLabels: Array<{ key: keyof WritingFeedback['scores']; label: string }> = [
    {
      key: 'taskResponse',
      label: taskType === 'task1_overview' ? 'Task Achievement' : 'Task Response'
    },
    { key: 'coherence', label: 'Mạch lạc (CC)' },
    { key: 'lexical', label: 'Từ vựng (LR)' },
    { key: 'grammar', label: 'Ngữ pháp (GRA)' }
  ];

  return (
    <div className="rounded-2xl bg-gradient-to-br from-indigo-50/80 via-white to-sky-50/50 dark:from-slate-900/90 dark:via-slate-800/95 dark:to-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/60 p-3.5 space-y-3">
      {/* Hero Band */}
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2.5">
          <div
            className={`px-3 py-1.5 rounded-xl text-sm font-extrabold tabular-nums shadow-2xs ${bandBadgeClass}`}
          >
            Band {formatBand(feedback.estimatedBand)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1 text-xs font-extrabold text-slate-900 dark:text-white">
              <Sparkles className="w-3.5 h-3.5 text-indigo-500 shrink-0" aria-hidden="true" />
              <span>Đánh giá AI Giám khảo</span>
            </div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Ước lượng tham khảo (±0.5 band) theo 4 tiêu chí IELTS
            </p>
          </div>
        </div>
        <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
          {feedback.wordCount} từ
        </span>
      </div>

      {/* Recurring Error Tags */}
      {feedback.errorTags && feedback.errorTags.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
            Nhóm lỗi cần chú ý:
          </span>
          {feedback.errorTags.map((tag) => (
            <span
              key={tag}
              className="px-2 py-0.5 rounded-full bg-amber-100/90 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-800/60 text-[10px] font-bold text-amber-800 dark:text-amber-300"
            >
              {WRITING_ERROR_TAG_LABELS[tag]}
            </span>
          ))}
        </div>
      )}

      {/* 4 IELTS Rubric Bars */}
      <div className="grid grid-cols-2 gap-2">
        {rubricLabels.map(({ key, label }) => {
          const score = feedback.scores[key];
          const pct = Math.min(100, Math.max(15, ((score - 3.5) / 5.0) * 100));
          return (
            <div
              key={key}
              className="rounded-xl bg-white/90 dark:bg-slate-900/60 border border-slate-200/60 dark:border-slate-700/60 px-2.5 py-2 space-y-1"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 truncate">
                  {label}
                </span>
                <span className="text-[11px] font-extrabold text-slate-900 dark:text-white tabular-nums shrink-0">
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
            <span>Cần sửa để lên Band 6.0+</span>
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

      {/* Sentence Upgrades */}
      {feedback.sentenceUpgrades.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
            Gợi ý nâng cấp câu
          </p>
          <div className="space-y-2">
            {feedback.sentenceUpgrades.map((up, idx) => (
              <div
                key={idx}
                className="rounded-xl bg-white/90 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/70 p-2.5 space-y-1.5"
              >
                <div className="flex items-start gap-2">
                  <span className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-[10px] font-extrabold text-slate-600 dark:text-slate-300 shrink-0 mt-0.5">
                    Gốc
                  </span>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
                    {up.original}
                  </p>
                </div>
                <div className="flex items-start gap-2">
                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 shrink-0 mt-0.5">
                    Nâng cấp
                  </span>
                  <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-200 leading-snug">
                    {up.upgraded}
                  </p>
                </div>
                {up.reasonVi && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                    {up.reasonVi}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Upgraded Paragraph Collapsible */}
      {feedback.upgradedParagraphEn && (
        <div className="rounded-xl border border-indigo-200/70 dark:border-indigo-800/60 overflow-hidden bg-white/80 dark:bg-slate-900/50">
          <button
            type="button"
            onClick={() => setShowRewrite((v) => !v)}
            className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-extrabold text-indigo-700 dark:text-indigo-300"
          >
            <span>Đoạn viết lại tham khảo (Band 6.0–6.5)</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${showRewrite ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
          {showRewrite && (
            <div className="px-3 pb-3 pt-1 space-y-2 border-t border-indigo-100 dark:border-indigo-900/50">
              <p className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed">
                {feedback.upgradedParagraphEn}
              </p>
              {onSpeak && (
                <button
                  type="button"
                  onClick={() => onSpeak(feedback.upgradedParagraphEn)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold active:scale-95"
                >
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Nghe đoạn nâng cấp</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
