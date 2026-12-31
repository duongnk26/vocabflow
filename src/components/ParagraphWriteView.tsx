import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  CheckCircle2,
  ChevronDown,
  Clock,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  TrendingUp,
  Volume2,
  X
} from 'lucide-react';
import { speakText, stopSpeaking } from '../domain/tts';
import {
  getWritingFeedbackErrorMessage,
  requestWritingFeedback,
  WritingFeedbackError,
  type WritingFeedback
} from '../domain/writingFeedback';
import {
  analyzeParagraphOffline,
  clearParagraphWip,
  composePeelParagraph,
  countParagraphSentences,
  countParagraphWords,
  EMPTY_PEEL_SLOTS,
  filterParagraphItems,
  matchParagraphTargets,
  MAX_PARAGRAPH_DRAFT_LEN,
  MIN_PARAGRAPH_ANALYZE_WORDS,
  PEEL_STEP_META,
  readParagraphDrafts,
  readParagraphWips,
  resolveParagraphTargets,
  saveParagraphDraft,
  saveParagraphWip,
  splitTextIntoPeelSlots,
  WRITING_PARAGRAPH_ITEMS,
  type OfflineParagraphAnalysis,
  type ParagraphDraftMap,
  type ParagraphTaskFilter,
  type ParagraphWipMap,
  type PeelSlots,
  type WritingParagraphItem
} from '../domain/writingParagraph';
import {
  attachAiFeedbackToLatestRevision,
  compareParagraphRevisions,
  listPortfolioEntries,
  readWritingPortfolio,
  recordParagraphRevision,
  type ParagraphRevisionSnapshot,
  type WritingPortfolioMap
} from '../domain/writingPortfolio';
import type { WritingBandFilter } from '../domain/writingTask2';
import type {
  PracticeSessionInput,
  PracticeSessionRewardDelta
} from '../domain/practiceMotivation';
import type { AccentPreference, AudioSourcePreference, EffectiveCard } from '../types/vocab';
import { PracticeRewardBanner } from './PracticeRewardBanner';
import { Task1VisualCard } from './Task1VisualCard';
import { WritingFeedbackCard } from './WritingFeedbackCard';

interface ParagraphWriteViewProps {
  cards?: EffectiveCard[];
  accent: AccentPreference;
  audioSource?: AudioSourcePreference;
  isActive?: boolean;
  onCompleteSession?: (
    result: Omit<PracticeSessionInput, 'skill'>
  ) => Promise<PracticeSessionRewardDelta | null> | void;
  onToast: (msg: string) => void;
}

const TASK_TABS: Array<{ id: ParagraphTaskFilter; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'task2_peel', label: 'Task 2 PEEL' },
  { id: 'task1_overview', label: 'Task 1' }
];

const BAND_TABS: Array<{ id: WritingBandFilter; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: '4.5', label: '4.5' },
  { id: '5.5', label: '5.5' },
  { id: '6.0', label: '6.0' }
];

const SOFT_TIMER_SEC = 420; // 7 minutes suggestion (never locks editor)
const PEEL_KEYS: Array<keyof PeelSlots> = ['point', 'explain', 'example', 'link'];
const MAX_PEEL_SLOT_LEN = 400;

const PEEL_BADGE_STYLE: Record<
  keyof PeelSlots,
  { badge: string; ring: string; activePill: string }
> = {
  point: {
    badge: 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300',
    ring: 'ring-2 ring-indigo-500/35 border-indigo-400 dark:border-indigo-500',
    activePill: 'text-indigo-600 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60'
  },
  explain: {
    badge: 'bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300',
    ring: 'ring-2 ring-sky-500/35 border-sky-400 dark:border-sky-500',
    activePill: 'text-sky-600 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60'
  },
  example: {
    badge: 'bg-teal-100 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300',
    ring: 'ring-2 ring-teal-500/35 border-teal-400 dark:border-teal-500',
    activePill: 'text-teal-600 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60'
  },
  link: {
    badge: 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300',
    ring: 'ring-2 ring-amber-500/35 border-amber-400 dark:border-amber-500',
    activePill: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60'
  }
};

