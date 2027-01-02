import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  FolderPlus,
  ListPlus,
  MoreHorizontal,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Volume2,
  X
} from 'lucide-react';
import {
  GLOBAL_SUCCESS_11_UNITS,
  IELTS_4_TO_6_TOPICS,
  IELTS_65_TOPICS,
  OXFORD_3000_LEVELS
} from '../data/decks';
import { isCustomDeckId } from '../domain/customDecks';
import { extractCustomDeckTags, inferDeck, matchesUnitFilter } from '../domain/deckHelpers';
import { DEFAULT_LEECH_THRESHOLD, formatIntervalDays, getCardCategory, isLeechCard } from '../domain/sm2';
import { speakText } from '../domain/tts';
import type {
  AccentPreference,
  AudioSourcePreference,
  CustomDeck,
  DeckId,
  EffectiveCard,
  StatusFilter
} from '../types/vocab';

const PAGE_SIZE = 60;
const ABOVE_THE_FOLD_COUNT = 8;

type VocabSort = 'default' | 'alpha' | 'lapses' | 'due';

interface VocabViewProps {
  cards: EffectiveCard[];
  customDecks: CustomDeck[];
  accent: AccentPreference;
  audioSource?: AudioSourcePreference;
  leechThreshold?: number;
  onAddWord: (targetDeck?: DeckId) => void;
  onEditWord: (card: EffectiveCard) => void;
  onResetWord: (card: EffectiveCard) => void;
  onToggleSuspend: (card: EffectiveCard) => void;
  onDeleteWord: (card: EffectiveCard) => void;
  onOpenBulk: (targetDeck?: DeckId) => void;
  onCreateDeck: () => void;
  onEditDeck: (deck: CustomDeck) => void;
  onToast: (msg: string) => void;
}

