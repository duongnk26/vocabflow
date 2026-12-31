import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Dices,
  Download,
  HelpCircle,
  Lightbulb,
  Loader2,
  Mic,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
  X
} from 'lucide-react';
import { SpeakingFeedbackCard } from './SpeakingFeedbackCard';
import {
  requestSpeakingFeedback,
  SpeakingFeedbackError,
  type SpeakingFeedback
} from '../domain/speakingFeedback';
import {
  createShadowingRecorder,
  formatRecordingDuration,
  isShadowingSupported,
  type ShadowingRecorder,
  type ShadowingRecording
} from '../domain/shadowing';
import {
  buildRecordingFilename,
  buildSpeakingPart2AudioKey,
  buildSpeakingPart2SpokenText,
  buildSpeakingPart3AudioKey,
  countLearnedTopicCollocations,
  EXAM_PART2_DURATION_MS,
  EXAM_PART3_DURATION_MS,
  EXAM_PREP_DURATION_MS,
  pickRandomCueCard,
  readSpeakingHistory,
  recordSpeakingCompletion,
  resolveTargetCollocations,
  SPEAKING_CUE_CARDS,
  SPEAKING_SELF_CHECK_ITEMS,
  SPEAKING_TOPIC_META,
  SPEAKING_TOPIC_ORDER,
  THREE_ROUNDS_CONFIG,
  type SpeakingCueCard,
  type SpeakingHistoryMap,
  type SpeakingMode,
  type SpeakingTopicId
} from '../domain/speakingDrill';
import { prefetchPronunciation, speakText, stopSpeaking } from '../domain/tts';
import type {
  PracticeSessionInput,
  PracticeSessionRewardDelta
} from '../domain/practiceMotivation';
import type { AccentPreference, AudioSourcePreference, EffectiveCard } from '../types/vocab';
import { PracticeRewardBanner } from './PracticeRewardBanner';

interface SpeakingViewProps {
  cards: EffectiveCard[];
  accent: AccentPreference;
  audioSource?: AudioSourcePreference;
  onCompleteSession?: (
    result: Omit<PracticeSessionInput, 'skill'>
  ) => Promise<PracticeSessionRewardDelta | null> | void;
  onClose?: () => void;
  onToast: (msg: string) => void;
}

type PracticeStage = 'prep' | 'speaking' | 'part3' | 'summary';
type SpeakingInfoTab = 'notes' | 'phrases';

interface RecordedTake {
  slotKey: string;
  label: string;
  recording: ShadowingRecording;
}

function getRoundSlotKey(mode: SpeakingMode, roundIdx: number): string {
  return mode === 'three_rounds' ? `round-${roundIdx + 1}` : 'exam-p2';
}

