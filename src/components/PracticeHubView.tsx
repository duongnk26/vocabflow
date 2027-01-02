import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronRight,
  ClipboardCheck,
  Headphones,
  Mic,
  PenLine,
  Puzzle,
  X
} from 'lucide-react';
import { readBookSheetWip } from '../domain/bookAnswerSheet';
import {
  CORE_SKILL_IDS,
  countCompletedToday,
  getRecommendedPracticeSkill,
  PRACTICE_SKILL_META,
  type PracticeHistoryMap,
  type PracticeSkillId
} from '../domain/practiceHub';
import {
  DAILY_IELTS_CAP_POINTS,
  formatPointsVi,
  getIsoWeekKeyFromStudyDate,
  isCoreIeltsSkill,
  QUALITY_GATE_MIN_ACCURACY_PCT,
  SKILL_BASE_POINTS,
  SPEAKING_MIN_DURATION_SEC,
  WEEKLY_IELTS_TARGET_POINTS,
  type WeeklyIeltsProgress,
  type WeeklyRealTestProgress
} from '../domain/practiceMotivation';
import type { CreateStudyAssignmentInput } from '../domain/studyAssignments';
import type { StreakEvaluation } from '../domain/streak';
import type { AssignmentCompletionInput } from '../storage/repository';
import type {
  AssignmentSkillId,
  LocalPhotoProofRecord,
  LocalPhotoProofSummary,
  StudyAssignment,
  WeeklyRealTestTarget
} from '../types/vocab';
import { AssignmentEditorSheet } from './AssignmentEditorSheet';
import { AssignmentSubmitSheet } from './AssignmentSubmitSheet';
import { StudyAssignmentsCard } from './StudyAssignmentsCard';
import { PhotoLightboxDialog, StudyAssignmentsSheet } from './StudyAssignmentsSheet';
import { WeeklyIeltsCard } from './WeeklyIeltsCard';

interface PracticeHubViewProps {
  history: PracticeHistoryMap;
  weeklyEval: WeeklyIeltsProgress;
  realTestEval: WeeklyRealTestProgress;
  streakEval: StreakEvaluation;
  studyDateStr: string;
  writingEnabled: boolean;
  assignments: StudyAssignment[];
  photoProofSummary: LocalPhotoProofSummary;
  onSelectSkill: (skillId: PracticeSkillId) => void;
  onChangeRealTestTarget: (target: WeeklyRealTestTarget | null) => void;
  onOpenBookSheet: (assignment?: StudyAssignment | null) => void;
  onOpenVocabStudy: () => void;
  onSaveAssignment: (input: CreateStudyAssignmentInput) => Promise<void>;
  onSaveAssignmentsBulk: (inputs: CreateStudyAssignmentInput[]) => Promise<void>;
  onCompleteAssignment: (
    id: string,
    input: AssignmentCompletionInput,
    options?: { newPhotos?: LocalPhotoProofRecord[]; removedPhotoIds?: string[] }
  ) => Promise<void>;
  onReopenAssignment: (id: string) => Promise<void>;
  onDeleteAssignment: (assignment: StudyAssignment) => void;
  onGetAssignmentPhotos: (assignmentId: string) => Promise<LocalPhotoProofRecord[]>;
  onPruneOldPhotos: () => void;
  onToast?: (msg: string) => void;
}

const SKILL_STYLE: Record<
  PracticeSkillId,
  {
    iconBg: string;
    iconText: string;
    cardHover: string;
  }
> = {
  listening: {
    iconBg: 'bg-sky-50 dark:bg-sky-950/60 border-sky-200/80 dark:border-sky-800/60',
    iconText: 'text-sky-600 dark:text-sky-400',
    cardHover: 'hover:border-sky-300 dark:hover:border-sky-700'
  },
  speaking: {
    iconBg: 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200/80 dark:border-indigo-800/60',
    iconText: 'text-indigo-600 dark:text-indigo-400',
    cardHover: 'hover:border-indigo-300 dark:hover:border-indigo-700'
  },
  reading: {
    iconBg: 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200/80 dark:border-emerald-800/60',
    iconText: 'text-emerald-600 dark:text-emerald-400',
    cardHover: 'hover:border-emerald-300 dark:hover:border-emerald-700'
  },
  writing: {
    iconBg: 'bg-amber-50 dark:bg-amber-950/60 border-amber-200/80 dark:border-amber-800/60',
    iconText: 'text-amber-600 dark:text-amber-400',
    cardHover: 'hover:border-amber-300 dark:hover:border-amber-700'
  },
  colloc: {
    iconBg: 'bg-violet-50 dark:bg-violet-950/60 border-violet-200/80 dark:border-violet-800/60',
    iconText: 'text-violet-600 dark:text-violet-400',
    cardHover: 'hover:border-violet-300 dark:hover:border-violet-700'
  }
};

