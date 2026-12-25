import { useEffect, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { GLOBAL_SUCCESS_11_UNITS, OXFORD_3000_LEVELS } from '../data/decks';
import { inferDeck, matchesUnitFilter } from '../domain/deckHelpers';
import { calculateSM2 } from '../domain/sm2';
import { speakText } from '../domain/tts';
import type { AccentPreference, DeckId, EffectiveCard, Rating } from '../types/vocab';

interface StudyViewProps {
  cards: EffectiveCard[];
  studyDeckFilter: DeckId;
  studyUnitFilter: string;
  studyQueue: EffectiveCard[];
  currentCard: EffectiveCard | null;
  sessionCompleted: number;
  accent: AccentPreference;
  autoPlay: boolean;
  onSelectDeck: (deck: DeckId) => void;
  onSelectUnit: (unit: string) => void;
  onRate: (rating: Rating) => Promise<void>;
  onLoadExtra: () => void;
  onGoToVocab: () => void;
  onToast: (msg: string) => void;
}

export function StudyView({
  cards,
  studyDeckFilter,
  studyUnitFilter,
  studyQueue,
  currentCard,
  sessionCompleted,
  accent,
  autoPlay,
  onSelectDeck,
  onSelectUnit,
  onRate,
  onLoadExtra,
  onGoToVocab,
  onToast
}: StudyViewProps) {
  const [isFlipped, setIsFlipped] = useState(false);

  // Reset flip whenever active card changes
  useEffect(() => {
    setIsFlipped(false);
  }, [currentCard?.id, sessionCompleted]);

  // Auto-play TTS when enabled
  useEffect(() => {
    if (!currentCard || !autoPlay) return;
    const t = setTimeout(() => speakText(currentCard.word, accent, 1.0, onToast), 220);
    return () => clearTimeout(t);
  }, [currentCard?.id, autoPlay, accent]);

  const now = Date.now();
  const g11Cards = cards.filter((c) => inferDeck(c) === 'grade11');
  const oxCards = cards.filter((c) => inferDeck(c) === 'oxford3000');
  const g11Due = g11Cards.filter((c) => c.isNew || c.nextReview <= now).length;
  const oxDue = oxCards.filter((c) => c.isNew || c.nextReview <= now).length;

  const deckCards = studyDeckFilter === 'grade11' ? g11Cards : oxCards;
  const allDueCount = deckCards.filter((c) => c.isNew || c.nextReview <= now).length;
  const subGroups = studyDeckFilter === 'grade11' ? GLOBAL_SUCCESS_11_UNITS : OXFORD_3000_LEVELS;

  const scopedCards = cards.filter((c) => matchesUnitFilter(c, studyUnitFilter));
  const dueReviewsCount = scopedCards.filter((c) => !c.isNew && c.nextReview <= now).length;
  const queueNewCount = studyQueue.filter((c) => c.isNew).length;

  const total = Math.max(1, sessionCompleted + studyQueue.length);
  const pct =
    studyQueue.length === 0 && sessionCompleted > 0
      ? 100
      : Math.min(100, Math.round((sessionCompleted / total) * 100));

  const previews: Record<Rating, string> = currentCard
    ? {
        1: calculateSM2(currentCard, 1, false).label,
        2: calculateSM2(currentCard, 2, false).label,
        3: calculateSM2(currentCard, 3, false).label,
        4: calculateSM2(currentCard, 4, false).label
      }
    : { 1: '1 phút', 2: '12 giờ', 3: '1 ngày', 4: '4 ngày' };

  return (
    <main className="flex-1 flex flex-col overflow-hidden px-4 pt-3 pb-2">
      {/* Top 2 Main Deck Selector */}
      <div className="shrink-0 mb-2">
        <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-200/80 dark:bg-slate-800/90">
          <button
            type="button"
            onClick={() => onSelectDeck('grade11')}
            className={`py-2 px-3 rounded-xl text-xs transition flex items-center justify-center gap-1.5 ${
              studyDeckFilter === 'grade11'
                ? 'font-extrabold bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                : 'font-bold text-slate-600 dark:text-slate-300'
            }`}
          >
            <span>📘</span>
            <span>
              Tiếng Anh 11 ({g11Due}/{g11Cards.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => onSelectDeck('oxford3000')}
            className={`py-2 px-3 rounded-xl text-xs transition flex items-center justify-center gap-1.5 ${
              studyDeckFilter === 'oxford3000'
                ? 'font-extrabold bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                : 'font-bold text-slate-600 dark:text-slate-300'
            }`}
          >
            <span>🌍</span>
            <span>
              3000 Từ ({oxDue}/{oxCards.length})
            </span>
          </button>
        </div>

        {/* Sub-filter Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-2 pb-0.5">
          <button
            type="button"
            onClick={() => onSelectUnit('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition ${
              studyUnitFilter === 'all'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/80'
            }`}
          >
            Tất cả ({allDueCount})
          </button>
          {subGroups.map((u) => {
            const unitCards = deckCards.filter((c) => matchesUnitFilter(c, u.id));
            if (unitCards.length === 0) return null;
            const unitDue = unitCards.filter((c) => c.isNew || c.nextReview <= now).length;
            const active = studyUnitFilter === u.id;
            return (
              <button
                key={u.id}
                type="button"
                onClick={() => onSelectUnit(u.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition ${
                  active
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/80'
                }`}
              >
                {u.label} ({unitDue})
              </button>
            );
          })}
        </div>
      </div>

      {/* Session Stats & Progress */}
      <div className="shrink-0 mb-2.5">
        <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-semibold">
              Cần ôn: <strong>{dueReviewsCount}</strong>
            </span>
            <span>•</span>
            <span>
              Mới hôm nay: <strong>{queueNewCount}</strong>
            </span>
          </div>
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            {sessionCompleted} / {sessionCompleted + studyQueue.length}
          </span>
        </div>
        <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 rounded-full transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Flashcard Container */}
      <div className="flex-1 flex flex-col min-h-0">
        {currentCard ? (
          <>
            <div
              className="flex-1 perspective-1000 min-h-0 mb-3 cursor-pointer select-none"
              onClick={() => setIsFlipped((prev) => !prev)}
            >
              <div className={`card-inner ${isFlipped ? 'is-flipped' : ''}`}>
                {/* FRONT FACE */}
                <div className="card-face bg-white dark:bg-slate-800/95 border border-slate-200/80 dark:border-slate-700/80 shadow-lg shadow-slate-200/50 dark:shadow-black/30 p-5 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {currentCard.isNew ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/60">
                          Từ mới
                        </span>
                      ) : currentCard.interval >= 14 ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/60">
                          Đã thuộc
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/70 text-amber-600 dark:text-amber-300 border border-amber-200/60 dark:border-amber-800/60">
                          Ôn tập ({currentCard.repetitions} lần)
                        </span>
                      )}
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300">
                        #{currentCard.tag || 'general'}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 dark:text-slate-500 font-medium shrink-0">
                      Chạm để lật ↻
                    </span>
                  </div>

                  <div className="my-auto text-center px-2">
                    <span className="inline-block text-xs font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-400 mb-1.5">
                      {currentCard.pos}
                    </span>
                    <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white break-words leading-tight">
                      {currentCard.word}
                    </h2>
                    {currentCard.ipa && (
                      <p className="mt-2 text-base font-mono text-slate-500 dark:text-slate-400">
                        {currentCard.ipa}
                      </p>
                    )}

                    <div
                      className="mt-5 flex items-center justify-center gap-2.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => speakText(currentCard.word, accent, 1.0, onToast)}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 font-semibold text-sm border border-indigo-200/70 dark:border-indigo-800/60 transition active:scale-95"
                      >
                        <Volume2 className="w-4 h-4" />
                        <span>Phát âm</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => speakText(currentCard.word, accent, 0.7, onToast)}
                        className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium text-sm transition active:scale-95"
                        title="Đọc chậm để nghe rõ âm tiết"
                      >
                        <span>🐢</span>
                        <span>Chậm</span>
                      </button>
                    </div>
                  </div>

                  <div className="text-center">
                    <p className="text-xs text-slate-400 dark:text-slate-500">
                      Thử nhớ lại nghĩa trước khi chạm lật thẻ
                    </p>
                  </div>
                </div>

                {/* BACK FACE */}
                <div className="card-face card-back bg-white dark:bg-slate-800/95 border border-indigo-200/80 dark:border-indigo-800/60 shadow-lg shadow-slate-200/50 dark:shadow-black/30 p-5 flex flex-col justify-between overflow-y-auto no-scrollbar">
                  <div>
                    <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-700/70">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                            {currentCard.word}
                          </h3>
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-violet-50 dark:bg-violet-950/70 text-violet-600 dark:text-violet-300">
                            {currentCard.pos}
                          </span>
                        </div>
                        {currentCard.ipa && (
                          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                            {currentCard.ipa}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          speakText(currentCard.word, accent, 1.0, onToast);
                        }}
                        className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-300 active:scale-95 shrink-0"
                        title="Nghe lại từ"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="mt-3.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                        Nghĩa tiếng Việt
                      </span>
                      <p className="mt-1 text-xl font-bold text-indigo-600 dark:text-indigo-400 leading-snug">
                        {currentCard.meaning}
                      </p>
                    </div>

                    {currentCard.exampleEn && (
                      <div className="mt-4 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-700/70">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                            Ví dụ thực tế
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              speakText(currentCard.exampleEn, accent, 0.95, onToast);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 px-2 py-1 rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-950/60 active:scale-95"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            Nghe câu
                          </button>
                        </div>
                        <p className="text-sm font-medium text-slate-800 dark:text-slate-200 leading-relaxed">
                          {currentCard.exampleEn}
                        </p>
                        {currentCard.exampleVi && (
                          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 italic leading-relaxed">
                            {currentCard.exampleVi}
                          </p>
                        )}
                      </div>
                    )}

                    {currentCard.note && (
                      <div className="mt-3 p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-800/40">
                        <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                          📝 Ghi chú cá nhân:
                        </span>
                        <p className="text-xs text-amber-900 dark:text-amber-200 mt-0.5 leading-relaxed">
                          {currentCard.note}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 text-center">
                    <span className="text-[11px] text-slate-400 dark:text-slate-500">
                      Chạm thẻ để xem lại mặt trước
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Thumb-zone Action Area */}
            <div className="shrink-0 pt-1">
              {!isFlipped ? (
                <button
                  type="button"
                  onClick={() => setIsFlipped(true)}
                  className="w-full py-4 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-bold text-base shadow-lg shadow-indigo-500/25 transition active:scale-[0.98]"
                >
                  Hiển thị đáp án
                </button>
              ) : (
                <div className="grid grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => onRate(1)}
                    className="flex flex-col items-center justify-center py-2.5 px-1 rounded-2xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900/70 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 transition active:scale-95"
                  >
                    <span className="text-xs font-extrabold">Quên</span>
                    <span className="text-[11px] font-medium opacity-80 mt-0.5">{previews[1]}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRate(2)}
                    className="flex flex-col items-center justify-center py-2.5 px-1 rounded-2xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 dark:hover:bg-amber-900/70 border border-amber-200 dark:border-amber-800/70 text-amber-700 dark:text-amber-300 transition active:scale-95"
                  >
                    <span className="text-xs font-extrabold">Khó</span>
                    <span className="text-[11px] font-medium opacity-80 mt-0.5">{previews[2]}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRate(3)}
                    className="flex flex-col items-center justify-center py-2.5 px-1 rounded-2xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/70 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300 transition active:scale-95"
                  >
                    <span className="text-xs font-extrabold">Tốt</span>
                    <span className="text-[11px] font-medium opacity-80 mt-0.5">{previews[3]}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRate(4)}
                    className="flex flex-col items-center justify-center py-2.5 px-1 rounded-2xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/60 dark:hover:bg-sky-900/70 border border-sky-200 dark:border-sky-800/70 text-sky-700 dark:text-sky-300 transition active:scale-95"
                  >
                    <span className="text-xs font-extrabold">Dễ</span>
                    <span className="text-[11px] font-medium opacity-80 mt-0.5">{previews[4]}</span>
                  </button>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6 bg-white dark:bg-slate-800/80 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 mb-3">
            <div className="w-16 h-16 rounded-2xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-3xl mb-4 shadow-sm">
              🎉
            </div>
            <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
              Hoàn thành mục tiêu hôm nay!
            </h3>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400 max-w-xs leading-relaxed">
              Bạn đã ôn hết các thẻ đến hạn. Mọi tiến trình đã được lưu tự động an toàn trên máy.
            </p>
            <div className="mt-5 flex flex-col w-full max-w-xs gap-2.5">
              <button
                type="button"
                onClick={onLoadExtra}
                className="w-full py-3 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
              >
                Học thêm từ mới / Ôn trước hạn
              </button>
              <button
                type="button"
                onClick={onGoToVocab}
                className="w-full py-3 px-4 rounded-2xl bg-slate-100 dark:bg-slate-700/70 text-slate-700 dark:text-slate-200 font-semibold text-sm transition active:scale-[0.98]"
              >
                + Thêm từ vựng mới vào kho
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
