import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Loader2,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Volume2,
  XCircle
} from 'lucide-react';
import { loadWritingErrorHunt } from '../data/writingErrorHuntLoader';
import type {
  PracticeSessionInput,
  PracticeSessionRewardDelta
} from '../domain/practiceMotivation';
import { speakText } from '../domain/tts';
import {
  buildErrorHuntRetrySession,
  buildErrorHuntSession,
  computeErrorHuntSummary,
  ERROR_HUNT_CATEGORIES,
  ERROR_HUNT_CATEGORY_META,
  evaluateErrorHuntTypedFix,
  filterErrorHuntItems,
  type ErrorHuntAnswerMode,
  type ErrorHuntBandFilter,
  type ErrorHuntCategoryFilter,
  type ErrorHuntOption,
  type ErrorHuntQuestion,
  type ErrorHuntRecord,
  type WritingErrorHuntItem
} from '../domain/writingErrorHunt';
import {
  computeWritingProgressStats,
  readWritingHistory,
  recordWritingItemResult,
  type WritingHistoryMap
} from '../domain/writingProgress';
import type { AccentPreference, AudioSourcePreference } from '../types/vocab';
import { ConfirmModal, type ConfirmState } from './ConfirmModal';
import { PracticeRewardBanner } from './PracticeRewardBanner';

interface WritingErrorHuntViewProps {
  accent: AccentPreference;
  audioSource?: AudioSourcePreference;
  isActive?: boolean;
  onCompleteSession?: (
    result: Omit<PracticeSessionInput, 'skill'>
  ) => Promise<PracticeSessionRewardDelta | null> | void;
  onToast: (msg: string) => void;
}

const OPTION_LABELS = ['A', 'B', 'C', 'D'] as const;
const ANSWER_MODE_STORAGE_KEY = 'vf_error_hunt_mode_v1';
const BAND_TABS: ReadonlyArray<{ id: ErrorHuntBandFilter; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: '5.5', label: '5.5' },
  { id: '6.0', label: '6.0' },
  { id: '6.5', label: '6.5' }
];
const QUESTION_COUNTS = [5, 10, 15] as const;
const MAX_WRONG_SPOT_TAPS = 2;

function readSavedAnswerMode(): ErrorHuntAnswerMode {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const val = window.localStorage.getItem(ANSWER_MODE_STORAGE_KEY);
      if (val === 'choice' || val === 'type') return val;
    }
  } catch {
    // ignore storage errors
  }
  return 'choice';
}

function saveAnswerMode(mode: ErrorHuntAnswerMode): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(ANSWER_MODE_STORAGE_KEY, mode);
    }
  } catch {
    // ignore storage errors
  }
}