function renderSkillIcon(skillId: PracticeSkillId, className = 'w-5 h-5') {
  switch (skillId) {
    case 'listening':
      return <Headphones className={className} strokeWidth={2.2} aria-hidden="true" />;
    case 'speaking':
      return <Mic className={className} strokeWidth={2.2} aria-hidden="true" />;
    case 'reading':
      return <BookOpen className={className} strokeWidth={2.2} aria-hidden="true" />;
    case 'writing':
      return <PenLine className={className} strokeWidth={2.2} aria-hidden="true" />;
    case 'colloc':
      return <Puzzle className={className} strokeWidth={2.2} aria-hidden="true" />;
  }
}

function PracticeHelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Safari fallback for light-dismiss when closedby="any" is unavailable
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        if (open) onClose();
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="study-sheet-dialog m-0 mt-auto sm:m-auto w-full max-w-[480px] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl p-0 overflow-hidden"
    >
      {open && (
        <div style={{ paddingBottom: 'max(16px, var(--sab))' }} className="flex flex-col">
          <div className="pt-2.5 pb-1 flex justify-center sm:hidden">
            <span className="w-9 h-1 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
          </div>
          <div className="px-5 pt-2 sm:pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h3 id={titleId} className="text-base font-extrabold text-slate-900 dark:text-white">
              Cách luyện mỗi ngày
            </h3>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300 transition active:scale-95"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="px-5 py-4 space-y-3.5">
            {[
              {
                n: '1',
                title: '🔥 Streak ngày (Từ vựng FSRS)',
                desc: 'Ôn thẻ hằng ngày để giữ chuỗi kỷ luật. Hoàn thành học từ + 1 bài luyện kỹ năng hoặc đề thật cùng ngày để rèn Khiên bảo vệ.'
              },
              {
                n: '2',
                title: `⭐ Sao tuần App (${WEEKLY_IELTS_TARGET_POINTS}đ/tuần · trần ${DAILY_IELTS_CAP_POINTS}đ/ngày)`,
                desc: `Chỉ tính các bài ngắn trong app: Nghe/Đọc/Cụm từ +1đ · Viết +1.5đ · Nói +2đ. Cần ≥ ${QUALITY_GATE_MIN_ACCURACY_PCT}% đúng (Nói ≥ 1 lượt hoặc ≥ ${SPEAKING_MIN_DURATION_SEC}s).`
              },
              {
                n: '3',
                title: '🏆 Cúp tuần Đề thật (Độc lập với Sao tuần)',
                desc: 'Gộp Sách Cambridge (Phiếu trả lời) + Full Writing giấy (nộp ảnh). Mỗi bài quy mô chuẩn ≥ 30 phút (Passage 1+2, Full Reading/Listening, Writing) = 1 suất. Tự đặt mục tiêu GĐ 1: 2 · GĐ 2: 3 · GĐ 3: 4 bài/tuần.'
              }
            ].map((step) => (
              <div key={step.n} className="flex items-start gap-3">
                <span className="w-6 h-6 rounded-full bg-indigo-600 text-white text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                  {step.n}
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {step.title}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={onClose}
              className="w-full mt-1 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm transition active:scale-[0.99]"
            >
              Đã hiểu
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}

export function PracticeHubView({
  history,
  weeklyEval,
  realTestEval,
  streakEval,
  studyDateStr,
  writingEnabled,
  assignments,
  photoProofSummary,
  onSelectSkill,
  onChangeRealTestTarget,
  onOpenBookSheet,
  onOpenVocabStudy,
  onSaveAssignment,
  onSaveAssignmentsBulk,
  onCompleteAssignment,
  onReopenAssignment,
  onDeleteAssignment,
  onGetAssignmentPhotos,
  onPruneOldPhotos,
  onToast
}: PracticeHubViewProps) {
  const [helpOpen, setHelpOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<'create' | 'preset'>('create');
  const [editingAssignment, setEditingAssignment] = useState<StudyAssignment | null>(null);
  const [managerOpen, setManagerOpen] = useState(false);
  const [submitTarget, setSubmitTarget] = useState<StudyAssignment | null>(null);
  const [lightboxState, setLightboxState] = useState<{ blob: Blob; title: string } | null>(null);

  const currentWeekKey = useMemo(
    () => weeklyEval.currentWeekKey || getIsoWeekKeyFromStudyDate(studyDateStr),
    [weeklyEval.currentWeekKey, studyDateStr]
  );
  const vocabEarnedToday =
    streakEval.stats.streak > 0 && streakEval.stats.lastStudyDate === studyDateStr;

  const handleLaunchInApp = (skill: AssignmentSkillId) => {
    if (skill === 'vocab') {
      onOpenVocabStudy();
    } else {
      onSelectSkill(skill);
    }
  };

  const availableSkills = useMemo<PracticeSkillId[]>(
    () =>
      writingEnabled
        ? ['listening', 'speaking', 'reading', 'writing', 'colloc']
        : ['listening', 'speaking', 'reading', 'colloc'],
    [writingEnabled]
  );

  const recommendedId = useMemo(
    () => getRecommendedPracticeSkill(history, studyDateStr, availableSkills),
    [history, studyDateStr, availableSkills]
  );
  const recommendedMeta = PRACTICE_SKILL_META[recommendedId];
  const recommendedStyle = SKILL_STYLE[recommendedId];
  const doneTodayCount = useMemo(
    () => countCompletedToday(history, studyDateStr, availableSkills),
    [history, studyDateStr, availableSkills]
  );

  const collocRecord = history.colloc;
  const collocDoneToday = collocRecord?.lastPracticedDate === studyDateStr;
  const hasBookSheetWip = useMemo(() => Boolean(readBookSheetWip()), []);

  return (
    <main className="flex-1 overflow-y-auto no-scrollbar px-4 pt-3 pb-8 space-y-5">
      {/* 3-Tier Independent Rewards Hero Card (Streak · App Stars · Real-Test Cups) */}
      <WeeklyIeltsCard
        weeklyEval={weeklyEval}
        realTestEval={realTestEval}
        streakEval={streakEval}
        onSelectSkill={onSelectSkill}
        onChangeRealTestTarget={onChangeRealTestTarget}
        onOpenHelp={() => setHelpOpen(true)}
      />

      {/* Elevated Real-Test Challenge Card (🏆 Weekly Cup) */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Thử thách Đề thật (🏆 Cúp tuần)
          </h3>
          <span className="text-[11px] font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
            {realTestEval.completedThisWeek}/{realTestEval.targetPerWeek} tuần này
          </span>
        </div>
        <button
          type="button"
          onClick={() => onOpenBookSheet(null)}
          className="w-full p-4 rounded-3xl bg-gradient-to-br from-teal-50 via-white to-amber-50/70 dark:from-teal-950/45 dark:via-slate-800/95 dark:to-amber-950/25 border border-teal-200/90 dark:border-teal-800/70 hover:border-amber-300 dark:hover:border-amber-700 flex items-center justify-between gap-3 text-left shadow-sm transition active:scale-[0.99]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl border bg-teal-600 border-teal-500 text-white flex items-center justify-center shrink-0 shadow-xs">
              <ClipboardCheck className="w-5 h-5" strokeWidth={2.2} aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                  Phiếu trả lời Sách Cambridge
                </span>
                {hasBookSheetWip && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold shrink-0">
                    Đang làm dở
                  </span>
                )}
              </div>
              <span className="text-[11px] font-semibold text-teal-800/85 dark:text-teal-300/90 block truncate">
                Cam 18–21 (16 đề) · Bấm giờ chuẩn thi · Vá lỗi 1 chạm
              </span>
            </div>
          </div>

          <ChevronRight className="w-4 h-4 text-teal-700 dark:text-teal-300 shrink-0" aria-hidden="true" />
        </button>
      </section>

      {/* Study Assignments & Local Photo Proof Hub (v2.4) */}
      <StudyAssignmentsCard
        assignments={assignments}
        photoProofSummary={photoProofSummary}
        practiceHistory={history}
        vocabEarnedToday={vocabEarnedToday}
        studyDateStr={studyDateStr}
        currentWeekKey={currentWeekKey}
        onOpenCreate={() => {
          setEditingAssignment(null);
          setEditorMode('create');
          setEditorOpen(true);
        }}
        onOpenPresets={() => {
          setEditingAssignment(null);
          setEditorMode('preset');
          setEditorOpen(true);
        }}
        onOpenAll={() => setManagerOpen(true)}
        onOpenSubmit={(assignment) => setSubmitTarget(assignment)}
        onOpenAnswerSheet={(assignment) => onOpenBookSheet(assignment)}
        onLaunchInApp={handleLaunchInApp}
        onQuickCompleteInApp={(assignment) => {
          void onCompleteAssignment(assignment.id, {});
        }}
      />

      {/* Today's Recommendation Card (minimal: icon + title + duration + CTA) */}
      <section className="rounded-3xl p-4 bg-gradient-to-br from-indigo-50 via-white to-violet-50/70 dark:from-indigo-950/55 dark:via-slate-800/90 dark:to-violet-950/40 border border-indigo-200/80 dark:border-indigo-800/60 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
            Gợi ý hôm nay · {recommendedMeta.durationLabel} · +{formatPointsVi(SKILL_BASE_POINTS[recommendedId])}đ
          </span>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
            {doneTodayCount}/{availableSkills.length} xong
          </span>
        </div>

        <div className="flex items-center gap-3">
          <div
            className={`w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 ${recommendedStyle.iconBg} ${recommendedStyle.iconText}`}
          >
            {renderSkillIcon(recommendedId, 'w-6 h-6')}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-lg font-extrabold text-slate-900 dark:text-white truncate">
              {recommendedMeta.label}
            </div>
            {recommendedMeta.subtitle && (
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {recommendedMeta.subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onSelectSkill(recommendedId)}
            className="shrink-0 px-4 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm shadow-indigo-500/20 transition active:scale-95"
          >
            Bắt đầu →
          </button>
        </div>
      </section>

      {/* 2x2 Grid: 4 Core Skills (title only, zero extra descriptions) */}
      <section className="space-y-2.5">
        <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          4 kỹ năng
        </h3>
        <div className="grid grid-cols-2 gap-3">
          {CORE_SKILL_IDS.map((skillId) => {
            const meta = PRACTICE_SKILL_META[skillId];
            const style = SKILL_STYLE[skillId];
            const record = history[skillId];
            const doneToday = record?.lastPracticedDate === studyDateStr;
            const doneThisWeek = isCoreIeltsSkill(skillId)
              ? weeklyEval.coreSkillsCompleted[skillId]
              : false;
            const basePts = SKILL_BASE_POINTS[skillId];
            const isBonusWeight = basePts > 1;
            const disabled = skillId === 'writing' && !writingEnabled;

            return (
              <button
                key={skillId}
                type="button"
                disabled={disabled}
                onClick={() => onSelectSkill(skillId)}
                className={`p-4 rounded-3xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 text-left flex flex-col justify-between min-h-[120px] shadow-2xs transition ${
                  disabled
                    ? 'opacity-60 cursor-not-allowed'
                    : `${style.cardHover} active:scale-[0.98]`
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div
                    className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 ${style.iconBg} ${style.iconText}`}
                  >
                    {renderSkillIcon(skillId, 'w-5 h-5')}
                  </div>
                  {disabled ? (
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300 text-[11px] font-bold whitespace-nowrap">
                      Sắp có
                    </span>
                  ) : doneToday ? (
                    <span
                      aria-label="Đã xong hôm nay"
                      className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60"
                    >
                      <Check className="w-3.5 h-3.5" strokeWidth={2.8} aria-hidden="true" />
                    </span>
                  ) : (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold tabular-nums ${
                        isBonusWeight
                          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60'
                          : 'bg-slate-100 dark:bg-slate-700/70 text-slate-500 dark:text-slate-300'
                      }`}
                    >
                      +{formatPointsVi(basePts)}đ
                    </span>
                  )}
                </div>

                <div className="mt-4 flex items-end justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-base font-extrabold text-slate-900 dark:text-white block leading-tight">
                      {meta.label}
                    </span>
                    {meta.subtitle && (
                      <span className="text-[11px] font-medium text-amber-700/90 dark:text-amber-300/90 block truncate mt-0.5">
                        {meta.subtitle}
                      </span>
                    )}
                    <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
                      {meta.durationLabel}
                      {doneThisWeek && !doneToday ? ' · Tuần này ✓' : ''}
                    </span>
                  </div>
                  {!disabled && record.sessionsCount > 0 && (
                    <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                      {record.sessionsCount} lượt
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Secondary Row: Cụm từ & Họ từ */}
      <section className="space-y-2.5">
        <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Bổ trợ
        </h3>
        <button
          type="button"
          onClick={() => onSelectSkill('colloc')}
          className={`w-full p-3.5 rounded-2xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between gap-3 text-left shadow-2xs transition active:scale-[0.99] ${SKILL_STYLE.colloc.cardHover}`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${SKILL_STYLE.colloc.iconBg} ${SKILL_STYLE.colloc.iconText}`}
            >
              {renderSkillIcon('colloc', 'w-5 h-5')}
            </div>
            <div className="min-w-0">
              <span className="text-sm font-extrabold text-slate-900 dark:text-white truncate block">
                {PRACTICE_SKILL_META.colloc.label}
              </span>
              <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
                {PRACTICE_SKILL_META.colloc.durationLabel} · +{formatPointsVi(SKILL_BASE_POINTS.colloc)}đ
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {collocDoneToday && (
              <span
                aria-label="Đã xong hôm nay"
                className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60"
              >
                <Check className="w-3.5 h-3.5" strokeWidth={2.8} aria-hidden="true" />
              </span>
            )}
            <ChevronRight className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
        </button>
      </section>

      <PracticeHelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />

      <AssignmentEditorSheet
        open={editorOpen}
        initialMode={editorMode}
        editingAssignment={editingAssignment}
        studyDateStr={studyDateStr}
        onClose={() => {
          setEditorOpen(false);
          setEditingAssignment(null);
        }}
        onSaveSingle={onSaveAssignment}
        onSaveBulk={onSaveAssignmentsBulk}
      />

      <AssignmentSubmitSheet
        open={submitTarget !== null}
        assignment={submitTarget}
        onClose={() => setSubmitTarget(null)}
        onLoadPhotos={onGetAssignmentPhotos}
        onSubmit={async (assignmentId, input, options) => {
          await onCompleteAssignment(assignmentId, input, options);
        }}
        onReopen={onReopenAssignment}
        onOpenLightbox={(blob, title) => setLightboxState({ blob, title })}
        onToast={onToast}
      />

      <StudyAssignmentsSheet
        open={managerOpen}
        assignments={assignments}
        photoProofSummary={photoProofSummary}
        studyDateStr={studyDateStr}
        currentWeekKey={currentWeekKey}
        onClose={() => setManagerOpen(false)}
        onCreateNew={() => {
          setManagerOpen(false);
          setEditingAssignment(null);
          setEditorMode('create');
          setEditorOpen(true);
        }}
        onOpenPresets={() => {
          setManagerOpen(false);
          setEditingAssignment(null);
          setEditorMode('preset');
          setEditorOpen(true);
        }}
        onEdit={(assignment) => {
          setManagerOpen(false);
          setEditingAssignment(assignment);
          setEditorMode('create');
          setEditorOpen(true);
        }}
        onSubmitOrView={(assignment) => {
          setManagerOpen(false);
          setSubmitTarget(assignment);
        }}
        onDelete={onDeleteAssignment}
        onPruneOldPhotos={onPruneOldPhotos}
      />

      <PhotoLightboxDialog
        blob={lightboxState?.blob ?? null}
        title={lightboxState?.title ?? ''}
        onClose={() => setLightboxState(null)}
        onToast={onToast}
      />
    </main>
  );
}
