import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Flag,
  Loader2,
  Pause,
  Play,
  Plus,
  Trash2,
  X
} from 'lucide-react';
import {
  BLANK_SHEET_PRESETS,
  BOOK_QUESTION_TYPE_META,
  BOOK_QUESTION_TYPE_ORDER,
  BOOK_QUESTION_TYPE_VI,
  buildBlankTimedSheet,
  buildBookSubSection,
  buildCambridgeWeeklyPlan,
  checkWordLimit,
  clearBookSheetWip,
  computeElapsedSeconds,
  formatTimerMmSs,
  formatWordLimitVi,
  gradeBookSection,
  parseParaphraseBridge,
  readBookSheetHistory,
  readBookSheetWip,
  recordBookSheetCompletion,
  resolveBookRepairDrill,
  saveBookSheetWip,
  WORD_LIMIT_PRESETS,
  type BlankSheetBlockConfig,
  type BlankSheetPresetId,
  type BookAnswerKeyItem,
  type BookQuestionType,
  type BookRepairDrillTarget,
  type BookSectionGradeResult,
  type BookSectionSheet,
  type BookSectionSliceId,
  type BookSheetCompletionRecord,
  type BookSheetWipDraft,
  type BookVocabItem,
  type CambridgeRoadmapItem,
  type SelfCheckStatus
} from '../domain/bookAnswerSheet';
import {
  CORE_CAMBRIDGE_BOOK_IDS,
  getBookTestPartOutlines,
  isCoreCambridgeBookId,
  loadBookPack,
  type CoreCambridgeBookId
} from '../data/books/index';
import type {
  PracticeSessionInput,
  PracticeSessionRewardDelta,
  WeeklyRealTestProgress
} from '../domain/practiceMotivation';
import type { AssignmentCompletionInput } from '../storage/repository';
import type { StudyAssignment } from '../types/vocab';

interface BookAnswerSheetViewProps {
  initialAssignment?: StudyAssignment | null;
  realTestEval?: WeeklyRealTestProgress | null;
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
type ResultsTab = 'review' | 'analysis' | 'vocab';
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
  passageHeader: string | null;
  rangeLabel: string;
  typeLabelVi: string;
  questionType: BookQuestionType;
  wordLimit?: string;
  multiSelect?: number;
  items: BookAnswerKeyItem[];
}

function getPassagePartBadge(skill: 'reading' | 'listening', qNum: number): string {
  if (skill === 'reading') {
    if (qNum <= 13) return 'Bài 1';
    if (qNum <= 26) return 'Bài 2';
    return 'Bài 3';
  }
  if (qNum <= 10) return 'Phần 1';
  if (qNum <= 20) return 'Phần 2';
  if (qNum <= 30) return 'Phần 3';
  return 'Phần 4';
}

function getPassageHeaderForQuestion(
  sheet: BookSectionSheet,
  qNum: number
): string | null {
  if (!isCoreCambridgeBookId(sheet.bookId) || sheet.testNumber <= 0) return null;
  const parts = getBookTestPartOutlines(sheet.bookId, sheet.testNumber, sheet.skill);
  if (parts.length === 0) return null;
  if (sheet.skill === 'reading') {
    const idx = qNum <= 13 ? 0 : qNum <= 26 ? 1 : 2;
    const part = parts[idx];
    return part ? `Bài ${idx + 1} · ${part.title}` : null;
  }
  const idx = qNum <= 10 ? 0 : qNum <= 20 ? 1 : qNum <= 30 ? 2 : 3;
  const part = parts[idx];
  return part ? `Phần ${idx + 1} · ${part.title}` : null;
}

