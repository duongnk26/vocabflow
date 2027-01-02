import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Volume2,
  XCircle
} from 'lucide-react';
import { loadReadingSentences } from '../data/readingLoader';
import type {
  PracticeSessionInput,
  PracticeSessionRewardDelta
} from '../domain/practiceMotivation';
import {
  highlightQuoteInSentence,
  type ReadingBandFilter
} from '../domain/readingPassage';
import {
  computeReadingProgressStats,
  readReadingHistory,
  recordReadingItemResult,
  type ReadingHistoryMap
} from '../domain/readingProgress';
import {
  buildSentenceLabSession,
  buildSentenceRetrySession,
  filterSentenceItems,
  SENTENCE_TRANSFORM_META,
  type ReadingSentenceItem,
  type ReadingSentenceOption,
  type ReadingSentenceQuestion,
  type SentenceDrillFilter
} from '../domain/readingSentence';
import { speakText } from '../domain/tts';
import type { AccentPreference, AudioSourcePreference } from '../types/vocab';
import { ConfirmModal, type ConfirmState } from './ConfirmModal';
import { PracticeRewardBanner } from './PracticeRewardBanner';

interface SentenceLabViewProps {
  accent: AccentPreference;
  audioSource?: AudioSourcePreference;
  onCompleteSession?: (
    result: Omit<PracticeSessionInput, 'skill'>
  ) => Promise<PracticeSessionRewardDelta | null> | void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const OPTION_LABELS = ['A', 'B', 'C', 'D'] as const;
const TYPE_TABS: ReadonlyArray<{ id: SentenceDrillFilter; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'sentence_paraphrase', label: 'Paraphrase câu' },
  { id: 'pronoun_reference', label: 'Quy chiếu' }
];
const BAND_TABS: ReadonlyArray<{ id: ReadingBandFilter; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: '4.5-5.0', label: '4.5–5.0' },
  { id: '5.5', label: '5.5' },
  { id: '6.0', label: '6.0' },
  { id: '6.5', label: '6.5' }
];

