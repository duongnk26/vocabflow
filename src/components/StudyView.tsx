import { useEffect, useState } from 'react';
import { EyeOff, PauseCircle, RotateCcw, Volume2 } from 'lucide-react';
import { GLOBAL_SUCCESS_11_UNITS, OXFORD_3000_LEVELS } from '../data/decks';
import { computeDeckDueCounts, inferDeck, matchesUnitFilter } from '../domain/deckHelpers';
import { DEFAULT_DAY_ROLLOVER_HOUR } from '../domain/date';
import {
  DEFAULT_LEECH_THRESHOLD,
  isLeechCard,
  MATURE_INTERVAL_DAYS,
  previewAllRatings
} from '../domain/sm2';
import { speakText } from '../domain/tts';
import type { StreakEvaluation } from '../domain/streak';
import type { AccentPreference, DeckId, EffectiveCard, Rating, UserSettings } from '../types/vocab';

interface StudyViewProps {
  cards: EffectiveCard[];
  streakEval: StreakEvaluation;
  studyDeckFilter: DeckId;
  studyUnitFilter: string;
  studyQueue: EffectiveCard[];
  currentCard: EffectiveCard | null;
  queueCounts: {
    dueLearning: number;
    dueReview: number;
    newInQueue: number;
    nextLearningDueAt: number | null;
  };
  practiceMode: boolean;
  sessionCompleted: number;
  reviewAttemptSeq: number;
  canUndo: boolean;
  nowTick: number;
  accent: AccentPreference;
  autoPlay: boolean;
  settings: UserSettings;
  onSelectDeck: (deck: DeckId) => void;
  onSelectUnit: (unit: string) => void;
  onRate: (rating: Rating) => Promise<void>;
  onUndo: () => Promise<void>;
  onBury: (card: EffectiveCard) => Promise<void>;
  onToggleSuspend: (card: EffectiveCard) => Promise<void>;
  onLoadExtraNew: () => void;
  onStartPractice: () => void;
  onExitPractice: () => void;
  onGoToVocab: () => void;
  onOpenStreak: () => void;
  onToast: (msg: string) => void;
}

