import { useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, History, Lightbulb, Sparkles } from 'lucide-react';
import {
  evaluateGuidedWriting,
  GUIDED_MIN_WORDS,
  MAX_GUIDED_DRAFT_LEN,
  type GuidedDraftEntry,
  type GuidedWritingEvaluation
} from '../domain/writingGuided';
import type { WritingGuidedQuestion } from '../domain/writingTask2';

interface GuidedWriteAreaProps {
  question: WritingGuidedQuestion;
  draft: string;
  previousDraft?: GuidedDraftEntry;
  isAnswered: boolean;
  evaluation: GuidedWritingEvaluation | null;
  softWarn: boolean;
  onChangeDraft: (value: string) => void;
}

function insertTextAtCursor(
  el: HTMLTextAreaElement | null,
  currentValue: string,
  snippet: string,
  maxLen: number
): { nextValue: string; nextCursor: number } {
  const start = el ? (el.selectionStart ?? currentValue.length) : currentValue.length;
  const end = el ? (el.selectionEnd ?? start) : currentValue.length;
  const before = currentValue.slice(0, start);
  const after = currentValue.slice(end);
  const needsLeadingSpace = before.length > 0 && !/\s$/.test(before) && !/[(\["'“‘]$/.test(before);
  const needsTrailingSpace = after.length > 0 && !/^[\s.,!?;:)\]"'”’]/.test(after);
  const insert = `${needsLeadingSpace ? ' ' : ''}${snippet}${needsTrailingSpace ? ' ' : ''}`;
  const candidate = before + insert + after;
  if (candidate.length > maxLen) {
    return { nextValue: currentValue, nextCursor: start };
  }
  return { nextValue: candidate, nextCursor: before.length + insert.length };
}

export function GuidedWriteArea({
  question,
  draft,
  previousDraft,
  isAnswered,
  evaluation,
  softWarn,
  onChangeDraft
}: GuidedWriteAreaProps) {
  const [showHint, setShowHint] = useState(false);
  const [showPrev, setShowPrev] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const liveEval = useMemo(
    () => evaluation ?? evaluateGuidedWriting(draft, question.targets),
    [draft, evaluation, question.targets]
  );

  const unmetReasons: string[] = [];
  if (!liveEval.meetsMinWords) {
    unmetReasons.push(`cần thêm ${Math.max(1, GUIDED_MIN_WORDS - liveEval.wordCount)} từ (tối thiểu ${GUIDED_MIN_WORDS} từ)`);
  }
  if (!liveEval.meetsTargetWord) {
    unmetReasons.push('dùng ít nhất 1 từ mục tiêu ở trên');
  }
  if (!liveEval.meetsPunctuation) {
    unmetReasons.push('viết hoa đầu câu và kết thúc bằng dấu chấm');
  }

  const handleInsertTarget = (text: string) => {
    if (isAnswered) return;
    const el = textareaRef.current;
    const { nextValue, nextCursor } = insertTextAtCursor(el, draft, text, MAX_GUIDED_DRAFT_LEN);
    onChangeDraft(nextValue);
    window.requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  return (
    <div className="space-y-3">
      {/* Target Words / Collocations */}
      <div className="p-3 rounded-2xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
            Từ mục tiêu (dùng ít nhất 1 cụm)
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {!isAnswered && (
              <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                Chạm từ để chèn
              </span>
            )}
            <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500 tabular-nums">
              {liveEval.matchedTargets.length}/{question.targets.length}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {question.targets.map((target) => {
            const matched = liveEval.matchedTargets.includes(target.text);
            return (
              <button
                key={target.text}
                type="button"
                disabled={isAnswered}
                title={target.meaningVi ? `${target.meaningVi} · Chạm để chèn` : 'Chạm để chèn vào câu'}
                onClick={() => handleInsertTarget(target.text)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition active:scale-95 disabled:active:scale-100 disabled:cursor-default ${
                  matched
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                    : target.source === 'fsrs'
                      ? 'bg-teal-50/70 dark:bg-teal-950/40 border-teal-200/80 dark:border-teal-800/60 text-teal-800 dark:text-teal-200 hover:border-teal-400'
                      : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-400'
                }`}
              >
                {matched ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                ) : target.source === 'fsrs' ? (
                  <Sparkles className="w-3 h-3 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
                ) : null}
                <span>{target.text}</span>
                {target.source === 'fsrs' && !matched && (
                  <span className="px-1 py-0.2 rounded bg-teal-100 dark:bg-teal-900/70 text-[9px] font-extrabold text-teal-700 dark:text-teal-300">
                    FSRS
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {question.targets.some((t) => t.meaningVi) && (
          <div className="space-y-0.5 pt-0.5">
            {question.targets
              .filter((t) => t.meaningVi)
              .map((t) => (
                <p key={t.text} className="text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-bold text-teal-700 dark:text-teal-300">{t.text}:</span>{' '}
                  {t.meaningVi}
                </p>
              ))}
          </div>
        )}
      </div>

      {/* Collapsible Structure Hint & Previous Draft */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setShowHint((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 text-xs font-bold text-amber-800 dark:text-amber-200 transition active:scale-95"
        >
          <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{showHint ? 'Ẩn gợi ý khung câu' : 'Gợi ý khung câu'}</span>
        </button>

        {previousDraft && (
          <button
            type="button"
            onClick={() => setShowPrev((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 transition active:scale-95"
          >
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{showPrev ? 'Ẩn câu lần trước' : 'Xem câu lần trước'}</span>
          </button>
        )}
      </div>

      {showHint && (
        <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 space-y-1">
          <div className="text-[11px] font-extrabold text-amber-800 dark:text-amber-300">
            {question.item.structureNameVi}
          </div>
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 italic">
            {question.item.structureHintEn}
          </p>
        </div>
      )}

      {showPrev && previousDraft && (
        <div className="p-3 rounded-2xl bg-slate-100/80 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            Câu viết gần nhất ({previousDraft.passed ? 'Đạt' : 'Cần luyện thêm'})
          </div>
          <p className="text-xs font-medium text-slate-700 dark:text-slate-200 leading-relaxed">
            {previousDraft.text}
          </p>
        </div>
      )}

      {/* Textarea */}
      <div className="space-y-2">
        <textarea
          ref={textareaRef}
          rows={3}
          maxLength={MAX_GUIDED_DRAFT_LEN}
          disabled={isAnswered}
          value={draft}
          onChange={(e) => onChangeDraft(e.target.value)}
          placeholder="Gõ 1–2 câu tiếng Anh hoàn chỉnh của bạn tại đây..."
          className="w-full p-3.5 rounded-2xl bg-white dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white leading-relaxed focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-80 resize-none"
        />

        {/* Realtime Checklist */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
          <div className="flex flex-wrap items-center gap-1.5">
            <CheckPill ok={liveEval.meetsMinWords} label={`${liveEval.wordCount}/${GUIDED_MIN_WORDS} từ`} />
            <CheckPill ok={liveEval.meetsTargetWord} label="≥ 1 từ mục tiêu" />
            <CheckPill ok={liveEval.meetsPunctuation} label="Viết hoa & dấu câu" />
          </div>
          <span className="text-[10px] font-mono text-slate-400">
            {draft.length}/{MAX_GUIDED_DRAFT_LEN}
          </span>
        </div>

        {/* Soft Validation Guidance Banner */}
        {softWarn && !isAnswered && !liveEval.isPassed && unmetReasons.length > 0 && (
          <div
            role="status"
            className="p-3 rounded-2xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-300/80 dark:border-amber-700/70 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5 text-xs text-amber-900 dark:text-amber-100 leading-relaxed">
              <div className="font-extrabold">Sắp đạt rồi — bạn bổ sung trước khi nộp nhé:</div>
              <p className="font-medium">
                {unmetReasons.join(' · ')}. Bạn vẫn có thể sửa thoải mái, hoặc bấm <span className="font-bold">Vẫn nộp</span> ở thanh dưới.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function CheckPill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border ${
        ok
          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300'
          : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
      }`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${ok ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`}
        aria-hidden="true"
      />
      <span>{label}</span>
    </span>
  );
}