export function WritingErrorHuntView({
  accent,
  audioSource,
  isActive = true,
  onCompleteSession,
  onToast
}: WritingErrorHuntViewProps) {
  const [items, setItems] = useState<WritingErrorHuntItem[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<ErrorHuntCategoryFilter>('all');
  const [bandFilter, setBandFilter] = useState<ErrorHuntBandFilter>('all');
  const [questionCount, setQuestionCount] = useState<5 | 10 | 15>(10);
  const [answerMode, setAnswerMode] = useState<ErrorHuntAnswerMode>(() => readSavedAnswerMode());
  const [showFilters, setShowFilters] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [sessionSeed, setSessionSeed] = useState(0);
  const [retryQuestions, setRetryQuestions] = useState<ErrorHuntQuestion[] | null>(null);

  const [writingHistory, setWritingHistory] = useState<WritingHistoryMap>(() =>
    readWritingHistory()
  );
  const [sessionHistorySnapshot, setSessionHistorySnapshot] = useState<WritingHistoryMap>(() =>
    readWritingHistory()
  );

  // Per-question two-beat state
  const [currentIndex, setCurrentIndex] = useState(0);
  const [wrongSpotIndices, setWrongSpotIndices] = useState<number[]>([]);
  const [spotLocked, setSpotLocked] = useState(false);
  const [wasAutoRevealed, setWasAutoRevealed] = useState(false);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [typedFix, setTypedFix] = useState('');
  const [fixSubmitted, setFixSubmitted] = useState(false);
  const [fixIsCorrect, setFixIsCorrect] = useState(false);

  const [records, setRecords] = useState<ErrorHuntRecord[]>([]);
  const [missedItems, setMissedItems] = useState<WritingErrorHuntItem[]>([]);
  const [finished, setFinished] = useState(false);
  const [rewardDelta, setRewardDelta] = useState<PracticeSessionRewardDelta | null>(null);
  const sessionStartMsRef = useRef<number>(Date.now());
  const recordedSessionRef = useRef<boolean>(false);
  const typeInputRef = useRef<HTMLInputElement | null>(null);

  const isRetrySession = retryQuestions !== null;

  const loadDataset = useCallback(() => {
    setLoadError(null);
    loadWritingErrorHunt()
      .then((data) => setItems(data))
      .catch(() => {
        setLoadError('Không tải được bộ bài tập Soát lỗi. Vui lòng thử lại.');
      });
  }, []);

  useEffect(() => {
    loadDataset();
  }, [loadDataset]);

  const generated = useMemo(() => {
    if (!items) return { questions: [], eligibleCount: 0 };
    return buildErrorHuntSession({
      items,
      categoryFilter,
      bandFilter,
      history: sessionHistorySnapshot,
      count: questionCount
    });
  }, [items, categoryFilter, bandFilter, sessionHistorySnapshot, questionCount, sessionSeed]);

  const progressStats = useMemo(() => {
    if (!items) return { total: 0, seen: 0, mastered: 0, missed: 0 };
    const filtered = filterErrorHuntItems(items, { categoryFilter, bandFilter });
    return computeWritingProgressStats(filtered, writingHistory);
  }, [items, categoryFilter, bandFilter, writingHistory]);

  const questions = retryQuestions ?? generated.questions;
  const currentQuestion = questions[currentIndex] ?? null;
  const hasActiveProgress =
    !finished && (currentIndex > 0 || spotLocked || wrongSpotIndices.length > 0 || fixSubmitted);

  const summary = useMemo(() => computeErrorHuntSummary(records), [records]);

  const resetQuestionState = useCallback(() => {
    setWrongSpotIndices([]);
    setSpotLocked(false);
    setWasAutoRevealed(false);
    setSelectedOptionId(null);
    setTypedFix('');
    setFixSubmitted(false);
    setFixIsCorrect(false);
  }, []);

  const resetSession = useCallback(() => {
    setCurrentIndex(0);
    resetQuestionState();
    setRecords([]);
    setMissedItems([]);
    setFinished(false);
    setRewardDelta(null);
    sessionStartMsRef.current = Date.now();
    recordedSessionRef.current = false;
  }, [resetQuestionState]);

  const refreshSnapshot = useCallback(() => {
    setSessionHistorySnapshot(readWritingHistory());
  }, []);

  const runWithSessionGuard = useCallback(
    (action: () => void) => {
      if (hasActiveProgress) {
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
    [hasActiveProgress, currentIndex, questions.length]
  );

  const startFreshSession = useCallback(() => {
    setRetryQuestions(null);
    refreshSnapshot();
    resetSession();
    setSessionSeed((s) => s + 1);
  }, [refreshSnapshot, resetSession]);

  const startMissedRetry = useCallback(() => {
    const retry = buildErrorHuntRetrySession(missedItems);
    if (retry.length === 0) {
      startFreshSession();
      return;
    }
    setRetryQuestions(retry);
    resetSession();
  }, [missedItems, resetSession, startFreshSession]);

  const handleToggleAnswerMode = useCallback((nextMode: ErrorHuntAnswerMode) => {
    setAnswerMode(nextMode);
    saveAnswerMode(nextMode);
  }, []);

  const commitQuestionResult = useCallback(
    (passedFix: boolean) => {
      if (!currentQuestion) return;
      const item = currentQuestion.item;
      const spotAttempts = wrongSpotIndices.length + 1;
      const overallCorrect = !wasAutoRevealed && passedFix;

      setFixSubmitted(true);
      setFixIsCorrect(passedFix);

      const nextHistory = recordWritingItemResult(item.id, overallCorrect);
      setWritingHistory(nextHistory);

      setRecords((prev) => [
        ...prev,
        {
          itemId: item.id,
          category: item.category,
          isCorrect: overallCorrect,
          spotAttempts,
          wasAutoRevealed,
          fixIsCorrect: passedFix
        }
      ]);

      if (!overallCorrect) {
        setMissedItems((prev) =>
          prev.some((x) => x.id === item.id) ? prev : [...prev, item]
        );
      }
    },
    [currentQuestion, wasAutoRevealed, wrongSpotIndices.length]
  );

  const handleTapSegment = useCallback(
    (idx: number) => {
      if (!currentQuestion || spotLocked) return;
      const targetIdx = currentQuestion.item.errorSegmentIndex;
      if (idx === targetIdx) {
        setSpotLocked(true);
        return;
      }
      if (wrongSpotIndices.includes(idx)) return;
      const nextWrong = [...wrongSpotIndices, idx];
      setWrongSpotIndices(nextWrong);
      if (nextWrong.length >= MAX_WRONG_SPOT_TAPS) {
        setWasAutoRevealed(true);
        setSpotLocked(true);
      }
    },
    [currentQuestion, spotLocked, wrongSpotIndices]
  );

  const handleSelectOption = useCallback(
    (opt: ErrorHuntOption) => {
      if (!currentQuestion || !spotLocked || fixSubmitted) return;
      setSelectedOptionId(opt.id);
      commitQuestionResult(opt.isCorrect);
    },
    [currentQuestion, spotLocked, fixSubmitted, commitQuestionResult]
  );

  const handleSubmitTyped = useCallback(() => {
    if (!currentQuestion || !spotLocked || fixSubmitted) return;
    const result = evaluateErrorHuntTypedFix(typedFix, currentQuestion.item);
    if (result.isEmpty) {
      onToast('Hãy gõ cụm từ sửa lỗi trước khi bấm Kiểm tra.');
      typeInputRef.current?.focus();
      return;
    }
    commitQuestionResult(result.isCorrect);
  }, [currentQuestion, spotLocked, fixSubmitted, typedFix, commitQuestionResult, onToast]);

  const handleNext = useCallback(() => {
    if (!fixSubmitted) return;
    if (currentIndex + 1 >= questions.length) {
      setFinished(true);
      if (!isRetrySession && !recordedSessionRef.current) {
        recordedSessionRef.current = true;
        const durationSec = Math.max(
          1,
          Math.round((Date.now() - sessionStartMsRef.current) / 1000)
        );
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
      setCurrentIndex((i) => i + 1);
      resetQuestionState();
    }
  }, [
    fixSubmitted,
    currentIndex,
    questions.length,
    isRetrySession,
    onCompleteSession,
    summary.total,
    summary.correct,
    resetQuestionState
  ]);

  // Desktop keyboard shortcuts: 1-4 choice, Enter/Space next
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (finished || !currentQuestion) return;

      if (
        spotLocked &&
        !fixSubmitted &&
        answerMode === 'choice' &&
        (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')
      ) {
        const opt = currentQuestion.options[Number(e.key) - 1];
        if (opt) {
          e.preventDefault();
          handleSelectOption(opt);
        }
      } else if (fixSubmitted && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        handleNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isActive,
    finished,
    currentQuestion,
    spotLocked,
    fixSubmitted,
    answerMode,
    handleSelectOption,
    handleNext
  ]);

  const filterSummary = useMemo(() => {
    const parts: string[] = [];
    if (categoryFilter === 'all') {
      parts.push('Tất cả');
    } else {
      parts.push(ERROR_HUNT_CATEGORY_META[categoryFilter].shortLabel);
    }
    if (bandFilter !== 'all') parts.push(`Band ${bandFilter}`);
    parts.push(`${questionCount} câu`);
    if (progressStats.total > 0) {
      parts.push(`Đã làm ${progressStats.seen}/${progressStats.total}`);
    }
    return parts.join(' · ');
  }, [categoryFilter, bandFilter, questionCount, progressStats.seen, progressStats.total]);

  const hasFilterChanges = categoryFilter !== 'all' || bandFilter !== 'all' || questionCount !== 10;

  if (loadError) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3">
        <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">{loadError}</p>
        <button
          type="button"
          onClick={loadDataset}
          className="px-4 py-2 rounded-2xl bg-indigo-600 text-white text-xs font-bold active:scale-95 transition"
        >
          Thử lại
        </button>
      </div>
    );
  }

  if (!items) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
        <Loader2 className="w-6 h-6 animate-spin text-indigo-500" aria-hidden="true" />
        <span className="text-xs font-semibold">Đang tải bộ câu hỏi Soát lỗi...</span>
      </div>
    );
  }

  return (
    <div
      style={{ paddingBottom: 'max(12px, var(--sab))' }}
      className="flex-1 flex flex-col min-h-0 overflow-hidden"
    >
      {/* Compact single-row filter bar */}
      {!finished && (
        <div className="shrink-0 px-4 pt-2 pb-1.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 rounded-xl border text-[11px] font-bold whitespace-nowrap transition active:scale-95 min-w-0 ${
                hasFilterChanges || showFilters
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{filterSummary}</span>
            </button>

            {questions.length > 0 && (
              <span className="text-xs font-extrabold text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0 tabular-nums">
                {currentIndex + 1}/{questions.length}
              </span>
            )}
          </div>

          {showFilters && (
            <div className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 p-3 space-y-2.5 shadow-sm">
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-bold text-slate-500 dark:text-slate-400">
                  Nhóm lỗi cố hữu
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() =>
                      runWithSessionGuard(() => {
                        setCategoryFilter('all');
                        setRetryQuestions(null);
                        refreshSnapshot();
                        resetSession();
                      })
                    }
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition ${
                      categoryFilter === 'all'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    Tất cả
                  </button>
                  {ERROR_HUNT_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() =>
                        runWithSessionGuard(() => {
                          setCategoryFilter(cat);
                          setRetryQuestions(null);
                          refreshSnapshot();
                          resetSession();
                        })
                      }
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition ${
                        categoryFilter === cat
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {ERROR_HUNT_CATEGORY_META[cat].shortLabel}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1">
                  {BAND_TABS.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() =>
                        runWithSessionGuard(() => {
                          setBandFilter(b.id);
                          setRetryQuestions(null);
                          refreshSnapshot();
                          resetSession();
                        })
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                        bandFilter === b.id
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {b.id === 'all' ? 'Mọi band' : `Band ${b.label}`}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1">
                  {QUESTION_COUNTS.map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() =>
                        runWithSessionGuard(() => {
                          setQuestionCount(cnt);
                          setRetryQuestions(null);
                          refreshSnapshot();
                          resetSession();
                        })
                      }
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold transition ${
                        questionCount === cnt
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5 border-t border-slate-100 dark:border-slate-700/70">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Cách sửa lỗi
                </span>
                <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-slate-900">
                  {(
                    [
                      { id: 'choice', label: 'Trắc nghiệm' },
                      { id: 'type', label: 'Tự gõ' }
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleToggleAnswerMode(m.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                        answerMode === m.id
                          ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {isRetrySession && (
            <div className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 flex items-center justify-between text-xs text-amber-800 dark:text-amber-200">
              <span className="font-bold">🔁 Ôn lại các câu soát lỗi chưa chuẩn</span>
              <button type="button" onClick={startFreshSession} className="underline font-bold">
                Lượt mới
              </button>
            </div>
          )}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 flex flex-col min-h-0 overflow-y-auto no-scrollbar px-4 pb-2 space-y-3">
        {!currentQuestion && !finished ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6 bg-white dark:bg-slate-800/90 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 gap-3">
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
              Không có câu hỏi khớp bộ lọc hiện tại.
            </p>
            <button
              type="button"
              onClick={() => {
                setCategoryFilter('all');
                setBandFilter('all');
                setRetryQuestions(null);
                refreshSnapshot();
                resetSession();
              }}
              className="px-4 py-2 rounded-2xl bg-indigo-600 text-white text-xs font-bold"
            >
              Xem tất cả {items.length} câu
            </button>
          </div>
        ) : finished ? (
          <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-5 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-4">
            <div className="text-center space-y-1.5">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-100 dark:bg-amber-950/70 flex items-center justify-center text-3xl">
                {summary.accuracyPct >= 90 ? '🏆' : summary.accuracyPct >= 70 ? '🎯' : '🔎'}
              </div>
              <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                {isRetrySession ? 'Hoàn thành ôn câu sai!' : 'Hoàn thành phiên Soát lỗi!'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isRetrySession
                  ? 'Lượt ôn câu sai — không cộng thêm điểm tuần.'
                  : 'Áp dụng checklist 4 lỗi này trong 5 phút cuối mỗi bài viết trên giấy.'}
              </p>
            </div>

            {!isRetrySession && <PracticeRewardBanner delta={rewardDelta} />}

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/60 dark:border-emerald-800/50">
                <div className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {summary.correct}/{summary.total}
                </div>
                <div className="text-[10.5px] font-semibold text-emerald-700/80 dark:text-emerald-300/80">
                  Đúng chuẩn
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/60 dark:border-indigo-800/50">
                <div className="text-xl font-extrabold text-indigo-600 dark:text-indigo-400 tabular-nums">
                  {summary.accuracyPct}%
                </div>
                <div className="text-[10.5px] font-semibold text-indigo-700/80 dark:text-indigo-300/80">
                  Chính xác
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-800/50">
                <div className="text-xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
                  {summary.firstTrySpotCount}/{summary.total}
                </div>
                <div className="text-[10.5px] font-semibold text-amber-700/80 dark:text-amber-300/80">
                  Mắt tinh (lần 1)
                </div>
              </div>
            </div>

            {/* 4-category diagnostic mini bars */}
            <div className="space-y-2 pt-1">
              <div className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                Chẩn đoán 4 nhóm lỗi
              </div>
              <div className="grid grid-cols-1 gap-2">
                {ERROR_HUNT_CATEGORIES.map((cat) => {
                  const stat = summary.byCategory[cat];
                  const meta = ERROR_HUNT_CATEGORY_META[cat];
                  const pct = stat.total > 0 ? Math.round((stat.correct / stat.total) * 100) : 0;
                  return (
                    <div key={cat} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-700 dark:text-slate-200">
                          {meta.shortLabel}
                        </span>
                        <span className="font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                          {stat.total > 0 ? `${stat.correct}/${stat.total} (${pct}%)` : '—'}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-700/70 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            stat.total > 0 ? meta.barClass : 'bg-transparent'
                          }`}
                          style={{ width: `${stat.total > 0 ? pct : 0}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              {missedItems.length > 0 && (
                <button
                  type="button"
                  onClick={startMissedRetry}
                  className="w-full py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition active:scale-[0.98]"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  <span>Ôn lại {missedItems.length} câu sai</span>
                </button>
              )}
              <button
                type="button"
                onClick={startFreshSession}
                className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition active:scale-[0.98]"
              >
                <Shuffle className="w-4 h-4" aria-hidden="true" />
                <span>Lượt mới ({questionCount} câu)</span>
              </button>
            </div>
          </div>
        ) : currentQuestion ? (
          <>
            {/* Main Two-Beat Card */}
            <div className="bg-white dark:bg-slate-800/95 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${
                      spotLocked || wrongSpotIndices.length > 0 || categoryFilter !== 'all'
                        ? ERROR_HUNT_CATEGORY_META[currentQuestion.item.category].badgeClass
                        : 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 border-transparent'
                    }`}
                  >
                    {spotLocked || wrongSpotIndices.length > 0 || categoryFilter !== 'all'
                      ? ERROR_HUNT_CATEGORY_META[currentQuestion.item.category].shortLabel
                      : 'Tìm 1 lỗi ngữ pháp'}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300">
                    Band {currentQuestion.item.band}
                  </span>
                </div>

                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  {!spotLocked
                    ? `Bước 1/2 · Chạm cụm sai (${MAX_WRONG_SPOT_TAPS - wrongSpotIndices.length} lần thử)`
                    : !fixSubmitted
                      ? 'Bước 2/2 · Sửa lỗi'
                      : 'Hoàn thành'}
                </span>
              </div>

              {/* Tappable sentence segments */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-700/70">
                <div className="flex flex-wrap items-center gap-1.5">
                  {currentQuestion.item.segments.map((seg, idx) => {
                    const isErrorSeg = idx === currentQuestion.item.errorSegmentIndex;
                    const isWrongTap = wrongSpotIndices.includes(idx);

                    let cls =
                      'bg-white dark:bg-slate-800 border-slate-300/90 dark:border-slate-600 border-dashed text-slate-800 dark:text-slate-100 hover:border-indigo-400 dark:hover:border-indigo-500';
                    if (spotLocked && isErrorSeg) {
                      if (fixSubmitted) {
                        cls =
                          'bg-rose-50 dark:bg-rose-950/60 border-rose-400 dark:border-rose-700 text-rose-700 dark:text-rose-300 line-through decoration-2';
                      } else {
                        cls =
                          'bg-rose-50 dark:bg-rose-950/60 border-rose-500 dark:border-rose-600 text-rose-800 dark:text-rose-200 ring-2 ring-rose-200 dark:ring-rose-900/60';
                      }
                    } else if (isWrongTap) {
                      cls =
                        'bg-amber-50/70 dark:bg-amber-950/30 border-amber-300/70 dark:border-amber-800/60 text-slate-400 dark:text-slate-500';
                    } else if (spotLocked) {
                      cls =
                        'bg-transparent border-transparent text-slate-600 dark:text-slate-300';
                    }

                    return (
                      <button
                        key={`${currentQuestion.id}:seg:${idx}`}
                        type="button"
                        disabled={spotLocked || isWrongTap}
                        onClick={() => handleTapSegment(idx)}
                        className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-left text-[15px] leading-snug font-medium transition ${
                          !spotLocked && !isWrongTap ? 'active:scale-[0.97]' : ''
                        } ${cls}`}
                      >
                        {seg}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Beat 1 inline hint */}
              {!spotLocked && wrongSpotIndices.length > 0 && (
                <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200 leading-snug">
                  <span className="font-bold">Gợi ý: </span>
                  {ERROR_HUNT_CATEGORY_META[currentQuestion.item.category].tipVi}
                </div>
              )}

              {spotLocked && !fixSubmitted && (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  {wasAutoRevealed ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 text-[11px] font-bold">
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      Đã gợi ý vị trí lỗi — hãy chọn/gõ cách sửa đúng
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 text-[11px] font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      {wrongSpotIndices.length === 0 ? 'Mắt tinh! Tìm đúng ngay lần 1' : 'Đúng vị trí lỗi!'}
                    </span>
                  )}

                  <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-slate-900">
                    {(
                      [
                        { id: 'choice', label: 'Trắc nghiệm' },
                        { id: 'type', label: 'Tự gõ' }
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleToggleAnswerMode(m.id)}
                        className={`px-2 py-1 rounded-lg text-[10.5px] font-bold transition ${
                          answerMode === m.id
                            ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Beat 2: Fix controls */}
              {spotLocked && !fixSubmitted && (
                <div className="space-y-2 pt-0.5">
                  {answerMode === 'choice' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {currentQuestion.options.map((opt, idx) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectOption(opt)}
                          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/50 hover:border-indigo-400 dark:hover:border-indigo-500 text-left flex items-center gap-2.5 transition active:scale-[0.98]"
                        >
                          <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-extrabold flex items-center justify-center shrink-0">
                            {OPTION_LABELS[idx]}
                          </span>
                          <span className="text-sm font-bold text-slate-800 dark:text-slate-100 leading-tight">
                            {opt.text}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSubmitTyped();
                      }}
                      className="space-y-2"
                    >
                      <label className="block text-[11.5px] font-semibold text-slate-500 dark:text-slate-400">
                        Gõ lại cụm đúng thay cho{' '}
                        <span className="font-bold text-rose-600 dark:text-rose-400">
                          “{currentQuestion.item.segments[currentQuestion.item.errorSegmentIndex]}”
                        </span>
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          ref={typeInputRef}
                          type="text"
                          value={typedFix}
                          onChange={(e) => setTypedFix(e.target.value)}
                          autoCapitalize="none"
                          autoCorrect="off"
                          autoComplete="off"
                          spellCheck={false}
                          placeholder="Nhập cụm từ đã sửa..."
                          className="flex-1 min-w-0 h-11 px-3.5 rounded-2xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <button
                          type="submit"
                          className="h-11 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shrink-0 transition active:scale-95"
                        >
                          Kiểm tra
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* Post-answer feedback & Visual Diff */}
              {fixSubmitted && (
                <div className="space-y-3 pt-1 border-t border-slate-100 dark:border-slate-700/70">
                  <div
                    className={`flex items-start gap-2 px-3 py-2 rounded-2xl text-xs font-bold ${
                      !wasAutoRevealed && fixIsCorrect
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border border-emerald-200/70 dark:border-emerald-800/60'
                        : fixIsCorrect
                          ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border border-amber-200/70 dark:border-amber-800/60'
                          : 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 border border-rose-200/70 dark:border-rose-800/60'
                    }`}
                  >
                    {!wasAutoRevealed && fixIsCorrect ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    ) : (
                      <XCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <div className="space-y-0.5 min-w-0">
                      <div>
                        {!wasAutoRevealed && fixIsCorrect
                          ? 'Chuẩn xác! Bạn đã tự phát hiện và sửa đúng lỗi.'
                          : fixIsCorrect
                            ? 'Sửa đúng, nhưng câu này cần gợi ý vị trí — sẽ đưa vào danh sách ôn lại.'
                            : answerMode === 'choice' && selectedOptionId
                              ? `Chưa đúng. Đáp án chuẩn là “${currentQuestion.item.options[currentQuestion.item.correctIndex]}”.`
                              : `Chưa khớp (bạn gõ “${typedFix.trim()}”). Đáp án chuẩn là “${currentQuestion.item.options[currentQuestion.item.correctIndex]}”.`}
                      </div>
                      {currentQuestion.item.acceptedFixes.length > 1 && (
                        <div className="font-medium opacity-90">
                          Cũng chấp nhận:{' '}
                          {currentQuestion.item.acceptedFixes
                            .filter((f) => f !== currentQuestion.item.options[currentQuestion.item.correctIndex])
                            .slice(0, 4)
                            .join(' · ')}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Clean corrected sentence with green highlight + TTS */}
                  <div className="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/50 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-extrabold text-emerald-700 dark:text-emerald-300 uppercase tracking-wide">
                        Câu chuẩn sau khi sửa
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void speakText(currentQuestion.item.correctedSentenceEn, {
                            accent,
                            rate: 0.96,
                            audioSource,
                            audioScope: 'sentence',
                            onUnsupported: onToast
                          })
                        }
                        aria-label="Nghe câu chuẩn"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-emerald-200/80 dark:border-emerald-700/70 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 active:scale-95 transition"
                      >
                        <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Nghe câu</span>
                      </button>
                    </div>
                    <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                      {currentQuestion.item.segments.map((seg, idx) => {
                        const isFix = idx === currentQuestion.item.errorSegmentIndex;
                        const text = isFix
                          ? currentQuestion.item.options[currentQuestion.item.correctIndex]
                          : seg;
                        const needsLeadingSpace = idx > 0 && !/^[.,;:?!]/.test(text);
                        return (
                          <span key={`fixed:${idx}`}>
                            {needsLeadingSpace ? ' ' : ''}
                            {isFix ? (
                              <mark className="px-1 py-0.5 rounded-md bg-emerald-200/90 dark:bg-emerald-800/80 text-emerald-950 dark:text-emerald-50 font-bold">
                                {text}
                              </mark>
                            ) : (
                              text
                            )}
                          </span>
                        );
                      })}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <span className="inline-block px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10.5px] font-bold">
                      Mẹo: {currentQuestion.item.ruleTipVi}
                    </span>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {currentQuestion.item.explainVi}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleNext}
                    className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm transition active:scale-[0.98]"
                  >
                    {currentIndex + 1 >= questions.length
                      ? 'Xem tổng kết →'
                      : 'Câu tiếp theo →'}
                  </button>
                </div>
              )}
            </div>

            <p className="px-2 text-center text-[10.5px] text-slate-400 dark:text-slate-500 leading-snug">
              Bài soát lỗi ngắn tự biên soạn (Tier 3) — kết hợp tự rà 4 lỗi này trong 5 phút cuối khi viết bài trên giấy.
            </p>
          </>
        ) : null}
      </div>

      <ConfirmModal state={confirmState} onCancel={() => setConfirmState(null)} />
    </div>
  );
}
