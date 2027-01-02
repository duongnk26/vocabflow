import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckSquare, FileUp, Sparkles, Square } from 'lucide-react';
import { getLoadedCatalog } from '../data/catalogLoader';
import { isCustomDeckId } from '../domain/customDecks';
import { inferDeck } from '../domain/deckHelpers';
import {
  detectImportFormat,
  parseSmartImport,
  type ImportFormat,
  type ParsedImportRow
} from '../domain/importParser';
import type { BuiltInDeckId, CustomDeck, DeckId, EffectiveCard } from '../types/vocab';

interface BulkModalProps {
  open: boolean;
  cards: EffectiveCard[];
  customDecks: CustomDeck[];
  defaultDeck?: DeckId;
  onClose: () => void;
  onEnsureCatalogLoaded: () => Promise<void>;
  onCreateDeck: (name: string) => Promise<CustomDeck>;
  onSubmitEntries: (entries: ParsedImportRow[], deck: DeckId) => Promise<void>;
}

const CREATE_NEW_DECK_VALUE = '__create_new_deck__';

const FORMAT_LABELS: Record<ImportFormat, string> = {
  pipe: 'Cú pháp |',
  tsv: 'Quizlet / TSV (Tab)',
  csv: 'CSV (Dấu phẩy)',
  word_list: 'Danh sách từ đơn'
};

const SOURCE_BADGE: Record<BuiltInDeckId, string> = {
  ielts4to6: 'IELTS',
  ielts6to65: 'IELTS 6.5',
  oxford3000: 'Oxford',
  grade11: 'Anh 11'
};

function defaultTagForDeck(deck: DeckId): string {
  if (deck === 'grade11') return 'Unit 1';
  if (deck === 'ielts4to6') return 'IELTS: Education';
  if (deck === 'ielts6to65') return 'IELTS 6.5: Hedging & Stance';
  if (isCustomDeckId(deck)) return 'general';
  return 'Oxford 3000: Core';
}

