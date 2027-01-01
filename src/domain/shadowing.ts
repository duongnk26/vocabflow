export const MAX_SHADOWING_DURATION_MS = 12_000;
export const SPEECH_AUDIO_BITS_PER_SECOND = 32_000;

export const SPEECH_AUDIO_TRACK_CONSTRAINTS: MediaTrackConstraints = {
  channelCount: { ideal: 1 },
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true
};

const CANDIDATE_AUDIO_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus'
] as const;

export interface ShadowingRecording {
  blob: Blob;
  url: string;
  durationMs: number;
  mimeType: string;
}

export interface ShadowingRecorderOptions {
  maxDurationMs?: number;
  audioBitsPerSecond?: number;
  onElapsedMs?: (ms: number) => void;
  onAutoStop?: (recording: ShadowingRecording) => void;
  onError?: (msg: string) => void;
}

export interface ShadowingRecorder {
  start: () => Promise<boolean>;
  stop: () => Promise<ShadowingRecording | null>;
  isRecording: () => boolean;
  dispose: () => void;
}

export function isShadowingSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') &&
    typeof MediaRecorder !== 'undefined'
  );
}

export function pickSupportedAudioMimeType(
  isTypeSupportedFn?: (mimeType: string) => boolean
): string | undefined {
  const check =
    isTypeSupportedFn ??
    (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? (m: string) => MediaRecorder.isTypeSupported(m)
      : undefined);
  if (!check) return undefined;

  for (const mime of CANDIDATE_AUDIO_MIME_TYPES) {
    try {
      if (check(mime)) return mime;
    } catch {
      // continue trying other candidates
    }
  }
  return undefined;
}

export function formatRecordingDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function mapRecordingError(err: unknown): string {
  const name =
    err && typeof err === 'object' && 'name' in err && typeof err.name === 'string'
      ? err.name
      : '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Chưa được cấp quyền micro. Vui lòng cho phép quyền ghi âm trong cài đặt trình duyệt.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Không tìm thấy micro trên thiết bị này.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Micro đang được ứng dụng khác sử dụng hoặc không thể mở.';
  }
  return 'Không thể ghi âm lúc này. Vui lòng thử lại.';
}

export function createConfiguredMediaRecorder(
  stream: MediaStream,
  mimeType?: string,
  audioBitsPerSecond: number = SPEECH_AUDIO_BITS_PER_SECOND,
  RecorderCtor: typeof MediaRecorder = MediaRecorder
): MediaRecorder {
  const withBitrate: MediaRecorderOptions = mimeType
    ? { mimeType, audioBitsPerSecond }
    : { audioBitsPerSecond };

  try {
    return new RecorderCtor(stream, withBitrate);
  } catch {
    // Fallback for browsers (e.g. older Safari/iOS WebKit) rejecting audioBitsPerSecond
  }

  if (mimeType) {
    try {
      return new RecorderCtor(stream, { mimeType });
    } catch {
      // Fallback to browser default options
    }
  }

  return new RecorderCtor(stream);
}

