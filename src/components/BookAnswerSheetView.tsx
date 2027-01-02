import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Flag,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  X
} from 'lucide-react';
import {
  BLANK_SHEET_PRESETS,
  BOOK_QUESTION_TYPE_META,
  BOOK_QUESTION_TYPE_ORDER,
  buildBlankTimedSheet,
  buildBookSubSection,
  checkWordLimit,
  clearBookSheetWip,
  computeElapsedSeconds,
  formatTimerMmSs,
  getAvailableSlicesForSection,
  gradeBookSection,
  readBookSheetWip,
  resolveBookRepairDrill,
  saveBookSheetWip,
  WORD_LIMIT_PRESETS,
  type BlankSheetBlockConfig,
  type BlankSheetPresetId,
  type BookAnswerKeyItem,
  type BookPack,
  type BookQuestionType,
  type BookRepairDrillTarget,
  type BookSectionGradeResult,
  type BookSectionSheet,
  type BookSheetWipDraft,
  type BookVocabItem,
  type SelfCheckStatus
} from '../domain/bookAnswerSheet';
import {
  BOOK_PACK_MANIFEST,
  DEMO_CALIBRATION_PACK,
  loadBookPack
} from '../data/books/index';
import type { PracticeSessionInput, PracticeSessionRewardDelta } from '../domain/practiceMotivation';
import type { AssignmentCompletionInput } from '../storage/repository';
import type { StudyAssignment } from '../types/vocab';

interface BookAnswerSheetViewProps {
  initialAssignment?: StudyAssignment | null;
  onCompleteStandalone: (
    skill: 'reading' | 'listening',
    result: Omit<PracticeSessionInput, 'skill'>
  ) => Promise<PracticeSessionRewardDelta | null>;
  onCompleteAssignment?: (
    assignmentId: string,
    input: AssignmentCompletionInput
  ) => Promise<void>;
  onSaveMistakeVocab: (
    items: BookVocabItem[],
    skill: 'reading' | 'listening',
    sourceLabel: string
  ) => Promise<number>;
  onLaunchRepairDrill?: (target: BookRepairDrillTarget) => void;
  onClose: () => void;
  onToast?: (msg: string) => void;
}

type SheetViewMode = 'picker' | 'active' | 'self_check' | 'results';
type ReviewFilter = 'all' | 'wrong' | 'flagged';

const QUICK_BOOK_LABELS = [
  'Cambridge 16',
  'Cambridge 17',
  'Cambridge 18',
  'Cambridge 19',
  'Cambridge 20',
  'Cambridge 21'
];

interface GroupedQuestions {
  key: string;
  label: string;
  questionType: BookQuestionType;
  wordLimit?: string;
  multiSelect?: number;
  items: BookAnswerKeyItem[];
}

function groupSheetItems(items: readonly BookAnswerKeyItem[]): GroupedQuestions[] {
  const groups: GroupedQuestions[] = [];
  for (const item of items) {
    const label =
      item.groupLabel || BOOK_QUESTION_TYPE_META[item.questionType].label;
    const prev = groups[groups.length - 1];
    if (
      prev &&
      prev.label === label &&
      prev.questionType === item.questionType &&
      prev.wordLimit === item.wordLimit &&
      prev.multiSelect === item.multiSelect
    ) {
      prev.items.push(item);
    } else {
      groups.push({
        key: `grp_${item.questionNumber}_${item.questionType}`,
        label,
        questionType: item.questionType,
        wordLimit: item.wordLimit,
        multiSelect: item.multiSelect,
        items: [item]
      });
    }
  }
  return groups;
}

function toggleMultiSelectLetter(current: string, letter: string, maxChoices: number): string {
  const existing = current
    ? current
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    : [];
  const target = letter.toUpperCase();
  if (existing.includes(target)) {
    return existing.filter((x) => x !== target).sort().join(',');
  }
  if (existing.length >= maxChoices) {
    // Replace oldest selection so user doesn't feel stuck
    return [...existing.slice(1), target].sort().join(',');
  }
  return [...existing, target].sort().join(',');
}

function formatBandVi(band: number): string {
  return Number.isInteger(band) ? `${band}.0` : band.toFixed(1);
}

