import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  Loader2,
  Share2,
  UserRound,
  X
} from 'lucide-react';
import {
  buildCoachSnapshotData,
  canShareImageFile,
  copyTextToClipboard,
  downloadBlobAsFile,
  formatCoachSnapshotText,
  generateCoachSnapshotPng,
  readStoredCoachStudentName,
  sanitizeStudentName,
  writeStoredCoachStudentName,
  type CoachExternalTaskSummary,
  type GeneratedCoachPng
} from '../domain/coachExport';
import type { StreakEvaluation } from '../domain/streak';
import type { WeeklyDigestSummary } from '../domain/weeklyDigest';
import type { EffectiveCard, ReviewLog } from '../types/vocab';

interface CoachSnapshotModalProps {
  open: boolean;
  summary: WeeklyDigestSummary;
  cards: EffectiveCard[];
  reviewLogs: ReviewLog[];
  leechThreshold?: number;
  streakMode?: StreakEvaluation['mode'];
  externalTasks?: CoachExternalTaskSummary[];
  defaultStudentName?: string | null;
  onClose: () => void;
  onToast?: (msg: string) => void;
}

export function CoachSnapshotModal({
  open,
  summary,
  cards,
  reviewLogs,
  leechThreshold,
  streakMode,
  externalTasks,
  defaultStudentName,
  onClose,
  onToast
}: CoachSnapshotModalProps) {
  const [nameDraft, setNameDraft] = useState('');
  const [debouncedName, setDebouncedName] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);

  const [generatedPng, setGeneratedPng] = useState<GeneratedCoachPng | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const copyTimerRef = useRef<number | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  // Hydrate student name when modal opens
  useEffect(() => {
    if (!open) return;
    const saved = readStoredCoachStudentName();
    const initial = saved ?? sanitizeStudentName(defaultStudentName) ?? '';
    setNameDraft(initial);
    setDebouncedName(sanitizeStudentName(initial));
    setEditingName(false);
    setCopied(false);
  }, [open, defaultStudentName]);

  // Focus input only when user explicitly clicks "Thêm tên" / "Đổi tên"
  useEffect(() => {
    if (open && editingName) {
      nameInputRef.current?.focus();
    }
  }, [open, editingName]);

  // Debounce student name edits before re-rendering the PNG card
  useEffect(() => {
    if (!open) return;
    const cleaned = sanitizeStudentName(nameDraft);
    if (cleaned === debouncedName) return;
    const timer = window.setTimeout(() => {
      setDebouncedName(cleaned);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [open, nameDraft, debouncedName]);

  // Escape key closes modal
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const snapshot = useMemo(
    () =>
      buildCoachSnapshotData({
        summary,
        cards,
        reviewLogs,
        leechThreshold,
        studentName: debouncedName,
        streakMode,
        externalTasks
      }),
    [summary, cards, reviewLogs, leechThreshold, debouncedName, streakMode, externalTasks]
  );

  const shareText = useMemo(() => formatCoachSnapshotText(snapshot), [snapshot]);

  // Eagerly render PNG Blob + File while modal is open so Share API fires synchronously in user gesture
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let localObjectUrl: string | null = null;

    setIsRendering(true);
    setRenderError(null);

    void generateCoachSnapshotPng(snapshot)
      .then((res) => {
        if (cancelled) return;
        localObjectUrl = URL.createObjectURL(res.blob);
        setGeneratedPng(res);
        setPreviewUrl(localObjectUrl);
        setIsRendering(false);
      })
      .catch(() => {
        if (cancelled) return;
        setGeneratedPng(null);
        setPreviewUrl(null);
        setRenderError('Không thể tạo ảnh thẻ trên thiết bị này. Bạn vẫn có thể chép bản text Zalo.');
        setIsRendering(false);
      });

    return () => {
      cancelled = true;
      if (localObjectUrl) {
        URL.revokeObjectURL(localObjectUrl);
      }
    };
  }, [open, snapshot]);

  const canShare = useMemo(
    () => (generatedPng ? canShareImageFile(generatedPng.file) : false),
    [generatedPng]
  );

  if (!open) return null;

  const handleCommitName = () => {
    const cleaned = writeStoredCoachStudentName(nameDraft);
    setNameDraft(cleaned ?? '');
    setDebouncedName(cleaned);
    setEditingName(false);
  };

  const handleShareImage = async () => {
    if (!generatedPng) return;
    try {
      await navigator.share({
        files: [generatedPng.file],
        title: `Báo cáo tuần KiwiVocab (${summary.rangeLabel})`
      });
    } catch (err: unknown) {
      const name = err instanceof Error ? err.name : '';
      // Ignore silent user dismissal of OS share sheet
      if (name === 'AbortError') return;
      downloadBlobAsFile(generatedPng.blob, generatedPng.fileName);
      onToast?.('Đã chuyển sang tải ảnh PNG xuống máy!');
    }
  };

  const handleDownloadImage = () => {
    if (!generatedPng) return;
    downloadBlobAsFile(generatedPng.blob, generatedPng.fileName);
    onToast?.('Đã tải thẻ ảnh PNG báo cáo tuần!');
  };

  const handleCopyText = async () => {
    const ok = await copyTextToClipboard(shareText);
    if (!ok) {
      onToast?.('Không thể sao chép trên trình duyệt này.');
      return;
    }
    setCopied(true);
    onToast?.('Đã sao chép báo cáo tuần cho Zalo/Messenger!');
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="coach-snapshot-title"
        className="sheet-enter w-full max-w-[440px] max-h-[92dvh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl flex flex-col shadow-2xl border-t sm:border border-slate-200 dark:border-slate-800 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <h3
              id="coach-snapshot-title"
              className="text-base font-extrabold text-slate-900 dark:text-white truncate"
            >
              Xuất báo cáo tuần
            </h3>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 shrink-0">
              {summary.rangeLabel}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại xuất báo cáo tuần"
            className="w-10 h-10 -mr-2 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 transition active:scale-95 shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-3.5 space-y-3">
          {/* PNG Preview */}
          <div className="relative rounded-2xl bg-slate-100/80 dark:bg-slate-800/60 p-2 flex items-center justify-center min-h-[260px]">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt={`Thẻ báo cáo tuần KiwiVocab ${summary.rangeLabel}`}
                className={`w-auto max-h-[44dvh] max-w-full rounded-xl shadow-md border border-slate-200/80 dark:border-slate-700/80 object-contain transition-opacity ${
                  isRendering ? 'opacity-65' : 'opacity-100'
                }`}
              />
            ) : renderError ? (
              <div className="p-5 text-center space-y-1.5">
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {renderError}
                </p>
              </div>
            ) : (
              <div className="w-full max-w-[260px] aspect-[4/5] rounded-xl bg-slate-200/80 dark:bg-slate-700/60 animate-pulse flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-300">
                <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                <span className="text-xs font-semibold">Đang tạo thẻ ảnh…</span>
              </div>
            )}

            {previewUrl && isRendering && (
              <div className="absolute top-3.5 right-3.5 px-2 py-1 rounded-full bg-slate-900/75 text-white text-[10px] font-bold inline-flex items-center gap-1">
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                Cập nhật…
              </div>
            )}
          </div>

          {/* Compact Student Name Toggle */}
          {editingName ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCommitName();
              }}
              className="flex items-center gap-2"
            >
              <div className="relative flex-1 min-w-0">
                <UserRound
                  className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  ref={nameInputRef}
                  type="text"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  maxLength={40}
                  placeholder="VD: Tuấn"
                  aria-label="Tên học viên hiển thị trên báo cáo"
                  className="w-full min-h-[42px] pl-8 pr-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <button
                type="submit"
                className="min-h-[42px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0 transition active:scale-95"
              >
                Xong
              </button>
            </form>
          ) : snapshot.studentName ? (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70">
              <div className="flex items-center gap-2 min-w-0 text-xs text-slate-700 dark:text-slate-200">
                <UserRound className="w-3.5 h-3.5 text-indigo-500 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  Học viên: <strong>{snapshot.studentName}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setEditingName(true)}
                className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0 px-1 py-0.5"
              >
                Đổi tên
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setEditingName(true)}
              className="w-full min-h-[38px] px-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:border-indigo-300 dark:hover:border-indigo-700 transition flex items-center justify-center gap-1.5"
            >
              <UserRound className="w-3.5 h-3.5" aria-hidden="true" />
              <span>+ Thêm tên học viên (tùy chọn)</span>
            </button>
          )}

          {/* Collapsible Text Preview */}
          <details className="kiwi-disclosure rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 overflow-hidden">
            <summary className="px-3 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-between gap-2 select-none cursor-pointer">
              <span>Xem trước bản text Zalo/Messenger</span>
              <ChevronDown
                className="disclosure-chevron w-4 h-4 text-slate-400 shrink-0"
                aria-hidden="true"
              />
            </summary>
            <div className="px-3 pb-3 pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
              <pre className="whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-slate-700 dark:text-slate-200 max-h-48 overflow-y-auto">
                {shareText}
              </pre>
            </div>
          </details>
        </div>

        {/* Sticky Bottom Action Footer */}
        <div
          style={{ paddingBottom: 'max(14px, var(--sab))' }}
          className="px-5 pt-3 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2 shrink-0"
        >
          {canShare ? (
            <>
              <button
                type="button"
                disabled={!generatedPng || isRendering}
                onClick={() => void handleShareImage()}
                className="w-full min-h-[46px] px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition active:scale-[0.98]"
              >
                <Share2 className="w-4 h-4" aria-hidden="true" />
                <span>Chia sẻ ảnh (Zalo / Messenger)</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!generatedPng || isRendering}
                  onClick={handleDownloadImage}
                  className="min-h-[42px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-700 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tải ảnh PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyText()}
                  className="min-h-[42px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                      <span className="text-emerald-600 dark:text-emerald-400">Đã chép</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Chép text Zalo</span>
                    </>
                  )}
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={!generatedPng || isRendering}
                onClick={handleDownloadImage}
                className="w-full min-h-[46px] px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition active:scale-[0.98]"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Tải ảnh PNG</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyText()}
                className="w-full min-h-[42px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                    <span className="text-emerald-600 dark:text-emerald-400">Đã chép text Zalo</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Chép text Zalo / Messenger</span>
                  </>
                )}
              </button>
            </div>
          )}

          <p className="text-[11px] text-center text-slate-400 dark:text-slate-500 leading-snug pt-0.5">
            Mẹo iOS: Nhấn giữ trực tiếp vào ảnh để Lưu vào Ảnh hoặc gửi Zalo.
          </p>
        </div>
      </div>
    </div>
  );
}
