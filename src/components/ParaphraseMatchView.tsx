import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Volume2,
  XCircle
} from 'lucide-react';
import { IELTS_4_TO_6_TOPICS, IELTS_65_TOPICS } from '../data/decks';
import { inferDeck, matchesUnitFilter } from '../domain/deckHelpers';
import { getCleanCollocations } from '../domain/lexicalDrill';
import type {
  PracticeSessionInput,
  PracticeSessionRewardDelta
} from '../domain/practiceMotivation';
import {
  buildParaphraseSession,
  buildRetrySession,
  countEligibleInScope,
  getCleanSynonyms,
  getParaphraseEligibleCards,
  matchesParaphraseBand,
  type ParaphraseBandFilter,
  type ParaphraseOption,
  type ParaphraseQuestion,
  type ParaphraseScope,
  type ParaphraseTopicFilter
} from '../domain/paraphraseMatch';
import {
  computeReadingProgressStats,
  readReadingHistory,
  recordReadingItemResult,
  type ReadingHistoryMap
} from '../domain/readingProgress';
import { speakText } from '../domain/tts';
import type { AccentPreference, AudioSourcePreference, DeckId, EffectiveCard } from '../types/vocab';
import { ConfirmModal, type ConfirmState } from './ConfirmModal';
import { PracticeRewardBanner } from './PracticeRewardBanner';

interface ParaphraseMatchViewProps {
  cards: EffectiveCard[];
  deckFilter: DeckId;
  unitFilter: string;
  accent: AccentPreference;
  audioSource?: AudioSourcePreference;
  initialBandFilter?: ParaphraseBandFilter;
  embedded?: boolean;
  onCompleteSession?: (
    result: Omit<PracticeSessionInput, 'skill'>
  ) => Promise<PracticeSessionRewardDelta | null> | void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const OPTION_LABELS = ['A', 'B', 'C', 'D'] as const;
const BAND_TABS: ReadonlyArray<{ id: ParaphraseBandFilter; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: '4.5-5.0', label: '4.5–5.0' },
  { id: '5.5', label: '5.5' },
  { id: '6.0', label: '6.0' },
  { id: '6.5', label: '6.5' }
];

