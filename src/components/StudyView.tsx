import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { EyeOff, FolderPlus, Layers, PauseCircle, RotateCcw, Shuffle, Volume2 } from 'lucide-react';
import { LexicalSection } from './LexicalSection';
import { PersonalSentenceBox } from './PersonalSentenceBox';
import { ShadowingBar } from './ShadowingBar';
import { CATALOG_EXPECTED_COUNTS } from '../data/catalogCore';
import {
  GLOBAL_SUCCESS_11_UNITS,
  IELTS_4_TO_6_TOPICS,
  OXFORD_3000_LEVELS
} from '../data/decks';
import { isCustomDeckId } from '../domain/customDecks';
import {
  computeDeckDueCounts,
  extractCustomDeckTags,
  inferDeck,
  matchesUnitFilter
} from '../domain/deckHelpers';
import { DEFAULT_DAY_ROLLOVER_HOUR } from '../domain/date';
import {
  DEFAULT_LEECH_THRESHOLD,
  isLeechCard,
  MATURE_INTERVAL_DAYS,
  previewAllRatings
} from '../domain/sm2';
import {
  buildSpellingHint,
  CONCRETE_MODE_META,
  DEFAULT_SPELLING_TOLERANCE,
  evaluateSpelling,
  resolveSmartStudyMode,
  type SpellingEvaluation
} from '../domain/studyModes';
import { prefetchPronunciation, speakText, stopSpeaking } from '../domain/tts';
import type { StreakEvaluation } from '../domain/streak';
import type {
  AccentPreference,
  ConcreteStudyMode,
  CustomDeck,
  DeckId,
  EffectiveCard,
  Rating,
  ReviewAttemptMeta,
  UserSettings
} from '../types/vocab';

interface StudyViewProps {
  cards: EffectiveCard[];
  customDecks: CustomDeck[];
  streakEval: StreakEvaluation;
  studyDeckFilter: DeckId;
  studyUnitFilter: string;
  studyQueue: EffectiveCard[];
  currentCard: EffectiveCard | null;
  queueCounts: {
    dueLearning: number;
    dueReview: number;
    newInQueue: number;
    nextLearningDueAt: number | null;
  };
  practiceMode: boolean;
  practiceLabel?: string | null;
  practiceForcedMode?: ConcreteStudyMode | null;
  sessionCompleted: number;
  reviewAttemptSeq: number;
  canUndo: boolean;
  nowTick: number;
  accent: AccentPreference;
  autoPlay: boolean;
  settings: UserSettings;
  onSelectDeck: (deck: DeckId) => void;
  onSelectUnit: (unit: string) => void;
  onRate: (rating: Rating, meta?: ReviewAttemptMeta) => Promise<void>;
  onUndo: () => Promise<void>;
  onBury: (card: EffectiveCard) => Promise<void>;
  onToggleSuspend: (card: EffectiveCard) => Promise<void>;
  onLoadExtraNew: () => void;
  onStartPractice: () => void;
  onExitPractice: () => void;
  onStartParaphrase: () => void;
  onStartLexicalDrill: () => void;
  onSavePersonalSentence: (card: EffectiveCard, sentence: string) => Promise<void>;
  onGoToVocab: () => void;
  onOpenDeckPicker: () => void;
  onAddWordToDeck: (deckId: DeckId) => void;
  onBulkAddToDeck: (deckId: DeckId) => void;
  onOpenStreak: () => void;
  onToast: (msg: string) => void;
}

