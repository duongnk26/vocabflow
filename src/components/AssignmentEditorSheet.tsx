import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import {
  addDaysToStudyDate,
  ASSIGNMENT_SKILL_META,
  ASSIGNMENT_SKILL_ORDER,
  buildDefaultAssignmentTitle,
  formatDueDateLabelVi,
  formatStudyDateShortVi,
  getIsoWeekSundayDate,
  materializeWeeklyPreset,
  QUICK_BOOK_REFS,
  QUICK_DURATION_MINUTES,
  WEEKLY_ASSIGNMENT_PRESETS,
  type CreateStudyAssignmentInput,
  type WeeklyPresetId
} from '../domain/studyAssignments';
import type {
  AssignmentSkillId,
  AssignmentSourceType,
  AssignmentSubmissionMode,
  StudyAssignment
} from '../types/vocab';

interface AssignmentEditorSheetProps {
  open: boolean;
  initialMode?: 'create' | 'preset';
  editingAssignment?: StudyAssignment | null;
  studyDateStr: string;
  onClose: () => void;
  onSaveSingle: (input: CreateStudyAssignmentInput) => Promise<void>;
  onSaveBulk: (inputs: CreateStudyAssignmentInput[]) => Promise<void>;
}

const DAY_NAMES_VI = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export function AssignmentEditorSheet({
  open,
  initialMode = 'create',
  editingAssignment = null,
  studyDateStr,
  onClose,
  onSaveSingle,
  onSaveBulk
}: AssignmentEditorSheetProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  const [mode, setMode] = useState<'create' | 'preset'>(initialMode);
  const [sourceType, setSourceType] = useState<AssignmentSourceType>('external_book');
  const [submissionMode, setSubmissionMode] = useState<AssignmentSubmissionMode>('photo_proof');
  const [skill, setSkill] = useState<AssignmentSkillId>('reading');
  const [bookRef, setBookRef] = useState('');
  const [title, setTitle] = useState('');
  const [targetMinutes, setTargetMinutes] = useState(20);
  const [dueDate, setDueDate] = useState(studyDateStr);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [presetId, setPresetId] = useState<WeeklyPresetId>('phase1');
  const [selectedPresetKeys, setSelectedPresetKeys] = useState<Set<string>>(new Set());

  const presetItems = useMemo(
    () => materializeWeeklyPreset(presetId, studyDateStr),
    [presetId, studyDateStr]
  );

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setSaving(false);

    if (editingAssignment) {
      setMode('create');
      setSourceType(editingAssignment.sourceType);
      setSubmissionMode(editingAssignment.submissionMode);
      setSkill(editingAssignment.skill);
      setBookRef(editingAssignment.bookRef ?? '');
      setTitle(editingAssignment.title);
      setTargetMinutes(editingAssignment.targetMinutes);
      setDueDate(editingAssignment.dueDate);
      setNotes(editingAssignment.notes ?? '');
    } else {
      setMode(initialMode);
      setSourceType('external_book');
      setSubmissionMode('answer_sheet');
      setSkill('reading');
      setBookRef('Cambridge 18');
      setTitle('');
      setTargetMinutes(40);
      setDueDate(studyDateStr);
      setNotes('');
    }
  }, [open, initialMode, editingAssignment, studyDateStr]);

  // Select all items whenever user switches preset phase
  useEffect(() => {
    const preset = WEEKLY_ASSIGNMENT_PRESETS.find((p) => p.id === presetId);
    if (preset) {
      setSelectedPresetKeys(new Set(preset.items.map((item) => item.key)));
    }
  }, [presetId, open]);

  // Native <dialog> sync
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

  const tomorrowDate = addDaysToStudyDate(studyDateStr, 1);
  const sundayDate = getIsoWeekSundayDate(studyDateStr);
  const titlePlaceholder = buildDefaultAssignmentTitle(skill, sourceType, bookRef);
  const activePreset =
    WEEKLY_ASSIGNMENT_PRESETS.find((p) => p.id === presetId) ?? WEEKLY_ASSIGNMENT_PRESETS[0];

  const handleSaveSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      setFormError('Vui lòng chọn ngày hạn hợp lệ.');
      return;
    }
    setFormError(null);
    setSaving(true);
    try {
      const resolvedSubmissionMode: AssignmentSubmissionMode =
        sourceType === 'in_app'
          ? 'in_app'
          : (skill === 'reading' || skill === 'listening') && submissionMode === 'answer_sheet'
            ? 'answer_sheet'
            : 'photo_proof';

      await onSaveSingle({
        id: editingAssignment?.id,
        title: title.trim() || titlePlaceholder,
        skill,
        sourceType,
        submissionMode: resolvedSubmissionMode,
        bookRef: sourceType === 'external_book' ? bookRef.trim() || undefined : undefined,
        targetMinutes,
        dueDate,
        notes: notes.trim() || undefined
      });
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể lưu bài tập.');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePresetKey = (key: string) => {
    setSelectedPresetKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleApplyPreset = async () => {
    const chosen = presetItems.filter((item) => selectedPresetKeys.has(item.presetKey));
    if (chosen.length === 0) {
      setFormError('Hãy chọn ít nhất 1 bài để thêm vào tuần này.');
      return;
    }
    setFormError(null);
    setSaving(true);
    try {
      await onSaveBulk(chosen);
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể thêm lịch mẫu.');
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
      className="study-sheet-dialog m-0 mt-auto sm:m-auto w-full max-w-[480px] max-h-[90dvh] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl p-0 overflow-hidden"
    >
      {open && (
        <div className="flex flex-col max-h-[90dvh]">
          {/* Grab handle */}
          <div className="pt-2.5 pb-1 flex justify-center sm:hidden shrink-0">
            <span className="w-9 h-1 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
          </div>

          {/* Header */}
          <div className="px-5 pt-2 sm:pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
            <h3 id={titleId} className="text-base font-extrabold text-slate-900 dark:text-white">
              {editingAssignment ? 'Sửa bài tập' : 'Giao bài tập'}
            </h3>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300 transition active:scale-95"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Segmented tabs (hidden when editing existing item) */}
          {!editingAssignment && (
            <div className="px-5 pt-3 shrink-0">
              <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/90 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setMode('create');
                  }}
                  className={`min-h-[38px] rounded-xl text-xs font-extrabold transition ${
                    mode === 'create'
                      ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-200 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Tạo 1 bài
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setMode('preset');
                  }}
                  className={`min-h-[38px] rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1 transition ${
                    mode === 'preset'
                      ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-200 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                  <span>Nạp lịch mẫu tuần</span>
                </button>
              </div>
            </div>
          )}

          {/* Body */}
          {mode === 'create' ? (
            <form onSubmit={handleSaveSingle} className="flex flex-col flex-1 min-h-0">
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                {/* Source Type */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Nguồn bài tập
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSourceType('external_book')}
                      className={`min-h-[44px] px-3 rounded-2xl border text-xs font-extrabold transition active:scale-[0.98] ${
                        sourceType === 'external_book'
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-400 dark:border-indigo-700 text-indigo-700 dark:text-indigo-200'
                          : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      📖 Sách / Giấy ngoài
                    </button>
                    <button
                      type="button"
                      onClick={() => setSourceType('in_app')}
                      className={`min-h-[44px] px-3 rounded-2xl border text-xs font-extrabold transition active:scale-[0.98] ${
                        sourceType === 'in_app'
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-400 dark:border-indigo-700 text-indigo-700 dark:text-indigo-200'
                          : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      📱 Bài trong app
                    </button>
                  </div>
                </div>

                {/* Skill chips */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Kỹ năng
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {ASSIGNMENT_SKILL_ORDER.map((id) => {
                      const meta = ASSIGNMENT_SKILL_META[id];
                      const active = skill === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            setSkill(id);
                            if (sourceType === 'external_book') {
                              setSubmissionMode(
                                id === 'reading' || id === 'listening'
                                  ? 'answer_sheet'
                                  : 'photo_proof'
                              );
                            }
                            if (!editingAssignment) {
                              setTargetMinutes(
                                sourceType === 'external_book'
                                  ? id === 'reading' || id === 'listening'
                                    ? 40
                                    : id === 'writing'
                                      ? 45
                                      : meta.defaultMinutes
                                  : meta.defaultMinutes
                              );
                            }
                          }}
                          className={`min-h-[38px] px-3 rounded-xl border text-xs font-bold transition active:scale-95 ${
                            active
                              ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                              : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {meta.shortLabel}
                          {sourceType === 'in_app' && (
                            <span className="opacity-75 ml-1 tabular-nums">{meta.pointsLabel}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Book ref quick chips (only for external_book) */}
                {sourceType === 'external_book' && (
                  <div className="space-y-2">
                    <label
                      htmlFor="asg-book-ref"
                      className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block"
                    >
                      Tài liệu / Sách
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_BOOK_REFS.map((ref) => {
                        const active = bookRef === ref;
                        return (
                          <button
                            key={ref}
                            type="button"
                            onClick={() => setBookRef(active ? '' : ref)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                              active
                                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {ref}
                          </button>
                        );
                      })}
                    </div>
                    <input
                      id="asg-book-ref"
                      type="text"
                      value={bookRef}
                      onChange={(e) => setBookRef(e.target.value)}
                      maxLength={80}
                      placeholder="VD: Cambridge 21 · Test 1 · Passage 1–2"
                      className="w-full min-h-[44px] px-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />

                    {(skill === 'reading' || skill === 'listening') && (
                      <div className="pt-1 space-y-1.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                          Hình thức nộp bài
                        </span>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setSubmissionMode('photo_proof')}
                            className={`min-h-[40px] px-2.5 rounded-xl border text-xs font-extrabold transition ${
                              submissionMode === 'photo_proof'
                                ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-400 dark:border-indigo-700 text-indigo-700 dark:text-indigo-200'
                                : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            📷 Chụp ảnh
                          </button>
                          <button
                            type="button"
                            onClick={() => setSubmissionMode('answer_sheet')}
                            className={`min-h-[40px] px-2.5 rounded-xl border text-xs font-extrabold transition ${
                              submissionMode === 'answer_sheet'
                                ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-400 dark:border-indigo-700 text-indigo-700 dark:text-indigo-200'
                                : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            📝 Phiếu trả lời
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Title */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="asg-title"
                    className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block"
                  >
                    Tên nhiệm vụ (tùy chọn — bỏ trống tự điền)
                  </label>
                  <input
                    id="asg-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={120}
                    placeholder={titlePlaceholder}
                    className="w-full min-h-[44px] px-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                {/* Duration & Due date */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Thời lượng dự kiến
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_DURATION_MINUTES.map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setTargetMinutes(mins)}
                        className={`min-h-[36px] px-3 rounded-xl text-xs font-bold tabular-nums border transition ${
                          targetMinutes === mins
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {mins}p
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="asg-due-date"
                    className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block"
                  >
                    Hạn làm bài
                  </label>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[
                      { label: 'Hôm nay', value: studyDateStr },
                      { label: 'Ngày mai', value: tomorrowDate },
                      { label: `Chủ Nhật (${formatStudyDateShortVi(sundayDate)})`, value: sundayDate }
                    ].map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() => setDueDate(chip.value)}
                        className={`min-h-[36px] px-3 rounded-xl text-xs font-bold border transition ${
                          dueDate === chip.value
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                  <input
                    id="asg-due-date"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                {/* Optional note */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="asg-notes"
                    className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block"
                  >
                    Dặn dò ngắn (tùy chọn)
                  </label>
                  <textarea
                    id="asg-notes"
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    maxLength={240}
                    placeholder="VD: Chụp cả bảng paraphrase sau khi làm xong."
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                  />
                </div>

                {formError && (
                  <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 rounded-xl border border-rose-200/70 dark:border-rose-800/60">
                    {formError}
                  </p>
                )}
              </div>

              <div
                style={{ paddingBottom: 'max(14px, var(--sab))' }}
                className="px-5 pt-3 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0"
              >
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full min-h-[48px] rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-extrabold shadow-sm transition active:scale-[0.98]"
                >
                  {saving
                    ? 'Đang lưu...'
                    : editingAssignment
                      ? 'Lưu thay đổi'
                      : 'Giao bài tập'}
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-col flex-1 min-h-0">
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3.5">
                <div className="grid grid-cols-3 gap-1.5">
                  {WEEKLY_ASSIGNMENT_PRESETS.map((preset) => {
                    const active = preset.id === presetId;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setPresetId(preset.id)}
                        className={`p-2 rounded-2xl border text-center transition ${
                          active
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-400 dark:border-indigo-700 text-indigo-700 dark:text-indigo-200'
                            : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <div className="text-[11px] font-extrabold leading-tight">
                          {preset.label.split(' · ')[0]}
                        </div>
                        <div className="text-[10px] font-semibold opacity-75 mt-0.5">
                          {preset.periodLabel}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 rounded-2xl px-3 py-2.5 border border-slate-200/70 dark:border-slate-700/70 leading-relaxed">
                  <strong>{activePreset.label}:</strong> {activePreset.description}
                </p>

                <div className="space-y-2">
                  {presetItems.map((item, idx) => {
                    const checked = selectedPresetKeys.has(item.presetKey);
                    const dayLabel = DAY_NAMES_VI[activePreset.items[idx]?.dayOffset ?? 0];
                    return (
                      <button
                        key={item.presetKey}
                        type="button"
                        onClick={() => handleTogglePresetKey(item.presetKey)}
                        className={`w-full p-3 rounded-2xl border text-left flex items-start gap-3 transition active:scale-[0.99] ${
                          checked
                            ? 'bg-indigo-50/60 dark:bg-indigo-950/35 border-indigo-300 dark:border-indigo-700/80'
                            : 'bg-white dark:bg-slate-800/50 border-slate-200/80 dark:border-slate-700/70 opacity-70'
                        }`}
                      >
                        <span
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
                            checked
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'border-slate-300 dark:border-slate-600'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" strokeWidth={3} aria-hidden="true" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                            {item.title}
                          </div>
                          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                            {dayLabel} ({formatDueDateLabelVi(item.dueDate, studyDateStr)}) ·{' '}
                            {item.sourceType === 'external_book' ? '📖 Sách ngoài' : '📱 Trong app'} ·{' '}
                            {item.targetMinutes}p
                            {item.sourceType === 'external_book' && (item.targetMinutes ?? 0) >= 30
                              ? ' · 🏆 Cúp'
                              : ''}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {formError && (
                  <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                    {formError}
                  </p>
                )}
              </div>

              <div
                style={{ paddingBottom: 'max(14px, var(--sab))' }}
                className="px-5 pt-3 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0"
              >
                <button
                  type="button"
                  disabled={saving || selectedPresetKeys.size === 0}
                  onClick={() => void handleApplyPreset()}
                  className="w-full min-h-[48px] rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-extrabold shadow-sm transition active:scale-[0.98]"
                >
                  {saving
                    ? 'Đang thêm...'
                    : `Thêm ${selectedPresetKeys.size} bài vào tuần này`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}