function groupSheetItems(sheet: BookSectionSheet): GroupedQuestions[] {
  const groups: GroupedQuestions[] = [];
  for (const item of sheet.items) {
    const passageHeader = getPassageHeaderForQuestion(sheet, item.questionNumber);
    const rawLabel = item.groupLabel || BOOK_QUESTION_TYPE_VI[item.questionType];
    const prev = groups[groups.length - 1];
    if (
      prev &&
      prev.key.endsWith(`::${rawLabel}`) &&
      prev.questionType === item.questionType &&
      prev.wordLimit === item.wordLimit &&
      prev.multiSelect === item.multiSelect
    ) {
      prev.items.push(item);
      const firstQ = prev.items[0].questionNumber;
      const lastQ = prev.items[prev.items.length - 1].questionNumber;
      prev.rangeLabel = firstQ === lastQ ? `Câu ${firstQ}` : `Câu ${firstQ}–${lastQ}`;
    } else {
      groups.push({
        key: `grp_${item.questionNumber}_${item.questionType}::${rawLabel}`,
        passageHeader,
        rangeLabel: `Câu ${item.questionNumber}`,
        typeLabelVi: BOOK_QUESTION_TYPE_VI[item.questionType],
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
    return [...existing.slice(1), target].sort().join(',');
  }
  return [...existing, target].sort().join(',');
}

function formatBandVi(band: number): string {
  return Number.isInteger(band) ? `${band}.0` : band.toFixed(1);
}

function inferSliceIdFromSheet(sheet: BookSectionSheet): BookSectionSliceId {
  const m = /--(r-p1|r-p2|r-p3|r-p12|r-full|l-p12|l-p34|l-full)$/.exec(sheet.sectionId);
  if (m) return m[1] as BookSectionSliceId;
  return sheet.skill === 'reading' ? 'r-full' : 'l-full';
}

function formatShortBookName(bookId: string): string {
  const m = /^cambridge-(\d+)$/.exec(bookId);
  return m ? `Cam ${m[1]}` : bookId;
}

function formatFullBookName(bookId: string): string {
  const m = /^cambridge-(\d+)$/.exec(bookId);
  return m ? `Cambridge ${m[1]}` : bookId;
}

export function BookAnswerSheetView({
  initialAssignment = null,
  realTestEval = null,
  onCompleteStandalone,
  onCompleteAssignment,
  onSaveMistakeVocab,
  onLaunchRepairDrill,
  onClose,
  onToast
}: BookAnswerSheetViewProps) {
  const [mode, setMode] = useState<SheetViewMode>('picker');
  const [wipPreview, setWipPreview] = useState<BookSheetWipDraft | null>(() => readBookSheetWip());
  const [history, setHistory] = useState<BookSheetCompletionRecord[]>(() => readBookSheetHistory());
  const [launchingKey, setLaunchingKey] = useState<string | null>(null);

  // Picker Bottom Sheet: Choose another Cambridge test
  const [bookPickerOpen, setBookPickerOpen] = useState(false);
  const [sheetBookId, setSheetBookId] = useState<CoreCambridgeBookId>('cambridge-18');
  const [sheetTestNum, setSheetTestNum] = useState<1 | 2 | 3 | 4>(1);
  const [sheetSkill, setSheetSkill] = useState<'reading' | 'listening'>(() =>
    initialAssignment?.skill === 'listening' ? 'listening' : 'reading'
  );
  const [showSinglePartPicker, setShowSinglePartPicker] = useState(false);
  const bookPickerDialogRef = useRef<HTMLDialogElement | null>(null);

  // Blank Timed Sheet Bottom Sheet (other paper books)
  const [blankSheetOpen, setBlankSheetOpen] = useState(false);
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
    const preset = BLANK_SHEET_PRESETS.find(
      (p) => p.id === (initialAssignment?.skill === 'listening' ? 'l-full' : 'r-p1')
    )!;
    return preset.defaultBlocks.map((b, i) => ({ ...b, id: `blk_${i}` }));
  });
  const blankSheetDialogRef = useRef<HTMLDialogElement | null>(null);

  // Active sheet state
  const [activeSheet, setActiveSheet] = useState<BookSectionSheet | null>(null);
  const [docDropdownOpen, setDocDropdownOpen] = useState(false);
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
  const [resultsTab, setResultsTab] = useState<ResultsTab>('review');
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('wrong');
  const [savingResult, setSavingResult] = useState(false);

  // Vocab saving state
  const [manualVocabList, setManualVocabList] = useState<BookVocabItem[]>([]);
  const [selectedVocabKeys, setSelectedVocabKeys] = useState<Set<string>>(new Set());
  const [inlineSavedWords, setInlineSavedWords] = useState<Set<string>>(new Set());
  const [vocabWord, setVocabWord] = useState('');
  const [vocabMeaning, setVocabMeaning] = useState('');
  const [savingVocab, setSavingVocab] = useState(false);
  const [savedVocabCount, setSavedVocabCount] = useState<number | null>(null);

  const questionRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const inputRefs = useRef<Record<number, HTMLInputElement | null>>({});

  // Native <dialog> sync for book picker
  useEffect(() => {
    const dialog = bookPickerDialogRef.current;
    if (!dialog) return;
    if (bookPickerOpen && !dialog.open) dialog.showModal();
    else if (!bookPickerOpen && dialog.open) dialog.close();
  }, [bookPickerOpen]);

  // Native <dialog> sync for blank sheet modal
  useEffect(() => {
    const dialog = blankSheetDialogRef.current;
    if (!dialog) return;
    if (blankSheetOpen && !dialog.open) dialog.showModal();
    else if (!blankSheetOpen && dialog.open) dialog.close();
  }, [blankSheetOpen]);

  const weeklyPlan = useMemo(
    () =>
      buildCambridgeWeeklyPlan({
        phase: realTestEval?.phase ?? 1,
        targetPerWeek: realTestEval?.targetPerWeek ?? 2,
        history
      }),
    [history, realTestEval?.phase, realTestEval?.targetPerWeek]
  );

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
    () => (activeSheet ? groupSheetItems(activeSheet) : []),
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
    setDocDropdownOpen(false);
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
    setResultsTab('review');
    setManualVocabList([]);
    setSelectedVocabKeys(new Set());
    setInlineSavedWords(new Set());
    setSavedVocabCount(null);
    setBookPickerOpen(false);
    setBlankSheetOpen(false);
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

  const handleLaunchCambridgeTest = async (
    bookId: CoreCambridgeBookId,
    testNumber: 1 | 2 | 3 | 4,
    skill: 'reading' | 'listening',
    sliceId: BookSectionSliceId,
    keyTag: string
  ) => {
    setLaunchingKey(keyTag);
    try {
      const pack = await loadBookPack(bookId);
      if (!pack) {
        onToast?.('Chưa tải được dữ liệu đề này, bạn thử lại nhé.');
        return;
      }
      const fullSection = pack.sections.find(
        (s) => s.testNumber === testNumber && s.skill === skill
      );
      if (!fullSection) {
        onToast?.('Không tìm thấy phần đề này.');
        return;
      }
      startFreshSheet(buildBookSubSection(fullSection, sliceId));
    } finally {
      setLaunchingKey(null);
    }
  };

  const handleResumeWip = () => {
    if (!wipPreview) return;
    const now = Date.now();
    setActiveSheet(wipPreview.sheet);
    setDocDropdownOpen(false);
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
    onToast?.('Đã xóa bài làm dở.');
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
      onToast?.('Đã lưu tạm bài làm.');
    }
    setIsRunning(false);
    setStartedAtMs(null);
    setElapsedBeforePauseSec(elapsed);
    setMode('picker');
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
    if (sheet.isDemo) return;
    setSavingResult(true);
    try {
      // Save local Cambridge completion history so the weekly roadmap advances automatically
      if (isCoreCambridgeBookId(sheet.bookId) && sheet.testNumber > 0) {
        const nextHistory = recordBookSheetCompletion({
          sectionId: sheet.sectionId,
          bookId: sheet.bookId,
          testNumber: sheet.testNumber,
          skill: sheet.skill,
          sliceId: inferSliceIdFromSheet(sheet),
          correctCount: graded.correctCount,
          totalCount: graded.totalCount,
          accuracyPct: graded.accuracyPct,
          estimatedBand: graded.estimatedBand,
          completedAt: Date.now()
        });
        setHistory(nextHistory);
      }

      if (initialAssignment && onCompleteAssignment) {
        await onCompleteAssignment(initialAssignment.id, {
          correctCount: graded.correctCount,
          totalCount: graded.totalCount,
          errorTags: graded.suggestedErrorTags,
          selfReflection: `Làm đề ${sheet.label} · ${formatTimerMmSs(elapsedSec)}${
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
    setResultsTab('review');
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
    const item: BookVocabItem = { word, meaningVi };
    setManualVocabList((prev) =>
      prev.some((v) => v.word.toLowerCase() === key) ? prev : [...prev, item]
    );
    setSelectedVocabKeys((prev) => new Set([...prev, key]));
    setVocabWord('');
    setVocabMeaning('');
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
      setInlineSavedWords((prev) => {
        const next = new Set(prev);
        for (const v of chosen) next.add(v.word.toLowerCase());
        return next;
      });
    } finally {
      setSavingVocab(false);
    }
  };

  const handleSaveSingleVocab = async (vocab: BookVocabItem) => {
    if (!activeSheet) return;
    const key = vocab.word.toLowerCase();
    if (inlineSavedWords.has(key)) return;
    await onSaveMistakeVocab([vocab], activeSheet.skill, activeSheet.label);
    setInlineSavedWords((prev) => new Set([...prev, key]));
    onToast?.(`Đã lưu "${vocab.word}" để ôn!`);
  };

  // --- Screen 1: Picker / 1-Tap Roadmap ---
  if (mode === 'picker') {
    const rec = weeklyPlan.recommended;
    const alt = weeklyPlan.altSkillItem;
    const recParts = getBookTestPartOutlines(rec.bookId, rec.testNumber, rec.skill, rec.sliceId);
    const cupDone = realTestEval?.completedThisWeek ?? 0;
    const cupTarget = realTestEval?.targetPerWeek ?? 2;
    const sheetParts = getBookTestPartOutlines(sheetBookId, sheetTestNum, sheetSkill);
    const blankPresets = BLANK_SHEET_PRESETS.filter((p) => p.skill === blankSkill);

    return (
      <div className="flex flex-col h-[100dvh] bg-slate-50 dark:bg-slate-900">
        <header
          style={{ paddingTop: 'max(10px, var(--sat))' }}
          className="shrink-0 sticky top-0 z-20 px-4 pb-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Quay lại"
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0 active:scale-95 transition"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                Luyện đề Cambridge
              </h1>
              {initialAssignment && (
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                  {initialAssignment.title}
                </p>
              )}
            </div>
          </div>

          <div className="px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 text-xs font-extrabold tabular-nums shrink-0 flex items-center gap-1">
            <span aria-hidden="true">🏆</span>
            <span>
              {cupDone}/{cupTarget}
            </span>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 pb-10 space-y-4">
          {/* Resume WIP banner */}
          {wipPreview && (
            <section className="rounded-3xl p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-300/80 dark:border-amber-800/70 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-amber-800 dark:text-amber-300">
                    Đang làm dở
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
                  aria-label="Xóa bài làm dở"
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

          {/* HERO: Auto-Assigned Next Cambridge Test (1-tap start) */}
          <section className="rounded-[26px] p-4 bg-white dark:bg-slate-800/95 border border-indigo-200 dark:border-indigo-800/70 shadow-sm space-y-3.5">
            <div>
              <span className="text-xs font-extrabold text-indigo-600 dark:text-indigo-400">
                Bài tiếp theo
              </span>
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white leading-snug mt-0.5">
                {rec.bookShort} · Test {rec.testNumber} · {rec.skillLabelVi}
              </h2>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                {rec.detailLine}
              </p>
            </div>

            {/* Printed Booklet Locator Box */}
            <div className="rounded-2xl p-3 bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700/70 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-white min-w-0">
                <span aria-hidden="true">📖</span>
                <span className="truncate">Mở: {rec.docPath}</span>
              </div>
              {recParts.length > 0 && (
                <div className="space-y-1 text-xs">
                  {recParts.map((part) => (
                    <div key={part.tag} className="flex items-baseline gap-2">
                      <span className="font-bold text-emerald-700 dark:text-emerald-300 shrink-0 tabular-nums">
                        {part.tag}
                      </span>
                      <span className="text-slate-600 dark:text-slate-300 truncate">
                        {part.title}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Primary CTA + Alt Skill Switch */}
            <div className="space-y-1.5">
              <button
                type="button"
                disabled={launchingKey !== null}
                onClick={() =>
                  void handleLaunchCambridgeTest(
                    rec.bookId,
                    rec.testNumber,
                    rec.skill,
                    rec.sliceId,
                    rec.key
                  )
                }
                className="w-full min-h-[48px] rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-70 text-white text-sm font-extrabold shadow-sm shadow-indigo-500/25 transition active:scale-[0.98] inline-flex items-center justify-center gap-2"
              >
                {launchingKey === rec.key ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Đang mở đề...</span>
                  </>
                ) : (
                  <span>Bắt đầu làm bài ({rec.minutes} phút) →</span>
                )}
              </button>

              {alt && (
                <button
                  type="button"
                  disabled={launchingKey !== null}
                  onClick={() =>
                    void handleLaunchCambridgeTest(
                      alt.bookId,
                      alt.testNumber,
                      alt.skill,
                      alt.sliceId,
                      alt.key
                    )
                  }
                  className="w-full py-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 text-center transition"
                >
                  Làm bài {alt.skillLabelVi} trước ({alt.bookShort} Test {alt.testNumber} · {alt.minutes} phút)
                </button>
              )}
            </div>
          </section>

          {/* SECTION 2: This Week's Tests */}
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Bài tuần này
              </span>
              <span className="text-xs font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                {cupDone}/{cupTarget} bài
              </span>
            </div>

            <div className="rounded-2xl bg-white dark:bg-slate-800/95 border border-slate-200/85 dark:border-slate-700/80 divide-y divide-slate-100 dark:divide-slate-700/60 overflow-hidden">
              {weeklyPlan.weeklyQueue.map((item: CambridgeRoadmapItem) => {
                const isDone = item.status === 'done';
                const isNext = item.status === 'next';
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={launchingKey !== null}
                    onClick={() =>
                      void handleLaunchCambridgeTest(
                        item.bookId,
                        item.testNumber,
                        item.skill,
                        item.sliceId,
                        item.key
                      )
                    }
                    className="w-full p-3.5 text-left flex items-center gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-700/40 transition active:scale-[0.99]"
                  >
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-extrabold shrink-0 ${
                        isDone
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : isNext
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300'
                            : 'bg-slate-100 dark:bg-slate-700/70 text-slate-500 dark:text-slate-300'
                      }`}
                    >
                      {isDone ? '✓' : item.skill === 'reading' ? '📖' : '🎧'}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                          {item.bookShort} · Test {item.testNumber} · {item.skillLabelVi}
                        </span>
                        {isNext && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold shrink-0">
                            Tiếp theo
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {isDone && item.lastResult
                          ? `Đúng ${item.lastResult.correctCount}/${item.lastResult.totalCount} · Đã xong`
                          : item.detailLine}
                      </div>
                    </div>
                    <span className="text-xs font-bold text-slate-400 dark:text-slate-500 shrink-0">
                      {launchingKey === item.key ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" aria-hidden="true" />
                      ) : isDone ? (
                        'Làm lại'
                      ) : (
                        '›'
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* SECTION 3: Compact Book Shelf (Cam 18–21) */}
          <section className="space-y-2 pb-2">
            <div className="px-1">
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Chọn đề khác
              </span>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {CORE_CAMBRIDGE_BOOK_IDS.map((bookId) => {
                const doneCount = weeklyPlan.bookCompletedCounts[bookId] ?? 0;
                return (
                  <button
                    key={bookId}
                    type="button"
                    onClick={() => {
                      setSheetBookId(bookId);
                      setSheetTestNum(1);
                      setShowSinglePartPicker(false);
                      setBookPickerOpen(true);
                    }}
                    className="p-2.5 rounded-2xl bg-white dark:bg-slate-800/95 border border-slate-200/85 dark:border-slate-700/80 text-center hover:border-indigo-300 dark:hover:border-indigo-700 transition active:scale-95"
                  >
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                      {formatShortBookName(bookId)}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                      {doneCount}/8
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="pt-1 text-center">
              <button
                type="button"
                onClick={() => setBlankSheetOpen(true)}
                className="text-xs font-semibold text-slate-500 dark:text-slate-400 py-2 px-3 rounded-xl"
              >
                Làm sách giấy khác?{' '}
                <span className="text-indigo-600 dark:text-indigo-400 underline">Tự bấm giờ</span>
              </button>
            </div>
          </section>
        </main>

        {/* Bottom Sheet 1: Pick another Cambridge 18–21 test */}
        <dialog
          ref={bookPickerDialogRef}
          onClose={() => setBookPickerOpen(false)}
          onClick={(e) => {
            if (e.target === bookPickerDialogRef.current) setBookPickerOpen(false);
          }}
          className="study-sheet-dialog fixed inset-0 m-0 mt-auto w-full max-w-[480px] mx-auto rounded-t-[28px] bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-0 text-slate-900 dark:text-white max-h-[84dvh] overflow-hidden"
        >
          <div
            style={{ paddingBottom: 'max(20px, var(--sab))' }}
            className="flex flex-col max-h-[84dvh]"
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mt-2.5 mb-1 shrink-0" />
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <h3 className="text-sm font-extrabold">Chọn đề Cambridge</h3>
              <button
                type="button"
                onClick={() => setBookPickerOpen(false)}
                aria-label="Đóng"
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-300"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-3 space-y-3">
              {/* Book switcher */}
              <div className="grid grid-cols-4 gap-1.5">
                {CORE_CAMBRIDGE_BOOK_IDS.map((bId) => {
                  const active = bId === sheetBookId;
                  return (
                    <button
                      key={bId}
                      type="button"
                      onClick={() => {
                        setSheetBookId(bId);
                        setSheetTestNum(1);
                        setShowSinglePartPicker(false);
                      }}
                      className={`min-h-[38px] rounded-xl text-xs font-extrabold transition ${
                        active
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {formatShortBookName(bId)}
                    </button>
                  );
                })}
              </div>

              {/* Test tabs */}
              <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/80">
                {([1, 2, 3, 4] as const).map((tNum) => {
                  const active = tNum === sheetTestNum;
                  return (
                    <button
                      key={tNum}
                      type="button"
                      onClick={() => setSheetTestNum(tNum)}
                      className={`min-h-[36px] rounded-xl text-xs font-extrabold tabular-nums transition ${
                        active
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Test {tNum}
                    </button>
                  );
                })}
              </div>

              {/* Skill toggle */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/80">
                <button
                  type="button"
                  onClick={() => {
                    setSheetSkill('reading');
                    setShowSinglePartPicker(false);
                  }}
                  className={`min-h-[38px] rounded-xl text-xs font-extrabold transition ${
                    sheetSkill === 'reading'
                      ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-2xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  📖 Đọc
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSheetSkill('listening');
                    setShowSinglePartPicker(false);
                  }}
                  className={`min-h-[38px] rounded-xl text-xs font-extrabold transition ${
                    sheetSkill === 'listening'
                      ? 'bg-white dark:bg-slate-700 text-sky-700 dark:text-sky-300 shadow-2xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  🎧 Nghe
                </button>
              </div>

              {/* Printed Booklet Preview */}
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 space-y-1.5 text-xs">
                <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <span aria-hidden="true">📖</span>
                  <span>
                    Mở tập {formatFullBookName(sheetBookId)} → Test {sheetTestNum} →{' '}
                    {sheetSkill === 'reading' ? 'Reading' : 'Listening'}
                  </span>
                </div>
                <div className="space-y-0.5 text-slate-500 dark:text-slate-400">
                  {sheetParts.map((p) => (
                    <div key={p.tag} className="truncate">
                      <strong className="text-slate-700 dark:text-slate-200">{p.tag}:</strong>{' '}
                      {p.title}
                    </div>
                  ))}
                </div>
              </div>

              {/* Clean Slice Choices (no redundant Cup icons) */}
              {sheetSkill === 'reading' ? (
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={launchingKey !== null}
                    onClick={() =>
                      void handleLaunchCambridgeTest(
                        sheetBookId,
                        sheetTestNum,
                        'reading',
                        'r-p12',
                        `sheet:${sheetBookId}:${sheetTestNum}:r-p12`
                      )
                    }
                    className="w-full min-h-[52px] px-4 py-3 rounded-2xl bg-indigo-50/75 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 border border-indigo-200 dark:border-indigo-800/70 flex items-center justify-between gap-2 text-left transition active:scale-[0.98]"
                  >
                    <div>
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                        Bài 1 + 2
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        26 câu · 35 phút
                      </div>
                    </div>
                    <span className="text-xs font-extrabold text-indigo-600 dark:text-indigo-400">
                      Làm →
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={launchingKey !== null}
                    onClick={() =>
                      void handleLaunchCambridgeTest(
                        sheetBookId,
                        sheetTestNum,
                        'reading',
                        'r-full',
                        `sheet:${sheetBookId}:${sheetTestNum}:r-full`
                      )
                    }
                    className="w-full min-h-[52px] px-4 py-3 rounded-2xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/80 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700/70 flex items-center justify-between gap-2 text-left transition active:scale-[0.98]"
                  >
                    <div>
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                        Cả 3 bài (đề đầy đủ)
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        40 câu · 60 phút
                      </div>
                    </div>
                    <span className="text-xs font-extrabold text-indigo-600 dark:text-indigo-400">
                      Làm →
                    </span>
                  </button>

                  <div>
                    <button
                      type="button"
                      onClick={() => setShowSinglePartPicker((prev) => !prev)}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-slate-50/70 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300"
                    >
                      <span>Làm lẻ 1 bài (15–25 phút)</span>
                      {showSinglePartPicker ? (
                        <ChevronUp className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                    {showSinglePartPicker && (
                      <div className="grid grid-cols-3 gap-1.5 mt-2">
                        {(
                          [
                            { id: 'r-p1', label: 'Bài 1', sub: '15p' },
                            { id: 'r-p2', label: 'Bài 2', sub: '20p' },
                            { id: 'r-p3', label: 'Bài 3', sub: '25p' }
                          ] as const
                        ).map((sl) => (
                          <button
                            key={sl.id}
                            type="button"
                            disabled={launchingKey !== null}
                            onClick={() =>
                              void handleLaunchCambridgeTest(
                                sheetBookId,
                                sheetTestNum,
                                'reading',
                                sl.id,
                                `sheet:${sheetBookId}:${sheetTestNum}:${sl.id}`
                              )
                            }
                            className="p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-center active:scale-95 transition"
                          >
                            <div className="text-xs font-extrabold">{sl.label}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {sl.sub}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={launchingKey !== null}
                    onClick={() =>
                      void handleLaunchCambridgeTest(
                        sheetBookId,
                        sheetTestNum,
                        'listening',
                        'l-full',
                        `sheet:${sheetBookId}:${sheetTestNum}:l-full`
                      )
                    }
                    className="w-full min-h-[52px] px-4 py-3 rounded-2xl bg-indigo-50/75 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 border border-indigo-200 dark:border-indigo-800/70 flex items-center justify-between gap-2 text-left transition active:scale-[0.98]"
                  >
                    <div>
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                        Đề Nghe đầy đủ
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        40 câu · 30 phút
                      </div>
                    </div>
                    <span className="text-xs font-extrabold text-indigo-600 dark:text-indigo-400">
                      Làm →
                    </span>
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'l-p12', label: 'Phần 1 + 2', sub: '20 câu · 20p' },
                        { id: 'l-p34', label: 'Phần 3 + 4', sub: '20 câu · 20p' }
                      ] as const
                    ).map((sl) => (
                      <button
                        key={sl.id}
                        type="button"
                        disabled={launchingKey !== null}
                        onClick={() =>
                          void handleLaunchCambridgeTest(
                            sheetBookId,
                            sheetTestNum,
                            'listening',
                            sl.id,
                            `sheet:${sheetBookId}:${sheetTestNum}:${sl.id}`
                          )
                        }
                        className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/70 text-left active:scale-95 transition"
                      >
                        <div className="text-xs font-extrabold">{sl.label}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {sl.sub}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </dialog>

        {/* Bottom Sheet 2: Blank Timed Sheet for other paper books */}
        <dialog
          ref={blankSheetDialogRef}
          onClose={() => setBlankSheetOpen(false)}
          onClick={(e) => {
            if (e.target === blankSheetDialogRef.current) setBlankSheetOpen(false);
          }}
          className="study-sheet-dialog fixed inset-0 m-0 mt-auto w-full max-w-[480px] mx-auto rounded-t-[28px] bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-0 text-slate-900 dark:text-white max-h-[86dvh] overflow-hidden"
        >
          <div
            style={{ paddingBottom: 'max(20px, var(--sab))' }}
            className="flex flex-col max-h-[86dvh]"
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mt-2.5 mb-1 shrink-0" />
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div>
                <h3 className="text-sm font-extrabold">Tự bấm giờ sách giấy khác</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Làm xong tự dò theo đáp án cuối sách
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBlankSheetOpen(false)}
                aria-label="Đóng"
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-300"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-3.5 space-y-3.5">
              <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800 gap-1">
                <button
                  type="button"
                  onClick={() => handleSelectBlankSkill('reading')}
                  className={`min-h-[40px] rounded-xl text-xs font-extrabold transition ${
                    blankSkill === 'reading'
                      ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-2xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  📖 Đọc
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectBlankSkill('listening')}
                  className={`min-h-[40px] rounded-xl text-xs font-extrabold transition ${
                    blankSkill === 'listening'
                      ? 'bg-white dark:bg-slate-700 text-sky-700 dark:text-sky-300 shadow-2xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  🎧 Nghe
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {blankPresets.map((p) => {
                  const active = p.id === blankPresetId;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectBlankPreset(p.id)}
                      className={`min-h-[38px] px-3 rounded-2xl border text-xs font-extrabold tabular-nums transition ${
                        active
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {p.shortLabel}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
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
                  type="text"
                  value={blankBookTitle}
                  onChange={(e) => setBlankBookTitle(e.target.value)}
                  maxLength={60}
                  placeholder="Tên sách / Test (tùy chọn)"
                  className="w-full min-h-[42px] px-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="border-t border-slate-100 dark:border-slate-800 pt-2.5">
                <button
                  type="button"
                  onClick={() => setShowCustomBlocks((prev) => !prev)}
                  className="w-full flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300 py-1"
                >
                  <span>Chỉnh dạng câu theo nhóm ({customBlocks.length} nhóm)</span>
                  {showCustomBlocks ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  )}
                </button>

                {showCustomBlocks && (
                  <div className="mt-2 space-y-2">
                    {customBlocks.map((blk, idx) => (
                      <div
                        key={blk.id}
                        className="rounded-2xl p-2.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 space-y-2"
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
                                prev.map((b, i) =>
                                  i === idx ? { ...b, startQ: val, endQ: Math.max(val, b.endQ) } : b
                                )
                              );
                            }}
                            className="w-12 min-h-[34px] px-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-center font-bold tabular-nums"
                          />
                          <span className="text-xs text-slate-400">–</span>
                          <input
                            type="number"
                            min={blk.startQ}
                            max={40}
                            value={blk.endQ}
                            onChange={(e) => {
                              const val = Math.max(
                                blk.startQ,
                                Math.min(40, Number(e.target.value) || blk.startQ)
                              );
                              setCustomBlocks((prev) =>
                                prev.map((b, i) => (i === idx ? { ...b, endQ: val } : b))
                              );
                            }}
                            className="w-12 min-h-[34px] px-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-center font-bold tabular-nums"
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
                            className="flex-1 min-w-0 min-h-[34px] px-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold"
                          >
                            {BOOK_QUESTION_TYPE_ORDER.map((qt) => (
                              <option key={qt} value={qt}>
                                {BOOK_QUESTION_TYPE_VI[qt]}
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
                              className="p-1.5 rounded-lg text-rose-500"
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
                                prev.map((b, i) =>
                                  i === idx ? { ...b, wordLimit: e.target.value } : b
                                )
                              )
                            }
                            className="w-full min-h-[34px] px-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold"
                          >
                            {WORD_LIMIT_PRESETS.map((wl) => (
                              <option key={wl} value={wl}>
                                {formatWordLimitVi(wl) ?? wl}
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
                      className="w-full min-h-[36px] rounded-xl border border-dashed border-slate-300 dark:border-slate-600 text-xs font-bold text-slate-500 inline-flex items-center justify-center gap-1"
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
                className="w-full min-h-[46px] rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold transition active:scale-[0.98]"
              >
                Bắt đầu bấm giờ →
              </button>
            </div>
          </div>
        </dialog>
      </div>
    );
  }

  // --- Screen 2: Active Answer Sheet ---
  if (mode === 'active' && activeSheet) {
    const activeMilestone = activeSheet.milestones?.find(
      (m) => currentElapsedSec < m.atMinute * 60
    );
    const activeSliceId = inferSliceIdFromSheet(activeSheet);
    const activeParts = isCoreCambridgeBookId(activeSheet.bookId)
      ? getBookTestPartOutlines(
          activeSheet.bookId,
          activeSheet.testNumber,
          activeSheet.skill,
          activeSliceId
        )
      : [];
    const activeDocPath = isCoreCambridgeBookId(activeSheet.bookId)
      ? `Tập ${formatShortBookName(activeSheet.bookId)} → Test ${activeSheet.testNumber} → ${
          activeSheet.skill === 'reading' ? 'Reading' : 'Listening'
        }`
      : null;

    return (
      <div className="flex flex-col h-[100dvh] bg-slate-50 dark:bg-slate-900">
        {/* Sticky Top Header with iOS Safe Area */}
        <header
          style={{ paddingTop: 'max(10px, var(--sat))' }}
          className="shrink-0 sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200/80 dark:border-slate-800 px-3.5 pb-2.5 space-y-2"
        >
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
                {isCoreCambridgeBookId(activeSheet.bookId)
                  ? `${formatShortBookName(activeSheet.bookId)} · Test ${activeSheet.testNumber} · ${
                      activeSheet.skill === 'reading' ? 'Đọc' : 'Nghe'
                    }`
                  : activeSheet.label}
              </div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                {answeredCount}/{totalCount} câu
                {flagged.length > 0 ? ` · ${flagged.length} đánh dấu` : ''}
              </div>
            </div>

            {/* Wall-Clock Timer Pill */}
            <button
              type="button"
              onClick={handleToggleTimer}
              aria-label={isRunning ? 'Tạm dừng đồng hồ' : 'Tiếp tục đồng hồ'}
              className={`min-h-[36px] px-3 rounded-2xl border inline-flex items-center gap-1.5 text-xs font-extrabold tabular-nums shrink-0 transition active:scale-95 ${
                isOverTime
                  ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  : isInTransferPhase
                    ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                    : 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-200'
              }`}
            >
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {isOverTime
                  ? `+${formatTimerMmSs(currentElapsedSec - totalAllowedSec)}`
                  : formatTimerMmSs(remainingSec)}
              </span>
              {isRunning ? (
                <Pause className="w-3 h-3 opacity-80" aria-hidden="true" />
              ) : (
                <Play className="w-3 h-3 opacity-80" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Compact Printed Booklet Strip */}
          {activeDocPath && (
            <div>
              <button
                type="button"
                onClick={() => setDocDropdownOpen((prev) => !prev)}
                className="w-full px-3 py-1.5 rounded-xl bg-slate-100/80 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200"
              >
                <span className="truncate">
                  📖 Mở: <strong>{activeDocPath}</strong>
                </span>
                {activeParts.length > 0 && (
                  <span className="text-indigo-600 dark:text-indigo-400 font-bold shrink-0">
                    {docDropdownOpen ? 'Ẩn ▲' : 'Tên bài ▾'}
                  </span>
                )}
              </button>
              {docDropdownOpen && activeParts.length > 0 && (
                <div className="mt-1.5 p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-xs space-y-1">
                  {activeParts.map((part) => (
                    <div key={part.tag} className="truncate">
                      <strong className="text-emerald-700 dark:text-emerald-300">{part.tag}:</strong>{' '}
                      <span className="text-slate-700 dark:text-slate-200">{part.title}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Non-blocking milestone / Listening transfer banner */}
          {(isInTransferPhase || activeMilestone || isOverTime) && (
            <div
              className={`px-3 py-1 rounded-xl text-[11px] font-bold ${
                isOverTime
                  ? 'bg-rose-100/80 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                  : isInTransferPhase
                    ? 'bg-amber-100/80 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {isOverTime
                ? 'Đã hết giờ — bạn vẫn có thể điền nốt rồi nộp bài.'
                : isInTransferPhase
                  ? '✍️ 10 phút kiểm tra lại chính tả & số ít/nhiều'
                  : activeMilestone
                    ? `Mốc: ${activeMilestone.label}`
                    : ''}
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
                  className={`min-w-[32px] h-7 px-1.5 rounded-xl text-xs font-extrabold tabular-nums shrink-0 border transition active:scale-95 ${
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
          {groupedItems.map((group) => {
            const wordLimitShort = formatWordLimitVi(group.wordLimit);
            return (
              <section
                key={group.key}
                className="rounded-3xl p-3.5 bg-white dark:bg-slate-800/95 border border-slate-200/85 dark:border-slate-700/80 shadow-xs space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-700/70">
                  <div className="min-w-0">
                    {group.passageHeader && (
                      <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300 truncate">
                        {group.passageHeader}
                      </div>
                    )}
                    <h2 className="text-xs font-extrabold text-slate-900 dark:text-white mt-0.5">
                      {group.rangeLabel} · {group.typeLabelVi}
                      {group.multiSelect && group.multiSelect > 1
                        ? ` (chọn ${group.multiSelect})`
                        : ''}
                    </h2>
                  </div>
                  {wordLimitShort && (
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 text-xs font-bold shrink-0">
                      {wordLimitShort}
                    </span>
                  )}
                </div>

                <div className="space-y-2.5">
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
                            <span className="inline-flex items-center justify-center min-w-[26px] h-6 px-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-extrabold tabular-nums">
                              {item.questionNumber}
                            </span>
                            {item.eitherOrderGroup && (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 tabular-nums">
                                Cặp {item.eitherOrderGroup} · không cần đúng thứ tự
                              </span>
                            )}
                            {isMulti && (
                              <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                                {selectedMulti.length}/{item.multiSelect}
                              </span>
                            )}
                            {meta.inputMode === 'text' && val.trim() && limitStatus && !limitStatus.ok && (
                              <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300">
                                Quá số từ
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => toggleFlag(item.questionNumber)}
                            aria-label={
                              isFlag
                                ? `Bỏ đánh dấu câu ${item.questionNumber}`
                                : `Đánh dấu câu ${item.questionNumber}`
                            }
                            className={`min-h-[32px] px-2 rounded-xl flex items-center gap-1 text-xs font-bold transition active:scale-95 ${
                              isFlag
                                ? 'bg-amber-200/80 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300'
                                : 'text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                            }`}
                          >
                            <Flag
                              className="w-3.5 h-3.5"
                              fill={isFlag ? 'currentColor' : 'none'}
                              aria-hidden="true"
                            />
                            {isFlag && <span>Đánh dấu</span>}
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
                                  className={`min-h-[44px] px-1.5 rounded-xl border text-xs font-extrabold transition active:scale-95 ${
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
                                e.currentTarget.scrollIntoView({
                                  behavior: 'smooth',
                                  block: 'center'
                                });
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
                              placeholder={`Gõ đáp án câu ${item.questionNumber}...`}
                              className={`w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-slate-800 border text-base text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                                limitStatus && !limitStatus.ok
                                  ? 'border-amber-400 dark:border-amber-600'
                                  : 'border-slate-200 dark:border-slate-700'
                              }`}
                            />
                            {limitStatus && !limitStatus.ok && limitStatus.reasonVi && (
                              <p className="text-xs font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1">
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
            );
          })}
        </main>

        {/* Sticky Bottom Action Bar */}
        <footer
          style={{ paddingBottom: 'max(12px, var(--sab))' }}
          className="shrink-0 fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[480px] z-20 px-4 pt-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200/80 dark:border-slate-800 space-y-2"
        >
          {confirmSubmitOpen && (
            <div className="rounded-2xl p-3 bg-amber-50 dark:bg-amber-950/60 border border-amber-300/80 dark:border-amber-800/70 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                Còn {unansweredCount} câu trống. Nộp bài luôn?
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
              Đã làm {answeredCount}/{totalCount}
            </div>
            <button
              type="button"
              onClick={handleRequestSubmit}
              className="flex-1 min-h-[46px] rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold shadow-sm transition active:scale-[0.98]"
            >
              {activeSheet.isBlankSelfCheck ? 'Xong → Tự dò đáp án' : 'Nộp bài & xem đáp án →'}
            </button>
          </div>
        </footer>
      </div>
    );
  }

  // --- Screen 3A: Self-Check Mode (Blank Sheet for other books) ---
  if (mode === 'self_check' && activeSheet) {
    const correctSoFar = activeSheet.items.filter(
      (it) => selfCheckMap[it.questionNumber] === 'correct'
    ).length;

    return (
      <div className="flex flex-col h-[100dvh] bg-slate-50 dark:bg-slate-900">
        <header
          style={{ paddingTop: 'max(10px, var(--sat))' }}
          className="shrink-0 sticky top-0 z-20 px-4 pb-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2"
        >
          <div className="min-w-0">
            <h1 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
              Tự dò đáp án cuối sách
            </h1>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {activeSheet.label} · Đúng {correctSoFar}/{activeSheet.items.length}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMode('active')}
            className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 shrink-0"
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
                      <div className="text-[11px] font-medium text-slate-400">
                        {BOOK_QUESTION_TYPE_VI[it.questionType]}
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
                    placeholder="Ghi đáp án đúng (tùy chọn)..."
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
            Xem kết quả ({correctSoFar}/{activeSheet.items.length}) →
          </button>
        </footer>
      </div>
    );
  }

  // --- Screen 3B: Results & Explanations (Skill-Grade Clarity) ---
  if (mode === 'results' && activeSheet && gradeResult) {
    const wrongCount = gradeResult.totalCount - gradeResult.correctCount;
    const filteredRows = gradeResult.questionResults.filter((r) => {
      if (reviewFilter === 'wrong') return !r.isCorrect;
      if (reviewFilter === 'flagged') return flagged.includes(r.questionNumber);
      return true;
    });
    const weakest = gradeResult.breakdownByType[0];
    const selectedVocabCount = allSaveableVocab.filter((v) =>
      selectedVocabKeys.has(v.word.toLowerCase())
    ).length;

    const cupBadgeText = assignmentSaved
      ? activeSheet.recommendedMinutes >= 30
        ? '🏆 Đã tính bài tuần'
        : null
      : rewardDelta?.countedForRealTestCup
        ? `🏆 ${rewardDelta.realTestAfterCount}/${rewardDelta.realTestTarget} tuần này`
        : null;

    return (
      <div className="flex flex-col h-[100dvh] bg-slate-50 dark:bg-slate-900">
        <header
          style={{ paddingTop: 'max(10px, var(--sat))' }}
          className="shrink-0 sticky top-0 z-20 px-4 pb-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2"
        >
          <div className="min-w-0">
            <h1 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
              Kết quả bài làm
            </h1>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
              {activeSheet.label}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        <main className="flex-1 overflow-y-auto px-4 py-4 pb-10 space-y-3.5">
          {/* Compact Score Hero */}
          <section className="rounded-[24px] p-4 bg-gradient-to-br from-indigo-600 to-violet-700 text-white shadow-md">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-black tabular-nums leading-none">
                    {gradeResult.correctCount}/{gradeResult.totalCount}
                  </span>
                  <span className="text-xs font-bold opacity-90">
                    {gradeResult.accuracyPct}% đúng
                  </span>
                </div>
                <div className="text-xs opacity-85 mt-1 tabular-nums">
                  Thời gian làm: {formatTimerMmSs(finalElapsedSec)}
                  {gradeResult.estimatedBand !== null
                    ? ` · Band ~${formatBandVi(gradeResult.estimatedBand)}`
                    : ''}
                </div>
              </div>

              {cupBadgeText && (
                <div className="px-3 py-1.5 rounded-2xl bg-white/18 backdrop-blur text-xs font-extrabold tabular-nums shrink-0">
                  {cupBadgeText}
                </div>
              )}
            </div>
          </section>

          {/* 3 Clean Segmented Tabs (Chữa bài opens FIRST by default) */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-white dark:bg-slate-800/95 border border-slate-200/80 dark:border-slate-700/80">
            <button
              type="button"
              onClick={() => setResultsTab('review')}
              className={`py-2 rounded-xl text-xs font-extrabold transition ${
                resultsTab === 'review'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Chữa bài ({wrongCount})
            </button>
            <button
              type="button"
              onClick={() => setResultsTab('analysis')}
              className={`py-2 rounded-xl text-xs font-extrabold transition ${
                resultsTab === 'analysis'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Điểm yếu
            </button>
            <button
              type="button"
              onClick={() => setResultsTab('vocab')}
              className={`py-2 rounded-xl text-xs font-extrabold transition ${
                resultsTab === 'vocab'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Từ mới ({allSaveableVocab.length})
            </button>
          </div>

          {/* TAB 1: Clear Answer Explanations (Skill-Grade) */}
          {resultsTab === 'review' && (
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    { id: 'wrong', label: `Câu sai (${wrongCount})` },
                    { id: 'all', label: `Tất cả (${gradeResult.totalCount})` },
                    { id: 'flagged', label: `Đánh dấu (${flagged.length})` }
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setReviewFilter(f.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border transition ${
                      reviewFilter === f.id
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                        : 'bg-white dark:bg-slate-800 border-slate-200/80 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {filteredRows.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-8">
                  Không có câu nào trong mục này 🎉
                </p>
              ) : (
                <div className="space-y-3">
                  {filteredRows.map((row) => {
                    const bridge = parseParaphraseBridge(row.item.paraphraseTag);
                    const partBadge = getPassagePartBadge(activeSheet.skill, row.questionNumber);
                    const firstVocab = row.item.vocabToSave?.[0];
                    const firstVocabSaved = firstVocab
                      ? inlineSavedWords.has(firstVocab.word.toLowerCase())
                      : false;

                    return (
                      <article
                        key={row.questionNumber}
                        className={`rounded-[22px] p-3.5 bg-white dark:bg-slate-800/95 border space-y-2.5 ${
                          row.isCorrect
                            ? 'border-emerald-200/90 dark:border-emerald-800/60'
                            : 'border-rose-200/90 dark:border-rose-800/60'
                        }`}
                      >
                        {/* Meta Row */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`px-2 py-0.5 rounded-lg text-xs font-extrabold tabular-nums text-white shrink-0 ${
                                row.isCorrect ? 'bg-emerald-600' : 'bg-rose-600'
                              }`}
                            >
                              Câu {row.questionNumber}
                            </span>
                            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 truncate">
                              {BOOK_QUESTION_TYPE_VI[row.questionType]}
                            </span>
                          </div>
                          <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 shrink-0">
                            {partBadge}
                          </span>
                        </div>

                        {/* Direct Answer Comparison */}
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {row.isCorrect ? (
                            <span className="px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-extrabold">
                              ✓ {row.userAnswer}
                            </span>
                          ) : (
                            <>
                              <span className="px-2.5 py-1 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-bold line-through">
                                Bạn chọn: {row.userAnswer || 'Bỏ trống'}
                              </span>
                              {row.displayAccepted && (
                                <>
                                  <span className="text-slate-400">→</span>
                                  <span className="px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-extrabold">
                                    Đúng: {row.displayAccepted}
                                  </span>
                                </>
                              )}
                            </>
                          )}
                        </div>

                        {row.reasonVi && (
                          <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                            {row.reasonVi}
                          </div>
                        )}

                        {/* Plain In-Question vs In-Passage Box */}
                        {bridge && (
                          <div className="rounded-xl p-2.5 bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/70 space-y-1 text-xs">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-slate-500 dark:text-slate-400">
                                Trong đề:{' '}
                                <strong className="text-slate-700 dark:text-slate-200">
                                  {bridge.inQuestion}
                                </strong>
                              </span>
                              <span
                                className={`text-[11px] font-bold shrink-0 ${
                                  bridge.relation === 'Ngược ý'
                                    ? 'text-rose-600 dark:text-rose-300'
                                    : bridge.relation === 'Không nhắc'
                                      ? 'text-amber-700 dark:text-amber-300'
                                      : 'text-indigo-600 dark:text-indigo-400'
                                }`}
                              >
                                {bridge.relation}
                              </span>
                            </div>
                            {bridge.inPassage && (
                              <div className="text-slate-500 dark:text-slate-400">
                                Trong bài:{' '}
                                <strong className="text-slate-900 dark:text-white">
                                  {bridge.inPassage}
                                </strong>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Clear Vietnamese Explanation */}
                        {row.item.noteVi && (
                          <p className="text-[13px] text-slate-700 dark:text-slate-200 leading-relaxed">
                            <span className="font-extrabold text-amber-700 dark:text-amber-300">
                              💡 Giải thích:{' '}
                            </span>
                            {row.item.noteVi}
                          </p>
                        )}

                        {/* Inline 1-tap Vocab Save */}
                        {firstVocab && (
                          <div className="pt-2 border-t border-slate-100 dark:border-slate-700/70 flex items-center justify-between gap-2">
                            <div className="min-w-0 text-xs truncate">
                              <strong className="text-slate-900 dark:text-white">
                                {firstVocab.word}
                              </strong>
                              <span className="text-slate-500 dark:text-slate-400">
                                {' '}
                                — {firstVocab.meaningVi}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleSaveSingleVocab(firstVocab)}
                              className={`px-2.5 py-1 rounded-xl text-xs font-extrabold shrink-0 transition ${
                                firstVocabSaved
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                              }`}
                            >
                              {firstVocabSaved ? '✓ Đã lưu' : '+ Lưu từ'}
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Weak Spots & Strategy */}
          {resultsTab === 'analysis' && (
            <div className="space-y-3">
              <section className="rounded-[22px] p-4 bg-white dark:bg-slate-800/95 border border-slate-200/85 dark:border-slate-700/80 space-y-3">
                <h2 className="text-xs font-extrabold text-slate-900 dark:text-white">
                  Kết quả từng dạng bài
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
                          <span className="text-slate-700 dark:text-slate-200">
                            {BOOK_QUESTION_TYPE_VI[b.questionType]}
                          </span>
                          <span className="tabular-nums text-slate-500 dark:text-slate-400">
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
                    <div className="pt-2.5 border-t border-slate-100 dark:border-slate-700/70 space-y-2.5 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                      <div>
                        <strong className="text-indigo-600 dark:text-indigo-400">
                          Nên luyện thêm: {BOOK_QUESTION_TYPE_VI[weakest.questionType]}.
                        </strong>{' '}
                        {weakest.tipVi}
                      </div>
                      {onLaunchRepairDrill && (
                        <button
                          type="button"
                          onClick={() => onLaunchRepairDrill(repairTarget)}
                          className="w-full min-h-[44px] px-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-xs transition active:scale-[0.98]"
                        >
                          Luyện dạng này ngay →
                        </button>
                      )}
                    </div>
                  );
                })()}
              </section>

              {activeSheet.strategyTipVi && (
                <section className="rounded-[22px] p-4 bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/90 dark:border-amber-800/60 space-y-1.5">
                  <div className="text-xs font-extrabold text-amber-800 dark:text-amber-300">
                    ⏱ Mẹo làm bài này
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                    {activeSheet.strategyTipVi}
                  </p>
                </section>
              )}
            </div>
          )}

          {/* TAB 3: Missed Vocab */}
          {resultsTab === 'vocab' && (
            <section className="rounded-[22px] p-4 bg-white dark:bg-slate-800/95 border border-slate-200/85 dark:border-slate-700/80 space-y-3">
              <div>
                <h2 className="text-xs font-extrabold text-slate-900 dark:text-white">
                  Từ hay sai trong bài
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Chọn từ để app nhắc ôn lại
                </p>
              </div>

              {allSaveableVocab.length > 0 ? (
                <div className="space-y-2">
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
                        className={`w-full p-3 rounded-2xl border text-left flex items-start gap-2.5 transition ${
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
                          {checked && (
                            <Check className="w-3.5 h-3.5" strokeWidth={3} aria-hidden="true" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                            {v.word}{' '}
                            <span className="font-medium text-slate-500 dark:text-slate-400">
                              — {v.meaningVi}
                            </span>
                          </div>
                          {v.paraphraseInQuestion && (
                            <div className="text-xs text-emerald-700 dark:text-emerald-300 mt-0.5">
                              Trong đề: {v.paraphraseInQuestion}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  Không có từ sai tự động — bạn có thể tự thêm từ mới bên dưới.
                </p>
              )}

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
                      ? `✓ Đã lưu ${savedVocabCount} từ`
                      : `Lưu ${selectedVocabCount} từ để ôn`}
                </button>
              )}

              <details className="pt-1">
                <summary className="text-xs font-bold text-slate-500 dark:text-slate-400 cursor-pointer py-1">
                  + Tự thêm từ khác
                </summary>
                <div className="mt-2 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={vocabWord}
                      onChange={(e) => setVocabWord(e.target.value)}
                      placeholder="Từ tiếng Anh"
                      className="min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                    />
                    <input
                      type="text"
                      value={vocabMeaning}
                      onChange={(e) => setVocabMeaning(e.target.value)}
                      placeholder="Nghĩa tiếng Việt"
                      className="min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddManualVocab}
                    className="w-full min-h-[38px] rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-extrabold"
                  >
                    Thêm vào danh sách
                  </button>
                </div>
              </details>
            </section>
          )}

          {/* Footer actions */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setMode('picker');
                setActiveSheet(null);
              }}
              className="min-h-[46px] rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-extrabold"
            >
              Làm đề khác
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[46px] rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold"
            >
              Xong
            </button>
          </div>
        </main>
      </div>
    );
  }

  return null;
}
