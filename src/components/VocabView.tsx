import { useMemo, useState } from 'react';
import { FolderPlus, Pencil, Plus, Search, Volume2 } from 'lucide-react';
import {
  GLOBAL_SUCCESS_11_UNITS,
  IELTS_4_TO_6_TOPICS,
  OXFORD_3000_LEVELS
} from '../data/decks';
import { CUSTOM_DECK_COLOR_STYLES, isCustomDeckId } from '../domain/customDecks';
import { extractCustomDeckTags, inferDeck } from '../domain/deckHelpers';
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
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  const g11Total = useMemo(() => cards.filter((c) => inferDeck(c) === 'grade11').length, [cards]);
  const oxTotal = useMemo(() => cards.filter((c) => inferDeck(c) === 'oxford3000').length, [cards]);
  const ieltsTotal = useMemo(() => cards.filter((c) => inferDeck(c) === 'ielts4to6').length, [cards]);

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

  const customDeckTags = useMemo(
    () => (activeCustomDeck ? extractCustomDeckTags(deckScoped) : []),
    [activeCustomDeck, deckScoped]
  );

  const counts = useMemo(() => {
    let unlearned = 0;
    let learning = 0;
    let mastered = 0;
    let suspended = 0;
    let leech = 0;
    for (const c of deckScoped) {
      if (c.isSuspended) suspended++;
      if (isLeechCard(c, leechThreshold)) leech++;
      const cat = getCardCategory(c);
      if (cat === 'unlearned') unlearned++;
      else if (cat === 'mastered') mastered++;
      else learning++;
    }
    return { all: deckScoped.length, unlearned, learning, mastered, suspended, leech };
  }, [deckScoped, leechThreshold]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deckScoped
      .filter((c) => {
        if (statusFilter === 'suspended') {
          if (!c.isSuspended) return false;
        } else if (statusFilter === 'leech') {
          if (!isLeechCard(c, leechThreshold)) return false;
        } else if (statusFilter !== 'all' && getCardCategory(c) !== statusFilter) {
          return false;
        }
        if (tagFilter !== 'all') {
          const cTag = (c.tag || '').toLowerCase();
          const tLow = tagFilter.toLowerCase();
          if (!cTag.startsWith(tLow) && !cTag.includes(`: ${tLow}`)) return false;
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
      })
      .sort((a, b) => a.createdAt - b.createdAt);
  }, [deckScoped, statusFilter, tagFilter, search, leechThreshold]);

  const visibleCards = filtered.slice(0, visibleLimit);
  const now = Date.now();

  const statusPillClass = (id: StatusFilter) =>
    `px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition ${
      statusFilter === id
        ? 'bg-indigo-600 text-white'
        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
    }`;

  return (
    <section className="flex-1 flex flex-col overflow-hidden relative">
      {/* Search & Filter Header */}
      <div className="p-4 pb-2.5 bg-white dark:bg-slate-900 border-b border-slate-200/70 dark:border-slate-800 shrink-0 space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              placeholder="Tìm từ tiếng Anh hoặc nghĩa..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-transparent focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-900 text-sm outline-none transition"
            />
          </div>
          <button
            type="button"
            onClick={() => onOpenBulk(effectiveDeckFilter === 'all' ? undefined : effectiveDeckFilter)}
            className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold shrink-0 transition active:scale-95"
            title="Nhập nhanh nhiều từ cùng lúc"
          >
            + Hàng loạt
          </button>
        </div>

        {/* Status Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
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
              ⚠️ Hay quên ({counts.leech})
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

        {/* Main Deck & Sub-filter Row */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => {
              setDeckFilter('all');
              setTagFilter('all');
              setVisibleLimit(PAGE_SIZE);
            }}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 transition ${
              deckFilter === 'all'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300'
            }`}
          >
            Tất cả kho
          </button>
          <button
            type="button"
            onClick={() => {
              setDeckFilter('grade11');
              setTagFilter('all');
              setVisibleLimit(PAGE_SIZE);
            }}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 transition ${
              deckFilter === 'grade11'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300'
            }`}
          >
            📘 Tiếng Anh 11 ({g11Total})
          </button>
          <button
            type="button"
            onClick={() => {
              setDeckFilter('ielts4to6');
              setTagFilter('all');
              setVisibleLimit(PAGE_SIZE);
            }}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 transition ${
              deckFilter === 'ielts4to6'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300'
            }`}
          >
            🎯 IELTS 4→6 ({ieltsTotal})
          </button>
          <button
            type="button"
            onClick={() => {
              setDeckFilter('oxford3000');
              setTagFilter('all');
              setVisibleLimit(PAGE_SIZE);
            }}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 transition ${
              effectiveDeckFilter === 'oxford3000'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300'
            }`}
          >
            🌍 3000 Từ ({oxTotal})
          </button>

          {customDecks.map((deck) => {
            const total = cards.filter((c) => inferDeck(c) === deck.id).length;
            const active = effectiveDeckFilter === deck.id;
            return (
              <button
                key={deck.id}
                type="button"
                onClick={() => {
                  setDeckFilter(deck.id);
                  setTagFilter('all');
                  setVisibleLimit(PAGE_SIZE);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 transition ${
                  active
                    ? CUSTOM_DECK_COLOR_STYLES[deck.color || 'indigo'].pillActive
                    : 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300'
                }`}
              >
                {deck.icon} {deck.name} ({total})
              </button>
            );
          })}

          <button
            type="button"
            onClick={onCreateDeck}
            className="px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 inline-flex items-center gap-1 transition active:scale-95"
          >
            <FolderPlus className="w-3 h-3" />
            <span>Tạo bộ từ</span>
          </button>

          {deckFilter === 'grade11' &&
            GLOBAL_SUCCESS_11_UNITS.map((u) => {
              const has = cards.some(
                (c) => inferDeck(c) === 'grade11' && (c.tag || '').toLowerCase().startsWith(u.id)
              );
              if (!has) return null;
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => {
                    setTagFilter(u.id);
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 transition ${
                    tagFilter === u.id
                      ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {u.label}
                </button>
              );
            })}

          {deckFilter === 'ielts4to6' &&
            IELTS_4_TO_6_TOPICS.map((topic) => {
              const has = cards.some(
                (c) =>
                  inferDeck(c) === 'ielts4to6' &&
                  ((c.tag || '').toLowerCase().startsWith(topic.id) ||
                    (c.tag || '').toLowerCase().includes(`: ${topic.id}`))
              );
              if (!has) return null;
              return (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => {
                    setTagFilter(topic.id);
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 transition ${
                    tagFilter === topic.id
                      ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {topic.label}
                </button>
              );
            })}

          {deckFilter === 'oxford3000' &&
            OXFORD_3000_LEVELS.map((lvl) => {
              const has = cards.some(
                (c) => inferDeck(c) === 'oxford3000' && (c.tag || '').toLowerCase().includes(lvl.id)
              );
              if (!has) return null;
              return (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => {
                    setTagFilter(lvl.id);
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 transition ${
                    tagFilter === lvl.id
                      ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {lvl.label}
                </button>
              );
            })}
          {activeCustomDeck &&
            customDeckTags.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTagFilter(tagFilter === t.id ? 'all' : t.id);
                  setVisibleLimit(PAGE_SIZE);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 transition ${
                  tagFilter === t.id
                    ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400'
                }`}
              >
                #{t.label}
              </button>
            ))}
        </div>

        {activeCustomDeck && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 text-xs">
            <div className="min-w-0 flex-1">
              <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                {activeCustomDeck.icon} {activeCustomDeck.name}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {activeCustomDeck.description ||
                  `${activeCustomDeck.dailyNewLimit} mới/ngày · ${activeCustomDeck.dailyReviewLimit >= 999 ? '∞' : activeCustomDeck.dailyReviewLimit} ôn/ngày`}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onEditDeck(activeCustomDeck)}
              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 font-bold text-[11px] border border-slate-200 dark:border-slate-600 shrink-0"
            >
              Sửa bộ từ
            </button>
          </div>
        )}
      </div>

      {/* Vocabulary List (Paginated for instant 60fps scrolling with 2,200+ words) */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2.5 pb-24">
        {visibleCards.length === 0 ? (
          <div className="text-center py-12 px-4">
            <div className="text-3xl mb-2">📭</div>
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
              Không tìm thấy từ vựng phù hợp
            </p>
            <p className="text-xs text-slate-400 mt-1">
              Thử đổi bộ lọc hoặc bấm "+ Thêm từ mới" bên dưới
            </p>
          </div>
        ) : (
          <>
            {visibleCards.map((card) => {
              const cat = getCardCategory(card);
              const isDueNow = !card.isNew && card.nextReview <= now;
              return (
                <div
                  key={card.id}
                  className="bg-white dark:bg-slate-800/90 rounded-2xl p-3.5 border border-slate-200/80 dark:border-slate-700/80 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-base font-extrabold text-slate-900 dark:text-white">
                          {card.word}
                        </span>
                        <span className="text-[11px] font-semibold text-violet-600 dark:text-violet-400">
                          {card.pos}
                        </span>
                        {card.bandTarget && (
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300">
                            Band {card.bandTarget}
                          </span>
                        )}
                        {cat === 'unlearned' ? (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-300">
                            Chưa học
                          </span>
                        ) : isDueNow ? (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-50 dark:bg-rose-950/70 text-rose-600 dark:text-rose-300">
                            Đến hạn ôn
                          </span>
                        ) : cat === 'mastered' ? (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-300">
                            Đã thuộc ({Math.round(card.interval)}d)
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 dark:bg-amber-950/70 text-amber-600 dark:text-amber-300">
                            Đang ôn ({formatIntervalDays(card.interval)})
                          </span>
                        )}
                      </div>
                      {card.ipa && (
                        <div className="text-xs font-mono text-slate-400 mt-0.5">{card.ipa}</div>
                      )}
                      <div className="text-sm font-medium text-slate-700 dark:text-slate-200 mt-1">
                        {card.meaning}
                      </div>
                      {card.exampleEn && (
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 line-clamp-2 italic">
                          "{card.exampleEn}"
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void speakText(card.word, {
                            accent,
                            rate: 1.0,
                            pos: card.pos,
                            ipa: card.ipa,
                            audioSource,
                            onUnsupported: onToast
                          })
                        }
                        className="p-2 rounded-xl bg-slate-100 dark:bg-slate-700/70 text-indigo-600 dark:text-indigo-300 active:scale-90"
                        title="Phát âm"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditWord(card)}
                        className="p-2 rounded-xl bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 active:scale-90"
                        title="Sửa từ"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-700/60 flex items-center justify-between text-[11px] text-slate-400">
                    <span className="truncate">
                      {effectiveDeckFilter === 'all' && customDeckById.has(card.deck) && (
                        <span className="mr-1.5 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 font-semibold">
                          {customDeckById.get(card.deck)!.icon} {customDeckById.get(card.deck)!.name}
                        </span>
                      )}
                      #{card.tag || 'general'}
                      {card.isSuspended && ' • Đã tạm dừng'}
                      {isLeechCard(card, leechThreshold) && ` • Quên ${card.lapses} lần`}
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onToggleSuspend(card)}
                        className="hover:text-indigo-500 font-medium"
                      >
                        {card.isSuspended ? 'Mở lại' : 'Tạm dừng'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onResetWord(card)}
                        className="hover:text-amber-500 font-medium"
                      >
                        Đặt lại
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteWord(card)}
                        className="hover:text-rose-500 font-medium"
                      >
                        Xóa
                      </button>
                    </div>
                  </div>
                </div>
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

      {/* Floating Add Button */}
      <button
        type="button"
        onClick={() => onAddWord(effectiveDeckFilter === 'all' ? undefined : effectiveDeckFilter)}
        style={{ bottom: 'calc(76px + var(--sab))' }}
        className="fixed right-4 sm:right-[calc(50%-224px)] z-30 flex items-center gap-2 px-4 py-3.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white font-bold text-sm shadow-xl shadow-indigo-600/30 hover:brightness-110 transition active:scale-95"
      >
        <Plus className="w-5 h-5" strokeWidth={2.5} />
        <span>Thêm từ mới</span>
      </button>
    </section>
  );
}