export function StudyView({
  cards,
  streakEval,
  studyDeckFilter,
  studyUnitFilter,
  studyQueue,
  currentCard,
  queueCounts,
  practiceMode,
  sessionCompleted,
  reviewAttemptSeq,
  canUndo,
  nowTick,
  accent,
  autoPlay,
  settings,
  onSelectDeck,
  onSelectUnit,
  onRate,
  onUndo,
  onBury,
  onToggleSuspend,
  onLoadExtraNew,
  onStartPractice,
  onExitPractice,
  onGoToVocab,
  onOpenStreak,
  onToast
}: StudyViewProps) {
  const [isFlipped, setIsFlipped] = useState(false);

  const rolloverHour = settings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const leechThreshold = settings.leechThreshold ?? DEFAULT_LEECH_THRESHOLD;

  // Reset flip on every card change OR every review attempt (fixes stuck back face when last card repeats)
  useEffect(() => {
    setIsFlipped(false);
  }, [currentCard?.id, reviewAttemptSeq]);

  // Auto-play TTS when enabled
  useEffect(() => {
    if (!currentCard || !autoPlay) return;
    const t = setTimeout(() => speakText(currentCard.word, accent, 1.0, onToast), 220);
    return () => clearTimeout(t);
  }, [currentCard?.id, reviewAttemptSeq, autoPlay, accent]);

  // Desktop keyboard shortcuts (Anki-style)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (canUndo && !practiceMode) {
          e.preventDefault();
          void onUndo();
        }
        return;
      }

      if (!currentCard) return;

      if (e.key === ' ' || e.key === 'Enter') {
        if (!isFlipped) {
          e.preventDefault();
          setIsFlipped(true);
        } else if (e.key === ' ') {
          e.preventDefault();
          void onRate(3);
        }
      } else if (isFlipped && (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')) {
        e.preventDefault();
        void onRate(Number(e.key) as Rating);
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        speakText(currentCard.word, accent, 1.0, onToast);
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        speakText(currentCard.word, accent, 0.7, onToast);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [accent, canUndo, currentCard, isFlipped, onRate, onToast, onUndo, practiceMode]);

  const g11Cards = cards.filter((c) => inferDeck(c) === 'grade11');
  const oxCards = cards.filter((c) => inferDeck(c) === 'oxford3000');
  const g11Counts = computeDeckDueCounts(g11Cards, nowTick, rolloverHour);
  const oxCounts = computeDeckDueCounts(oxCards, nowTick, rolloverHour);

  const deckCards = studyDeckFilter === 'grade11' ? g11Cards : oxCards;
  const deckDueCounts = studyDeckFilter === 'grade11' ? g11Counts : oxCounts;
  const subGroups = studyDeckFilter === 'grade11' ? GLOBAL_SUCCESS_11_UNITS : OXFORD_3000_LEVELS;

  // Fix: filter scopedCards from `deckCards` (not all `cards`) so counts match the active deck
  const scopedCards = deckCards.filter((c) => matchesUnitFilter(c, studyUnitFilter));
  const scopedCounts = computeDeckDueCounts(scopedCards, nowTick, rolloverHour);

  const total = Math.max(1, sessionCompleted + studyQueue.length);
  const pct =
    studyQueue.length === 0 && sessionCompleted > 0
      ? 100
      : Math.min(100, Math.round((sessionCompleted / total) * 100));

  const previews: Record<Rating, string> = currentCard
    ? practiceMode
      ? { 1: 'Lặp lại', 2: 'Xong', 3: 'Xong', 4: 'Xong' }
      : previewAllRatings(currentCard, {
          now: nowTick,
          rolloverHour,
          maxIntervalDays: settings.maxIntervalDays,
          desiredRetention: settings.desiredRetention
        })
    : { 1: '1 phút', 2: '6 phút', 3: '10 phút', 4: '4 ngày' };

  const nextDueMins =
    queueCounts.nextLearningDueAt && queueCounts.nextLearningDueAt > nowTick
      ? Math.max(1, Math.ceil((queueCounts.nextLearningDueAt - nowTick) / 60_000))
      : null;

  const currentIsLeech = currentCard ? isLeechCard(currentCard, leechThreshold) : false;

  const renderStateBadge = (card: EffectiveCard) => {
    if (card.isNew || card.state === 'new') {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/60">
          Từ mới
        </span>
      );
    }
    if (card.state === 'relearning') {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/70 text-rose-600 dark:text-rose-300 border border-rose-200/60 dark:border-rose-800/60">
          Học lại
        </span>
      );
    }
    if (card.state === 'learning') {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 dark:bg-orange-950/70 text-orange-600 dark:text-orange-300 border border-orange-200/60 dark:border-orange-800/60">
          Đang học
        </span>
      );
    }
    if (card.interval >= MATURE_INTERVAL_DAYS) {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/60">
          Đã thuộc vững
        </span>
      );
    }
    return (
      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/70 text-amber-600 dark:text-amber-300 border border-amber-200/60 dark:border-amber-800/60">
        Đang nhớ ({card.repetitions} lần)
      </span>
    );
  };

  return (
    <main className="flex-1 flex flex-col overflow-hidden px-4 pt-3 pb-2">
      {/* Top 2 Main Deck Selector */}
      <div className="shrink-0 mb-2">
        <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-200/80 dark:bg-slate-800/90">
          <button
            type="button"
            onClick={() => onSelectDeck('grade11')}
            className={`py-2 px-2.5 rounded-xl text-xs transition flex items-center justify-center gap-1.5 ${
              studyDeckFilter === 'grade11'
                ? 'font-extrabold bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                : 'font-bold text-slate-600 dark:text-slate-300'
            }`}
          >
            <span>📘</span>
            <span className="truncate">Tiếng Anh 11 ({g11Counts.dueTotal}/{g11Counts.total})</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectDeck('oxford3000')}
            className={`py-2 px-2.5 rounded-xl text-xs transition flex items-center justify-center gap-1.5 ${
              studyDeckFilter === 'oxford3000'
                ? 'font-extrabold bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                : 'font-bold text-slate-600 dark:text-slate-300'
            }`}
          >
            <span>🌍</span>
            <span className="truncate">3000 Từ ({oxCounts.dueTotal}/{oxCounts.total})</span>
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
            Tất cả ({deckDueCounts.dueTotal}/{deckDueCounts.total})
          </button>
          {subGroups.map((u) => {
            const unitCards = deckCards.filter((c) => matchesUnitFilter(c, u.id));
            if (unitCards.length === 0) return null;
            const unitCounts = computeDeckDueCounts(unitCards, nowTick, rolloverHour);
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
                {u.label} ({unitCounts.dueTotal}/{unitCounts.total})
              </button>
            );
          })}
        </div>
      </div>

      {/* Streak Risk / Shield Consumed Banner */}
      {streakEval.mode === 'at_risk_debt' && (
        <button
          type="button"
          onClick={onOpenStreak}
          className="shrink-0 mb-2 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 flex items-center justify-between text-xs text-rose-800 dark:text-rose-200 text-left transition active:scale-[0.99]"
        >
          <span className="font-semibold">
            ⚠️ Trả nợ cứu chuỗi {streakEval.stats.streak} ngày: {streakEval.progressCount}/{streakEval.targetCount}
          </span>
          <span className="font-extrabold underline shrink-0 ml-2">Chi tiết</span>
        </button>
      )}
      {streakEval.mode !== 'at_risk_debt' &&
        streakEval.shieldSavedYesterday &&
        streakEval.mode !== 'earned_today' && (
          <button
            type="button"
            onClick={onOpenStreak}
            className="shrink-0 mb-2 px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70 flex items-center justify-between text-xs text-sky-900 dark:text-sky-200 text-left transition active:scale-[0.99]"
          >
            <span className="font-semibold">
              🛡️ Khiên đã cứu chuỗi hôm qua! Hôm nay cần {streakEval.remainingCount} lượt nữa
            </span>
            <span className="font-extrabold underline shrink-0 ml-2">Xem</span>
          </button>
        )}

      {/* Practice Mode Banner */}
      {practiceMode && (
        <div className="shrink-0 mb-2 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 flex items-center justify-between text-xs text-amber-800 dark:text-amber-200">
          <span className="font-semibold">🔄 Ôn tự do (không đổi lịch FSRS • có tính chuỗi)</span>
          <button
            type="button"
            onClick={onExitPractice}
            className="font-extrabold underline hover:opacity-80"
          >
            Thoát
          </button>
        </div>
      )}

      {/* Session Stats, Undo & Quick Actions */}
      <div className="shrink-0 mb-2.5">
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold">
              Học lại: <strong>{scopedCounts.dueLearning}</strong>
            </span>
            <span>•</span>
            <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-semibold">
              Cần ôn: <strong>{scopedCounts.dueReview}</strong>
            </span>
            <span>•</span>
            <span>
              Mới: <strong>{queueCounts.newInQueue}</strong>
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canUndo && !practiceMode && (
              <button
                type="button"
                onClick={onUndo}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-200/70 hover:bg-slate-300/70 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-[11px] transition active:scale-95"
                title="Hoàn tác (Ctrl+Z)"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Hoàn tác</span>
              </button>
            )}
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {sessionCompleted}/{sessionCompleted + studyQueue.length}
            </span>
          </div>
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
                      {renderStateBadge(currentCard)}
                      {currentIsLeech && (
                        <span
                          className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                          title="Từ này bị quên nhiều lần, hãy thêm ghi chú mẹo nhớ"
                        >
                          ⚠️ Hay quên ({currentCard.lapses})
                        </span>
                      )}
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300">
                        #{currentCard.tag || 'general'}
                      </span>
                    </div>

                    {!practiceMode && (
                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => onBury(currentCard)}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/70 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 transition active:scale-90"
                          title="Tạm ẩn đến ngày mai (Bury)"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleSuspend(currentCard)}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/70 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 transition active:scale-90"
                          title="Tạm ngừng ôn từ này (Suspend)"
                        >
                          <PauseCircle className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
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
                        title="Đọc chậm để nghe rõ âm tiết (Phím S)"
                      >
                        <span>🐢</span>
                        <span>Chậm</span>
                      </button>
                    </div>
                  </div>

                  <div className="text-center">
                    <p className="text-xs text-slate-400 dark:text-slate-500">
                      Thử nhớ lại nghĩa trước khi chạm lật thẻ (Space)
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
                        title="Nghe lại từ (Phím R)"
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
                      Chạm thẻ để xem lại mặt trước • Phím 1–4 để đánh giá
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
            {(() => {
              const streakIncomplete =
                !practiceMode &&
                streakEval.mode !== 'earned_today' &&
                streakEval.remainingCount > 0;
              const isDebt = streakIncomplete && streakEval.mode === 'at_risk_debt';

              return (
                <>
                  <div
                    className={`w-16 h-16 rounded-2xl flex items-center justify-center text-3xl mb-4 shadow-sm ${
                      isDebt
                        ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400'
                        : streakIncomplete
                          ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400'
                          : 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {practiceMode ? '✅' : isDebt ? '⚠️' : streakIncomplete ? '🔥' : '🎉'}
                  </div>
                  <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                    {practiceMode
                      ? 'Hoàn thành lượt ôn tự do!'
                      : isDebt
                        ? `Còn thiếu ${streakEval.remainingCount} lượt để cứu chuỗi!`
                        : streakIncomplete
                          ? `Chưa đạt mục tiêu chuỗi (${streakEval.progressCount}/${streakEval.targetCount})`
                          : 'Hoàn thành mục tiêu hôm nay!'}
                  </h3>
                  <p className="mt-2 text-sm text-slate-500 dark:text-slate-400 max-w-xs leading-relaxed">
                    {nextDueMins
                      ? `Còn thẻ đang chờ học lại sau khoảng ${nextDueMins} phút nữa (hệ thống sẽ tự động hiện khi đến giờ).`
                      : isDebt
                        ? `Bạn đã dọn hết thẻ đến hạn nhưng vẫn cần hoàn thành đủ ${streakEval.targetCount} lượt nhớ đúng (Khó/Tốt/Dễ) hôm nay để cứu chuỗi ${streakEval.stats.streak} ngày.`
                        : streakIncomplete
                          ? `Bạn đã hoàn thành thẻ trong bộ lọc này, nhưng chuỗi kỷ luật hôm nay cần thêm ${streakEval.remainingCount} lượt nhớ đúng nữa.`
                          : 'Bạn đã hoàn thành các thẻ đến hạn (FSRS) và giữ vững chuỗi hôm nay. Mọi tiến trình đã được lưu an toàn.'}
                  </p>
                </>
              );
            })()}
            <div className="mt-5 flex flex-col w-full max-w-xs gap-2.5">
              {practiceMode ? (
                <button
                  type="button"
                  onClick={onExitPractice}
                  className="w-full py-3 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
                >
                  Quay lại phiên học chính
                </button>
              ) : (
                <>
                  {streakEval.mode !== 'earned_today' && streakEval.remainingCount > 0 ? (
                    <>
                      <button
                        type="button"
                        onClick={onStartPractice}
                        className={`w-full py-3 px-4 rounded-2xl font-bold text-sm shadow-md transition active:scale-[0.98] ${
                          streakEval.mode === 'at_risk_debt'
                            ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-500/20'
                            : 'bg-amber-500 hover:bg-amber-600 text-white shadow-amber-500/20'
                        }`}
                      >
                        🔄 Ôn tự do (giữ lịch FSRS • có tính chuỗi)
                      </button>
                      <button
                        type="button"
                        onClick={onLoadExtraNew}
                        className="w-full py-3 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
                      >
                        + Học thêm 10 từ mới
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={onLoadExtraNew}
                        className="w-full py-3 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
                      >
                        + Học thêm 10 từ mới
                      </button>
                      <button
                        type="button"
                        onClick={onStartPractice}
                        className="w-full py-3 px-4 rounded-2xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-200 border border-amber-200/80 dark:border-amber-800/60 font-semibold text-sm transition active:scale-[0.98]"
                      >
                        🔄 Ôn tự do (không đổi lịch FSRS)
                      </button>
                    </>
                  )}
                </>
              )}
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