export function StudyView({
  cards,
  customDecks,
  streakEval,
  studyDeckFilter,
  studyUnitFilter,
  studyQueue,
  currentCard,
  queueCounts,
  practiceMode,
  practiceLabel,
  practiceForcedMode,
  sessionCompleted,
  reviewAttemptSeq,
  canUndo,
  nowTick,
  accent,
  autoPlay,
  settings,
  onSelectDeck,
  onSelectUnit,
  onRate,
  onUndo,
  onBury,
  onToggleSuspend,
  onLoadExtraNew,
  onStartPractice,
  onExitPractice,
  onStartParaphrase,
  onStartLexicalDrill,
  onSavePersonalSentence,
  onGoToVocab,
  onOpenDeckPicker,
  onAddWordToDeck,
  onBulkAddToDeck,
  onOpenStreak,
  onToast
}: StudyViewProps) {
  const [isFlipped, setIsFlipped] = useState(false);
  const [typedAnswer, setTypedAnswer] = useState('');
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2>(0);
  const [usedHint, setUsedHint] = useState(false);
  const [showMeaningHint, setShowMeaningHint] = useState(false);
  const [evaluation, setEvaluation] = useState<SpellingEvaluation | null>(null);
  const cardShownAtRef = useRef<number>(Date.now());
  const inputId = useId();
  const formId = useId();

  const rolloverHour = settings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const leechThreshold = settings.leechThreshold ?? DEFAULT_LEECH_THRESHOLD;
  const spellingTolerance = settings.spellingTolerance ?? DEFAULT_SPELLING_TOLERANCE;

  // Automatically pick the exercise mode for the current card under `mixed_smart`,
  // or honor `practiceForcedMode` when running a targeted drill (e.g. Dictation on misspelled words).
  const resolvedMode = useMemo(
    () => (currentCard ? resolveSmartStudyMode(currentCard, reviewAttemptSeq) : null),
    [currentCard, reviewAttemptSeq]
  );
  const activeMode: ConcreteStudyMode =
    practiceMode && practiceForcedMode ? practiceForcedMode : (resolvedMode?.mode ?? 'flashcard');
  const isTypingMode = activeMode !== 'flashcard';
  const modeMeta = CONCRETE_MODE_META[activeMode];

  const audioSource = settings.audioSource ?? 'online_first';

  const speakCurrentWord = useCallback(
    (rate = 1.0) => {
      if (!currentCard) return;
      void speakText(currentCard.word, {
        accent,
        rate,
        pos: currentCard.pos,
        ipa: currentCard.ipa,
        audioSource,
        onUnsupported: onToast
      });
    },
    [accent, audioSource, currentCard, onToast]
  );

  const speakExampleSentence = useCallback(
    (text: string, rate = 0.95) => {
      if (!text) return;
      void speakText(text, {
        accent,
        rate,
        audioSource: 'offline_only',
        onUnsupported: onToast
      });
    },
    [accent, onToast]
  );

  // Reset flip & active-recall input state on every card change OR every review attempt
  useEffect(() => {
    stopSpeaking();
    setIsFlipped(false);
    setTypedAnswer('');
    setHintLevel(0);
    setUsedHint(false);
    setShowMeaningHint(false);
    setEvaluation(null);
    cardShownAtRef.current = Date.now();
  }, [currentCard?.id, reviewAttemptSeq]);

  // Quietly prefetch natural audio for the current and next card in queue
  useEffect(() => {
    if (audioSource === 'offline_only') return;
    if (currentCard) {
      void prefetchPronunciation(currentCard.word, {
        accent,
        pos: currentCard.pos,
        ipa: currentCard.ipa,
        audioSource
      });
    }
    const nextCard = studyQueue[1];
    if (nextCard && nextCard.id !== currentCard?.id) {
      void prefetchPronunciation(nextCard.word, {
        accent,
        pos: nextCard.pos,
        ipa: nextCard.ipa,
        audioSource
      });
    }
  }, [accent, audioSource, currentCard?.id, studyQueue]);

  // Auto-play TTS rules:
  // - `dictation`: always auto-play when entering card so learner can listen & type immediately
  // - `flashcard`: follow `settings.autoPlay`
  // - `cloze` / `vi_to_en`: never auto-play on front face (avoids spoiling the answer)
  useEffect(() => {
    if (!currentCard) return;
    const shouldPlayOnFront =
      activeMode === 'dictation' || (activeMode === 'flashcard' && autoPlay);
    if (!shouldPlayOnFront) return;
    const t = setTimeout(() => speakCurrentWord(1.0), 220);
    return () => clearTimeout(t);
  }, [currentCard?.id, reviewAttemptSeq, activeMode, autoPlay, speakCurrentWord]);

  const getActiveTargets = useCallback((): string[] => {
    if (!currentCard) return [];
    if (activeMode === 'cloze' && resolvedMode?.cloze) {
      return [resolvedMode.cloze.matchedText, currentCard.word];
    }
    return [currentCard.word];
  }, [activeMode, currentCard, resolvedMode]);

  const maybeSpeakOnReveal = useCallback(() => {
    if (!currentCard || !autoPlay) return;
    if (activeMode === 'cloze' || activeMode === 'vi_to_en') {
      speakCurrentWord(1.0);
    }
  }, [activeMode, autoPlay, currentCard, speakCurrentWord]);

  const handleSubmitTyping = useCallback(
    (e?: FormEvent) => {
      e?.preventDefault();
      if (!currentCard || isFlipped) return;
      const targets = getActiveTargets();
      const result = evaluateSpelling(typedAnswer, targets, {
        tolerance: spellingTolerance,
        usedHint,
        elapsedMs: Date.now() - cardShownAtRef.current
      });
      setEvaluation(result);
      setIsFlipped(true);
      maybeSpeakOnReveal();
    },
    [
      currentCard,
      getActiveTargets,
      isFlipped,
      maybeSpeakOnReveal,
      spellingTolerance,
      typedAnswer,
      usedHint
    ]
  );

  const handleRevealAnswer = useCallback(() => {
    if (!currentCard || isFlipped) return;
    if (typedAnswer.trim().length > 0) {
      handleSubmitTyping();
      return;
    }
    if (activeMode === 'dictation' || activeMode === 'cloze') {
      const targets = getActiveTargets();
      setEvaluation(
        evaluateSpelling('', targets, {
          tolerance: spellingTolerance,
          usedHint,
          elapsedMs: Date.now() - cardShownAtRef.current
        })
      );
    } else {
      setEvaluation(null);
    }
    setIsFlipped(true);
    maybeSpeakOnReveal();
  }, [
    activeMode,
    currentCard,
    getActiveTargets,
    handleSubmitTyping,
    isFlipped,
    maybeSpeakOnReveal,
    spellingTolerance,
    typedAnswer,
    usedHint
  ]);

  const handleRate = useCallback(
    (rating: Rating) => {
      const meta: ReviewAttemptMeta = {
        mode: activeMode,
        ...(isTypingMode && evaluation && !evaluation.isEmpty
          ? { spellingCorrect: evaluation.isCorrect }
          : isTypingMode && activeMode !== 'vi_to_en'
            ? { spellingCorrect: false }
            : {})
      };
      void onRate(rating, meta);
    },
    [activeMode, evaluation, isTypingMode, onRate]
  );

  // Desktop keyboard shortcuts (Anki-style, IME-safe: never intercepts inside inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (canUndo && !practiceMode) {
          e.preventDefault();
          void onUndo();
        }
        return;
      }

      if (!currentCard) return;

      const canSpeakNow =
        isFlipped || activeMode === 'flashcard' || activeMode === 'dictation';

      if (e.key === ' ' || e.key === 'Enter') {
        if (!isFlipped) {
          if (activeMode === 'flashcard') {
            e.preventDefault();
            setIsFlipped(true);
          } else if (e.key === ' ') {
            e.preventDefault();
            handleRevealAnswer();
          }
        } else if (e.key === ' ' || (isTypingMode && e.key === 'Enter')) {
          e.preventDefault();
          handleRate(evaluation?.suggestedRating ?? 3);
        }
      } else if (isFlipped && (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')) {
        e.preventDefault();
        handleRate(Number(e.key) as Rating);
      } else if (e.key.toLowerCase() === 'r' && canSpeakNow) {
        e.preventDefault();
        speakCurrentWord(1.0);
      } else if (e.key.toLowerCase() === 's' && canSpeakNow) {
        e.preventDefault();
        speakCurrentWord(0.7);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    accent,
    activeMode,
    canUndo,
    currentCard,
    evaluation?.suggestedRating,
    handleRate,
    handleRevealAnswer,
    isFlipped,
    isTypingMode,
    onToast,
    onUndo,
    practiceMode
  ]);

  const g11Cards = cards.filter((c) => inferDeck(c) === 'grade11');
  const oxCards = cards.filter((c) => inferDeck(c) === 'oxford3000');
  const ieltsCards = cards.filter((c) => inferDeck(c) === 'ielts4to6');
  const g11Counts = computeDeckDueCounts(g11Cards, nowTick, rolloverHour);
  const oxCounts = computeDeckDueCounts(oxCards, nowTick, rolloverHour);
  const ieltsCounts = computeDeckDueCounts(ieltsCards, nowTick, rolloverHour);

  const activeCustomDeck = isCustomDeckId(studyDeckFilter)
    ? customDecks.find((d) => d.id === studyDeckFilter) || null
    : null;

  const deckCards =
    studyDeckFilter === 'grade11'
      ? g11Cards
      : studyDeckFilter === 'ielts4to6'
        ? ieltsCards
        : studyDeckFilter === 'oxford3000'
          ? oxCards
          : cards.filter((c) => inferDeck(c) === studyDeckFilter);
  const deckDueCounts =
    studyDeckFilter === 'grade11'
      ? g11Counts
      : studyDeckFilter === 'ielts4to6'
        ? ieltsCounts
        : studyDeckFilter === 'oxford3000'
          ? oxCounts
          : computeDeckDueCounts(deckCards, nowTick, rolloverHour);
  const subGroups =
    studyDeckFilter === 'grade11'
      ? GLOBAL_SUCCESS_11_UNITS
      : studyDeckFilter === 'ielts4to6'
        ? IELTS_4_TO_6_TOPICS
        : studyDeckFilter === 'oxford3000'
          ? OXFORD_3000_LEVELS
          : extractCustomDeckTags(deckCards);

  // Fix: filter scopedCards from `deckCards` (not all `cards`) so counts match the active deck
  const scopedCards = deckCards.filter((c) => matchesUnitFilter(c, studyUnitFilter));
  const scopedCounts = computeDeckDueCounts(scopedCards, nowTick, rolloverHour);

  const total = Math.max(1, sessionCompleted + studyQueue.length);
  const pct =
    studyQueue.length === 0 && sessionCompleted > 0
      ? 100
      : Math.min(100, Math.round((sessionCompleted / total) * 100));

  const previews: Record<Rating, string> = currentCard
    ? practiceMode
      ? { 1: 'Lặp lại', 2: 'Xong', 3: 'Xong', 4: 'Xong' }
      : previewAllRatings(currentCard, {
          now: nowTick,
          rolloverHour,
          maxIntervalDays: settings.maxIntervalDays,
          desiredRetention: settings.desiredRetention
        })
    : { 1: '1 phút', 2: '6 phút', 3: '10 phút', 4: '4 ngày' };

  const nextDueMins =
    queueCounts.nextLearningDueAt && queueCounts.nextLearningDueAt > nowTick
      ? Math.max(1, Math.ceil((queueCounts.nextLearningDueAt - nowTick) / 60_000))
      : null;

  const currentIsLeech = currentCard ? isLeechCard(currentCard, leechThreshold) : false;

  const renderStateBadge = (card: EffectiveCard) => {
    if (card.isNew || card.state === 'new') {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/60">
          Từ mới
        </span>
      );
    }
    if (card.state === 'relearning') {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/70 text-rose-600 dark:text-rose-300 border border-rose-200/60 dark:border-rose-800/60">
          Học lại
        </span>
      );
    }
    if (card.state === 'learning') {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 dark:bg-orange-950/70 text-orange-600 dark:text-orange-300 border border-orange-200/60 dark:border-orange-800/60">
          Đang học
        </span>
      );
    }
    if (card.interval >= MATURE_INTERVAL_DAYS) {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/60">
          Đã thuộc vững
        </span>
      );
    }
    return (
      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/70 text-amber-600 dark:text-amber-300 border border-amber-200/60 dark:border-amber-800/60">
        Đang nhớ ({card.repetitions} lần)
      </span>
    );
  };

  return (
    <main className="flex-1 flex flex-col overflow-hidden px-4 pt-3 pb-2">
      {/* Top Deck Selector Strip (Built-in + Custom Decks + Deck Picker) */}
      <div className="shrink-0 mb-2">
        <div className="flex items-center gap-1.5">
          <div className="flex-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar p-1 rounded-2xl bg-slate-200/80 dark:bg-slate-800/90">
            <button
              type="button"
              onClick={() => onSelectDeck('ielts4to6')}
              className={`py-2 px-2.5 rounded-xl text-[11px] shrink-0 transition flex items-center gap-1 ${
                studyDeckFilter === 'ielts4to6'
                  ? 'font-extrabold bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'font-bold text-slate-600 dark:text-slate-300'
              }`}
            >
              <span>🎯</span>
              <span>
                IELTS ({ieltsCounts.dueTotal}/{ieltsCounts.total || CATALOG_EXPECTED_COUNTS.ielts4to6})
              </span>
            </button>
            <button
              type="button"
              onClick={() => onSelectDeck('oxford3000')}
              className={`py-2 px-2.5 rounded-xl text-[11px] shrink-0 transition flex items-center gap-1 ${
                studyDeckFilter === 'oxford3000'
                  ? 'font-extrabold bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'font-bold text-slate-600 dark:text-slate-300'
              }`}
            >
              <span>🌍</span>
              <span>
                3000 ({oxCounts.dueTotal}/{oxCounts.total || CATALOG_EXPECTED_COUNTS.oxford3000})
              </span>
            </button>
            <button
              type="button"
              onClick={() => onSelectDeck('grade11')}
              className={`py-2 px-2.5 rounded-xl text-[11px] shrink-0 transition flex items-center gap-1 ${
                studyDeckFilter === 'grade11'
                  ? 'font-extrabold bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'font-bold text-slate-600 dark:text-slate-300'
              }`}
            >
              <span>📘</span>
              <span>
                Anh 11 ({g11Counts.dueTotal}/{g11Counts.total || CATALOG_EXPECTED_COUNTS.grade11})
              </span>
            </button>

            {customDecks.map((deck) => {
              const cCards = cards.filter((c) => inferDeck(c) === deck.id);
              const cCounts = computeDeckDueCounts(cCards, nowTick, rolloverHour);
              const active = studyDeckFilter === deck.id;
              return (
                <button
                  key={deck.id}
                  type="button"
                  onClick={() => onSelectDeck(deck.id)}
                  className={`py-2 px-2.5 rounded-xl text-[11px] shrink-0 transition flex items-center gap-1 max-w-[160px] ${
                    active
                      ? 'font-extrabold bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                      : 'font-bold text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <span>{deck.icon}</span>
                  <span className="truncate">{deck.name}</span>
                  <span className="opacity-75 shrink-0">
                    ({cCounts.dueTotal}/{cCounts.total})
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onOpenDeckPicker}
            aria-label="Quản lý & Tạo bộ từ"
            title="Chọn / Tạo bộ từ tùy chỉnh"
            className="p-2.5 rounded-2xl bg-slate-200/80 hover:bg-slate-300/80 dark:bg-slate-800/90 dark:hover:bg-slate-700 text-indigo-600 dark:text-indigo-400 shrink-0 transition active:scale-95"
          >
            {customDecks.length > 0 ? (
              <Layers className="w-4 h-4" />
            ) : (
              <FolderPlus className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Sub-filter Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-2 pb-0.5">
          <button
            type="button"
            onClick={() => onSelectUnit('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition ${
              studyUnitFilter === 'all'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/80'
            }`}
          >
            Tất cả ({deckDueCounts.dueTotal}/{deckDueCounts.total})
          </button>
          {subGroups.map((u) => {
            const unitCards = deckCards.filter((c) => matchesUnitFilter(c, u.id));
            if (unitCards.length === 0) return null;
            const unitCounts = computeDeckDueCounts(unitCards, nowTick, rolloverHour);
            const active = studyUnitFilter === u.id;
            return (
              <button
                key={u.id}
                type="button"
                onClick={() => onSelectUnit(u.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition ${
                  active
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/80'
                }`}
              >
                {u.label} ({unitCounts.dueTotal}/{unitCounts.total})
              </button>
            );
          })}
        </div>
      </div>

      {/* Streak Risk / Shield Consumed Banner */}
      {streakEval.mode === 'at_risk_debt' && (
        <button
          type="button"
          onClick={onOpenStreak}
          className="shrink-0 mb-2 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 flex items-center justify-between text-xs text-rose-800 dark:text-rose-200 text-left transition active:scale-[0.99]"
        >
          <span className="font-semibold">
            ⚠️ Trả nợ cứu chuỗi {streakEval.stats.streak} ngày: {streakEval.progressCount}/{streakEval.targetCount}
          </span>
          <span className="font-extrabold underline shrink-0 ml-2">Chi tiết</span>
        </button>
      )}
      {streakEval.mode !== 'at_risk_debt' &&
        streakEval.shieldSavedYesterday &&
        streakEval.mode !== 'earned_today' && (
          <button
            type="button"
            onClick={onOpenStreak}
            className="shrink-0 mb-2 px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70 flex items-center justify-between text-xs text-sky-900 dark:text-sky-200 text-left transition active:scale-[0.99]"
          >
            <span className="font-semibold">
              🛡️ Khiên đã cứu chuỗi hôm qua! Hôm nay cần {streakEval.remainingCount} lượt nữa
            </span>
            <span className="font-extrabold underline shrink-0 ml-2">Xem</span>
          </button>
        )}

      {/* Practice Mode Banner */}
      {practiceMode && (
        <div className="shrink-0 mb-2 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 flex items-center justify-between text-xs text-amber-800 dark:text-amber-200 gap-2">
          <span className="font-semibold truncate">
            {practiceLabel
              ? `${practiceLabel} • không đổi lịch FSRS`
              : '🔄 Ôn tự do (không đổi lịch FSRS • có tính chuỗi)'}
          </span>
          <button
            type="button"
            onClick={onExitPractice}
            className="font-extrabold underline hover:opacity-80 shrink-0"
          >
            Thoát
          </button>
        </div>
      )}

      {/* Session Stats, Undo & Quick Actions */}
      <div className="shrink-0 mb-2.5">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold">
              Học lại: <strong>{scopedCounts.dueLearning}</strong>
            </span>
            <span>•</span>
            <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-semibold">
              Cần ôn: <strong>{scopedCounts.dueReview}</strong>
            </span>
            <span>•</span>
            <span>
              Mới: <strong>{queueCounts.newInQueue}</strong>
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onStartParaphrase}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60 font-bold text-[11px] transition active:scale-95"
              title="Luyện Reading Paraphrase Match"
            >
              <Shuffle className="w-3 h-3" />
              <span>Paraphrase</span>
            </button>
            <button
              type="button"
              onClick={onStartLexicalDrill}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-violet-50 hover:bg-violet-100 dark:bg-violet-950/60 dark:hover:bg-violet-900/60 text-violet-700 dark:text-violet-300 border border-violet-200/70 dark:border-violet-800/60 font-bold text-[11px] transition active:scale-95"
              title="Luyện Collocation & Word Form"
            >
              <Layers className="w-3 h-3" />
              <span>Colloc/WF</span>
            </button>
            {canUndo && !practiceMode && (
              <button
                type="button"
                onClick={onUndo}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-200/70 hover:bg-slate-300/70 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-[11px] transition active:scale-95"
                title="Hoàn tác (Ctrl+Z)"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Hoàn tác</span>
              </button>
            )}
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {sessionCompleted}/{sessionCompleted + studyQueue.length}
            </span>
          </div>
        </div>
        <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 rounded-full transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Card Container */}
      <div className="flex-1 flex flex-col min-h-0">
        {currentCard ? (
          <>
            {!isTypingMode ? (
              <div
                className="flex-1 perspective-1000 min-h-0 mb-3 cursor-pointer select-none"
                onClick={() => setIsFlipped((prev) => !prev)}
              >
                <div className={`card-inner ${isFlipped ? 'is-flipped' : ''}`}>
                  {/* FRONT FACE */}
                  <div className="card-face bg-white dark:bg-slate-800/95 border border-slate-200/80 dark:border-slate-700/80 shadow-lg shadow-slate-200/50 dark:shadow-black/30 p-5 flex flex-col justify-between">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {renderStateBadge(currentCard)}
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-violet-50 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 border border-violet-200/60 dark:border-violet-800/60">
                          {modeMeta.icon} {modeMeta.shortLabel}
                        </span>
                        {currentIsLeech && (
                          <span
                            className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                            title="Từ này bị quên nhiều lần, hãy thêm ghi chú mẹo nhớ"
                          >
                            ⚠️ Hay quên ({currentCard.lapses})
                          </span>
                        )}
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300">
                          #{currentCard.tag || 'general'}
                        </span>
                      </div>

                      {!practiceMode && (
                        <div
                          className="flex items-center gap-1 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onBury(currentCard)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/70 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 transition active:scale-90"
                            title="Tạm ẩn đến ngày mai (Bury)"
                          >
                            <EyeOff className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleSuspend(currentCard)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/70 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 transition active:scale-90"
                            title="Tạm ngừng ôn từ này (Suspend)"
                          >
                            <PauseCircle className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="my-auto text-center px-2">
                      <span className="inline-block text-xs font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-400 mb-1.5">
                        {currentCard.pos}
                      </span>
                      <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white break-words leading-tight">
                        {currentCard.word}
                      </h2>
                      {currentCard.ipa && (
                        <p className="mt-2 text-base font-mono text-slate-500 dark:text-slate-400">
                          {currentCard.ipa}
                        </p>
                      )}

                      <div
                        className="mt-5 flex items-center justify-center gap-2.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => speakCurrentWord(1.0)}
                          className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 font-semibold text-sm border border-indigo-200/70 dark:border-indigo-800/60 transition active:scale-95"
                        >
                          <Volume2 className="w-4 h-4" />
                          <span>Phát âm</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => speakCurrentWord(0.7)}
                          className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium text-sm transition active:scale-95"
                          title="Đọc chậm để nghe rõ âm tiết (Phím S)"
                        >
                          <span>🐢</span>
                          <span>Chậm</span>
                        </button>
                      </div>
                    </div>

                    <div className="text-center">
                      <p className="text-xs text-slate-400 dark:text-slate-500">
                        Thử nhớ lại nghĩa trước khi chạm lật thẻ (Space)
                      </p>
                    </div>
                  </div>

                  {/* BACK FACE */}
                  <div className="card-face card-back bg-white dark:bg-slate-800/95 border border-indigo-200/80 dark:border-indigo-800/60 shadow-lg shadow-slate-200/50 dark:shadow-black/30 p-5 flex flex-col justify-between overflow-y-auto no-scrollbar">
                    <div>
                      <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-700/70">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                              {currentCard.word}
                            </h3>
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-violet-50 dark:bg-violet-950/70 text-violet-600 dark:text-violet-300">
                              {currentCard.pos}
                            </span>
                            {currentCard.bandTarget && (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/60">
                                Band {currentCard.bandTarget}
                              </span>
                            )}
                          </div>
                          {currentCard.ipa && (
                            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                              {currentCard.ipa}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            speakCurrentWord(1.0);
                          }}
                          className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-300 active:scale-95 shrink-0"
                          title="Nghe lại từ (Phím R)"
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="mt-3.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                          Nghĩa tiếng Việt
                        </span>
                        <p className="mt-1 text-xl font-bold text-indigo-600 dark:text-indigo-400 leading-snug">
                          {currentCard.meaning}
                        </p>
                      </div>

                      {currentCard.exampleEn && (
                        <div className="mt-4 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-700/70">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                              Ví dụ thực tế
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                speakExampleSentence(currentCard.exampleEn, 0.95);
                              }}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 px-2 py-1 rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-950/60 active:scale-95"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                              Nghe câu
                            </button>
                          </div>
                          <p className="text-sm font-medium text-slate-800 dark:text-slate-200 leading-relaxed">
                            {currentCard.exampleEn}
                          </p>
                          {currentCard.exampleVi && (
                            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 italic leading-relaxed">
                              {currentCard.exampleVi}
                            </p>
                          )}
                        </div>
                      )}

                      <LexicalSection card={currentCard} accent={accent} audioSource={audioSource} onToast={onToast} />

                      <ShadowingBar
                        card={currentCard}
                        accent={accent}
                        audioSource={audioSource}
                        onToast={onToast}
                      />

                      <PersonalSentenceBox
                        card={currentCard}
                        isLeech={currentIsLeech}
                        accent={accent}
                        audioSource={audioSource}
                        onSave={onSavePersonalSentence}
                        onToast={onToast}
                      />

                      {currentCard.note && (
                        <div className="mt-3 p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-800/40">
                          <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                            📝 Ghi chú cá nhân:
                          </span>
                          <p className="text-xs text-amber-900 dark:text-amber-200 mt-0.5 leading-relaxed">
                            {currentCard.note}
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="pt-2 text-center">
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">
                        Chạm thẻ để xem lại mặt trước • Phím 1–4 để đánh giá
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* ACTIVE RECALL TYPING CARD (single-face for smooth mobile virtual keyboard UX) */
              <div
                className={`flex-1 min-h-0 mb-3 bg-white dark:bg-slate-800/95 rounded-3xl border shadow-lg shadow-slate-200/50 dark:shadow-black/30 p-5 flex flex-col justify-between overflow-y-auto no-scrollbar ${
                  isFlipped
                    ? 'border-indigo-200/80 dark:border-indigo-800/60'
                    : 'border-slate-200/80 dark:border-slate-700/80'
                }`}
              >
                {/* Header badges & card actions */}
                <div className="flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {renderStateBadge(currentCard)}
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-violet-50 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 border border-violet-200/60 dark:border-violet-800/60">
                      {modeMeta.icon} {modeMeta.shortLabel}
                    </span>
                    {currentIsLeech && (
                      <span
                        className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                        title="Từ này bị quên nhiều lần, hãy thêm ghi chú mẹo nhớ"
                      >
                        ⚠️ Hay quên ({currentCard.lapses})
                      </span>
                    )}
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300">
                      #{currentCard.tag || 'general'}
                    </span>
                  </div>

                  {!practiceMode && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onBury(currentCard)}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/70 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 transition active:scale-90"
                        title="Tạm ẩn đến ngày mai (Bury)"
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleSuspend(currentCard)}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/70 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 transition active:scale-90"
                        title="Tạm ngừng ôn từ này (Suspend)"
                      >
                        <PauseCircle className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {!isFlipped ? (
                  <div className="flex-1 flex flex-col justify-center gap-4 py-3">
                    <div className="text-center space-y-2.5">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {modeMeta.promptTitle}
                      </p>
                      <span className="inline-block text-xs font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-md bg-violet-50 dark:bg-violet-950/70 text-violet-600 dark:text-violet-400">
                        {currentCard.pos}
                      </span>

                      {activeMode === 'dictation' && (
                        <div className="pt-1 space-y-3">
                          <div className="flex items-center justify-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => speakCurrentWord(1.0)}
                              className="flex items-center gap-2 px-5 py-3 rounded-2xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 font-bold text-sm border border-indigo-200/70 dark:border-indigo-800/60 transition active:scale-95"
                            >
                              <Volume2 className="w-4 h-4" />
                              <span>Phát âm</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => speakCurrentWord(0.7)}
                              className="flex items-center gap-1.5 px-4 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-sm transition active:scale-95"
                              title="Đọc chậm 0.7× (Phím S)"
                            >
                              <span>🐢</span>
                              <span>Chậm</span>
                            </button>
                          </div>
                          <div className="inline-block px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-700/70 font-mono text-sm font-semibold tracking-wider text-slate-700 dark:text-slate-200">
                            {buildSpellingHint(currentCard.word, hintLevel)}
                          </div>
                        </div>
                      )}

                      {activeMode === 'cloze' && resolvedMode?.cloze && (
                        <div className="pt-1 space-y-2.5 text-left">
                          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-700/70 text-base font-medium text-slate-800 dark:text-slate-100 leading-relaxed text-center">
                            <span>{resolvedMode.cloze.before}</span>
                            <span className="inline-block mx-1 px-3 py-0.5 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-mono font-bold border-b-2 border-indigo-500">
                              _____
                            </span>
                            <span>{resolvedMode.cloze.after}</span>
                          </div>

                          {currentCard.exampleVi ? (
                            <p className="text-xs text-center text-slate-500 dark:text-slate-400 italic leading-relaxed">
                              {currentCard.exampleVi}
                            </p>
                          ) : (
                            <div className="text-center">
                              {showMeaningHint ? (
                                <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/40 rounded-xl px-3 py-1.5 inline-block">
                                  Nghĩa: {currentCard.meaning}
                                </p>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowMeaningHint(true);
                                    setUsedHint(true);
                                  }}
                                  className="text-xs font-semibold text-amber-700 dark:text-amber-300 hover:underline"
                                >
                                  💡 Gợi ý nghĩa tiếng Việt
                                </button>
                              )}
                            </div>
                          )}

                          {hintLevel > 0 && (
                            <div className="text-center">
                              <span className="inline-block px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-700/70 font-mono text-sm font-semibold tracking-wider text-slate-700 dark:text-slate-200">
                                {buildSpellingHint(
                                  resolvedMode.cloze.matchedText || currentCard.word,
                                  hintLevel
                                )}
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      {activeMode === 'vi_to_en' && (
                        <div className="pt-1 space-y-2.5">
                          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-indigo-600 dark:text-indigo-400 leading-snug px-2">
                            {currentCard.meaning}
                          </h2>
                          {hintLevel > 0 && (
                            <div className="inline-block px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-700/70 font-mono text-sm font-semibold tracking-wider text-slate-700 dark:text-slate-200">
                              {buildSpellingHint(currentCard.word, hintLevel)}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <form id={formId} onSubmit={handleSubmitTyping} className="space-y-1.5">
                      <label htmlFor={inputId} className="sr-only">
                        Nhập từ tiếng Anh
                      </label>
                      <input
                        id={inputId}
                        type="text"
                        value={typedAnswer}
                        onChange={(e) => setTypedAnswer(e.target.value)}
                        placeholder={
                          activeMode === 'vi_to_en'
                            ? 'Gõ từ tiếng Anh (hoặc bấm Xem đáp án)...'
                            : 'Gõ đáp án tiếng Anh...'
                        }
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        enterKeyHint="done"
                        className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-900/90 border border-slate-300 dark:border-slate-600 focus:border-indigo-500 dark:focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 outline-none text-base font-bold text-center text-slate-900 dark:text-white placeholder:font-normal placeholder:text-slate-400"
                      />
                    </form>
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col justify-start pt-3 space-y-3">
                    {/* Spelling Feedback Box */}
                    {evaluation && !evaluation.isEmpty && (
                      <div
                        className={`p-3 rounded-2xl border text-xs space-y-2 ${
                          evaluation.statusTone === 'exact' || evaluation.statusTone === 'variant'
                            ? 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                            : evaluation.statusTone === 'close'
                              ? 'bg-amber-50/80 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200'
                              : 'bg-rose-50/80 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-900 dark:text-rose-200'
                        }`}
                      >
                        <div className="font-bold flex items-center gap-1.5">
                          <span>
                            {evaluation.statusTone === 'exact' || evaluation.statusTone === 'variant'
                              ? '✅'
                              : evaluation.statusTone === 'close'
                                ? '🟡'
                                : '❌'}
                          </span>
                          <span>{evaluation.feedbackLabel}</span>
                        </div>

                        {!evaluation.isExact && (
                          <div className="space-y-1 font-mono text-sm">
                            <div className="flex items-start gap-2 flex-wrap">
                              <span className="text-[11px] font-sans font-semibold opacity-75 w-14 shrink-0 pt-0.5">
                                Bạn gõ:
                              </span>
                              <div className="flex flex-wrap gap-0.5">
                                {evaluation.userDiff.map((ch, idx) => (
                                  <span
                                    key={`u-${idx}`}
                                    className={
                                      ch.status === 'correct'
                                        ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                                        : ch.status === 'wrong'
                                          ? 'px-0.5 rounded bg-rose-200 dark:bg-rose-900/80 text-rose-800 dark:text-rose-200 font-bold'
                                          : 'px-0.5 rounded bg-rose-200/70 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300 line-through opacity-85'
                                    }
                                  >
                                    {ch.char === ' ' ? '\u00A0' : ch.char}
                                  </span>
                                ))}
                              </div>
                            </div>
                            <div className="flex items-start gap-2 flex-wrap">
                              <span className="text-[11px] font-sans font-semibold opacity-75 w-14 shrink-0 pt-0.5">
                                Đáp án:
                              </span>
                              <div className="flex flex-wrap gap-0.5">
                                {evaluation.expectedDiff.map((ch, idx) => (
                                  <span
                                    key={`e-${idx}`}
                                    className={
                                      ch.status === 'correct'
                                        ? 'text-slate-700 dark:text-slate-200 font-semibold'
                                        : ch.status === 'missing'
                                          ? 'px-0.5 rounded bg-emerald-200 dark:bg-emerald-900/80 border border-emerald-400/70 text-emerald-900 dark:text-emerald-200 font-bold'
                                          : 'text-emerald-700 dark:text-emerald-300 font-bold underline decoration-2'
                                    }
                                  >
                                    {ch.char === ' ' ? '\u00A0' : ch.char}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Full answer details */}
                    <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-700/70">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                            {currentCard.word}
                          </h3>
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-violet-50 dark:bg-violet-950/70 text-violet-600 dark:text-violet-300">
                            {currentCard.pos}
                          </span>
                          {currentCard.bandTarget && (
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/60">
                              Band {currentCard.bandTarget}
                            </span>
                          )}
                        </div>
                        {currentCard.ipa && (
                          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                            {currentCard.ipa}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => speakCurrentWord(1.0)}
                        className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-300 active:scale-95 shrink-0"
                        title="Nghe lại từ (Phím R)"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                        Nghĩa tiếng Việt
                      </span>
                      <p className="mt-1 text-lg font-bold text-indigo-600 dark:text-indigo-400 leading-snug">
                        {currentCard.meaning}
                      </p>
                    </div>

                    {currentCard.exampleEn && (
                      <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-700/70">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                            Ví dụ thực tế
                          </span>
                          <button
                            type="button"
                            onClick={() => speakExampleSentence(currentCard.exampleEn, 0.95)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 px-2 py-1 rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-950/60 active:scale-95"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            Nghe câu
                          </button>
                        </div>
                        <p className="text-sm font-medium text-slate-800 dark:text-slate-200 leading-relaxed">
                          {currentCard.exampleEn}
                        </p>
                        {currentCard.exampleVi && (
                          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 italic leading-relaxed">
                            {currentCard.exampleVi}
                          </p>
                        )}
                      </div>
                    )}

                    <LexicalSection card={currentCard} accent={accent} audioSource={audioSource} onToast={onToast} />

                    <ShadowingBar
                      card={currentCard}
                      accent={accent}
                      audioSource={audioSource}
                      onToast={onToast}
                    />

                    <PersonalSentenceBox
                      card={currentCard}
                      isLeech={currentIsLeech}
                      accent={accent}
                      audioSource={audioSource}
                      onSave={onSavePersonalSentence}
                      onToast={onToast}
                    />

                    {currentCard.note && (
                      <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-800/40">
                        <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                          📝 Ghi chú cá nhân:
                        </span>
                        <p className="text-xs text-amber-900 dark:text-amber-200 mt-0.5 leading-relaxed">
                          {currentCard.note}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                <div className="pt-2 text-center shrink-0">
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    {isFlipped
                      ? 'Phím 1–4 để đánh giá • Space/Enter chọn mức gợi ý'
                      : 'Nhấn Enter để kiểm tra'}
                  </span>
                </div>
              </div>
            )}

            {/* Thumb-zone Action Area */}
            <div className="shrink-0 pt-1">
              {!isFlipped ? (
                !isTypingMode ? (
                  <button
                    type="button"
                    onClick={() => setIsFlipped(true)}
                    className="w-full py-4 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-bold text-base shadow-lg shadow-indigo-500/25 transition active:scale-[0.98]"
                  >
                    Hiển thị đáp án
                  </button>
                ) : (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={hintLevel >= 2}
                      onClick={() => {
                        setHintLevel((prev) => (prev < 2 ? ((prev + 1) as 1 | 2) : 2));
                        setUsedHint(true);
                      }}
                      className="px-4 py-3.5 rounded-2xl bg-amber-50 hover:bg-amber-100 disabled:opacity-45 dark:bg-amber-950/50 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-200 font-bold text-sm transition active:scale-95 shrink-0"
                    >
                      💡 Gợi ý
                    </button>
                    {typedAnswer.trim().length > 0 ? (
                      <button
                        type="submit"
                        form={formId}
                        className="flex-1 py-3.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-bold text-base shadow-lg shadow-indigo-500/25 transition active:scale-[0.98]"
                      >
                        Kiểm tra
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleRevealAnswer}
                        className="flex-1 py-3.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-bold text-base shadow-lg shadow-indigo-500/25 transition active:scale-[0.98]"
                      >
                        Xem đáp án
                      </button>
                    )}
                  </div>
                )
              ) : (
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      {
                        rating: 1 as Rating,
                        label: 'Quên',
                        cls: 'bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900/70 border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300',
                        ring: 'ring-rose-500'
                      },
                      {
                        rating: 2 as Rating,
                        label: 'Khó',
                        cls: 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 dark:hover:bg-amber-900/70 border-amber-200 dark:border-amber-800/70 text-amber-700 dark:text-amber-300',
                        ring: 'ring-amber-500'
                      },
                      {
                        rating: 3 as Rating,
                        label: 'Tốt',
                        cls: 'bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/70 border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300',
                        ring: 'ring-emerald-500'
                      },
                      {
                        rating: 4 as Rating,
                        label: 'Dễ',
                        cls: 'bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/60 dark:hover:bg-sky-900/70 border-sky-200 dark:border-sky-800/70 text-sky-700 dark:text-sky-300',
                        ring: 'ring-sky-500'
                      }
                    ] as const
                  ).map((btn) => {
                    const isSuggested =
                      isTypingMode && evaluation?.suggestedRating === btn.rating;
                    return (
                      <button
                        key={btn.rating}
                        type="button"
                        onClick={() => handleRate(btn.rating)}
                        className={`relative flex flex-col items-center justify-center py-2.5 px-1 rounded-2xl border transition active:scale-95 ${btn.cls} ${
                          isSuggested ? `ring-2 ring-offset-1 dark:ring-offset-slate-900 ${btn.ring}` : ''
                        }`}
                      >
                        {isSuggested && (
                          <span className="absolute -top-2 px-1.5 py-0.5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[9px] font-extrabold leading-none">
                            Gợi ý
                          </span>
                        )}
                        <span className="text-xs font-extrabold">{btn.label}</span>
                        <span className="text-[11px] font-medium opacity-80 mt-0.5">
                          {previews[btn.rating]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : activeCustomDeck && deckCards.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6 bg-white dark:bg-slate-800/80 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 mb-3">
            <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-3xl mb-4 shadow-sm">
              {activeCustomDeck.icon}
            </div>
            <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
              {activeCustomDeck.name}
            </h3>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400 max-w-xs leading-relaxed">
              {activeCustomDeck.description ||
                'Bộ từ này chưa có thẻ nào. Hãy thêm từ mới hoặc nhập hàng loạt để bắt đầu học ngay!'}
            </p>
            <div className="mt-5 flex flex-col w-full max-w-xs gap-2.5">
              <button
                type="button"
                onClick={() => onAddWordToDeck(activeCustomDeck.id)}
                className="w-full py-3 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
              >
                + Thêm từ vào bộ này
              </button>
              <button
                type="button"
                onClick={() => onBulkAddToDeck(activeCustomDeck.id)}
                className="w-full py-3 px-4 rounded-2xl bg-slate-100 dark:bg-slate-700/70 text-slate-700 dark:text-slate-200 font-semibold text-sm transition active:scale-[0.98]"
              >
                + Nhập hàng loạt vào bộ này
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6 bg-white dark:bg-slate-800/80 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 mb-3">
            {(() => {
              const streakIncomplete =
                !practiceMode &&
                streakEval.mode !== 'earned_today' &&
                streakEval.remainingCount > 0;
              const isDebt = streakIncomplete && streakEval.mode === 'at_risk_debt';

              return (
                <>
                  <div
                    className={`w-16 h-16 rounded-2xl flex items-center justify-center text-3xl mb-4 shadow-sm ${
                      isDebt
                        ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400'
                        : streakIncomplete
                          ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400'
                          : 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {practiceMode ? '✅' : isDebt ? '⚠️' : streakIncomplete ? '🔥' : '🎉'}
                  </div>
                  <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                    {practiceMode
                      ? 'Hoàn thành lượt ôn tự do!'
                      : isDebt
                        ? `Còn thiếu ${streakEval.remainingCount} lượt để cứu chuỗi!`
                        : streakIncomplete
                          ? `Chưa đạt mục tiêu chuỗi (${streakEval.progressCount}/${streakEval.targetCount})`
                          : 'Hoàn thành mục tiêu hôm nay!'}
                  </h3>
                  <p className="mt-2 text-sm text-slate-500 dark:text-slate-400 max-w-xs leading-relaxed">
                    {nextDueMins
                      ? `Còn thẻ đang chờ học lại sau khoảng ${nextDueMins} phút nữa (hệ thống sẽ tự động hiện khi đến giờ).`
                      : isDebt
                        ? `Bạn đã dọn hết thẻ đến hạn nhưng vẫn cần hoàn thành đủ ${streakEval.targetCount} lượt nhớ đúng (Khó/Tốt/Dễ) hôm nay để cứu chuỗi ${streakEval.stats.streak} ngày.`
                        : streakIncomplete
                          ? `Bạn đã hoàn thành thẻ trong bộ lọc này, nhưng chuỗi kỷ luật hôm nay cần thêm ${streakEval.remainingCount} lượt nhớ đúng nữa.`
                          : 'Bạn đã hoàn thành các thẻ đến hạn (FSRS) và giữ vững chuỗi hôm nay. Mọi tiến trình đã được lưu an toàn.'}
                  </p>
                </>
              );
            })()}
            <div className="mt-5 flex flex-col w-full max-w-xs gap-2.5">
              {practiceMode ? (
                <button
                  type="button"
                  onClick={onExitPractice}
                  className="w-full py-3 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
                >
                  Quay lại phiên học chính
                </button>
              ) : (
                <>
                  {streakEval.mode !== 'earned_today' && streakEval.remainingCount > 0 ? (
                    <>
                      <button
                        type="button"
                        onClick={onStartPractice}
                        className={`w-full py-3 px-4 rounded-2xl font-bold text-sm shadow-md transition active:scale-[0.98] ${
                          streakEval.mode === 'at_risk_debt'
                            ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-500/20'
                            : 'bg-amber-500 hover:bg-amber-600 text-white shadow-amber-500/20'
                        }`}
                      >
                        🔄 Ôn tự do (giữ lịch FSRS • có tính chuỗi)
                      </button>
                      <button
                        type="button"
                        onClick={onLoadExtraNew}
                        className="w-full py-3 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
                      >
                        + Học thêm 10 từ mới
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={onLoadExtraNew}
                        className="w-full py-3 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
                      >
                        + Học thêm 10 từ mới
                      </button>
                      <button
                        type="button"
                        onClick={onStartPractice}
                        className="w-full py-3 px-4 rounded-2xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-200 border border-amber-200/80 dark:border-amber-800/60 font-semibold text-sm transition active:scale-[0.98]"
                      >
                        🔄 Ôn tự do (không đổi lịch FSRS)
                      </button>
                    </>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={onStartParaphrase}
                className="w-full py-3 px-4 rounded-2xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 border border-emerald-200/80 dark:border-emerald-800/60 font-semibold text-sm transition active:scale-[0.98]"
              >
                🔀 Luyện Paraphrase Reading (10 câu)
              </button>
              <button
                type="button"
                onClick={onStartLexicalDrill}
                className="w-full py-3 px-4 rounded-2xl bg-violet-50 hover:bg-violet-100 dark:bg-violet-950/50 dark:hover:bg-violet-900/60 text-violet-800 dark:text-violet-200 border border-violet-200/80 dark:border-violet-800/60 font-semibold text-sm transition active:scale-[0.98]"
              >
                🧩 Luyện Collocation & Word Form (10 câu)
              </button>
              <button
                type="button"
                onClick={onGoToVocab}
                className="w-full py-3 px-4 rounded-2xl bg-slate-100 dark:bg-slate-700/70 text-slate-700 dark:text-slate-200 font-semibold text-sm transition active:scale-[0.98]"
              >
                + Thêm từ vựng mới vào kho
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