function getPart3SlotKey(questionIdx: number): string {
  return `p3-${questionIdx}`;
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

interface HelpDialogProps {
  open: boolean;
  onClose: () => void;
}

function SpeakingHelpDialog({ open, onClose }: HelpDialogProps) {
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
      if (pressedOutside && isOutside(e)) dialog.close();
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
        <div style={{ paddingBottom: 'max(18px, var(--sab))' }} className="flex flex-col">
          <div className="pt-2.5 pb-1 flex justify-center sm:hidden shrink-0">
            <span
              className="w-9 h-1 rounded-full bg-slate-300 dark:bg-slate-700"
              aria-hidden="true"
            />
          </div>

          <div className="px-5 pt-2 sm:pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h2
              id={titleId}
              className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white"
            >
              Cách luyện nói
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300 transition active:scale-95"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="px-5 py-4 space-y-3.5 text-[13px] leading-relaxed text-slate-600 dark:text-slate-300">
            <div className="rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/35 border border-indigo-100 dark:border-indigo-900/60 p-3.5">
              <p className="font-bold text-indigo-800 dark:text-indigo-200 mb-0.5">
                Nói 3 lượt
              </p>
              <p>
                Nói cùng 1 đề 3 lần với thời gian ngắn dần (2:30 → 2:00 → 1:30). Lượt 1 nói đủ ý,
                lượt 2–3 nói gọn và trôi chảy hơn.
              </p>
            </div>

            <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-100 dark:border-emerald-900/60 p-3.5">
              <p className="font-bold text-emerald-800 dark:text-emerald-200 mb-0.5">
                Thi thử
              </p>
              <p>
                1 phút ghi ý, 2 phút nói liên tục, sau đó trả lời 3 câu hỏi mở rộng như khi thi
                thật.
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 p-3.5">
              <p className="font-bold text-slate-800 dark:text-slate-100 mb-0.5">
                Mẹo luyện nhanh
              </p>
              <p>
                Ghi 4–5 từ khóa trước khi bấm mic, thử chèn 2–3 cụm từ gợi ý, xong tải file ghi âm
                gửi thầy cô hoặc bạn bè nghe góp ý.
              </p>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}

export function SpeakingView({
  cards,
  accent,
  audioSource,
  onCompleteSession,
  onClose,
  onToast
}: SpeakingViewProps) {
  const [history, setHistory] = useState<SpeakingHistoryMap>(() => readSpeakingHistory());
  const [topicFilter, setTopicFilter] = useState<SpeakingTopicId | 'all'>('all');
  const [helpOpen, setHelpOpen] = useState(false);

  const [selectedCard, setSelectedCard] = useState<SpeakingCueCard | null>(null);
  const [mode, setMode] = useState<SpeakingMode>('three_rounds');
  const [stage, setStage] = useState<PracticeStage>('prep');
  const [roundIdx, setRoundIdx] = useState(0);
  const [part3Idx, setPart3Idx] = useState(0);
  const [infoTab, setInfoTab] = useState<SpeakingInfoTab>('notes');

  const [notes, setNotes] = useState('');
  const [showIdeaHints, setShowIdeaHints] = useState(false);
  const [showPart3Help, setShowPart3Help] = useState(false);
  const [usedPhrases, setUsedPhrases] = useState<Set<string>>(() => new Set());
  const [checkedItems, setCheckedItems] = useState<Set<string>>(() => new Set());

  const [prepRunning, setPrepRunning] = useState(false);
  const [prepRemainingMs, setPrepRemainingMs] = useState(EXAM_PREP_DURATION_MS);
  const prepEndAtRef = useRef<number | null>(null);
  const prepTimerRef = useRef<number | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [takes, setTakes] = useState<Record<string, RecordedTake>>({});
  const [playingSlot, setPlayingSlot] = useState<string | null>(null);
  const [feedbackBySlot, setFeedbackBySlot] = useState<Record<string, SpeakingFeedback>>({});
  const [analyzingSlot, setAnalyzingSlot] = useState<string | null>(null);
  const [feedbackNoticeBySlot, setFeedbackNoticeBySlot] = useState<Record<string, string>>({});
  const [expandedSummaryFeedback, setExpandedSummaryFeedback] = useState<string | null>(null);
  const [rewardDelta, setRewardDelta] = useState<PracticeSessionRewardDelta | null>(null);

  const recorderRef = useRef<ShadowingRecorder | null>(null);
  const takesRef = useRef<Record<string, RecordedTake>>({});
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const analyzeRunIdRef = useRef(0);
  const sessionStartMsRef = useRef<number>(Date.now());
  const recordedSessionRef = useRef<boolean>(false);
  const supported = isShadowingSupported();

  const stopPrepTimer = useCallback(() => {
    if (prepTimerRef.current !== null) {
      window.clearInterval(prepTimerRef.current);
      prepTimerRef.current = null;
    }
    prepEndAtRef.current = null;
    setPrepRunning(false);
  }, []);

  const stopPlayback = useCallback(() => {
    if (audioElRef.current) {
      try {
        audioElRef.current.pause();
        audioElRef.current.currentTime = 0;
      } catch {
        // ignore
      }
      audioElRef.current = null;
    }
    setPlayingSlot(null);
  }, []);

  const disposeActiveRecorder = useCallback(() => {
    if (recorderRef.current) {
      recorderRef.current.dispose();
      recorderRef.current = null;
    }
    setIsRecording(false);
    setElapsedMs(0);
  }, []);

  const revokeAllTakes = useCallback(() => {
    for (const take of Object.values(takesRef.current)) {
      try {
        URL.revokeObjectURL(take.recording.url);
      } catch {
        // ignore
      }
    }
    takesRef.current = {};
    setTakes({});
    analyzeRunIdRef.current += 1;
    setAnalyzingSlot(null);
    setFeedbackBySlot({});
    setFeedbackNoticeBySlot({});
    setExpandedSummaryFeedback(null);
  }, []);

  const cleanupSessionMedia = useCallback(() => {
    stopPrepTimer();
    stopPlayback();
    stopSpeaking();
    disposeActiveRecorder();
    revokeAllTakes();
  }, [disposeActiveRecorder, revokeAllTakes, stopPlayback, stopPrepTimer]);

  // Clean up all timers, TTS, playback, recorder, and blob URLs on unmount
  useEffect(() => {
    return () => {
      cleanupSessionMedia();
    };
  }, [cleanupSessionMedia]);

  const learnedCountsByTopic = useMemo(() => {
    const map: Partial<Record<SpeakingTopicId, number>> = {};
    for (const topicId of SPEAKING_TOPIC_ORDER) {
      map[topicId] = countLearnedTopicCollocations(topicId, cards);
    }
    return map;
  }, [cards]);

  const practicedCount = useMemo(
    () => SPEAKING_CUE_CARDS.filter((c) => (history[c.id]?.count ?? 0) > 0).length,
    [history]
  );

  const filteredCueCards = useMemo(
    () =>
      topicFilter === 'all'
        ? SPEAKING_CUE_CARDS
        : SPEAKING_CUE_CARDS.filter((c) => c.topicId === topicFilter),
    [topicFilter]
  );

  const targetCollocations = useMemo(
    () => (selectedCard ? resolveTargetCollocations(selectedCard, cards, 6) : []),
    [selectedCard, cards]
  );

  const currentDurationMs = useMemo(() => {
    if (stage === 'part3') return EXAM_PART3_DURATION_MS;
    if (mode === 'three_rounds') {
      return THREE_ROUNDS_CONFIG[roundIdx]?.durationMs ?? THREE_ROUNDS_CONFIG[0].durationMs;
    }
    return EXAM_PART2_DURATION_MS;
  }, [mode, roundIdx, stage]);

  const currentSlotKey = useMemo(() => {
    if (stage === 'part3') return getPart3SlotKey(part3Idx);
    return getRoundSlotKey(mode, roundIdx);
  }, [mode, part3Idx, roundIdx, stage]);

  const currentSlotLabel = useMemo(() => {
    if (stage === 'part3') return `Câu ${part3Idx + 1}`;
    if (mode === 'three_rounds') {
      return THREE_ROUNDS_CONFIG[roundIdx]?.label ?? 'Lượt 1';
    }
    return 'Phần 2';
  }, [mode, part3Idx, roundIdx, stage]);

  const currentTake = takes[currentSlotKey] ?? null;
  const currentPart3Question = selectedCard?.part3[part3Idx] ?? null;

  const storeTake = useCallback((slotKey: string, label: string, recording: ShadowingRecording) => {
    const prev = takesRef.current[slotKey];
    if (prev && prev.recording.url !== recording.url) {
      try {
        URL.revokeObjectURL(prev.recording.url);
      } catch {
        // ignore
      }
    }
    const nextTake: RecordedTake = { slotKey, label, recording };
    const nextMap = { ...takesRef.current, [slotKey]: nextTake };
    takesRef.current = nextMap;
    setTakes(nextMap);
    setFeedbackBySlot((prev) => {
      if (!(slotKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[slotKey];
      return copy;
    });
    setFeedbackNoticeBySlot((prev) => {
      if (!(slotKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[slotKey];
      return copy;
    });
  }, []);

  const openCueCard = useCallback(
    (card: SpeakingCueCard) => {
      cleanupSessionMedia();
      setSelectedCard(card);
      setStage('prep');
      setRoundIdx(0);
      setPart3Idx(0);
      setInfoTab('notes');
      setNotes('');
      setShowIdeaHints(false);
      setShowPart3Help(false);
      setUsedPhrases(new Set());
      setCheckedItems(new Set());
      setPrepRemainingMs(EXAM_PREP_DURATION_MS);
      setRewardDelta(null);
      sessionStartMsRef.current = Date.now();
      recordedSessionRef.current = false;
    },
    [cleanupSessionMedia]
  );

  const handleBackToLobby = useCallback(() => {
    cleanupSessionMedia();
    setSelectedCard(null);
  }, [cleanupSessionMedia]);

  const handleSwitchMode = useCallback(
    (nextMode: SpeakingMode) => {
      if (nextMode === mode) return;
      cleanupSessionMedia();
      setMode(nextMode);
      setStage('prep');
      setRoundIdx(0);
      setPart3Idx(0);
      setInfoTab('notes');
      setShowPart3Help(false);
      setPrepRemainingMs(EXAM_PREP_DURATION_MS);
    },
    [cleanupSessionMedia, mode]
  );

  const handleRandomCard = useCallback(() => {
    const picked = pickRandomCueCard(SPEAKING_CUE_CARDS, history, topicFilter, selectedCard?.id);
    if (picked) {
      openCueCard(picked);
    }
  }, [history, openCueCard, selectedCard?.id, topicFilter]);

  const handleTogglePrepTimer = useCallback(() => {
    if (prepRunning) {
      stopPrepTimer();
      return;
    }
    const startMs = prepRemainingMs > 0 ? prepRemainingMs : EXAM_PREP_DURATION_MS;
    if (prepRemainingMs <= 0) setPrepRemainingMs(EXAM_PREP_DURATION_MS);
    prepEndAtRef.current = Date.now() + startMs;
    setPrepRunning(true);
    prepTimerRef.current = window.setInterval(() => {
      if (prepEndAtRef.current === null) return;
      const remain = prepEndAtRef.current - Date.now();
      if (remain <= 0) {
        setPrepRemainingMs(0);
        stopPrepTimer();
        onToast('Hết 1 phút chuẩn bị, bấm Bắt đầu nói nhé!');
      } else {
        setPrepRemainingMs(remain);
      }
    }, 200);
  }, [onToast, prepRemainingMs, prepRunning, stopPrepTimer]);

  const handleResetPrepTimer = useCallback(() => {
    stopPrepTimer();
    setPrepRemainingMs(EXAM_PREP_DURATION_MS);
  }, [stopPrepTimer]);

  const handleSpeakPrompt = useCallback(
    async (text: string, audioKey?: string) => {
      stopPlayback();
      await speakText(text, {
        accent,
        rate: 0.95,
        audioSource,
        audioScope: 'speaking',
        audioKey,
        onUnsupported: onToast
      });
    },
    [accent, audioSource, onToast, stopPlayback]
  );

  // Quietly prefetch active Part 2 prompt and Part 3 question audio
  useEffect(() => {
    if (audioSource === 'offline_only' || !selectedCard) return;
    if (stage === 'prep' || stage === 'speaking') {
      void prefetchPronunciation(
        buildSpeakingPart2SpokenText(selectedCard.prompt, selectedCard.bullets),
        {
          accent,
          audioSource,
          audioScope: 'speaking',
          audioKey: buildSpeakingPart2AudioKey(selectedCard.id)
        }
      );
    } else if (stage === 'part3' && currentPart3Question) {
      void prefetchPronunciation(currentPart3Question.questionEn, {
        accent,
        audioSource,
        audioScope: 'speaking',
        audioKey: buildSpeakingPart3AudioKey(currentPart3Question.id)
      });
    }
  }, [accent, audioSource, currentPart3Question, selectedCard, stage]);

  const startRecordingForSlot = useCallback(
    async (slotKey: string, label: string, maxDurationMs: number) => {
      if (!supported) {
        onToast('Trình duyệt hiện tại không hỗ trợ ghi âm.');
        return false;
      }
      stopPrepTimer();
      stopPlayback();
      stopSpeaking();
      disposeActiveRecorder();

      const recorder = createShadowingRecorder({
        maxDurationMs,
        onElapsedMs: (ms) => setElapsedMs(ms),
        onAutoStop: (rec) => {
          recorderRef.current = null;
          setIsRecording(false);
          setElapsedMs(0);
          storeTake(slotKey, label, rec);
          onToast('Đã hết giờ, đã tự động lưu bản ghi!');
        },
        onError: (msg) => {
          recorderRef.current = null;
          setIsRecording(false);
          setElapsedMs(0);
          onToast(msg);
        }
      });

      recorderRef.current = recorder;
      const ok = await recorder.start();
      if (!ok) {
        recorderRef.current = null;
        return false;
      }
      setIsRecording(true);
      setElapsedMs(0);
      return true;
    },
    [disposeActiveRecorder, onToast, stopPlayback, stopPrepTimer, storeTake, supported]
  );

  const handleStopRecording = useCallback(async () => {
    if (!recorderRef.current) return;
    const active = recorderRef.current;
    recorderRef.current = null;
    const rec = await active.stop();
    setIsRecording(false);
    setElapsedMs(0);
    if (rec) {
      storeTake(currentSlotKey, currentSlotLabel, rec);
    }
  }, [currentSlotKey, currentSlotLabel, storeTake]);

  const handleStartFromPrep = useCallback(async () => {
    stopPrepTimer();
    const initialSlot = getRoundSlotKey(mode, 0);
    const initialLabel = mode === 'three_rounds' ? THREE_ROUNDS_CONFIG[0].label : 'Phần 2';
    const initialDuration =
      mode === 'three_rounds' ? THREE_ROUNDS_CONFIG[0].durationMs : EXAM_PART2_DURATION_MS;

    setRoundIdx(0);
    setStage('speaking');
    await startRecordingForSlot(initialSlot, initialLabel, initialDuration);
  }, [mode, startRecordingForSlot, stopPrepTimer]);

  const handleTogglePlayTake = useCallback(
    (take: RecordedTake) => {
      stopSpeaking();
      if (playingSlot === take.slotKey) {
        stopPlayback();
        return;
      }
      stopPlayback();
      const audio = new Audio(take.recording.url);
      audioElRef.current = audio;
      setPlayingSlot(take.slotKey);
      audio.onended = () => {
        if (audioElRef.current === audio) {
          audioElRef.current = null;
          setPlayingSlot(null);
        }
      };
      audio.onerror = () => {
        if (audioElRef.current === audio) {
          audioElRef.current = null;
          setPlayingSlot(null);
        }
        onToast('Không phát được bản ghi này.');
      };
      void audio.play().catch(() => {
        if (audioElRef.current === audio) {
          audioElRef.current = null;
          setPlayingSlot(null);
        }
        onToast('Không phát được bản ghi này.');
      });
    },
    [onToast, playingSlot, stopPlayback]
  );

  const handleDownloadTake = useCallback(
    (take: RecordedTake) => {
      if (!selectedCard) return;
      const filename = buildRecordingFilename(selectedCard.id, take.label, take.recording.mimeType);
      const link = document.createElement('a');
      link.href = take.recording.url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      onToast(`Đã tải ${filename}`);
    },
    [onToast, selectedCard]
  );

  const handleAnalyzeTake = useCallback(
    async (
      take: RecordedTake,
      part: 'part2' | 'part3',
      promptText: string,
      bullets: readonly string[] = []
    ) => {
      if (analyzingSlot) return;
      stopPlayback();
      stopSpeaking();

      const runId = analyzeRunIdRef.current + 1;
      analyzeRunIdRef.current = runId;
      setAnalyzingSlot(take.slotKey);
      setFeedbackNoticeBySlot((prev) => {
        if (!(take.slotKey in prev)) return prev;
        const copy = { ...prev };
        delete copy[take.slotKey];
        return copy;
      });

      try {
        const result = await requestSpeakingFeedback({
          blob: take.recording.blob,
          mimeType: take.recording.mimeType,
          durationMs: take.recording.durationMs,
          part,
          prompt: promptText,
          bullets,
          targetCollocations: targetCollocations.map((c) => c.text),
          accent
        });
        if (analyzeRunIdRef.current !== runId) return;

        setFeedbackBySlot((prev) => ({ ...prev, [take.slotKey]: result }));
        setExpandedSummaryFeedback(take.slotKey);

        if (result.detectedCollocations.length > 0) {
          let addedCount = 0;
          setUsedPhrases((prev) => {
            const next = new Set(prev);
            for (const phrase of result.detectedCollocations) {
              if (!next.has(phrase)) {
                next.add(phrase);
                addedCount += 1;
              }
            }
            return next;
          });
          if (addedCount > 0) {
            onToast(`AI đã tự tick ${addedCount} cụm mục tiêu bạn nói được!`);
          }
        }
      } catch (err) {
        if (analyzeRunIdRef.current !== runId) return;
        const msg =
          err instanceof SpeakingFeedbackError
            ? err.message
            : 'Chưa phân tích được bài nói lúc này. Bạn thử lại nhé.';
        setFeedbackNoticeBySlot((prev) => ({ ...prev, [take.slotKey]: msg }));
        onToast(msg);
      } finally {
        if (analyzeRunIdRef.current === runId) {
          setAnalyzingSlot(null);
        }
      }
    },
    [accent, analyzingSlot, onToast, stopPlayback, targetCollocations]
  );

  const handleTogglePhrase = useCallback((phrase: string) => {
    setUsedPhrases((prev) => {
      const next = new Set(prev);
      if (next.has(phrase)) next.delete(phrase);
      else next.add(phrase);
      return next;
    });
  }, []);

  const handleToggleCheck = useCallback((id: string) => {
    setCheckedItems((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleAdvanceAfterSpeaking = useCallback(() => {
    stopPlayback();
    stopSpeaking();
    disposeActiveRecorder();
    if (mode === 'three_rounds') {
      if (roundIdx + 1 < THREE_ROUNDS_CONFIG.length) {
        setRoundIdx((prev) => prev + 1);
      } else {
        setStage('summary');
      }
    } else {
      setPart3Idx(0);
      setShowPart3Help(false);
      setStage('part3');
    }
  }, [disposeActiveRecorder, mode, roundIdx, stopPlayback]);

  const handleAdvancePart3 = useCallback(() => {
    stopPlayback();
    stopSpeaking();
    disposeActiveRecorder();
    if (selectedCard && part3Idx + 1 < selectedCard.part3.length) {
      setPart3Idx((prev) => prev + 1);
      setShowPart3Help(false);
    } else {
      setStage('summary');
    }
  }, [disposeActiveRecorder, part3Idx, selectedCard, stopPlayback]);

  const summaryTakes = useMemo(() => {
    const order =
      mode === 'three_rounds'
        ? THREE_ROUNDS_CONFIG.map((_, idx) => getRoundSlotKey('three_rounds', idx))
        : ['exam-p2', 'p3-0', 'p3-1', 'p3-2'];
    return order.map((key) => takes[key]).filter((item): item is RecordedTake => Boolean(item));
  }, [mode, takes]);

  const recordSpeakingIfNeeded = useCallback(async () => {
    if (!selectedCard || recordedSessionRef.current) return;
    recordedSessionRef.current = true;
    const totalRecordedSec = Math.round(
      summaryTakes.reduce((sum, t) => sum + t.recording.durationMs, 0) / 1000
    );
    const elapsedSec = Math.max(0, Math.round((Date.now() - sessionStartMsRef.current) / 1000));
    const durationSec = Math.max(totalRecordedSec, elapsedSec);
    const delta = await onCompleteSession?.({
      totalItems: Math.max(1, summaryTakes.length),
      correctItems: summaryTakes.length,
      durationSec,
      takesCount: summaryTakes.length
    });
    if (delta) setRewardDelta(delta);
  }, [onCompleteSession, selectedCard, summaryTakes]);

  useEffect(() => {
    if (stage === 'summary' && selectedCard) {
      void recordSpeakingIfNeeded();
    }
  }, [recordSpeakingIfNeeded, selectedCard, stage]);

  const handleCompleteSession = useCallback(async () => {
    if (!selectedCard) return;
    const nextHistory = recordSpeakingCompletion(selectedCard.id, mode);
    setHistory(nextHistory);
    await recordSpeakingIfNeeded();
    onToast('Đã lưu buổi luyện nói hôm nay!');
    cleanupSessionMedia();
    setSelectedCard(null);
  }, [cleanupSessionMedia, mode, onToast, recordSpeakingIfNeeded, selectedCard]);

  const remainingMs = Math.max(0, currentDurationMs - elapsedMs);
  const progressPct = Math.min(100, (elapsedMs / currentDurationMs) * 100);
  const isNearEnd = isRecording && remainingMs <= 15_000;

  // ==================== VIEW 1: LOBBY ====================
  if (!selectedCard) {
    return (
      <main className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-900">
        {/* Compact 1-line Header */}
        <div
          style={{ paddingTop: 'max(12px, var(--sat))' }}
          className="px-4 pb-2 flex items-center justify-between gap-2 shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            {onClose && (
              <button
                type="button"
                onClick={() => {
                  cleanupSessionMedia();
                  onClose();
                }}
                aria-label="Quay lại Luyện thi"
                className="w-9 h-9 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 transition active:scale-95"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            <h2 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
              Nói
            </h2>
            {practicedCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold tabular-nums shrink-0">
                {practicedCount}/{SPEAKING_CUE_CARDS.length}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleRandomCard}
              className="inline-flex items-center gap-1.5 px-3 h-9 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm shadow-indigo-500/20 transition active:scale-95"
            >
              <Dices className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Ngẫu nhiên</span>
            </button>
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              aria-label="Cách luyện nói"
              title="Cách luyện nói"
              className="w-9 h-9 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 flex items-center justify-center transition active:scale-95"
            >
              <HelpCircle className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Horizontal Topic Filter Pills */}
        <div className="px-4 pb-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick={() => setTopicFilter('all')}
            className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition active:scale-95 ${
              topicFilter === 'all'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
            }`}
          >
            Tất cả
          </button>
          {SPEAKING_TOPIC_ORDER.map((topicId) => {
            const meta = SPEAKING_TOPIC_META[topicId];
            const active = topicFilter === topicId;
            return (
              <button
                key={topicId}
                type="button"
                onClick={() => setTopicFilter(topicId)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition active:scale-95 inline-flex items-center gap-1 ${
                  active
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                <span aria-hidden="true">{meta.icon}</span>
                <span>{meta.labelVi}</span>
              </button>
            );
          })}
        </div>

        {/* Cue Card List */}
        <div
          style={{ paddingBottom: 'max(24px, var(--sab))' }}
          className="flex-1 overflow-y-auto px-4 space-y-2.5 no-scrollbar"
        >
          {filteredCueCards.map((card) => {
            const topic = SPEAKING_TOPIC_META[card.topicId];
            const practiced = history[card.id]?.count ?? 0;
            const learnedCount = learnedCountsByTopic[card.topicId] ?? 0;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => openCueCard(card)}
                className="w-full text-left rounded-2xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 hover:border-indigo-300 dark:hover:border-indigo-600 p-3.5 shadow-xs transition active:scale-[0.99]"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[14px] font-bold text-slate-900 dark:text-white leading-snug">
                    {card.titleEn}
                  </p>
                  {practiced > 0 ? (
                    <span className="shrink-0 inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold tabular-nums">
                      <Check className="w-3 h-3" aria-hidden="true" />
                      {practiced} lần
                    </span>
                  ) : (
                    <ChevronRight
                      className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  )}
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{card.titleVi}</p>

                <div className="flex items-center gap-2 mt-2.5 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 text-[11px] font-semibold">
                    <span aria-hidden="true">{topic.icon}</span>
                    {topic.labelVi}
                  </span>
                  {learnedCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold tabular-nums">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                      {learnedCount} cụm đã học
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <SpeakingHelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
      </main>
    );
  }

  // ==================== VIEW 2: PRACTICE ROOM ====================
  const nextSpeakingButtonLabel = (() => {
    if (mode === 'three_rounds') {
      const next = THREE_ROUNDS_CONFIG[roundIdx + 1];
      if (next) return `Sang ${next.label} (${next.durationLabel})`;
      return 'Xem tổng kết';
    }
    return 'Sang Phần 3';
  })();

  const nextPart3ButtonLabel =
    part3Idx + 1 < selectedCard.part3.length ? 'Câu tiếp' : 'Xem tổng kết';

  return (
    <main className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-900">
      {/* Sticky 1-line Top Bar */}
      <div
        style={{ paddingTop: 'max(10px, var(--sat))' }}
        className="px-3.5 pb-2 border-b border-slate-200/70 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md flex items-center justify-between gap-2 shrink-0"
      >
        <button
          type="button"
          onClick={handleBackToLobby}
          aria-label="Quay lại danh sách đề"
          className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition active:scale-95 shrink-0"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </button>

        <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 min-w-0">
          <button
            type="button"
            onClick={() => handleSwitchMode('three_rounds')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
              mode === 'three_rounds'
                ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            Nói 3 lượt
          </button>
          <button
            type="button"
            onClick={() => handleSwitchMode('exam')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
              mode === 'exam'
                ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            Thi thử
          </button>
        </div>

        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          aria-label="Cách luyện nói"
          title="Cách luyện nói"
          className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 flex items-center justify-center transition active:scale-95 shrink-0"
        >
          <HelpCircle className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* STAGE A: PREP */}
      {stage === 'prep' && (
        <>
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 no-scrollbar">
            {/* Cue Card Box */}
            <div className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 p-4 shadow-xs space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <p className="text-[15px] font-bold text-slate-900 dark:text-white leading-snug">
                  {selectedCard.prompt}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    void handleSpeakPrompt(
                      buildSpeakingPart2SpokenText(selectedCard.prompt, selectedCard.bullets),
                      buildSpeakingPart2AudioKey(selectedCard.id)
                    )
                  }
                  aria-label="Nghe đọc đề"
                  title="Nghe đọc đề"
                  className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0 transition active:scale-95"
                >
                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <ul className="space-y-1.5 text-[13px] text-slate-700 dark:text-slate-200 pl-4 list-disc">
                {selectedCard.bullets.map((bullet, idx) => (
                  <li key={idx} className="leading-snug">
                    {bullet}
                  </li>
                ))}
              </ul>

              <button
                type="button"
                onClick={() => setShowIdeaHints((prev) => !prev)}
                className="w-full pt-2 border-t border-slate-100 dark:border-slate-700/70 flex items-center justify-between text-xs font-bold text-amber-700 dark:text-amber-300"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
                  Bí ý? Xem gợi ý
                </span>
                {showIdeaHints ? (
                  <ChevronUp className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4" aria-hidden="true" />
                )}
              </button>

              {showIdeaHints && (
                <ul className="space-y-1.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/60 p-3 text-xs text-amber-900 dark:text-amber-100 leading-relaxed">
                  {selectedCard.ideaHintsVi.map((hint, idx) => (
                    <li key={idx}>• {hint}</li>
                  ))}
                </ul>
              )}
            </div>

            {/* Suggested Phrases Strip */}
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-slate-600 dark:text-slate-300 px-0.5">
                Gợi ý cụm từ
              </p>
              <div className="flex flex-wrap gap-1.5">
                {targetCollocations.map((item) => (
                  <span
                    key={item.text}
                    title={item.meaningVi ?? undefined}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                      item.source === 'learned'
                        ? 'bg-emerald-50 dark:bg-emerald-950/45 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {item.source === 'learned' && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                        aria-label="Đã học"
                      />
                    )}
                    <span>{item.text}</span>
                  </span>
                ))}
              </div>
            </div>

            {/* Quick Notes */}
            <div className="space-y-1.5">
              <label
                htmlFor="speaking-notes"
                className="block text-xs font-bold text-slate-600 dark:text-slate-300 px-0.5"
              >
                Ghi chú nhanh
              </label>
              <textarea
                id="speaking-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ghi 4–5 từ khóa để nhìn khi nói..."
                className="w-full rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 px-3.5 py-2.5 text-[13px] text-slate-900 dark:text-white placeholder:text-slate-400 resize-none"
              />
            </div>
          </div>

          {/* Bottom Action Dock */}
          <div
            style={{ paddingBottom: 'max(12px, var(--sab))' }}
            className="px-4 pt-3 border-t border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 flex items-center gap-2.5 shrink-0"
          >
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleTogglePrepTimer}
                className={`inline-flex items-center gap-1.5 px-3 h-11 rounded-xl border text-xs font-bold tabular-nums transition active:scale-95 ${
                  prepRunning
                    ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {prepRunning
                    ? formatCountdown(prepRemainingMs)
                    : prepRemainingMs < EXAM_PREP_DURATION_MS && prepRemainingMs > 0
                      ? formatCountdown(prepRemainingMs)
                      : '1:00 chuẩn bị'}
                </span>
              </button>
              {prepRemainingMs < EXAM_PREP_DURATION_MS && (
                <button
                  type="button"
                  onClick={handleResetPrepTimer}
                  aria-label="Đặt lại đồng hồ chuẩn bị"
                  className="w-9 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center transition active:scale-95"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleStartFromPrep()}
              className="flex-1 h-11 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow-sm shadow-indigo-500/25 inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
            >
              <Mic className="w-4 h-4" aria-hidden="true" />
              <span>Bắt đầu nói</span>
            </button>
          </div>
        </>
      )}

      {/* STAGE B: SPEAKING (Part 2 / 3 rounds) */}
      {stage === 'speaking' && (
        <div className="flex-1 flex flex-col min-h-0 px-4 py-3 gap-3 overflow-y-auto no-scrollbar">
          {/* Compact 1-line Step Indicator */}
          {mode === 'three_rounds' ? (
            <div className="flex items-center justify-between gap-1.5 text-[11px] font-bold shrink-0">
              {THREE_ROUNDS_CONFIG.map((cfg, idx) => {
                const done = Boolean(takes[getRoundSlotKey('three_rounds', idx)]);
                const active = idx === roundIdx;
                return (
                  <div
                    key={cfg.round}
                    className={`flex-1 py-1.5 px-2 rounded-xl text-center tabular-nums border transition ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : done
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : 'bg-white dark:bg-slate-800 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {cfg.label} ({cfg.durationLabel})
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-[11px] font-bold shrink-0">
              <div className="flex-1 py-1.5 px-2 rounded-xl text-center bg-indigo-600 text-white border border-indigo-600">
                Phần 2 (2:00)
              </div>
              <div className="flex-1 py-1.5 px-2 rounded-xl text-center bg-white dark:bg-slate-800 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700">
                Phần 3 (3 câu)
              </div>
            </div>
          )}

          {/* Top Half: Quick 2-tab glance panel */}
          <div className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 p-3.5 shadow-xs space-y-2.5 flex-1 min-h-[160px] flex flex-col">
            <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-900/70 self-start shrink-0">
              <button
                type="button"
                onClick={() => setInfoTab('notes')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                  infoTab === 'notes'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Đề & Ghi chú
              </button>
              <button
                type="button"
                onClick={() => setInfoTab('phrases')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                  infoTab === 'phrases'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Cụm từ ({usedPhrases.size}/{targetCollocations.length})
              </button>
            </div>

            {infoTab === 'notes' ? (
              <div className="space-y-2 overflow-y-auto no-scrollbar">
                <p className="text-[13px] font-bold text-slate-900 dark:text-white leading-snug">
                  {selectedCard.prompt}
                </p>
                <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300 pl-4 list-disc">
                  {selectedCard.bullets.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
                {notes.trim() ? (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/70 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                    {notes}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      disposeActiveRecorder();
                      stopPlayback();
                      setStage('prep');
                    }}
                    className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 underline underline-offset-2"
                  >
                    Thêm ghi chú từ khóa
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2 overflow-y-auto no-scrollbar">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Chạm để đánh dấu cụm bạn đã dùng được.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {targetCollocations.map((item) => {
                    const marked = usedPhrases.has(item.text);
                    return (
                      <button
                        key={item.text}
                        type="button"
                        onClick={() => handleTogglePhrase(item.text)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-semibold border transition active:scale-95 ${
                          marked
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : item.source === 'learned'
                              ? 'bg-emerald-50 dark:bg-emerald-950/45 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                              : 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {marked ? (
                          <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                        ) : (
                          item.source === 'learned' && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                              aria-hidden="true"
                            />
                          )
                        )}
                        <span>{item.text}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Half: Recorder Panel */}
          <div className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 p-4 shadow-xs space-y-3 shrink-0">
            <div className="flex items-baseline justify-between gap-2">
              <span
                className={`text-2xl font-extrabold tabular-nums tracking-tight ${
                  isNearEnd
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {formatRecordingDuration(
                  isRecording ? elapsedMs : (currentTake?.recording.durationMs ?? 0)
                )}
              </span>
              <span className="text-xs font-bold text-slate-400 dark:text-slate-500 tabular-nums">
                / {formatRecordingDuration(currentDurationMs)}
              </span>
            </div>

            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden">
              <div
                style={{
                  width: `${
                    isRecording
                      ? progressPct
                      : currentTake
                        ? Math.min(100, (currentTake.recording.durationMs / currentDurationMs) * 100)
                        : 0
                  }%`
                }}
                className={`h-full rounded-full transition-all duration-150 ${
                  isNearEnd ? 'bg-amber-500' : 'bg-indigo-600'
                }`}
              />
            </div>

            {isRecording ? (
              <button
                type="button"
                onClick={() => void handleStopRecording()}
                className="w-full h-12 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition active:scale-[0.98]"
              >
                <Square className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>Dừng</span>
              </button>
            ) : currentTake ? (
              <div className="space-y-2.5">
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleTogglePlayTake(currentTake)}
                    className="h-10 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition active:scale-95"
                  >
                    {playingSlot === currentTake.slotKey ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        <span>Dừng</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        <span>Nghe lại</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadTake(currentTake)}
                    className="h-10 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition active:scale-95"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Tải về</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void startRecordingForSlot(
                        currentSlotKey,
                        currentSlotLabel,
                        currentDurationMs
                      )
                    }
                    className="h-10 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition active:scale-95"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Nói lại</span>
                  </button>
                </div>

                {/* Inline tap-to-mark phrases after stopping */}
                <div className="space-y-1.5 pt-1">
                  <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    Đánh dấu cụm đã dùng ({usedPhrases.size}/{targetCollocations.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {targetCollocations.map((item) => {
                      const marked = usedPhrases.has(item.text);
                      return (
                        <button
                          key={item.text}
                          type="button"
                          onClick={() => handleTogglePhrase(item.text)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold border transition active:scale-95 ${
                            marked
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {marked && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                          <span>{item.text}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={Boolean(analyzingSlot)}
                  onClick={() =>
                    void handleAnalyzeTake(
                      currentTake,
                      'part2',
                      selectedCard.prompt,
                      selectedCard.bullets
                    )
                  }
                  className="w-full h-10 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-700 hover:to-sky-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-2xs transition active:scale-[0.98] disabled:opacity-60"
                >
                  {analyzingSlot === currentTake.slotKey ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>AI đang nghe và chấm bài nói...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {feedbackBySlot[currentTake.slotKey]
                          ? 'Chấm lại bằng AI'
                          : 'Chấm bài nói bằng AI'}
                      </span>
                    </>
                  )}
                </button>

                {feedbackNoticeBySlot[currentTake.slotKey] &&
                  !feedbackBySlot[currentTake.slotKey] && (
                    <p className="rounded-xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 px-3 py-2 text-[11px] font-medium text-amber-800 dark:text-amber-200 leading-snug">
                      {feedbackNoticeBySlot[currentTake.slotKey]}
                    </p>
                  )}

                {feedbackBySlot[currentTake.slotKey] && (
                  <SpeakingFeedbackCard feedback={feedbackBySlot[currentTake.slotKey]} compact />
                )}

                <button
                  type="button"
                  onClick={handleAdvanceAfterSpeaking}
                  className="w-full h-11 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
                >
                  <span>{nextSpeakingButtonLabel}</span>
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() =>
                    void startRecordingForSlot(currentSlotKey, currentSlotLabel, currentDurationMs)
                  }
                  className="w-full h-12 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition active:scale-[0.98]"
                >
                  <Mic className="w-4 h-4" aria-hidden="true" />
                  <span>Bắt đầu ghi âm ({currentSlotLabel})</span>
                </button>
                <button
                  type="button"
                  onClick={handleAdvanceAfterSpeaking}
                  className="w-full py-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  Bỏ qua bước này
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STAGE B2: PART 3 (Exam mode only) */}
      {stage === 'part3' && currentPart3Question && (
        <div className="flex-1 flex flex-col min-h-0 px-4 py-3 gap-3 overflow-y-auto no-scrollbar">
          <div className="flex items-center justify-between gap-2 text-xs font-bold shrink-0">
            <span className="px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
              Phần 3 · Câu {part3Idx + 1}/{selectedCard.part3.length}
            </span>
            <button
              type="button"
              onClick={() => setStage('summary')}
              className="text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300"
            >
              Xem tổng kết
            </button>
          </div>

          <div className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 p-4 shadow-xs space-y-3">
            <p className="text-[16px] font-bold text-slate-900 dark:text-white leading-snug">
              {currentPart3Question.questionEn}
            </p>

            <button
              type="button"
              onClick={() =>
                void handleSpeakPrompt(
                  currentPart3Question.questionEn,
                  buildSpeakingPart3AudioKey(currentPart3Question.id)
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold transition active:scale-95"
            >
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Nghe câu hỏi</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPart3Help((prev) => !prev)}
              className="w-full pt-2 border-t border-slate-100 dark:border-slate-700/70 flex items-center justify-between text-xs font-bold text-amber-700 dark:text-amber-300"
            >
              <span>Xem dịch & khung gợi ý</span>
              {showPart3Help ? (
                <ChevronUp className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            {showPart3Help && (
              <div className="space-y-2 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/60 p-3 text-xs text-slate-700 dark:text-slate-200">
                <p>
                  <span className="font-bold">Dịch:</span> {currentPart3Question.questionVi}
                </p>
                <p>
                  <span className="font-bold">Gợi ý mở đầu:</span>{' '}
                  <span className="italic">{currentPart3Question.frameEn}</span>
                </p>
                <p>
                  <span className="font-bold">Ý nhanh:</span> {currentPart3Question.keyIdeaVi}
                </p>
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 p-4 shadow-xs space-y-3 shrink-0 mt-auto">
            <div className="flex items-baseline justify-between gap-2">
              <span
                className={`text-2xl font-extrabold tabular-nums tracking-tight ${
                  isNearEnd
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {formatRecordingDuration(
                  isRecording ? elapsedMs : (currentTake?.recording.durationMs ?? 0)
                )}
              </span>
              <span className="text-xs font-bold text-slate-400 dark:text-slate-500 tabular-nums">
                / {formatRecordingDuration(EXAM_PART3_DURATION_MS)}
              </span>
            </div>

            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden">
              <div
                style={{
                  width: `${
                    isRecording
                      ? progressPct
                      : currentTake
                        ? Math.min(
                            100,
                            (currentTake.recording.durationMs / EXAM_PART3_DURATION_MS) * 100
                          )
                        : 0
                  }%`
                }}
                className={`h-full rounded-full transition-all duration-150 ${
                  isNearEnd ? 'bg-amber-500' : 'bg-indigo-600'
                }`}
              />
            </div>

            {isRecording ? (
              <button
                type="button"
                onClick={() => void handleStopRecording()}
                className="w-full h-12 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 transition active:scale-[0.98]"
              >
                <Square className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>Dừng</span>
              </button>
            ) : currentTake ? (
              <div className="space-y-2.5">
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleTogglePlayTake(currentTake)}
                    className="h-10 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition active:scale-95"
                  >
                    {playingSlot === currentTake.slotKey ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        <span>Dừng</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        <span>Nghe lại</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadTake(currentTake)}
                    className="h-10 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition active:scale-95"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Tải về</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void startRecordingForSlot(
                        currentSlotKey,
                        currentSlotLabel,
                        EXAM_PART3_DURATION_MS
                      )
                    }
                    className="h-10 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition active:scale-95"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Nói lại</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={Boolean(analyzingSlot)}
                  onClick={() =>
                    void handleAnalyzeTake(
                      currentTake,
                      'part3',
                      currentPart3Question.questionEn
                    )
                  }
                  className="w-full h-10 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-700 hover:to-sky-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-2xs transition active:scale-[0.98] disabled:opacity-60"
                >
                  {analyzingSlot === currentTake.slotKey ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>AI đang nghe và chấm câu trả lời...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {feedbackBySlot[currentTake.slotKey]
                          ? 'Chấm lại bằng AI'
                          : 'Chấm câu trả lời bằng AI'}
                      </span>
                    </>
                  )}
                </button>

                {feedbackNoticeBySlot[currentTake.slotKey] &&
                  !feedbackBySlot[currentTake.slotKey] && (
                    <p className="rounded-xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 px-3 py-2 text-[11px] font-medium text-amber-800 dark:text-amber-200 leading-snug">
                      {feedbackNoticeBySlot[currentTake.slotKey]}
                    </p>
                  )}

                {feedbackBySlot[currentTake.slotKey] && (
                  <SpeakingFeedbackCard feedback={feedbackBySlot[currentTake.slotKey]} compact />
                )}

                <button
                  type="button"
                  onClick={handleAdvancePart3}
                  className="w-full h-11 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
                >
                  <span>{nextPart3ButtonLabel}</span>
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() =>
                    void startRecordingForSlot(
                      currentSlotKey,
                      currentSlotLabel,
                      EXAM_PART3_DURATION_MS
                    )
                  }
                  className="w-full h-12 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 transition active:scale-[0.98]"
                >
                  <Mic className="w-4 h-4" aria-hidden="true" />
                  <span>Bắt đầu trả lời (1:00)</span>
                </button>
                <button
                  type="button"
                  onClick={handleAdvancePart3}
                  className="w-full py-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  Bỏ qua câu này
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STAGE C: SUMMARY */}
      {stage === 'summary' && (
        <>
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 no-scrollbar">
            <PracticeRewardBanner delta={rewardDelta} />
            <div className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 p-4 shadow-xs space-y-2">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                Tổng kết buổi nói
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">{selectedCard.titleVi}</p>

              {summaryTakes.length > 0 ? (
                <div className="space-y-2 pt-2">
                  {summaryTakes.map((take) => {
                    const isPlaying = playingSlot === take.slotKey;
                    const takeFeedback = feedbackBySlot[take.slotKey];
                    const isPart3Take = take.slotKey.startsWith('p3-');
                    const part3Index = isPart3Take ? Number(take.slotKey.replace('p3-', '')) : -1;
                    const takePrompt = isPart3Take
                      ? (selectedCard.part3[part3Index]?.questionEn ?? selectedCard.prompt)
                      : selectedCard.prompt;
                    const isExpanded = expandedSummaryFeedback === take.slotKey;
                    return (
                      <div key={take.slotKey} className="space-y-2">
                        <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/70 px-3 py-2.5">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="text-xs font-bold text-slate-900 dark:text-white">
                                {take.label}
                              </p>
                              {takeFeedback && (
                                <span className="px-1.5 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-extrabold tabular-nums">
                                  Band {takeFeedback.estimatedBand.toFixed(1)}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              {formatRecordingDuration(take.recording.durationMs)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {takeFeedback ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedSummaryFeedback(isExpanded ? null : take.slotKey)
                                }
                                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-xs font-bold text-indigo-700 dark:text-indigo-300 transition active:scale-95"
                              >
                                <Sparkles className="w-3 h-3" aria-hidden="true" />
                                <span>{isExpanded ? 'Ẩn' : 'Xem'}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={Boolean(analyzingSlot)}
                                onClick={() =>
                                  void handleAnalyzeTake(
                                    take,
                                    isPart3Take ? 'part3' : 'part2',
                                    takePrompt,
                                    isPart3Take ? [] : selectedCard.bullets
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition active:scale-95 disabled:opacity-60"
                              >
                                {analyzingSlot === take.slotKey ? (
                                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                                )}
                                <span>Chấm AI</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleTogglePlayTake(take)}
                              aria-label={isPlaying ? `Dừng ${take.label}` : `Nghe ${take.label}`}
                              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition active:scale-95"
                            >
                              {isPlaying ? (
                                <>
                                  <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                                  <span>Dừng</span>
                                </>
                              ) : (
                                <>
                                  <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                                  <span>Nghe</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadTake(take)}
                              aria-label={`Tải ${take.label}`}
                              title={`Tải ${take.label}`}
                              className="w-8 h-8 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center transition active:scale-95"
                            >
                              <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                        {takeFeedback && isExpanded && (
                          <SpeakingFeedbackCard feedback={takeFeedback} compact />
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400 pt-2">
                  Chưa có bản ghi âm nào trong phiên này.
                </p>
              )}
            </div>

            {usedPhrases.size > 0 && (
              <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/60 p-3.5 space-y-2">
                <p className="text-xs font-bold text-emerald-800 dark:text-emerald-200">
                  Cụm từ đã dùng ({usedPhrases.size}/{targetCollocations.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {Array.from(usedPhrases).map((phrase) => (
                    <span
                      key={phrase}
                      className="px-2.5 py-1 rounded-full bg-white dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold"
                    >
                      {phrase}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 p-4 shadow-xs space-y-2.5">
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Tự chấm nhanh
              </p>
              <div className="space-y-2">
                {SPEAKING_SELF_CHECK_ITEMS.map((item) => {
                  const checked = checkedItems.has(item.id);
                  return (
                    <label
                      key={item.id}
                      className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-[13px] cursor-pointer transition ${
                        checked
                          ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-100 font-semibold'
                          : 'bg-slate-50/70 dark:bg-slate-900/40 border-slate-200/70 dark:border-slate-700/70 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleCheck(item.id)}
                        className="w-4 h-4 rounded accent-indigo-600 shrink-0"
                      />
                      <span>{item.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          <div
            style={{ paddingBottom: 'max(12px, var(--sab))' }}
            className="px-4 pt-3 border-t border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 flex items-center gap-2.5 shrink-0"
          >
            <button
              type="button"
              onClick={handleRandomCard}
              className="h-11 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition active:scale-95 shrink-0"
            >
              Đổi đề khác
            </button>
            <button
              type="button"
              onClick={() => void handleCompleteSession()}
              className="flex-1 h-11 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow-sm transition active:scale-[0.98]"
            >
              Hoàn thành
            </button>
          </div>
        </>
      )}

      <SpeakingHelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </main>
  );
}
