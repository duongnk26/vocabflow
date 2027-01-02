import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Flame,
  Headphones,
  Mic,
  PenLine,
  Puzzle,
  SlidersHorizontal,
  Star,
  Trophy,
  X,
  Zap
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
  getWeeklyIeltsStatusMessage,
  isCoreIeltsSkill,
  QUALITY_GATE_MIN_ACCURACY_PCT,
  SKILL_BASE_POINTS,
  SPEAKING_MIN_DURATION_SEC,
  WEEKLY_IELTS_TARGET_POINTS,
  type WeeklyIeltsProgress,
  type WeeklyRealTestProgress
} from '../domain/practiceMotivation';
import type { CreateStudyAssignmentInput } from '../domain/studyAssignments';
import { MAX_STREAK_SHIELDS, type StreakEvaluation } from '../domain/streak';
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

interface WeeklyRewardsSheetProps {
  open: boolean;
  onClose: () => void;
  weeklyEval: WeeklyIeltsProgress;
  realTestEval: WeeklyRealTestProgress;
  streakEval: StreakEvaluation;
  onChangeRealTestTarget: (target: WeeklyRealTestTarget | null) => void;
}

function WeeklyRewardsSheet({
  open,
  onClose,
  weeklyEval,
  realTestEval,
  streakEval,
  onChangeRealTestTarget
}: WeeklyRewardsSheetProps) {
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

  const statusMsg = getWeeklyIeltsStatusMessage(weeklyEval);
  const hasFullShield = (streakEval.stats.streakShields ?? 0) >= MAX_STREAK_SHIELDS;
  const comboAlreadyAwardedToday =
    streakEval.stats.lastComboBonusDate === weeklyEval.todayStudyDate;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        if (open) onClose();
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="study-sheet-dialog m-0 mt-auto sm:m-auto w-full max-w-[480px] max-h-[88dvh] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl p-0 overflow-hidden"
    >
      {open && (
        <div
          style={{ paddingBottom: 'max(16px, var(--sab))' }}
          className="flex flex-col max-h-[88dvh]"
        >
          <div className="pt-2.5 pb-1 flex justify-center sm:hidden shrink-0">
            <span className="w-9 h-1 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
          </div>

          <div className="px-5 pt-2 sm:pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
            <h1 id={titleId} className="text-base font-extrabold text-slate-900 dark:text-white">
              Mục tiêu &amp; 3 mức thưởng
            </h1>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300 transition active:scale-95"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="px-5 py-4 space-y-4 overflow-y-auto">
            {/* 3-Tier Live Summary */}
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded-2xl bg-orange-50/80 dark:bg-orange-950/35 border border-orange-200/75 dark:border-orange-800/50 space-y-0.5">
                <div className="inline-flex items-center justify-center gap-1 text-sm font-extrabold text-orange-700 dark:text-orange-300 tabular-nums">
                  <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{streakEval.stats.streak}d</span>
                </div>
                <div className="text-[10px] font-semibold text-orange-800/80 dark:text-orange-200/80">
                  Streak từ vựng
                </div>
              </div>
              <div className="p-2.5 rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/35 border border-indigo-200/75 dark:border-indigo-800/50 space-y-0.5">
                <div className="inline-flex items-center justify-center gap-1 text-sm font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums">
                  <Star className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {formatPointsVi(weeklyEval.weeklyPoints)}/{weeklyEval.targetPoints}đ
                  </span>
                </div>
                <div className="text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/80 tabular-nums">
                  Tổng {weeklyEval.totalAppStars} Sao
                </div>
              </div>
              <div className="p-2.5 rounded-2xl bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200/75 dark:border-amber-800/50 space-y-0.5">
                <div className="inline-flex items-center justify-center gap-1 text-sm font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
                  <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {realTestEval.completedThisWeek}/{realTestEval.targetPerWeek}
                  </span>
                </div>
                <div className="text-[10px] font-semibold text-amber-800/80 dark:text-amber-200/80 tabular-nums">
                  Tổng {realTestEval.totalCups} Cúp
                </div>
              </div>
            </div>

            {/* Today's Cap & Combo Shield Status */}
            <div className="rounded-2xl p-3.5 bg-slate-50/90 dark:bg-slate-800/70 border border-slate-200/75 dark:border-slate-700/75 space-y-2.5">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-200 leading-relaxed">
                {statusMsg}
              </p>
              <div className="flex items-center justify-between gap-2 text-xs pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                <span className="text-slate-500 dark:text-slate-400">
                  Điểm tính hôm nay (trần {weeklyEval.dailyCapPoints}đ/ngày)
                </span>
                <span className="font-extrabold text-slate-900 dark:text-white tabular-nums shrink-0">
                  {formatPointsVi(weeklyEval.todayPointsCounted)}/{weeklyEval.dailyCapPoints}đ
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                  <span>Combo rèn Khiên bảo vệ</span>
                </span>
                <span
                  className={`font-bold shrink-0 ${
                    comboAlreadyAwardedToday
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : hasFullShield
                        ? 'text-slate-500 dark:text-slate-400'
                        : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {comboAlreadyAwardedToday
                    ? 'Đã nhận hôm nay ✓'
                    : hasFullShield
                      ? 'Khiên đầy 1/1'
                      : 'Ôn từ + 1 bài luyện'}
                </span>
              </div>
            </div>

            {/* Tier-3 Real-Test Cup Weekly Target Selector (Comfortable 44px touch targets) */}
            <div className="rounded-2xl p-3.5 bg-slate-50/90 dark:bg-slate-800/70 border border-slate-200/75 dark:border-slate-700/75 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                  Mục tiêu Đề thật mỗi tuần
                </span>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100/90 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 tabular-nums">
                  Giai đoạn {realTestEval.phase}
                  {realTestEval.targetSource === 'manual' ? ' · Tự chọn' : ' · Tự động'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Tính từ Phiếu trả lời Cambridge và bài Writing giấy (≥ 30 phút). Chuỗi hiện tại:{' '}
                <strong className="text-slate-700 dark:text-slate-200 tabular-nums">
                  {realTestEval.cupStreak} tuần
                </strong>
                .
              </p>
              <div
                className="grid grid-cols-4 gap-2"
                role="group"
                aria-label="Chọn số bài Đề thật mỗi tuần"
              >
                {([null, 2, 3, 4] as const).map((opt) => {
                  const active =
                    opt === null
                      ? realTestEval.targetSource === 'auto'
                      : realTestEval.targetSource === 'manual' &&
                        realTestEval.targetPerWeek === opt;
                  return (
                    <button
                      key={opt === null ? 'auto' : String(opt)}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChangeRealTestTarget(opt)}
                      className={`min-h-[44px] rounded-xl text-xs font-extrabold border transition active:scale-95 tabular-nums ${
                        active
                          ? 'bg-amber-600 border-amber-600 text-white shadow-xs'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-300 dark:hover:border-amber-700'
                      }`}
                    >
                      {opt === null ? 'Tự động' : `${opt} bài`}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* On-demand collapsible rules via native <details> */}
            <details className="kiwi-disclosure rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/70">
              <summary className="px-3.5 py-3 flex items-center justify-between gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 select-none">
                <span>Cách tính điểm 3 mức thưởng</span>
                <ChevronDown
                  className="disclosure-chevron w-4 h-4 text-slate-400 shrink-0 transition-transform"
                  aria-hidden="true"
                />
              </summary>
              <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-slate-100 dark:border-slate-800">
                {[
                  {
                    n: '1',
                    title: '🔥 Streak ngày (Từ vựng FSRS)',
                    desc: 'Ôn thẻ hằng ngày để giữ chuỗi kỷ luật. Học từ + làm 1 bài luyện kỹ năng hoặc đề thật cùng ngày để rèn Khiên bảo vệ.'
                  },
                  {
                    n: '2',
                    title: `⭐ Sao tuần App (${WEEKLY_IELTS_TARGET_POINTS}đ/tuần · trần ${DAILY_IELTS_CAP_POINTS}đ/ngày)`,
                    desc: `Tính từ các bài ngắn trong app: Nghe/Đọc/Cụm từ +1đ · Viết +1.5đ · Nói +2đ. Cần ≥ ${QUALITY_GATE_MIN_ACCURACY_PCT}% đúng (Nói ≥ 1 lượt hoặc ≥ ${SPEAKING_MIN_DURATION_SEC}s).`
                  },
                  {
                    n: '3',
                    title: '🏆 Cúp tuần Đề thật (Độc lập với Sao tuần)',
                    desc: 'Gộp Sách Cambridge (Phiếu trả lời) + Full Writing giấy (nộp ảnh). Mỗi bài quy mô chuẩn ≥ 30 phút = 1 suất.'
                  }
                ].map((step) => (
                  <div key={step.n} className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                      {step.n}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {step.title}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                        {step.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </details>
          </div>

          <div className="px-5 pt-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm transition active:scale-[0.99]"
            >
              Xong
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
  const [rewardsSheetOpen, setRewardsSheetOpen] = useState(false);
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

  const coreAvailableSkills = useMemo<PracticeSkillId[]>(
    () => (writingEnabled ? CORE_SKILL_IDS : CORE_SKILL_IDS.filter((id) => id !== 'writing')),
    [writingEnabled]
  );

  const recommendedId = useMemo(
    () => getRecommendedPracticeSkill(history, studyDateStr, availableSkills),
    [history, studyDateStr, availableSkills]
  );
  const recommendedMeta = PRACTICE_SKILL_META[recommendedId];
  const recommendedStyle = SKILL_STYLE[recommendedId];
  const coreDoneTodayCount = useMemo(
    () => countCompletedToday(history, studyDateStr, coreAvailableSkills),
    [history, studyDateStr, coreAvailableSkills]
  );

  const collocRecord = history.colloc;
  const collocDoneToday = collocRecord?.lastPracticedDate === studyDateStr;
  const hasBookSheetWip = useMemo(() => Boolean(readBookSheetWip()), []);
  const hasAssignments = assignments.length > 0;

  const assignmentsSection = (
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
  );

  return (
    <main className="flex-1 overflow-y-auto no-scrollbar px-4 pt-3 pb-8 space-y-4">
      {/* 1. Compact Weekly Progress Strip (Details & 3-tier settings live in Bottom Sheet) */}
      <WeeklyIeltsCard
        weeklyEval={weeklyEval}
        onSelectSkill={onSelectSkill}
        onOpenDetails={() => setRewardsSheetOpen(true)}
      />

      {/* 2a. When the student has active weekly assignments, prioritize them above the fold */}
      {hasAssignments && assignmentsSection}

      {/* 2b. Primary Hero Action: Today's Recommendation (Immediately visible above the fold) */}
      <section className="rounded-3xl p-4 bg-gradient-to-br from-indigo-50 via-white to-violet-50/70 dark:from-indigo-950/55 dark:via-slate-800/95 dark:to-violet-950/40 border border-indigo-200/80 dark:border-indigo-800/60 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
            Gợi ý hôm nay · {recommendedMeta.durationLabel} · +{formatPointsVi(SKILL_BASE_POINTS[recommendedId])}đ
          </span>
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
            {coreDoneTodayCount}/{coreAvailableSkills.length} kỹ năng hôm nay
          </span>
        </div>

        <div className="flex items-center gap-3">
          <div
            className={`w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 ${recommendedStyle.iconBg} ${recommendedStyle.iconText}`}
          >
            {renderSkillIcon(recommendedId, 'w-6 h-6')}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-lg font-extrabold text-slate-900 dark:text-white leading-tight truncate">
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
            className="shrink-0 min-h-[42px] px-4 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm shadow-indigo-500/20 transition active:scale-95"
          >
            Bắt đầu →
          </button>
        </div>
      </section>

      {/* 3. Balanced 2x2 Grid: 4 Core Skills */}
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
                className={`p-3.5 rounded-3xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 text-left flex flex-col justify-between min-h-[132px] shadow-2xs transition ${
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
                  ) : doneThisWeek ? (
                    <span
                      aria-label={`Đã đạt tuần này, luyện thêm cộng ${formatPointsVi(basePts)} điểm`}
                      className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 text-[11px] font-extrabold tabular-nums whitespace-nowrap"
                    >
                      <Check className="w-3 h-3 shrink-0" strokeWidth={2.8} aria-hidden="true" />
                      <span>+{formatPointsVi(basePts)}đ</span>
                    </span>
                  ) : (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold tabular-nums whitespace-nowrap ${
                        isBonusWeight
                          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60'
                          : 'bg-slate-100 dark:bg-slate-700/70 text-slate-500 dark:text-slate-300'
                      }`}
                    >
                      +{formatPointsVi(basePts)}đ
                    </span>
                  )}
                </div>

                <div className="mt-3 space-y-2">
                  <div className="min-w-0">
                    <span className="text-base font-extrabold text-slate-900 dark:text-white block leading-tight">
                      {meta.label}
                    </span>
                    {meta.subtitle && (
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block truncate mt-0.5">
                        {meta.subtitle}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
                    <span className="whitespace-nowrap">{meta.durationLabel}</span>
                    {!disabled && record.sessionsCount > 0 && (
                      <span className="shrink-0 whitespace-nowrap">{record.sessionsCount} lượt</span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. Unified Real-Test Challenge Card (Cambridge Answer Sheet + Weekly Cup Progress) */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Thử thách Đề thật
          </h3>
          <button
            type="button"
            onClick={() => setRewardsSheetOpen(true)}
            aria-label={`Chỉnh mục tiêu Đề thật, hiện tại ${realTestEval.targetPerWeek} bài mỗi tuần`}
            className="min-h-[28px] px-2 -mr-2 rounded-lg text-[11px] font-bold text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 inline-flex items-center gap-1 tabular-nums transition"
          >
            <span>Mục tiêu: {realTestEval.targetPerWeek} bài/tuần</span>
            <SlidersHorizontal className="w-3 h-3 shrink-0" aria-hidden="true" />
          </button>
        </div>

        <div
          className={`rounded-3xl border shadow-sm overflow-hidden transition-colors ${
            realTestEval.goalReached
              ? 'bg-gradient-to-br from-amber-50/90 via-white to-teal-50/60 dark:from-amber-950/35 dark:via-slate-800/95 dark:to-teal-950/30 border-amber-300/80 dark:border-amber-700/70'
              : 'bg-gradient-to-br from-teal-50 via-white to-amber-50/60 dark:from-teal-950/45 dark:via-slate-800/95 dark:to-amber-950/20 border-teal-200/90 dark:border-teal-800/70'
          }`}
        >
          <button
            type="button"
            onClick={() => onOpenBookSheet(null)}
            className="w-full p-4 flex items-center justify-between gap-3 text-left transition active:scale-[0.99]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl border bg-teal-600 border-teal-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                <ClipboardCheck className="w-5 h-5" strokeWidth={2.2} aria-hidden="true" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Phiếu trả lời Sách Cambridge
                  </span>
                  {hasBookSheetWip && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold shrink-0">
                      Đang làm dở
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-semibold text-teal-800/85 dark:text-teal-300/90 block leading-snug">
                  Cam 18–21 (16 đề) · Bấm giờ chuẩn thi · Tự chấm &amp; vá lỗi
                </span>
              </div>
            </div>

            <ChevronRight className="w-4 h-4 text-teal-700 dark:text-teal-300 shrink-0" aria-hidden="true" />
          </button>

          <div className="px-4 py-2.5 bg-white/65 dark:bg-slate-900/45 border-t border-teal-200/60 dark:border-slate-700/70 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-extrabold text-slate-700 dark:text-slate-200 tabular-nums">
                <Trophy
                  className={`w-3.5 h-3.5 shrink-0 ${
                    realTestEval.goalReached
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-teal-600 dark:text-teal-400'
                  }`}
                  aria-hidden="true"
                />
                <span>
                  Cúp tuần: {realTestEval.completedThisWeek}/{realTestEval.targetPerWeek} bài
                </span>
              </span>
              <span className="font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                {realTestEval.goalReached
                  ? 'Đạt Cúp ✓'
                  : `Chuỗi ${realTestEval.cupStreak} tuần`}
              </span>
            </div>

            <div className="w-full h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-700/80 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  realTestEval.goalReached
                    ? 'bg-gradient-to-r from-amber-500 to-orange-500'
                    : 'bg-gradient-to-r from-teal-500 to-emerald-500'
                }`}
                style={{
                  width: `${Math.max(realTestEval.completedThisWeek > 0 ? 8 : 0, realTestEval.progressPct)}%`
                }}
              />
            </div>

            <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
              Tính từ Phiếu Cambridge &amp; Writing giấy (≥ 30 phút)
            </p>
          </div>
        </div>
      </section>

      {/* 5. Compact Empty Assignments Prompt (tucked cleanly below core practice when empty) */}
      {!hasAssignments && assignmentsSection}

      {/* 6. Secondary Row: Cụm từ & Họ từ */}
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

      <WeeklyRewardsSheet
        open={rewardsSheetOpen}
        onClose={() => setRewardsSheetOpen(false)}
        weeklyEval={weeklyEval}
        realTestEval={realTestEval}
        streakEval={streakEval}
        onChangeRealTestTarget={onChangeRealTestTarget}
      />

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
