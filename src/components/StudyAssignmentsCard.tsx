import {
  BookOpen,
  Camera,
  Check,
  ChevronRight,
  Headphones,
  Layers,
  Mic,
  PenLine,
  Plus,
  Sparkles
} from 'lucide-react';
import {
  ASSIGNMENT_SKILL_META,
  formatDueDateLabelVi,
  sortAssignmentsForDisplay,
  summarizeAssignmentsForWeek
} from '../domain/studyAssignments';
import type { PracticeHistoryMap } from '../domain/practiceHub';
import type {
  AssignmentSkillId,
  LocalPhotoProofSummary,
  StudyAssignment
} from '../types/vocab';

interface StudyAssignmentsCardProps {
  assignments: StudyAssignment[];
  photoProofSummary: LocalPhotoProofSummary;
  practiceHistory: PracticeHistoryMap;
  vocabEarnedToday: boolean;
  studyDateStr: string;
  currentWeekKey: string;
  onOpenCreate: () => void;
  onOpenPresets: () => void;
  onOpenAll: () => void;
  onOpenSubmit: (assignment: StudyAssignment) => void;
  onOpenAnswerSheet?: (assignment: StudyAssignment) => void;
  onLaunchInApp: (skill: AssignmentSkillId) => void;
  onQuickCompleteInApp: (assignment: StudyAssignment) => void;
}

const SKILL_BADGE_STYLE: Record<AssignmentSkillId, string> = {
  reading:
    'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60',
  listening:
    'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200/80 dark:border-sky-800/60',
  writing:
    'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60',
  speaking:
    'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/60',
  vocab:
    'bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 border-violet-200/80 dark:border-violet-800/60'
};

function renderSkillIcon(skill: AssignmentSkillId, className = 'w-4 h-4') {
  switch (skill) {
    case 'reading':
      return <BookOpen className={className} strokeWidth={2.2} aria-hidden="true" />;
    case 'listening':
      return <Headphones className={className} strokeWidth={2.2} aria-hidden="true" />;
    case 'writing':
      return <PenLine className={className} strokeWidth={2.2} aria-hidden="true" />;
    case 'speaking':
      return <Mic className={className} strokeWidth={2.2} aria-hidden="true" />;
    case 'vocab':
      return <Layers className={className} strokeWidth={2.2} aria-hidden="true" />;
  }
}

