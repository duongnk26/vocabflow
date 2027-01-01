import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eraser,
  Eye,
  Highlighter,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  XCircle
} from 'lucide-react';
import { loadReadingPassages } from '../data/readingLoader';
import type {
  PracticeSessionInput,
  PracticeSessionRewardDelta
} from '../domain/practiceMotivation';
import {
  buildShuffledChoiceOptions,
  computePassageAttemptSummary,
  countAnswerWords,
  evaluateGapFillAnswer,
  filterPassages,
  groupPassageParagraphs,
  highlightQuoteInSentence,
  pickNextPassage,
  READING_QUESTION_TYPE_META,
  READING_TOPIC_LABEL_MAP,
  READING_TOPICS,
  TFNG_TRAP_META,
  type GapFillEvaluation,
  type ParaphraseBridge,
  type PassageAnswerRecord,
  type ReadingBandFilter,
  type ReadingKeyVocab,
  type ReadingPassageItem,
  type ReadingQuestion,
  type ReadingQuestionTypeFilter,
  type ReadingTopicId,
  type ShuffledReadingOption
} from '../domain/readingPassage';
import {
  readReadingHistory,
  recordReadingItemResult,
  type ReadingHistoryMap
} from '../domain/readingProgress';
import { speakText } from '../domain/tts';
import type { AccentPreference, AudioSourcePreference } from '../types/vocab';
import { ConfirmModal, type ConfirmState } from './ConfirmModal';
import { PracticeRewardBanner } from './PracticeRewardBanner';

interface MicroPassageViewProps {
  accent: AccentPreference;
  audioSource?: AudioSourcePreference;
  initialBandFilter?: ReadingBandFilter;
  initialQuestionTypeFilter?: ReadingQuestionTypeFilter;
  onCompleteSession?: (
    result: Omit<PracticeSessionInput, 'skill'>
  ) => Promise<PracticeSessionRewardDelta | null> | void;
  onSaveKeyVocab?: (vocabItems: ReadingKeyVocab[], passageTitle: string) => Promise<number | void> | void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const OPTION_LABELS = ['A', 'B', 'C', 'D'] as const;
const BAND_TABS: ReadonlyArray<{ id: ReadingBandFilter; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: '4.5-5.0', label: '4.5–5.0' },
  { id: '5.5', label: '5.5' },
  { id: '6.0', label: '6.0' }
];
const QTYPE_TABS: ReadonlyArray<{ id: ReadingQuestionTypeFilter; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'tfng', label: 'T/F/NG' },
  { id: 'gap_fill', label: 'Điền từ' },
  { id: 'heading_match', label: 'Heading' },
  { id: 'mcq_detail', label: 'Chi tiết' }
];
interface QuestionAttemptState {
  selectedTfng: string | null;
  selectedChoiceId: string | null;
  gapInput: string;
  gapEval: GapFillEvaluation | null;
  isCorrect: boolean | null;
  fellForTrap: boolean;
}

const EMPTY_ATTEMPT: QuestionAttemptState = {
  selectedTfng: null,
  selectedChoiceId: null,
  gapInput: '',
  gapEval: null,
  isCorrect: null,
  fellForTrap: false
};

function renderInteractiveText(
  text: string,
  sentId: string,
  baseCharOffset: number,
  highlightMode: boolean,
  highlightedTokens: Set<string>,
  onToggleToken: (key: string) => void
) {
  if (!text) return null;
  const parts = text.split(/(\s+)/);
  let cursor = baseCharOffset;
  return parts.map((part, idx) => {
    const start = cursor;
    cursor += part.length;
    if (/^\s+$/.test(part) || part.length === 0) {
      return <Fragment key={`${sentId}:ws:${start}`}>{part}</Fragment>;
    }
    const key = `${sentId}:${start}`;
    const isMarked = highlightedTokens.has(key);
    if (!isMarked && !highlightMode) {
      return <Fragment key={`${key}:${idx}`}>{part}</Fragment>;
    }
    return (
      <span
        key={`${key}:${idx}`}
        onClick={highlightMode ? () => onToggleToken(key) : undefined}
        className={`rounded-[3px] transition-colors ${
          isMarked
            ? 'bg-amber-200/85 dark:bg-amber-500/35 text-slate-900 dark:text-amber-50 px-0.5 box-decoration-clone'
            : ''
        } ${
          highlightMode
            ? 'cursor-pointer select-none hover:bg-amber-100/80 dark:hover:bg-amber-500/20'
            : ''
        }`}
      >
        {part}
      </span>
    );
  });
}

