import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Layers,
  RotateCcw,
  Volume2,
  XCircle
} from 'lucide-react';
import {
  buildLexicalDrillSession,
  buildLexicalRetrySession,
  countLexicalDrillEligible,
  getCleanCollocations,
  type LexicalDrillMode,
  type LexicalDrillOption,
  type LexicalDrillQuestion,
  type LexicalDrillScope,
  type LexicalInputMode
} from '../domain/lexicalDrill';
import type {
  PracticeSessionInput,
  PracticeSessionRewardDelta
} from '../domain/practiceMotivation';
import { evaluateSpelling, type SpellingEvaluation } from '../domain/studyModes';
import { speakText } from '../domain/tts';
import type { AccentPreference, AudioSourcePreference, DeckId, EffectiveCard } from '../types/vocab';
import { PracticeRewardBanner } from './PracticeRewardBanner';

interface LexicalDrillViewProps {
  cards: EffectiveCard[];
  deckFilter: DeckId;
  unitFilter: string;
  accent: AccentPreference;
  audioSource?: AudioSourcePreference;
  onCompleteSession?: (
    result: Omit<PracticeSessionInput, 'skill'>
  ) => Promise<PracticeSessionRewardDelta | null> | void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const OPTION_LABELS = ['A', 'B', 'C', 'D'] as const;

export function LexicalDrillView({
  cards,
  deckFilter,
  unitFilter,
  accent,
  audioSource,
  onCompleteSession,
  onClose,
  onToast
}: LexicalDrillViewProps) {
  const [drillMode, setDrillMode] = useState<LexicalDrillMode>('mixed');
  const [inputMode, setInputMode] = useState<LexicalInputMode>('choice');
  const [scope, setScope] = useState<LexicalDrillScope>('current_deck');
  const [questionCount, setQuestionCount] = useState<5 | 10 | 15>(10);
  const [sessionSeed, setSessionSeed] = useState(0);
  const [retryQuestions, setRetryQuestions] = useState<LexicalDrillQuestion[] | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [typedAnswer, setTypedAnswer] = useState('');
  const [typingEval, setTypingEval] = useState<SpellingEvaluation | null>(null);

  const [correctCount, setCorrectCount] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [missedCards, setMissedCards] = useState<EffectiveCard[]>([]);
  const [finished, setFinished] = useState(false);
  const [rewardDelta, setRewardDelta] = useState<PracticeSessionRewardDelta | null>(null);
  const sessionStartMsRef = useRef<number>(Date.now());
  const recordedSessionRef = useRef<boolean>(false);

  const inputRef = useRef<HTMLInputElement | null>(null);

  const scopedCounts = useMemo(
    () => countLexicalDrillEligible(cards, deckFilter, unitFilter),
    [cards, deckFilter, unitFilter]
  );

  const generated = useMemo(
    () =>
      buildLexicalDrillSession({
        allCards: cards,
        deckFilter,
        unitFilter,
        scope,
        mode: drillMode,
        count: questionCount
      }),
    [cards, deckFilter, unitFilter, scope, drillMode, questionCount, sessionSeed]
  );

  const questions = retryQuestions ?? generated.questions;
  const currentQuestion = questions[currentIndex] || null;
  const selectedOption =
    currentQuestion && selectedOptionId
      ? currentQuestion.options.find((o) => o.id === selectedOptionId) || null
      : null;
  const isAnswered = selectedOption !== null || typingEval !== null;
  const isCurrentCorrect = selectedOption
    ? selectedOption.isCorrect
    : typingEval
      ? typingEval.isCorrect
      : false;

  const resetProgress = useCallback(() => {
    setCurrentIndex(0);
    setSelectedOptionId(null);
    setTypedAnswer('');
    setTypingEval(null);
    setCorrectCount(0);
    setCombo(0);
    setBestCombo(0);
    setMissedCards([]);
    setFinished(false);
    setRewardDelta(null);
    sessionStartMsRef.current = Date.now();
    recordedSessionRef.current = false;
  }, []);

  const startFreshSession = useCallback(() => {
    setRetryQuestions(null);
    resetProgress();
    setSessionSeed((s) => s + 1);
  }, [resetProgress]);

  const startMissedRetry = useCallback(() => {
    const nextRetry = buildLexicalRetrySession(missedCards, cards, drillMode);
    if (nextRetry.length === 0) {
      startFreshSession();
      return;
    }
    setRetryQuestions(nextRetry);
    resetProgress();
  }, [cards, drillMode, missedCards, resetProgress, startFreshSession]);

  const recordOutcome = useCallback(
    (isCorrect: boolean) => {
      if (!currentQuestion) return;
      if (isCorrect) {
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
    [currentQuestion]
  );

  const handleSelectOption = useCallback(
    (option: LexicalDrillOption) => {
      if (!currentQuestion || isAnswered) return;
      setSelectedOptionId(option.id);
      recordOutcome(option.isCorrect);
    },
    [currentQuestion, isAnswered, recordOutcome]
  );

  const handleSubmitTyping = useCallback(
    (e?: FormEvent) => {
      e?.preventDefault();
      if (!currentQuestion || isAnswered) return;
      const result = evaluateSpelling(typedAnswer, [currentQuestion.correctAnswer], {
        tolerance: 'us_uk'
      });
      setTypingEval(result);
      recordOutcome(result.isCorrect);
    },
    [currentQuestion, isAnswered, recordOutcome, typedAnswer]
  );

  const handleNext = useCallback(() => {
    if (!isAnswered) return;
    if (currentIndex + 1 >= questions.length) {
      setFinished(true);
      if (!recordedSessionRef.current) {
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
      setTypedAnswer('');
      setTypingEval(null);
    }
  }, [correctCount, currentIndex, isAnswered, onCompleteSession, questions.length]);

  useEffect(() => {
    if (inputMode === 'typing' && !isAnswered && !finished && currentQuestion) {
      const id = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(id);
    }
  }, [currentIndex, currentQuestion, finished, inputMode, isAnswered]);

  // Keyboard shortcuts: 1-4 pick option, Enter next, R speak, Esc exit
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      if (finished || !currentQuestion) return;

      if (inInput) {
        if (isAnswered && e.key === 'Enter') {
          e.preventDefault();
          handleNext();
        }
        return;
      }

      if (
        inputMode === 'choice' &&
        !isAnswered &&
        (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')
      ) {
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
        void speakText(currentQuestion.fullText, {
          accent,
          rate: 1.0,
          audioSource,
          audioScope: 'sentence',
          onUnsupported: onToast
        });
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
    inputMode,
    isAnswered,
    onClose,
    onToast
  ]);

  const progressPct =
    questions.length > 0
      ? Math.round(
          ((finished ? questions.length : currentIndex + (isAnswered ? 1 : 0)) /
            questions.length) *
            100
        )
      : 0;

  const currentCollocations = useMemo(
    () => (currentQuestion ? getCleanCollocations(currentQuestion.card) : []),
    [currentQuestion]
  );

  const accuracyPct =
    questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0;

  return (
    <main
      style={{ paddingTop: 'max(12px, var(--sat))', paddingBottom: 'max(12px, var(--sab))' }}
      className="flex-1 flex flex-col overflow-hidden px-4"
    >
      {/* Top Header Bar */}
      <div className="shrink-0 flex items-center justify-between gap-2 mb-2.5">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 text-xs font-bold text-slate-700 dark:text-slate-200 transition active:scale-95"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Quay lại</span>
        </button>

        <div className="flex items-center gap-1.5 text-xs font-extrabold text-violet-700 dark:text-violet-300 truncate">
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Collocation & Word Form</span>
        </div>

        <div className="flex items-center gap-1.5 text-xs font-bold shrink-0">
          {combo >= 2 && !finished && (
            <span className="px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300">
              🔥 {combo}
            </span>
          )}
          <span className="text-slate-500 dark:text-slate-400">
            {questions.length > 0
              ? `${Math.min(currentIndex + 1, questions.length)}/${questions.length}`
              : '0/0'}
          </span>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="shrink-0 w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden mb-2.5">
        <div
          className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 rounded-full transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Controls Bar */}
      {!finished && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 mb-3">
          {/* Mode pills */}
          <div className="inline-flex rounded-xl bg-slate-200/70 dark:bg-slate-800 p-0.5">
            {(
              [
                ['mixed', 'Mix'],
                ['collocation', 'Collocation'],
                ['word_form', 'Word Form']
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setDrillMode(val);
                  setRetryQuestions(null);
                  resetProgress();
                }}
                className={`px-2 py-1 rounded-lg text-[10px] font-bold transition ${
                  drillMode === val
                    ? 'bg-white dark:bg-slate-700 text-violet-700 dark:text-violet-300 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Input mode toggle */}
          <div className="inline-flex rounded-xl bg-slate-200/70 dark:bg-slate-800 p-0.5">
            {(
              [
                ['choice', 'Trắc nghiệm'],
                ['typing', 'Tự gõ']
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setInputMode(val);
                  setSelectedOptionId(null);
                  setTypedAnswer('');
                  setTypingEval(null);
                }}
                className={`px-2 py-1 rounded-lg text-[10px] font-bold transition ${
                  inputMode === val
                    ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Scope toggle */}
          <div className="inline-flex rounded-xl bg-slate-200/70 dark:bg-slate-800 p-0.5">
            {(
              [
                ['current_deck', 'Bộ hiện tại'],
                ['all_enriched', 'Toàn bộ']
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setScope(val);
                  setRetryQuestions(null);
                  resetProgress();
                }}
                className={`px-2 py-1 rounded-lg text-[10px] font-bold transition ${
                  scope === val
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Count selector */}
          <div className="inline-flex rounded-xl bg-slate-200/70 dark:bg-slate-800 p-0.5">
            {([5, 10, 15] as const).map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => {
                  setQuestionCount(cnt);
                  setRetryQuestions(null);
                  resetProgress();
                }}
                className={`px-2 py-1 rounded-lg text-[10px] font-bold transition ${
                  questionCount === cnt
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {cnt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto pb-4 space-y-3">
        {questions.length === 0 ? (
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-700/80 text-center space-y-3 mt-6">
            <div className="text-4xl">🧩</div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              Chưa có câu hỏi phù hợp trong phạm vi này
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {scope === 'current_deck' && scopedCounts.total === 0
                ? 'Bộ từ hiện tại chưa có dữ liệu Collocation hoặc Word Form sạch.'
                : 'Thử chuyển sang chế độ Mix hoặc mở rộng phạm vi sang toàn bộ kho từ.'}
            </p>
            <div className="flex flex-col gap-2 pt-2">
              {scope !== 'all_enriched' && (
                <button
                  type="button"
                  onClick={() => {
                    setScope('all_enriched');
                    setRetryQuestions(null);
                    resetProgress();
                  }}
                  className="w-full py-2.5 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs transition active:scale-[0.98]"
                >
                  Chuyển sang Toàn bộ kho từ
                </button>
              )}
              {drillMode !== 'mixed' && (
                <button
                  type="button"
                  onClick={() => {
                    setDrillMode('mixed');
                    setRetryQuestions(null);
                    resetProgress();
                  }}
                  className="w-full py-2.5 px-4 rounded-2xl bg-violet-50 hover:bg-violet-100 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border border-violet-200/70 dark:border-violet-800/60 font-bold text-xs transition active:scale-[0.98]"
                >
                  Thử chế độ Mix (Collocation + Word Form)
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 px-4 rounded-2xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition active:scale-[0.98]"
              >
                Quay lại màn hình học
              </button>
            </div>
          </div>
        ) : finished ? (
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-700/80 text-center space-y-4 mt-4">
            <div className="text-4xl">{accuracyPct >= 80 ? '🏆' : '💪'}</div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                Hoàn thành phiên luyện!
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Độ chính xác nâng cao Lexical Resource (Writing & Listening)
              </p>
            </div>

            <PracticeRewardBanner delta={rewardDelta} />

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/60 dark:border-emerald-800/60 p-3">
                <div className="text-lg font-extrabold text-emerald-700 dark:text-emerald-300">
                  {correctCount}/{questions.length}
                </div>
                <div className="text-[10px] font-semibold text-emerald-600/80 dark:text-emerald-400/80">
                  Trả lời đúng
                </div>
              </div>
              <div className="rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/60 dark:border-indigo-800/60 p-3">
                <div className="text-lg font-extrabold text-indigo-700 dark:text-indigo-300">
                  {accuracyPct}%
                </div>
                <div className="text-[10px] font-semibold text-indigo-600/80 dark:text-indigo-400/80">
                  Độ chính xác
                </div>
              </div>
              <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-800/60 p-3">
                <div className="text-lg font-extrabold text-amber-700 dark:text-amber-300">
                  {bestCombo}
                </div>
                <div className="text-[10px] font-semibold text-amber-600/80 dark:text-amber-400/80">
                  Combo cao nhất
                </div>
              </div>
            </div>

            {missedCards.length > 0 && (
              <div className="text-left rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/50 p-3 space-y-2">
                <div className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                  Từ cần lưu ý ({missedCards.length}):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {missedCards.map((c) => (
                    <span
                      key={c.id}
                      className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-rose-200/80 dark:border-rose-800/60 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                    >
                      {c.word}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2 pt-1">
              {missedCards.length > 0 && (
                <button
                  type="button"
                  onClick={startMissedRetry}
                  className="w-full py-3 px-4 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm transition active:scale-[0.98] inline-flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Ôn lại {missedCards.length} câu sai</span>
                </button>
              )}
              <button
                type="button"
                onClick={startFreshSession}
                className="w-full py-3 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm transition active:scale-[0.98]"
              >
                Phiên mới
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-3 px-4 rounded-2xl bg-slate-100 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200 font-semibold text-sm transition active:scale-[0.98]"
              >
                Quay lại học
              </button>
            </div>
          </div>
        ) : currentQuestion ? (
          <>
            {/* Question Card */}
            <div className="bg-white dark:bg-slate-800 rounded-3xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-700/80 shadow-xs space-y-3.5">
              {/* Badges */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold tracking-wide ${
                      currentQuestion.mode === 'collocation'
                        ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                        : 'bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300'
                    }`}
                  >
                    {currentQuestion.mode === 'collocation' ? 'Collocation' : 'Word Form'}
                  </span>
                  {currentQuestion.card.bandTarget && (
                    <span className="px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                      Band {currentQuestion.card.bandTarget}
                    </span>
                  )}
                  {currentQuestion.card.tag && (
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 text-[10px] font-semibold">
                      {currentQuestion.card.tag}
                    </span>
                  )}
                </div>

                {retryQuestions && (
                  <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                    Ôn lại câu sai
                  </span>
                )}
              </div>

              {/* Prompt Sentence / Phrase */}
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700/70 p-4 space-y-2">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {currentQuestion.mode === 'collocation'
                    ? 'Chọn hoặc gõ từ hoàn thành cụm Collocation:'
                    : 'Chia dạng đúng của từ trong ngoặc:'}
                </div>
                <p
                  className={`${
                    currentQuestion.mode === 'collocation'
                      ? 'text-lg sm:text-xl font-extrabold'
                      : 'text-[15px] sm:text-base font-bold'
                  } text-slate-900 dark:text-white leading-relaxed`}
                >
                  <span>{currentQuestion.before}</span>
                  {(() => {
                    const blankCount = !isAnswered
                      ? Math.max(
                          1,
                          currentQuestion.correctAnswer.trim().split(/\s+/).filter(Boolean).length
                        )
                      : 1;
                    const chipCls = `inline-block px-2 py-0.5 rounded-lg border font-extrabold align-baseline ${
                      !isAnswered
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                        : isCurrentCorrect
                          ? 'bg-emerald-100 dark:bg-emerald-950/70 border-emerald-400 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                          : 'bg-rose-100 dark:bg-rose-950/70 border-rose-400 dark:border-rose-700 text-rose-800 dark:text-rose-200'
                    }`;
                    if (!isAnswered && blankCount > 1) {
                      return (
                        <span className="inline-flex flex-wrap items-center gap-1.5 mx-0.5 align-baseline">
                          {Array.from({ length: blankCount }).map((_, idx) => (
                            <span key={idx} className={chipCls}>
                              _____
                            </span>
                          ))}
                        </span>
                      );
                    }
                    return (
                      <span className={`${chipCls} mx-0.5`}>
                        {isAnswered ? currentQuestion.correctAnswer : '_____'}
                      </span>
                    );
                  })()}
                  {currentQuestion.mode === 'word_form' && currentQuestion.rootCue && (
                    <span className="inline-block ml-1 px-1.5 py-0.5 rounded-md bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 text-xs font-extrabold tracking-wide">
                      ({currentQuestion.rootCue})
                    </span>
                  )}
                  <span>{currentQuestion.after}</span>
                </p>

                {currentQuestion.hintVi && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 italic pt-1 border-t border-slate-200/60 dark:border-slate-800">
                    💡 {currentQuestion.hintVi}
                  </p>
                )}
              </div>

              {/* Input Area: Multiple Choice or Typing */}
              {inputMode === 'choice' ? (
                <div className="grid grid-cols-1 gap-2">
                  {currentQuestion.options.map((opt, idx) => {
                    const isPicked = selectedOptionId === opt.id;
                    let cls =
                      'bg-slate-50 hover:bg-indigo-50/70 dark:bg-slate-900/50 dark:hover:bg-indigo-950/40 border-slate-200/80 dark:border-slate-700/80 text-slate-800 dark:text-slate-100';
                    if (isAnswered) {
                      if (opt.isCorrect) {
                        cls =
                          'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-400 dark:border-emerald-600 text-emerald-900 dark:text-emerald-100';
                      } else if (isPicked && !opt.isCorrect) {
                        cls =
                          'bg-rose-50 dark:bg-rose-950/60 border-rose-400 dark:border-rose-600 text-rose-900 dark:text-rose-100';
                      } else {
                        cls =
                          'bg-slate-50/60 dark:bg-slate-900/30 border-slate-200/50 dark:border-slate-800 text-slate-400 dark:text-slate-500';
                      }
                    }

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isAnswered}
                        onClick={() => handleSelectOption(opt)}
                        className={`w-full flex items-center justify-between gap-2 px-3.5 py-3 rounded-2xl border text-left transition active:scale-[0.99] disabled:active:scale-100 ${cls}`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="shrink-0 w-6 h-6 rounded-lg bg-white/80 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                            {OPTION_LABELS[idx] ?? idx + 1}
                          </span>
                          <span className="font-bold text-sm truncate">{opt.text}</span>
                          {isAnswered && opt.pos && (
                            <span className="shrink-0 px-1.5 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                              ({opt.pos})
                            </span>
                          )}
                        </div>
                        {isAnswered && opt.isCorrect && (
                          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        )}
                        {isAnswered && isPicked && !opt.isCorrect && (
                          <XCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <form onSubmit={handleSubmitTyping} className="space-y-2.5">
                  <div className="flex gap-2">
                    <input
                      ref={inputRef}
                      type="text"
                      value={typedAnswer}
                      disabled={isAnswered}
                      onChange={(e) => setTypedAnswer(e.target.value)}
                      placeholder="Gõ từ còn thiếu..."
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      className="flex-1 px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-75"
                    />
                    {!isAnswered && (
                      <button
                        type="submit"
                        className="px-4 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold transition active:scale-95 shrink-0"
                      >
                        Kiểm tra
                      </button>
                    )}
                  </div>

                  {typingEval && (
                    <div
                      className={`rounded-2xl p-3 border text-xs space-y-1.5 ${
                        typingEval.isCorrect
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                          : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200'
                      }`}
                    >
                      <div className="font-extrabold flex items-center gap-1.5">
                        {typingEval.isCorrect ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                          <XCircle className="w-4 h-4 shrink-0" />
                        )}
                        <span>{typingEval.feedbackLabel}</span>
                      </div>

                      {!typingEval.isCorrect && (
                        <div className="font-mono text-sm flex flex-wrap items-center gap-1 pt-0.5">
                          <span className="text-[10px] font-sans font-semibold opacity-80 mr-1">
                            Bạn gõ:
                          </span>
                          {typingEval.userDiff.length > 0 ? (
                            typingEval.userDiff.map((ch, idx) => (
                              <span
                                key={idx}
                                className={
                                  ch.status === 'correct'
                                    ? 'text-emerald-700 dark:text-emerald-300 font-bold'
                                    : ch.status === 'wrong' || ch.status === 'extra'
                                      ? 'bg-rose-200/80 dark:bg-rose-900/80 text-rose-900 dark:text-rose-100 rounded px-0.5 font-bold underline'
                                      : 'opacity-40'
                                }
                              >
                                {ch.char === ' ' ? '·' : ch.char}
                              </span>
                            ))
                          ) : (
                            <span className="italic opacity-70">(trống)</span>
                          )}
                        </div>
                      )}
                      {!typingEval.isCorrect && (
                        <div className="text-xs">
                          <span className="font-semibold opacity-80">Đáp án đúng: </span>
                          <span className="font-extrabold text-emerald-700 dark:text-emerald-300">
                            {currentQuestion.correctAnswer}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </form>
              )}
            </div>

            {/* Feedback & Enrichment Reveal Panel */}
            {isAnswered && (
              <div className="bg-white dark:bg-slate-800 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-xs space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                      {currentQuestion.mode === 'collocation' ? 'Cụm đầy đủ' : 'Câu đầy đủ'}
                    </div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                      {currentQuestion.fullText}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void speakText(currentQuestion.fullText, {
                        accent,
                        rate: 1.0,
                        audioSource,
                        audioScope: 'sentence',
                        onUnsupported: onToast
                      })
                    }
                    className="shrink-0 p-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 transition active:scale-95"
                    title="Nghe phát âm (R)"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="text-xs text-slate-600 dark:text-slate-300 pt-2 border-t border-slate-100 dark:border-slate-700/70 space-y-1">
                  <div>
                    <span className="font-extrabold text-slate-900 dark:text-white">
                      {currentQuestion.card.word}
                    </span>
                    {currentQuestion.card.pos && (
                      <span className="text-slate-400 ml-1">({currentQuestion.card.pos})</span>
                    )}
                    <span className="mx-1.5 text-slate-300 dark:text-slate-600">•</span>
                    <span>{currentQuestion.card.meaning}</span>
                  </div>
                  {currentQuestion.card.exampleVi && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                      {currentQuestion.card.exampleVi}
                    </p>
                  )}
                </div>

                {/* Enrichment chips */}
                {currentQuestion.mode === 'word_form' &&
                  currentQuestion.familyEntries &&
                  currentQuestion.familyEntries.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-700/70 space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wide text-violet-600 dark:text-violet-400">
                        Họ từ (Word Family)
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {currentQuestion.familyEntries.map((entry) => (
                          <span
                            key={entry.form}
                            className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold border ${
                              entry.form.toLowerCase() ===
                              currentQuestion.correctAnswer.toLowerCase()
                                ? 'bg-violet-100 dark:bg-violet-950/70 border-violet-300 dark:border-violet-700 text-violet-800 dark:text-violet-200 font-bold'
                                : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {entry.form}
                            {entry.pos ? ` (${entry.pos})` : ''}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                {currentQuestion.mode === 'collocation' && currentCollocations.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-700/70 space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                      Collocations liên quan
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {currentCollocations.map((col) => (
                        <span
                          key={col}
                          className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold border ${
                            col.toLowerCase() === currentQuestion.fullText.toLowerCase()
                              ? 'bg-indigo-100 dark:bg-indigo-950/70 border-indigo-300 dark:border-indigo-700 text-indigo-800 dark:text-indigo-200 font-bold'
                              : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {col}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleNext}
                  className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-extrabold text-sm transition active:scale-[0.98]"
                >
                  {currentIndex + 1 >= questions.length ? 'Xem kết quả →' : 'Câu tiếp theo →'}
                </button>
              </div>
            )}
          </>
        ) : null}
      </div>
    </main>
  );
}
