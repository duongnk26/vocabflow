import { useEffect, useState } from 'react';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { CATALOG_EXPECTED_COUNTS } from '../data/catalogCore';
import {
  CUSTOM_DECK_COLOR_STYLES,
  CUSTOM_DECK_COLORS,
  CUSTOM_DECK_ICONS
} from '../domain/customDecks';
import { computeDeckDueCounts, inferDeck } from '../domain/deckHelpers';
import type {
  BuiltInDeckId,
  CustomDeck,
  CustomDeckColor,
  DeckId,
  EffectiveCard
} from '../types/vocab';

export type DeckPickerInitialMode =
  | { type: 'list' }
  | { type: 'create' }
  | { type: 'edit'; deck: CustomDeck };

interface DeckPickerModalProps {
  open: boolean;
  initialMode?: DeckPickerInitialMode;
  activeDeckId: DeckId;
  cards: EffectiveCard[];
  customDecks: CustomDeck[];
  rolloverHour: number;
  nowTick: number;
  onClose: () => void;
  onSelectDeck: (deckId: DeckId) => void;
  onSaveDeck: (input: {
    id?: string;
    name: string;
    icon: string;
    color: CustomDeckColor;
    description: string;
    dailyNewLimit: number;
    dailyReviewLimit: number;
  }) => Promise<CustomDeck>;
  onDeleteDeck: (
    deckId: string,
    cardAction: 'delete_cards' | 'move_to_oxford'
  ) => Promise<void>;
}

const BUILT_IN_META: Array<{
  id: BuiltInDeckId;
  icon: string;
  title: string;
  subtitle: string;
}> = [
  {
    id: 'ielts4to6',
    icon: '🎯',
    title: 'IELTS 4.0 → 6.0',
    subtitle: '12 chủ đề học thuật AWL & collocations'
  },
  {
    id: 'ielts6to65',
    icon: '🚀',
    title: 'IELTS 6.0 → 6.5',
    subtitle: 'Hedging, Danh từ học thuật & Paraphrase P3/P4'
  },
  {
    id: 'oxford3000',
    icon: '🌍',
    title: 'Oxford 3000',
    subtitle: 'Từ vựng cốt lõi A1 → B2 theo tần suất'
  },
  {
    id: 'grade11',
    icon: '📘',
    title: 'Tiếng Anh 11',
    subtitle: '10 Unit Global Success THPT'
  }
];

const QUICK_SUGGESTIONS: Array<{
  name: string;
  icon: string;
  color: CustomDeckColor;
  description: string;
}> = [
  {
    name: 'Cambridge 16 — Reading',
    icon: '📖',
    color: 'emerald',
    description: 'Từ vựng & paraphrase gặp khi giải đề Reading'
  },
  {
    name: 'Writing Task 2 — Environment',
    icon: '✍️',
    color: 'indigo',
    description: 'Collocations & cụm từ ghi điểm Lexical Resource'
  },
  {
    name: 'Listening — Spelling Mistakes',
    icon: '🎧',
    color: 'amber',
    description: 'Các từ hay viết sai chính tả trong Listening'
  }
];

