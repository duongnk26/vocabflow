import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Download,
  Edit3,
  Plus,
  Share2,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import { formatFileSizeVi } from '../domain/photoProof';
import {
  ASSIGNMENT_SKILL_META,
  formatDueDateLabelVi,
  sortAssignmentsForDisplay
} from '../domain/studyAssignments';
import type { LocalPhotoProofSummary, StudyAssignment } from '../types/vocab';

type FilterMode = 'week' | 'pending' | 'completed' | 'all';

interface StudyAssignmentsSheetProps {
  open: boolean;
  assignments: StudyAssignment[];
  photoProofSummary: LocalPhotoProofSummary;
  studyDateStr: string;
  currentWeekKey: string;
  onClose: () => void;
  onCreateNew: () => void;
  onOpenPresets: () => void;
  onEdit: (assignment: StudyAssignment) => void;
  onSubmitOrView: (assignment: StudyAssignment) => void;
  onDelete: (assignment: StudyAssignment) => void;
  onPruneOldPhotos: () => void;
}

export function StudyAssignmentsSheet({
  open,
  assignments,
  photoProofSummary,
  studyDateStr,
  currentWeekKey,
  onClose,
  onCreateNew,
  onOpenPresets,
  onEdit,
  onSubmitOrView,
  onDelete,
  onPruneOldPhotos
}: StudyAssignmentsSheetProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const [filter, setFilter] = useState<FilterMode>('week');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Safari fallback for light-dismiss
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

  const filtered = useMemo(() => {
    const sorted = sortAssignmentsForDisplay(assignments, studyDateStr);
    switch (filter) {
      case 'week':
        return sorted.filter(
          (a) =>
            a.weekKey === currentWeekKey ||
            a.completion?.completedWeekKey === currentWeekKey ||
            (a.status === 'pending' && a.dueDate < studyDateStr)
        );
      case 'pending':
        return sorted.filter((a) => a.status === 'pending');
      case 'completed':
        return sorted.filter((a) => a.status === 'completed');
      case 'all':
        return sorted;
    }
  }, [assignments, filter, studyDateStr, currentWeekKey]);

  const filterChips: Array<{ id: FilterMode; label: string }> = [
    { id: 'week', label: 'Tuần này' },
    { id: 'pending', label: 'Chưa xong' },
    { id: 'completed', label: 'Đã nộp' },
    { id: 'all', label: 'Tất cả' }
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
      className="study-sheet-dialog m-0 mt-auto sm:m-auto w-full max-w-[480px] max-h-[92dvh] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl p-0 overflow-hidden"
    >
      {open && (
        <div className="flex flex-col max-h-[92dvh]">
          <div className="pt-2.5 pb-1 flex justify-center sm:hidden shrink-0">
            <span className="w-9 h-1 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
          </div>

          {/* Header */}
          <div className="px-5 pt-2 sm:pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <h3 id={titleId} className="text-base font-extrabold text-slate-900 dark:text-white">
              Quản lý bài tập
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onCreateNew}
                className="min-h-[36px] px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1 transition active:scale-95"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Giao bài</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng"
                className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300 transition active:scale-95"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Filter pills */}
          <div className="px-5 py-2.5 border-b border-slate-100 dark:border-slate-800/80 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
            {filterChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilter(chip.id)}
                className={`min-h-[34px] px-3 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                  filter === chip.id
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {chip.label}
              </button>
            ))}
            <button
              type="button"
              onClick={onOpenPresets}
              className="min-h-[34px] px-3 rounded-xl text-xs font-bold whitespace-nowrap bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60 inline-flex items-center gap-1 ml-auto"
            >
              <Sparkles className="w-3 h-3" aria-hidden="true" />
              <span>Mẫu tuần</span>
            </button>
          </div>

          {/* List */}
          <div className="flex-1 overflow-y-auto px-5 py-3.5 space-y-2.5">
            {filtered.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Không có bài tập nào trong mục này.
                </p>
                <button
                  type="button"
                  onClick={onOpenPresets}
                  className="min-h-[40px] px-4 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                  <span>Nạp lịch mẫu tuần</span>
                </button>
              </div>
            ) : (
              filtered.map((item) => {
                const isDone = item.status === 'completed';
                const isOverdue = !isDone && item.dueDate < studyDateStr;
                const skillMeta = ASSIGNMENT_SKILL_META[item.skill];
                const photoCount =
                  photoProofSummary.countByAssignmentId[item.id] ??
                  item.completion?.photoProofIds?.length ??
                  0;

                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl p-3.5 border space-y-2 ${
                      isDone
                        ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200/70 dark:border-emerald-900/50'
                        : isOverdue
                          ? 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-900/60'
                          : 'bg-slate-50/75 dark:bg-slate-800/50 border-slate-200/80 dark:border-slate-700/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug">
                          {item.title}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                          <span
                            className={`px-1.5 py-0.5 rounded-full ${
                              isDone
                                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                                : isOverdue
                                  ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300'
                                  : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {isDone
                              ? 'Đã xong'
                              : `${isOverdue ? 'Quá hạn · ' : ''}${formatDueDateLabelVi(item.dueDate, studyDateStr)}`}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {skillMeta.shortLabel} · {item.targetMinutes}p
                          </span>
                          <span className="text-slate-400 dark:text-slate-500">
                            {item.sourceType === 'external_book' ? '📖 Sách ngoài' : '📱 Trong app'}
                          </span>
                        </div>
                        {item.completion?.scoreText && (
                          <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                            Kết quả: {item.completion.scoreText}
                          </div>
                        )}
                        {item.completion?.errorTags && item.completion.errorTags.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {item.completion.errorTags.map((tag) => (
                              <span
                                key={tag}
                                className="px-1.5 py-0.5 rounded-md bg-amber-100/80 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 text-[10px] font-semibold"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {photoCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 text-[10px] font-bold tabular-nums shrink-0">
                          📷 {photoCount}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-slate-200/50 dark:border-slate-700/50">
                      <button
                        type="button"
                        onClick={() => onEdit(item)}
                        aria-label={`Sửa ${item.title}`}
                        className="min-h-[34px] px-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Sửa</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(item)}
                        aria-label={`Xóa ${item.title}`}
                        className="min-h-[34px] px-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Xóa</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSubmitOrView(item)}
                        className={`min-h-[34px] px-3 rounded-xl text-[11px] font-extrabold inline-flex items-center gap-1 ${
                          isDone
                            ? 'bg-emerald-600 text-white'
                            : 'bg-indigo-600 text-white'
                        }`}
                      >
                        {isDone ? (
                          <>
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Xem / Sửa</span>
                          </>
                        ) : (
                          <>
                            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Nộp bài</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Local Storage Hygiene Footer */}
          <div
            style={{ paddingBottom: 'max(14px, var(--sab))' }}
            className="px-5 pt-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-center justify-between gap-2 shrink-0"
          >
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums min-w-0 truncate">
              Ảnh trên máy: <strong>{photoProofSummary.totalCount} ảnh</strong> ·{' '}
              {formatFileSizeVi(photoProofSummary.totalBytes)}
            </div>
            <button
              type="button"
              disabled={photoProofSummary.totalCount === 0}
              onClick={onPruneOldPhotos}
              className="min-h-[34px] px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 disabled:opacity-45 text-[11px] font-bold text-slate-700 dark:text-slate-200 shrink-0 transition active:scale-95"
            >
              Dọn ảnh &gt; 30 ngày
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}

interface PhotoLightboxDialogProps {
  blob: Blob | null;
  title: string;
  onClose: () => void;
  onToast?: (msg: string) => void;
}

export function PhotoLightboxDialog({
  blob,
  title,
  onClose,
  onToast
}: PhotoLightboxDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (blob) {
      const url = URL.createObjectURL(blob);
      setImageUrl(url);
      if (!dialog.open) dialog.showModal();
      return () => {
        URL.revokeObjectURL(url);
        setImageUrl(null);
      };
    } else if (dialog.open) {
      dialog.close();
    }
  }, [blob]);

  const fileExt = blob?.type === 'image/webp' ? 'webp' : 'jpg';
  const fileName = `bai-lam-${Date.now()}.${fileExt}`;

  const handleShare = async () => {
    if (!blob) return;
    try {
      const file = new File([blob], fileName, { type: blob.type || 'image/jpeg' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title });
        return;
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
    }
    handleDownload();
  };

  const handleDownload = () => {
    if (!imageUrl) return;
    const a = document.createElement('a');
    a.href = imageUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onToast?.('Đã tải ảnh bài làm xuống máy.');
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label={`Xem ảnh ${title}`}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="m-0 max-w-none max-h-none w-screen h-[100dvh] bg-black/95 text-white p-0 border-0"
    >
      {blob && imageUrl && (
        <div className="w-full h-full flex flex-col">
          <div
            style={{ paddingTop: 'max(12px, var(--sat))' }}
            className="px-4 pb-3 flex items-center justify-between gap-2 shrink-0"
          >
            <span className="text-xs font-bold text-white/90 truncate">{title}</span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng xem ảnh"
              className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 min-h-0 p-3 flex items-center justify-center">
            <img
              src={imageUrl}
              alt={title}
              className="max-w-full max-h-full object-contain rounded-xl"
            />
          </div>
          <div
            style={{ paddingBottom: 'max(16px, var(--sab))' }}
            className="px-4 pt-3 flex items-center justify-center gap-2.5 shrink-0"
          >
            <button
              type="button"
              onClick={() => void handleShare()}
              className="min-h-[44px] px-5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              <Share2 className="w-4 h-4" aria-hidden="true" />
              <span>Chia sẻ ảnh</span>
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="min-h-[44px] px-4 rounded-2xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Tải về</span>
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