function formatElapsed(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export function MicroPassageView({
  accent,
  audioSource,
  initialBandFilter,
  initialQuestionTypeFilter,
  onCompleteSession,
  onSaveKeyVocab,
  onClose,
  onToast
}: MicroPassageViewProps) {
  const [passages, setPassages] = useState<ReadingPassageItem[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [bandFilter, setBandFilter] = useState<ReadingBandFilter>(initialBandFilter ?? 'all');
  const [topicFilter, setTopicFilter] = useState<'all' | ReadingTopicId>('all');
  const [questionTypeFilter, setQuestionTypeFilter] = useState<ReadingQuestionTypeFilter>(
    initialQuestionTypeFilter ?? 'all'
  );
  const [timedMode, setTimedMode] = useState(false);
  const [highlightMode, setHighlightMode] = useState(false);
  const [highlightedTokens, setHighlightedTokens] = useState<Set<string>>(() => new Set());
  const [passageCollapsed, setPassageCollapsed] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);

  const [readingHistory, setReadingHistory] = useState<ReadingHistoryMap>(() =>
    readReadingHistory()
  );
  const [activePassageId, setActivePassageId] = useState<string | null>(null);
  const [retryQuestionIds, setRetryQuestionIds] = useState<string[] | null>(null);
  const [optionShuffleSeed, setOptionShuffleSeed] = useState(0);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [attemptsById, setAttemptsById] = useState<Record<string, QuestionAttemptState>>({});
  const [finished, setFinished] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [rewardDelta, setRewardDelta] = useState<PracticeSessionRewardDelta | null>(null);
  const [savingVocab, setSavingVocab] = useState(false);
  const [savedPassageIds, setSavedPassageIds] = useState<Set<string>>(() => new Set());
  const [savingBridgeKey, setSavingBridgeKey] = useState<string | null>(null);
  const [savedBridgeKeys, setSavedBridgeKeys] = useState<Set<string>>(() => new Set());

  const sentenceRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const passageBodyRef = useRef<HTMLDivElement | null>(null);
  const questionBodyRef = useRef<HTMLDivElement | null>(null);
  const sessionStartMsRef = useRef<number>(Date.now());
  const recordedSessionRef = useRef<boolean>(false);

  const isRetrySession = retryQuestionIds !== null;

  useEffect(() => {
    let active = true;
    loadReadingPassages()
      .then((data) => {
        if (!active) return;
        setPassages(data);
        const hist = readReadingHistory();
        const initialPool = filterPassages(data, {
          bandFilter: initialBandFilter ?? 'all',
          topicFilter: 'all',
          questionTypeFilter: initialQuestionTypeFilter ?? 'all'
        });
        const first = pickNextPassage(initialPool.length > 0 ? initialPool : data, hist);
        setActivePassageId(first?.id ?? null);
        sessionStartMsRef.current = Date.now();
      })
      .catch(() => {
        if (active) setLoadError('Không tải được kho đoạn đọc IELTS. Vui lòng thử lại.');
      });
    return () => {
      active = false;
    };
  }, [initialBandFilter, initialQuestionTypeFilter]);

  const filteredPassages = useMemo(() => {
    if (!passages) return [];
    return filterPassages(passages, { bandFilter, topicFilter, questionTypeFilter });
  }, [passages, bandFilter, topicFilter, questionTypeFilter]);

  const activePassage = useMemo(() => {
    if (!passages || !activePassageId) return null;
    return passages.find((p) => p.id === activePassageId) ?? null;
  }, [passages, activePassageId]);

  const activeQuestions = useMemo<ReadingQuestion[]>(() => {
    if (!activePassage) return [];
    if (retryQuestionIds) {
      return activePassage.questions.filter((q) => retryQuestionIds.includes(q.id));
    }
    return activePassage.questions;
  }, [activePassage, retryQuestionIds]);

  const currentQuestion = activeQuestions[currentIndex] ?? null;

  const currentAttempt = currentQuestion
    ? (attemptsById[currentQuestion.id] ?? EMPTY_ATTEMPT)
    : EMPTY_ATTEMPT;
  const selectedTfng = currentAttempt.selectedTfng;
  const selectedChoiceId = currentAttempt.selectedChoiceId;
  const gapInput = currentAttempt.gapInput;
  const gapEval = currentAttempt.gapEval;
  const isCurrentCorrect = currentAttempt.isCorrect;

  const records = useMemo<PassageAnswerRecord[]>(() => {
    const list: PassageAnswerRecord[] = [];
    for (const q of activeQuestions) {
      const att = attemptsById[q.id];
      if (att && att.isCorrect !== null) {
        list.push({
          questionId: q.id,
          questionType: q.type,
          isCorrect: att.isCorrect,
          fellForTrap: att.fellForTrap
        });
      }
    }
    return list;
  }, [activeQuestions, attemptsById]);

  const shuffledChoicesById = useMemo<Record<string, ShuffledReadingOption[]>>(() => {
    const map: Record<string, ShuffledReadingOption[]> = {};
    for (const q of activeQuestions) {
      if (q.type === 'heading_match' || q.type === 'mcq_detail') {
        map[q.id] = buildShuffledChoiceOptions(q);
      }
    }
    return map;
  }, [activeQuestions, optionShuffleSeed]);

  const shuffledChoices = useMemo<ShuffledReadingOption[]>(() => {
    if (!currentQuestion) return [];
    return shuffledChoicesById[currentQuestion.id] ?? [];
  }, [currentQuestion, shuffledChoicesById]);

  const paragraphs = useMemo(
    () => (activePassage ? groupPassageParagraphs(activePassage.sentences) : []),
    [activePassage]
  );

  const readPassageCount = useMemo(() => {
    if (!passages) return 0;
    return passages.filter((p) => Boolean(readingHistory[p.id])).length;
  }, [passages, readingHistory]);

  // Soft timer while passage is active
  useEffect(() => {
    if (!activePassage || finished) return;
    const id = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - sessionStartMsRef.current) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [activePassage, finished]);

  const isAnswered = isCurrentCorrect !== null;
  const allQuestionsAnswered =
    activeQuestions.length > 0 && records.length >= activeQuestions.length;
  const hasActiveProgress = !finished && (records.length > 0 || currentIndex > 0);

  const toggleHighlightToken = useCallback((key: string) => {
    setHighlightedTokens((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const resetAttemptState = useCallback(() => {
    setCurrentIndex(0);
    setAttemptsById({});
    setFinished(false);
    setElapsedSec(0);
    setRewardDelta(null);
    setHighlightMode(false);
    setHighlightedTokens(new Set());
    setSavingBridgeKey(null);
    setPassageCollapsed(false);
    setOptionShuffleSeed((s) => s + 1);
    sessionStartMsRef.current = Date.now();
    recordedSessionRef.current = false;
  }, []);

  const loadPassageByFilters = useCallback(
    (
      nextBand: ReadingBandFilter,
      nextTopic: 'all' | ReadingTopicId,
      nextQType: ReadingQuestionTypeFilter,
      excludeCurrent?: string
    ) => {
      if (!passages) return;
      const pool = filterPassages(passages, {
        bandFilter: nextBand,
        topicFilter: nextTopic,
        questionTypeFilter: nextQType
      });
      const picked = pickNextPassage(pool, readReadingHistory(), excludeCurrent);
      setRetryQuestionIds(null);
      setActivePassageId(picked?.id ?? null);
      resetAttemptState();
    },
    [passages, resetAttemptState]
  );

  const runWithGuard = useCallback(
    (action: () => void) => {
      if (hasActiveProgress) {
        setConfirmState({
          title: 'Đổi đoạn đọc?',
          message: `Bạn đang làm đến câu ${Math.min(currentIndex + 1, activeQuestions.length)}/${activeQuestions.length}. Đổi đoạn sẽ bắt đầu lại từ đầu.`,
          confirmLabel: 'Đổi đoạn',
          onConfirm: action
        });
        return;
      }
      action();
    },
    [hasActiveProgress, currentIndex, activeQuestions.length]
  );

  const recordQuestionOutcome = useCallback(
    (
      q: ReadingQuestion,
      isCorrect: boolean,
      fellForTrap: boolean,
      patch: Partial<QuestionAttemptState>
    ) => {
      if (!activePassage) return;
      setAttemptsById((prev) => ({
        ...prev,
        [q.id]: {
          ...(prev[q.id] ?? EMPTY_ATTEMPT),
          ...patch,
          isCorrect,
          fellForTrap
        }
      }));
      const nextHist = recordReadingItemResult(q.id, isCorrect, {
        kind: 'question',
        questionType: q.type,
        band: activePassage.band
      });
      setReadingHistory(nextHist);
    },
    [activePassage]
  );

  const handleAnswerTfng = useCallback(
    (choice: string) => {
      if (!currentQuestion || currentQuestion.type !== 'tfng' || isAnswered) return;
      const isCorrect = choice === currentQuestion.answer;
      const fellForTrap =
        !isCorrect &&
        ((currentQuestion.answer === 'FALSE' && choice === 'NOT GIVEN') ||
          (currentQuestion.answer === 'NOT GIVEN' && choice === 'FALSE') ||
          (currentQuestion.answer === 'NO' && choice === 'NOT GIVEN') ||
          (currentQuestion.answer === 'NOT GIVEN' && choice === 'NO'));
      recordQuestionOutcome(currentQuestion, isCorrect, fellForTrap, { selectedTfng: choice });
    },
    [currentQuestion, isAnswered, recordQuestionOutcome]
  );

  const handleAnswerChoice = useCallback(
    (opt: ShuffledReadingOption) => {
      if (!currentQuestion || isAnswered) return;
      recordQuestionOutcome(currentQuestion, opt.isCorrect, !opt.isCorrect && opt.isTrap, {
        selectedChoiceId: opt.id
      });
    },
    [currentQuestion, isAnswered, recordQuestionOutcome]
  );

  const handleGapInputChange = useCallback(
    (value: string) => {
      if (!currentQuestion || isAnswered) return;
      setAttemptsById((prev) => ({
        ...prev,
        [currentQuestion.id]: {
          ...(prev[currentQuestion.id] ?? EMPTY_ATTEMPT),
          gapInput: value
        }
      }));
    },
    [currentQuestion, isAnswered]
  );

  const handleSubmitGapFill = useCallback(() => {
    if (!currentQuestion || currentQuestion.type !== 'gap_fill' || isAnswered) return;
    const evaluation = evaluateGapFillAnswer(gapInput, currentQuestion);
    if (evaluation.isEmpty) {
      onToast('Hãy nhập từ cần điền lấy trực tiếp từ đoạn văn.');
      return;
    }
    if (evaluation.exceededWordLimit) {
      onToast(`Vượt giới hạn! Tối đa ${currentQuestion.maxWords} từ.`);
      return;
    }
    recordQuestionOutcome(currentQuestion, evaluation.isCorrect, false, {
      gapInput,
      gapEval: evaluation
    });
  }, [currentQuestion, gapInput, isAnswered, onToast, recordQuestionOutcome]);

  const scrollToEvidence = useCallback(() => {
    if (!currentQuestion || currentQuestion.evidenceSentenceIds.length === 0) return;
    setPassageCollapsed(false);
    const firstId = currentQuestion.evidenceSentenceIds[0];
    window.setTimeout(() => {
      const el = sentenceRefs.current.get(firstId);
      const container = passageBodyRef.current;
      if (el && container && typeof container.scrollTo === 'function') {
        const elRect = el.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const targetTop =
          container.scrollTop +
          (elRect.top - containerRect.top) -
          container.clientHeight / 2 +
          elRect.height / 2;
        container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
      } else if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
  }, [currentQuestion]);

  useEffect(() => {
    if (isAnswered && !passageCollapsed) {
      scrollToEvidence();
    }
  }, [isAnswered, passageCollapsed, scrollToEvidence]);

  useEffect(() => {
    if (questionBodyRef.current && typeof questionBodyRef.current.scrollTo === 'function') {
      questionBodyRef.current.scrollTo({ top: 0 });
    }
  }, [currentIndex, activePassageId]);

  useEffect(() => {
    if (passageBodyRef.current && typeof passageBodyRef.current.scrollTo === 'function') {
      passageBodyRef.current.scrollTo({ top: 0 });
    }
  }, [activePassageId]);

  const handleNext = useCallback(() => {
    if (!isAnswered || !activePassage) return;

    // Look for the next unanswered question (wrap around if user jumped earlier)
    let nextUnansweredIdx = -1;
    for (let offset = 1; offset < activeQuestions.length; offset++) {
      const idx = (currentIndex + offset) % activeQuestions.length;
      const q = activeQuestions[idx];
      if (!attemptsById[q.id] || attemptsById[q.id].isCorrect === null) {
        nextUnansweredIdx = idx;
        break;
      }
    }

    if (nextUnansweredIdx !== -1) {
      setCurrentIndex(nextUnansweredIdx);
      return;
    }

    const finalDuration = Math.max(1, Math.round((Date.now() - sessionStartMsRef.current) / 1000));
    setElapsedSec(finalDuration);
    setFinished(true);

    const finalCorrect = records.filter((r) => r.isCorrect).length;
    const accuracyPct = Math.round((finalCorrect / Math.max(1, records.length)) * 100);

    if (!isRetrySession && !recordedSessionRef.current) {
      recordedSessionRef.current = true;
      const nextHist = recordReadingItemResult(
        activePassage.id,
        accuracyPct >= 60,
        { kind: 'passage', band: activePassage.band }
      );
      setReadingHistory(nextHist);
      void Promise.resolve(
        onCompleteSession?.({
          totalItems: records.length,
          correctItems: finalCorrect,
          durationSec: finalDuration
        })
      ).then((delta) => {
        if (delta) setRewardDelta(delta);
      });
    }
  }, [
    activePassage,
    activeQuestions,
    attemptsById,
    currentIndex,
    isAnswered,
    isRetrySession,
    onCompleteSession,
    records
  ]);

  const summary = useMemo(() => {
    if (!activePassage) return null;
    return computePassageAttemptSummary(records, activePassage.wordCount, elapsedSec);
  }, [activePassage, elapsedSec, records]);

  const missedQuestionIds = useMemo(
    () => records.filter((r) => !r.isCorrect).map((r) => r.questionId),
    [records]
  );

  const handleSaveVocab = useCallback(async () => {
    if (!activePassage || !onSaveKeyVocab || savingVocab) return;
    setSavingVocab(true);
    try {
      await onSaveKeyVocab(activePassage.keyVocab, activePassage.title);
      setSavedPassageIds((prev) => {
        const next = new Set(prev);
        next.add(activePassage.id);
        return next;
      });
    } finally {
      setSavingVocab(false);
    }
  }, [activePassage, onSaveKeyVocab, savingVocab]);

  const handleSaveBridgePair = useCallback(
    async (pair: ParaphraseBridge) => {
      if (!activePassage || !onSaveKeyVocab || savingBridgeKey) return;
      const key = `${pair.passagePhrase.trim().toLowerCase()}::${pair.questionPhrase.trim().toLowerCase()}`;
      if (savedBridgeKeys.has(key)) return;
      setSavingBridgeKey(key);
      try {
        const pLower = pair.passagePhrase.trim().toLowerCase();
        const qLower = pair.questionPhrase.trim().toLowerCase();
        const matched = activePassage.keyVocab.find(
          (kv) =>
            kv.word.trim().toLowerCase() === pLower ||
            kv.paraphraseInQuestion?.trim().toLowerCase() === qLower
        );
        await onSaveKeyVocab(
          [
            {
              word: pair.passagePhrase.trim(),
              paraphraseInQuestion: pair.questionPhrase.trim(),
              meaningVi: matched?.meaningVi || `Paraphrase: ${pair.questionPhrase.trim()}`
            }
          ],
          activePassage.title
        );
        setSavedBridgeKeys((prev) => {
          const next = new Set(prev);
          next.add(key);
          return next;
        });
      } finally {
        setSavingBridgeKey(null);
      }
    },
    [activePassage, onSaveKeyVocab, savedBridgeKeys, savingBridgeKey]
  );

  const isVocabSavedForActive = activePassage ? savedPassageIds.has(activePassage.id) : false;

  const evidenceSet = useMemo(
    () => new Set(isAnswered && currentQuestion ? currentQuestion.evidenceSentenceIds : []),
    [isAnswered, currentQuestion]
  );

  const activeFilterCount =
    (bandFilter !== 'all' ? 1 : 0) +
    (topicFilter !== 'all' ? 1 : 0) +
    (questionTypeFilter !== 'all' ? 1 : 0);

  const liveGapWords = countAnswerWords(gapInput);

  if (loadError) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2">
        <div className="text-3xl">⚠️</div>
        <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{loadError}</p>
      </div>
    );
  }

  if (!passages) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 gap-2 text-slate-500 dark:text-slate-400">
        <Loader2 className="w-5 h-5 animate-spin text-emerald-500" />
        <p className="text-xs font-semibold">Đang nạp 36 đoạn đọc IELTS...</p>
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
                ? 'bg-emerald-50 dark:bg-emerald-950/70 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                : 'bg-white dark:bg-slate-800 border-slate-200/80 dark:border-slate-700/80 text-slate-600 dark:text-slate-300'
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Lọc{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
          </button>

          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate tabular-nums">
            Đã đọc {readPassageCount}/{passages.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {timedMode && activePassage && !finished && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold tabular-nums ${
                elapsedSec > activePassage.targetSeconds
                  ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Clock className="w-3 h-3" />
              {formatElapsed(elapsedSec)}
            </span>
          )}
          <button
            type="button"
            disabled={filteredPassages.length <= 1}
            onClick={() =>
              runWithGuard(() =>
                loadPassageByFilters(
                  bandFilter,
                  topicFilter,
                  questionTypeFilter,
                  activePassage?.id
                )
              )
            }
            className="px-2.5 py-1 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 disabled:opacity-40 transition active:scale-95"
          >
            Đổi đoạn
          </button>
        </div>
      </div>

      {/* Expandable Filter Panel */}
      {showFilters && (
        <div className="shrink-0 mb-2.5 p-3 rounded-2xl bg-white dark:bg-slate-800/95 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5 shadow-2xs max-h-[42vh] overflow-y-auto overscroll-contain">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              Mục tiêu Band
            </span>
            <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={timedMode}
                onChange={(e) => setTimedMode(e.target.checked)}
                className="accent-indigo-600 rounded"
              />
              <span>Canh giờ</span>
            </label>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {BAND_TABS.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() =>
                  runWithGuard(() => {
                    setBandFilter(b.id);
                    loadPassageByFilters(b.id, topicFilter, questionTypeFilter);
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

          <div className="space-y-1">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
              Ưu tiên dạng bài
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {QTYPE_TABS.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() =>
                    runWithGuard(() => {
                      setQuestionTypeFilter(q.id);
                      loadPassageByFilters(bandFilter, topicFilter, q.id);
                    })
                  }
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition ${
                    questionTypeFilter === q.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
              Chủ đề ({filteredPassages.length} đoạn khớp)
            </span>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() =>
                  runWithGuard(() => {
                    setTopicFilter('all');
                    loadPassageByFilters(bandFilter, 'all', questionTypeFilter);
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
              {READING_TOPICS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() =>
                    runWithGuard(() => {
                      setTopicFilter(t.id);
                      loadPassageByFilters(bandFilter, t.id, questionTypeFilter);
                    })
                  }
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap shrink-0 transition ${
                    topicFilter === t.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {!activePassage ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 bg-white dark:bg-slate-800/80 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 space-y-3">
          <div className="text-3xl">📖</div>
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            Không có đoạn đọc phù hợp bộ lọc
          </h3>
          <button
            type="button"
            onClick={() => {
              setBandFilter('all');
              setTopicFilter('all');
              setQuestionTypeFilter('all');
              loadPassageByFilters('all', 'all', 'all');
            }}
            className="px-4 py-2 rounded-2xl bg-indigo-600 text-white text-xs font-bold"
          >
            Đặt lại bộ lọc
          </button>
        </div>
      ) : finished && summary ? (
        /* Passage Summary Screen */
        <div className="flex-1 overflow-y-auto no-scrollbar pb-3">
          <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-5 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-4">
            <div className="text-center space-y-1.5">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-100 dark:bg-emerald-950/70 flex items-center justify-center text-3xl">
                {summary.accuracyPct >= 75 ? '🎯' : summary.accuracyPct >= 50 ? '📘' : '💪'}
              </div>
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                {isRetrySession ? 'Hoàn thành ôn câu sai!' : activePassage.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isRetrySession
                  ? 'Lượt ôn câu sai — không cộng thêm điểm tuần.'
                  : `Band ${activePassage.band} · ${READING_TOPIC_LABEL_MAP[activePassage.topic]} · ${activePassage.wordCount} từ`}
              </p>
            </div>

            {!isRetrySession && <PracticeRewardBanner delta={rewardDelta} />}

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/60 dark:border-emerald-800/50">
                <div className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {summary.correct}/{summary.total}
                </div>
                <div className="text-[11px] font-medium text-emerald-700/80 dark:text-emerald-300/80">
                  Đúng ({summary.accuracyPct}%)
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200/60 dark:border-sky-800/50">
                <div className="text-xl font-extrabold text-sky-600 dark:text-sky-400 tabular-nums">
                  {summary.wpm}
                </div>
                <div className="text-[11px] font-medium text-sky-700/80 dark:text-sky-300/80">
                  Từ/phút (WPM)
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-800/50">
                <div className="text-xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
                  {formatElapsed(elapsedSec)}
                </div>
                <div className="text-[11px] font-medium text-amber-700/80 dark:text-amber-300/80">
                  Mục tiêu {formatElapsed(activePassage.targetSeconds)}
                </div>
              </div>
            </div>

            {summary.fellForTraps > 0 && (
              <div className="px-3 py-2 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200">
                ⚠️ Bạn bị dính bẫy <strong>{summary.fellForTraps} câu</strong> (nhầm False/Not Given hoặc chi tiết phụ). Hãy bấm ôn lại để khắc sâu!
              </div>
            )}

            {/* Key Academic Vocabulary from Passage */}
            <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-700/70">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                  Từ vựng đắt giá trong bài ({activePassage.keyVocab.length})
                </span>
                {onSaveKeyVocab && (
                  <button
                    type="button"
                    disabled={savingVocab || isVocabSavedForActive}
                    onClick={() => void handleSaveVocab()}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold transition active:scale-95 disabled:opacity-80 ${
                      isVocabSavedForActive
                        ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/50'
                        : 'bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                    }`}
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    <span>
                      {isVocabSavedForActive
                        ? 'Đã lưu ✓'
                        : savingVocab
                          ? 'Đang lưu...'
                          : 'Lưu FSRS'}
                    </span>
                  </button>
                )}
              </div>
              <div className="space-y-1.5">
                {activePassage.keyVocab.map((kv) => (
                  <div
                    key={kv.word}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                        {kv.word}
                        {kv.paraphraseInQuestion && (
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                            {' '}↔ {kv.paraphraseInQuestion}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {kv.meaningVi}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void speakText(kv.word, {
                          accent,
                          rate: 1.0,
                          audioSource,
                          audioScope: 'word',
                          onUnsupported: onToast
                        })
                      }
                      aria-label={`Nghe ${kv.word}`}
                      className="p-1.5 rounded-lg bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-300 shrink-0"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              {missedQuestionIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setRetryQuestionIds(missedQuestionIds);
                    resetAttemptState();
                  }}
                  className="w-full py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition active:scale-[0.98]"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Ôn lại {missedQuestionIds.length} câu làm sai</span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  loadPassageByFilters(
                    bandFilter,
                    topicFilter,
                    questionTypeFilter,
                    activePassage.id
                  )
                }
                className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition active:scale-[0.98]"
              >
                <span>Đoạn đọc tiếp theo</span>
                <ArrowRight className="w-4 h-4" />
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
      ) : (
        /* Active Reading Workspace: Independent Split-Pane Passage + Docked Question Card */
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden gap-2">
          {/* Quick Question Navigator (1 · 2 · 3 · 4) */}
          <div
            role="tablist"
            aria-label="Chuyển nhanh câu hỏi"
            className="shrink-0 flex items-center gap-1.5"
          >
            {activeQuestions.map((q, idx) => {
              const att = attemptsById[q.id];
              const answered = att && att.isCorrect !== null;
              const isCurrent = idx === currentIndex;
              const toneClass = answered
                ? att.isCorrect
                  ? 'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-400/70'
                  : 'bg-rose-500/15 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-400/70'
                : 'bg-slate-100 dark:bg-slate-800/90 text-slate-500 dark:text-slate-400 border-slate-200/80 dark:border-slate-700/80';
              return (
                <button
                  key={q.id}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  aria-label={`Câu ${idx + 1}${answered ? (att.isCorrect ? ' — đúng' : ' — sai') : ''}`}
                  onClick={() => setCurrentIndex(idx)}
                  className={`flex-1 h-7 rounded-xl border text-[11px] font-extrabold tabular-nums transition active:scale-95 flex items-center justify-center gap-1 ${toneClass} ${
                    isCurrent ? 'ring-2 ring-indigo-500 dark:ring-indigo-400' : ''
                  }`}
                >
                  <span>{idx + 1}</span>
                  {answered && <span aria-hidden="true">{att.isCorrect ? '✓' : '✗'}</span>}
                </button>
              );
            })}
          </div>

          {/* Top Pane: Collapsible Passage Reader */}
          <section
            className={`${
              passageCollapsed ? 'shrink-0' : 'flex-1 min-h-[136px]'
            } flex flex-col bg-white dark:bg-slate-800/95 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs overflow-hidden`}
          >
            <div className="shrink-0 px-3.5 py-2 bg-slate-50/90 dark:bg-slate-900/70 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
                    Band {activePassage.band}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
                    {READING_TOPIC_LABEL_MAP[activePassage.topic]}
                  </span>
                  <span className="text-[10px] font-semibold text-slate-400">
                    {activePassage.wordCount} từ
                  </span>
                </div>
                <h3 className="text-[13px] font-extrabold text-slate-900 dark:text-white truncate mt-0.5">
                  {activePassage.title}
                </h3>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {highlightedTokens.size > 0 && (
                  <button
                    type="button"
                    aria-label="Xóa toàn bộ highlight"
                    title="Xóa toàn bộ highlight"
                    onClick={() => setHighlightedTokens(new Set())}
                    className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300 hover:text-rose-500 transition active:scale-95"
                  >
                    <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  aria-label={highlightMode ? 'Tắt bút highlight' : 'Bật bút highlight'}
                  aria-pressed={highlightMode}
                  title={highlightMode ? 'Tắt bút highlight' : 'Bật bút highlight từ khóa'}
                  onClick={() => setHighlightMode((v) => !v)}
                  className={`w-7 h-7 rounded-lg border flex items-center justify-center transition active:scale-95 ${
                    highlightMode
                      ? 'bg-amber-100 dark:bg-amber-900/50 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                      : 'bg-white dark:bg-slate-800 border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Highlighter className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={passageCollapsed ? 'Mở rộng đoạn đọc' : 'Thu gọn đoạn đọc'}
                  onClick={() => setPassageCollapsed((v) => !v)}
                  className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 transition active:scale-95"
                >
                  {passageCollapsed ? (
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {!passageCollapsed && (
              <div
                ref={passageBodyRef}
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3.5 bg-stone-50/75 dark:bg-slate-900/40 text-[14.5px] leading-[1.72] text-slate-800 dark:text-slate-200"
              >
                {highlightMode && (
                  <div className="mb-2.5 text-[10.5px] font-semibold text-amber-700 dark:text-amber-300/90 flex items-center gap-1">
                    <Highlighter className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>Chạm vào từ để tô vàng từ khóa</span>
                  </div>
                )}
                {paragraphs.map((para, pIdx) => (
                  <p key={pIdx} className="mb-3 last:mb-0">
                    {para.map((sent, sIdx) => {
                      const isEvidence = evidenceSet.has(sent.id);
                      const seg =
                        isEvidence && currentQuestion
                          ? highlightQuoteInSentence(sent.text, currentQuestion.evidenceQuote)
                          : null;
                      return (
                        <Fragment key={sent.id}>
                          <span
                            ref={(el) => {
                              if (el) sentenceRefs.current.set(sent.id, el);
                              else sentenceRefs.current.delete(sent.id);
                            }}
                            className={
                              isEvidence
                                ? 'bg-emerald-500/12 dark:bg-emerald-400/15 text-slate-900 dark:text-emerald-50 rounded-sm px-0.5 box-decoration-clone transition-colors'
                                : undefined
                            }
                          >
                            {seg ? (
                              <>
                                {renderInteractiveText(
                                  seg.before,
                                  sent.id,
                                  0,
                                  highlightMode,
                                  highlightedTokens,
                                  toggleHighlightToken
                                )}
                                <mark className="bg-emerald-300/60 dark:bg-emerald-500/35 text-emerald-950 dark:text-white font-bold underline decoration-emerald-600/80 dark:decoration-emerald-300 underline-offset-[3px] rounded-sm px-0.5 box-decoration-clone">
                                  {renderInteractiveText(
                                    seg.match,
                                    sent.id,
                                    seg.before.length,
                                    highlightMode,
                                    highlightedTokens,
                                    toggleHighlightToken
                                  )}
                                </mark>
                                {renderInteractiveText(
                                  seg.after,
                                  sent.id,
                                  seg.before.length + seg.match.length,
                                  highlightMode,
                                  highlightedTokens,
                                  toggleHighlightToken
                                )}
                              </>
                            ) : (
                              renderInteractiveText(
                                sent.text,
                                sent.id,
                                0,
                                highlightMode,
                                highlightedTokens,
                                toggleHighlightToken
                              )
                            )}
                          </span>
                          {sIdx < para.length - 1 ? ' ' : ''}
                        </Fragment>
                      );
                    })}
                  </p>
                ))}
              </div>
            )}
          </section>

          {/* Bottom Pane: Docked Question Card */}
          {currentQuestion && (
            <section
              className={`${
                passageCollapsed
                  ? 'flex-1 min-h-0'
                  : isAnswered
                    ? 'shrink-0 max-h-[58%]'
                    : 'shrink-0 max-h-[52%]'
              } flex flex-col bg-white dark:bg-slate-800/95 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 shadow-sm overflow-hidden`}
            >
              {/* Fixed Question Header */}
              <div className="shrink-0 px-3.5 pt-3 pb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300">
                    {READING_QUESTION_TYPE_META[currentQuestion.type].shortLabel}
                  </span>
                  <span className="text-[11px] font-bold text-slate-400 tabular-nums">
                    Câu {currentIndex + 1}/{activeQuestions.length}
                  </span>
                </div>
                {isAnswered && (
                  <button
                    type="button"
                    onClick={scrollToEvidence}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700/80 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold border border-slate-200/80 dark:border-slate-700 transition active:scale-95"
                  >
                    <Eye className="w-3 h-3" />
                    <span>Xem bằng chứng ↑</span>
                  </button>
                )}
              </div>

              {/* Scrollable Question Body */}
              <div
                ref={questionBodyRef}
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 pb-3 space-y-2.5"
              >
                <p className="text-[13.5px] font-bold text-slate-900 dark:text-white leading-snug">
                  {currentQuestion.prompt}
                </p>

                {/* Question Type: TFNG / YNNG */}
                {currentQuestion.type === 'tfng' && (
                  <div className="grid grid-cols-3 gap-2">
                    {(currentQuestion.mode === 'ynng'
                      ? (['YES', 'NO', 'NOT GIVEN'] as const)
                      : (['TRUE', 'FALSE', 'NOT GIVEN'] as const)
                    ).map((opt) => {
                      const isPicked = selectedTfng === opt;
                      const isRight = opt === currentQuestion.answer;
                      let cls =
                        'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-400';
                      if (isAnswered) {
                        if (isRight) {
                          cls =
                            'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 text-emerald-800 dark:text-emerald-200 ring-1 ring-emerald-400';
                        } else if (isPicked) {
                          cls =
                            'bg-rose-50 dark:bg-rose-950/60 border-rose-500 text-rose-800 dark:text-rose-200';
                        } else {
                          cls =
                            'bg-slate-50 dark:bg-slate-900/40 border-slate-200/60 dark:border-slate-800 text-slate-400 opacity-65';
                        }
                      }
                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={isAnswered}
                          onClick={() => handleAnswerTfng(opt)}
                          className={`py-2.5 px-2 rounded-2xl border text-[11px] font-extrabold tracking-tight transition active:scale-95 ${cls}`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Question Type: Gap-fill */}
                {currentQuestion.type === 'gap_fill' && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 text-[10px] font-bold">
                        Tối đa {currentQuestion.maxWords} từ
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-violet-50 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 text-[10px] font-semibold">
                        Gợi ý: {currentQuestion.expectedPosHint}
                      </span>
                    </div>

                    <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700/70 text-[13px] leading-relaxed text-slate-800 dark:text-slate-100">
                      {currentQuestion.sentenceBefore}{' '}
                      <span className="inline-block px-2 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-900/70 text-indigo-800 dark:text-indigo-200 font-extrabold">
                        {isAnswered ? currentQuestion.acceptedAnswers[0] : '________'}
                      </span>{' '}
                      {currentQuestion.sentenceAfter}
                    </div>

                    {!isAnswered ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleSubmitGapFill();
                        }}
                        className="flex items-center gap-2"
                      >
                        <input
                          type="text"
                          value={gapInput}
                          onChange={(e) => handleGapInputChange(e.target.value)}
                          placeholder="Gõ từ nguyên mẫu từ bài đọc..."
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="none"
                          spellCheck={false}
                          className={`flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border text-sm font-semibold outline-none ${
                            liveGapWords > currentQuestion.maxWords
                              ? 'border-rose-400 text-rose-700 dark:text-rose-300'
                              : 'border-slate-200 dark:border-slate-700 focus:border-indigo-500 text-slate-900 dark:text-white'
                          }`}
                        />
                        <button
                          type="submit"
                          className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shrink-0 transition active:scale-95"
                        >
                          Chấm
                        </button>
                      </form>
                    ) : (
                      <div
                        className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                          gapEval?.isCorrect
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                            : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                        }`}
                      >
                        {gapEval?.isCorrect ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                          <XCircle className="w-4 h-4 shrink-0" />
                        )}
                        <span>
                          {gapEval?.isCorrect
                            ? `Chính xác! "${gapInput.trim()}"`
                            : `Bạn gõ "${gapInput.trim()}" — Đáp án đúng: "${currentQuestion.acceptedAnswers.join(' / ')}"`}
                        </span>
                      </div>
                    )}
                    {!isAnswered && liveGapWords > currentQuestion.maxWords && (
                      <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                        ⚠️ Đã gõ {liveGapWords}/{currentQuestion.maxWords} từ — hãy rút gọn!
                      </p>
                    )}
                  </div>
                )}

                {/* Question Type: Heading Match / Detail MCQ */}
                {(currentQuestion.type === 'heading_match' ||
                  currentQuestion.type === 'mcq_detail') && (
                  <div className="grid grid-cols-1 gap-2">
                    {shuffledChoices.map((opt, idx) => {
                      const isPicked = selectedChoiceId === opt.id;
                      let cls =
                        'bg-slate-50 dark:bg-slate-900/60 border-slate-200/80 dark:border-slate-700/80 hover:border-indigo-400 text-slate-800 dark:text-slate-100';
                      if (isAnswered) {
                        if (opt.isCorrect) {
                          cls =
                            'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-100 ring-1 ring-emerald-400';
                        } else if (isPicked) {
                          cls =
                            'bg-rose-50 dark:bg-rose-950/50 border-rose-400 dark:border-rose-700 text-rose-900 dark:text-rose-100';
                        } else {
                          cls =
                            'bg-slate-50 dark:bg-slate-900/30 border-slate-200/50 dark:border-slate-800 text-slate-400 opacity-65';
                        }
                      }
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={isAnswered}
                          onClick={() => handleAnswerChoice(opt)}
                          className={`w-full px-3 py-2.5 rounded-2xl border text-left flex items-start gap-2.5 transition ${
                            !isAnswered ? 'active:scale-[0.99]' : ''
                          } ${cls}`}
                        >
                          <span
                            className={`w-6 h-6 rounded-lg text-[11px] font-extrabold flex items-center justify-center shrink-0 mt-0.5 ${
                              isAnswered && opt.isCorrect
                                ? 'bg-emerald-600 text-white'
                                : isAnswered && isPicked
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {OPTION_LABELS[idx]}
                          </span>
                          <span className="text-[12.5px] font-semibold flex-1 leading-snug">
                            {opt.text}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Post-Answer Explanation & Paraphrase Bridge */}
                {isAnswered && (
                  <div className="pt-2.5 border-t border-slate-100 dark:border-slate-700/70 space-y-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                          isCurrentCorrect
                            ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {isCurrentCorrect ? '✓ Chính xác' : '✗ Chưa đúng'}
                      </span>
                      {currentQuestion.type === 'tfng' && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                          {TFNG_TRAP_META[currentQuestion.trapType].label}
                        </span>
                      )}
                    </div>

                    {currentQuestion.paraphraseMap && currentQuestion.paraphraseMap.length > 0 && (() => {
                      const hasContradiction = currentQuestion.paraphraseMap.some(
                        (pair) => pair.relation === 'contradiction'
                      );
                      return (
                        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/70 space-y-1.5">
                          <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            {hasContradiction ? 'Paraphrase & Đối chiếu' : 'Paraphrase Bridge'}
                          </div>
                          {currentQuestion.paraphraseMap.map((pair, i) => {
                            const isContradiction = pair.relation === 'contradiction';
                            const pairKey = `${pair.passagePhrase.trim().toLowerCase()}::${pair.questionPhrase.trim().toLowerCase()}`;
                            const isSaved = savedBridgeKeys.has(pairKey);
                            const isSaving = savingBridgeKey === pairKey;
                            if (isContradiction) {
                              return (
                                <div
                                  key={`${pairKey}-${i}`}
                                  className="px-2 py-1.5 rounded-lg bg-rose-50/75 dark:bg-rose-950/30 border border-rose-200/60 dark:border-rose-900/50 text-[11.5px] leading-snug space-y-0.5"
                                >
                                  <span className="inline-block text-[9.5px] font-extrabold uppercase tracking-wide text-rose-600 dark:text-rose-400">
                                    Mâu thuẫn
                                  </span>
                                  <div className="text-slate-700 dark:text-slate-200">
                                    <span className="font-bold text-slate-900 dark:text-white">
                                      "{pair.passagePhrase}"
                                    </span>{' '}
                                    <span className="font-extrabold text-rose-600 dark:text-rose-400" aria-hidden="true">
                                      ✖
                                    </span>{' '}
                                    <span className="font-semibold text-rose-700 dark:text-rose-300">
                                      "{pair.questionPhrase}"
                                    </span>
                                  </div>
                                </div>
                              );
                            }
                            return (
                              <div
                                key={`${pairKey}-${i}`}
                                className="px-2 py-1.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/60 dark:border-emerald-800/50 flex items-start justify-between gap-2 text-[11.5px] leading-snug"
                              >
                                <div className="text-slate-700 dark:text-slate-200 min-w-0 flex-1">
                                  <span className="font-bold text-slate-900 dark:text-white">
                                    "{pair.passagePhrase}"
                                  </span>{' '}
                                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                                    ↔
                                  </span>{' '}
                                  <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                                    "{pair.questionPhrase}"
                                  </span>
                                </div>
                                {onSaveKeyVocab && (
                                  <button
                                    type="button"
                                    disabled={isSaved || isSaving}
                                    onClick={() => void handleSaveBridgePair(pair)}
                                    className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-bold transition active:scale-95 disabled:opacity-80 ${
                                      isSaved
                                        ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300'
                                        : 'bg-white dark:bg-slate-800 border border-emerald-300/70 dark:border-emerald-700/70 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70'
                                    }`}
                                  >
                                    {isSaved ? 'Đã lưu ✓' : isSaving ? '...' : '+ Lưu'}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}

                    <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                      {currentQuestion.explanationVi}
                    </p>
                  </div>
                )}
              </div>

              {/* Pinned Post-Answer Footer CTA */}
              {isAnswered && (
                <div className="shrink-0 px-3.5 pb-3 pt-2 border-t border-slate-100 dark:border-slate-700/70 bg-white dark:bg-slate-800/95">
                  <button
                    type="button"
                    onClick={handleNext}
                    className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm transition active:scale-[0.98]"
                  >
                    {allQuestionsAnswered
                      ? 'Xem kết quả & từ vựng →'
                      : 'Câu tiếp theo →'}
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      <ConfirmModal state={confirmState} onCancel={() => setConfirmState(null)} />
    </div>
  );
}
