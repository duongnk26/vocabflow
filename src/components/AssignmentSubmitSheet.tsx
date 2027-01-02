import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ImagePlus,
  Loader2,
  Lock,
  RotateCcw,
  Trash2,
  X
} from 'lucide-react';
import {
  compressPhotoFile,
  createLocalPhotoProofId,
  formatFileSizeVi,
  MAX_PHOTOS_PER_ASSIGNMENT
} from '../domain/photoProof';
import {
  ASSIGNMENT_ERROR_TAGS_BY_SKILL,
  ASSIGNMENT_SKILL_META,
  buildAssignmentScoreText,
  QUICK_TOTAL_COUNT_PRESETS
} from '../domain/studyAssignments';
import type { AssignmentCompletionInput } from '../storage/repository';
import type { LocalPhotoProofRecord, StudyAssignment } from '../types/vocab';

interface AssignmentSubmitSheetProps {
  open: boolean;
  assignment: StudyAssignment | null;
  onClose: () => void;
  onLoadPhotos: (assignmentId: string) => Promise<LocalPhotoProofRecord[]>;
  onSubmit: (
    assignmentId: string,
    input: AssignmentCompletionInput,
    options: { newPhotos: LocalPhotoProofRecord[]; removedPhotoIds: string[] }
  ) => Promise<void>;
  onReopen?: (assignmentId: string) => Promise<void>;
  onOpenLightbox?: (blob: Blob, title: string) => void;
  onToast?: (msg: string) => void;
}

interface PendingPhotoItem {
  record: LocalPhotoProofRecord;
  previewUrl: string;
}