export function ParaphraseMatchView({
  cards,
  deckFilter,
  unitFilter,
  accent,
  audioSource,
  initialBandFilter,
  embedded = false,
  onCompleteSession,
  onClose,
  onToast
}: ParaphraseMatchViewProps) {
  const [scope, setScope] = useState<ParaphraseScope>('all_ielts');
  const [bandFilter, setBandFilter] = useState<ParaphraseBandFilter>(
    initialBandFilter ?? 'all'
  );
  const [topicFilter, setTopicFilter] = useState<ParaphraseTopicFilter>('all');
  const [questionCount, setQuestionCount] = useState<5 | 10 | 15>(10);
  const [showFilters, setShowFilters] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [sessionSeed, setSessionSeed] = useState(0);
  const [retryQuestions, setRetryQuestions] = useState<ParaphraseQuestion[] | null>(null);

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
  const [missedCards, setMissedCards] = useState<EffectiveCard[]>([]);
  const [finished, setFinished] = useState(false);
  const [rewardDelta, setRewardDelta] = useState<PracticeSessionRewardDelta | null>(null);
  const sessionStartMsRef = useRef<number>(Date.now());
  const recordedSessionRef = useRef<boolean>(false);

  const isRetrySession = retryQuestions !== null;

  const scopedEligibleCount = useMemo(
    () => countEligibleInScope(cards, deckFilter, unitFilter),
    [cards, deckFilter, unitFilter]
  );

  const generated = useMemo(
    () =>
      buildParaphraseSession({
        allCards: cards,
        deckFilter,
        unitFilter,
        scope,
        bandFilter,
        topicFilter,
        history: sessionHistorySnapshot,
        count: questionCount
      }),
    [
      cards,
      deckFilter,
      unitFilter,
      scope,
      bandFilter,
      topicFilter,
      sessionHistorySnapshot,
      questionCount,
      sessionSeed
    ]
  );

  const filteredPoolForStats = useMemo(() => {
    const allEligible = getParaphraseEligibleCards(cards);
    const source =
      generated.effectiveScope === 'current_deck'
        ? allEligible.filter(
            (c) => inferDeck(c) === deckFilter && matchesUnitFilter(c, unitFilter)
          )
        : allEligible;
    return source.filter((c) => {
      if (!matchesParaphraseBand(c, bandFilter)) return false;
      if (topicFilter !== 'all' && !matchesUnitFilter(c, topicFilter)) return false;
      return true;
    });
  }, [cards, generated.effectiveScope, deckFilter, unitFilter, bandFilter, topicFilter]);

  const progressStats = useMemo(
    () => computeReadingProgressStats(filteredPoolForStats, readingHistory),
    [filteredPoolForStats, readingHistory]
  );

  const questions = retryQuestions ?? generated.questions;
  const currentQuestion = questions[currentIndex] || null;
  const selectedOption =
    currentQuestion && selectedOptionId
      ? currentQuestion.options.find((o) => o.id === selectedOptionId) || null
      : null;
  const isAnswered = selectedOption !== null;
  const hasActiveProgress = !finished && (currentIndex > 0 || isAnswered);

  const cleanCollocations = useMemo(
    () => (currentQuestion ? getCleanCollocations(currentQuestion.card).slice(0, 2) : []),
    [currentQuestion]
  );

  const speakPrompt = useCallback(
    (q: ParaphraseQuestion) => {
      const isForward = q.direction === 'context_to_paraphrase';
      void speakText(q.promptText, {
        accent,
        rate: 1.0,
        ...(isForward ? { pos: q.card.pos, ipa: q.card.ipa } : {}),
        audioSource,
        audioScope: 'word',
        onUnsupported: onToast
      });
    },
    [accent, audioSource, onToast]
  );

  const resetProgress = useCallback(() => {
    setCurrentIndex(0);
    setSelectedOptionId(null);
    setCorrectCount(0);
    setCombo(0);
    setBestCombo(0);
    setMissedCards([]);
    setFinished(false);
    setRewardDelta(null);
    sessionStartMsRef.current = Date.now();
    recordedSessionRef.current = false;
  }, []);

  const refreshSessionSnapshot = useCallback(() => {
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
    refreshSessionSnapshot();
    resetProgress();
    setSessionSeed((s) => s + 1);
  }, [refreshSessionSnapshot, resetProgress]);

  const startMissedRetry = useCallback(() => {
    const nextRetry = buildRetrySession(missedCards, cards);
    if (nextRetry.length === 0) {
      startFreshSession();
      return;
    }
    setRetryQuestions(nextRetry);
    resetProgress();
  }, [cards, missedCards, resetProgress, startFreshSession]);

  const resetAllFilters = useCallback(() => {
    setScope('all_ielts');
    setBandFilter('all');
    setTopicFilter('all');
    setRetryQuestions(null);
    refreshSessionSnapshot();
    resetProgress();
  }, [refreshSessionSnapshot, resetProgress]);

  const handleSelectOption = useCallback(
    (option: ParaphraseOption) => {
      if (!currentQuestion || isAnswered) return;
      setSelectedOptionId(option.id);
      const nextHistory = recordReadingItemResult(currentQuestion.card.id, option.isCorrect, {
        kind: 'paraphrase',
        questionType: 'paraphrase',
        band: currentQuestion.card.bandTarget ?? undefined
      });
      setReadingHistory(nextHistory);

      if (option.isCorrect) {
        setCorrectCount((prev) => prev + 1);
        setCombo((prev) => {
          const next = prev + 1;
          setBestCombo((best) => Math.max(best, next));
          return next;
        });
      } else {
        setCombo(0);
        setMissedCards((prev) =>
          prev.some((c) => c.id === currentQuestion.card.id)
            ? prev
            : [...prev, currentQuestion.card]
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
      setCurrentIndex((prev) => prev + 1);
      setSelectedOptionId(null);
    }
  }, [correctCount, currentIndex, isAnswered, isRetrySession, onCompleteSession, questions.length]);

  // Keyboard shortcuts: 1-4 pick option, Space/Enter next, R speak prompt (never leaks answer), Esc exit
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
        const idx = Number(e.key) - 1;
        const opt = currentQuestion.options[idx];
        if (opt) {
          e.preventDefault();
          handleSelectOption(opt);
        }
      } else if (isAnswered && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        handleNext();
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        speakPrompt(currentQuestion);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    accent,
    audioSource,
    currentQuestion,
    finished,
    handleNext,
    handleSelectOption,
    isAnswered,
    onClose,
    onToast,
    speakPrompt
  ]);

  const progressPct =
    questions.length > 0
      ? Math.round(
          ((finished ? questions.length : currentIndex + (isAnswered ? 1 : 0)) / questions.length) *
            100
        )
      : 0;

  const activeFilterCount =
    (bandFilter !== 'all' ? 1 : 0) +
    (topicFilter !== 'all' ? 1 : 0) +
    (scope === 'current_deck' ? 1 : 0);

  const Container = embedded ? 'div' : 'main';

  return (
    <Container
      style={
        embedded
          ? { paddingBottom: 'max(12px, var(--sab))' }
          : { paddingTop: 'max(12px, var(--sat))', paddingBottom: 'max(12px, var(--sab))' }
      }
      className={`flex-1 flex flex-col min-h-0 overflow-hidden px-4 ${embedded ? 'pt-2' : ''}`}
    >
      {/* Top Header Bar (hidden when embedded in ReadingView) */}
      {!embedded && (
        <div className="shrink-0 flex items-center justify-between gap-2 mb-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 text-xs font-bold text-slate-700 dark:text-slate-200 transition active:scale-95"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Quay lại</span>
          </button>

          <div className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-700 dark:text-indigo-300">
            <Shuffle className="w-3.5 h-3.5" />
            <span>Paraphrase Match</span>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-bold">
            {combo >= 2 && !finished && (
              <span className="px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300">
                🔥 {combo}
              </span>
            )}
            <span className="px-2 py-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 tabular-nums">
              {finished
                ? `${correctCount}/${questions.length}`
                : `${Math.min(currentIndex + 1, questions.length)}/${questions.length}`}
            </span>
          </div>
        </div>
      )}

      {/* Compact Control Row: Progress summary + Filter toggle + Count */}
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
            {embedded
              ? `${finished ? `${correctCount}/${questions.length}` : `${Math.min(currentIndex + 1, questions.length)}/${questions.length}`} · Vững ${progressStats.mastered}/${progressStats.total}`
              : `Đã làm ${progressStats.seen}/${progressStats.total} · Vững ${progressStats.mastered}`}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {embedded && combo >= 2 && !finished && (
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

      {/* Expandable Filters: Band, Topic, Scope, Count */}
      {showFilters && (
        <div className="shrink-0 mb-2.5 p-3 rounded-2xl bg-white dark:bg-slate-800/95 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5 shadow-2xs max-h-[45vh] overflow-y-auto overscroll-contain">
          {/* Session Count */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              Số câu mỗi lượt
            </span>
            <div className="flex items-center gap-1">
              {([5, 10, 15] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() =>
                    runWithSessionGuard(() => {
                      setQuestionCount(n);
                      setRetryQuestions(null);
                      refreshSessionSnapshot();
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
          {/* Scope */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Nguồn</span>
            <div className="flex items-center gap-1 p-0.5 rounded-xl bg-slate-100 dark:bg-slate-900">
              <button
                type="button"
                disabled={scopedEligibleCount === 0}
                onClick={() =>
                  runWithSessionGuard(() => {
                    setScope('current_deck');
                    setRetryQuestions(null);
                    refreshSessionSnapshot();
                    resetProgress();
                  })
                }
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition disabled:opacity-40 ${
                  generated.effectiveScope === 'current_deck' && !retryQuestions
                    ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Bộ hiện tại ({scopedEligibleCount})
              </button>
              <button
                type="button"
                onClick={() =>
                  runWithSessionGuard(() => {
                    setScope('all_ielts');
                    setRetryQuestions(null);
                    refreshSessionSnapshot();
                    resetProgress();
                  })
                }
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                  generated.effectiveScope === 'all_ielts' && !retryQuestions
                    ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Tất cả IELTS
              </button>
            </div>
          </div>

          {/* Band Filter */}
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
                      refreshSessionSnapshot();
                      resetProgress();
                    })
                  }
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition ${
                    bandFilter === b.id
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>

          {/* Topic Filter */}
          <div className="space-y-1">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
              Chủ đề
            </span>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() =>
                  runWithSessionGuard(() => {
                    setTopicFilter('all');
                    setRetryQuestions(null);
                    refreshSessionSnapshot();
                    resetProgress();
                  })
                }
                className={`px-2.5 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap shrink-0 transition ${
                  topicFilter === 'all'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300'
                }`}
              >
                Tất cả chủ đề
              </button>
              {(generated.effectiveScope === 'current_deck' && deckFilter === 'ielts6to65'
                ? IELTS_65_TOPICS
                : [...IELTS_4_TO_6_TOPICS, ...IELTS_65_TOPICS]
              ).map((topic) => (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() =>
                    runWithSessionGuard(() => {
                      setTopicFilter(topic.id);
                      setRetryQuestions(null);
                      refreshSessionSnapshot();
                      resetProgress();
                    })
                  }
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap shrink-0 transition ${
                    topicFilter === topic.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {topic.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Progress Bar */}
      <div className="shrink-0 w-full h-1.5 bg-slate-200/90 dark:bg-slate-700/70 rounded-full overflow-hidden mb-3">
        <div
          className="h-full bg-gradient-to-r from-emerald-500 to-indigo-500 rounded-full transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Main Content */}
      {questions.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 bg-white dark:bg-slate-800/80 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 mb-3 space-y-3">
          <div className="text-3xl">📚</div>
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            {generated.totalEligibleInScope > 0
              ? 'Không có từ phù hợp bộ lọc hiện tại'
              : 'Đang nạp kho từ Paraphrase...'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs">
            {generated.totalEligibleInScope > 0
              ? 'Hãy thử đổi mục tiêu Band hoặc chọn "Tất cả chủ đề" để tiếp tục luyện tập.'
              : 'Cần tối thiểu 4 thẻ có trường đồng nghĩa (synonyms) để tạo bài luyện Reading Paraphrase.'}
          </p>
          {generated.totalEligibleInScope > 0 && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="px-4 py-2 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition active:scale-95"
            >
              Đặt lại bộ lọc
            </button>
          )}
        </div>
      ) : finished ? (
        /* Session Summary */
        <div className="flex-1 overflow-y-auto no-scrollbar pb-3">
          <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-5 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-4">
            <div className="text-center space-y-2">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-100 dark:bg-emerald-950/70 flex items-center justify-center text-3xl">
                {correctCount === questions.length
                  ? '🏆'
                  : correctCount >= questions.length * 0.7
                    ? '🎯'
                    : '💪'}
              </div>
              <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                {isRetrySession ? 'Hoàn thành ôn câu sai!' : 'Hoàn thành Paraphrase Match!'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isRetrySession
                  ? 'Lượt ôn câu sai — không cộng thêm điểm tuần.'
                  : 'Luyện nhận diện cụm đồng nghĩa Reading không làm đổi lịch ôn từ vựng FSRS.'}
              </p>
            </div>

            {!isRetrySession && <PracticeRewardBanner delta={rewardDelta} />}

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/60 dark:border-emerald-800/50">
                <div className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400">
                  {correctCount}/{questions.length}
                </div>
                <div className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80 font-medium">
                  Chính xác
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/60 dark:border-indigo-800/50">
                <div className="text-xl font-extrabold text-indigo-600 dark:text-indigo-400">
                  {Math.round((correctCount / Math.max(1, questions.length)) * 100)}%
                </div>
                <div className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80 font-medium">
                  Tỷ lệ đúng
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-800/50">
                <div className="text-xl font-extrabold text-amber-600 dark:text-amber-400">
                  {bestCombo}
                </div>
                <div className="text-[11px] text-amber-700/80 dark:text-amber-300/80 font-medium">
                  Combo tối đa
                </div>
              </div>
            </div>

            {missedCards.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold text-rose-600 dark:text-rose-400">
                  Các từ cần ôn lại ({missedCards.length}):
                </div>
                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                  {missedCards.map((c) => (
                    <div
                      key={c.id}
                      className="p-2.5 rounded-xl bg-rose-50/60 dark:bg-rose-950/25 border border-rose-200/60 dark:border-rose-900/50 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                          {c.word}{' '}
                          <span className="font-normal text-slate-500 dark:text-slate-400">
                            ↔ {getCleanSynonyms(c).slice(0, 2).join(', ')}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                          {c.meaning}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void speakText(c.word, {
                            accent,
                            rate: 1.0,
                            pos: c.pos,
                            ipa: c.ipa,
                            audioSource,
                            audioScope: 'word',
                            onUnsupported: onToast
                          })
                        }
                        className="p-1.5 rounded-lg bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-300 shrink-0"
                        title="Nghe phát âm"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2 pt-1">
              {missedCards.length > 0 && (
                <button
                  type="button"
                  onClick={startMissedRetry}
                  className="w-full py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md shadow-rose-500/20 transition active:scale-[0.98]"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Ôn lại {missedCards.length} câu làm sai</span>
                </button>
              )}
              <button
                type="button"
                onClick={startFreshSession}
                className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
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
        /* Active Question View */
        <div className="flex-1 flex flex-col min-h-0 overflow-y-auto no-scrollbar space-y-3 pb-3">
          {/* Prompt Card */}
          <div className="bg-white dark:bg-slate-800/95 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 truncate">
                {currentQuestion.direction === 'context_to_paraphrase'
                  ? 'Ngữ cảnh → Paraphrase'
                  : 'Paraphrase → Từ gốc'}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {currentQuestion.card.pos}
                </span>
                {currentQuestion.card.bandTarget && (
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300">
                    Band {currentQuestion.card.bandTarget}
                  </span>
                )}
              </div>
            </div>

            {currentQuestion.direction === 'context_to_paraphrase' ? (
              <div className="space-y-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Chọn cụm đồng nghĩa sát nhất với phần tô sáng:
                </p>
                {currentQuestion.contextHighlight ? (
                  <div className="bg-slate-50 dark:bg-slate-900/70 p-3.5 rounded-2xl border border-slate-100 dark:border-slate-700/70 space-y-2">
                    <p className="text-sm sm:text-base leading-relaxed text-slate-800 dark:text-slate-100">
                      {currentQuestion.contextHighlight.before}
                      <mark className="px-1.5 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-900/80 text-indigo-800 dark:text-indigo-200 font-extrabold">
                        {currentQuestion.contextHighlight.matchedText}
                      </mark>
                      {currentQuestion.contextHighlight.after}
                    </p>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => speakPrompt(currentQuestion)}
                        title="Nghe phát âm cụm từ (Phím R)"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-[11px] font-bold text-indigo-600 dark:text-indigo-300 active:scale-95 transition"
                      >
                        <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Nghe cụm từ</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 py-3 px-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-700/70">
                    <span className="text-xl sm:text-2xl font-extrabold text-indigo-700 dark:text-indigo-300">
                      {currentQuestion.promptText}
                    </span>
                    <button
                      type="button"
                      onClick={() => speakPrompt(currentQuestion)}
                      title="Nghe phát âm cụm từ (Phím R)"
                      aria-label="Nghe phát âm cụm từ"
                      className="p-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-indigo-600 dark:text-indigo-300 active:scale-90 shrink-0 transition"
                    >
                      <Volume2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Chọn từ/cụm học thuật khớp với paraphrase và chỗ trống:
                </p>
                <div className="flex items-center justify-between gap-2 py-2.5 px-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/35 border border-indigo-200/70 dark:border-indigo-800/60">
                  <div className="text-lg sm:text-xl font-extrabold text-indigo-800 dark:text-indigo-200 min-w-0">
                    "{currentQuestion.promptText}"
                  </div>
                  <button
                    type="button"
                    onClick={() => speakPrompt(currentQuestion)}
                    title="Nghe cụm paraphrase (Phím R)"
                    aria-label="Nghe cụm paraphrase"
                    className="p-2 rounded-xl bg-white/90 dark:bg-slate-800 border border-indigo-200/70 dark:border-slate-700 text-indigo-600 dark:text-indigo-300 active:scale-90 shrink-0 transition"
                  >
                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
                {currentQuestion.contextHighlight && (
                  <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-900/70 p-3 rounded-2xl border border-slate-100 dark:border-slate-700/70">
                    {currentQuestion.contextHighlight.before}
                    <span className="inline-block px-2 py-0.5 mx-0.5 rounded-md bg-amber-100/90 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 font-extrabold tracking-wide">
                      {isAnswered ? currentQuestion.contextHighlight.matchedText : '_____'}
                    </span>
                    {currentQuestion.contextHighlight.after}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* 4 Multiple-Choice Options */}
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
                  className={`w-full px-3.5 py-3 rounded-2xl border text-left flex items-center gap-3 transition ${
                    !isAnswered ? 'active:scale-[0.99]' : ''
                  } ${btnStyle}`}
                >
                  <span
                    className={`w-7 h-7 rounded-xl text-xs font-extrabold flex items-center justify-center shrink-0 ${
                      isAnswered && opt.isCorrect
                        ? 'bg-emerald-600 text-white'
                        : isAnswered && isPicked
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {OPTION_LABELS[idx]}
                  </span>
                  <span className="text-sm font-bold flex-1 leading-snug">{opt.text}</span>
                  {isAnswered && opt.isCorrect && (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  )}
                  {isAnswered && isPicked && !opt.isCorrect && (
                    <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Post-Answer Explanation Card */}
          {isAnswered && (
            <div className="bg-white dark:bg-slate-800/95 rounded-3xl p-4 border border-indigo-200/80 dark:border-indigo-800/60 shadow-sm space-y-2.5">
              {selectedOption && !selectedOption.isCorrect && (
                <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-800/60 text-xs text-rose-800 dark:text-rose-200">
                  ⚠️ Bạn chọn <strong>{selectedOption.text}</strong> (từ <em>{selectedOption.sourceWord}</em>) ={' '}
                  <strong>{selectedOption.sourceMeaning}</strong>
                </div>
              )}

              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {currentQuestion.card.word}
                    {currentQuestion.card.ipa && (
                      <span className="ml-2 text-xs font-mono font-normal text-slate-400">
                        {currentQuestion.card.ipa}
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 mt-0.5">
                    {currentQuestion.card.meaning}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void speakText(currentQuestion.card.word, {
                      accent,
                      rate: 1.0,
                      pos: currentQuestion.card.pos,
                      ipa: currentQuestion.card.ipa,
                      audioSource,
                      audioScope: 'word',
                      onUnsupported: onToast
                    })
                  }
                  className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-300 shrink-0"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {getCleanSynonyms(currentQuestion.card).map((syn) => (
                  <button
                    key={syn}
                    type="button"
                    onClick={() =>
                      void speakText(syn, {
                        accent,
                        rate: 1.0,
                        audioSource,
                        audioScope: 'word',
                        onUnsupported: onToast
                      })
                    }
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-800/50 text-xs font-semibold text-emerald-800 dark:text-emerald-200 hover:brightness-95"
                  >
                    ↔ {syn}
                  </button>
                ))}
              </div>

              {currentQuestion.card.exampleVi && (
                <p className="text-xs text-slate-500 dark:text-slate-400 italic leading-relaxed">
                  "{currentQuestion.card.exampleVi}"
                </p>
              )}

              {cleanCollocations.length > 0 && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  <strong className="text-slate-700 dark:text-slate-300">Collocation:</strong>{' '}
                  {cleanCollocations.join(' · ')}
                </div>
              )}

              <button
                type="button"
                onClick={handleNext}
                className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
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
    </Container>
  );
}