function insertTextAtCursor(
  el: HTMLTextAreaElement | null,
  currentValue: string,
  snippet: string,
  maxLen: number
): { nextValue: string; nextCursor: number } {
  const start = el ? (el.selectionStart ?? currentValue.length) : currentValue.length;
  const end = el ? (el.selectionEnd ?? start) : currentValue.length;
  const before = currentValue.slice(0, start);
  const after = currentValue.slice(end);
  const needsLeadingSpace = before.length > 0 && !/\s$/.test(before) && !/[(\["'“‘]$/.test(before);
  const needsTrailingSpace = after.length > 0 && !/^[\s.,!?;:)\]"'”’]/.test(after);
  const insert = `${needsLeadingSpace ? ' ' : ''}${snippet}${needsTrailingSpace ? ' ' : ''}`;
  const candidate = before + insert + after;
  if (candidate.length > maxLen) {
    return { nextValue: currentValue, nextCursor: start };
  }
  return { nextValue: candidate, nextCursor: before.length + insert.length };
}

function formatTimer(sec: number): string {
  const clamped = Math.max(0, sec);
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ParagraphWriteView({
  cards = [],
  accent,
  audioSource,
  isActive = true,
  onCompleteSession,
  onToast
}: ParagraphWriteViewProps) {
  const [taskFilter, setTaskFilter] = useState<ParagraphTaskFilter>('all');
  const [bandFilter, setBandFilter] = useState<WritingBandFilter>('all');
  const [itemIndex, setItemIndex] = useState(0);
  const [inputMode, setInputMode] = useState<'peel' | 'freeform'>('peel');
  const [slots, setSlots] = useState<PeelSlots>({ ...EMPTY_PEEL_SLOTS });
  const [freeformText, setFreeformText] = useState('');
  const [analysis, setAnalysis] = useState<OfflineParagraphAnalysis | null>(null);
  const [aiFeedback, setAiFeedback] = useState<WritingFeedback | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [showSample, setShowSample] = useState(false);
  const [showPrevDraft, setShowPrevDraft] = useState(false);
  const [showPortfolio, setShowPortfolio] = useState(false);
  const [showPromptPicker, setShowPromptPicker] = useState(false);
  const [showOfflineDetails, setShowOfflineDetails] = useState(false);
  const [showRevisionUpgrades, setShowRevisionUpgrades] = useState(false);
  const [isDirtyAfterCheck, setIsDirtyAfterCheck] = useState(false);
  const [showStickyRef, setShowStickyRef] = useState(false);
  const [stickyRefExpanded, setStickyRefExpanded] = useState(false);
  const [revisingFrom, setRevisingFrom] = useState<ParagraphRevisionSnapshot | null>(null);
  const [activeSlot, setActiveSlot] = useState<keyof PeelSlots>('point');
  const [drafts, setDrafts] = useState<ParagraphDraftMap>(() => readParagraphDrafts());
  const [portfolio, setPortfolio] = useState<WritingPortfolioMap>(() => readWritingPortfolio());
  const [timerSec, setTimerSec] = useState(SOFT_TIMER_SEC);
  const [timerRunning, setTimerRunning] = useState(false);
  const [rewardDelta, setRewardDelta] = useState<PracticeSessionRewardDelta | null>(null);

  const rewardedIdsRef = useRef<Set<string>>(new Set());
  const promptStartMsRef = useRef<number>(Date.now());
  const timerPausedByUserRef = useRef<boolean>(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const analysisSectionRef = useRef<HTMLElement | null>(null);
  const aiFeedbackRef = useRef<HTMLDivElement | null>(null);
  const hydratedItemIdRef = useRef<string | null>(null);
  const activeSlotRef = useRef<keyof PeelSlots>('point');
  const slotRefs = useRef<Partial<Record<keyof PeelSlots, HTMLTextAreaElement | null>>>({});
  const freeformRef = useRef<HTMLTextAreaElement | null>(null);

  const filteredItems = useMemo(
    () => filterParagraphItems(WRITING_PARAGRAPH_ITEMS, taskFilter, bandFilter),
    [taskFilter, bandFilter]
  );

  const safeIndex =
    filteredItems.length === 0 ? 0 : Math.min(itemIndex, filteredItems.length - 1);
  const currentItem = filteredItems[safeIndex] ?? null;

  const targets = useMemo(() => {
    if (!currentItem) return [];
    return resolveParagraphTargets(currentItem, cards);
  }, [currentItem, cards]);

  const activeText = useMemo(() => {
    return inputMode === 'peel' ? composePeelParagraph(slots) : freeformText;
  }, [inputMode, slots, freeformText]);

  const liveWordCount = useMemo(() => countParagraphWords(activeText), [activeText]);
  const liveSentenceCount = useMemo(() => countParagraphSentences(activeText), [activeText]);
  const liveMatchedTargets = useMemo(
    () => matchParagraphTargets(activeText, targets),
    [activeText, targets]
  );

  const completedInFilter = useMemo(
    () => filteredItems.filter((item) => drafts[item.id]?.passed).length,
    [filteredItems, drafts]
  );

  const portfolioEntries = useMemo(() => listPortfolioEntries(portfolio), [portfolio]);
  const pickerWips = useMemo<ParagraphWipMap>(
    () => (showPromptPicker ? readParagraphWips() : {}),
    [showPromptPicker]
  );
  const itemById = useMemo(
    () => new Map(WRITING_PARAGRAPH_ITEMS.map((it) => [it.id, it])),
    []
  );

  // Auto-pause countdown when switching away from the Paragraph workspace
  useEffect(() => {
    if (!isActive && timerRunning) {
      setTimerRunning(false);
    }
  }, [isActive, timerRunning]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerSec((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  // Hydrate WIP draft whenever active prompt changes
  const currentItemId = currentItem?.id ?? null;
  useEffect(() => {
    if (!currentItemId) {
      hydratedItemIdRef.current = null;
      return;
    }
    const wip = readParagraphWips()[currentItemId];
    if (wip) {
      setInputMode(wip.inputMode);
      setSlots(wip.slots);
      setFreeformText(wip.freeformText);
    } else {
      setInputMode('peel');
      setSlots({ ...EMPTY_PEEL_SLOTS });
      setFreeformText('');
    }
    hydratedItemIdRef.current = currentItemId;
  }, [currentItemId]);

  // Auto-save WIP draft for the currently hydrated prompt
  useEffect(() => {
    if (!currentItemId || hydratedItemIdRef.current !== currentItemId) return;
    saveParagraphWip(currentItemId, { inputMode, slots, freeformText });
  }, [currentItemId, inputMode, slots, freeformText]);

  // Show compact sticky mini-reference bar once the user starts scrolling past the prompt header
  useEffect(() => {
    if (!isActive) return;
    const root = scrollContainerRef.current;
    if (!root) {
      setShowStickyRef(false);
      return;
    }

    const onScroll = () => {
      const scrolledPast = root.scrollTop > 110;
      setShowStickyRef(scrolledPast);
      if (!scrolledPast) setStickyRefExpanded(false);
    };
    onScroll();
    root.addEventListener('scroll', onScroll, { passive: true });
    return () => root.removeEventListener('scroll', onScroll);
  }, [currentItemId, isActive]);

  const resetEditor = useCallback(() => {
    stopSpeaking();
    setAnalysis(null);
    setAiFeedback(null);
    setAiLoading(false);
    setAiError(null);
    setShowSample(false);
    setShowPrevDraft(false);
    setShowOfflineDetails(false);
    setShowRevisionUpgrades(false);
    setIsDirtyAfterCheck(false);
    setShowStickyRef(false);
    setStickyRefExpanded(false);
    scrollContainerRef.current?.scrollTo({ top: 0 });
    setRevisingFrom(null);
    setActiveSlot('point');
    activeSlotRef.current = 'point';
    setTimerSec(SOFT_TIMER_SEC);
    setTimerRunning(false);
    timerPausedByUserRef.current = false;
    setRewardDelta(null);
    promptStartMsRef.current = Date.now();
  }, []);

  const maybeAutoStartTimer = useCallback(() => {
    if (!timerRunning && !timerPausedByUserRef.current && timerSec > 0 && !analysis) {
      setTimerRunning(true);
    }
  }, [analysis, timerRunning, timerSec]);

  const handleInsertTarget = useCallback(
    (snippet: string) => {
      maybeAutoStartTimer();
      if (inputMode === 'peel') {
        const key = activeSlotRef.current;
        const el = slotRefs.current[key] ?? null;
        const currentVal = slots[key];
        const { nextValue, nextCursor } = insertTextAtCursor(
          el,
          currentVal,
          snippet,
          MAX_PEEL_SLOT_LEN
        );
        setSlots((prev) => ({ ...prev, [key]: nextValue }));
        if (analysis) setIsDirtyAfterCheck(true);
        window.requestAnimationFrame(() => {
          const targetEl = slotRefs.current[key];
          if (targetEl) {
            targetEl.focus();
            targetEl.setSelectionRange(nextCursor, nextCursor);
          }
        });
      } else {
        const el = freeformRef.current;
        const { nextValue, nextCursor } = insertTextAtCursor(
          el,
          freeformText,
          snippet,
          MAX_PARAGRAPH_DRAFT_LEN
        );
        setFreeformText(nextValue);
        if (analysis) setIsDirtyAfterCheck(true);
        window.requestAnimationFrame(() => {
          if (freeformRef.current) {
            freeformRef.current.focus();
            freeformRef.current.setSelectionRange(nextCursor, nextCursor);
          }
        });
      }
    },
    [analysis, freeformText, inputMode, maybeAutoStartTimer, slots]
  );

  const handleSelectPrompt = useCallback(
    (nextIdx: number) => {
      if (filteredItems.length === 0) return;
      const wrapped = (nextIdx + filteredItems.length) % filteredItems.length;
      setItemIndex(wrapped);
      resetEditor();
    },
    [filteredItems.length, resetEditor]
  );

  const handleSwitchInputMode = useCallback(
    (nextMode: 'peel' | 'freeform') => {
      if (nextMode === inputMode) return;
      if (nextMode === 'freeform' && !freeformText.trim()) {
        const composed = composePeelParagraph(slots);
        if (composed) setFreeformText(composed);
      } else if (nextMode === 'peel' && !composePeelParagraph(slots) && freeformText.trim()) {
        setSlots(splitTextIntoPeelSlots(freeformText));
      }
      setInputMode(nextMode);
    },
    [freeformText, inputMode, slots]
  );

  const handleJumpToPortfolioItem = useCallback(
    (itemId: string) => {
      const idxInCurrent = filteredItems.findIndex((i) => i.id === itemId);
      if (idxInCurrent >= 0) {
        setItemIndex(idxInCurrent);
      } else {
        const idxAll = WRITING_PARAGRAPH_ITEMS.findIndex((i) => i.id === itemId);
        if (idxAll < 0) return;
        setTaskFilter('all');
        setBandFilter('all');
        setItemIndex(idxAll);
      }
      setShowPortfolio(false);
      resetEditor();
    },
    [filteredItems, resetEditor]
  );

  const startRevision = useCallback(
    (rev: ParagraphRevisionSnapshot) => {
      if (inputMode === 'peel') {
        const currentComposed = composePeelParagraph(slots).trim();
        if (currentComposed !== rev.text.trim()) {
          setSlots(splitTextIntoPeelSlots(rev.text));
        }
      } else {
        setFreeformText(rev.text);
      }
      setRevisingFrom(rev);
      setShowRevisionUpgrades(false);
      setShowPrevDraft(false);
      setAnalysis(null);
      setAiFeedback(null);
      setAiError(null);
      setIsDirtyAfterCheck(false);
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [inputMode, slots]
  );

  const runOfflineAnalysis = useCallback((): {
    result: OfflineParagraphAnalysis;
    trimmed: string;
  } | null => {
    if (!currentItem) return null;
    const trimmed = activeText.trim();
    if (countParagraphWords(trimmed) < MIN_PARAGRAPH_ANALYZE_WORDS) return null;

    const result = analyzeParagraphOffline(trimmed, currentItem, targets);
    setAnalysis(result);
    setShowOfflineDetails(false);
    setIsDirtyAfterCheck(false);
    setAiFeedback(null);
    setAiError(null);
    setTimerRunning(false);

    const nextDrafts = saveParagraphDraft(
      currentItem.id,
      trimmed,
      result.isPassed,
      result.passedCount
    );
    setDrafts(nextDrafts);
    clearParagraphWip(currentItem.id);

    const { portfolio: nextPortfolio } = recordParagraphRevision({
      itemId: currentItem.id,
      text: trimmed,
      analysis: result
    });
    setPortfolio(nextPortfolio);
    setRevisingFrom(null);

    if (result.isPassed && !rewardedIdsRef.current.has(currentItem.id)) {
      rewardedIdsRef.current.add(currentItem.id);
      const durationSec = Math.max(
        1,
        Math.round((Date.now() - promptStartMsRef.current) / 1000)
      );
      void Promise.resolve(
        onCompleteSession?.({
          totalItems: 4,
          correctItems: result.passedCount,
          durationSec
        })
      ).then((delta) => {
        if (delta) setRewardDelta(delta);
      });
    }

    return { result, trimmed };
  }, [activeText, currentItem, onCompleteSession, targets]);

  const handleAnalyze = useCallback(() => {
    const out = runOfflineAnalysis();
    if (!out) return;
    window.requestAnimationFrame(() => {
      analysisSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, [runOfflineAnalysis]);

  const executeAiFeedback = useCallback(
    async (trimmed: string, item: WritingParagraphItem) => {
      setAiLoading(true);
      setAiError(null);
      try {
        const result = await requestWritingFeedback({
          taskType: item.taskType,
          promptEn: item.promptEn,
          text: trimmed,
          targetBand: item.band,
          targetWords: targets.map((t) => t.text),
          visual: item.visual
        });
        setAiFeedback(result);
        setShowOfflineDetails(false);
        const nextPortfolio = attachAiFeedbackToLatestRevision(item.id, result);
        setPortfolio(nextPortfolio);
        window.requestAnimationFrame(() => {
          aiFeedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      } catch (err) {
        const msg =
          err instanceof WritingFeedbackError
            ? err.message
            : getWritingFeedbackErrorMessage('provider_error');
        setAiError(msg);
      } finally {
        setAiLoading(false);
      }
    },
    [targets]
  );

  const handleAnalyzeAndAi = useCallback(async () => {
    if (!currentItem || aiLoading) return;
    let trimmed = activeText.trim();
    if (countParagraphWords(trimmed) < MIN_PARAGRAPH_ANALYZE_WORDS) {
      setAiError(getWritingFeedbackErrorMessage('invalid_input'));
      return;
    }

    if (!analysis || isDirtyAfterCheck) {
      const out = runOfflineAnalysis();
      if (!out) return;
      trimmed = out.trimmed;
      window.requestAnimationFrame(() => {
        analysisSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }

    await executeAiFeedback(trimmed, currentItem);
  }, [activeText, aiLoading, analysis, currentItem, executeAiFeedback, isDirtyAfterCheck, runOfflineAnalysis]);

  const handleRequestAiFeedback = useCallback(async () => {
    await handleAnalyzeAndAi();
  }, [handleAnalyzeAndAi]);

  const handleSpeakSample = useCallback(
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

  if (!currentItem) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
        <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
          Chưa có đề viết đoạn khớp bộ lọc hiện tại.
        </p>
        <button
          type="button"
          onClick={() => {
            setTaskFilter('all');
            setBandFilter('all');
            setItemIndex(0);
          }}
          className="px-4 py-2 rounded-xl bg-amber-500 text-white text-xs font-bold"
        >
          Xem tất cả đề
        </button>
      </div>
    );
  }

  const prevDraft = drafts[currentItem.id];
  const currentEntry = portfolio[currentItem.id];
  const currentRevisions = currentEntry?.revisions ?? [];
  const latestRevision = currentRevisions[currentRevisions.length - 1] ?? null;
  const previousRevision =
    currentRevisions.length >= 2 ? currentRevisions[currentRevisions.length - 2] : null;
  const revisionComparison =
    previousRevision && latestRevision
      ? compareParagraphRevisions(previousRevision, latestRevision)
      : null;
  const pinnedTips = revisingFrom
    ? (revisingFrom.aiImprovementsVi && revisingFrom.aiImprovementsVi.length > 0
        ? revisingFrom.aiImprovementsVi
        : revisingFrom.offlineTipsVi
      ).slice(0, 3)
    : [];
  const pinnedUpgrades = revisingFrom?.aiSentenceUpgrades ?? [];
  const isTask1 = currentItem.taskType === 'task1_overview';
  const hasActiveFilter = taskFilter !== 'all' || bandFilter !== 'all';
  const filterParts: string[] = [];
  if (taskFilter === 'task2_peel') filterParts.push('Task 2');
  else if (taskFilter === 'task1_overview') filterParts.push('Task 1');
  if (bandFilter !== 'all') filterParts.push(`Band ${bandFilter}`);
  const filterSummary = filterParts.length > 0 ? filterParts.join(' · ') : '';
  const wordCountOk =
    liveWordCount >= currentItem.minWords && liveWordCount <= currentItem.maxWords + 25;
  const canAnalyze = liveWordCount >= MIN_PARAGRAPH_ANALYZE_WORDS;
  const activeStepBadge = isTask1
    ? PEEL_STEP_META[activeSlot].task1Badge
    : PEEL_STEP_META[activeSlot].badge;
  const meaningTargets = targets.filter((t) => Boolean(t.meaningVi));

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Non-overlapping Sticky Mini-Reference Bar when scrolled past prompt header */}
      {showStickyRef && (
        <div className="shrink-0 z-20 px-4 py-2 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 shadow-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold tabular-nums min-w-0">
              <span
                className={`px-2 py-0.5 rounded-full shrink-0 ${
                  wordCountOk
                    ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {liveWordCount}/{currentItem.minWords}–{currentItem.maxWords} từ
              </span>
              <span
                className={`px-2 py-0.5 rounded-full shrink-0 ${
                  liveMatchedTargets.length >= 1
                    ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {liveMatchedTargets.length}/{targets.length} từ
              </span>
              <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                {formatTimer(timerSec)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setStickyRefExpanded((v) => !v)}
              aria-expanded={stickyRefExpanded}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/60 text-[11px] font-extrabold text-indigo-700 dark:text-indigo-300 shrink-0 active:scale-95"
            >
              <span>{isTask1 ? 'Xem biểu đồ' : 'Xem đề'}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${stickyRefExpanded ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>
          {stickyRefExpanded && (
            <div className="max-h-56 overflow-y-auto no-scrollbar space-y-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100 leading-snug">
                {currentItem.promptEn}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {currentItem.promptVi}
              </p>
              {isTask1 && currentItem.visual && currentItem.focus && (
                <Task1VisualCard visual={currentItem.visual} focus={currentItem.focus} />
              )}
              {meaningTargets.length > 0 && (
                <div className="space-y-0.5 pt-1">
                  {meaningTargets.map((t) => (
                    <p key={t.text} className="text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-bold text-teal-700 dark:text-teal-300">{t.text}:</span>{' '}
                      {t.meaningVi}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto no-scrollbar px-4 pt-2 pb-6 space-y-3"
      >
      {/* Clean 3-Cluster Toolbar */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          {/* Cluster 1: Unified Prompt Picker & Filter */}
          <button
            type="button"
            onClick={() => {
              setShowPromptPicker(true);
              setShowPortfolio(false);
            }}
            aria-label="Chọn đề và lọc bài viết đoạn"
            className={`inline-flex items-center gap-1.5 min-h-[38px] px-2.5 rounded-xl border text-[11px] font-extrabold whitespace-nowrap transition active:scale-95 min-w-0 ${
              hasActiveFilter
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-700'
            }`}
          >
            <span className="tabular-nums shrink-0">
              Đề {safeIndex + 1}/{filteredItems.length}
            </span>
            {filterSummary && (
              <span className="truncate font-bold opacity-90">
                · {filterSummary}
              </span>
            )}
            <ChevronDown className="w-3.5 h-3.5 opacity-75 shrink-0" aria-hidden="true" />
          </button>

          {/* Cluster 2: Compact Soft Timer */}
          <div className="inline-flex items-center gap-0.5 pl-2 pr-0.5 h-[38px] rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0">
            <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 mr-0.5 shrink-0" aria-hidden="true" />
            <span
              className={`text-[11px] font-bold tabular-nums mr-0.5 ${
                timerSec === 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              {formatTimer(timerSec)}
            </span>
            <button
              type="button"
              onClick={() => {
                timerPausedByUserRef.current = timerRunning;
                setTimerRunning((v) => !v);
              }}
              aria-label={timerRunning ? 'Tạm dừng đồng hồ' : 'Bắt đầu đồng hồ gợi ý'}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 hover:text-indigo-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-700 transition active:scale-95"
            >
              {timerRunning ? (
                <Pause className="w-3 h-3" aria-hidden="true" />
              ) : (
                <Play className="w-3 h-3" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setTimerRunning(false);
                timerPausedByUserRef.current = false;
                setTimerSec(SOFT_TIMER_SEC);
              }}
              aria-label="Đặt lại đồng hồ"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 hover:text-indigo-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-700 transition active:scale-95"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>

          {/* Cluster 3: Portfolio Button */}
          <button
            type="button"
            onClick={() => {
              setShowPortfolio((v) => !v);
            }}
            aria-expanded={showPortfolio}
            className={`inline-flex items-center gap-1.5 min-h-[38px] px-2.5 rounded-xl border text-[11px] font-bold whitespace-nowrap transition active:scale-95 shrink-0 ${
              showPortfolio
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/70'
            }`}
          >
            <BookMarked className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">{portfolioEntries.length}</span>
          </button>
        </div>

        {/* Collapsible Writing Portfolio */}
        {showPortfolio && (
          <div className="rounded-2xl bg-white dark:bg-slate-800 border border-indigo-200/80 dark:border-indigo-800/60 p-3 space-y-2 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                Sổ tay bài viết đã lưu
              </span>
              <button
                type="button"
                onClick={() => setShowPortfolio(false)}
                aria-label="Đóng sổ tay"
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
            {portfolioEntries.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed py-1">
                Chưa có bài lưu. Viết đoạn và bấm Kiểm tra 4 tiêu chí để lưu bản v1 vào Sổ tay.
              </p>
            ) : (
              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-0.5">
                {portfolioEntries.map((entry) => {
                  const meta = itemById.get(entry.itemId);
                  const lastRev = entry.revisions[entry.revisions.length - 1];
                  const isActive = entry.itemId === currentItem.id;
                  return (
                    <button
                      key={entry.itemId}
                      type="button"
                      onClick={() => handleJumpToPortfolioItem(entry.itemId)}
                      className={`w-full text-left px-2.5 py-2 rounded-xl border transition flex items-center justify-between gap-2 ${
                        isActive
                          ? 'bg-indigo-50/80 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700'
                          : 'bg-slate-50/80 dark:bg-slate-900/60 border-slate-200/70 dark:border-slate-700/70 hover:border-indigo-300'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {meta ? `${meta.topic} · Band ${meta.band}` : entry.itemId}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {meta ? (meta.taskType === 'task1_overview' ? 'Task 1' : 'Task 2 PEEL') : ''}{' '}
                          · {lastRev.wordCount} từ · {lastRev.passedCount}/4 tiêu chí
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-[10px] font-extrabold text-slate-700 dark:text-slate-200 tabular-nums">
                          v{lastRev.version}
                        </span>
                        {typeof lastRev.aiBand === 'number' && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-[10px] font-extrabold text-white tabular-nums">
                            {lastRev.aiBand.toFixed(1)}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Prompt Card */}
      <section className="rounded-3xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 p-4 space-y-3 shadow-2xs">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold">
            {isTask1 ? 'Task 1' : 'PEEL'}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-extrabold tabular-nums">
            Band {currentItem.band}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
            {currentItem.topic}
          </span>
          {prevDraft?.passed && (
            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
              <span>Đã đạt</span>
            </span>
          )}
          {latestRevision && (
            <span className="px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-extrabold tabular-nums">
              v{latestRevision.version}
              {typeof latestRevision.aiBand === 'number'
                ? ` · AI ${latestRevision.aiBand.toFixed(1)}`
                : ''}
            </span>
          )}
        </div>

        <div className="space-y-1">
          <p className="text-[15px] font-extrabold text-slate-900 dark:text-white leading-snug">
            {currentItem.promptEn}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {currentItem.promptVi}
          </p>
        </div>

        {isTask1 && currentItem.visual && currentItem.focus && (
          <Task1VisualCard visual={currentItem.visual} focus={currentItem.focus} />
        )}

        {/* Target Vocabulary Pills (Clean English chips + muted meaning lines below) */}
        <div className="space-y-1.5 pt-0.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Từ mục tiêu (dùng ít nhất 1 · chạm để chèn)
            </span>
            <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
              {liveMatchedTargets.length}/{targets.length}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {targets.map((target) => {
              const matched = liveMatchedTargets.includes(target.text);
              return (
                <button
                  key={target.text}
                  type="button"
                  title={target.meaningVi ? `${target.meaningVi} · Chạm để chèn` : 'Chạm để chèn vào bài viết'}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInsertTarget(target.text)}
                  className={`inline-flex items-center gap-1.5 text-left px-2.5 py-1.5 rounded-xl border text-xs font-bold transition active:scale-95 ${
                    matched
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                      : target.source === 'fsrs'
                        ? 'bg-teal-50/80 dark:bg-teal-950/50 border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-200 hover:border-teal-400'
                        : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-400'
                  }`}
                >
                  {target.source === 'fsrs' && (
                    <span className="px-1 py-px rounded bg-teal-600 text-white text-[9px] font-extrabold shrink-0">
                      FSRS
                    </span>
                  )}
                  <span>{target.text}</span>
                  {matched ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Plus className="w-3 h-3 opacity-60 shrink-0" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
          {meaningTargets.length > 0 && (
            <div className="space-y-0.5 pt-0.5">
              {meaningTargets.map((t) => (
                <p key={t.text} className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  <span className="font-bold text-teal-700 dark:text-teal-300">{t.text}:</span>{' '}
                  {t.meaningVi}
                </p>
              ))}
            </div>
          )}
        </div>

        {/* Revision History Panel */}
        {currentRevisions.length > 0 && !analysis && (
          <div className="pt-1.5 border-t border-slate-100 dark:border-slate-700/60 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowPrevDraft((v) => !v)}
                className="flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400"
              >
                <span>
                  Lịch sử sửa bài ({currentRevisions.length} bản)
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${showPrevDraft ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>
              {latestRevision && (
                <button
                  type="button"
                  onClick={() => startRevision(latestRevision)}
                  className="text-[11px] font-extrabold text-amber-600 dark:text-amber-400 hover:underline"
                >
                  Sửa lại (v{latestRevision.version + 1})
                </button>
              )}
            </div>
            {showPrevDraft && (
              <div className="space-y-2">
                {[...currentRevisions].reverse().map((rev) => (
                  <div
                    key={rev.version}
                    className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700/70 p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-extrabold text-slate-700 dark:text-slate-200 tabular-nums">
                        v{rev.version} · {rev.wordCount} từ · {rev.passedCount}/4 tiêu chí
                      </span>
                      {typeof rev.aiBand === 'number' && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-extrabold tabular-nums">
                          AI {rev.aiBand.toFixed(1)}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {rev.text}
                    </p>
                    <button
                      type="button"
                      onClick={() => startRevision(rev)}
                      className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline"
                    >
                      Dùng bản v{rev.version} để sửa tiếp
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Pinned Revision Guidance Banner */}
      {revisingFrom && !analysis && (
        <section className="rounded-2xl bg-indigo-50/90 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/60 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-indigo-800 dark:text-indigo-200">
              Đang sửa từ v{revisingFrom.version} → v{revisingFrom.version + 1}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              {inputMode === 'peel' && (
                <button
                  type="button"
                  onClick={() => handleSwitchInputMode('freeform')}
                  className="text-[11px] font-bold text-indigo-600 dark:text-indigo-300 hover:underline"
                >
                  Chuyển sang Viết tự do
                </button>
              )}
              <button
                type="button"
                onClick={() => setRevisingFrom(null)}
                aria-label="Ẩn gợi ý sửa bài"
                className="p-0.5 text-indigo-500 hover:text-indigo-700 dark:text-indigo-300"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
          {pinnedTips.length > 0 ? (
            <ul className="space-y-1 text-[11px] text-indigo-900/90 dark:text-indigo-100/90 leading-snug">
              {pinnedTips.map((tip, idx) => (
                <li key={idx}>• {tip}</li>
              ))}
            </ul>
          ) : (
            <p className="text-[11px] text-indigo-900/85 dark:text-indigo-100/85 leading-snug">
              Bản v{revisingFrom.version} đã ổn! Thử nâng cấp từ vựng hoặc rút gọn câu cho mượt hơn nhé.
            </p>
          )}
          {pinnedUpgrades.length > 0 && (
            <div className="pt-1 border-t border-indigo-200/70 dark:border-indigo-800/50 space-y-1.5">
              <button
                type="button"
                onClick={() => setShowRevisionUpgrades((v) => !v)}
                aria-expanded={showRevisionUpgrades}
                className="inline-flex items-center gap-1 text-[11px] font-extrabold text-indigo-700 dark:text-indigo-300"
              >
                <span>Gợi ý nâng cấp câu (v{revisingFrom.version}) · {pinnedUpgrades.length}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${showRevisionUpgrades ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>
              {showRevisionUpgrades && (
                <div className="space-y-1.5">
                  {pinnedUpgrades.map((up, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl bg-white/90 dark:bg-slate-900/70 border border-indigo-200/60 dark:border-indigo-800/50 p-2 space-y-1 text-[11px]"
                    >
                      <p className="text-slate-500 dark:text-slate-400 line-through decoration-slate-400/60 leading-snug">
                        {up.original}
                      </p>
                      <p className="font-bold text-emerald-700 dark:text-emerald-300 leading-snug">
                        → {up.upgraded}
                      </p>
                      {up.reasonVi && (
                        <p className="text-[10px] text-slate-600 dark:text-slate-300 leading-snug">
                          {up.reasonVi}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Editor Card */}
      <section className="rounded-3xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 p-4 space-y-3 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleSwitchInputMode('peel')}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition ${
                inputMode === 'peel'
                  ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700/50 border border-transparent'
              }`}
            >
              {isTask1 ? 'Khung 4 bước' : 'Khung PEEL (4 ô)'}
            </button>
            <button
              type="button"
              onClick={() => handleSwitchInputMode('freeform')}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition ${
                inputMode === 'freeform'
                  ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700/50 border border-transparent'
              }`}
            >
              Viết tự do
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px] font-bold text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
            {activeText.trim().length > 0 && !analysis && (
              <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                Đã lưu nháp
              </span>
            )}
            <span>
              {currentItem.minWords}–{currentItem.maxWords} từ
            </span>
          </div>
        </div>

        {inputMode === 'peel' ? (
          <div className="space-y-2.5">
            {PEEL_KEYS.map((key) => {
              const meta = PEEL_STEP_META[key];
              const style = PEEL_BADGE_STYLE[key];
              const badge = isTask1 ? meta.task1Badge : meta.badge;
              const label = isTask1 ? meta.task1LabelVi : meta.labelVi;
              const placeholder = isTask1 ? meta.task1PlaceholderEn : meta.placeholderEn;
              const hint = currentItem.peelHintsVi[key];
              const isSlotActive = activeSlot === key;
              return (
                <label key={key} className="block space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`inline-flex items-center justify-center min-w-[22px] h-5 px-1 rounded-md text-[10px] font-extrabold shrink-0 ${style.badge}`}
                      >
                        {badge}
                      </span>
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                        {label}
                      </span>
                    </div>
                    {isSlotActive && (
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold shrink-0 ${style.activePill}`}
                      >
                        Đang nhập
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    {hint}
                  </p>
                  <textarea
                    ref={(el) => {
                      slotRefs.current[key] = el;
                    }}
                    rows={2}
                    value={slots[key]}
                    maxLength={MAX_PEEL_SLOT_LEN}
                    onFocus={() => {
                      activeSlotRef.current = key;
                      setActiveSlot(key);
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSlots((prev) => ({ ...prev, [key]: val }));
                      if (val.trim().length > 0) maybeAutoStartTimer();
                      if (analysis) {
                        setIsDirtyAfterCheck(true);
                      }
                    }}
                    placeholder={placeholder}
                    className={`w-full rounded-xl border bg-slate-50/70 dark:bg-slate-900/70 px-3 py-2 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none resize-none transition ${
                      isSlotActive
                        ? style.ring
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  />
                </label>
              );
            })}

            {activeText && (
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700/70 p-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <span>Xem trước đoạn văn ghép</span>
                  <span className="normal-case tabular-nums">
                    {liveSentenceCount} câu · {activeText.length}/{MAX_PARAGRAPH_DRAFT_LEN}
                  </span>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                  {activeText}
                </p>
              </div>
            )}
          </div>
        ) : (
          <textarea
            ref={freeformRef}
            rows={6}
            value={freeformText}
            maxLength={MAX_PARAGRAPH_DRAFT_LEN}
            onChange={(e) => {
              const val = e.target.value;
              setFreeformText(val);
              if (val.trim().length > 0) maybeAutoStartTimer();
              if (analysis) {
                setIsDirtyAfterCheck(true);
              }
            }}
            placeholder={
              isTask1
                ? 'Overall, ... Specifically, ... In contrast, ...'
                : 'First, ... This is because ... For example, ... Therefore, ...'
            }
            className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/70 px-3.5 py-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-400 leading-relaxed resize-y"
          />
        )}
      </section>

      {/* Offline 4-Criteria Analysis Result */}
      {analysis && (
        <section
          ref={analysisSectionRef}
          className="rounded-3xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 p-4 space-y-3 shadow-sm scroll-mt-14"
        >
          {isDirtyAfterCheck && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-bold text-amber-800 dark:text-amber-200">
              <span>Bạn đã chỉnh sửa đoạn văn — kết quả dưới đây là của bản trước.</span>
              <button
                type="button"
                disabled={!canAnalyze}
                onClick={handleAnalyze}
                className="shrink-0 underline font-extrabold disabled:opacity-50"
              >
                Cập nhật
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {analysis.isPassed ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-5 h-5 text-amber-500 shrink-0" aria-hidden="true" />
              )}
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Đạt {analysis.passedCount}/4 tiêu chí offline
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {analysis.isPassed
                    ? 'Đoạn văn đạt khung chuẩn! Bạn có thể chấm AI hoặc xem bài mẫu.'
                    : 'Cần đạt tối thiểu 3/4 tiêu chí và đủ số từ để hoàn thành bài.'}
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-extrabold tabular-nums ${
                analysis.isPassed
                  ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300'
              }`}
            >
              {analysis.passedCount}/4
            </span>
          </div>

          {/* Compact 4-Criterion Status Strip */}
          <div className="grid grid-cols-4 gap-1.5">
            {analysis.criteria.map((c) => (
              <div
                key={c.key}
                className={`rounded-xl py-1.5 px-2 text-center border text-[10px] font-extrabold ${
                  c.passed
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60 text-amber-700 dark:text-amber-300'
                }`}
              >
                {c.passed ? '✓ ' : '· '}
                {c.shortLabel}
              </div>
            ))}
          </div>

          <PracticeRewardBanner delta={rewardDelta} />

          {/* Revision Comparison Card (v1 -> v2) */}
          {revisionComparison && previousRevision && latestRevision && (
            <div className="rounded-2xl bg-gradient-to-r from-emerald-50/90 via-white to-indigo-50/80 dark:from-emerald-950/30 dark:via-slate-900/70 dark:to-indigo-950/30 border border-emerald-200/80 dark:border-emerald-800/60 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-extrabold text-slate-900 dark:text-white">
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>
                    So sánh v{revisionComparison.prevVersion} → v{revisionComparison.currVersion}
                  </span>
                </span>
                {revisionComparison.aiBandDelta !== null && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums ${
                      revisionComparison.aiBandDelta > 0
                        ? 'bg-emerald-600 text-white'
                        : revisionComparison.aiBandDelta < 0
                          ? 'bg-amber-500 text-white'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    AI {previousRevision.aiBand?.toFixed(1)} → {latestRevision.aiBand?.toFixed(1)}
                  </span>
                )}
              </div>
              <p className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                {revisionComparison.summaryLabelVi}
              </p>
              <div className="flex flex-wrap gap-1.5 text-[10px] font-bold tabular-nums">
                <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                  Tiêu chí: {previousRevision.passedCount} → {latestRevision.passedCount}/4
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                  Lặp từ: {previousRevision.repeatedWordsCount} → {latestRevision.repeatedWordsCount}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                  Từ mục tiêu: {previousRevision.matchedTargetsCount} → {latestRevision.matchedTargetsCount}
                </span>
              </div>
            </div>
          )}

          {/* Prominent AI Examiner Grading Card / CTA */}
          {aiFeedback ? (
            <div ref={aiFeedbackRef} className="scroll-mt-14">
              <WritingFeedbackCard
                feedback={aiFeedback}
                taskType={currentItem.taskType}
                onSpeak={handleSpeakSample}
              />
            </div>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                disabled={aiLoading || analysis.wordCount < MIN_PARAGRAPH_ANALYZE_WORDS || isDirtyAfterCheck}
                onClick={() => void handleRequestAiFeedback()}
                className="w-full py-3 px-3 rounded-2xl bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-700 hover:to-sky-700 disabled:from-slate-200 disabled:to-slate-200 dark:disabled:from-slate-700 dark:disabled:to-slate-700 disabled:text-slate-400 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm transition active:scale-[0.99]"
              >
                {aiLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Đang chấm theo 4 tiêu chí IELTS...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {isDirtyAfterCheck
                        ? 'Bấm Kiểm tra lại trước khi chấm AI'
                        : analysis.wordCount < MIN_PARAGRAPH_ANALYZE_WORDS
                          ? `Cần ≥ ${MIN_PARAGRAPH_ANALYZE_WORDS} từ để chấm AI Giám khảo`
                          : 'Chấm AI Giám khảo (Band 4.0–7.0)'}
                    </span>
                  </>
                )}
              </button>
              {aiError && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 px-3 py-2 text-[11px] font-medium text-amber-800 dark:text-amber-200 leading-relaxed">
                  {aiError}
                </div>
              )}
            </div>
          )}

          {/* Collapsible Offline 4-Criteria Details */}
          <button
            type="button"
            onClick={() => setShowOfflineDetails((v) => !v)}
            aria-expanded={showOfflineDetails}
            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300 transition active:scale-[0.99]"
          >
            <span>Chi tiết 4 tiêu chí offline ({analysis.passedCount}/4)</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${showOfflineDetails ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>

          {showOfflineDetails && (
            <div className="grid grid-cols-1 gap-2">
              {analysis.criteria.map((criterion) => (
                <div
                  key={criterion.key}
                  className={`rounded-2xl border p-3 space-y-1 ${
                    criterion.passed
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200/80 dark:border-emerald-800/60'
                      : 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-200/80 dark:border-amber-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                          criterion.passed
                            ? 'bg-emerald-600 text-white'
                            : 'bg-amber-500 text-white'
                        }`}
                      >
                        {criterion.shortLabel}
                      </span>
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                        {criterion.labelVi}
                      </span>
                    </div>
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                      {criterion.summaryVi}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {criterion.detailVi}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Sample Band 6.0+ Collapsible */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowSample((v) => !v)}
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900/70 flex items-center justify-between text-xs font-extrabold text-slate-800 dark:text-slate-100"
            >
              <span>Xem bài mẫu Band 6.0+</span>
              <ChevronDown
                className={`w-4 h-4 transition-transform ${showSample ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
            {showSample && (
              <div className="p-3.5 space-y-2.5 bg-white dark:bg-slate-800/80">
                <p className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed font-medium">
                  {currentItem.sampleBand6En}
                </p>
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {currentItem.sampleNotesVi}
                  </p>
                  <button
                    type="button"
                    onClick={() => handleSpeakSample(currentItem.sampleBand6En)}
                    aria-label="Nghe bài mẫu"
                    className="shrink-0 w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center active:scale-95"
                  >
                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (latestRevision) {
                  startRevision(latestRevision);
                } else {
                  setAnalysis(null);
                  setAiFeedback(null);
                  setAiError(null);
                  setIsDirtyAfterCheck(false);
                }
              }}
              className="flex-1 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-xs font-extrabold transition active:scale-[0.98]"
            >
              {latestRevision ? `Sửa lại (v${latestRevision.version + 1})` : 'Sửa lại đoạn này'}
            </button>
            <button
              type="button"
              onClick={() => handleSelectPrompt(safeIndex + 1)}
              className="flex-1 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold transition active:scale-[0.98]"
            >
              Đề tiếp theo →
            </button>
          </div>
        </section>
      )}

      </div>

      {/* Sticky Bottom Writing Dock (Quick-Insert Targets + 1-Tap Action Bar) */}
      <div
        style={{ paddingBottom: 'max(10px, var(--sab))' }}
        className="shrink-0 z-20 px-3.5 pt-2 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 space-y-2"
      >
        {/* Row 1: Horizontal Quick-Insert Chips (keeps iOS keyboard open via onMouseDown preventDefault) */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <span className="text-[10px] font-extrabold text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
            {inputMode === 'peel' ? `Chèn [${activeStepBadge}]:` : 'Chèn:'}
          </span>
          {targets.map((target) => {
            const matched = liveMatchedTargets.includes(target.text);
            return (
              <button
                key={target.text}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleInsertTarget(target.text)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold whitespace-nowrap shrink-0 transition active:scale-95 ${
                  matched
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                    : target.source === 'fsrs'
                      ? 'bg-teal-50/90 dark:bg-teal-950/50 border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-200'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {target.source === 'fsrs' && !matched && (
                  <span className="text-[9px] font-extrabold text-teal-600 dark:text-teal-400">
                    FSRS
                  </span>
                )}
                <span>{target.text}</span>
                {matched ? (
                  <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                ) : (
                  <Plus className="w-3 h-3 opacity-60 shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })}
          <span
            className={`ml-auto pl-2 text-[11px] font-extrabold tabular-nums whitespace-nowrap shrink-0 ${
              wordCountOk
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {liveWordCount}/{currentItem.minWords}–{currentItem.maxWords}
          </span>
        </div>

        {/* Row 2: 1-Tap Action Bar */}
        {!canAnalyze ? (
          <button
            type="button"
            disabled
            className="w-full py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 text-slate-400 dark:text-slate-500 text-xs font-extrabold tabular-nums"
          >
            Viết thêm {Math.max(1, MIN_PARAGRAPH_ANALYZE_WORDS - liveWordCount)} từ để chấm ({liveWordCount}/{MIN_PARAGRAPH_ANALYZE_WORDS})
          </button>
        ) : !analysis || isDirtyAfterCheck ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={aiLoading}
              onClick={handleAnalyze}
              className="px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-extrabold whitespace-nowrap transition active:scale-95 disabled:opacity-50"
            >
              Kiểm tra nhanh
            </button>
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => void handleAnalyzeAndAi()}
              className="flex-1 py-2.5 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-700 hover:to-sky-700 disabled:opacity-70 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm transition active:scale-[0.99]"
            >
              {aiLoading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                  <span>Đang chấm AI...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Chấm AI Giám khảo</span>
                </>
              )}
            </button>
          </div>
        ) : !aiFeedback ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => {
                if (latestRevision) {
                  startRevision(latestRevision);
                } else {
                  setAnalysis(null);
                  setAiError(null);
                  setIsDirtyAfterCheck(false);
                }
              }}
              className="px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-extrabold whitespace-nowrap transition active:scale-95 disabled:opacity-50"
            >
              Sửa lại
            </button>
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => void handleAnalyzeAndAi()}
              className="flex-1 py-2.5 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-700 hover:to-sky-700 disabled:opacity-70 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm transition active:scale-[0.99]"
            >
              {aiLoading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                  <span>Đang chấm AI...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Chấm AI Giám khảo</span>
                </>
              )}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (latestRevision) {
                  startRevision(latestRevision);
                } else {
                  setAnalysis(null);
                  setAiFeedback(null);
                  setAiError(null);
                  setIsDirtyAfterCheck(false);
                }
              }}
              className="flex-1 py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-extrabold transition active:scale-[0.98]"
            >
              {latestRevision ? `Sửa lại (v${latestRevision.version + 1})` : 'Sửa lại'}
            </button>
            <button
              type="button"
              onClick={() => handleSelectPrompt(safeIndex + 1)}
              className="flex-1 py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold transition active:scale-[0.98]"
            >
              Đề tiếp theo →
            </button>
          </div>
        )}
      </div>

      <ParagraphPromptPickerDialog
        open={showPromptPicker}
        items={filteredItems}
        currentItemId={currentItem.id}
        drafts={drafts}
        portfolio={portfolio}
        wips={pickerWips}
        taskFilter={taskFilter}
        bandFilter={bandFilter}
        completedCount={completedInFilter}
        onChangeTaskFilter={(next) => {
          setTaskFilter(next);
          setItemIndex(0);
          resetEditor();
        }}
        onChangeBandFilter={(next) => {
          setBandFilter(next);
          setItemIndex(0);
          resetEditor();
        }}
        onResetFilters={() => {
          setTaskFilter('all');
          setBandFilter('all');
          setItemIndex(0);
          resetEditor();
        }}
        onSelectIndex={(idx) => {
          handleSelectPrompt(idx);
          setShowPromptPicker(false);
        }}
        onClose={() => setShowPromptPicker(false)}
      />
    </div>
  );
}

type PromptPickerStatusFilter = 'all' | 'todo' | 'passed' | 'ai';

interface ParagraphPromptPickerDialogProps {
  open: boolean;
  items: WritingParagraphItem[];
  currentItemId: string;
  drafts: ParagraphDraftMap;
  portfolio: WritingPortfolioMap;
  wips: ParagraphWipMap;
  taskFilter: ParagraphTaskFilter;
  bandFilter: WritingBandFilter;
  completedCount: number;
  onChangeTaskFilter: (next: ParagraphTaskFilter) => void;
  onChangeBandFilter: (next: WritingBandFilter) => void;
  onResetFilters: () => void;
  onSelectIndex: (idx: number) => void;
  onClose: () => void;
}

function ParagraphPromptPickerDialog({
  open,
  items,
  currentItemId,
  drafts,
  portfolio,
  wips,
  taskFilter,
  bandFilter,
  completedCount,
  onChangeTaskFilter,
  onChangeBandFilter,
  onResetFilters,
  onSelectIndex,
  onClose
}: ParagraphPromptPickerDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const [statusFilter, setStatusFilter] = useState<PromptPickerStatusFilter>('all');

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

  const enriched = useMemo(() => {
    return items.map((item, origIdx) => {
      const draft = drafts[item.id];
      const revisions = portfolio[item.id]?.revisions ?? [];
      const latestRev = revisions[revisions.length - 1] ?? null;
      const aiBand = typeof latestRev?.aiBand === 'number' ? latestRev.aiBand : null;
      const passed = Boolean(draft?.passed);
      const hasWip = Boolean(wips[item.id]);
      return { item, origIdx, passed, aiBand, hasWip };
    });
  }, [drafts, items, portfolio, wips]);

  const counts = useMemo(
    () => ({
      all: enriched.length,
      todo: enriched.filter((e) => !e.passed && e.aiBand === null).length,
      passed: enriched.filter((e) => e.passed).length,
      ai: enriched.filter((e) => e.aiBand !== null).length
    }),
    [enriched]
  );

  const visibleEntries = useMemo(() => {
    switch (statusFilter) {
      case 'todo':
        return enriched.filter((e) => !e.passed && e.aiBand === null);
      case 'passed':
        return enriched.filter((e) => e.passed);
      case 'ai':
        return enriched.filter((e) => e.aiBand !== null);
      default:
        return enriched;
    }
  }, [enriched, statusFilter]);

  const filterChips: Array<{ id: PromptPickerStatusFilter; label: string }> = [
    { id: 'all', label: `Tất cả (${counts.all})` },
    { id: 'todo', label: `Chưa làm (${counts.todo})` },
    { id: 'passed', label: `Đã đạt (${counts.passed})` },
    { id: 'ai', label: `Đã chấm AI (${counts.ai})` }
  ];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        if (open) onClose();
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="study-sheet-dialog m-0 mt-auto sm:m-auto w-full max-w-[500px] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl p-0 overflow-hidden"
    >
      {open && (
        <div
          style={{ paddingBottom: 'max(16px, var(--sab))' }}
          className="flex flex-col max-h-[82vh]"
        >
          <div className="pt-2.5 pb-1 flex justify-center sm:hidden shrink-0">
            <span className="w-9 h-1 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
          </div>
          <div className="px-5 pt-2 sm:pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <div>
              <h3 id={titleId} className="text-base font-extrabold text-slate-900 dark:text-white">
                Chọn đề viết đoạn
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Chọn nhanh theo chủ đề, Band hoặc trạng thái bài làm
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300 transition active:scale-95 shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Unified Task, Band & Status Filters */}
          <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                {TASK_TABS.map((tab) => {
                  const active = taskFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => onChangeTaskFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap border transition active:scale-95 ${
                        active
                          ? 'bg-amber-500 text-white border-amber-500'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                Đạt {completedCount}/{items.length}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                {BAND_TABS.map((tab) => {
                  const active = bandFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => onChangeBandFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap border transition active:scale-95 ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {tab.id === 'all' ? tab.label : `Band ${tab.label}`}
                    </button>
                  );
                })}
              </div>
              {(taskFilter !== 'all' || bandFilter !== 'all') && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="text-[11px] font-extrabold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
                >
                  Đặt lại
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
              {filterChips.map((chip) => {
                const active = statusFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setStatusFilter(chip.id)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap border transition active:scale-95 ${
                      active
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Prompt List */}
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
            {visibleEntries.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-6">
                Chưa có đề nào khớp trạng thái này.
              </p>
            ) : (
              visibleEntries.map(({ item, origIdx, passed, aiBand, hasWip }) => {
                const isActiveItem = item.id === currentItemId;
                const isT1 = item.taskType === 'task1_overview';
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectIndex(origIdx)}
                    className={`w-full text-left p-3 rounded-2xl border transition active:scale-[0.99] space-y-1.5 ${
                      isActiveItem
                        ? 'bg-indigo-50/90 dark:bg-indigo-950/45 border-indigo-400 dark:border-indigo-700'
                        : 'bg-white dark:bg-slate-800/80 border-slate-200/80 dark:border-slate-700/80 hover:border-indigo-300 dark:hover:border-indigo-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span className="text-[11px] font-extrabold text-slate-400 dark:text-slate-500 tabular-nums">
                          #{origIdx + 1}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold">
                          {isT1 ? 'Task 1' : 'PEEL'}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-extrabold tabular-nums">
                          Band {item.band}
                        </span>
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 truncate">
                          {item.topic}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {aiBand !== null && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-extrabold tabular-nums">
                            AI {aiBand.toFixed(1)}
                          </span>
                        )}
                        {passed && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
                            Đã đạt
                          </span>
                        )}
                        {!passed && hasWip && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 text-[10px] font-bold">
                            Nháp
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                      {item.promptEn}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