export function AssignmentSubmitSheet({
  open,
  assignment,
  onClose,
  onLoadPhotos,
  onSubmit,
  onReopen,
  onOpenLightbox,
  onToast
}: AssignmentSubmitSheetProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const [existingPhotos, setExistingPhotos] = useState<Array<{ record: LocalPhotoProofRecord; url: string }>>([]);
  const [removedPhotoIds, setRemovedPhotoIds] = useState<string[]>([]);
  const [newPhotos, setNewPhotos] = useState<PendingPhotoItem[]>([]);
  const [compressing, setCompressing] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const [correctStr, setCorrectStr] = useState('');
  const [totalStr, setTotalStr] = useState('');
  const [manualScoreText, setManualScoreText] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [selfReflection, setSelfReflection] = useState('');
  const [saving, setSaving] = useState(false);

  const urlPoolRef = useRef<string[]>([]);

  const revokeAllUrls = () => {
    for (const url of urlPoolRef.current) {
      URL.revokeObjectURL(url);
    }
    urlPoolRef.current = [];
  };

  // Hydrate sheet when opened
  useEffect(() => {
    if (!open || !assignment) return;
    let cancelled = false;
    revokeAllUrls();

    setExistingPhotos([]);
    setRemovedPhotoIds([]);
    setNewPhotos([]);
    setPhotoError(null);
    setCompressing(false);
    setSaving(false);

    const c = assignment.completion;
    setCorrectStr(c?.correctCount !== undefined && c?.correctCount !== null ? String(c.correctCount) : '');
    setTotalStr(c?.totalCount !== undefined && c?.totalCount !== null ? String(c.totalCount) : '');
    setManualScoreText(
      c?.scoreText && (c.correctCount === undefined || c.correctCount === null)
        ? c.scoreText
        : ''
    );
    setSelectedTags(c?.errorTags ?? []);
    setSelfReflection(c?.selfReflection ?? '');

    void onLoadPhotos(assignment.id).then((rows) => {
      if (cancelled) return;
      const mapped = rows.map((record) => {
        const url = URL.createObjectURL(record.thumbnailBlob ?? record.blob);
        urlPoolRef.current.push(url);
        return { record, url };
      });
      setExistingPhotos(mapped);
    });

    return () => {
      cancelled = true;
      revokeAllUrls();
    };
  }, [open, assignment, onLoadPhotos]);

  // Native <dialog> sync
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && assignment) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, assignment]);

  // Safari light-dismiss fallback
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

  const visibleExistingPhotos = useMemo(
    () => existingPhotos.filter((item) => !removedPhotoIds.includes(item.record.id)),
    [existingPhotos, removedPhotoIds]
  );

  const totalPhotoCount = visibleExistingPhotos.length + newPhotos.length;
  const remainingPhotoSlots = Math.max(0, MAX_PHOTOS_PER_ASSIGNMENT - totalPhotoCount);
  const missingBackupPhotoCount = useMemo(() => {
    if (!assignment?.completion?.photoProofIds?.length) return 0;
    const loadedIds = new Set(existingPhotos.map((p) => p.record.id));
    return assignment.completion.photoProofIds.filter(
      (id) => !loadedIds.has(id) && !removedPhotoIds.includes(id)
    ).length;
  }, [assignment, existingPhotos, removedPhotoIds]);

  const parsedCorrect = correctStr.trim() === '' ? null : Number(correctStr.trim());
  const parsedTotal = totalStr.trim() === '' ? null : Number(totalStr.trim());
  const validCorrect =
    parsedCorrect !== null && Number.isFinite(parsedCorrect) && parsedCorrect >= 0
      ? Math.floor(parsedCorrect)
      : null;
  const validTotal =
    parsedTotal !== null && Number.isFinite(parsedTotal) && parsedTotal > 0
      ? Math.floor(parsedTotal)
      : null;

  const liveScorePreview = buildAssignmentScoreText({
    correctCount: validCorrect,
    totalCount: validTotal,
    manualScoreText
  });

  if (!assignment) return null;

  const skillMeta = ASSIGNMENT_SKILL_META[assignment.skill];
  const isExternal = assignment.sourceType === 'external_book';
  const isAlreadyDone = assignment.status === 'completed';
  const hasLinkedPoints = Boolean(assignment.completion?.linkedSessionId);
  const errorTagsPool = ASSIGNMENT_ERROR_TAGS_BY_SKILL[assignment.skill];

  const hasAnyEvidence =
    totalPhotoCount > 0 ||
    missingBackupPhotoCount > 0 ||
    Boolean(liveScorePreview) ||
    selfReflection.trim().length > 0 ||
    selectedTags.length > 0 ||
    !isExternal;

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    if (remainingPhotoSlots <= 0) {
      setPhotoError(`Mỗi bài chỉ lưu tối đa ${MAX_PHOTOS_PER_ASSIGNMENT} ảnh.`);
      return;
    }

    const files = Array.from(fileList).slice(0, remainingPhotoSlots);
    setPhotoError(null);
    setCompressing(true);

    try {
      const added: PendingPhotoItem[] = [];
      for (const file of files) {
        const compressed = await compressPhotoFile(file);
        const now = Date.now();
        const record: LocalPhotoProofRecord = {
          id: createLocalPhotoProofId(assignment.id, now + added.length),
          assignmentId: assignment.id,
          mimeType: compressed.mimeType,
          width: compressed.width,
          height: compressed.height,
          sizeBytes: compressed.sizeBytes,
          blob: compressed.blob,
          thumbnailBlob: compressed.thumbnailBlob,
          createdAt: now + added.length
        };
        const previewUrl = URL.createObjectURL(compressed.thumbnailBlob);
        urlPoolRef.current.push(previewUrl);
        added.push({ record, previewUrl });
      }
      setNewPhotos((prev) => [...prev, ...added]);
      if (fileList.length > remainingPhotoSlots) {
        onToast?.(`Đã chọn ${remainingPhotoSlots} ảnh đầu (tối đa ${MAX_PHOTOS_PER_ASSIGNMENT} ảnh/bài).`);
      }
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Không thể xử lý ảnh này.');
    } finally {
      setCompressing(false);
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (galleryInputRef.current) galleryInputRef.current.value = '';
    }
  };

  const handleRemoveExisting = (id: string) => {
    setRemovedPhotoIds((prev) => [...prev, id]);
  };

  const handleRemoveNew = (id: string) => {
    setNewPhotos((prev) => prev.filter((item) => item.record.id !== id));
  };

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasAnyEvidence) {
      setPhotoError('Chụp ảnh bài làm hoặc nhập điểm / ghi chú để xác nhận nộp bài.');
      return;
    }
    setSaving(true);
    try {
      await onSubmit(
        assignment.id,
        {
          correctCount: validCorrect,
          totalCount: validTotal,
          manualScoreText: manualScoreText.trim() || undefined,
          errorTags: selectedTags,
          selfReflection: selfReflection.trim() || undefined
        },
        {
          newPhotos: newPhotos.map((p) => p.record),
          removedPhotoIds
        }
      );
      onClose();
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Không thể lưu bài nộp.');
    } finally {
      setSaving(false);
    }
  };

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
        <form onSubmit={handleSubmit} className="flex flex-col max-h-[92dvh]">
          {/* Grab handle */}
          <div className="pt-2.5 pb-1 flex justify-center sm:hidden shrink-0">
            <span className="w-9 h-1 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
          </div>

          {/* Header */}
          <div className="px-5 pt-2 sm:pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300">
                  {skillMeta.shortLabel}
                </span>
                {isExternal && (
                  <span
                    className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full tabular-nums ${
                      hasLinkedPoints
                        ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {hasLinkedPoints
                      ? 'Đã tính điểm tuần ✓'
                      : `${skillMeta.pointsLabel} tuần IELTS`}
                  </span>
                )}
              </div>
              <h3 id={titleId} className="text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                {assignment.title}
              </h3>
              {assignment.bookRef && (
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  📖 {assignment.bookRef}
                </p>
              )}
              {assignment.notes && (
                <p className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 rounded-xl px-2.5 py-1.5 mt-1">
                  {assignment.notes}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300 shrink-0 transition active:scale-95"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {/* Photo Proof Section */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Ảnh bài làm giấy ({totalPhotoCount}/{MAX_PHOTOS_PER_ASSIGNMENT})
                </span>
                {compressing && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    Đang nén ảnh…
                  </span>
                )}
              </div>

              {/* Hidden file inputs */}
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => void handleFilesSelected(e.target.files)}
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => void handleFilesSelected(e.target.files)}
              />

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={remainingPhotoSlots === 0 || compressing}
                  onClick={() => cameraInputRef.current?.click()}
                  className="min-h-[48px] px-3 rounded-2xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 disabled:opacity-45 border border-indigo-200/80 dark:border-indigo-800/70 text-indigo-700 dark:text-indigo-200 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
                >
                  <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Chụp ảnh</span>
                </button>
                <button
                  type="button"
                  disabled={remainingPhotoSlots === 0 || compressing}
                  onClick={() => galleryInputRef.current?.click()}
                  className="min-h-[48px] px-3 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-45 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-100 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
                >
                  <ImagePlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Chọn thư viện</span>
                </button>
              </div>

              {/* Thumbnail Grid */}
              {(visibleExistingPhotos.length > 0 || newPhotos.length > 0) && (
                <div className="grid grid-cols-3 gap-2">
                  {visibleExistingPhotos.map((item) => (
                    <div
                      key={item.record.id}
                      className="relative aspect-square rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenLightbox?.(item.record.blob, assignment.title)}
                        className="w-full h-full block"
                        aria-label="Phóng to ảnh bài làm"
                      >
                        <img
                          src={item.url}
                          alt={`Ảnh bài làm ${assignment.title}`}
                          className="w-full h-full object-cover"
                        />
                      </button>
                      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded-md bg-black/65 text-white text-[9px] font-bold tabular-nums">
                        {formatFileSizeVi(item.record.sizeBytes)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveExisting(item.record.id)}
                        aria-label="Xóa ảnh này"
                        className="absolute top-1 right-1 w-7 h-7 rounded-full bg-black/65 hover:bg-rose-600 text-white flex items-center justify-center transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}

                  {newPhotos.map((item) => (
                    <div
                      key={item.record.id}
                      className="relative aspect-square rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 border-2 border-indigo-400 dark:border-indigo-600"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenLightbox?.(item.record.blob, assignment.title)}
                        className="w-full h-full block"
                        aria-label="Xem ảnh vừa chọn"
                      >
                        <img
                          src={item.previewUrl}
                          alt="Ảnh mới chọn"
                          className="w-full h-full object-cover"
                        />
                      </button>
                      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded-md bg-indigo-600/90 text-white text-[9px] font-bold tabular-nums">
                        {formatFileSizeVi(item.record.sizeBytes)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveNew(item.record.id)}
                        aria-label="Bỏ ảnh mới chọn"
                        className="absolute top-1 right-1 w-7 h-7 rounded-full bg-black/65 hover:bg-rose-600 text-white flex items-center justify-center transition"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {missingBackupPhotoCount > 0 && (
                <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/35 px-3 py-2 rounded-xl border border-amber-200/70 dark:border-amber-800/60">
                  Có {missingBackupPhotoCount} ảnh lưu trên thiết bị đã chụp (không đồng bộ qua backup).
                </p>
              )}

              <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 leading-snug">
                <Lock className="w-3 h-3 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Ảnh được nén nhẹ & chỉ lưu riêng trên máy này, không tải lên Cloud.</span>
              </p>

              {photoError && (
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 rounded-xl border border-rose-200/70 dark:border-rose-800/60">
                  {photoError}
                </p>
              )}
            </div>

            {/* Adaptive Score Input */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Kết quả / Điểm số
                </span>
                {liveScorePreview && (
                  <span className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {liveScorePreview}
                  </span>
                )}
              </div>

              {skillMeta.supportsNumericScore ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="sub-correct" className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                        Số câu đúng
                      </label>
                      <input
                        id="sub-correct"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={correctStr}
                        onChange={(e) => setCorrectStr(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
                        placeholder="VD: 18"
                        className="w-full min-h-[44px] px-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label htmlFor="sub-total" className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                        Tổng số câu
                      </label>
                      <input
                        id="sub-total"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={totalStr}
                        onChange={(e) => setTotalStr(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
                        placeholder="VD: 40"
                        className="w-full min-h-[44px] px-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-medium text-slate-400 mr-1">Tổng nhanh:</span>
                    {QUICK_TOTAL_COUNT_PRESETS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setTotalStr(String(n))}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums border transition ${
                          totalStr === String(n)
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {n} câu
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <input
                  type="text"
                  value={manualScoreText}
                  onChange={(e) => setManualScoreText(e.target.value)}
                  maxLength={60}
                  placeholder="VD: ~5.5 · 260 từ · 38 phút"
                  aria-label="Ghi nhận điểm hoặc kết quả bài làm"
                  className="w-full min-h-[44px] px-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              )}
            </div>

            {/* Collapsible Self-Review & Error Tags */}
            <details
              open={selectedTags.length > 0 || selfReflection.length > 0}
              className="kiwi-disclosure rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 overflow-hidden"
            >
              <summary className="px-3.5 py-3 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-between gap-2 select-none">
                <span>
                  Tự soát lỗi sai & ghi chú{' '}
                  {selectedTags.length > 0 && (
                    <span className="text-indigo-600 dark:text-indigo-400">
                      ({selectedTags.length})
                    </span>
                  )}
                </span>
                <ChevronDown className="disclosure-chevron w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              </summary>
              <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-slate-200/60 dark:border-slate-700/60">
                <div className="flex flex-wrap gap-1.5">
                  {errorTagsPool.map((tag) => {
                    const active = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition active:scale-95 ${
                          active
                            ? 'bg-amber-500 border-amber-500 text-white'
                            : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
                <textarea
                  rows={2}
                  value={selfReflection}
                  onChange={(e) => setSelfReflection(e.target.value)}
                  maxLength={320}
                  placeholder="Ghi ngắn lỗi cần tránh lần sau hoặc từ mới rút ra..."
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                />
              </div>
            </details>
          </div>

          {/* Sticky Footer */}
          <div
            style={{ paddingBottom: 'max(14px, var(--sab))' }}
            className="px-5 pt-3 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2 shrink-0"
          >
            <button
              type="submit"
              disabled={saving || compressing}
              className="w-full min-h-[48px] rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-extrabold inline-flex items-center justify-center gap-1.5 shadow-sm transition active:scale-[0.98]"
            >
              <Check className="w-4 h-4" strokeWidth={2.8} aria-hidden="true" />
              <span>
                {saving
                  ? 'Đang lưu...'
                  : isAlreadyDone
                    ? 'Lưu cập nhật'
                    : isExternal
                      ? 'Hoàn thành & Nộp bài'
                      : 'Đánh dấu hoàn thành'}
              </span>
            </button>

            {isAlreadyDone && onReopen && (
              <button
                type="button"
                onClick={async () => {
                  await onReopen(assignment.id);
                  onClose();
                }}
                className="w-full min-h-[38px] rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 inline-flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Mở lại trạng thái chưa xong</span>
              </button>
            )}
          </div>
        </form>
      )}
    </dialog>
  );
}
