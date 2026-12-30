import { useEffect, useId, useRef } from 'react';
import { Check, FolderPlus, Headphones, Layers, RefreshCw, Shuffle, X } from 'lucide-react';
import { CATALOG_EXPECTED_COUNTS } from '../data/catalogCore';
import {
  GLOBAL_SUCCESS_11_UNITS,
  IELTS_4_TO_6_TOPICS,
  OXFORD_3000_LEVELS
} from '../data/decks';
import {
  computeDeckDueCounts,
  extractCustomDeckTags,
  inferDeck,
  matchesUnitFilter
} from '../domain/deckHelpers';
import type { BuiltInDeckId, CustomDeck, DeckId, EffectiveCard } from '../types/vocab';

interface StudyScopeSheetProps {
  open: boolean;
  cards: EffectiveCard[];
  customDecks: CustomDeck[];
  activeDeckId: DeckId;
  activeUnitFilter: string;
  practiceMode: boolean;
  rolloverHour: number;
  nowTick: number;
  onClose: () => void;
  onSelectDeck: (deckId: DeckId) => void;
  onSelectUnit: (unitId: string) => void;
  onOpenDeckPicker: () => void;
  onStartParaphrase: () => void;
  onStartLexicalDrill: () => void;
  onStartListeningDrill: () => void;
  onStartPractice: () => void;
}

const BUILT_IN_DECKS: Array<{
  id: BuiltInDeckId;
  icon: string;
  label: string;
}> = [
  { id: 'ielts4to6', icon: '🎯', label: 'IELTS 4.0–6.0' },
  { id: 'oxford3000', icon: '🌍', label: 'Oxford 3000' },
  { id: 'grade11', icon: '📘', label: 'Tiếng Anh 11' }
];

