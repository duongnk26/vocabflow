import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Play, Repeat, Sparkles, Square, Trash2, Volume2 } from 'lucide-react';
import {
  createShadowingRecorder,
  formatRecordingDuration,
  isShadowingSupported,
  MAX_SHADOWING_DURATION_MS,
  type ShadowingRecorder,
  type ShadowingRecording
} from '../domain/shadowing';
import {
  getShadowingScoreTone,
  getWpmAssessment,
  requestShadowingFeedback,
  SpeakingFeedbackError,
  type ShadowingFeedback
} from '../domain/speakingFeedback';
import { speakText, stopSpeaking } from '../domain/tts';
import type { AccentPreference, AudioSourcePreference, EffectiveCard } from '../types/vocab';

interface ShadowingBarProps {
  card: EffectiveCard;
  accent: AccentPreference;
  audioSource?: AudioSourcePreference;
  onToast: (msg: string) => void;
}

type ShadowingTarget = 'sentence' | 'word';

export function ShadowingBar({ card, accent, audioSource, onToast }: ShadowingBarProps) {
  const hasSentence = Boolean(card.exampleEn && card.exampleEn.trim());
  const [target, setTarget] = useState<ShadowingTarget>(hasSentence ? 'sentence' : 'word');
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [recording, setRecording] = useState<ShadowingRecording | null>(null);
  const [playbackMode, setPlaybackMode] = useState<'idle' | 'mine' | 'compare'>('idle');
  const [feedback, setFeedback] = useState<ShadowingFeedback | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);
  const [activeWordIdx, setActiveWordIdx] = useState<number | null>(null);

  const recorderRef = useRef<ShadowingRecorder | null>(null);
  const recordingUrlRef = useRef<string | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const compareTimerRef = useRef<number | null>(null);
  const compareRunIdRef = useRef(0);
  const analyzeRunIdRef = useRef(0);

  const supported = isShadowingSupported();

  const stopPlayback = useCallback(() => {
    compareRunIdRef.current += 1;
    if (compareTimerRef.current !== null) {
      window.clearTimeout(compareTimerRef.current);
      compareTimerRef.current = null;
    }
    if (audioElRef.current) {
      try {
        audioElRef.current.pause();
        audioElRef.current.currentTime = 0;
      } catch {
        // ignore
      }
      audioElRef.current = null;
    }
    setPlaybackMode('idle');
  }, []);

  const clearFeedback = useCallback(() => {
    analyzeRunIdRef.current += 1;
    setAnalyzing(false);
    setFeedback(null);
    setFeedbackNotice(null);
    setActiveWordIdx(null);
  }, []);

  const clearRecording = useCallback(() => {
    if (recordingUrlRef.current) {
      URL.revokeObjectURL(recordingUrlRef.current);
      recordingUrlRef.current = null;
    }
    setRecording(null);
    clearFeedback();
  }, [clearFeedback]);

  const replaceRecording = useCallback(
    (next: ShadowingRecording | null) => {
      if (recordingUrlRef.current && recordingUrlRef.current !== next?.url) {
        URL.revokeObjectURL(recordingUrlRef.current);
      }
      recordingUrlRef.current = next?.url ?? null;
      setRecording(next);
      clearFeedback();
    },
    [clearFeedback]
  );

  // Reset and dispose all media resources on card change or unmount
  useEffect(() => {
    setTarget(card.exampleEn && card.exampleEn.trim() ? 'sentence' : 'word');
    setIsRecording(false);
    setElapsedMs(0);

    return () => {
      stopPlayback();
      stopSpeaking();
      if (recorderRef.current) {
        recorderRef.current.dispose();
        recorderRef.current = null;
      }
      clearRecording();
    };
  }, [card.id, card.exampleEn, clearRecording, stopPlayback]);

  const effectiveTarget: ShadowingTarget =
    target === 'sentence' && hasSentence ? 'sentence' : 'word';
  const targetText = effectiveTarget === 'sentence' ? card.exampleEn.trim() : card.word.trim();

  const handlePlayModel = useCallback(async () => {
    stopPlayback();
    await speakText(targetText, {
      accent,
      rate: effectiveTarget === 'sentence' ? 0.95 : 1.0,
      pos: effectiveTarget === 'word' ? card.pos : undefined,
      ipa: effectiveTarget === 'word' ? card.ipa : undefined,
      audioSource,
      audioScope: effectiveTarget === 'sentence' ? 'sentence' : 'word',
      onUnsupported: onToast
    });
  }, [accent, audioSource, card.ipa, card.pos, effectiveTarget, onToast, stopPlayback, targetText]);

  const handleToggleRecord = useCallback(async () => {
    if (!supported) {
      onToast('Trình duyệt hiện tại không hỗ trợ ghi âm (MediaRecorder).');
      return;
    }

    stopPlayback();
    stopSpeaking();

    if (isRecording && recorderRef.current) {
      const rec = await recorderRef.current.stop();
      recorderRef.current = null;
      setIsRecording(false);
      setElapsedMs(0);
      if (rec) {
        replaceRecording(rec);
      }
      return;
    }

    clearRecording();
    const recInstance = createShadowingRecorder({
      maxDurationMs: MAX_SHADOWING_DURATION_MS,
      onElapsedMs: (ms) => setElapsedMs(ms),
      onAutoStop: (rec) => {
        recorderRef.current = null;
        setIsRecording(false);
        setElapsedMs(0);
        replaceRecording(rec);
      },
      onError: (msg) => {
        recorderRef.current = null;
        setIsRecording(false);
        setElapsedMs(0);
        onToast(msg);
      }
    });

    recorderRef.current = recInstance;
    const ok = await recInstance.start();
    if (ok) {
      setIsRecording(true);
    } else if (recorderRef.current === recInstance) {
      recorderRef.current = null;
    }
  }, [clearRecording, isRecording, onToast, replaceRecording, stopPlayback, supported]);

  const playUserAudio = useCallback(
    (url: string, runId: number, mode: 'mine' | 'compare') => {
      if (compareRunIdRef.current !== runId) return;
      const audio = new Audio(url);
      audioElRef.current = audio;
      setPlaybackMode(mode);

      const finish = () => {
        if (audioElRef.current === audio) {
          audioElRef.current = null;
        }
        if (compareRunIdRef.current === runId) {
          setPlaybackMode('idle');
        }
      };

      audio.onended = finish;
      audio.onerror = () => {
        finish();
        onToast('Không thể phát lại bản ghi âm.');
      };

      void audio.play().catch(() => {
        finish();
        onToast('Không thể phát lại bản ghi âm.');
      });
    },
    [onToast]
  );

  const handleTogglePlayMine = useCallback(() => {
    if (!recording) return;
    if (playbackMode === 'mine') {
      stopPlayback();
      return;
    }
    stopPlayback();
    stopSpeaking();
    const runId = compareRunIdRef.current;
    playUserAudio(recording.url, runId, 'mine');
  }, [playUserAudio, playbackMode, recording, stopPlayback]);

  const handleCompare = useCallback(async () => {
    if (!recording) return;
    if (playbackMode === 'compare') {
      stopPlayback();
      stopSpeaking();
      return;
    }

    stopPlayback();
    stopSpeaking();
    const runId = compareRunIdRef.current;
    setPlaybackMode('compare');

    const res = await speakText(targetText, {
      accent,
      rate: effectiveTarget === 'sentence' ? 0.95 : 1.0,
      pos: effectiveTarget === 'word' ? card.pos : undefined,
      ipa: effectiveTarget === 'word' ? card.ipa : undefined,
      audioSource,
      audioScope: effectiveTarget === 'sentence' ? 'sentence' : 'word',
      waitForEnd: true,
      onUnsupported: onToast
    });

    if (compareRunIdRef.current !== runId || res.source === 'cancelled') return;

    compareTimerRef.current = window.setTimeout(() => {
      compareTimerRef.current = null;
      if (compareRunIdRef.current !== runId) return;
      playUserAudio(recording.url, runId, 'compare');
    }, 350);
  }, [
    accent,
    audioSource,
    card.ipa,
    card.pos,
    effectiveTarget,
    onToast,
    playUserAudio,
    playbackMode,
    recording,
    stopPlayback,
    targetText
  ]);

  const handleDeleteRecording = useCallback(() => {
    stopPlayback();
    clearRecording();
  }, [clearRecording, stopPlayback]);

  const handleAnalyzePronunciation = useCallback(async () => {
    if (!recording || analyzing) return;
    stopPlayback();
    stopSpeaking();

    const runId = analyzeRunIdRef.current + 1;
    analyzeRunIdRef.current = runId;
    setAnalyzing(true);
    setFeedbackNotice(null);
    setActiveWordIdx(null);

    try {
      const result = await requestShadowingFeedback({
        blob: recording.blob,
        mimeType: recording.mimeType,
        durationMs: recording.durationMs,
        targetText,
        targetType: effectiveTarget,
        accent
      });
      if (analyzeRunIdRef.current !== runId) return;
      setFeedback(result);
    } catch (err) {
      if (analyzeRunIdRef.current !== runId) return;
      const msg =
        err instanceof SpeakingFeedbackError
          ? err.message
          : 'Chưa phân tích được bản ghi lúc này. Bạn thử lại nhé.';
      setFeedbackNotice(msg);
      onToast(msg);
    } finally {
      if (analyzeRunIdRef.current === runId) {
        setAnalyzing(false);
      }
    }
  }, [accent, analyzing, effectiveTarget, onToast, recording, stopPlayback, targetText]);

  const scoreTone = feedback ? getShadowingScoreTone(feedback.overallScore) : 'emerald';
  const scoreBadgeClass =
    scoreTone === 'emerald'
      ? 'bg-emerald-600 text-white'
      : scoreTone === 'amber'
        ? 'bg-amber-500 text-white'
        : 'bg-rose-600 text-white';
  const wpmMeta = feedback ? getWpmAssessment(feedback.wpm) : null;
  const activeWordNote =
    feedback && activeWordIdx !== null ? feedback.words[activeWordIdx] : null;
  const wordsWithNotes = feedback
    ? feedback.words.filter((w) => w.status !== 'correct' && w.noteVi)
    : [];

  return (
    <div
      className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-700/60 space-y-2.5"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
          <Mic className="w-3.5 h-3.5 text-sky-500" aria-hidden="true" />
          <span>Luyện nói</span>
        </span>

        {hasSentence && (
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-900/70 p-0.5">
            {(
              [
                ['sentence', 'Câu ví dụ'],
                ['word', 'Từ']
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                disabled={isRecording}
                onClick={() => {
                  stopPlayback();
                  clearFeedback();
                  setTarget(val);
                }}
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition disabled:opacity-50 ${
                  effectiveTarget === val
                    ? 'bg-white dark:bg-slate-700 text-sky-600 dark:text-sky-300 shadow-2xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => void handlePlayModel()}
          disabled={isRecording}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/70 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition active:scale-95 disabled:opacity-50"
        >
          <Volume2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <span>Nghe mẫu</span>
        </button>

        <button
          type="button"
          onClick={() => void handleToggleRecord()}
          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition active:scale-95 ${
            isRecording
              ? 'bg-rose-600 hover:bg-rose-700 text-white'
              : supported
                ? 'bg-sky-600 hover:bg-sky-700 text-white'
                : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400'
          }`}
        >
          {isRecording ? (
            <>
              <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
              <Square className="w-3 h-3 fill-current" />
              <span>
                Dừng ({formatRecordingDuration(elapsedMs)} /{' '}
                {formatRecordingDuration(MAX_SHADOWING_DURATION_MS)})
              </span>
            </>
          ) : (
            <>
              <Mic className="w-3.5 h-3.5" />
              <span>Thu âm</span>
            </>
          )}
        </button>

        {recording && !isRecording && (
          <>
            <button
              type="button"
              onClick={handleTogglePlayMine}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition active:scale-95 ${
                playbackMode === 'mine'
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'bg-white dark:bg-slate-800 border-emerald-200/80 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
              }`}
            >
              {playbackMode === 'mine' ? (
                <Square className="w-3 h-3 fill-current" />
              ) : (
                <Play className="w-3 h-3 fill-current" />
              )}
              <span>Nghe mình ({formatRecordingDuration(recording.durationMs)})</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCompare()}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition active:scale-95 ${
                playbackMode === 'compare'
                  ? 'bg-violet-600 border-violet-600 text-white'
                  : 'bg-white dark:bg-slate-800 border-violet-200/80 dark:border-violet-800/60 text-violet-700 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/50'
              }`}
              title="Phát giọng mẫu rồi phát ngay bản ghi của bạn"
            >
              <Repeat className="w-3 h-3" />
              <span>{playbackMode === 'compare' ? 'Dừng so sánh' : 'So sánh'}</span>
            </button>

            <button
              type="button"
              disabled={analyzing}
              onClick={() => void handleAnalyzePronunciation()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold transition active:scale-95 disabled:opacity-60"
              title="AI nghe và chỉ lỗi phát âm từng từ"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Đang chấm...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3 h-3" />
                  <span>{feedback ? 'Chấm lại' : 'Chấm phát âm'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDeleteRecording}
              className="p-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition active:scale-95"
              title="Xóa bản ghi tạm"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>

      {feedbackNotice && !feedback && (
        <div className="rounded-xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 px-3 py-2 text-[11px] font-medium text-amber-800 dark:text-amber-200 leading-snug">
          {feedbackNotice}
        </div>
      )}

      {feedback && (
        <div className="rounded-2xl bg-gradient-to-br from-indigo-50/70 via-white to-sky-50/50 dark:from-slate-800/95 dark:via-slate-800/90 dark:to-indigo-950/35 border border-indigo-200/70 dark:border-indigo-800/60 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span
                className={`px-2.5 py-0.5 rounded-lg text-xs font-extrabold tabular-nums ${scoreBadgeClass}`}
              >
                {feedback.overallScore}/100
              </span>
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                {feedback.verdictLabel}
              </span>
            </div>
            {feedback.wpm > 0 && wpmMeta && (
              <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                {feedback.wpm} từ/phút · {wpmMeta.labelVi}
              </span>
            )}
          </div>

          {feedback.words.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap gap-1.5">
                {feedback.words.map((item, idx) => {
                  const isSelected = activeWordIdx === idx;
                  const chipClass =
                    item.status === 'correct'
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200'
                      : item.status === 'missing'
                        ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-800 border-dashed text-rose-700 dark:text-rose-300 line-through'
                        : 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200';
                  return (
                    <button
                      key={`${item.word}-${idx}`}
                      type="button"
                      onClick={() =>
                        item.noteVi ? setActiveWordIdx(isSelected ? null : idx) : undefined
                      }
                      className={`px-2 py-0.5 rounded-lg border text-xs font-semibold transition ${chipClass} ${
                        item.noteVi ? 'cursor-pointer hover:brightness-95' : 'cursor-default'
                      } ${isSelected ? 'ring-2 ring-indigo-400' : ''}`}
                    >
                      {item.word}
                    </button>
                  );
                })}
              </div>

              {activeWordNote?.noteVi ? (
                <p className="rounded-lg bg-white/90 dark:bg-slate-900/60 border border-amber-200/70 dark:border-amber-800/50 px-2.5 py-1.5 text-[11px] text-slate-700 dark:text-slate-200">
                  <span className="font-bold text-amber-700 dark:text-amber-300">
                    “{activeWordNote.word}”:
                  </span>{' '}
                  {activeWordNote.noteVi}
                </p>
              ) : (
                wordsWithNotes.length > 0 &&
                wordsWithNotes.length <= 3 && (
                  <div className="space-y-1">
                    {wordsWithNotes.map((w, i) => (
                      <p
                        key={`${w.word}-note-${i}`}
                        className="text-[11px] text-slate-700 dark:text-slate-200 leading-snug"
                      >
                        <span className="font-bold text-amber-700 dark:text-amber-300">
                          “{w.word}”:
                        </span>{' '}
                        {w.noteVi}
                      </p>
                    ))}
                  </div>
                )
              )}
            </div>
          )}

          {feedback.transcript &&
            feedback.transcript.toLowerCase().trim() !== targetText.toLowerCase().trim() && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                AI nghe thấy: <span className="italic text-slate-700 dark:text-slate-200">{feedback.transcript}</span>
              </p>
            )}

          {feedback.pronunciationTipsVi.length > 0 && (
            <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-200 leading-snug">
              {feedback.pronunciationTipsVi.map((tip, idx) => (
                <li key={idx}>• {tip}</li>
              ))}
            </ul>
          )}

          <p className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
            {feedback.encouragementVi}
          </p>
        </div>
      )}
    </div>
  );
}
