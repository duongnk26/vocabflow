import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Play, Repeat, Square, Trash2, Volume2 } from 'lucide-react';
import {
  createShadowingRecorder,
  formatRecordingDuration,
  isShadowingSupported,
  MAX_SHADOWING_DURATION_MS,
  type ShadowingRecorder,
  type ShadowingRecording
} from '../domain/shadowing';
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

  const recorderRef = useRef<ShadowingRecorder | null>(null);
  const recordingUrlRef = useRef<string | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const compareTimerRef = useRef<number | null>(null);
  const compareRunIdRef = useRef(0);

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

  const clearRecording = useCallback(() => {
    if (recordingUrlRef.current) {
      URL.revokeObjectURL(recordingUrlRef.current);
      recordingUrlRef.current = null;
    }
    setRecording(null);
  }, []);

  const replaceRecording = useCallback((next: ShadowingRecording | null) => {
    if (recordingUrlRef.current && recordingUrlRef.current !== next?.url) {
      URL.revokeObjectURL(recordingUrlRef.current);
    }
    recordingUrlRef.current = next?.url ?? null;
    setRecording(next);
  }, []);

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

    await speakText(targetText, {
      accent,
      rate: effectiveTarget === 'sentence' ? 0.95 : 1.0,
      pos: effectiveTarget === 'word' ? card.pos : undefined,
      ipa: effectiveTarget === 'word' ? card.ipa : undefined,
      audioSource,
      onUnsupported: onToast
    });

    if (compareRunIdRef.current !== runId) return;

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

  return (
    <div
      className="mt-3 rounded-2xl bg-sky-50/60 dark:bg-sky-950/25 border border-sky-200/70 dark:border-sky-800/50 p-3 space-y-2"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[11px] font-bold text-sky-800 dark:text-sky-300 flex items-center gap-1.5">
          <Mic className="w-3.5 h-3.5" />
          <span>Luyện nói (Shadowing)</span>
        </span>

        {hasSentence && (
          <div className="inline-flex rounded-lg bg-white/80 dark:bg-slate-800/80 border border-sky-200/70 dark:border-sky-800/60 p-0.5">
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
                  setTarget(val);
                }}
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition disabled:opacity-50 ${
                  effectiveTarget === val
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          onClick={() => void handlePlayModel()}
          disabled={isRecording}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-sky-200/80 dark:border-sky-800/60 text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-100/70 dark:hover:bg-sky-900/50 transition active:scale-95 disabled:opacity-50"
        >
          <Volume2 className="w-3.5 h-3.5" />
          <span>Nghe mẫu</span>
        </button>

        <button
          type="button"
          onClick={() => void handleToggleRecord()}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition active:scale-95 border ${
            isRecording
              ? 'bg-rose-600 hover:bg-rose-700 border-rose-600 text-white'
              : supported
                ? 'bg-sky-600 hover:bg-sky-700 border-sky-600 text-white'
                : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600 text-slate-500 dark:text-slate-400'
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
              onClick={handleDeleteRecording}
              className="p-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition active:scale-95"
              title="Xóa bản ghi tạm"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
