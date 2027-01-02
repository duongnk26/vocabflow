import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  HelpCircle,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  X,
  XCircle
} from 'lucide-react';
import { speakText, stopSpeaking } from '../domain/tts';
import {
  buildWritingRetrySession,
  buildWritingSession,
  computeWritingSummary,
  evaluateSentenceBuild,
  evaluateWritingChoice,
  filterWritingItems,
  formatChunkForDisplay,
  WRITING_ALL_ITEMS,
  WRITING_MODE_META,
  type WritingAnswerRecord,
  type WritingBandFilter,
  type WritingBuildQuestion,
  type WritingItem,
  type WritingModeFilter,
  type WritingQuestion
} from '../domain/writingTask2';
import { Task1VisualCard } from './Task1VisualCard';
import {
  buildDynamicFsrsGuidedPrompts,
  evaluateGuidedWriting,
  getLearnedFsrsCards,
  readGuidedDrafts,
  saveGuidedDraft,
  type GuidedDraftMap,
  type GuidedWritingEvaluation
} from '../domain/writingGuided';
import {
  computeWritingProgressStats,
  readWritingHistory,
  recordWritingItemResult,
  type WritingHistoryMap
} from '../domain/writingProgress';
import type {
  PracticeSessionInput,
  PracticeSessionRewardDelta
} from '../domain/practiceMotivation';
import type { AccentPreference, AudioSourcePreference, EffectiveCard } from '../types/vocab';
import { ConfirmModal, type ConfirmState } from './ConfirmModal';
import { GuidedWriteArea } from './GuidedWriteArea';
import { ParagraphWriteView } from './ParagraphWriteView';
import { PracticeRewardBanner } from './PracticeRewardBanner';
import { WritingErrorHuntView } from './WritingErrorHuntView';

interface WritingTask2ViewProps {
  cards?: EffectiveCard[];
  accent: AccentPreference;
  audioSource?: AudioSourcePreference;
  onCompleteSession?: (
    result: Omit<PracticeSessionInput, 'skill'>
  ) => Promise<PracticeSessionRewardDelta | null> | void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const OPTION_LABELS = ['A', 'B', 'C', 'D'] as const;
const MODE_TABS: Array<{ id: WritingModeFilter; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'connector', label: 'Từ nối' },
  { id: 'avoid_repeat', label: 'Tránh lặp' },
  { id: 'sentence_build', label: 'Ghép câu' },
  { id: 'task1_data', label: 'Task 1' },
  { id: 'guided_write', label: 'Tự viết câu' }
];
const QUESTION_COUNTS = [5, 10, 15] as const;
const BAND_TABS: Array<{ id: WritingBandFilter; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: '4.5', label: '4.5' },
  { id: '5.5', label: '5.5' },
  { id: '6.0', label: '6.0' }
];

function WritingHelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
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
              Cách làm bài Viết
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
                title: 'Từ nối',
                desc: 'Đọc nghĩa 2 câu để chọn từ nối đúng quan hệ (kết quả, trái ngược, thêm ý, ví dụ).'
              },
              {
                title: 'Tránh lặp',
                desc: 'Chọn từ đồng nghĩa hoặc đại từ phù hợp thay cho phần trong ngoặc vuông […].'
              },
              {
                title: 'Ghép câu',
                desc: 'Chạm các mảnh câu theo đúng thứ tự, bấm Kiểm tra rồi nghe lại câu chuẩn.'
              },
              {
                title: 'Task 1',
                desc: 'Đọc nhanh biểu đồ hoặc bảng số liệu để chọn đúng động từ xu hướng, giới từ, câu Overview hoặc cách so sánh.'
              },
              {
                title: 'Tự viết câu',
                desc: 'Tự gõ 1–2 câu hoàn chỉnh có dùng từ mục tiêu (kéo từ thẻ FSRS đã học) hoặc bật chế độ Đề động FSRS để luyện không lặp.'
              },
              {
                title: 'Soát lỗi (Error Hunt)',
                desc: 'Chạm đúng cụm bị lỗi (từ loại, chủ/bị động, liên kết, hòa hợp S–V & thì) rồi sửa bằng trắc nghiệm hoặc tự gõ.'
              },
              {
                title: 'Viết đoạn',
                desc: 'Viết đoạn 60–90 từ theo khung PEEL (Task 2) hoặc Overview + số liệu (Task 1), được kiểm tra offline 4 tiêu chí TR/CC/LR/GRA kèm bài mẫu Band 6.0+.'
              }
            ].map((row) => (
              <div key={row.title} className="space-y-0.5">
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  {row.title}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {row.desc}
                </p>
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

export function WritingTask2View({
  cards = [],
  accent,
  audioSource,
  onCompleteSession,
  onClose,
  onToast
}: WritingTask2ViewProps) {
  const [activeWorkspace, setActiveWorkspace] = useState<'drill' | 'error_hunt' | 'paragraph'>('drill');
  const [errorHuntVisited, setErrorHuntVisited] = useState(false);
  const [paragraphVisited, setParagraphVisited] = useState(false);
  const [showDrillFilters, setShowDrillFilters] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [modeFilter, setModeFilter] = useState<WritingModeFilter>('all');
  const [bandFilter, setBandFilter] = useState<WritingBandFilter>('all');
  const [dynamicFsrsMode, setDynamicFsrsMode] = useState(false);
  const [questionCount, setQuestionCount] = useState<5 | 10 | 15>(10);
  const [sessionSeed, setSessionSeed] = useState(0);
  const [writingHistory, setWritingHistory] = useState<WritingHistoryMap>(() =>
    readWritingHistory()
  );
  const [sessionHistorySnapshot, setSessionHistorySnapshot] = useState<WritingHistoryMap>(() =>
    readWritingHistory()
  );
  const [savedDrafts, setSavedDrafts] = useState<GuidedDraftMap>(() => readGuidedDrafts());
  const [retryQuestions, setRetryQuestions] = useState<WritingQuestion[] | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedChoiceIdx, setSelectedChoiceIdx] = useState<number | null>(null);
  const [pickedChunkIndices, setPickedChunkIndices] = useState<number[]>([]);
  const [guidedDraft, setGuidedDraft] = useState('');
  const [guidedEvaluation, setGuidedEvaluation] = useState<GuidedWritingEvaluation | null>(null);
  const [guidedSoftWarn, setGuidedSoftWarn] = useState(false);
  const [isCurrentCorrect, setIsCurrentCorrect] = useState<boolean | null>(null);

  const [records, setRecords] = useState<WritingAnswerRecord[]>([]);
  const [missedItems, setMissedItems] = useState<WritingItem[]>([]);
  const [finished, setFinished] = useState(false);
  const [rewardDelta, setRewardDelta] = useState<PracticeSessionRewardDelta | null>(null);
  const sessionStartMsRef = useRef<number>(Date.now());
  const recordedSessionRef = useRef<boolean>(false);

  const learnedFsrsCount = useMemo(() => getLearnedFsrsCards(cards).length, [cards]);
  const canUseDynamicFsrs = learnedFsrsCount >= 2;
  const effectiveDynamicFsrs =
    modeFilter === 'guided_write' && dynamicFsrsMode && canUseDynamicFsrs;

  const filteredPool = useMemo(
    () =>
      filterWritingItems({
        items: WRITING_ALL_ITEMS,
        modeFilter,
        bandFilter
      }),
    [modeFilter, bandFilter]
  );

  const progressStats = useMemo(
    () => computeWritingProgressStats(filteredPool, writingHistory),
    [filteredPool, writingHistory]
  );

  const generated = useMemo<WritingQuestion[]>(() => {
    if (effectiveDynamicFsrs) {
      return buildDynamicFsrsGuidedPrompts(cards, questionCount).map((entry) => ({
        item: entry.item,
        targets: entry.targets
      }));
    }
    return buildWritingSession({
      items: WRITING_ALL_ITEMS,
      modeFilter,
      bandFilter,
      history: sessionHistorySnapshot,
      cards,
      count: questionCount
    });
  }, [
    cards,
    effectiveDynamicFsrs,
    modeFilter,
    bandFilter,
    questionCount,
    sessionSeed,
    sessionHistorySnapshot
  ]);

  const questions = retryQuestions ?? generated;
  const isRetrySession = retryQuestions !== null;
  const currentQuestion = questions[currentIndex] ?? null;
  const isAnswered = isCurrentCorrect !== null;
  const summary = useMemo(() => computeWritingSummary(records), [records]);
  const liveGuidedEval = useMemo(() => {
    if (!currentQuestion || !('targets' in currentQuestion)) return null;
    return guidedEvaluation ?? evaluateGuidedWriting(guidedDraft, currentQuestion.targets);
  }, [currentQuestion, guidedDraft, guidedEvaluation]);

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  const resetProgress = useCallback(() => {
    stopSpeaking();
    setCurrentIndex(0);
    setSelectedChoiceIdx(null);
    setPickedChunkIndices([]);
    setGuidedDraft('');
    setGuidedEvaluation(null);
    setGuidedSoftWarn(false);
    setIsCurrentCorrect(null);
    setRecords([]);
    setMissedItems([]);
    setFinished(false);
    setRewardDelta(null);
    sessionStartMsRef.current = Date.now();
    recordedSessionRef.current = false;
  }, []);

  const runWithSessionGuard = useCallback(
    (action: () => void) => {
      if (!finished && records.length > 0) {
        setConfirmState({
          title: 'Đổi bộ lọc?',
          message: `Bạn đang làm đến câu ${Math.min(currentIndex + 1, questions.length)}/${questions.length}. Đổi bộ lọc sẽ bắt đầu lượt mới.`,
          confirmLabel: 'Bắt đầu lượt mới',
          onConfirm: action
        });
        return;
      }
      action();
    },
    [currentIndex, finished, questions.length, records.length]
  );

  const startFreshSession = useCallback(() => {
    setRetryQuestions(null);
    setSessionHistorySnapshot(writingHistory);
    setSessionSeed((s) => s + 1);
    resetProgress();
  }, [resetProgress, writingHistory]);

  const startRetryMissed = useCallback(() => {
    if (missedItems.length === 0) {
      startFreshSession();
      return;
    }
    setRetryQuestions(buildWritingRetrySession(missedItems, Math.random, cards));
    resetProgress();
  }, [cards, missedItems, resetProgress, startFreshSession]);

  const recordOutcome = useCallback(
    (item: WritingItem, correct: boolean) => {
      setIsCurrentCorrect(correct);
      setRecords((prev) => [...prev, { itemId: item.id, mode: item.mode, isCorrect: correct }]);
      const nextHistory = recordWritingItemResult(item.id, correct);
      setWritingHistory(nextHistory);
      if (!correct) {
        setMissedItems((prev) =>
          prev.some((m) => m.id === item.id) ? prev : [...prev, item]
        );
      }
    },
    []
  );

  const handleSelectChoice = useCallback(
    (optionIdx: number) => {
      if (!currentQuestion || !('shuffledOptions' in currentQuestion) || isAnswered) return;
      setSelectedChoiceIdx(optionIdx);
      const correct = evaluateWritingChoice(currentQuestion, optionIdx);
      recordOutcome(currentQuestion.item, correct);
    },
    [currentQuestion, isAnswered, recordOutcome]
  );

  const handleToggleChunk = useCallback(
    (chunkIdx: number) => {
      if (!currentQuestion || currentQuestion.item.mode !== 'sentence_build' || isAnswered) return;
      setPickedChunkIndices((prev) =>
        prev.includes(chunkIdx) ? prev.filter((i) => i !== chunkIdx) : [...prev, chunkIdx]
      );
    },
    [currentQuestion, isAnswered]
  );

  const handleCheckBuild = useCallback(() => {
    if (!currentQuestion || currentQuestion.item.mode !== 'sentence_build' || isAnswered) return;
    if (pickedChunkIndices.length !== currentQuestion.item.chunks.length) return;
    const correct = evaluateSentenceBuild(currentQuestion.item, pickedChunkIndices);
    recordOutcome(currentQuestion.item, correct);
  }, [currentQuestion, isAnswered, pickedChunkIndices, recordOutcome]);

  const handleCheckGuided = useCallback(
    (forceSubmit = false) => {
      if (!currentQuestion || !('targets' in currentQuestion) || isAnswered) return;
      if (!guidedDraft.trim()) return;
      const evaluation = evaluateGuidedWriting(guidedDraft, currentQuestion.targets);
      if (!forceSubmit && !evaluation.isPassed && !guidedSoftWarn) {
        setGuidedSoftWarn(true);
        return;
      }
      setGuidedSoftWarn(false);
      setGuidedEvaluation(evaluation);
      const nextDrafts = saveGuidedDraft(
        currentQuestion.item.id,
        guidedDraft,
        evaluation.isPassed
      );
      setSavedDrafts(nextDrafts);
      recordOutcome(currentQuestion.item, evaluation.isPassed);
    },
    [currentQuestion, guidedDraft, guidedSoftWarn, isAnswered, recordOutcome]
  );

  const handleSpeakSentence = useCallback(
    (text: string) => {
      void speakText(text, {
        accent,
        rate: 0.95,
        audioSource,
        audioScope: 'sentence',
        onUnsupported: onToast
      });
    },
    [accent, audioSource, onToast]
  );

  const handleNext = useCallback(() => {
    if (!isAnswered) return;
    stopSpeaking();
    if (currentIndex + 1 >= questions.length) {
      setFinished(true);
      if (!isRetrySession && !recordedSessionRef.current) {
        recordedSessionRef.current = true;
        const durationSec = Math.max(1, Math.round((Date.now() - sessionStartMsRef.current) / 1000));
        void Promise.resolve(
          onCompleteSession?.({
            totalItems: summary.total,
            correctItems: summary.correct,
            durationSec
          })
        ).then((delta) => {
          if (delta) setRewardDelta(delta);
        });
      }
    } else {
      setCurrentIndex((prev) => prev + 1);
      setSelectedChoiceIdx(null);
      setPickedChunkIndices([]);
      setGuidedDraft('');
      setGuidedEvaluation(null);
      setGuidedSoftWarn(false);
      setIsCurrentCorrect(null);
    }
  }, [currentIndex, isAnswered, isRetrySession, onCompleteSession, questions.length, summary.correct, summary.total]);

  const renderPromptWithHighlight = (text: string) => {
    const parts = text.split(/(\[[^\]]+\]|______)/g);
    return parts.map((part, idx) => {
      if (part === '______') {
        return (
          <span
            key={idx}
            className="inline-block min-w-[64px] px-2 py-0.5 mx-0.5 rounded-lg bg-amber-100/80 dark:bg-amber-950/60 border-b-2 border-amber-500 text-amber-800 dark:text-amber-300 font-bold text-center"
          >
            {isAnswered && currentQuestion && 'shuffledOptions' in currentQuestion
              ? currentQuestion.shuffledOptions[currentQuestion.correctIndex]
              : '______'}
          </span>
        );
      }
      if (part.startsWith('[') && part.endsWith(']')) {
        const inner = part.slice(1, -1);
        return (
          <span
            key={idx}
            className="inline-block px-1.5 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold underline decoration-amber-500/70 underline-offset-2"
          >
            {inner}
          </span>
        );
      }
      return <span key={idx}>{part}</span>;
    });
  };

  const progressPct =
    questions.length === 0
      ? 0
      : Math.round(((currentIndex + (isAnswered ? 1 : 0)) / questions.length) * 100);

  const activeModeLabel =
    MODE_TABS.find((t) => t.id === modeFilter)?.label ?? 'Tất cả';
  const hasDrillFilterChanges =
    modeFilter !== 'all' || bandFilter !== 'all' || effectiveDynamicFsrs;
  const drillFilterParts: string[] = [activeModeLabel];
  if (effectiveDynamicFsrs) {
    drillFilterParts.push('FSRS');
  } else if (bandFilter !== 'all') {
    drillFilterParts.push(`Band ${bandFilter}`);
  }
  drillFilterParts.push(`${questionCount} câu`);
  const drillFilterSummary = drillFilterParts.join(' · ');

  return (
    <main className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-900">
      {/* Unified Single-Bar Focus Header */}
      <div
        style={{ paddingTop: 'max(8px, var(--sat))' }}
        className="shrink-0 px-3.5 pb-2 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2"
      >
        <button
          type="button"
          onClick={() => {
            stopSpeaking();
            onClose();
          }}
          aria-label="Quay lại Luyện thi"
          className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 transition active:scale-95"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </button>

        <div
          role="tablist"
          aria-label="Chế độ luyện Viết"
          className="flex-1 max-w-[310px] grid grid-cols-3 gap-0.5 p-0.5 rounded-2xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeWorkspace === 'drill'}
            onClick={() => {
              stopSpeaking();
              setActiveWorkspace('drill');
            }}
            className={`py-1.5 px-1.5 rounded-[13px] text-[11.5px] font-extrabold whitespace-nowrap transition active:scale-[0.99] flex items-center justify-center gap-1 ${
              activeWorkspace === 'drill'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <span>Luyện câu</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeWorkspace === 'error_hunt'}
            onClick={() => {
              stopSpeaking();
              setErrorHuntVisited(true);
              setActiveWorkspace('error_hunt');
            }}
            className={`py-1.5 px-1.5 rounded-[13px] text-[11.5px] font-extrabold whitespace-nowrap transition active:scale-[0.99] flex items-center justify-center gap-1 ${
              activeWorkspace === 'error_hunt'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <span>Soát lỗi</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeWorkspace === 'paragraph'}
            onClick={() => {
              stopSpeaking();
              setParagraphVisited(true);
              setActiveWorkspace('paragraph');
            }}
            className={`py-1.5 px-1.5 rounded-[13px] text-[11.5px] font-extrabold whitespace-nowrap transition active:scale-[0.99] flex items-center justify-center gap-1 ${
              activeWorkspace === 'paragraph'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-3 h-3 text-amber-500 shrink-0" aria-hidden="true" />
            <span>Viết đoạn</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          aria-label="Cách làm bài Viết"
          className="w-9 h-9 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 flex items-center justify-center shrink-0 transition active:scale-95"
        >
          <HelpCircle className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Keep-alive Error Hunt Workspace */}
      {errorHuntVisited && (
        <div
          className={
            activeWorkspace === 'error_hunt'
              ? 'flex-1 flex flex-col min-h-0'
              : 'hidden'
          }
        >
          <WritingErrorHuntView
            accent={accent}
            audioSource={audioSource}
            isActive={activeWorkspace === 'error_hunt'}
            onCompleteSession={onCompleteSession}
            onToast={onToast}
          />
        </div>
      )}

      {/* Keep-alive Paragraph Workspace */}
      {paragraphVisited && (
        <div
          className={
            activeWorkspace === 'paragraph'
              ? 'flex-1 flex flex-col min-h-0'
              : 'hidden'
          }
        >
          <ParagraphWriteView
            cards={cards}
            accent={accent}
            audioSource={audioSource}
            isActive={activeWorkspace === 'paragraph'}
            onCompleteSession={onCompleteSession}
            onToast={onToast}
          />
        </div>
      )}

      {/* Drill Workspace */}
      <div
        className={
          activeWorkspace === 'drill'
            ? 'flex-1 flex flex-col min-h-0'
            : 'hidden'
        }
      >
      {/* Compact Single-Row Filter Bar & Progress (Drill only) */}
      {!finished && (
        <div className="shrink-0 px-4 pt-2 pb-1.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowDrillFilters((v) => !v)}
              aria-expanded={showDrillFilters}
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 rounded-xl border text-[11px] font-bold whitespace-nowrap transition active:scale-95 min-w-0 ${
                hasDrillFilterChanges || showDrillFilters
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{drillFilterSummary}</span>
              {canUseDynamicFsrs && !effectiveDynamicFsrs && modeFilter !== 'guided_write' && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-teal-400 shrink-0"
                  aria-hidden="true"
                />
              )}
            </button>

            {questions.length > 0 && (
              <span className="text-xs font-extrabold text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0 tabular-nums">
                {currentIndex + 1}/{questions.length}
              </span>
            )}
          </div>

          {showDrillFilters && (
            <div className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 p-3 space-y-2.5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                    Dạng bài
                  </span>
                  {!effectiveDynamicFsrs && (
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                      · Đã thuộc {progressStats.mastered}/{progressStats.total}
                      {progressStats.missed > 0 && (
                        <span className="text-rose-600 dark:text-rose-400 font-bold">
                          {' '}· {progressStats.missed} cần ôn
                        </span>
                      )}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {hasDrillFilterChanges && (
                    <button
                      type="button"
                      onClick={() =>
                        runWithSessionGuard(() => {
                          setModeFilter('all');
                          setBandFilter('all');
                          setDynamicFsrsMode(false);
                          setSessionHistorySnapshot(writingHistory);
                          setRetryQuestions(null);
                          setShowDrillFilters(false);
                          resetProgress();
                        })
                      }
                      className="text-[11px] font-extrabold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      Đặt lại
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowDrillFilters(false)}
                    aria-label="Đóng bộ lọc"
                    className="p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {MODE_TABS.map((tab) => {
                  const active = !retryQuestions && modeFilter === tab.id;
                  const showFsrsDot = tab.id === 'guided_write' && canUseDynamicFsrs;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        if (tab.id === modeFilter && !retryQuestions) return;
                        runWithSessionGuard(() => {
                          setModeFilter(tab.id);
                          setSessionHistorySnapshot(writingHistory);
                          setRetryQuestions(null);
                          resetProgress();
                        });
                      }}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap border transition active:scale-95 ${
                        active
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                          : 'bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {tab.label}
                      {showFsrsDot && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-teal-500 inline-block ml-1 align-middle"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/60">
                <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                  Số câu
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {QUESTION_COUNTS.map((cnt) => {
                    const active = !retryQuestions && questionCount === cnt;
                    return (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => {
                          if (cnt === questionCount && !retryQuestions) return;
                          runWithSessionGuard(() => {
                            setQuestionCount(cnt);
                            setSessionHistorySnapshot(writingHistory);
                            setRetryQuestions(null);
                            resetProgress();
                          });
                        }}
                        className={`min-w-[42px] h-8 px-2.5 rounded-lg text-[11px] font-bold tabular-nums transition ${
                          active
                            ? 'bg-amber-500 text-white'
                            : 'bg-slate-100 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {cnt}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-700/60">
                <span className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                  {modeFilter === 'guided_write' ? 'Nguồn đề tự viết' : 'Mức Band'}
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {modeFilter === 'guided_write' ? (
                    <button
                      type="button"
                      disabled={!canUseDynamicFsrs}
                      onClick={() =>
                        runWithSessionGuard(() => {
                          setDynamicFsrsMode((v) => !v);
                          setRetryQuestions(null);
                          setSessionSeed((s) => s + 1);
                          resetProgress();
                        })
                      }
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap border transition active:scale-95 disabled:opacity-50 ${
                        effectiveDynamicFsrs
                          ? 'bg-teal-600 text-white border-teal-600'
                          : 'bg-slate-50 dark:bg-slate-900/60 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800/60'
                      }`}
                    >
                      {canUseDynamicFsrs
                        ? `${effectiveDynamicFsrs ? '✓ ' : ''}Đề động FSRS (${learnedFsrsCount} từ)`
                        : 'Đề động FSRS (cần học ≥ 2 từ)'}
                    </button>
                  ) : (
                    BAND_TABS.map((tab) => {
                      const active = !retryQuestions && bandFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => {
                            if (tab.id === bandFilter && !retryQuestions) return;
                            runWithSessionGuard(() => {
                              setBandFilter(tab.id);
                              setSessionHistorySnapshot(writingHistory);
                              setRetryQuestions(null);
                              resetProgress();
                            });
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap border transition active:scale-95 ${
                            active
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {tab.id === 'all' ? tab.label : `Band ${tab.label}`}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-amber-500 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Drill Content */}
      <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-3 flex flex-col">
        {finished ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center bg-white dark:bg-slate-800/90 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 p-6 space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-3xl">
              ✅
            </div>
            <div>
              <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                Hoàn thành lượt luyện!
              </h3>
              <p className="mt-1 text-sm font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                Đúng {summary.correct}/{summary.total} câu ({summary.accuracyPct}%)
              </p>
            </div>
            <div className="w-full max-w-xs">
              {isRetrySession ? (
                <div className="px-3.5 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-700/60 border border-slate-200/80 dark:border-slate-600/60 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Lượt ôn câu sai · Điểm tuần đã được tính ở lượt chính
                </div>
              ) : (
                <PracticeRewardBanner delta={rewardDelta} />
              )}
            </div>
            <div className="w-full max-w-xs flex flex-col gap-2.5 pt-2">
              {missedItems.length > 0 && (
                <button
                  type="button"
                  onClick={startRetryMissed}
                  className="w-full py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-bold flex items-center justify-center gap-2 transition active:scale-[0.98]"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  <span>Làm lại {missedItems.length} câu sai</span>
                </button>
              )}
              <button
                type="button"
                onClick={startFreshSession}
                className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold transition active:scale-[0.98]"
              >
                Luyện lượt mới
              </button>
              <button
                type="button"
                onClick={() => {
                  stopSpeaking();
                  onClose();
                }}
                className="w-full py-3 rounded-2xl bg-slate-100 dark:bg-slate-700/70 text-slate-700 dark:text-slate-200 text-sm font-semibold transition active:scale-[0.98]"
              >
                Quay lại Luyện thi
              </button>
            </div>
          </div>
        ) : currentQuestion ? (
          <div className="flex-1 flex flex-col gap-3.5 pb-6">
            {/* Prompt Card */}
            <div className="p-4 rounded-3xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 shadow-xs space-y-2.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/50 text-[10px] font-extrabold">
                  {WRITING_MODE_META[currentQuestion.item.mode].label}
                </span>
                {currentQuestion.item.band && (
                  <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/50 text-[10px] font-extrabold tabular-nums">
                    Band {currentQuestion.item.band}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
                  {currentQuestion.item.topic}
                </span>
              </div>

              {currentQuestion.item.mode === 'task1_data' && (
                <Task1VisualCard
                  visual={currentQuestion.item.visual}
                  focus={currentQuestion.item.focus}
                />
              )}

              {currentQuestion.item.mode === 'sentence_build' ? (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    {currentQuestion.item.promptEn.replace(/:$/, '')}
                  </p>
                  <p className="text-[16px] font-extrabold text-slate-900 dark:text-white leading-snug">
                    {currentQuestion.item.promptVi}
                  </p>
                </div>
              ) : (
                <>
                  <p className="text-[15px] font-bold text-slate-900 dark:text-white leading-relaxed">
                    {renderPromptWithHighlight(currentQuestion.item.promptEn)}
                  </p>

                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {currentQuestion.item.promptVi}
                  </p>
                </>
              )}
            </div>

            {/* Answer Interaction */}
            {'shuffledOptions' in currentQuestion ? (() => {
              return (
              <div className="space-y-2">
                {currentQuestion.shuffledOptions.map((opt, idx) => {
                  const isCorrectOpt = idx === currentQuestion.correctIndex;
                  const isSelected = selectedChoiceIdx === idx;
                  let cls =
                    'bg-white dark:bg-slate-800/90 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:border-amber-400';
                  if (isAnswered) {
                    if (isCorrectOpt) {
                      cls =
                        'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200';
                    } else if (isSelected && !isCorrectOpt) {
                      cls =
                        'bg-rose-50 dark:bg-rose-950/50 border-rose-400 dark:border-rose-700 text-rose-800 dark:text-rose-200';
                    } else {
                      cls =
                        'bg-white/60 dark:bg-slate-800/40 border-slate-200/70 dark:border-slate-800 text-slate-400 dark:text-slate-500';
                    }
                  }

                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={isAnswered}
                      onClick={() => handleSelectChoice(idx)}
                      className={`w-full p-3.5 rounded-2xl border text-left flex items-center justify-between gap-2.5 transition active:scale-[0.99] ${cls}`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-700/80 text-slate-600 dark:text-slate-300 text-xs font-extrabold flex items-center justify-center shrink-0">
                          {OPTION_LABELS[idx]}
                        </span>
                        <span className="text-sm font-bold leading-snug">{opt}</span>
                      </div>
                      {isAnswered && isCorrectOpt && (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                      )}
                      {isAnswered && isSelected && !isCorrectOpt && (
                        <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
              );
            })() : 'shuffledChunkIndices' in currentQuestion ? (
              <SentenceBuildArea
                question={currentQuestion as WritingBuildQuestion}
                pickedIndices={pickedChunkIndices}
                isAnswered={isAnswered}
                onToggleChunk={handleToggleChunk}
              />
            ) : (
              <GuidedWriteArea
                question={currentQuestion}
                draft={guidedDraft}
                previousDraft={savedDrafts[currentQuestion.item.id]}
                isAnswered={isAnswered}
                evaluation={guidedEvaluation}
                softWarn={guidedSoftWarn}
                onChangeDraft={(val) => {
                  setGuidedDraft(val);
                  if (guidedSoftWarn) setGuidedSoftWarn(false);
                }}
              />
            )}

            {/* Instant Feedback */}
            {isAnswered && (() => {
              const sampleText =
                currentQuestion.item.mode === 'guided_write'
                  ? currentQuestion.item.sampleAnswerEn
                  : currentQuestion.item.fullSentenceEn;
              return (
              <div
                className={`p-4 rounded-2xl border space-y-2.5 ${
                  isCurrentCorrect
                    ? 'bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/60'
                    : 'bg-rose-50/80 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-extrabold ${
                      isCurrentCorrect
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {currentQuestion.item.mode === 'guided_write'
                      ? isCurrentCorrect
                        ? 'Đạt yêu cầu! Tham khảo câu mẫu:'
                        : 'Chưa đủ tiêu chí — tham khảo câu mẫu:'
                      : isCurrentCorrect
                        ? 'Chính xác!'
                        : 'Chưa đúng — xem câu chuẩn:'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSpeakSentence(sampleText)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/90 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition active:scale-95"
                  >
                    <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Nghe câu</span>
                  </button>
                </div>

                {currentQuestion.item.mode === 'guided_write' && guidedEvaluation && (
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {guidedEvaluation.matchedTargets.length > 0
                      ? `Đã dùng từ mục tiêu: ${guidedEvaluation.matchedTargets.join(', ')}`
                      : 'Chưa nhận diện được từ mục tiêu trong câu.'}
                  </p>
                )}

                <p className="text-sm font-bold text-slate-900 dark:text-white leading-relaxed">
                  {sampleText}
                </p>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {currentQuestion.item.explainVi}
                </p>
              </div>
              );
            })()}
          </div>
        ) : null}
      </div>

      {/* Unified Sticky Bottom Action Bar */}
      {!finished && currentQuestion && (isAnswered || !('shuffledOptions' in currentQuestion)) && (
        <div
          style={{ paddingBottom: 'max(12px, var(--sab))' }}
          className="shrink-0 px-4 pt-2.5 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-t border-slate-200/80 dark:border-slate-800"
        >
          {isAnswered ? (
            <button
              type="button"
              onClick={handleNext}
              className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow-xs transition active:scale-[0.99]"
            >
              {currentIndex + 1 >= questions.length ? 'Xem kết quả' : 'Câu tiếp theo →'}
            </button>
          ) : 'shuffledChunkIndices' in currentQuestion ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pickedChunkIndices.length === 0}
                onClick={() => setPickedChunkIndices([])}
                className="px-4 py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold disabled:opacity-40 transition active:scale-95"
              >
                Xóa lại
              </button>
              <button
                type="button"
                disabled={pickedChunkIndices.length !== currentQuestion.item.chunks.length}
                onClick={handleCheckBuild}
                className="flex-1 py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 disabled:bg-slate-100 dark:disabled:bg-slate-800/80 disabled:border disabled:border-slate-200 dark:disabled:border-slate-700/80 disabled:text-slate-400 dark:disabled:text-slate-500 text-white text-sm font-bold tabular-nums transition active:scale-[0.98]"
              >
                {pickedChunkIndices.length === currentQuestion.item.chunks.length
                  ? 'Kiểm tra'
                  : `Kiểm tra (${pickedChunkIndices.length}/${currentQuestion.item.chunks.length})`}
              </button>
            </div>
          ) : guidedSoftWarn && liveGuidedEval && !liveGuidedEval.isPassed ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleCheckGuided(true)}
                className="px-4 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition active:scale-95"
              >
                Vẫn nộp
              </button>
              <button
                type="button"
                onClick={() => handleCheckGuided(false)}
                className="flex-1 py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-bold transition active:scale-[0.98]"
              >
                Kiểm tra lại
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={guidedDraft.trim().length === 0}
              onClick={() => handleCheckGuided(false)}
              className="w-full py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white text-sm font-bold transition active:scale-[0.98]"
            >
              Kiểm tra câu
            </button>
          )}
        </div>
      )}
      </div>

      <WritingHelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
      <ConfirmModal state={confirmState} onCancel={() => setConfirmState(null)} />
    </main>
  );
}