export function DeckPickerModal({
  open,
  initialMode = { type: 'list' },
  activeDeckId,
  cards,
  customDecks,
  rolloverHour,
  nowTick,
  onClose,
  onSelectDeck,
  onSaveDeck,
  onDeleteDeck
}: DeckPickerModalProps) {
  const [view, setView] = useState<'list' | 'form'>('list');
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('📚');
  const [color, setColor] = useState<CustomDeckColor>('indigo');
  const [description, setDescription] = useState('');
  const [dailyNewLimit, setDailyNewLimit] = useState(15);
  const [dailyReviewLimit, setDailyReviewLimit] = useState(100);
  const [saving, setSaving] = useState(false);

  const [deletingDeck, setDeletingDeck] = useState<{
    deck: CustomDeck;
    cardCount: number;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setDeletingDeck(null);
    if (initialMode.type === 'create') {
      setView('form');
      setEditingId(undefined);
      setName('');
      setIcon('📚');
      setColor('indigo');
      setDescription('');
      setDailyNewLimit(15);
      setDailyReviewLimit(100);
    } else if (initialMode.type === 'edit') {
      const d = initialMode.deck;
      setView('form');
      setEditingId(d.id);
      setName(d.name);
      setIcon(d.icon || '📚');
      setColor(d.color || 'indigo');
      setDescription(d.description || '');
      setDailyNewLimit(d.dailyNewLimit ?? 15);
      setDailyReviewLimit(d.dailyReviewLimit ?? 100);
    } else {
      setView('list');
      setEditingId(undefined);
    }
  }, [open, initialMode]);

  if (!open) return null;

  const getDeckStats = (deckId: DeckId) => {
    const deckCards = cards.filter((c) => inferDeck(c) === deckId);
    return computeDeckDueCounts(deckCards, nowTick, rolloverHour);
  };

  const openCreateForm = (preset?: (typeof QUICK_SUGGESTIONS)[number]) => {
    setEditingId(undefined);
    setName(preset?.name ?? '');
    setIcon(preset?.icon ?? '📚');
    setColor(preset?.color ?? 'indigo');
    setDescription(preset?.description ?? '');
    setDailyNewLimit(15);
    setDailyReviewLimit(100);
    setView('form');
  };

  const openEditForm = (deck: CustomDeck) => {
    setEditingId(deck.id);
    setName(deck.name);
    setIcon(deck.icon || '📚');
    setColor(deck.color || 'indigo');
    setDescription(deck.description || '');
    setDailyNewLimit(deck.dailyNewLimit ?? 15);
    setDailyReviewLimit(deck.dailyReviewLimit ?? 100);
    setView('form');
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      const saved = await onSaveDeck({
        id: editingId,
        name: name.trim(),
        icon,
        color,
        description: description.trim(),
        dailyNewLimit,
        dailyReviewLimit
      });
      if (!editingId) {
        onSelectDeck(saved.id);
        onClose();
      } else {
        setView('list');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        style={{ paddingBottom: 'max(16px, var(--sab))' }}
        className="sheet-enter w-full max-w-[480px] max-h-[90dvh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-5 flex flex-col shadow-2xl border-t sm:border border-slate-200 dark:border-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            {deletingDeck
              ? 'Xóa bộ từ tùy chỉnh?'
              : view === 'form'
                ? editingId
                  ? 'Chỉnh sửa bộ từ'
                  : 'Tạo bộ từ mới'
                : 'Chọn & Quản lý bộ từ'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
          >
            ✕
          </button>
        </div>

        {/* Delete Confirmation Sub-view */}
        {deletingDeck ? (
          <div className="py-4 space-y-4 overflow-y-auto">
            <div className="p-3.5 rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/60 text-xs text-rose-900 dark:text-rose-200 leading-relaxed">
              Bạn đang xóa bộ từ{' '}
              <strong>
                {deletingDeck.deck.icon} {deletingDeck.deck.name}
              </strong>
              {deletingDeck.cardCount > 0 ? (
                <>
                  {' '}
                  (hiện có <strong>{deletingDeck.cardCount}</strong> từ bên trong). Hãy chọn cách xử lý các từ này:
                </>
              ) : (
                '. Bộ từ này hiện chưa có từ nào.'
              )}
            </div>

            <div className="space-y-2">
              {deletingDeck.cardCount > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteDeck(deletingDeck.deck.id, 'move_to_oxford');
                    setDeletingDeck(null);
                  }}
                  className="w-full py-3 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm text-left transition active:scale-[0.99]"
                >
                  <div>Chỉ xóa bộ từ, giữ lại {deletingDeck.cardCount} từ</div>
                  <div className="text-[11px] font-normal opacity-85">
                    Chuyển toàn bộ từ sang Oxford 3000 và giữ nguyên lịch FSRS
                  </div>
                </button>
              )}

              <button
                type="button"
                onClick={async () => {
                  await onDeleteDeck(deletingDeck.deck.id, 'delete_cards');
                  setDeletingDeck(null);
                }}
                className="w-full py-3 px-4 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm text-left transition active:scale-[0.99]"
              >
                <div>
                  {deletingDeck.cardCount > 0
                    ? `Xóa bộ từ & toàn bộ ${deletingDeck.cardCount} từ`
                    : 'Xác nhận xóa bộ từ'}
                </div>
                <div className="text-[11px] font-normal opacity-85">
                  Đồng bộ trạng thái xóa trên mọi thiết bị
                </div>
              </button>

              <button
                type="button"
                onClick={() => setDeletingDeck(null)}
                className="w-full py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold text-xs"
              >
                Hủy bỏ
              </button>
            </div>
          </div>
        ) : view === 'form' ? (
          /* Create / Edit Form Sub-view */
          <form onSubmit={handleSubmitForm} className="flex-1 overflow-y-auto space-y-3.5 py-3 no-scrollbar">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Tên bộ từ *
              </label>
              <input
                type="text"
                required
                maxLength={60}
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="vd: Cambridge 16 — Reading"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-semibold outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Mô tả ngắn (tùy chọn)
              </label>
              <input
                type="text"
                maxLength={200}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="vd: Từ vựng & paraphrase giải đề Reading..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Biểu tượng (Icon)
              </label>
              <div className="grid grid-cols-7 gap-1.5">
                {CUSTOM_DECK_ICONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => setIcon(emoji)}
                    className={`h-10 rounded-xl text-lg flex items-center justify-center transition ${
                      icon === emoji
                        ? 'bg-indigo-100 dark:bg-indigo-950 ring-2 ring-indigo-500 scale-105'
                        : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Màu đại diện
              </label>
              <div className="flex items-center gap-2.5 flex-wrap">
                {CUSTOM_DECK_COLORS.map((c) => {
                  const style = CUSTOM_DECK_COLOR_STYLES[c];
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      aria-label={c}
                      className={`w-8 h-8 rounded-full ${style.swatch} flex items-center justify-center transition ${
                        color === c ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white dark:ring-offset-slate-900 scale-110' : 'opacity-80 hover:opacity-100'
                      }`}
                    >
                      {color === c && <Check className="w-4 h-4 text-white" strokeWidth={3} />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Từ mới / ngày
                </label>
                <select
                  value={String(dailyNewLimit)}
                  onChange={(e) => setDailyNewLimit(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-semibold outline-none"
                >
                  <option value="5">5 từ mới</option>
                  <option value="10">10 từ mới</option>
                  <option value="15">15 từ mới</option>
                  <option value="25">25 từ mới</option>
                  <option value="50">50 từ mới</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Ôn tập / ngày
                </label>
                <select
                  value={String(dailyReviewLimit)}
                  onChange={(e) => setDailyReviewLimit(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-semibold outline-none"
                >
                  <option value="50">50 lượt ôn</option>
                  <option value="100">100 lượt ôn</option>
                  <option value="200">200 lượt ôn</option>
                  <option value="999">∞ không giới hạn</option>
                </select>
              </div>
            </div>

            <div className="pt-2 flex gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (initialMode.type === 'create' || initialMode.type === 'edit') {
                    onClose();
                  } else {
                    setView('list');
                  }
                }}
                className="flex-1 py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold text-sm"
              >
                Quay lại
              </button>
              <button
                type="submit"
                disabled={saving || !name.trim()}
                className="flex-[2] py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-sm shadow-md shadow-indigo-500/20"
              >
                {saving ? 'Đang lưu...' : editingId ? 'Lưu thay đổi' : 'Tạo bộ từ'}
              </button>
            </div>
          </form>
        ) : (
          /* List & Manage Sub-view */
          <div className="flex-1 overflow-y-auto py-3 space-y-4 no-scrollbar">
            {/* Built-in Decks */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">
                Kho từ chuẩn
              </div>
              {BUILT_IN_META.map((item) => {
                const counts = getDeckStats(item.id);
                const total = counts.total || CATALOG_EXPECTED_COUNTS[item.id];
                const active = activeDeckId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectDeck(item.id);
                      onClose();
                    }}
                    className={`w-full p-3 rounded-2xl border text-left flex items-center gap-3 transition ${
                      active
                        ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-400 dark:border-indigo-700'
                        : 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700/70 hover:border-indigo-300'
                    }`}
                  >
                    <span className="text-2xl leading-none shrink-0">{item.icon}</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {item.subtitle}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-extrabold text-indigo-600 dark:text-indigo-400">
                        {counts.dueTotal}/{total}
                      </div>
                      <div className="text-[10px] text-slate-400">cần ôn / tổng</div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Custom Decks */}
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Bộ từ của tôi ({customDecks.length})
                </span>
                <button
                  type="button"
                  onClick={() => openCreateForm()}
                  className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tạo bộ từ mới</span>
                </button>
              </div>

              {customDecks.length === 0 ? (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 space-y-2.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Tạo bộ từ riêng cho đề Cambridge, bài Writing hoặc lỗi chính tả Listening. Chọn nhanh mẫu bên dưới:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_SUGGESTIONS.map((s) => (
                      <button
                        key={s.name}
                        type="button"
                        onClick={() => openCreateForm(s)}
                        className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition"
                      >
                        {s.icon} {s.name}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {customDecks.map((deck) => {
                    const counts = getDeckStats(deck.id);
                    const active = activeDeckId === deck.id;
                    const colorStyle = CUSTOM_DECK_COLOR_STYLES[deck.color || 'indigo'];
                    return (
                      <div
                        key={deck.id}
                        className={`p-3 rounded-2xl border flex items-center gap-2.5 transition ${
                          active
                            ? `bg-indigo-50/60 dark:bg-indigo-950/35 border-indigo-400 dark:border-indigo-700`
                            : `bg-white dark:bg-slate-800/80 ${colorStyle.border}`
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectDeck(deck.id);
                            onClose();
                          }}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        >
                          <span className="text-2xl leading-none shrink-0">{deck.icon}</span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                                {deck.name}
                              </span>
                            </div>
                            {deck.description && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {deck.description}
                              </div>
                            )}
                            <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${colorStyle.badge}`}
                              >
                                {counts.dueTotal}/{counts.total} từ
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {deck.dailyNewLimit} mới · {deck.dailyReviewLimit >= 999 ? '∞' : deck.dailyReviewLimit} ôn
                              </span>
                            </div>
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditForm(deck)}
                            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 hover:text-indigo-600 active:scale-90"
                            title="Sửa bộ từ"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeletingDeck({ deck, cardCount: counts.total })
                            }
                            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-700/70 text-slate-500 dark:text-slate-400 hover:text-rose-600 active:scale-90"
                            title="Xóa bộ từ"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => openCreateForm()}
              className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm flex items-center justify-center gap-1.5 shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
            >
              <Plus className="w-4 h-4" strokeWidth={2.5} />
              <span>Tạo bộ từ mới</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