export function BookAnswerSheetView({
  initialAssignment = null,
  onCompleteStandalone,
  onCompleteAssignment,
  onSaveMistakeVocab,
  onLaunchRepairDrill,
  onClose,
  onToast
}: BookAnswerSheetViewProps) {
  const [mode, setMode] = useState<SheetViewMode>('picker');
  const [wipPreview, setWipPreview] = useState<BookSheetWipDraft | null>(() => readBookSheetWip());

  // Picker state
  const [blankSkill, setBlankSkill] = useState<'reading' | 'listening'>(() =>
    initialAssignment?.skill === 'listening' ? 'listening' : 'reading'
  );
  const [blankPresetId, setBlankPresetId] = useState<BlankSheetPresetId>(() =>
    initialAssignment?.skill === 'listening' ? 'l-full' : 'r-p1'
  );
  const [blankBookTitle, setBlankBookTitle] = useState<string>(
    () => initialAssignment?.bookRef ?? ''
  );
  const [showCustomBlocks, setShowCustomBlocks] = useState(false);
  const [customBlocks, setCustomBlocks] = useState<BlankSheetBlockConfig[]>(() => {
    const preset = BLANK_SHEET_PRESETS.find((p) => p.id === (initialAssignment?.skill === 'listening' ? 'l-full' : 'r-p1'))!;
    return preset.defaultBlocks.map((b, i) => ({ ...b, id: `blk_${i}` }));
  });
  const [selectedPack, setSelectedPack] = useState<BookPack | null>(null);
  const [selectedPackTest, setSelectedPackTest] = useState<number>(1);
  const [selectedPackSkill, setSelectedPackSkill] = useState<'reading' | 'listening'>(() =>
    initialAssignment?.skill === 'listening' ? 'listening' : 'reading'
  );
  const [loadingPackId, setLoadingPackId] = useState<string | null>(null);

  // Active sheet state
  const [activeSheet, setActiveSheet] = useState<BookSectionSheet | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [flagged, setFlagged] = useState<number[]>([]);
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null);
  const [elapsedBeforePauseSec, setElapsedBeforePauseSec] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);

  // Self-check & Results state
  const [selfCheckMap, setSelfCheckMap] = useState<Record<number, SelfCheckStatus>>({});
  const [officialKeyOverrides, setOfficialKeyOverrides] = useState<Record<number, string>>({});
  const [gradeResult, setGradeResult] = useState<BookSectionGradeResult | null>(null);
  const [rewardDelta, setRewardDelta] = useState<PracticeSessionRewardDelta | null>(null);
  const [assignmentSaved, setAssignmentSaved] = useState(false);
  const [finalElapsedSec, setFinalElapsedSec] = useState(0);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('wrong');
  const [savingResult, setSavingResult] = useState(false);

  // Vocab saving state
  const [manualVocabList, setManualVocabList] = useState<BookVocabItem[]>([]);
  const [selectedVocabKeys, setSelectedVocabKeys] = useState<Set<string>>(new Set());
  const [vocabWord, setVocabWord] = useState('');
  const [vocabMeaning, setVocabMeaning] = useState('');
  const [vocabParaphrase, setVocabParaphrase] = useState('');
  const [savingVocab, setSavingVocab] = useState(false);
  const [savedVocabCount, setSavedVocabCount] = useState<number | null>(null);

  const questionRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const inputRefs = useRef<Record<number, HTMLInputElement | null>>({});

  // Sync preset blocks when switching skill or preset
  const handleSelectBlankSkill = (skill: 'reading' | 'listening') => {
    setBlankSkill(skill);
    const nextPresetId: BlankSheetPresetId = skill === 'reading' ? 'r-p1' : 'l-p1';
    setBlankPresetId(nextPresetId);
    const preset = BLANK_SHEET_PRESETS.find((p) => p.id === nextPresetId)!;
    setCustomBlocks(preset.defaultBlocks.map((b, i) => ({ ...b, id: `blk_${i}_${Date.now()}` })));
  };

  const handleSelectBlankPreset = (presetId: BlankSheetPresetId) => {
    setBlankPresetId(presetId);
    const preset = BLANK_SHEET_PRESETS.find((p) => p.id === presetId)!;
    setCustomBlocks(preset.defaultBlocks.map((b, i) => ({ ...b, id: `blk_${i}_${Date.now()}` })));
  };

  // Timer tick (wall-clock anchored so iOS Safari lock screen never drifts)
  useEffect(() => {
    if (mode !== 'active' || !isRunning) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [mode, isRunning]);

  const buildDraftSnapshot = useCallback(
    (overrides?: Partial<BookSheetWipDraft>): BookSheetWipDraft | null => {
      if (!activeSheet) return null;
      return {
        sheet: activeSheet,
        answers,
        flagged,
        startedAtMs,
        elapsedBeforePauseSec,
        isRunning,
        assignmentId: initialAssignment?.id ?? null,
        savedAtMs: Date.now(),
        ...overrides
      };
    },
    [activeSheet, answers, elapsedBeforePauseSec, flagged, initialAssignment?.id, isRunning, startedAtMs]
  );

  // Auto-save WIP draft while active
  useEffect(() => {
    if (mode !== 'active' || !activeSheet) return;
    const draft = buildDraftSnapshot();
    if (draft) saveBookSheetWip(draft);
  }, [activeSheet, answers, buildDraftSnapshot, elapsedBeforePauseSec, flagged, isRunning, mode, startedAtMs]);

  // Persist WIP on background / screen lock
  useEffect(() => {
    if (mode !== 'active' || !activeSheet) return;
    const persist = () => {
      setNowTick(Date.now());
      const draft = buildDraftSnapshot();
      if (draft) saveBookSheetWip(draft);
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') persist();
      else setNowTick(Date.now());
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', persist);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', persist);
    };
  }, [activeSheet, buildDraftSnapshot, mode]);

  const currentElapsedSec = useMemo(() => {
    if (!activeSheet) return 0;
    return computeElapsedSeconds(
      {
        sheet: activeSheet,
        answers,
        flagged,
        startedAtMs,
        elapsedBeforePauseSec,
        isRunning,
        savedAtMs: nowTick
      },
      nowTick
    );
  }, [activeSheet, answers, elapsedBeforePauseSec, flagged, isRunning, nowTick, startedAtMs]);

  const totalAllowedSec = useMemo(() => {
    if (!activeSheet) return 0;
    return (activeSheet.recommendedMinutes + (activeSheet.transferMinutes ?? 0)) * 60;
  }, [activeSheet]);

  const mainAudioSec = activeSheet ? activeSheet.recommendedMinutes * 60 : 0;
  const isInTransferPhase =
    Boolean(activeSheet?.transferMinutes) && currentElapsedSec >= mainAudioSec;
  const remainingSec = Math.max(0, totalAllowedSec - currentElapsedSec);
  const isOverTime = totalAllowedSec > 0 && currentElapsedSec > totalAllowedSec;

  const answeredCount = useMemo(() => {
    if (!activeSheet) return 0;
    return activeSheet.items.filter((it) => Boolean((answers[it.questionNumber] ?? '').trim())).length;
  }, [activeSheet, answers]);

  const totalCount = activeSheet?.items.length ?? 0;
  const unansweredCount = Math.max(0, totalCount - answeredCount);
  const groupedItems = useMemo(
    () => (activeSheet ? groupSheetItems(activeSheet.items) : []),
    [activeSheet]
  );

  const textQuestionNumbers = useMemo(() => {
    if (!activeSheet) return [];
    return activeSheet.items
      .filter((it) => it.questionType === 'gap_fill' || it.questionType === 'note_completion')
      .map((it) => it.questionNumber);
  }, [activeSheet]);

  const startFreshSheet = (sheet: BookSectionSheet) => {
    const now = Date.now();
    setActiveSheet(sheet);
    setAnswers({});
    setFlagged([]);
    setStartedAtMs(now);
    setElapsedBeforePauseSec(0);
    setIsRunning(true);
    setNowTick(now);
    setConfirmSubmitOpen(false);
    setSelfCheckMap({});
    setOfficialKeyOverrides({});
    setGradeResult(null);
    setRewardDelta(null);
    setAssignmentSaved(false);
    setManualVocabList([]);
    setSelectedVocabKeys(new Set());
    setSavedVocabCount(null);
    setMode('active');
    saveBookSheetWip({
      sheet,
      answers: {},
      flagged: [],
      startedAtMs: now,
      elapsedBeforePauseSec: 0,
      isRunning: true,
      assignmentId: initialAssignment?.id ?? null,
      savedAtMs: now
    });
  };

  const handleResumeWip = () => {
    if (!wipPreview) return;
    const now = Date.now();
    setActiveSheet(wipPreview.sheet);
    setAnswers(wipPreview.answers);
    setFlagged(wipPreview.flagged);
    setElapsedBeforePauseSec(wipPreview.elapsedBeforePauseSec);
    setStartedAtMs(wipPreview.isRunning ? wipPreview.startedAtMs ?? now : null);
    setIsRunning(wipPreview.isRunning);
    setNowTick(now);
    setConfirmSubmitOpen(false);
    setMode('active');
  };

  const handleDiscardWip = () => {
    clearBookSheetWip();
    setWipPreview(null);
    onToast?.('Đã hủy nháp phiếu trả lời.');
  };

  const handleToggleTimer = () => {
    const now = Date.now();
    if (isRunning) {
      const elapsed = computeElapsedSeconds(
        {
          sheet: activeSheet!,
          answers,
          flagged,
          startedAtMs,
          elapsedBeforePauseSec,
          isRunning: true,
          savedAtMs: now
        },
        now
      );
      setElapsedBeforePauseSec(elapsed);
      setStartedAtMs(null);
      setIsRunning(false);
      setNowTick(now);
    } else {
      setStartedAtMs(now);
      setIsRunning(true);
      setNowTick(now);
    }
  };

  const handleSaveAndBackToPicker = () => {
    const now = Date.now();
    const elapsed = currentElapsedSec;
    if (activeSheet) {
      const pausedDraft: BookSheetWipDraft = {
        sheet: activeSheet,
        answers,
        flagged,
        startedAtMs: null,
        elapsedBeforePauseSec: elapsed,
        isRunning: false,
        assignmentId: initialAssignment?.id ?? null,
        savedAtMs: now
      };
      saveBookSheetWip(pausedDraft);
      setWipPreview(pausedDraft);
      onToast?.('Đã lưu tạm tiến độ & tạm dừng đồng hồ.');
    }
    setIsRunning(false);
    setStartedAtMs(null);
    setElapsedBeforePauseSec(elapsed);
    setMode('picker');
  };

  const handleOpenBookPack = async (bookId: string) => {
    setLoadingPackId(bookId);
    try {
      const pack = await loadBookPack(bookId);
      if (!pack) {
        onToast?.('Cuốn sách này chưa có dữ liệu đáp án — hãy dùng Phiếu trắng bấm giờ.');
        return;
      }
      setSelectedPack(pack);
      const firstTest = pack.sections.find((s) => s.testNumber > 0)?.testNumber ?? 1;
      setSelectedPackTest(firstTest);
    } finally {
      setLoadingPackId(null);
    }
  };

  const setAnswer = (qNum: number, val: string) => {
    setAnswers((prev) => ({ ...prev, [qNum]: val }));
  };

  const toggleFlag = (qNum: number) => {
    setFlagged((prev) =>
      prev.includes(qNum) ? prev.filter((n) => n !== qNum) : [...prev, qNum]
    );
  };

  const scrollToQuestion = (qNum: number) => {
    const el = questionRefs.current[qNum];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const persistCompletion = async (
    sheet: BookSectionSheet,
    graded: BookSectionGradeResult,
    elapsedSec: number
  ) => {
    if (sheet.isDemo) {
      // Demo calibration sheet does NOT inflate official Weekly IELTS Goal points
      return;
    }
    setSavingResult(true);
    try {
      if (initialAssignment && onCompleteAssignment) {
        await onCompleteAssignment(initialAssignment.id, {
          correctCount: graded.correctCount,
          totalCount: graded.totalCount,
          errorTags: graded.suggestedErrorTags,
          selfReflection: `Làm qua Phiếu trả lời (${sheet.label}) · ${formatTimerMmSs(elapsedSec)}${
            graded.estimatedBand !== null ? ` · Band ~${formatBandVi(graded.estimatedBand)}` : ''
          }`
        });
        setAssignmentSaved(true);
      } else {
        const answeredCountInSheet = sheet.items.filter((it) =>
          Boolean((answers[it.questionNumber] ?? '').trim())
        ).length;
        const delta = await onCompleteStandalone(sheet.skill, {
          totalItems: graded.totalCount,
          correctItems: graded.correctCount,
          durationSec: Math.max(1, elapsedSec),
          plannedMinutes: sheet.recommendedMinutes,
          answeredItems: answeredCountInSheet,
          isExternalProof: true
        });
        setRewardDelta(delta);
      }
    } finally {
      setSavingResult(false);
    }
  };

  const finalizeGrade = async (
    sheet: BookSectionSheet,
    elapsedSec: number,
    scMap?: Record<number, SelfCheckStatus>,
    keyOverrides?: Record<number, string>
  ) => {
    const graded = gradeBookSection(sheet, answers, {
      selfCheckMap: scMap,
      officialKeyOverrides: keyOverrides,
      flagged
    });
    setGradeResult(graded);
    setFinalElapsedSec(elapsedSec);
    setSelectedVocabKeys(new Set(graded.missedVocabItems.map((v) => v.word.toLowerCase())));
    setReviewFilter(graded.correctCount < graded.totalCount ? 'wrong' : 'all');
    setIsRunning(false);
    setStartedAtMs(null);
    clearBookSheetWip();
    setWipPreview(null);
    setMode('results');
    await persistCompletion(sheet, graded, elapsedSec);
  };

  const handleRequestSubmit = () => {
    if (!activeSheet) return;
    if (unansweredCount > 0 && !confirmSubmitOpen) {
      setConfirmSubmitOpen(true);
      return;
    }
    setConfirmSubmitOpen(false);
    const elapsed = currentElapsedSec;
    setElapsedBeforePauseSec(elapsed);
    setIsRunning(false);
    setStartedAtMs(null);

    if (activeSheet.isBlankSelfCheck) {
      const initialChecks: Record<number, SelfCheckStatus> = {};
      for (const it of activeSheet.items) {
        initialChecks[it.questionNumber] = (answers[it.questionNumber] ?? '').trim()
          ? 'correct'
          : 'unanswered';
      }
      setSelfCheckMap(initialChecks);
      setFinalElapsedSec(elapsed);
      setMode('self_check');
      return;
    }
    void finalizeGrade(activeSheet, elapsed);
  };

  const handleAddManualVocab = () => {
    const word = vocabWord.trim();
    const meaningVi = vocabMeaning.trim();
    if (!word || !meaningVi) {
      onToast?.('Nhập đủ từ tiếng Anh và nghĩa tiếng Việt nhé.');
      return;
    }
    const key = word.toLowerCase();
    const item: BookVocabItem = {
      word,
      meaningVi,
      ...(vocabParaphrase.trim() ? { paraphraseInQuestion: vocabParaphrase.trim() } : {})
    };
    setManualVocabList((prev) =>
      prev.some((v) => v.word.toLowerCase() === key) ? prev : [...prev, item]
    );
    setSelectedVocabKeys((prev) => new Set([...prev, key]));
    setVocabWord('');
    setVocabMeaning('');
    setVocabParaphrase('');
  };

  const allSaveableVocab = useMemo(() => {
    const seen = new Set<string>();
    const combined: BookVocabItem[] = [];
    for (const v of [...(gradeResult?.missedVocabItems ?? []), ...manualVocabList]) {
      const k = v.word.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        combined.push(v);
      }
    }
    return combined;
  }, [gradeResult?.missedVocabItems, manualVocabList]);

  const handleSaveSelectedVocab = async () => {
    if (!activeSheet) return;
    const chosen = allSaveableVocab.filter((v) => selectedVocabKeys.has(v.word.toLowerCase()));
    if (chosen.length === 0) return;
    setSavingVocab(true);
    try {
      const added = await onSaveMistakeVocab(chosen, activeSheet.skill, activeSheet.label);
      setSavedVocabCount(added);
    } finally {
      setSavingVocab(false);
    }
  };

  const targetDeckName =
    activeSheet?.skill === 'listening'
      ? 'Cam Listening — Spelling & Traps'
      : 'Cam Reading — Paraphrases';

  // --- Screen 1: Picker / Setup ---
  if (mode === 'picker') {
    const skillPresets = BLANK_SHEET_PRESETS.filter((p) => p.skill === blankSkill);

    return (
      <div className="flex flex-col h-[100dvh] bg-slate-50 dark:bg-slate-900">
        <header className="shrink-0 sticky top-0 z-20 px-4 py-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200/80 dark:border-slate-800 flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Quay lại"
            className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 active:scale-95 transition"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
              Phiếu trả lời Sách Cambridge
            </h1>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
              {initialAssignment
                ? `Bài giao: ${initialAssignment.title}`
                : 'Bấm giờ chuẩn thi · Chấm 9 dạng câu · Lưu từ sai FSRS'}
            </p>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 pb-10 space-y-4">
          {/* Resume WIP banner */}
          {wipPreview && (
            <section className="rounded-3xl p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-300/80 dark:border-amber-800/70 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-amber-800 dark:text-amber-300">
                    Đang có phiếu làm dở
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                    {wipPreview.sheet.label}
                  </div>
                  <div className="text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums mt-0.5">
                    {
                      wipPreview.sheet.items.filter((it) =>
                        Boolean((wipPreview.answers[it.questionNumber] ?? '').trim())
                      ).length
                    }
                    /{wipPreview.sheet.items.length} câu · Đã chạy{' '}
                    {formatTimerMmSs(computeElapsedSeconds(wipPreview))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDiscardWip}
                  aria-label="Hủy nháp"
                  className="p-2 rounded-xl text-slate-500 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <button
                type="button"
                onClick={handleResumeWip}
                className="w-full min-h-[44px] rounded-2xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-extrabold transition active:scale-[0.98]"
              >
                Tiếp tục làm bài →
              </button>
            </section>
          )}

          {/* Selected Book Pack Section List */}
          {selectedPack && (() => {
            const isMultiTestPack = selectedPack.sections.some((s) => s.testNumber > 0 && s.items.length === 40);
            const testNumbers = Array.from(
              new Set(selectedPack.sections.filter((s) => s.testNumber > 0).map((s) => s.testNumber))
            ).sort((a, b) => a - b);
            const matchedFullSection = isMultiTestPack
              ? selectedPack.sections.find(
                  (s) => s.testNumber === selectedPackTest && s.skill === selectedPackSkill
                ) ?? null
              : null;
            const slices = matchedFullSection ? getAvailableSlicesForSection(matchedFullSection) : [];

            return (
              <section className="rounded-3xl p-4 bg-white dark:bg-slate-800/95 border border-indigo-200 dark:border-indigo-800/70 shadow-sm space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {selectedPack.bookTitle}
                    </div>
                    {selectedPack.disclaimerVi && (
                      <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300 mt-1 leading-relaxed">
                        {selectedPack.disclaimerVi}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedPack(null)}
                    className="p-1.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300"
                    aria-label="Đóng danh sách"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                {isMultiTestPack ? (
                  <div className="space-y-3">
                    {/* Test tabs */}
                    <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-900">
                      {testNumbers.map((tNum) => {
                        const active = tNum === selectedPackTest;
                        return (
                          <button
                            key={tNum}
                            type="button"
                            onClick={() => setSelectedPackTest(tNum)}
                            className={`min-h-[38px] rounded-xl text-xs font-extrabold tabular-nums transition ${
                              active
                                ? 'bg-indigo-600 text-white shadow-xs'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            Test {tNum}
                          </button>
                        );
                      })}
                    </div>

                    {/* Skill toggle */}
                    <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-900 gap-1">
                      <button
                        type="button"
                        onClick={() => setSelectedPackSkill('reading')}
                        className={`min-h-[40px] rounded-xl text-xs font-extrabold transition ${
                          selectedPackSkill === 'reading'
                            ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        📖 Reading (Đọc)
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedPackSkill('listening')}
                        className={`min-h-[40px] rounded-xl text-xs font-extrabold transition ${
                          selectedPackSkill === 'listening'
                            ? 'bg-white dark:bg-slate-700 text-sky-700 dark:text-sky-300 shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        🎧 Listening (Nghe)
                      </button>
                    </div>

                    {/* Slice cards */}
                    {matchedFullSection && (
                      <div className="space-y-2">
                        {slices.map((slice) => (
                          <button
                            key={slice.id}
                            type="button"
                            onClick={() => startFreshSheet(buildBookSubSection(matchedFullSection, slice.id))}
                            className="w-full min-h-[52px] px-4 py-3 rounded-2xl bg-indigo-50/70 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 border border-indigo-200/80 dark:border-indigo-800/60 flex items-center justify-between gap-2 text-left transition active:scale-[0.98]"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-bold text-slate-900 dark:text-white">
                                  {slice.label}
                                </span>
                                {slice.badge && (
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
                                    {slice.badge}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums mt-0.5">
                                {slice.recommendedMinutes} phút
                                {slice.transferMinutes ? ` + ${slice.transferMinutes}p transfer` : ''}
                              </div>
                            </div>
                            <span className="text-xs font-extrabold text-indigo-600 dark:text-indigo-400 shrink-0">
                              Mở →
                            </span>
                          </button>
                        ))}
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed px-1 pt-0.5">
                          🏆 Bài quy mô chuẩn ≥30p (Passage 1+2, Full Reading/Listening) tính <strong>1 suất Cúp tuần</strong> — làm nhanh vẫn được tính nếu trả lời ≥50% câu. Các bài lẻ 20p dùng khởi động chuẩn nhịp thi.
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {selectedPack.sections.map((sec) => (
                      <button
                        key={sec.sectionId}
                        type="button"
                        onClick={() => startFreshSheet(sec)}
                        className="w-full min-h-[52px] px-4 py-3 rounded-2xl bg-indigo-50/70 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 border border-indigo-200/80 dark:border-indigo-800/60 flex items-center justify-between gap-2 text-left transition active:scale-[0.98]"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {sec.label}
                          </div>
                          <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
                            {sec.items.length} câu · {sec.recommendedMinutes} phút
                            {sec.transferMinutes ? ` + ${sec.transferMinutes}p` : ''}
                          </div>
                        </div>
                        <span className="text-xs font-extrabold text-indigo-600 dark:text-indigo-400 shrink-0">
                          Mở →
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            );
          })()}

          {/* Primary Card: Blank Timed Sheet */}
          <section className="rounded-3xl p-4 bg-white dark:bg-slate-800/95 border border-slate-200/85 dark:border-slate-700/80 shadow-sm space-y-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
                  Dùng ngay
                </span>
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Phiếu trắng bấm giờ (Tự chấm)
                </h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Dùng song song với mọi sách giấy Cambridge. Làm xong tự tick Đúng/Sai theo đáp án cuối sách — app vẫn thống kê lỗi theo dạng & lưu từ sai FSRS.
              </p>
            </div>

            {/* Skill Segmented Control */}
            <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-900 gap-1">
              <button
                type="button"
                onClick={() => handleSelectBlankSkill('reading')}
                className={`min-h-[42px] rounded-xl text-xs font-extrabold transition ${
                  blankSkill === 'reading'
                    ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                📖 Reading (Đọc)
              </button>
              <button
                type="button"
                onClick={() => handleSelectBlankSkill('listening')}
                className={`min-h-[42px] rounded-xl text-xs font-extrabold transition ${
                  blankSkill === 'listening'
                    ? 'bg-white dark:bg-slate-700 text-sky-700 dark:text-sky-300 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                🎧 Listening (Nghe)
              </button>
            </div>

            {/* Presets */}
            <div className="flex flex-wrap gap-2">
              {skillPresets.map((p) => {
                const active = p.id === blankPresetId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectBlankPreset(p.id)}
                    className={`min-h-[40px] px-3.5 rounded-2xl border text-xs font-extrabold tabular-nums transition active:scale-95 ${
                      active
                        ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                        : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {p.shortLabel}
                  </button>
                );
              })}
            </div>

            {/* Optional Book Label */}
            <div className="space-y-2">
              <label
                htmlFor="sheet-book-label"
                className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block"
              >
                Tên sách / Test (tùy chọn)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_BOOK_LABELS.map((ref) => {
                  const active = blankBookTitle === ref;
                  return (
                    <button
                      key={ref}
                      type="button"
                      onClick={() => setBlankBookTitle(active ? '' : ref)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                        active
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                          : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {ref.replace('Cambridge ', 'Cam ')}
                    </button>
                  );
                })}
              </div>
              <input
                id="sheet-book-label"
                type="text"
                value={blankBookTitle}
                onChange={(e) => setBlankBookTitle(e.target.value)}
                maxLength={60}
                placeholder="VD: Cambridge 21 · Test 1"
                className="w-full min-h-[44px] px-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {/* Collapsible Custom Block Editor */}
            <div className="border-t border-slate-100 dark:border-slate-700/70 pt-3">
              <button
                type="button"
                onClick={() => setShowCustomBlocks((prev) => !prev)}
                className="w-full flex items-center justify-between text-xs font-extrabold text-slate-700 dark:text-slate-200 py-1"
              >
                <span>Tùy chỉnh dạng câu theo nhóm ({customBlocks.length} nhóm)</span>
                {showCustomBlocks ? (
                  <ChevronUp className="w-4 h-4 text-slate-400" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400" aria-hidden="true" />
                )}
              </button>

              {showCustomBlocks && (
                <div className="mt-2.5 space-y-2.5">
                  {customBlocks.map((blk, idx) => (
                    <div
                      key={blk.id}
                      className="rounded-2xl p-2.5 bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700 space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold text-slate-500 shrink-0">Câu</span>
                        <input
                          type="number"
                          min={1}
                          max={40}
                          value={blk.startQ}
                          onChange={(e) => {
                            const val = Math.max(1, Math.min(40, Number(e.target.value) || 1));
                            setCustomBlocks((prev) =>
                              prev.map((b, i) => (i === idx ? { ...b, startQ: val, endQ: Math.max(val, b.endQ) } : b))
                            );
                          }}
                          className="w-14 min-h-[36px] px-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-center font-bold tabular-nums"
                        />
                        <span className="text-xs text-slate-400">–</span>
                        <input
                          type="number"
                          min={blk.startQ}
                          max={40}
                          value={blk.endQ}
                          onChange={(e) => {
                            const val = Math.max(blk.startQ, Math.min(40, Number(e.target.value) || blk.startQ));
                            setCustomBlocks((prev) =>
                              prev.map((b, i) => (i === idx ? { ...b, endQ: val } : b))
                            );
                          }}
                          className="w-14 min-h-[36px] px-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-center font-bold tabular-nums"
                        />
                        <select
                          value={blk.questionType}
                          onChange={(e) => {
                            const nextType = e.target.value as BookQuestionType;
                            setCustomBlocks((prev) =>
                              prev.map((b, i) =>
                                i === idx
                                  ? {
                                      ...b,
                                      questionType: nextType,
                                      wordLimit:
                                        nextType === 'gap_fill' || nextType === 'note_completion'
                                          ? b.wordLimit || 'ONE WORD ONLY'
                                          : undefined
                                    }
                                  : b
                              )
                            );
                          }}
                          className="flex-1 min-w-0 min-h-[36px] px-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100"
                        >
                          {BOOK_QUESTION_TYPE_ORDER.map((qt) => (
                            <option key={qt} value={qt}>
                              {BOOK_QUESTION_TYPE_META[qt].shortLabel}
                            </option>
                          ))}
                        </select>
                        {customBlocks.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setCustomBlocks((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="Xóa nhóm"
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      {(blk.questionType === 'gap_fill' || blk.questionType === 'note_completion') && (
                        <select
                          value={blk.wordLimit ?? 'ONE WORD ONLY'}
                          onChange={(e) =>
                            setCustomBlocks((prev) =>
                              prev.map((b, i) => (i === idx ? { ...b, wordLimit: e.target.value } : b))
                            )
                          }
                          className="w-full min-h-[36px] px-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300"
                        >
                          {WORD_LIMIT_PRESETS.map((wl) => (
                            <option key={wl} value={wl}>
                              {wl}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={() => {
                      const lastEnd = customBlocks[customBlocks.length - 1]?.endQ ?? 0;
                      const nextStart = Math.min(40, lastEnd + 1);
                      setCustomBlocks((prev) => [
                        ...prev,
                        {
                          id: `blk_${Date.now()}`,
                          startQ: nextStart,
                          endQ: Math.min(40, nextStart + 4),
                          questionType: 'tfng'
                        }
                      ]);
                    }}
                    className="w-full min-h-[38px] rounded-xl border border-dashed border-slate-300 dark:border-slate-600 text-xs font-bold text-slate-600 dark:text-slate-300 inline-flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Thêm nhóm câu</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() =>
                startFreshSheet(
                  buildBlankTimedSheet({
                    presetId: blankPresetId,
                    bookTitle: blankBookTitle,
                    blocks: customBlocks
                  })
                )
              }
              className="w-full min-h-[48px] rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold shadow-sm shadow-indigo-500/20 transition active:scale-[0.98]"
            >
              Bắt đầu bấm giờ →
            </button>
          </section>

          {/* Secondary Section: Book Answer-Key Registry */}
          <section className="rounded-3xl p-4 bg-white dark:bg-slate-800/95 border border-slate-200/85 dark:border-slate-700/80 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Kho Đáp án Sách (Auto-Grade)
                </h2>
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                  Chỉ lưu metadata & đáp án — không lưu bài đọc hay audio bản quyền.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              {BOOK_PACK_MANIFEST.map((pack) => (
                <button
                  key={pack.bookId}
                  type="button"
                  onClick={() => void handleOpenBookPack(pack.bookId)}
                  disabled={loadingPackId === pack.bookId}
                  className={`w-full p-3 rounded-2xl border text-left flex items-center justify-between gap-2 transition ${
                    pack.available
                      ? 'bg-indigo-50/50 hover:bg-indigo-50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800/70'
                      : 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-700/60 opacity-85'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                      {pack.bookTitle}
                    </div>
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {pack.subtitle}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold whitespace-nowrap shrink-0 ${
                      pack.available
                        ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {pack.available ? `${pack.sectionCount} phần` : pack.batchLabel ?? 'Sắp nạp'}
                  </span>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setSelectedPack(DEMO_CALIBRATION_PACK)}
              className="w-full min-h-[42px] rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-extrabold transition active:scale-[0.98]"
            >
              Thử phiếu mẫu (9 dạng câu · Chấm tự động)
            </button>
          </section>
        </main>
      </div>
    );
  }

  // --- Screen 2: Active Answer Sheet ---
  if (mode === 'active' && activeSheet) {
    const activeMilestone = activeSheet.milestones?.find(
      (m) => currentElapsedSec < m.atMinute * 60
    );

    return (
      <div className="flex flex-col h-[100dvh] bg-slate-50 dark:bg-slate-900">
        {/* Sticky Top Header */}
        <header className="shrink-0 sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200/80 dark:border-slate-800 px-3 pt-2.5 pb-2 space-y-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSaveAndBackToPicker}
              aria-label="Lưu tạm & quay lại"
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0 active:scale-95 transition"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </button>

            <div className="min-w-0 flex-1">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                {activeSheet.label}
              </div>
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                {answeredCount}/{totalCount} câu
                {flagged.length > 0 ? ` · ${flagged.length} gắn cờ` : ''}
                {activeSheet.isDemo ? ' · Demo' : ''}
              </div>
            </div>

            {/* Wall-Clock Timer Pill */}
            <button
              type="button"
              onClick={handleToggleTimer}
              aria-label={isRunning ? 'Tạm dừng đồng hồ' : 'Tiếp tục đồng hồ'}
              className={`min-h-[38px] px-3 rounded-2xl border inline-flex items-center gap-1.5 text-xs font-extrabold tabular-nums shrink-0 transition active:scale-95 ${
                isOverTime
                  ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  : isInTransferPhase
                    ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                    : 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-200'
              }`}
            >
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isOverTime ? `+${formatTimerMmSs(currentElapsedSec - totalAllowedSec)}` : formatTimerMmSs(remainingSec)}</span>
              {isRunning ? (
                <Pause className="w-3 h-3 opacity-80" aria-hidden="true" />
              ) : (
                <Play className="w-3 h-3 opacity-80" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Non-blocking milestone / Listening transfer banner */}
          {(isInTransferPhase || activeMilestone || isOverTime) && (
            <div
              className={`px-3 py-1 rounded-xl text-[11px] font-bold flex items-center justify-between gap-2 ${
                isOverTime
                  ? 'bg-rose-100/80 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                  : isInTransferPhase
                    ? 'bg-amber-100/80 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              <span>
                {isOverTime
                  ? 'Đã hết giờ chuẩn thi — bạn vẫn có thể điền nốt rồi nộp bài.'
                  : isInTransferPhase
                    ? '✍️ Pha chuyển đáp án (10 phút) — rà chính tả & số ít/nhiều!'
                    : activeMilestone
                      ? `Mốc tiếp theo: ${activeMilestone.label}`
                      : ''}
              </span>
            </div>
          )}

          {/* Question Navigator Rail */}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {activeSheet.items.map((it) => {
              const hasVal = Boolean((answers[it.questionNumber] ?? '').trim());
              const isFlag = flagged.includes(it.questionNumber);
              return (
                <button
                  key={it.questionNumber}
                  type="button"
                  onClick={() => scrollToQuestion(it.questionNumber)}
                  className={`min-w-[34px] h-8 px-1.5 rounded-xl text-xs font-extrabold tabular-nums shrink-0 border transition active:scale-95 relative ${
                    hasVal
                      ? 'bg-indigo-600 border-indigo-600 text-white'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  } ${isFlag ? 'ring-2 ring-amber-400 ring-offset-1 dark:ring-offset-slate-900' : ''}`}
                >
                  {it.questionNumber}
                </button>
              );
            })}
          </div>
        </header>

        {/* Question Groups */}
        <main className="flex-1 overflow-y-auto px-4 py-4 pb-28 space-y-4">
          {groupedItems.map((group) => (
            <section
              key={group.key}
              className="rounded-3xl p-3.5 bg-white dark:bg-slate-800/95 border border-slate-200/85 dark:border-slate-700/80 shadow-xs space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-700/70">
                <div>
                  <h2 className="text-xs font-extrabold text-slate-900 dark:text-white">
                    {group.label}
                  </h2>
                  <p className="text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                    {BOOK_QUESTION_TYPE_META[group.questionType].label}
                    {group.multiSelect && group.multiSelect > 1
                      ? ` · Chọn ${group.multiSelect} đáp án`
                      : ''}
                  </p>
                </div>
                {group.wordLimit && (
                  <span className="px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold">
                    {group.wordLimit}
                  </span>
                )}
              </div>

              <div className="space-y-3">
                {group.items.map((item) => {
                  const val = answers[item.questionNumber] ?? '';
                  const isFlag = flagged.includes(item.questionNumber);
                  const meta = BOOK_QUESTION_TYPE_META[item.questionType];
                  const opts = item.options ?? meta.defaultOptions ?? [];
                  const isMulti = Boolean(item.multiSelect && item.multiSelect > 1);
                  const selectedMulti = isMulti
                    ? val
                        .split(',')
                        .map((s) => s.trim().toUpperCase())
                        .filter(Boolean)
                    : [];
                  const limitStatus =
                    meta.inputMode === 'text' ? checkWordLimit(val, item.wordLimit) : null;
                  const textIdx = textQuestionNumbers.indexOf(item.questionNumber);
                  const nextTextQ =
                    textIdx >= 0 && textIdx + 1 < textQuestionNumbers.length
                      ? textQuestionNumbers[textIdx + 1]
                      : null;

                  return (
                    <div
                      key={item.questionNumber}
                      ref={(el) => {
                        questionRefs.current[item.questionNumber] = el;
                      }}
                      className={`rounded-2xl p-2.5 border transition ${
                        isFlag
                          ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-300/80 dark:border-amber-800/60'
                          : 'bg-slate-50/60 dark:bg-slate-900/40 border-slate-200/60 dark:border-slate-700/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center justify-center min-w-[28px] h-7 px-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-extrabold tabular-nums">
                            {item.questionNumber}
                          </span>
                          {item.eitherOrderGroup && (
                            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200/80 dark:border-indigo-800/70 text-indigo-700 dark:text-indigo-300 tabular-nums">
                              Cặp {item.eitherOrderGroup} · bất kỳ thứ tự
                            </span>
                          )}
                          {isMulti && (
                            <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                              {selectedMulti.length}/{item.multiSelect}
                            </span>
                          )}
                          {meta.inputMode === 'text' && val.trim() && limitStatus && (
                            <span
                              className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full tabular-nums ${
                                limitStatus.ok
                                  ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                              }`}
                            >
                              {limitStatus.ok
                                ? `${limitStatus.wordCount + limitStatus.numberCount} từ/số ✓`
                                : 'Vượt giới hạn'}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleFlag(item.questionNumber)}
                          aria-label={isFlag ? `Bỏ gắn cờ câu ${item.questionNumber}` : `Gắn cờ câu ${item.questionNumber}`}
                          className={`min-h-[34px] min-w-[34px] rounded-xl flex items-center justify-center transition active:scale-95 ${
                            isFlag
                              ? 'bg-amber-200/80 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300'
                              : 'text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Flag className="w-3.5 h-3.5" fill={isFlag ? 'currentColor' : 'none'} aria-hidden="true" />
                        </button>
                      </div>

                      {meta.inputMode === 'tfng' || meta.inputMode === 'ynng' ? (
                        <div className="grid grid-cols-3 gap-1.5">
                          {opts.map((opt) => {
                            const active = val === opt;
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => setAnswer(item.questionNumber, active ? '' : opt)}
                                className={`min-h-[44px] px-1.5 rounded-xl border text-[11px] font-extrabold transition active:scale-95 ${
                                  active
                                    ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                                }`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      ) : meta.inputMode === 'chips' ? (
                        <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5">
                          {opts.map((opt) => {
                            const active = isMulti
                              ? selectedMulti.includes(opt.toUpperCase())
                              : val === opt;
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => {
                                  if (isMulti) {
                                    setAnswer(
                                      item.questionNumber,
                                      toggleMultiSelectLetter(val, opt, item.multiSelect!)
                                    );
                                  } else {
                                    setAnswer(item.questionNumber, active ? '' : opt);
                                  }
                                }}
                                className={`min-h-[44px] px-2 rounded-xl border text-xs font-extrabold transition active:scale-95 ${
                                  active
                                    ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                                }`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <input
                            ref={(el) => {
                              inputRefs.current[item.questionNumber] = el;
                            }}
                            type="text"
                            value={val}
                            onChange={(e) => setAnswer(item.questionNumber, e.target.value)}
                            onFocus={(e) => {
                              e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && nextTextQ !== null) {
                                e.preventDefault();
                                inputRefs.current[nextTextQ]?.focus();
                              }
                            }}
                            autoComplete="off"
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            enterKeyHint={nextTextQ !== null ? 'next' : 'done'}
                            placeholder={item.wordLimit ? `Gõ đáp án (${item.wordLimit})...` : 'Gõ đáp án...'}
                            className={`w-full min-h-[46px] px-3.5 rounded-xl bg-white dark:bg-slate-800 border text-base text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                              limitStatus && !limitStatus.ok
                                ? 'border-amber-400 dark:border-amber-600'
                                : 'border-slate-200 dark:border-slate-700'
                            }`}
                          />
                          {limitStatus && !limitStatus.ok && limitStatus.reasonVi && (
                            <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>{limitStatus.reasonVi}</span>
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </main>

        {/* Sticky Bottom Action Bar */}
        <footer
          style={{ paddingBottom: 'max(12px, var(--sab))' }}
          className="shrink-0 fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[480px] z-20 px-4 pt-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200/80 dark:border-slate-800 space-y-2"
        >
          {confirmSubmitOpen && (
            <div className="rounded-2xl p-3 bg-amber-50 dark:bg-amber-950/60 border border-amber-300/80 dark:border-amber-800/70 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                Còn {unansweredCount} câu bỏ trống. Nộp bài luôn?
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmSubmitOpen(false)}
                  className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                >
                  Xem lại
                </button>
                <button
                  type="button"
                  onClick={handleRequestSubmit}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-extrabold"
                >
                  Nộp luôn
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-3">
            <div className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
              {unansweredCount === 0 ? 'Đủ câu ✓' : `Trống ${unansweredCount}`}
            </div>
            <button
              type="button"
              onClick={handleRequestSubmit}
              className="flex-1 min-h-[48px] rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold shadow-sm transition active:scale-[0.98]"
            >
              {activeSheet.isBlankSelfCheck ? 'Xong → Mở trang tự chấm' : 'Nộp & Chấm bài'}
            </button>
          </div>
        </footer>
      </div>
    );
  }

  // --- Screen 3A: Self-Check Mode (Blank Sheet) ---
  if (mode === 'self_check' && activeSheet) {
    const correctSoFar = activeSheet.items.filter(
      (it) => selfCheckMap[it.questionNumber] === 'correct'
    ).length;

    return (
      <div className="flex flex-col h-[100dvh] bg-slate-50 dark:bg-slate-900">
        <header className="shrink-0 sticky top-0 z-20 px-4 py-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h1 className="text-sm font-extrabold text-slate-900 dark:text-white">
              Tự chấm theo đáp án cuối sách
            </h1>
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
              {activeSheet.label} · Đúng {correctSoFar}/{activeSheet.items.length}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMode('active')}
            className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200"
          >
            Sửa bài
          </button>
        </header>

        <main className="flex-1 overflow-y-auto px-4 py-4 pb-28 space-y-2">
          {activeSheet.items.map((it) => {
            const status = selfCheckMap[it.questionNumber] ?? 'wrong';
            const userAns = (answers[it.questionNumber] ?? '').trim();
            return (
              <div
                key={it.questionNumber}
                className="rounded-2xl p-3 bg-white dark:bg-slate-800/95 border border-slate-200/80 dark:border-slate-700/80 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="inline-flex items-center justify-center min-w-[28px] h-7 px-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-extrabold tabular-nums">
                      {it.questionNumber}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                        {userAns || '— Bỏ trống —'}
                      </div>
                      <div className="text-[10px] font-semibold text-slate-400">
                        {BOOK_QUESTION_TYPE_META[it.questionType].shortLabel}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setSelfCheckMap((prev) => ({ ...prev, [it.questionNumber]: 'correct' }))
                      }
                      className={`min-h-[40px] px-3 rounded-xl border text-xs font-extrabold transition ${
                        status === 'correct'
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      ✓ Đúng
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSelfCheckMap((prev) => ({ ...prev, [it.questionNumber]: 'wrong' }))
                      }
                      className={`min-h-[40px] px-3 rounded-xl border text-xs font-extrabold transition ${
                        status === 'wrong' || status === 'unanswered'
                          ? 'bg-rose-600 border-rose-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      ✗ Sai
                    </button>
                  </div>
                </div>

                {(status === 'wrong' || status === 'unanswered') && (
                  <input
                    type="text"
                    value={officialKeyOverrides[it.questionNumber] ?? ''}
                    onChange={(e) =>
                      setOfficialKeyOverrides((prev) => ({
                        ...prev,
                        [it.questionNumber]: e.target.value
                      }))
                    }
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="Ghi nhanh đáp án đúng trong sách (tùy chọn)..."
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base text-slate-900 dark:text-white"
                  />
                )}
              </div>
            );
          })}
        </main>

        <footer
          style={{ paddingBottom: 'max(12px, var(--sab))' }}
          className="shrink-0 fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[480px] z-20 px-4 pt-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200/80 dark:border-slate-800"
        >
          <button
            type="button"
            disabled={savingResult}
            onClick={() =>
              void finalizeGrade(activeSheet, finalElapsedSec, selfCheckMap, officialKeyOverrides)
            }
            className="w-full min-h-[48px] rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-extrabold shadow-sm transition active:scale-[0.98]"
          >
            Xem phân tích & Lưu kết quả ({correctSoFar}/{activeSheet.items.length}) →
          </button>
        </footer>
      </div>
    );
  }

  // --- Screen 3B: Diagnostic Results ---
  if (mode === 'results' && activeSheet && gradeResult) {
    const filteredRows = gradeResult.questionResults.filter((r) => {
      if (reviewFilter === 'wrong') return !r.isCorrect;
      if (reviewFilter === 'flagged') return flagged.includes(r.questionNumber);
      return true;
    });
    const weakest = gradeResult.breakdownByType[0];
    const selectedVocabCount = allSaveableVocab.filter((v) =>
      selectedVocabKeys.has(v.word.toLowerCase())
    ).length;

    return (
      <div className="flex flex-col h-[100dvh] bg-slate-50 dark:bg-slate-900">
        <header className="shrink-0 sticky top-0 z-20 px-4 py-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
              Kết quả & Chẩn đoán lỗi
            </h1>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
              {activeSheet.label}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        <main className="flex-1 overflow-y-auto px-4 py-4 pb-10 space-y-4">
          {/* Score Hero */}
          <section className="rounded-3xl p-5 bg-gradient-to-br from-indigo-600 to-violet-700 text-white shadow-md space-y-3">
            <div className="flex items-end justify-between gap-3">
              <div>
                <div className="text-xs font-bold opacity-85 uppercase tracking-wider">
                  {activeSheet.isDemo ? 'Phiếu mẫu thử nghiệm' : activeSheet.skill === 'reading' ? 'Reading' : 'Listening'}
                </div>
                <div className="text-4xl font-black tabular-nums leading-none mt-1">
                  {gradeResult.correctCount}/{gradeResult.totalCount}
                </div>
                <div className="text-xs font-semibold opacity-90 mt-1 tabular-nums">
                  {gradeResult.accuracyPct}% chính xác · Thời gian {formatTimerMmSs(finalElapsedSec)}
                </div>
              </div>

              {gradeResult.estimatedBand !== null && (
                <div className="text-right bg-white/15 backdrop-blur px-3.5 py-2 rounded-2xl">
                  <div className="text-[10px] font-bold uppercase opacity-85">Band ước lượng</div>
                  <div className="text-2xl font-black tabular-nums leading-tight">
                    ~{formatBandVi(gradeResult.estimatedBand)}
                  </div>
                  <div className="text-[10px] opacity-80">tham khảo</div>
                </div>
              )}
            </div>

            {activeSheet.isDemo ? (
              <div className="rounded-xl px-3 py-2 bg-white/15 text-xs font-semibold">
                ℹ️ Đây là phiếu mẫu kiểm thử — không tính vào Sao tuần App hoặc Cúp tuần Đề thật.
              </div>
            ) : assignmentSaved ? (
              <div className="rounded-xl px-3 py-2 bg-emerald-400/25 text-xs font-bold">
                {activeSheet.recommendedMinutes >= 30
                  ? '🏆 Đã chốt hoàn thành bài giao & tính 1 suất Cúp tuần Đề thật!'
                  : '✓ Đã chốt hoàn thành bài giao (bài ngắn < 30p không tính suất Cúp tuần).'}
              </div>
            ) : rewardDelta?.countedForRealTestCup ? (
              <div className="rounded-xl px-3 py-2 bg-amber-400/30 text-xs font-bold tabular-nums">
                {rewardDelta.justReachedRealTestCup
                  ? `🏆 Chốt Cúp tuần Đề thật (${rewardDelta.realTestAfterCount}/${rewardDelta.realTestTarget} bài tuần này)!`
                  : `🏆 +1 suất Cúp tuần Đề thật (${rewardDelta.realTestAfterCount}/${rewardDelta.realTestTarget} bài tuần này)!`}
              </div>
            ) : rewardDelta?.isRealTest ? (
              <div className="rounded-xl px-3 py-2 bg-white/15 text-xs font-semibold">
                ℹ️ Đã lưu kết quả — bài lẻ &lt; 30p (hoặc chưa làm đủ 50% câu) không tính suất Cúp tuần. Ghép Passage 1+2 hoặc Full Test ≥30p để lấy Cúp nhé!
              </div>
            ) : null}
          </section>

          {/* Tutor Strategy Card */}
          {activeSheet.strategyTipVi && (
            <section className="rounded-3xl p-4 bg-gradient-to-br from-amber-50 to-orange-50/70 dark:from-amber-950/40 dark:to-orange-950/25 border border-amber-200/90 dark:border-amber-800/60 space-y-1.5">
              <div className="text-xs font-extrabold text-amber-900 dark:text-amber-200 uppercase tracking-wide">
                🧭 Tư duy &amp; Chiến thuật gia sư cho bài này
              </div>
              <p className="text-xs font-medium text-slate-700 dark:text-slate-200 leading-relaxed">
                {activeSheet.strategyTipVi}
              </p>
            </section>
          )}

          {/* Breakdown by Question Type */}
          <section className="rounded-3xl p-4 bg-white dark:bg-slate-800/95 border border-slate-200/85 dark:border-slate-700/80 space-y-3">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              Thống kê theo dạng câu (yếu nhất trước)
            </h2>
            <div className="space-y-2.5">
              {gradeResult.breakdownByType.map((b) => {
                const barColor =
                  b.accuracyPct < 60
                    ? 'bg-rose-500'
                    : b.accuracyPct < 80
                      ? 'bg-amber-500'
                      : 'bg-emerald-500';
                return (
                  <div key={b.questionType} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-slate-800 dark:text-slate-100">{b.label}</span>
                      <span className="tabular-nums text-slate-600 dark:text-slate-300">
                        {b.correct}/{b.total} ({b.accuracyPct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${barColor}`}
                        style={{ width: `${Math.max(4, b.accuracyPct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {weakest && weakest.correct < weakest.total && (() => {
              const repairTarget = resolveBookRepairDrill(
                weakest.questionType,
                activeSheet.skill,
                activeSheet.sectionId
              );
              return (
                <div className="rounded-2xl p-3 bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-800/60 space-y-2.5 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                  <div>
                    <strong className="text-indigo-700 dark:text-indigo-300">
                      Ưu tiên ôn {weakest.shortLabel}:
                    </strong>{' '}
                    {weakest.tipVi}
                  </div>
                  {onLaunchRepairDrill && (
                    <div className="space-y-1">
                      <button
                        type="button"
                        onClick={() => onLaunchRepairDrill(repairTarget)}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-xs transition active:scale-[0.98]"
                      >
                        Vá lỗi ngay trên app: {repairTarget.ctaLabel}
                      </button>
                      <p className="text-[11px] text-indigo-900/75 dark:text-indigo-200/75">
                        {repairTarget.descriptionVi}
                      </p>
                    </div>
                  )}
                </div>
              );
            })()}
          </section>

          {/* 1-Tap Save Missed Vocab / Paraphrases */}
          <section className="rounded-3xl p-4 bg-white dark:bg-slate-800/95 border border-slate-200/85 dark:border-slate-700/80 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <BookmarkPlus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Đẩy từ sai vào Custom FSRS Deck</span>
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Đích: <strong>{targetDeckName}</strong>
                </p>
              </div>
            </div>

            {allSaveableVocab.length > 0 && (
              <div className="space-y-1.5">
                {allSaveableVocab.map((v) => {
                  const key = v.word.toLowerCase();
                  const checked = selectedVocabKeys.has(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        setSelectedVocabKeys((prev) => {
                          const next = new Set(prev);
                          if (next.has(key)) next.delete(key);
                          else next.add(key);
                          return next;
                        })
                      }
                      className={`w-full p-2.5 rounded-2xl border text-left flex items-start gap-2.5 transition ${
                        checked
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
                          : 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 opacity-75'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
                          checked
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5" strokeWidth={3} aria-hidden="true" />}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                          {v.word}{' '}
                          <span className="font-medium text-slate-500 dark:text-slate-400">
                            — {v.meaningVi}
                          </span>
                        </div>
                        {v.paraphraseInQuestion && (
                          <div className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold mt-0.5">
                            ↔ {v.paraphraseInQuestion}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Quick Manual Adder */}
            <div className="rounded-2xl p-3 bg-slate-50 dark:bg-slate-900/60 border border-dashed border-slate-300 dark:border-slate-700 space-y-2">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                + Ghi thêm từ / cặp paraphrase từ sách giấy
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={vocabWord}
                  onChange={(e) => setVocabWord(e.target.value)}
                  placeholder="Từ tiếng Anh"
                  className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={vocabMeaning}
                  onChange={(e) => setVocabMeaning(e.target.value)}
                  placeholder="Nghĩa tiếng Việt"
                  className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base text-slate-900 dark:text-white"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={vocabParaphrase}
                  onChange={(e) => setVocabParaphrase(e.target.value)}
                  placeholder="Cụm đồng nghĩa trong đề (tùy chọn)"
                  className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleAddManualVocab}
                  className="min-h-[40px] px-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-extrabold shrink-0"
                >
                  Thêm
                </button>
              </div>
            </div>

            {selectedVocabCount > 0 && (
              <button
                type="button"
                disabled={savingVocab}
                onClick={() => void handleSaveSelectedVocab()}
                className="w-full min-h-[46px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-extrabold shadow-xs transition active:scale-[0.98]"
              >
                {savingVocab
                  ? 'Đang lưu...'
                  : savedVocabCount !== null
                    ? `Đã lưu ${savedVocabCount} từ mới ✓`
                    : `Lưu ${selectedVocabCount} từ vào "${targetDeckName}"`}
              </button>
            )}
          </section>

          {/* Question-by-Question Review */}
          <section className="rounded-3xl p-4 bg-white dark:bg-slate-800/95 border border-slate-200/85 dark:border-slate-700/80 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Soát đáp án
              </h2>
              <div className="flex gap-1 bg-slate-100 dark:bg-slate-900 p-0.5 rounded-xl">
                {(
                  [
                    { id: 'all', label: `Tất cả (${gradeResult.totalCount})` },
                    { id: 'wrong', label: `Sai (${gradeResult.totalCount - gradeResult.correctCount})` },
                    { id: 'flagged', label: `Cờ (${flagged.length})` }
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setReviewFilter(tab.id)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-extrabold transition ${
                      reviewFilter === tab.id
                        ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-200 shadow-2xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredRows.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">
                Không có câu nào trong bộ lọc này 🎉
              </p>
            ) : (
              <div className="space-y-2">
                {filteredRows.map((row) => (
                  <div
                    key={row.questionNumber}
                    className={`rounded-2xl p-3 border text-xs space-y-1.5 ${
                      row.isCorrect
                        ? 'bg-emerald-50/45 dark:bg-emerald-950/20 border-emerald-200/70 dark:border-emerald-900/50'
                        : 'bg-rose-50/45 dark:bg-rose-950/20 border-rose-200/70 dark:border-rose-900/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`inline-flex items-center justify-center min-w-[26px] h-6 px-1.5 rounded-lg text-[11px] font-extrabold tabular-nums text-white ${
                            row.isCorrect ? 'bg-emerald-600' : 'bg-rose-600'
                          }`}
                        >
                          {row.questionNumber}
                        </span>
                        <span className="font-bold text-slate-700 dark:text-slate-200">
                          {row.userAnswer || '— Bỏ trống —'}
                        </span>
                        {row.item.eitherOrderGroup && (
                          <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 shrink-0 tabular-nums">
                            Cặp {row.item.eitherOrderGroup}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] font-bold text-slate-500 shrink-0">
                        {BOOK_QUESTION_TYPE_META[row.questionType].shortLabel}
                      </span>
                    </div>

                    {!row.isCorrect && row.displayAccepted && (
                      <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        Đáp án chuẩn: <strong>{row.displayAccepted}</strong>
                      </div>
                    )}
                    {row.reasonVi && (
                      <div className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                        {row.reasonVi}
                      </div>
                    )}
                    {row.item.paraphraseTag && (
                      <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                        ↔ {row.item.paraphraseTag}
                      </div>
                    )}
                    {row.item.noteVi && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                        {row.item.noteVi}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Footer actions */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setMode('picker');
                setActiveSheet(null);
              }}
              className="min-h-[48px] rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-sm font-extrabold inline-flex items-center justify-center gap-1.5"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Làm phiếu khác</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold"
            >
              Hoàn tất
            </button>
          </div>
        </main>
      </div>
    );
  }

  return null;
}