export function StudyAssignmentsCard({
  assignments,
  photoProofSummary,
  practiceHistory,
  vocabEarnedToday,
  studyDateStr,
  currentWeekKey,
  onOpenCreate,
  onOpenPresets,
  onOpenAll,
  onOpenSubmit,
  onOpenAnswerSheet,
  onLaunchInApp,
  onQuickCompleteInApp
}: StudyAssignmentsCardProps) {
  const sorted = sortAssignmentsForDisplay(assignments, studyDateStr);
  const summary = summarizeAssignmentsForWeek(assignments, studyDateStr, currentWeekKey);
  const previewItems = sorted.slice(0, 3);
  const totalCount = sorted.length;

  return (
    <section
      aria-label="Bài tập tuần này"
      className="rounded-3xl p-4 bg-white dark:bg-slate-800/95 border border-slate-200/85 dark:border-slate-700/80 shadow-sm space-y-3"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
            Bài tập tuần này
          </h2>
          {summary.weekTotal > 0 && (
            <span
              className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full tabular-nums shrink-0 ${
                summary.weekCompleted === summary.weekTotal
                  ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-100 dark:bg-slate-700/80 text-slate-600 dark:text-slate-300'
              }`}
            >
              {summary.weekCompleted}/{summary.weekTotal} xong
            </span>
          )}
        </div>

        {totalCount > 0 && (
          <button
            type="button"
            onClick={onOpenCreate}
            className="min-h-[36px] px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-xs font-extrabold inline-flex items-center gap-1 shrink-0 transition active:scale-95"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={2.6} aria-hidden="true" />
            <span>Thêm bài</span>
          </button>
        )}
      </div>

      {/* Compact Empty State (Secondary actions so primary practice CTA stays dominant) */}
      {totalCount === 0 ? (
        <div className="space-y-2.5">
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Gom lịch học <strong>trong app</strong> và bài <strong>sách Cambridge / giấy</strong> để dễ theo dõi BTVN mỗi tuần.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onOpenCreate}
              className="min-h-[42px] px-3 rounded-2xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 border border-indigo-200/80 dark:border-indigo-800/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Thêm bài tập</span>
            </button>
            <button
              type="button"
              onClick={onOpenPresets}
              className="min-h-[42px] px-3 rounded-2xl bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
              <span>Nạp lịch mẫu</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Top 3 prioritized assignments */}
          <div className="space-y-2">
            {previewItems.map((item) => {
              const isDone = item.status === 'completed';
              const isOverdue = !isDone && item.dueDate < studyDateStr;
              const isDueToday = !isDone && item.dueDate === studyDateStr;
              const skillMeta = ASSIGNMENT_SKILL_META[item.skill];
              const photoCount =
                photoProofSummary.countByAssignmentId[item.id] ??
                item.completion?.photoProofIds?.length ??
                0;
              const practicedToday =
                !isDone &&
                item.sourceType === 'in_app' &&
                (item.skill === 'vocab'
                  ? vocabEarnedToday
                  : practiceHistory[item.skill]?.lastPracticedDate === studyDateStr);

              return (
                <div
                  key={item.id}
                  className={`rounded-2xl p-3 border transition ${
                    isDone
                      ? 'bg-emerald-50/45 dark:bg-emerald-950/20 border-emerald-200/70 dark:border-emerald-900/50'
                      : isOverdue
                        ? 'bg-rose-50/55 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-900/60'
                        : isDueToday
                          ? 'bg-indigo-50/45 dark:bg-indigo-950/25 border-indigo-200/80 dark:border-indigo-800/60'
                          : 'bg-slate-50/75 dark:bg-slate-900/55 border-slate-200/75 dark:border-slate-700/75'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${SKILL_BADGE_STYLE[item.skill]}`}
                    >
                      {isDone ? (
                        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={2.8} aria-hidden="true" />
                      ) : (
                        renderSkillIcon(item.skill)
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <button
                        type="button"
                        onClick={() => onOpenSubmit(item)}
                        className="w-full text-left group"
                      >
                        <div
                          className={`text-[13px] font-bold leading-snug line-clamp-2 ${
                            isDone
                              ? 'text-slate-600 dark:text-slate-300'
                              : 'text-slate-900 dark:text-white group-hover:text-indigo-700 dark:group-hover:text-indigo-300'
                          }`}
                        >
                          {item.title}
                        </div>
                      </button>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                        {isDone ? (
                          <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300">
                            Đã xong
                          </span>
                        ) : isOverdue ? (
                          <span className="px-1.5 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300">
                            Quá hạn · {formatDueDateLabelVi(item.dueDate, studyDateStr)}
                          </span>
                        ) : isDueToday ? (
                          <span className="px-1.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300">
                            Hôm nay
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded-full bg-slate-200/75 dark:bg-slate-700/80 text-slate-600 dark:text-slate-300">
                            {formatDueDateLabelVi(item.dueDate, studyDateStr)}
                          </span>
                        )}

                        <span className="px-1.5 py-0.5 rounded-full bg-white/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200/70 dark:border-slate-700">
                          {item.sourceType === 'external_book' ? '📖 Sách ngoài' : '📱 Trong app'}
                        </span>

                        <span className="text-slate-400 dark:text-slate-500 tabular-nums">
                          {skillMeta.shortLabel} · {item.targetMinutes}p
                        </span>

                        {item.sourceType === 'external_book' && item.targetMinutes >= 30 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60">
                            🏆 Cúp tuần
                          </span>
                        )}

                        {item.completion?.scoreText && (
                          <span className="text-emerald-700 dark:text-emerald-300 tabular-nums">
                            · {item.completion.scoreText}
                          </span>
                        )}

                        {photoCount > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-sky-700 dark:text-sky-300 tabular-nums">
                            · 📷 {photoCount}
                          </span>
                        )}
                      </div>

                      {practicedToday && (
                        <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          Đã luyện hôm nay · Chạm ✓ để chốt bài
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Row Actions */}
                  <div className="mt-2.5 flex items-center justify-end gap-2">
                    {isDone ? (
                      <button
                        type="button"
                        onClick={() => onOpenSubmit(item)}
                        className="min-h-[36px] px-3 rounded-xl bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition active:scale-95"
                      >
                        {item.sourceType === 'external_book' ? 'Xem / Sửa bài' : 'Chi tiết'}
                      </button>
                    ) : item.sourceType === 'external_book' &&
                      item.submissionMode === 'answer_sheet' &&
                      (item.skill === 'reading' || item.skill === 'listening') &&
                      onOpenAnswerSheet ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onOpenSubmit(item)}
                          aria-label={`Chụp ảnh nộp bài ${item.title}`}
                          className="min-h-[38px] min-w-[40px] px-2.5 rounded-xl bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold inline-flex items-center justify-center transition active:scale-95"
                        >
                          <Camera className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenAnswerSheet(item)}
                          className="min-h-[38px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold inline-flex items-center gap-1 shadow-xs transition active:scale-95"
                        >
                          <span>Mở phiếu →</span>
                        </button>
                      </>
                    ) : item.sourceType === 'external_book' ? (
                      <button
                        type="button"
                        onClick={() => onOpenSubmit(item)}
                        className="min-h-[38px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition active:scale-95"
                      >
                        <Camera className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{item.targetMinutes >= 30 ? 'Nộp bài (🏆 Cúp)' : 'Nộp bài'}</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onQuickCompleteInApp(item)}
                          aria-label={`Đánh dấu hoàn thành ${item.title}`}
                          className={`min-h-[38px] min-w-[40px] px-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center transition active:scale-95 ${
                            practicedToday
                              ? 'bg-emerald-600 hover:bg-emerald-700 border-emerald-600 text-white'
                              : 'bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <Check className="w-4 h-4" strokeWidth={2.6} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onLaunchInApp(item.skill)}
                          className="min-h-[38px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold inline-flex items-center gap-1 shadow-xs transition active:scale-95"
                        >
                          <span>Mở bài →</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Footer links */}
          <div className="pt-1 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onOpenAll}
              className="min-h-[36px] text-xs font-extrabold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-0.5 hover:underline"
            >
              <span>Xem tất cả ({totalCount})</span>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>

            {summary.weekTotal < 3 && (
              <button
                type="button"
                onClick={onOpenPresets}
                className="min-h-[36px] text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 inline-flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3 text-amber-500" aria-hidden="true" />
                <span>Lịch mẫu tuần</span>
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
