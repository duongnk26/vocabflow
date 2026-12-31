import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2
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
  composePeelParagraph,
  countParagraphSentences,
  countParagraphWords,
  EMPTY_PEEL_SLOTS,
  filterParagraphItems,
  matchParagraphTargets,
  MAX_PARAGRAPH_DRAFT_LEN,
  PEEL_STEP_META,
  readParagraphDrafts,
  resolveParagraphTargets,
  saveParagraphDraft,
  WRITING_PARAGRAPH_ITEMS,
  type OfflineParagraphAnalysis,
  type ParagraphDraftMap,
  type ParagraphTaskFilter,
  type PeelSlots
} from '../domain/writingParagraph';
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
  const [drafts, setDrafts] = useState<ParagraphDraftMap>(() => readParagraphDrafts());
  const [timerSec, setTimerSec] = useState(SOFT_TIMER_SEC);
  const [timerRunning, setTimerRunning] = useState(false);
  const [rewardDelta, setRewardDelta] = useState<PracticeSessionRewardDelta | null>(null);

  const rewardedIdsRef = useRef<Set<string>>(new Set());
  const promptStartMsRef = useRef<number>(Date.now());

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

  const resetEditor = useCallback(() => {
    stopSpeaking();
    setSlots({ ...EMPTY_PEEL_SLOTS });
    setFreeformText('');
    setAnalysis(null);
    setAiFeedback(null);
    setAiLoading(false);
    setAiError(null);
    setShowSample(false);
    setShowPrevDraft(false);
    setTimerSec(SOFT_TIMER_SEC);
    setTimerRunning(false);
    setRewardDelta(null);
    promptStartMsRef.current = Date.now();
  }, []);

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
      }
      setInputMode(nextMode);
    },
    [freeformText, inputMode, slots]
  );

  const handleAnalyze = useCallback(() => {
    if (!currentItem) return;
    const trimmed = activeText.trim();
    if (countParagraphWords(trimmed) < 15) return;

    const result = analyzeParagraphOffline(trimmed, currentItem, targets);
    setAnalysis(result);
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
  }, [activeText, currentItem, onCompleteSession, targets]);

  const handleRequestAiFeedback = useCallback(async () => {
    if (!currentItem || !analysis || aiLoading) return;
    const trimmed = activeText.trim();
    if (countParagraphWords(trimmed) < 20) {
      setAiError(getWritingFeedbackErrorMessage('invalid_input'));
      return;
    }

    setAiLoading(true);
    setAiError(null);
    try {
      const result = await requestWritingFeedback({
        taskType: currentItem.taskType,
        promptEn: currentItem.promptEn,
        text: trimmed,
        targetBand: currentItem.band,
        targetWords: targets.map((t) => t.text),
        visual: currentItem.visual
      });
      setAiFeedback(result);
    } catch (err) {
      const msg =
        err instanceof WritingFeedbackError
          ? err.message
          : getWritingFeedbackErrorMessage('provider_error');
      setAiError(msg);
    } finally {
      setAiLoading(false);
    }
  }, [activeText, aiLoading, analysis, currentItem, targets]);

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
  const isTask1 = currentItem.taskType === 'task1_overview';
  const wordCountOk =
    liveWordCount >= currentItem.minWords && liveWordCount <= currentItem.maxWords + 25;
  const canAnalyze = liveWordCount >= 15;

  return (
    <div className="flex-1 overflow-y-auto no-scrollbar px-4 pt-2 pb-8 space-y-3">
      {/* Task & Band Filters */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0">
            {TASK_TABS.map((tab) => {
              const active = taskFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setTaskFilter(tab.id);
                    setItemIndex(0);
                    resetEditor();
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap border transition active:scale-95 ${
                    active
                      ? 'bg-amber-500 text-white border-amber-500'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0">
            Đạt {completedInFilter}/{filteredItems.length}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0">
            {BAND_TABS.map((tab) => {
              const active = bandFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setBandFilter(tab.id);
                    setItemIndex(0);
                    resetEditor();
                  }}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold whitespace-nowrap border transition active:scale-95 ${
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {tab.id === 'all' ? tab.label : `Band ${tab.label}`}
                </button>
              );
            })}
          </div>

          {/* Prompt Stepper */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => handleSelectPrompt(safeIndex - 1)}
              aria-label="Đề trước"
              className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center active:scale-95"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300 tabular-nums px-1">
              {safeIndex + 1}/{filteredItems.length}
            </span>
            <button
              type="button"
              onClick={() => handleSelectPrompt(safeIndex + 1)}
              aria-label="Đề tiếp"
              className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center active:scale-95"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Prompt Card */}
      <section className="rounded-3xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 p-4 space-y-3 shadow-2xs">
        <div className="flex items-center justify-between gap-2 flex-wrap">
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
          </div>

          {/* Soft 7-minute timer */}
          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-700">
            <Clock className="w-3 h-3 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <span
              className={`text-[11px] font-bold tabular-nums ${
                timerSec === 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              {formatTimer(timerSec)}
            </span>
            <button
              type="button"
              onClick={() => setTimerRunning((v) => !v)}
              aria-label={timerRunning ? 'Tạm dừng đồng hồ' : 'Bắt đầu đồng hồ gợi ý'}
              className="p-0.5 text-slate-500 hover:text-indigo-600 dark:text-slate-400"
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
                setTimerSec(SOFT_TIMER_SEC);
              }}
              aria-label="Đặt lại đồng hồ"
              className="p-0.5 text-slate-500 hover:text-indigo-600 dark:text-slate-400"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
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

        {/* Target Vocabulary Pills */}
        <div className="space-y-1.5 pt-0.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Từ mục tiêu (dùng ít nhất 1)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {targets.map((target) => {
              const matched = liveMatchedTargets.includes(target.text);
              return (
                <div
                  key={target.text}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border text-xs font-bold transition ${
                    matched
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                      : target.source === 'fsrs'
                        ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-200'
                        : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {matched && <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />}
                  {target.source === 'fsrs' && (
                    <span className="px-1 py-px rounded bg-teal-600 text-white text-[9px] font-extrabold">
                      FSRS
                    </span>
                  )}
                  <span>{target.text}</span>
                  {target.meaningVi && (
                    <span className="text-[10px] font-medium opacity-75">
                      · {target.meaningVi}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Previous draft toggle */}
        {prevDraft?.text && !analysis && (
          <div className="pt-1 border-t border-slate-100 dark:border-slate-700/60">
            <button
              type="button"
              onClick={() => setShowPrevDraft((v) => !v)}
              className="flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400"
            >
              <span>
                Bản đã lưu trước đó ({prevDraft.passedCount}/4 tiêu chí)
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${showPrevDraft ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
            {showPrevDraft && (
              <div className="mt-1.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 p-2.5 space-y-2">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {prevDraft.text}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setFreeformText(prevDraft.text);
                    setInputMode('freeform');
                    setShowPrevDraft(false);
                  }}
                  className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline"
                >
                  Đưa vào ô viết để sửa lại
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Editor Card */}
      <section className="rounded-3xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 p-4 space-y-3 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-900 p-0.5 border border-slate-200/80 dark:border-slate-700">
            <button
              type="button"
              onClick={() => handleSwitchInputMode('peel')}
              className={`px-3 py-1 rounded-[10px] text-[11px] font-extrabold transition ${
                inputMode === 'peel'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Khung PEEL (4 ô)
            </button>
            <button
              type="button"
              onClick={() => handleSwitchInputMode('freeform')}
              className={`px-3 py-1 rounded-[10px] text-[11px] font-extrabold transition ${
                inputMode === 'freeform'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Viết tự do
            </button>
          </div>

          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
            Mục tiêu {currentItem.minWords}–{currentItem.maxWords} từ
          </span>
        </div>

        {inputMode === 'peel' ? (
          <div className="space-y-2.5">
            {PEEL_KEYS.map((key) => {
              const meta = PEEL_STEP_META[key];
              const label = isTask1 ? meta.task1LabelVi : meta.labelVi;
              const hint = currentItem.peelHintsVi[key];
              return (
                <label key={key} className="block space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold shrink-0">
                      {meta.badge}
                    </span>
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      {label}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    {hint}
                  </p>
                  <textarea
                    rows={2}
                    value={slots[key]}
                    maxLength={400}
                      onChange={(e) => {
                      const val = e.target.value;
                      setSlots((prev) => ({ ...prev, [key]: val }));
                      if (analysis) {
                        setAnalysis(null);
                        setAiFeedback(null);
                        setAiError(null);
                      }
                    }}
                    placeholder={meta.placeholderEn}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/70 px-3 py-2 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400 resize-none"
                  />
                </label>
              );
            })}

            {activeText && (
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700/70 p-2.5 space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Xem trước đoạn văn ghép
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                  {activeText}
                </p>
              </div>
            )}
          </div>
        ) : (
          <textarea
            rows={6}
            value={freeformText}
            maxLength={MAX_PARAGRAPH_DRAFT_LEN}
            onChange={(e) => {
              setFreeformText(e.target.value);
              if (analysis) {
                setAnalysis(null);
                setAiFeedback(null);
                setAiError(null);
              }
            }}
            placeholder={
              isTask1
                ? 'Overall, ... Specifically, ... In contrast, ...'
                : 'First, ... Because ... For example, ... Therefore, ...'
            }
            className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/70 px-3.5 py-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400 leading-relaxed resize-y"
          />
        )}

        {/* Live Status Bar */}
        <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] font-bold tabular-nums">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`px-2 py-0.5 rounded-full ${
                wordCountOk
                  ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300'
              }`}
            >
              {liveWordCount} / {currentItem.minWords}–{currentItem.maxWords} từ
            </span>
            <span
              className={`px-2 py-0.5 rounded-full ${
                liveSentenceCount >= currentItem.minSentences
                  ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300'
              }`}
            >
              {liveSentenceCount} câu
            </span>
            <span
              className={`px-2 py-0.5 rounded-full ${
                liveMatchedTargets.length >= 1
                  ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300'
              }`}
            >
              {liveMatchedTargets.length}/{targets.length} từ mục tiêu
            </span>
          </div>

          <span className="text-slate-400 dark:text-slate-500">
            {activeText.length}/{MAX_PARAGRAPH_DRAFT_LEN}
          </span>
        </div>

        <button
          type="button"
          disabled={!canAnalyze}
          onClick={handleAnalyze}
          className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-400 text-white text-sm font-extrabold flex items-center justify-center gap-1.5 shadow-sm transition active:scale-[0.99]"
        >
          <Sparkles className="w-4 h-4" aria-hidden="true" />
          <span>
            {canAnalyze ? 'Kiểm tra 4 tiêu chí' : 'Viết tối thiểu 15 từ để kiểm tra'}
          </span>
        </button>
      </section>

      {/* Offline 4-Criteria Analysis Result */}
      {analysis && (
        <section className="rounded-3xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 p-4 space-y-3 shadow-sm">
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
                    ? 'Đoạn văn đạt khung chuẩn! Bạn có thể xem bài mẫu hoặc sang đề tiếp.'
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

          <PracticeRewardBanner delta={rewardDelta} />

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

          {/* Optional AI Examiner Grading */}
          {aiFeedback ? (
            <WritingFeedbackCard
              feedback={aiFeedback}
              taskType={currentItem.taskType}
              onSpeak={handleSpeakSample}
            />
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                disabled={aiLoading || analysis.wordCount < 20}
                onClick={() => void handleRequestAiFeedback()}
                className="w-full py-2.5 px-3 rounded-2xl bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-700 hover:to-sky-700 disabled:from-slate-200 disabled:to-slate-200 dark:disabled:from-slate-700 dark:disabled:to-slate-700 disabled:text-slate-400 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm transition active:scale-[0.99]"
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
                      {analysis.wordCount < 20
                        ? 'Cần ≥ 20 từ để chấm AI Giám khảo'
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
              onClick={() => setAnalysis(null)}
              className="flex-1 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-xs font-extrabold transition active:scale-[0.98]"
            >
              Sửa lại đoạn này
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
  );
}