export function BulkModal({
  open,
  cards,
  customDecks,
  defaultDeck,
  onClose,
  onEnsureCatalogLoaded,
  onCreateDeck,
  onSubmitEntries
}: BulkModalProps) {
  const [step, setStep] = useState<'input' | 'preview'>('input');
  const [text, setText] = useState('');
  const [deckSelection, setDeckSelection] = useState<string>(defaultDeck || 'ielts4to6');
  const [newDeckName, setNewDeckName] = useState('');
  const [tag, setTag] = useState(() => defaultTagForDeck(defaultDeck || 'ielts4to6'));
  const [autoFill, setAutoFill] = useState(true);
  const [catalogReady, setCatalogReady] = useState(false);
  const [detectedFormat, setDetectedFormat] = useState<ImportFormat>('word_list');
  const [previewRows, setPreviewRows] = useState<ParsedImportRow[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const nextDeck = defaultDeck || 'ielts4to6';
    setStep('input');
    setDeckSelection(nextDeck);
    setNewDeckName('');
    setTag(defaultTagForDeck(nextDeck));
    setPreviewRows([]);
    setSubmitting(false);

    let active = true;
    void onEnsureCatalogLoaded().then(() => {
      if (active) setCatalogReady(true);
    });
    return () => {
      active = false;
    };
  }, [open, defaultDeck, onEnsureCatalogLoaded]);

  const liveSummary = useMemo(() => {
    const trimmed = text.trim();
    if (!trimmed) return null;
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    return {
      format: detectImportFormat(trimmed),
      lineCount: lines.length
    };
  }, [text]);

  const existingWordsInSelectedDeck = useMemo(() => {
    if (deckSelection === CREATE_NEW_DECK_VALUE) return new Set<string>();
    return new Set(
      cards
        .filter((c) => inferDeck(c) === deckSelection)
        .map((c) => c.word.trim().toLowerCase())
    );
  }, [cards, deckSelection]);

  const targetDeckLabel = useMemo(() => {
    if (deckSelection === CREATE_NEW_DECK_VALUE) {
      return newDeckName.trim() || 'Bộ từ mới';
    }
    if (deckSelection === 'ielts4to6') return 'IELTS 4.0 → 6.0';
    if (deckSelection === 'ielts6to65') return 'IELTS 6.0 → 6.5';
    if (deckSelection === 'oxford3000') return 'Oxford 3000';
    if (deckSelection === 'grade11') return 'Tiếng Anh 11';
    const found = customDecks.find((d) => d.id === deckSelection);
    return found ? found.name : 'Bộ từ tùy chỉnh';
  }, [customDecks, deckSelection, newDeckName]);

  if (!open) return null;

  const handleFileUpload = async (file: File) => {
    try {
      const content = await file.text();
      setText(content);
    } catch {
      // ignore file read errors
    }
  };

  const handleGoToPreview = async () => {
    if (!text.trim()) return;
    if (!catalogReady) {
      await onEnsureCatalogLoaded();
      setCatalogReady(true);
    }
    const parsed = parseSmartImport(text, {
      catalog: getLoadedCatalog(),
      defaultTag: tag,
      existingWordsInDeck: existingWordsInSelectedDeck,
      autoFill
    });
    setDetectedFormat(parsed.format);
    setPreviewRows(parsed.rows);
    setStep('preview');
  };

  const toggleRow = (id: string) => {
    setPreviewRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        if (!row.meaning.trim()) return row;
        return { ...row, selected: !row.selected };
      })
    );
  };

  const updateRowMeaning = (id: string, nextMeaning: string) => {
    setPreviewRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const trimmed = nextMeaning.trim();
        return {
          ...row,
          meaning: nextMeaning,
          needsMeaning: trimmed.length === 0,
          selected: trimmed.length > 0 && !row.isDuplicateInDeck && !row.isDuplicateInBatch
        };
      })
    );
  };

  const selectAllValid = (select: boolean) => {
    setPreviewRows((prev) =>
      prev.map((row) => ({
        ...row,
        selected: select ? row.meaning.trim().length > 0 && !row.isDuplicateInBatch : false
      }))
    );
  };

  const selectedRows = previewRows.filter((r) => r.selected && r.meaning.trim().length > 0);
  const autoFilledCount = previewRows.filter((r) => r.autoFilledFields.length > 0).length;
  const duplicateCount = previewRows.filter((r) => r.isDuplicateInDeck || r.isDuplicateInBatch).length;
  const missingMeaningCount = previewRows.filter((r) => r.meaning.trim().length === 0).length;

  const canConfirmImport =
    !submitting &&
    selectedRows.length > 0 &&
    (deckSelection !== CREATE_NEW_DECK_VALUE || newDeckName.trim().length > 0);

  const handleConfirmImport = async () => {
    if (!canConfirmImport) return;
    setSubmitting(true);
    try {
      let targetDeckId: DeckId;
      if (deckSelection === CREATE_NEW_DECK_VALUE) {
        const created = await onCreateDeck(newDeckName.trim());
        targetDeckId = created.id;
      } else {
        targetDeckId = deckSelection as DeckId;
      }
      await onSubmitEntries(selectedRows, targetDeckId);
      setText('');
      setPreviewRows([]);
      setStep('input');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        style={{ paddingBottom: 'max(16px, var(--sab))' }}
        className="sheet-enter w-full max-w-[480px] max-h-[92dvh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-5 flex flex-col shadow-2xl border-t sm:border border-slate-200 dark:border-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2">
            {step === 'preview' && (
              <button
                type="button"
                onClick={() => setStep('input')}
                aria-label="Quay lại"
                className="p-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <h3 className="text-base font-extrabold">
              {step === 'input' ? 'Import thông minh hàng loạt' : 'Xem trước & Chọn từ nhập'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
          >
            ✕
          </button>
        </div>

        {step === 'input' ? (
          <>
            <div className="py-3 space-y-3 overflow-y-auto flex-1 min-h-0">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Hỗ trợ <strong>Quizlet (Tab)</strong>, <strong>CSV</strong>,{' '}
                  <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-indigo-600 dark:text-indigo-400">
                    từ | nghĩa
                  </code>{' '}
                  hoặc dán danh sách <strong>từ tiếng Anh</strong> để tự điền offline.
                </p>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold cursor-pointer transition active:scale-95">
                  <FileUp className="w-3.5 h-3.5" />
                  <span>Tải file .csv / .tsv / .txt</span>
                  <input
                    type="file"
                    accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFileUpload(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              <textarea
                rows={6}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={
                  'Dán danh sách từ đề Cambridge (mỗi dòng 1 từ):\nalleviate\ndeteriorate\nurbanisation\n\nHoặc Quizlet (Tab) / CSV / dấu |:\nmitigate | làm giảm nhẹ | Policies mitigate climate risks.'
                }
                className="w-full p-3.5 rounded-2xl bg-slate-100 dark:bg-slate-800 text-sm font-mono outline-none focus:ring-2 focus:ring-indigo-500"
              />

              {liveSummary && (
                <div className="flex items-center justify-between text-[11px] px-3 py-1.5 rounded-xl bg-slate-100/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                  <span>
                    Nhận diện: <strong>{FORMAT_LABELS[liveSummary.format]}</strong>
                  </span>
                  <span>
                    <strong>{liveSummary.lineCount}</strong> dòng
                  </span>
                </div>
              )}

              <label className="flex items-center gap-2.5 p-2.5 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoFill}
                  onChange={(e) => setAutoFill(e.target.checked)}
                  className="w-4 h-4 accent-indigo-600 rounded"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Tự động điền từ kho từ điển offline</span>
                  </div>
                  <div className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
                    Điền sẵn loại từ, IPA, nghĩa, ví dụ & collocations từ IELTS / Oxford 3000
                  </div>
                </div>
              </label>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Bộ từ đích (Deck)
                </label>
                <select
                  value={deckSelection}
                  onChange={(e) => {
                    const next = e.target.value;
                    setDeckSelection(next);
                    if (next !== CREATE_NEW_DECK_VALUE) {
                      setTag(defaultTagForDeck(next as DeckId));
                    } else {
                      setTag('Cambridge IELTS');
                    }
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-semibold outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value={CREATE_NEW_DECK_VALUE}>➕ Tạo bộ từ mới ngay...</option>
                  {customDecks.length > 0 && (
                    <optgroup label="Bộ từ của tôi">
                      {customDecks.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.icon} {d.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="Kho từ chuẩn">
                    <option value="ielts4to6">🎯 IELTS 4.0 → 6.0</option>
                    <option value="ielts6to65">🚀 IELTS 6.0 → 6.5</option>
                    <option value="oxford3000">🌍 Oxford 3000</option>
                    <option value="grade11">📘 Tiếng Anh 11</option>
                  </optgroup>
                </select>

                {deckSelection === CREATE_NEW_DECK_VALUE && (
                  <input
                    type="text"
                    value={newDeckName}
                    onChange={(e) => setNewDeckName(e.target.value)}
                    placeholder="Tên bộ từ mới (vd: Cambridge 18 — Reading)"
                    className="mt-2 w-full px-3.5 py-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-sm font-semibold outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Tag chủ đề chung cho đợt này
                </label>
                <input
                  type="text"
                  value={tag}
                  onChange={(e) => setTag(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm outline-none"
                />
              </div>
            </div>

            <div className="pt-2 flex gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 font-semibold text-sm"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={!text.trim()}
                onClick={() => void handleGoToPreview()}
                className="flex-[2] py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-sm shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
              >
                Xem trước & Tự động điền →
              </button>
            </div>
          </>
        ) : (
          <>
            {/* Preview Step */}
            <div className="py-2.5 space-y-2 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="flex items-center justify-between gap-2 flex-wrap text-[11px]">
                <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-200">
                  {FORMAT_LABELS[detectedFormat]}
                </span>
                <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 font-semibold">
                  <span className="text-indigo-600 dark:text-indigo-400">
                    Chọn: {selectedRows.length}/{previewRows.length}
                  </span>
                  {autoFilledCount > 0 && <span>• ✨ {autoFilledCount}</span>}
                  {duplicateCount > 0 && <span className="text-amber-600">• Trùng: {duplicateCount}</span>}
                  {missingMeaningCount > 0 && (
                    <span className="text-rose-600">• Thiếu nghĩa: {missingMeaningCount}</span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Đích: <strong className="text-slate-800 dark:text-slate-100">{targetDeckLabel}</strong>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => selectAllValid(true)}
                    className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Chọn tất cả
                  </button>
                  <span className="text-slate-300 dark:text-slate-700">|</span>
                  <button
                    type="button"
                    onClick={() => selectAllValid(false)}
                    className="text-[11px] font-semibold text-slate-500 hover:underline"
                  >
                    Bỏ chọn
                  </button>
                </div>
              </div>
            </div>

            <div className="py-2.5 space-y-2 overflow-y-auto flex-1 min-h-0">
              {previewRows.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  Không phân tích được từ nào hợp lệ. Hãy quay lại kiểm tra định dạng.
                </div>
              ) : (
                previewRows.map((row) => {
                  const hasMeaning = row.meaning.trim().length > 0;
                  return (
                    <div
                      key={row.id}
                      className={`p-2.5 rounded-2xl border transition ${
                        row.selected
                          ? 'bg-indigo-50/40 dark:bg-indigo-950/20 border-indigo-200/80 dark:border-indigo-800/60'
                          : 'bg-slate-50/70 dark:bg-slate-800/50 border-slate-200/70 dark:border-slate-700/60 opacity-85'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <button
                          type="button"
                          disabled={!hasMeaning}
                          onClick={() => toggleRow(row.id)}
                          aria-label={`Chọn ${row.word}`}
                          className="mt-0.5 text-indigo-600 dark:text-indigo-400 disabled:opacity-35 shrink-0"
                        >
                          {row.selected ? (
                            <CheckSquare className="w-4 h-4" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400" />
                          )}
                        </button>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                              {row.word}
                            </span>
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 text-slate-500">
                              {row.pos}
                            </span>
                            {row.ipa && (
                              <span className="text-[10px] font-mono text-slate-400">{row.ipa}</span>
                            )}
                            {row.catalogSource && row.autoFilledFields.length > 0 && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                                ✨ {SOURCE_BADGE[row.catalogSource]}
                              </span>
                            )}
                            {row.collocations && row.collocations.length > 0 && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300">
                                +{row.collocations.length} cụm từ
                              </span>
                            )}
                            {(row.isDuplicateInDeck || row.isDuplicateInBatch) && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
                                {row.isDuplicateInDeck ? 'Đã có trong deck' : 'Trùng dòng'}
                              </span>
                            )}
                          </div>

                          {row.needsMeaning ? (
                            <input
                              type="text"
                              value={row.meaning}
                              onChange={(e) => updateRowMeaning(row.id, e.target.value)}
                              placeholder="Từ ngoài kho — nhập nhanh nghĩa tiếng Việt..."
                              className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          ) : (
                            <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                              {row.meaning}
                            </div>
                          )}

                          {row.exampleEn && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate italic">
                              "{row.exampleEn}"
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="pt-2 flex gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setStep('input')}
                className="flex-1 py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 font-semibold text-sm"
              >
                ← Sửa lại
              </button>
              <button
                type="button"
                disabled={!canConfirmImport}
                onClick={() => void handleConfirmImport()}
                className="flex-[2] py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-sm shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
              >
                {submitting
                  ? 'Đang nhập...'
                  : `Nhập ${selectedRows.length} từ vào kho`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