export function SentenceLabView({
  accent,
  audioSource,
  onCompleteSession,
  onClose,
  onToast
}: SentenceLabViewProps) {
  const [items, setItems] = useState<ReadingSentenceItem[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<SentenceDrillFilter>('all');
  const [bandFilter, setBandFilter] = useState<ReadingBandFilter>('all');
  const [questionCount, setQuestionCount] = useState<5 | 10>(10);
  const [showFilters, setShowFilters] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [sessionSeed, setSessionSeed] = useState(0);
  const [retryQuestions, setRetryQuestions] = useState<ReadingSentenceQuestion[] | null>(null);

  const [readingHistory, setReadingHistory] = useState<ReadingHistoryMap>(() =>
    readReadingHistory()
  );
  const [sessionHistorySnapshot, setSessionHistorySnapshot] = useState<ReadingHistoryMap>(() =>
    readReadingHistory()
  );

  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [missedItems, setMissedItems] = useState<ReadingSentenceItem[]>([]);
  const [finished, setFinished] = useState(false);
  const [rewardDelta, setRewardDelta] = useState<PracticeSessionRewardDelta | null>(null);
  const sessionStartMsRef = useRef<number>(Date.now());
  const recordedSessionRef = useRef<boolean>(false);

  const isRetrySession = retryQuestions !== null;

  useEffect(() => {
    let active = true;
    loadReadingSentences()
      .then((data) => {
        if (active) setItems(data);
      })
      .catch(() => {
        if (active) setLoadError('Không tải được bộ bài tập câu phức. Vui lòng thử lại.');
      });
    return () => {
      active = false;
    };
  }, []);

  const generated = useMemo(() => {
    if (!items) return { questions: [], eligibleCount: 0 };
    return buildSentenceLabSession({
      items,
      typeFilter,
      bandFilter,
      history: sessionHistorySnapshot,
      count: questionCount
    });
  }, [items, typeFilter, bandFilter, sessionHistorySnapshot, questionCount, sessionSeed]);

  const progressStats = useMemo(() => {
    if (!items) return { total: 0, seen: 0, mastered: 0, missed: 0 };
    const filtered = filterSentenceItems(items, { typeFilter, bandFilter });
    return computeReadingProgressStats(filtered, readingHistory);
  }, [items, typeFilter, bandFilter, readingHistory]);

  const questions = retryQuestions ?? generated.questions;
  const currentQuestion = questions[currentIndex] ?? null;
  const selectedOption =
    currentQuestion && selectedOptionId
      ? currentQuestion.options.find((o) => o.id === selectedOptionId) ?? null
      : null;
  const isAnswered = selectedOption !== null;
  const hasActiveProgress = !finished && (currentIndex > 0 || isAnswered);

  const highlightSeg = useMemo(() => {
    if (!currentQuestion) return null;
    return highlightQuoteInSentence(
      currentQuestion.item.sentenceEn,
      currentQuestion.item.targetPhrase
    );
  }, [currentQuestion]);

  const resetProgress = useCallback(() => {
    setCurrentIndex(0);
    setSelectedOptionId(null);
    setCorrectCount(0);
    setCombo(0);
    setBestCombo(0);
    setMissedItems([]);
    setFinished(false);
    setRewardDelta(null);
    sessionStartMsRef.current = Date.now();
    recordedSessionRef.current = false;
  }, []);

  const refreshSnapshot = useCallback(() => {
    setSessionHistorySnapshot(readReadingHistory());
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
    resetProgress();
    setSessionSeed((s) => s + 1);
  }, [refreshSnapshot, resetProgress]);

  const startMissedRetry = useCallback(() => {
    const retry = buildSentenceRetrySession(missedItems);
    if (retry.length === 0) {
      startFreshSession();
      return;
    }
    setRetryQuestions(retry);
    resetProgress();
  }, [missedItems, resetProgress, startFreshSession]);

  const handleSelectOption = useCallback(
    (opt: ReadingSentenceOption) => {
      if (!currentQuestion || isAnswered) return;
      setSelectedOptionId(opt.id);
      const nextHistory = recordReadingItemResult(currentQuestion.item.id, opt.isCorrect, {
        kind: 'sentence',
        questionType: currentQuestion.item.type,
        band: currentQuestion.item.band
      });
      setReadingHistory(nextHistory);

      if (opt.isCorrect) {
        setCorrectCount((c) => c + 1);
        setCombo((c) => {
          const next = c + 1;
          setBestCombo((best) => Math.max(best, next));
          return next;
        });
      } else {
        setCombo(0);
        setMissedItems((prev) =>
          prev.some((x) => x.id === currentQuestion.item.id)
            ? prev
            : [...prev, currentQuestion.item]
        );
      }
    },
    [currentQuestion, isAnswered]
  );

  const handleNext = useCallback(() => {
    if (!isAnswered) return;
    if (currentIndex + 1 >= questions.length) {
      setFinished(true);
      if (!isRetrySession && !recordedSessionRef.current) {
        recordedSessionRef.current = true;
        const durationSec = Math.max(1, Math.round((Date.now() - sessionStartMsRef.current) / 1000));
        void Promise.resolve(
          onCompleteSession?.({
            totalItems: questions.length,
            correctItems: correctCount,
            durationSec
          })
        ).then((delta) => {
          if (delta) setRewardDelta(delta);
        });
      }
    } else {
      setCurrentIndex((i) => i + 1);
      setSelectedOptionId(null);
    }
  }, [correctCount, currentIndex, isAnswered, isRetrySession, onCompleteSession, questions.length]);

  useEffect(() => {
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
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (finished || !currentQuestion) return;
      if (!isAnswered && (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')) {
        const opt = currentQuestion.options[Number(e.key) - 1];
        if (opt) {
          e.preventDefault();
          handleSelectOption(opt);
        }
      } else if (isAnswered && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        handleNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentQuestion, finished, handleNext, handleSelectOption, isAnswered, onClose]);

  const progressPct =
    questions.length > 0
      ? Math.round(
          ((finished ? questions.length : currentIndex + (isAnswered ? 1 : 0)) / questions.length) *
            100
        )
      : 0;

  const activeFilterCount = (typeFilter !== 'all' ? 1 : 0) + (bandFilter !== 'all' ? 1 : 0);

  if (loadError) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2">
        <div className="text-3xl">⚠️</div>
        <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{loadError}</p>
      </div>
    );
  }

  if (!items) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 gap-2 text-slate-500 dark:text-slate-400">
        <Loader2 className="w-5 h-5 animate-spin text-indigo-500" />
        <p className="text-xs font-semibold">Đang nạp bài luyện câu phức...</p>
      </div>
    );
  }

  return (
    <div
      style={{ paddingBottom: 'max(12px, var(--sab))' }}
      className="flex-1 flex flex-col min-h-0 overflow-hidden px-4 pt-2"
    >
      {/* Compact Control Row */}
      <div className="shrink-0 flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold border transition active:scale-95 ${
              showFilters || activeFilterCount > 0
                ? 'bg-indigo-50 dark:bg-indigo-950/70 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300'
                : 'bg-white dark:bg-slate-800 border-slate-200/80 dark:border-slate-700/80 text-slate-600 dark:text-slate-300'
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Lọc{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
          </button>

          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate tabular-nums">
            {finished
              ? `${correctCount}/${questions.length}`
              : `${Math.min(currentIndex + 1, questions.length)}/${questions.length}`}{' '}
            · Vững {progressStats.mastered}/{progressStats.total}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {combo >= 2 && !finished && (
            <span className="px-1.5 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 text-[11px] font-bold">
              🔥{combo}
            </span>
          )}
          {!retryQuestions && (
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700/80 text-slate-500 dark:text-slate-400 text-[11px] font-semibold transition active:scale-95"
              title="Đổi số câu mỗi lượt trong bộ lọc"
            >
              {questionCount} câu
            </button>
          )}
        </div>
      </div>

      {/* Expandable Filters */}
      {showFilters && (
        <div className="shrink-0 mb-2.5 p-3 rounded-2xl bg-white dark:bg-slate-800/95 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5 shadow-2xs max-h-[45vh] overflow-y-auto overscroll-contain">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              Số câu mỗi lượt
            </span>
            <div className="flex items-center gap-1">
              {([5, 10] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() =>
                    runWithSessionGuard(() => {
                      setQuestionCount(n);
                      setRetryQuestions(null);
                      refreshSnapshot();
                      resetProgress();
                    })
                  }
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                    questionCount === n && !retryQuestions
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {n} câu
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
              Dạng bài
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {TYPE_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() =>
                    runWithSessionGuard(() => {
                      setTypeFilter(t.id);
                      setRetryQuestions(null);
                      refreshSnapshot();
                      resetProgress();
                    })
                  }
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition ${
                    typeFilter === t.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
              Mục tiêu Band
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {BAND_TABS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() =>
                    runWithSessionGuard(() => {
                      setBandFilter(b.id);
                      setRetryQuestions(null);
                      refreshSnapshot();
                      resetProgress();
                    })
                  }
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition ${
                    bandFilter === b.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Progress Bar */}
      <div className="shrink-0 w-full h-1.5 bg-slate-200/90 dark:bg-slate-700/70 rounded-full overflow-hidden mb-3">
        <div
          className="h-full bg-gradient-to-r from-sky-500 to-indigo-500 rounded-full transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {questions.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 bg-white dark:bg-slate-800/80 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 space-y-3">
          <div className="text-3xl">🧩</div>
          <p className="text-sm font-bold text-slate-900 dark:text-white">
            Không có câu phù hợp bộ lọc hiện tại
          </p>
          <button
            type="button"
            onClick={() => {
              setTypeFilter('all');
              setBandFilter('all');
              refreshSnapshot();
              resetProgress();
            }}
            className="px-4 py-2 rounded-2xl bg-indigo-600 text-white text-xs font-bold"
          >
            Đặt lại bộ lọc
          </button>
        </div>
      ) : finished ? (
        <div className="flex-1 overflow-y-auto no-scrollbar pb-3">
          <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-5 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-4">
            <div className="text-center space-y-2">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-sky-100 dark:bg-sky-950/70 flex items-center justify-center text-3xl">
                {correctCount === questions.length
                  ? '🏆'
                  : correctCount >= questions.length * 0.7
                    ? '🎯'
                    : '💪'}
              </div>
              <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                {isRetrySession ? 'Hoàn thành ôn câu sai!' : 'Hoàn thành Sentence Lab!'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isRetrySession
                  ? 'Lượt ôn câu sai — không cộng thêm điểm tuần.'
                  : 'Đọc câu học thuật dài & quy chiếu đại từ là nền tảng kéo Reading từ 4.0 lên 6.0.'}
              </p>
            </div>

            {!isRetrySession && <PracticeRewardBanner delta={rewardDelta} />}

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/60 dark:border-emerald-800/50">
                <div className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400">
                  {correctCount}/{questions.length}
                </div>
                <div className="text-[11px] font-medium text-emerald-700/80 dark:text-emerald-300/80">
                  Chính xác
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/60 dark:border-indigo-800/50">
                <div className="text-xl font-extrabold text-indigo-600 dark:text-indigo-400">
                  {Math.round((correctCount / Math.max(1, questions.length)) * 100)}%
                </div>
                <div className="text-[11px] font-medium text-indigo-700/80 dark:text-indigo-300/80">
                  Tỷ lệ đúng
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-800/50">
                <div className="text-xl font-extrabold text-amber-600 dark:text-amber-400">
                  {bestCombo}
                </div>
                <div className="text-[11px] font-medium text-amber-700/80 dark:text-amber-300/80">
                  Combo tối đa
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              {missedItems.length > 0 && (
                <button
                  type="button"
                  onClick={startMissedRetry}
                  className="w-full py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition active:scale-[0.98]"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Ôn lại {missedItems.length} câu làm sai</span>
                </button>
              )}
              <button
                type="button"
                onClick={startFreshSession}
                className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition active:scale-[0.98]"
              >
                <Shuffle className="w-4 h-4" />
                <span>Luyện lượt mới ({questionCount} câu)</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-700/70 text-slate-700 dark:text-slate-200 font-semibold text-sm transition active:scale-[0.98]"
              >
                Quay lại Luyện thi
              </button>
            </div>
          </div>
        </div>
      ) : currentQuestion ? (
        <div className="flex-1 flex flex-col min-h-0 overflow-y-auto no-scrollbar space-y-3 pb-3">
          {/* Sentence Card */}
          <div className="bg-white dark:bg-slate-800/95 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 truncate">
                {SENTENCE_TRANSFORM_META[currentQuestion.item.transformTag].label}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold shrink-0 ${
                  currentQuestion.item.band === '6.5'
                    ? 'bg-violet-100 dark:bg-violet-950/80 text-violet-700 dark:text-violet-300'
                    : 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                Band {currentQuestion.item.band}
              </span>
            </div>

            <div className="bg-slate-50 dark:bg-slate-900/70 p-3.5 rounded-2xl border border-slate-100 dark:border-slate-700/70 space-y-2">
              <p className="text-sm sm:text-[15px] leading-relaxed text-slate-800 dark:text-slate-100">
                {highlightSeg ? (
                  <>
                    {highlightSeg.before}
                    <mark className="px-1 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/70 text-amber-900 dark:text-amber-100 font-bold">
                      {highlightSeg.match}
                    </mark>
                    {highlightSeg.after}
                  </>
                ) : (
                  currentQuestion.item.sentenceEn
                )}
              </p>
              <div className="flex items-center justify-between gap-2">
                {currentQuestion.item.sourceAttribution ? (
                  <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 truncate">
                    Nguồn mở: {currentQuestion.item.sourceAttribution.source.split(',')[0]} ·{' '}
                    {currentQuestion.item.sourceAttribution.license}
                  </span>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() =>
                    void speakText(currentQuestion.item.sentenceEn, {
                      accent,
                      rate: 0.95,
                      audioSource,
                      audioScope: 'sentence',
                      onUnsupported: onToast
                    })
                  }
                  aria-label="Nghe câu tiếng Anh"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-[11px] font-bold text-sky-600 dark:text-sky-300 active:scale-95 transition"
                >
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Nghe câu</span>
                </button>
              </div>
            </div>

            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              {currentQuestion.item.prompt}
            </p>
          </div>

          {/* 4 Options */}
          <div className="grid grid-cols-1 gap-2">
            {currentQuestion.options.map((opt, idx) => {
              const isPicked = selectedOptionId === opt.id;
              let btnStyle =
                'bg-white dark:bg-slate-800/90 border-slate-200/80 dark:border-slate-700/80 hover:border-indigo-400 text-slate-800 dark:text-slate-100';
              if (isAnswered) {
                if (opt.isCorrect) {
                  btnStyle =
                    'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-100 ring-1 ring-emerald-400';
                } else if (isPicked) {
                  btnStyle =
                    'bg-rose-50 dark:bg-rose-950/50 border-rose-400 dark:border-rose-700 text-rose-900 dark:text-rose-100';
                } else {
                  btnStyle =
                    'bg-slate-50 dark:bg-slate-800/40 border-slate-200/50 dark:border-slate-800 text-slate-400 dark:text-slate-500 opacity-70';
                }
              }

              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isAnswered}
                  onClick={() => handleSelectOption(opt)}
                  className={`w-full px-3.5 py-3 rounded-2xl border text-left flex items-start gap-3 transition ${
                    !isAnswered ? 'active:scale-[0.99]' : ''
                  } ${btnStyle}`}
                >
                  <span
                    className={`w-7 h-7 rounded-xl text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5 ${
                      isAnswered && opt.isCorrect
                        ? 'bg-emerald-600 text-white'
                        : isAnswered && isPicked
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {OPTION_LABELS[idx]}
                  </span>
                  <span className="text-[13px] font-semibold flex-1 leading-snug">{opt.text}</span>
                  {isAnswered && opt.isCorrect && (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  )}
                  {isAnswered && isPicked && !opt.isCorrect && (
                    <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Explanation Card */}
          {isAnswered && (
            <div className="bg-white dark:bg-slate-800/95 rounded-3xl p-4 border border-indigo-200/80 dark:border-indigo-800/60 shadow-sm space-y-2.5">
              {selectedOption && !selectedOption.isCorrect && selectedOption.isTrap && (
                <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/60 text-xs font-semibold text-amber-800 dark:text-amber-200">
                  ⚠️ Bạn vừa chạm đúng phương án bẫy phổ biến trong IELTS Reading!
                </div>
              )}
              <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                {currentQuestion.item.explanationVi}
              </p>
              <button
                type="button"
                onClick={handleNext}
                className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm transition active:scale-[0.98]"
              >
                {currentIndex + 1 >= questions.length
                  ? 'Xem kết quả →'
                  : 'Câu tiếp theo → (Space)'}
              </button>
            </div>
          )}
        </div>
      ) : null}

      <ConfirmModal state={confirmState} onCancel={() => setConfirmState(null)} />
    </div>
  );
}