export function StudyScopeSheet({
  open,
  cards,
  customDecks,
  activeDeckId,
  activeUnitFilter,
  practiceMode,
  rolloverHour,
  nowTick,
  onClose,
  onSelectDeck,
  onSelectUnit,
  onOpenDeckPicker,
  onStartParaphrase,
  onStartLexicalDrill,
  onStartListeningDrill,
  onStartPractice
}: StudyScopeSheetProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  // Sync React open state with native <dialog> showModal()/close()
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Progressive enhancement fallback for light-dismiss when closedby="any" isn't supported (e.g. Safari)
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
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const deckCards = cards.filter((c) => inferDeck(c) === activeDeckId);
  const deckDueCounts = computeDeckDueCounts(deckCards, nowTick, rolloverHour);

  const subGroups =
    activeDeckId === 'grade11'
      ? GLOBAL_SUCCESS_11_UNITS
      : activeDeckId === 'ielts4to6'
        ? IELTS_4_TO_6_TOPICS
        : activeDeckId === 'oxford3000'
          ? OXFORD_3000_LEVELS
          : extractCustomDeckTags(deckCards);

  const subGroupTitle =
    activeDeckId === 'grade11'
      ? 'Chọn Unit'
      : activeDeckId === 'ielts4to6'
        ? 'Chọn Chủ đề IELTS'
        : activeDeckId === 'oxford3000'
          ? 'Chọn Cấp độ CEFR'
          : 'Lọc theo nhãn (Tag)';

  const getDeckStats = (deckId: DeckId) => {
    const list = cards.filter((c) => inferDeck(c) === deckId);
    return computeDeckDueCounts(list, nowTick, rolloverHour);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = '';
        }
        if (open) onClose();
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="study-sheet-dialog m-0 mt-auto sm:m-auto w-full max-w-[480px] max-h-[86dvh] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl p-0 overflow-hidden"
    >
      {open && (
        <div
          style={{ paddingBottom: 'max(16px, var(--sab))' }}
          className="flex flex-col max-h-[86dvh]"
        >
          {/* Sheet grab handle (mobile visual cue) */}
          <div className="pt-2.5 pb-1 flex justify-center sm:hidden shrink-0">
            <span className="w-9 h-1 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
          </div>

          {/* Header */}
          <div className="px-5 pt-2 sm:pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
            <h1 id={titleId} className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
              Bộ từ & Chế độ học
            </h1>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300 transition active:scale-95"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 no-scrollbar">
            {/* Section 1: Decks */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Bộ từ vựng
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDeckPicker();
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline py-1"
                >
                  <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Quản lý / Tạo bộ</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-1.5">
                {BUILT_IN_DECKS.map((deck) => {
                  const counts = getDeckStats(deck.id);
                  const total = counts.total || CATALOG_EXPECTED_COUNTS[deck.id];
                  const active = activeDeckId === deck.id;
                  return (
                    <button
                      key={deck.id}
                      type="button"
                      onClick={() => onSelectDeck(deck.id)}
                      className={`w-full px-3.5 py-2.5 rounded-2xl border text-left flex items-center justify-between gap-2.5 transition active:scale-[0.99] ${
                        active
                          ? 'bg-indigo-50/80 dark:bg-indigo-950/45 border-indigo-400 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                          : 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700/70 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className="text-lg leading-none shrink-0" aria-hidden="true">
                          {deck.icon}
                        </span>
                        <span className="text-sm font-bold truncate">{deck.label}</span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-semibold opacity-80">
                          {counts.dueTotal}/{total}
                        </span>
                        {active && <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />}
                      </span>
                    </button>
                  );
                })}

                {customDecks.map((deck) => {
                  const counts = getDeckStats(deck.id);
                  const active = activeDeckId === deck.id;
                  return (
                    <button
                      key={deck.id}
                      type="button"
                      onClick={() => onSelectDeck(deck.id)}
                      className={`w-full px-3.5 py-2.5 rounded-2xl border text-left flex items-center justify-between gap-2.5 transition active:scale-[0.99] ${
                        active
                          ? 'bg-indigo-50/80 dark:bg-indigo-950/45 border-indigo-400 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                          : 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700/70 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className="text-lg leading-none shrink-0" aria-hidden="true">
                          {deck.icon}
                        </span>
                        <span className="text-sm font-bold truncate">{deck.name}</span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-semibold opacity-80">
                          {counts.dueTotal}/{counts.total}
                        </span>
                        {active && <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Section 2: Units / Topics / Levels */}
            <section className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {subGroupTitle}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onSelectUnit('all');
                    onClose();
                  }}
                  className={`px-3 py-2 rounded-xl text-xs font-bold transition active:scale-95 ${
                    activeUnitFilter === 'all'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  Tất cả ({deckDueCounts.dueTotal}/{deckDueCounts.total})
                </button>
                {subGroups.map((u) => {
                  const unitCards = deckCards.filter((c) => matchesUnitFilter(c, u.id));
                  if (unitCards.length === 0) return null;
                  const unitCounts = computeDeckDueCounts(unitCards, nowTick, rolloverHour);
                  const active = activeUnitFilter === u.id;
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        onSelectUnit(u.id);
                        onClose();
                      }}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold transition active:scale-95 ${
                        active
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {u.label} ({unitCounts.dueTotal}/{unitCounts.total})
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Section 3: Secondary Drills & Practice */}
            <section className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Luyện tập chuyên sâu
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartParaphrase();
                  }}
                  className="p-3 rounded-2xl bg-emerald-50/70 hover:bg-emerald-100/80 dark:bg-emerald-950/35 dark:hover:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/50 text-left transition active:scale-[0.98]"
                >
                  <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300 font-bold text-xs">
                    <Shuffle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Paraphrase</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    Ghép từ đồng nghĩa Reading
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartLexicalDrill();
                  }}
                  className="p-3 rounded-2xl bg-violet-50/70 hover:bg-violet-100/80 dark:bg-violet-950/35 dark:hover:bg-violet-950/60 border border-violet-200/70 dark:border-violet-800/50 text-left transition active:scale-[0.98]"
                >
                  <div className="flex items-center gap-1.5 text-violet-700 dark:text-violet-300 font-bold text-xs">
                    <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Colloc & WF</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    Cụm từ cố định & Họ từ
                  </p>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onStartListeningDrill();
                }}
                className="w-full p-3 rounded-2xl bg-sky-50/80 hover:bg-sky-100/80 dark:bg-sky-950/35 dark:hover:bg-sky-950/60 border border-sky-200/80 dark:border-sky-800/50 text-left flex items-center justify-between gap-2 transition active:scale-[0.99]"
              >
                <div>
                  <div className="flex items-center gap-1.5 text-sky-700 dark:text-sky-300 font-bold text-xs">
                    <Headphones className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Bắt bẫy Nghe (Part 3–4)</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    Hội thoại 2 giọng & nhận diện bẫy đổi ý
                  </p>
                </div>
                <span className="text-[11px] font-bold text-sky-600 dark:text-sky-400 shrink-0">
                  45 câu →
                </span>
              </button>

              {!practiceMode && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartPractice();
                  }}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-100/80 hover:bg-slate-200/80 dark:bg-slate-800/80 dark:hover:bg-slate-700/80 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-between transition active:scale-[0.99]"
                >
                  <span className="flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    <span>Ôn tự do (không đổi lịch FSRS)</span>
                  </span>
                  <span className="text-[11px] text-slate-400">Bắt đầu →</span>
                </button>
              )}
            </section>
          </div>

          {/* Footer confirm CTA */}
          <div className="px-5 pt-3 border-t border-slate-100 dark:border-slate-800 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-sm transition active:scale-[0.99]"
            >
              Tiếp tục học
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
