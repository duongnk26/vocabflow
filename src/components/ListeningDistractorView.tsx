import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Headphones,
  Info,
  Play,
  RotateCcw,
  Square,
  XCircle
} from 'lucide-react';
import {
  buildDistractorRetrySession,
  buildDistractorSession,
  computeDistractorSummary,
  highlightPivotInText,
  LISTENING_DISTRACTOR_ITEMS,
  TRAP_TYPE_META,
  type DistractorAnswerRecord,
  type DistractorOption,
  type DistractorQuestion,
  type ListeningBandFilter,
  type ListeningDistractorItem,
  type ListeningPartFilter,
  type TrapFilter
} from '../domain/listeningDistractor';
import {
  buildListeningTurnAudioKey,
  resolveListeningItemVoiceProfiles
} from '../domain/listeningVoicePlan';
import {
  prefetchPronunciation,
  speakSequence,
  stopSpeaking,
  type SpeechTurn
} from '../domain/tts';
import type {
  PracticeSessionInput,
  PracticeSessionRewardDelta
} from '../domain/practiceMotivation';
import { PracticeRewardBanner } from './PracticeRewardBanner';

interface ListeningDistractorViewProps {
  initialPartFilter?: ListeningPartFilter;
  initialBandFilter?: ListeningBandFilter;
  onCompleteSession?: (
    result: Omit<PracticeSessionInput, 'skill'>
  ) => Promise<PracticeSessionRewardDelta | null> | void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const OPTION_LABELS = ['A', 'B', 'C', 'D'] as const;
const PLAYBACK_SPEEDS = [0.85, 1.0, 1.15] as const;

export function ListeningDistractorView({
  initialPartFilter,
  initialBandFilter,
  onCompleteSession,
  onClose,
  onToast
}: ListeningDistractorViewProps) {
  const [partFilter, setPartFilter] = useState<ListeningPartFilter>(
    initialPartFilter ?? 'all'
  );
  const [bandFilter, setBandFilter] = useState<ListeningBandFilter>(
    initialBandFilter ?? 'all'
  );
  const [trapFilter, setTrapFilter] = useState<TrapFilter>('all');
  const [questionCount, setQuestionCount] = useState<5 | 10 | 15>(10);
  const [speed, setSpeed] = useState<(typeof PLAYBACK_SPEEDS)[number]>(1.0);
  const [sessionSeed, setSessionSeed] = useState(0);
  const [retryQuestions, setRetryQuestions] = useState<DistractorQuestion[] | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [records, setRecords] = useState<DistractorAnswerRecord[]>([]);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [missedItems, setMissedItems] = useState<ListeningDistractorItem[]>([]);
  const [finished, setFinished] = useState(false);
  const [rewardDelta, setRewardDelta] = useState<PracticeSessionRewardDelta | null>(null);
  const sessionStartMsRef = useRef<number>(Date.now());
  const recordedSessionRef = useRef<boolean>(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [activeTurnIdx, setActiveTurnIdx] = useState<number | null>(null);
  const playRunIdRef = useRef(0);

  const generated = useMemo(
    () =>
      buildDistractorSession({
        items: LISTENING_DISTRACTOR_ITEMS,
        partFilter,
        bandFilter,
        trapFilter,
        count: questionCount
      }),
    [partFilter, bandFilter, trapFilter, questionCount, sessionSeed]
  );

  const questions = retryQuestions ?? generated.questions;
  const currentQuestion = questions[currentIndex] ?? null;
  const selectedOption =
    currentQuestion && selectedOptionId
      ? currentQuestion.options.find((o) => o.id === selectedOptionId) ?? null
      : null;
  const isAnswered = selectedOption !== null;
  const summary = useMemo(() => computeDistractorSummary(records), [records]);
  const turnProfiles = useMemo(
    () => (currentQuestion ? resolveListeningItemVoiceProfiles(currentQuestion.item) : []),
    [currentQuestion]
  );

  const accentBadges = useMemo(() => {
    const seen = new Set<string>();
    const badges: Array<{ label: string; flag: string }> = [];
    for (const profile of turnProfiles) {
      if (!seen.has(profile.accentLabel)) {
        seen.add(profile.accentLabel);
        badges.push({ label: profile.accentLabel, flag: profile.flag });
      }
    }
    return badges;
  }, [turnProfiles]);

  const stopAudio = useCallback(() => {
    playRunIdRef.current += 1;
    stopSpeaking();
    setIsPlaying(false);
    setActiveTurnIdx(null);
  }, []);

  const playCurrentDialogue = useCallback(
    async (rateOverride?: number) => {
      if (!currentQuestion) return;
      const runId = playRunIdRef.current + 1;
      playRunIdRef.current = runId;

      const turns: SpeechTurn[] = currentQuestion.item.turns.map((turn, idx) => {
        const profile = turnProfiles[idx];
        return {
          text: turn.text,
          accent: profile?.accent ?? 'en-GB',
          pitch: turn.speaker === 'A' ? 1.0 : 1.04,
          audioKey: buildListeningTurnAudioKey(currentQuestion.item.id, idx)
        };
      });

      setIsPlaying(true);
      setActiveTurnIdx(0);

      const res = await speakSequence(turns, {
        rate: rateOverride ?? speed,
        pauseMs: 320,
        onTurnStart: (idx) => {
          if (playRunIdRef.current === runId) {
            setActiveTurnIdx(idx);
          }
        },
        onUnsupported: onToast
      });

      if (playRunIdRef.current === runId) {
        setIsPlaying(false);
        setActiveTurnIdx(null);
      }

      if (res === 'unsupported') {
        onToast('Trình duyệt không hỗ trợ đọc hội thoại.');
      } else if (res === 'failed') {
        onToast('Không thể phát âm thanh. Hãy kiểm tra âm lượng hoặc bấm Phát đoạn nghe lại.');
      }
    },
    [currentQuestion, onToast, speed, turnProfiles]
  );

  // Prefetch all turns of the active question so multi-turn playback transitions smoothly
  useEffect(() => {
    if (!currentQuestion) return;
    currentQuestion.item.turns.forEach((turn, idx) => {
      const profile = turnProfiles[idx];
      if (!profile) return;
      void prefetchPronunciation(turn.text, {
        accent: profile.accent,
        audioKey: buildListeningTurnAudioKey(currentQuestion.item.id, idx),
        audioScope: 'listening'
      });
    });
  }, [currentQuestion, turnProfiles]);

  // Stop audio on unmount or question change
  useEffect(() => {
    stopAudio();
    return () => {
      stopAudio();
    };
  }, [currentQuestion?.id, stopAudio]);

  const resetProgress = useCallback(() => {
    stopAudio();
    setCurrentIndex(0);
    setSelectedOptionId(null);
    setRecords([]);
    setCombo(0);
    setBestCombo(0);
    setMissedItems([]);
    setFinished(false);
    setRewardDelta(null);
    sessionStartMsRef.current = Date.now();
    recordedSessionRef.current = false;
  }, [stopAudio]);

  const startFreshSession = useCallback(() => {
    setRetryQuestions(null);
    resetProgress();
    setSessionSeed((s) => s + 1);
  }, [resetProgress]);

  const startMissedRetry = useCallback(() => {
    const nextRetry = buildDistractorRetrySession(missedItems);
    if (nextRetry.length === 0) {
      startFreshSession();
      return;
    }
    setRetryQuestions(nextRetry);
    resetProgress();
  }, [missedItems, resetProgress, startFreshSession]);

  const handleSelectOption = useCallback(
    (option: DistractorOption) => {
      if (!currentQuestion || isAnswered) return;
      stopAudio();
      setSelectedOptionId(option.id);
      setRecords((prev) => [
        ...prev,
        {
          itemId: currentQuestion.item.id,
          isCorrect: option.isCorrect,
          fellForDistractor: !option.isCorrect && option.isDistractor
        }
      ]);

      if (option.isCorrect) {
        setCombo((prev) => {
          const next = prev + 1;
          setBestCombo((best) => Math.max(best, next));
          return next;
        });
      } else {
        setCombo(0);
        setMissedItems((prev) =>
          prev.some((m) => m.id === currentQuestion.item.id)
            ? prev
            : [...prev, currentQuestion.item]
        );
      }
    },
    [currentQuestion, isAnswered, stopAudio]
  );

  const handleNext = useCallback(() => {
    if (!isAnswered) return;
    stopAudio();
    if (currentIndex + 1 >= questions.length) {
      setFinished(true);
      if (!recordedSessionRef.current) {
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
      setSelectedOptionId(null);
    }
  }, [currentIndex, isAnswered, onCompleteSession, questions.length, stopAudio, summary.correct, summary.total]);

  // Keyboard shortcuts: 1-4 answer, R play/replay, Space/Enter next, Esc close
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
        stopAudio();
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
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        if (isPlaying) {
          stopAudio();
        } else {
          void playCurrentDialogue();
        }
      } else if (isAnswered && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        handleNext();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    currentQuestion,
    finished,
    handleNext,
    handleSelectOption,
    isAnswered,
    isPlaying,
    onClose,
    playCurrentDialogue,
    stopAudio
  ]);

  const activeTurnLabel =
    currentQuestion && activeTurnIdx !== null
      ? currentQuestion.item.turns[activeTurnIdx]?.speakerLabel ?? 'Người nói'
      : null;

  return (
    <main
      style={{ paddingTop: 'max(10px, var(--sat))', paddingBottom: 'max(12px, var(--sab))' }}
      className="flex-1 flex flex-col min-h-0 overflow-hidden px-4"
    >
      {/* Header */}
      <div className="shrink-0 space-y-2.5 mb-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              stopAudio();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition active:scale-95"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Quay lại</span>
          </button>

          <div className="flex items-center gap-1.5">
            {combo >= 2 && (
              <span className="px-2 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[11px] font-extrabold">
                🔥 {combo}
              </span>
            )}
            <span className="px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 text-[11px] font-extrabold tabular-nums">
              {summary.correct}/{Math.max(records.length, questions.length)}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-lg leading-none" aria-hidden="true">
              🎧
            </span>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
              Bắt bẫy Listening (Part 3–4)
            </h2>
          </div>
          <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 shrink-0 tabular-nums">
            {questions.length > 0 && !finished
              ? `Câu ${currentIndex + 1}/${questions.length}`
              : `${generated.eligibleCount} câu`}
          </span>
        </div>

        <p className="flex items-start gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100/90 dark:bg-slate-800/70 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <span>
            Luyện phản xạ bắt bẫy ngắn (giọng đọc tổng hợp TTS) — kết hợp audio Cambridge chính hãng để rèn ngữ điệu thi thật Part 3–4.
          </span>
        </p>

        {/* Filters */}
        {!retryQuestions && !finished && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    { id: 'all', label: 'Tất cả' },
                    { id: 'part3', label: 'Part 3' },
                    { id: 'part4', label: 'Part 4' }
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setPartFilter(tab.id);
                      resetProgress();
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                      partFilter === tab.id
                        ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'all', label: 'Mọi band' },
                    { id: '5.0-5.5', label: '5.0–5.5' },
                    { id: '6.0-6.5', label: '6.0–6.5' }
                  ] as const
                ).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      setBandFilter(b.id);
                      resetProgress();
                    }}
                    className={`px-2 py-1 rounded-lg text-[10.5px] font-bold whitespace-nowrap transition ${
                      bandFilter === b.id
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1">
                {([5, 10, 15] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => {
                      setQuestionCount(cnt);
                      resetProgress();
                    }}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold transition ${
                      questionCount === cnt
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {cnt}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
              <div className="flex items-center gap-1 shrink-0">
                {(
                  [
                    { id: 'all', label: 'Mọi bẫy' },
                    { id: 'self_correction', label: TRAP_TYPE_META.self_correction.shortLabel },
                    {
                      id: 'speaker_disagreement',
                      label: TRAP_TYPE_META.speaker_disagreement.shortLabel
                    },
                    {
                      id: 'criteria_elimination',
                      label: TRAP_TYPE_META.criteria_elimination.shortLabel
                    }
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setTrapFilter(f.id);
                      resetProgress();
                    }}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap transition ${
                      trapFilter === f.id
                        ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300/70 dark:border-amber-700/60'
                        : 'bg-slate-100/80 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border border-transparent'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {PLAYBACK_SPEEDS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setSpeed(spd)}
                    className={`px-1.5 py-1 rounded-lg text-[10px] font-bold tabular-nums transition ${
                      speed === spd
                        ? 'bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300'
                        : 'text-slate-400 dark:text-slate-500 hover:text-slate-600'
                    }`}
                  >
                    {spd}×
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {retryQuestions && !finished && (
          <div className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 flex items-center justify-between text-xs text-amber-800 dark:text-amber-200">
            <span className="font-bold">🔁 Luyện lại các bẫy vừa sập</span>
            <button type="button" onClick={startFreshSession} className="underline font-bold">
              Phiên mới
            </button>
          </div>
        )}
      </div>

      {/* Main Content */}
      {finished ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 bg-white dark:bg-slate-800/90 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-sky-100 dark:bg-sky-950/70 text-sky-600 dark:text-sky-300 flex items-center justify-center text-3xl shadow-xs">
            🎧
          </div>
          <div>
            <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
              Hoàn thành phiên luyện!
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Bạn đạt {summary.accuracyPct}% · Chuỗi đúng cao nhất: {bestCombo}
            </p>
          </div>

          <div className="w-full max-w-xs">
            <PracticeRewardBanner delta={rewardDelta} />
          </div>

          <div className="grid grid-cols-3 gap-2 w-full max-w-xs">
            <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/70 dark:border-emerald-800/50">
              <div className="text-xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {summary.trapsAvoided}
              </div>
              <div className="text-[10px] font-bold text-emerald-700/80 dark:text-emerald-300/80 mt-0.5">
                Né bẫy đúng
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/50">
              <div className="text-xl font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
                {summary.fellForDistractor}
              </div>
              <div className="text-[10px] font-bold text-amber-700/80 dark:text-amber-300/80 mt-0.5">
                Sập bẫy đổi ý
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-slate-100 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-700/70">
              <div className="text-xl font-extrabold text-slate-700 dark:text-slate-200 tabular-nums">
                {summary.accuracyPct}%
              </div>
              <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                Chính xác
              </div>
            </div>
          </div>

          <div className="flex flex-col w-full max-w-xs gap-2 pt-2">
            {missedItems.length > 0 && (
              <button
                type="button"
                onClick={startMissedRetry}
                className="w-full py-3 px-4 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-sm shadow-sm flex items-center justify-center gap-2 transition active:scale-[0.98]"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>Luyện lại {missedItems.length} bẫy vừa sập</span>
              </button>
            )}
            <button
              type="button"
              onClick={startFreshSession}
              className="w-full py-3 px-4 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-sm shadow-sm transition active:scale-[0.98]"
            >
              Bắt đầu phiên mới
            </button>
          </div>
        </div>
      ) : !currentQuestion ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 bg-white dark:bg-slate-800/90 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 gap-3">
          <Headphones className="w-10 h-10 text-slate-300 dark:text-slate-600" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
            Không có câu hỏi khớp bộ lọc hiện tại.
          </p>
          <button
            type="button"
            onClick={() => {
              setPartFilter('all');
              setBandFilter('all');
              setTrapFilter('all');
              resetProgress();
            }}
            className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-bold"
          >
            Xem tất cả {LISTENING_DISTRACTOR_ITEMS.length} câu
          </button>
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0 overflow-y-auto no-scrollbar space-y-3 pb-2">
          {/* Question + Audio Player Card */}
          <div className="bg-white dark:bg-slate-800/95 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-sky-100 dark:bg-sky-950/80 text-sky-700 dark:text-sky-300">
                  {currentQuestion.item.part === 'part3'
                    ? 'Part 3 · Hội thoại'
                    : 'Part 4 · Bài giảng'}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                    currentQuestion.item.band === '6.5'
                      ? 'bg-violet-100 dark:bg-violet-950/80 text-violet-700 dark:text-violet-300'
                      : 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  Band {currentQuestion.item.band}
                </span>
                {accentBadges.length > 0 && (
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-200">
                    {accentBadges.map((b) => `${b.flag} ${b.label}`).join(' · ')}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 capitalize">
                {currentQuestion.item.topic}
              </span>
            </div>

            <h3 className="text-base font-extrabold text-slate-900 dark:text-white leading-snug">
              {currentQuestion.item.question}
            </h3>

            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  if (isPlaying) {
                    stopAudio();
                  } else {
                    void playCurrentDialogue();
                  }
                }}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl text-sm font-bold transition active:scale-95 ${
                  isPlaying
                    ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70'
                    : 'bg-sky-600 hover:bg-sky-700 text-white shadow-sm'
                }`}
              >
                {isPlaying ? (
                  <>
                    <Square className="w-4 h-4 fill-current" aria-hidden="true" />
                    <span>Dừng</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                    <span>{isAnswered ? 'Nghe lại kèm transcript' : 'Phát đoạn nghe'}</span>
                  </>
                )}
              </button>

              {isPlaying && activeTurnLabel && (
                <span className="text-xs font-semibold text-sky-700 dark:text-sky-300 animate-pulse">
                  Đang nói: {activeTurnLabel} ({(activeTurnIdx ?? 0) + 1}/
                  {currentQuestion.item.turns.length})
                </span>
              )}
            </div>

            {!isAnswered && (
              <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/35 border border-amber-200/60 dark:border-amber-800/50 rounded-xl px-3 py-1.5">
                💡 Giữ bút 2 giây — chờ nghe hết cụm đổi ý trước khi chọn đáp án (Phím R nghe lại).
              </p>
            )}
          </div>

          {/* Options */}
          <div className="space-y-2">
            {currentQuestion.options.map((option, idx) => {
              const chosen = selectedOptionId === option.id;
              let cls =
                'bg-white dark:bg-slate-800/90 border-slate-200/80 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 hover:border-sky-300 dark:hover:border-sky-700';

              if (isAnswered) {
                if (option.isCorrect) {
                  cls =
                    'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200';
                } else if (chosen && option.isDistractor) {
                  cls =
                    'bg-amber-50 dark:bg-amber-950/50 border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200';
                } else if (chosen) {
                  cls =
                    'bg-rose-50 dark:bg-rose-950/50 border-rose-400 dark:border-rose-700 text-rose-900 dark:text-rose-200';
                } else {
                  cls =
                    'bg-slate-50 dark:bg-slate-900/60 border-slate-200/50 dark:border-slate-800 text-slate-400 dark:text-slate-500';
                }
              }

              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={isAnswered}
                  onClick={() => handleSelectOption(option)}
                  className={`w-full p-3.5 rounded-2xl border text-left flex items-center gap-3 transition active:scale-[0.99] ${cls}`}
                >
                  <span className="w-7 h-7 rounded-xl bg-slate-100 dark:bg-slate-700/70 text-slate-700 dark:text-slate-200 text-xs font-extrabold flex items-center justify-center shrink-0">
                    {OPTION_LABELS[idx]}
                  </span>
                  <span className="flex-1 text-sm font-semibold leading-snug">{option.text}</span>
                  {isAnswered && option.isCorrect && (
                    <CheckCircle2
                      className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  {isAnswered && chosen && !option.isCorrect && option.isDistractor && (
                    <AlertTriangle
                      className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  {isAnswered && chosen && !option.isCorrect && !option.isDistractor && (
                    <XCircle
                      className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Post-answer feedback & annotated transcript */}
          {isAnswered && (
            <div className="space-y-2.5">
              <div
                className={`p-3.5 rounded-2xl border text-xs space-y-1.5 ${
                  selectedOption.isCorrect
                    ? 'bg-emerald-50/90 dark:bg-emerald-950/45 border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200'
                    : selectedOption.isDistractor
                      ? 'bg-amber-50/90 dark:bg-amber-950/45 border-amber-300 dark:border-amber-800/70 text-amber-950 dark:text-amber-100'
                      : 'bg-rose-50/90 dark:bg-rose-950/45 border-rose-200 dark:border-rose-800/60 text-rose-900 dark:text-rose-200'
                }`}
              >
                <p className="font-extrabold flex items-center gap-1.5">
                  {selectedOption.isCorrect ? (
                    <>
                      <span>✅ Chính xác! Bạn đã né được bẫy đổi ý</span>
                    </>
                  ) : selectedOption.isDistractor ? (
                    <>
                      <span>
                        ⚠️ Sập bẫy Distractor! Người nói có nhắc phương án này nhưng đổi ý sau cụm “
                        {currentQuestion.item.pivotPhrase}”.
                      </span>
                    </>
                  ) : (
                    <>
                      <span>❌ Chưa đúng — xem transcript tô sáng bên dưới.</span>
                    </>
                  )}
                </p>
                <p className="leading-relaxed opacity-90">{currentQuestion.item.explanationVi}</p>
                <p className="text-[10px] font-bold opacity-75">
                  Loại bẫy: {TRAP_TYPE_META[currentQuestion.item.trapType].label}
                </p>
              </div>

              {/* Transcript with highlighted pivotPhrase */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Transcript & Cụm chuyển ý
                </div>
                {currentQuestion.item.turns.map((turn, idx) => {
                  const seg = highlightPivotInText(turn.text, currentQuestion.item.pivotPhrase);
                  const isActiveTurn = isPlaying && activeTurnIdx === idx;
                  return (
                    <div
                      key={idx}
                      className={`text-xs leading-relaxed p-2 rounded-xl transition ${
                        isActiveTurn
                          ? 'bg-sky-100/70 dark:bg-sky-950/50 ring-1 ring-sky-300 dark:ring-sky-700'
                          : ''
                      }`}
                    >
                      <span className="font-extrabold text-sky-700 dark:text-sky-300 mr-1.5">
                        {turn.speakerLabel}:
                      </span>
                      <span className="text-slate-700 dark:text-slate-200">
                        {seg ? (
                          <>
                            {seg.before}
                            <mark className="px-1 py-0.5 rounded bg-amber-200 dark:bg-amber-900/90 text-amber-950 dark:text-amber-100 font-bold">
                              {seg.match}
                            </mark>
                            {seg.after}
                          </>
                        ) : (
                          turn.text
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleNext}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 text-white font-bold text-sm shadow-md transition active:scale-[0.98]"
              >
                {currentIndex + 1 >= questions.length ? 'Xem tổng kết' : 'Câu tiếp theo →'}
              </button>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