export function createShadowingRecorder(
  options: ShadowingRecorderOptions = {}
): ShadowingRecorder {
  const maxDurationMs = options.maxDurationMs ?? MAX_SHADOWING_DURATION_MS;
  const audioBitsPerSecond = options.audioBitsPerSecond ?? SPEECH_AUDIO_BITS_PER_SECOND;

  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let chunks: BlobPart[] = [];
  let startedAt = 0;
  let tickTimer: number | null = null;
  let autoStopTimer: number | null = null;
  let recording = false;
  let disposed = false;
  let stopPromise: Promise<ShadowingRecording | null> | null = null;
  let resolveStop: ((rec: ShadowingRecording | null) => void) | null = null;
  let wasAutoStopped = false;

  const clearTimers = () => {
    if (tickTimer !== null) {
      window.clearInterval(tickTimer);
      tickTimer = null;
    }
    if (autoStopTimer !== null) {
      window.clearTimeout(autoStopTimer);
      autoStopTimer = null;
    }
  };

  const stopTracks = () => {
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      stream = null;
    }
  };

  const finalize = (buildResult: boolean) => {
    clearTimers();
    const durationMs = startedAt > 0 ? Math.min(maxDurationMs, Date.now() - startedAt) : 0;
    const activeMime = recorder?.mimeType || pickSupportedAudioMimeType() || 'audio/webm';
    const localChunks = chunks;
    chunks = [];
    recorder = null;
    recording = false;
    stopTracks();

    let result: ShadowingRecording | null = null;
    if (buildResult && !disposed && localChunks.length > 0) {
      const blob = new Blob(localChunks, { type: activeMime });
      if (blob.size > 0) {
        const url = URL.createObjectURL(blob);
        result = { blob, url, durationMs, mimeType: blob.type || activeMime };
      }
    }

    const cb = resolveStop;
    resolveStop = null;
    stopPromise = null;
    if (cb) {
      cb(result);
    } else if (wasAutoStopped && result && options.onAutoStop) {
      options.onAutoStop(result);
    } else if (result) {
      URL.revokeObjectURL(result.url);
    }
    wasAutoStopped = false;
  };

  const start = async (): Promise<boolean> => {
    if (disposed || recording) return false;
    if (!isShadowingSupported()) {
      options.onError?.('Trình duyệt hiện tại không hỗ trợ ghi âm (MediaRecorder).');
      return false;
    }

    try {
      let mediaStream: MediaStream;
      try {
        mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: SPEECH_AUDIO_TRACK_CONSTRAINTS
        });
      } catch (constraintErr) {
        const errName =
          constraintErr &&
          typeof constraintErr === 'object' &&
          'name' in constraintErr &&
          typeof constraintErr.name === 'string'
            ? constraintErr.name
            : '';
        if (errName === 'OverconstrainedError' || errName === 'TypeError') {
          mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } else {
          throw constraintErr;
        }
      }
      if (disposed) {
        for (const t of mediaStream.getTracks()) {
          try {
            t.stop();
          } catch {
            // ignore
          }
        }
        return false;
      }

      stream = mediaStream;
      chunks = [];
      wasAutoStopped = false;

      const mimeType = pickSupportedAudioMimeType();
      const mediaRecorder = createConfiguredMediaRecorder(
        mediaStream,
        mimeType,
        audioBitsPerSecond
      );

      recorder = mediaRecorder;
      recording = true;
      startedAt = Date.now();
      options.onElapsedMs?.(0);

      mediaRecorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };

      mediaRecorder.onerror = () => {
        options.onError?.('Có lỗi xảy ra khi đang ghi âm.');
        finalize(false);
      };

      mediaRecorder.onstop = () => {
        finalize(true);
      };

      mediaRecorder.start(200);

      tickTimer = window.setInterval(() => {
        if (!recording) return;
        const elapsed = Math.min(maxDurationMs, Date.now() - startedAt);
        options.onElapsedMs?.(elapsed);
      }, 150);

      autoStopTimer = window.setTimeout(() => {
        if (!recording || !recorder) return;
        wasAutoStopped = true;
        try {
          if (recorder.state !== 'inactive') recorder.stop();
        } catch {
          finalize(true);
        }
      }, maxDurationMs);

      return true;
    } catch (err) {
      stopTracks();
      clearTimers();
      recording = false;
      options.onError?.(mapRecordingError(err));
      return false;
    }
  };

  const stop = (): Promise<ShadowingRecording | null> => {
    if (!recording || !recorder) {
      return Promise.resolve(null);
    }
    if (stopPromise) return stopPromise;

    wasAutoStopped = false;
    clearTimers();

    stopPromise = new Promise<ShadowingRecording | null>((resolve) => {
      resolveStop = resolve;
      try {
        if (recorder && recorder.state !== 'inactive') {
          recorder.stop();
        } else {
          finalize(true);
        }
      } catch {
        finalize(false);
      }
    });

    return stopPromise;
  };

  const dispose = () => {
    disposed = true;
    clearTimers();
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        recorder.stop();
      } catch {
        // ignore
      }
    }
    recorder = null;
    recording = false;
    chunks = [];
    stopTracks();
    const cb = resolveStop;
    resolveStop = null;
    stopPromise = null;
    if (cb) cb(null);
  };

  return {
    start,
    stop,
    isRecording: () => recording,
    dispose
  };
}