export function VocabView({
  cards,
  customDecks,
  accent,
  audioSource,
  leechThreshold = DEFAULT_LEECH_THRESHOLD,
  onAddWord,
  onEditWord,
  onResetWord,
  onToggleSuspend,
  onDeleteWord,
  onOpenBulk,
  onCreateDeck,
  onEditDeck,
  onToast
}: VocabViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [deckFilter, setDeckFilter] = useState<'all' | DeckId>('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [sortBy, setSortBy] = useState<VocabSort>('default');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [scopeSheetOpen, setScopeSheetOpen] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [openCardMenuId, setOpenCardMenuId] = useState<string | null>(null);

  const addMenuRef = useRef<HTMLDivElement | null>(null);
  const cardMenuRef = useRef<HTMLDivElement | null>(null);
  const sheetDialogRef = useRef<HTMLDialogElement | null>(null);
  const sheetTitleId = useId();
  const searchInputId = useId();
  const sortSelectId = useId();

  // Close add menu on outside click / Escape
  useEffect(() => {
    if (!addMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setAddMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAddMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [addMenuOpen]);

  // Close card overflow menu on outside click / Escape
  useEffect(() => {
    if (!openCardMenuId) return;
    const onPointerDown = (e: MouseEvent) => {
      if (cardMenuRef.current && !cardMenuRef.current.contains(e.target as Node)) {
        setOpenCardMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenCardMenuId(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openCardMenuId]);

  // Sync native <dialog> for Vocab Scope Sheet
  useEffect(() => {
    const dialog = sheetDialogRef.current;
    if (!dialog) return;
    if (scopeSheetOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [scopeSheetOpen]);

  // Safari fallback for light-dismiss when closedby="any" isn't supported
  useEffect(() => {
    const dialog = sheetDialogRef.current;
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

  const g11Total = useMemo(() => cards.filter((c) => inferDeck(c) === 'grade11').length, [cards]);
  const oxTotal = useMemo(() => cards.filter((c) => inferDeck(c) === 'oxford3000').length, [cards]);
  const ieltsTotal = useMemo(() => cards.filter((c) => inferDeck(c) === 'ielts4to6').length, [cards]);
  const ielts65Total = useMemo(() => cards.filter((c) => inferDeck(c) === 'ielts6to65').length, [cards]);

  const customDeckById = useMemo(
    () => new Map(customDecks.map((d) => [d.id, d])),
    [customDecks]
  );

  const activeCustomDeck =
    deckFilter !== 'all' && isCustomDeckId(deckFilter)
      ? customDeckById.get(deckFilter) || null
      : null;

  const effectiveDeckFilter: 'all' | DeckId =
    deckFilter !== 'all' && isCustomDeckId(deckFilter) && !activeCustomDeck ? 'all' : deckFilter;

  const deckScoped = useMemo(
    () => cards.filter((c) => effectiveDeckFilter === 'all' || inferDeck(c) === effectiveDeckFilter),
    [cards, effectiveDeckFilter]
  );

  const subGroups = useMemo(() => {
    if (effectiveDeckFilter === 'grade11') {
      return GLOBAL_SUCCESS_11_UNITS.map((u) => ({
        id: u.id,
        label: u.label,
        count: deckScoped.filter((c) => matchesUnitFilter(c, u.id)).length
      })).filter((u) => u.count > 0);
    }
    if (effectiveDeckFilter === 'ielts4to6') {
      return IELTS_4_TO_6_TOPICS.map((t) => ({
        id: t.id,
        label: t.label,
        count: deckScoped.filter((c) => matchesUnitFilter(c, t.id)).length
      })).filter((t) => t.count > 0);
    }
    if (effectiveDeckFilter === 'ielts6to65') {
      return IELTS_65_TOPICS.map((t) => ({
        id: t.id,
        label: t.label,
        count: deckScoped.filter((c) => matchesUnitFilter(c, t.id)).length
      })).filter((t) => t.count > 0);
    }
    if (effectiveDeckFilter === 'oxford3000') {
      return OXFORD_3000_LEVELS.map((l) => ({
        id: l.id,
        label: l.label,
        count: deckScoped.filter((c) => matchesUnitFilter(c, l.id)).length
      })).filter((l) => l.count > 0);
    }
    if (activeCustomDeck) {
      return extractCustomDeckTags(deckScoped).map((t) => ({
        id: t.id,
        label: `#${t.label}`,
        count: deckScoped.filter((c) => matchesUnitFilter(c, t.id)).length
      }));
    }
    return [];
  }, [effectiveDeckFilter, activeCustomDeck, deckScoped]);

  const subGroupTitle =
    effectiveDeckFilter === 'grade11'
      ? 'Lọc theo Unit'
      : effectiveDeckFilter === 'ielts4to6'
        ? 'Lọc theo Chủ đề IELTS'
        : effectiveDeckFilter === 'ielts6to65'
          ? 'Lọc theo Nhóm học thuật 6.5'
          : effectiveDeckFilter === 'oxford3000'
            ? 'Lọc theo Cấp độ CEFR'
            : 'Lọc theo nhãn (Tag)';

  const tagScoped = useMemo(() => {
    if (tagFilter === 'all') return deckScoped;
    return deckScoped.filter((c) => matchesUnitFilter(c, tagFilter));
  }, [deckScoped, tagFilter]);

  const counts = useMemo(() => {
    let unlearned = 0;
    let learning = 0;
    let mastered = 0;
    let suspended = 0;
    let leech = 0;
    for (const c of tagScoped) {
      if (c.isSuspended) suspended++;
      if (isLeechCard(c, leechThreshold)) leech++;
      const cat = getCardCategory(c);
      if (cat === 'unlearned') unlearned++;
      else if (cat === 'mastered') mastered++;
      else learning++;
    }
    return { all: tagScoped.length, unlearned, learning, mastered, suspended, leech };
  }, [tagScoped, leechThreshold]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = tagScoped.filter((c) => {
      if (statusFilter === 'suspended') {
        if (!c.isSuspended) return false;
      } else if (statusFilter === 'leech') {
        if (!isLeechCard(c, leechThreshold)) return false;
      } else if (statusFilter !== 'all' && getCardCategory(c) !== statusFilter) {
        return false;
      }
      if (q) {
        const lexicalHay = [
          ...(c.collocations || []),
          ...(c.synonyms || []),
          ...(c.wordFamily || [])
        ].join(' ');
        const hay = `${c.word} ${c.meaning} ${c.tag} ${c.note} ${lexicalHay}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === 'alpha') {
      return [...list].sort((a, b) => a.word.localeCompare(b.word));
    }
    if (sortBy === 'lapses') {
      return [...list].sort((a, b) => (b.lapses || 0) - (a.lapses || 0) || a.word.localeCompare(b.word));
    }
    if (sortBy === 'due') {
      return [...list].sort((a, b) => {
        if (a.isNew !== b.isNew) return a.isNew ? 1 : -1;
        return a.nextReview - b.nextReview;
      });
    }
    return [...list].sort((a, b) => a.createdAt - b.createdAt);
  }, [tagScoped, statusFilter, search, leechThreshold, sortBy]);

  const visibleCards = filtered.slice(0, visibleLimit);
  const now = Date.now();

  const scopeTriggerLabel = useMemo(() => {
    let deckLabel = '📚 Tất cả kho';
    if (effectiveDeckFilter === 'grade11') deckLabel = '📘 Anh 11';
    else if (effectiveDeckFilter === 'ielts4to6') deckLabel = '🎯 IELTS 4→6';
    else if (effectiveDeckFilter === 'ielts6to65') deckLabel = '🚀 IELTS 6.5';
    else if (effectiveDeckFilter === 'oxford3000') deckLabel = '🌍 Oxford 3000';
    else if (activeCustomDeck) deckLabel = `${activeCustomDeck.icon} ${activeCustomDeck.name}`;

    if (tagFilter === 'all') return deckLabel;
    const matched = subGroups.find((g) => g.id === tagFilter);
    return matched ? `${deckLabel} · ${matched.label}` : deckLabel;
  }, [effectiveDeckFilter, activeCustomDeck, tagFilter, subGroups]);

  const hasActiveFilter =
    search.trim().length > 0 ||
    effectiveDeckFilter !== 'all' ||
    tagFilter !== 'all' ||
    statusFilter !== 'all';

  const statusPillClass = (id: StatusFilter) =>
    `px-2.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition ${
      statusFilter === id
        ? 'bg-indigo-600 text-white shadow-xs'
        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700/80'
    }`;

  const targetDeckForNew = effectiveDeckFilter === 'all' ? undefined : effectiveDeckFilter;

  return (
    <section className="flex-1 flex flex-col overflow-hidden relative">
      {/* Compact Search & Filter Header */}
      <search className="px-4 pt-3 pb-2.5 bg-white dark:bg-slate-900 border-b border-slate-200/70 dark:border-slate-800 shrink-0 space-y-2">
        {/* Row 1: Search input + Unified Add Menu */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <label htmlFor={searchInputId} className="sr-only">
              Tìm từ tiếng Anh hoặc nghĩa
            </label>
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id={searchInputId}
              name="q"
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="search"
              placeholder="Tìm từ, nghĩa, collocation..."
              className="w-full pl-9 pr-8 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-transparent focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-900 text-base sm:text-sm outline-none transition"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setVisibleLimit(PAGE_SIZE);
                }}
                aria-label="Xóa từ khóa tìm kiếm"
                className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div ref={addMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setAddMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={addMenuOpen}
              className="h-[42px] px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm shadow-indigo-600/20 transition active:scale-95"
            >
              <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden="true" />
              <span>Thêm</span>
            </button>

            {addMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-12 z-30 w-52 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 text-left"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAddMenuOpen(false);
                    onAddWord(targetDeckForNew);
                  }}
                  className="w-full px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/80 flex items-center gap-2.5"
                >
                  <Plus className="w-4 h-4 text-indigo-500 shrink-0" aria-hidden="true" />
                  <span>Thêm 1 từ mới</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAddMenuOpen(false);
                    onOpenBulk(targetDeckForNew);
                  }}
                  className="w-full px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/80 flex items-center gap-2.5"
                >
                  <ListPlus className="w-4 h-4 text-violet-500 shrink-0" aria-hidden="true" />
                  <span>Nhập hàng loạt</span>
                </button>
                <div className="my-1 border-t border-slate-100 dark:border-slate-700/70" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAddMenuOpen(false);
                    onCreateDeck();
                  }}
                  className="w-full px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/80 flex items-center gap-2.5"
                >
                  <FolderPlus className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                  <span>Tạo bộ từ mới</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Row 2: Scope Trigger Pill + Sort + Result Count */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => setScopeSheetOpen(true)}
              className="min-w-0 max-w-[220px] px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700/80 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 transition active:scale-[0.98]"
            >
              <span className="truncate">{scopeTriggerLabel}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            </button>

            {activeCustomDeck && (
              <button
                type="button"
                onClick={() => onEditDeck(activeCustomDeck)}
                aria-label={`Sửa bộ từ ${activeCustomDeck.name}`}
                title="Sửa bộ từ"
                className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 transition active:scale-95"
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor={sortSelectId} className="sr-only">
              Sắp xếp danh sách từ
            </label>
            <select
              id={sortSelectId}
              name="sort"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as VocabSort);
                setVisibleLimit(PAGE_SIZE);
              }}
              className="px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 outline-none"
            >
              <option value="default">Mặc định</option>
              <option value="alpha">A → Z</option>
              <option value="lapses">Hay quên</option>
              <option value="due">Sắp ôn</option>
            </select>
            <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500 tabular-nums">
              {filtered.length} từ
            </span>
          </div>
        </div>

        {/* Row 3: Status Filter Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
          <button
            type="button"
            onClick={() => {
              setStatusFilter('all');
              setVisibleLimit(PAGE_SIZE);
            }}
            className={statusPillClass('all')}
          >
            Tất cả ({counts.all})
          </button>
          <button
            type="button"
            onClick={() => {
              setStatusFilter('unlearned');
              setVisibleLimit(PAGE_SIZE);
            }}
            className={statusPillClass('unlearned')}
          >
            Chưa học ({counts.unlearned})
          </button>
          <button
            type="button"
            onClick={() => {
              setStatusFilter('learning');
              setVisibleLimit(PAGE_SIZE);
            }}
            className={statusPillClass('learning')}
          >
            Đang ôn ({counts.learning})
          </button>
          <button
            type="button"
            onClick={() => {
              setStatusFilter('mastered');
              setVisibleLimit(PAGE_SIZE);
            }}
            className={statusPillClass('mastered')}
          >
            Đã thuộc ({counts.mastered})
          </button>
          {counts.leech > 0 && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter('leech');
                setVisibleLimit(PAGE_SIZE);
              }}
              className={statusPillClass('leech')}
            >
              Hay quên ({counts.leech})
            </button>
          )}
          {counts.suspended > 0 && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter('suspended');
                setVisibleLimit(PAGE_SIZE);
              }}
              className={statusPillClass('suspended')}
            >
              Tạm dừng ({counts.suspended})
            </button>
          )}
        </div>
      </search>

      {/* Vocabulary List */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2 pb-6">
        {visibleCards.length === 0 ? (
          <div className="text-center py-12 px-4 space-y-2.5">
            <div className="text-3xl" aria-hidden="true">
              📭
            </div>
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
              Không tìm thấy từ vựng phù hợp
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setDeckFilter('all');
                    setTagFilter('all');
                    setStatusFilter('all');
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition active:scale-95"
                >
                  Xóa bộ lọc
                </button>
              )}
              <button
                type="button"
                onClick={() => onAddWord(targetDeckForNew)}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold transition active:scale-95"
              >
                + Thêm từ mới
              </button>
            </div>
          </div>
        ) : (
          <>
            {visibleCards.map((card, idx) => {
              const cat = getCardCategory(card);
              const isDueNow = !card.isNew && card.nextReview <= now;
              const menuOpen = openCardMenuId === card.id;
              const isLeech = isLeechCard(card, leechThreshold);

              const statusBadge = card.isSuspended
                ? {
                    label: 'Tạm dừng',
                    cls: 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300'
                  }
                : cat === 'unlearned'
                  ? {
                      label: 'Mới',
                      cls: 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-300'
                    }
                  : isDueNow
                    ? {
                        label: 'Đến hạn',
                        cls: 'bg-rose-50 dark:bg-rose-950/70 text-rose-600 dark:text-rose-300'
                      }
                    : cat === 'mastered'
                      ? {
                          label: `Thuộc · ${Math.round(card.interval)}d`,
                          cls: 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-300'
                        }
                      : {
                          label: `Ôn · ${formatIntervalDays(card.interval)}`,
                          cls: 'bg-amber-50 dark:bg-amber-950/70 text-amber-600 dark:text-amber-300'
                        };

              return (
                <article
                  key={card.id}
                  className={`relative bg-white dark:bg-slate-800/90 rounded-2xl px-3.5 py-3 border border-slate-200/80 dark:border-slate-700/80 shadow-xs ${
                    menuOpen ? 'z-20 ring-1 ring-indigo-500/40' : idx >= ABOVE_THE_FOLD_COUNT ? 'vocab-card-deferred' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      {/* Title line */}
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[15px] font-extrabold text-slate-900 dark:text-white leading-snug">
                          {card.word}
                        </span>
                        <span className="text-[11px] font-semibold text-violet-600 dark:text-violet-400">
                          {card.pos}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${statusBadge.cls}`}>
                          {statusBadge.label}
                        </span>
                      </div>

                      {card.ipa && (
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">{card.ipa}</div>
                      )}

                      <div className="text-sm font-medium text-slate-700 dark:text-slate-200 mt-1 leading-snug">
                        {card.meaning}
                      </div>

                      {card.exampleEn && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-1 italic">
                          "{card.exampleEn}"
                        </p>
                      )}

                      {/* Subtle metadata line */}
                      <div className="mt-1.5 flex items-center gap-1.5 flex-wrap text-[11px] text-slate-400 dark:text-slate-500">
                        {effectiveDeckFilter === 'all' && customDeckById.has(card.deck) && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 font-semibold text-[10px]">
                            {customDeckById.get(card.deck)!.icon} {customDeckById.get(card.deck)!.name}
                          </span>
                        )}
                        {card.bandTarget && (
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                            Band {card.bandTarget}
                          </span>
                        )}
                        <span className="truncate max-w-[200px]">#{card.tag || 'general'}</span>
                        {isLeech && (
                          <span className="font-semibold text-rose-500 dark:text-rose-400">
                            · Quên {card.lapses} lần
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Two clean, safe actions: Pronounce + Overflow menu */}
                    <div
                      ref={menuOpen ? cardMenuRef : undefined}
                      className="flex items-center gap-1 shrink-0 relative"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          void speakText(card.word, {
                            accent,
                            rate: 1.0,
                            pos: card.pos,
                            ipa: card.ipa,
                            audioSource,
                            audioScope: 'word',
                            onUnsupported: onToast
                          })
                        }
                        aria-label={`Phát âm ${card.word}`}
                        title="Phát âm"
                        className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-700/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300 flex items-center justify-center transition active:scale-90"
                      >
                        <Volume2 className="w-4 h-4" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setOpenCardMenuId(menuOpen ? null : card.id)}
                        aria-label={`Tùy chọn cho ${card.word}`}
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-700/70 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 flex items-center justify-center transition active:scale-90"
                      >
                        <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                      </button>

                      {menuOpen && (
                        <div
                          role="menu"
                          className="absolute right-0 top-10 z-30 w-44 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 text-left"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              onEditWord(card);
                            }}
                            className="w-full px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/80 flex items-center gap-2.5"
                          >
                            <Pencil className="w-3.5 h-3.5 text-indigo-500 shrink-0" aria-hidden="true" />
                            <span>Sửa từ</span>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              onToggleSuspend(card);
                            }}
                            className="w-full px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/80 flex items-center gap-2.5"
                          >
                            {card.isSuspended ? (
                              <PlayCircle className="w-3.5 h-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
                            ) : (
                              <PauseCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                            )}
                            <span>{card.isSuspended ? 'Mở lại thẻ' : 'Tạm dừng ôn'}</span>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              onResetWord(card);
                            }}
                            className="w-full px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/80 flex items-center gap-2.5"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                            <span>Đặt lại tiến độ</span>
                          </button>

                          <div className="my-1 border-t border-slate-100 dark:border-slate-700/70" />

                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              onDeleteWord(card);
                            }}
                            className="w-full px-3.5 py-2.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2.5"
                          >
                            <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Xóa từ</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}

            {filtered.length > visibleLimit && (
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                className="w-full py-3 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-indigo-600 dark:text-indigo-400 transition active:scale-[0.98]"
              >
                Xem thêm {Math.min(PAGE_SIZE, filtered.length - visibleLimit)} từ (còn{' '}
                {filtered.length - visibleLimit} từ)
              </button>
            )}
          </>
        )}
      </div>

      {/* Native <dialog> Scope Filter Bottom Sheet (consistent with StudyScopeSheet) */}
      <dialog
        ref={sheetDialogRef}
        aria-labelledby={sheetTitleId}
        onClose={() => {
          if (sheetDialogRef.current) sheetDialogRef.current.returnValue = '';
          if (scopeSheetOpen) setScopeSheetOpen(false);
        }}
        {...({ closedby: 'any' } as Record<string, string>)}
        className="study-sheet-dialog m-0 mt-auto sm:m-auto w-full max-w-[480px] max-h-[84dvh] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl p-0 overflow-hidden"
      >
        {scopeSheetOpen && (
          <div
            style={{ paddingBottom: 'max(16px, var(--sab))' }}
            className="flex flex-col max-h-[84dvh]"
          >
            <div className="pt-2.5 pb-1 flex justify-center sm:hidden shrink-0">
              <span className="w-9 h-1 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
            </div>

            <div className="px-5 pt-2 sm:pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
              <h2 id={sheetTitleId} className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
                Lọc theo bộ từ
              </h2>
              <button
                type="button"
                onClick={() => setScopeSheetOpen(false)}
                aria-label="Đóng"
                className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300 transition active:scale-95"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 no-scrollbar">
              {/* Decks */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Bộ từ vựng
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setScopeSheetOpen(false);
                      onCreateDeck();
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline py-1"
                  >
                    <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Tạo bộ từ</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-1.5">
                  {[
                    { id: 'all' as const, icon: '📚', label: 'Tất cả kho', count: cards.length },
                    { id: 'grade11' as const, icon: '📘', label: 'Tiếng Anh 11', count: g11Total },
                    { id: 'ielts4to6' as const, icon: '🎯', label: 'IELTS 4.0–6.0', count: ieltsTotal },
                    { id: 'ielts6to65' as const, icon: '🚀', label: 'IELTS 6.0–6.5', count: ielts65Total },
                    { id: 'oxford3000' as const, icon: '🌍', label: 'Oxford 3000', count: oxTotal }
                  ].map((d) => {
                    const active = effectiveDeckFilter === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          setDeckFilter(d.id);
                          setTagFilter('all');
                          setVisibleLimit(PAGE_SIZE);
                          if (d.id === 'all') setScopeSheetOpen(false);
                        }}
                        className={`w-full px-3.5 py-2.5 rounded-2xl border text-left flex items-center justify-between gap-2 transition active:scale-[0.99] ${
                          active
                            ? 'bg-indigo-50/80 dark:bg-indigo-950/45 border-indigo-400 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                            : 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700/70 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className="text-base leading-none shrink-0" aria-hidden="true">
                            {d.icon}
                          </span>
                          <span className="text-sm font-bold truncate">{d.label}</span>
                        </span>
                        <span className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-semibold opacity-75 tabular-nums">{d.count}</span>
                          {active && <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />}
                        </span>
                      </button>
                    );
                  })}

                  {customDecks.map((deck) => {
                    const total = cards.filter((c) => inferDeck(c) === deck.id).length;
                    const active = effectiveDeckFilter === deck.id;
                    return (
                      <div key={deck.id} className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setDeckFilter(deck.id);
                            setTagFilter('all');
                            setVisibleLimit(PAGE_SIZE);
                          }}
                          className={`flex-1 min-w-0 px-3.5 py-2.5 rounded-2xl border text-left flex items-center justify-between gap-2 transition active:scale-[0.99] ${
                            active
                              ? 'bg-indigo-50/80 dark:bg-indigo-950/45 border-indigo-400 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                              : 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700/70 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span className="text-base leading-none shrink-0" aria-hidden="true">
                              {deck.icon}
                            </span>
                            <span className="text-sm font-bold truncate">{deck.name}</span>
                          </span>
                          <span className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-semibold opacity-75 tabular-nums">{total}</span>
                            {active && <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setScopeSheetOpen(false);
                            onEditDeck(deck);
                          }}
                          aria-label={`Sửa bộ từ ${deck.name}`}
                          className="w-10 h-10 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 flex items-center justify-center shrink-0"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Sub-filters (Units / Topics / CEFR / Tags) */}
              {subGroups.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    {subGroupTitle}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setTagFilter('all');
                        setVisibleLimit(PAGE_SIZE);
                        setScopeSheetOpen(false);
                      }}
                      className={`px-3 py-2 rounded-xl text-xs font-bold transition active:scale-95 ${
                        tagFilter === 'all'
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      Tất cả ({deckScoped.length})
                    </button>
                    {subGroups.map((g) => {
                      const active = tagFilter === g.id;
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => {
                            setTagFilter(active ? 'all' : g.id);
                            setVisibleLimit(PAGE_SIZE);
                            setScopeSheetOpen(false);
                          }}
                          className={`px-3 py-2 rounded-xl text-xs font-semibold transition active:scale-95 ${
                            active
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {g.label} ({g.count})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 pt-3 border-t border-slate-100 dark:border-slate-800 shrink-0">
              <button
                type="button"
                onClick={() => setScopeSheetOpen(false)}
                className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-sm transition active:scale-[0.99]"
              >
                Xem {filtered.length} từ
              </button>
            </div>
          </div>
        )}
      </dialog>
    </section>
  );
}