interface SentenceBuildAreaProps {
  question: WritingBuildQuestion;
  pickedIndices: number[];
  isAnswered: boolean;
  onToggleChunk: (chunkIdx: number) => void;
}

function SentenceBuildArea({
  question,
  pickedIndices,
  isAnswered,
  onToggleChunk
}: SentenceBuildAreaProps) {
  const { item, shuffledChunkIndices } = question;
  const remainingIndices = shuffledChunkIndices.filter((idx) => !pickedIndices.includes(idx));

  return (
    <div className="space-y-3">
      {/* Assembled Sentence Drop Area */}
      <div className="min-h-[82px] p-3 rounded-2xl bg-white dark:bg-slate-800/90 border-2 border-dashed border-slate-300 dark:border-slate-700 flex flex-wrap content-start gap-2">
        {pickedIndices.length === 0 ? (
          <span className="text-xs text-slate-400 dark:text-slate-500 self-center mx-auto">
            Chạm các mảnh bên dưới để ghép câu
          </span>
        ) : (
          pickedIndices.map((idx) => (
            <button
              key={idx}
              type="button"
              disabled={isAnswered}
              onClick={() => onToggleChunk(idx)}
              className="px-3 py-2 rounded-xl bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-sm font-bold transition active:scale-95"
            >
              {item.chunks[idx] ? formatChunkForDisplay(item.chunks[idx]) : ''}
            </button>
          ))
        )}
      </div>

      {/* Bank of Chunks */}
      {remainingIndices.length === 0 && !isAnswered ? (
        <div className="py-3 px-4 rounded-2xl bg-slate-100/70 dark:bg-slate-800/50 border border-dashed border-slate-200 dark:border-slate-700 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">
          Đã chọn đủ các mảnh — bấm Kiểm tra bên dưới
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {remainingIndices.map((idx) => (
            <button
              key={idx}
              type="button"
              disabled={isAnswered}
              onClick={() => onToggleChunk(idx)}
              className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-sm font-bold shadow-2xs hover:border-amber-400 transition active:scale-95"
            >
              {item.chunks[idx] ? formatChunkForDisplay(item.chunks[idx]) : ''}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
