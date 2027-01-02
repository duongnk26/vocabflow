import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FolderPlus,
  Headphones,
  Info,
  Target,
  Volume2
} from 'lucide-react';
import { CATALOG_EXPECTED_COUNTS } from '../data/catalogCore';
import { MATURE_INTERVAL_DAYS } from '../domain/sm2';
import {
  computeIeltsReadinessTiers,
  computeRetention,
  computeSpellingAccuracy,
  computeTopSpellingMistakes,
  generateReadinessRecommendations,
  RETENTION_WARNING_THRESHOLD,
  sanitizeUserTargetBand,
  SPELLING_WARNING_THRESHOLD,
  type ReadinessTierId,
  type RecommendationActionType
} from '../domain/stats';
import { speakText } from '../domain/tts';
import type {
  BuiltInDeckId,
  CustomDeck,
  DeckId,
  EffectiveCard,
  ReviewLog,
  UserSettings,
  UserTargetBand
} from '../types/vocab';

interface ReadinessDashboardProps {
  cards: EffectiveCard[];
  customDecks: CustomDeck[];
  reviewLogs: ReviewLog[];
  settings: UserSettings;
  now: number;
  embedded?: boolean;
  onUpdateSettings: (next: UserSettings) => Promise<void>;
  onJumpToTier: (deckId: BuiltInDeckId, unitFilter: string) => void;
  onPracticeMistakes: (cardIds: string[]) => void;
  onSaveMistakesToDeck: (cards: EffectiveCard[], targetDeckId?: DeckId) => Promise<void>;
  onToast?: (msg: string) => void;
}

const TIER_BAR_COLOR: Record<ReadinessTierId, string> = {
  a1_a2: 'from-emerald-500 to-teal-400',
  b1: 'from-sky-500 to-cyan-400',
  b2: 'from-indigo-500 to-violet-500',
  ielts_topics: 'from-amber-500 to-orange-400',
  ielts_65: 'from-fuchsia-500 to-rose-500'
};

export function ReadinessDashboard({
  cards,
  customDecks,
  reviewLogs,
  settings,
  now,
  embedded = false,
  onUpdateSettings,
  onJumpToTier,
  onPracticeMistakes,
  onSaveMistakesToDeck,
  onToast
}: ReadinessDashboardProps) {
  const [showAllMistakes, setShowAllMistakes] = useState(false);
  const [selectedTargetDeck, setSelectedTargetDeck] = useState<string>('__auto__');
  const [savingMistakes, setSavingMistakes] = useState(false);

  const targetBand: UserTargetBand = sanitizeUserTargetBand(settings.targetBand);
  const readiness = useMemo(
    () => computeIeltsReadinessTiers(cards, { targetBand }),
    [cards, targetBand]
  );
  const ret7 = useMemo(() => computeRetention(reviewLogs, 7, now), [reviewLogs, now]);
  const ret30 = useMemo(() => computeRetention(reviewLogs, 30, now), [reviewLogs, now]);
  const spell7 = useMemo(() => computeSpellingAccuracy(reviewLogs, 7, now), [reviewLogs, now]);
  const spell30 = useMemo(() => computeSpellingAccuracy(reviewLogs, 30, now), [reviewLogs, now]);
  const topMistakes = useMemo(
    () => computeTopSpellingMistakes(reviewLogs, cards, { windowDays: 30, limit: 10, now }),
    [reviewLogs, cards, now]
  );

  const recommendations = useMemo(
    () =>
      generateReadinessRecommendations({
        readiness,
        retention7d: ret7,
        retention30d: ret30,
        spelling7d: spell7,
        spelling30d: spell30,
        topMistakesCount: topMistakes.length,
        settings
      }),
    [readiness, ret7, ret30, spell7, spell30, topMistakes.length, settings]
  );

  const handleRecommendationAction = async (actionType?: RecommendationActionType) => {
    if (!actionType) return;
    if (actionType === 'lower_new_limit') {
      await onUpdateSettings({ ...settings, dailyNewLimit: 10 });
    } else if (actionType === 'raise_retention') {
      await onUpdateSettings({ ...settings, desiredRetention: 0.95 });
    } else if (actionType === 'focus_a1_a2') {
      onJumpToTier('oxford3000', 'a1-a2');
    } else if (actionType === 'focus_ielts_65') {
      onJumpToTier('ielts6to65', 'all');
    } else if (actionType === 'practice_spelling') {
      if (topMistakes.length > 0) {
        onPracticeMistakes(topMistakes.map((m) => m.cardId));
      }
    }
  };

  const handleSaveMistakes = async () => {
    if (savingMistakes || topMistakes.length === 0) return;
    setSavingMistakes(true);
    try {
      const targetDeckId = selectedTargetDeck === '__auto__' ? undefined : (selectedTargetDeck as DeckId);
      await onSaveMistakesToDeck(
        topMistakes.map((m) => m.card),
        targetDeckId
      );
    } finally {
      setSavingMistakes(false);
    }
  };

  const visibleMistakes = showAllMistakes ? topMistakes : topMistakes.slice(0, 5);

  return (
    <div
      className={
        embedded
          ? 'p-3 space-y-4'
          : 'bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-4'
      }
    >
      {/* Header & Band Milestone Gauge */}
      <div className="space-y-2.5">
        {!embedded && (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Target className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                Lộ trình IELTS 4.0 → {targetBand}
              </h2>
            </div>
            <span className="text-xs font-extrabold px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 shrink-0">
              Band ~{readiness.estimatedBand.toFixed(1)} / {targetBand}
            </span>
          </div>
        )}

        <div className="p-3 rounded-2xl bg-gradient-to-br from-indigo-50/70 to-violet-50/60 dark:from-indigo-950/35 dark:to-violet-950/25 border border-indigo-100 dark:border-indigo-900/50 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
              Mục tiêu Band
            </span>
            <div
              role="group"
              aria-label="Mục tiêu Band IELTS"
              className="inline-flex rounded-xl bg-white/90 dark:bg-slate-900/80 p-0.5 border border-indigo-100 dark:border-indigo-900/50"
            >
              {(['6.0', '6.5'] as const).map((b) => {
                const active = targetBand === b;
                return (
                  <button
                    key={b}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      if (!active) {
                        void onUpdateSettings({ ...settings, targetBand: b });
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition ${
                      active
                        ? b === '6.5'
                          ? 'bg-gradient-to-r from-fuchsia-600 to-rose-500 text-white shadow-xs'
                          : 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                  >
                    {b === '6.5' ? '6.5 🚀' : '6.0 🎯'}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Đã thuộc vững (≥{MATURE_INTERVAL_DAYS} ngày):{' '}
              <strong className="text-indigo-700 dark:text-indigo-300">
                {readiness.totalMastered} / {readiness.totalCards}
              </strong>
            </span>
            <span className="font-extrabold text-indigo-600 dark:text-indigo-400">
              {readiness.overallPct}%
            </span>
          </div>

          <div className="w-full h-2.5 rounded-full bg-white/80 dark:bg-slate-900/80 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-indigo-500 to-fuchsia-500 transition-all duration-500"
              style={{ width: `${Math.min(100, Math.max(readiness.overallPct > 0 ? 3 : 0, readiness.overallPct))}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[10px] font-bold text-slate-400 dark:text-slate-500">
            <span>4.0</span>
            <span>4.5</span>
            <span>5.0</span>
            <span>5.5</span>
            {targetBand === '6.5' ? (
              <>
                <span>6.0</span>
                <span className="text-fuchsia-600 dark:text-fuchsia-400">6.5 🚀</span>
              </>
            ) : (
              <span className="text-indigo-600 dark:text-indigo-400">6.0 🎯</span>
            )}
          </div>

          {targetBand === '6.5' && (
            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug pt-0.5">
              Bộ IELTS 6.0→6.5 phát âm theo yêu cầu (tự lưu cache trên máy, không tốn dung lượng gói cài đặt).
            </p>
          )}
        </div>
      </div>

      {/* Mastery Tiers (4 for Band 6.0, 5 for Band 6.5) */}
      <div className="space-y-2.5">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Tiến độ theo {readiness.tiers.length} nấc từ vựng
        </div>
        <div className="space-y-2.5">
          {readiness.tiers.map((tier) => {
            const isLoadingPlaceholder = tier.total === 0 && tier.id === 'ielts_65';
            const displayTotal = isLoadingPlaceholder
              ? CATALOG_EXPECTED_COUNTS.ielts6to65
              : tier.total;
            return (
              <div
                key={tier.id}
                className="p-2.5 rounded-2xl bg-slate-50/90 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        {tier.label}
                      </span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200/70 dark:border-slate-700">
                        {tier.bandLabel}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Thuộc:{' '}
                      <strong className="text-slate-700 dark:text-slate-200">
                        {tier.mastered}/{displayTotal}
                      </strong>{' '}
                      {isLoadingPlaceholder ? '(đang nạp bộ từ...)' : `(${tier.masteredPct}%)`}
                      {tier.learning > 0 && <span> • Đang học: {tier.learning}</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onJumpToTier(tier.deckId, tier.unitFilter)}
                    className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-50 dark:bg-slate-800 dark:hover:bg-indigo-950/60 border border-slate-200/80 dark:border-slate-700 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1 shrink-0 transition active:scale-95"
                  >
                    <span>Học</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full bg-gradient-to-r ${TIER_BAR_COLOR[tier.id]} transition-all duration-500`}
                    style={{ width: `${Math.min(100, Math.max(tier.masteredPct > 0 ? 2 : 0, tier.masteredPct))}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Retention & Spelling Accuracy 7d / 30d */}
      <div className="pt-2 border-t border-slate-100 dark:border-slate-700/70 space-y-2">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Chất lượng ghi nhớ & Chính tả
        </div>
        <div className="grid grid-cols-2 gap-2 text-center">
          <div className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800">
            <div
              className={`text-lg font-extrabold ${
                ret7.retentionPct === null
                  ? 'text-slate-400'
                  : ret7.retentionPct >= RETENTION_WARNING_THRESHOLD
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {ret7.retentionPct === null ? '—' : `${ret7.retentionPct}%`}
            </div>
            <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              Tỷ lệ nhớ 7 ngày ({ret7.totalReviews})
            </div>
          </div>

          <div className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800">
            <div
              className={`text-lg font-extrabold ${
                ret30.retentionPct === null
                  ? 'text-slate-400'
                  : ret30.retentionPct >= RETENTION_WARNING_THRESHOLD
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {ret30.retentionPct === null ? '—' : `${ret30.retentionPct}%`}
            </div>
            <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              Tỷ lệ nhớ 30 ngày ({ret30.totalReviews})
            </div>
          </div>

          <div className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800">
            <div
              className={`text-lg font-extrabold ${
                spell7.accuracyPct === null
                  ? 'text-slate-400'
                  : spell7.accuracyPct >= SPELLING_WARNING_THRESHOLD
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {spell7.accuracyPct === null ? '—' : `${spell7.accuracyPct}%`}
            </div>
            <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              Chính tả 7 ngày ({spell7.totalAttempts})
            </div>
          </div>

          <div className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800">
            <div
              className={`text-lg font-extrabold ${
                spell30.accuracyPct === null
                  ? 'text-slate-400'
                  : spell30.accuracyPct >= SPELLING_WARNING_THRESHOLD
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {spell30.accuracyPct === null ? '—' : `${spell30.accuracyPct}%`}
            </div>
            <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              Chính tả 30 ngày ({spell30.totalAttempts})
            </div>
          </div>
        </div>
      </div>

      {/* Actionable Recommendations */}
      {recommendations.length > 0 && (
        <div className="pt-2 border-t border-slate-100 dark:border-slate-700/70 space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Khuyến nghị hành động
          </div>
          <div className="space-y-2">
            {recommendations.map((rec) => {
              const boxClass =
                rec.severity === 'warning'
                  ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/60 text-amber-950 dark:text-amber-100'
                  : rec.severity === 'success'
                    ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-800/60 text-emerald-950 dark:text-emerald-100'
                    : 'bg-sky-50/80 dark:bg-sky-950/30 border-sky-200/80 dark:border-sky-800/60 text-sky-950 dark:text-sky-100';

              const Icon =
                rec.severity === 'warning'
                  ? AlertTriangle
                  : rec.severity === 'success'
                    ? CheckCircle2
                    : Info;

              return (
                <div key={rec.id} className={`p-3 rounded-2xl border space-y-2 ${boxClass}`}>
                  <div className="flex items-start gap-2">
                    <Icon className="w-4 h-4 shrink-0 mt-0.5 opacity-85" />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-bold leading-snug">{rec.title}</div>
                      <p className="text-[11px] opacity-85 leading-relaxed">{rec.description}</p>
                    </div>
                  </div>
                  {rec.actionLabel && rec.actionType && (
                    <button
                      type="button"
                      onClick={() => void handleRecommendationAction(rec.actionType)}
                      className="w-full py-2 px-3 rounded-xl bg-white/90 hover:bg-white dark:bg-slate-900/80 dark:hover:bg-slate-900 text-xs font-bold text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 transition active:scale-[0.98]"
                    >
                      {rec.actionLabel}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Top Spelling Mistakes */}
      <div className="pt-2 border-t border-slate-100 dark:border-slate-700/70 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Top từ hay gõ sai (30 ngày)
          </div>
          {topMistakes.length > 0 && (
            <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
              {topMistakes.length} từ cần luyện
            </span>
          )}
        </div>

        {topMistakes.length === 0 ? (
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Chưa ghi nhận lỗi chính tả nào trong 30 ngày qua. Khi bạn làm bài <strong>Nghe & gõ (Dictation)</strong> hoặc <strong>Điền từ (Cloze)</strong>, các từ hay sai sẽ tự động tổng hợp tại đây.
          </div>
        ) : (
          <div className="space-y-2">
            <div className="space-y-1.5">
              {visibleMistakes.map((item) => (
                <div
                  key={item.cardId}
                  className="p-2.5 rounded-2xl bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200/60 dark:border-rose-900/40 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                        {item.card.word}
                      </span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                        {item.card.pos}
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300">
                        Sai {item.wrongCount}/{item.totalAttempts}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                      {item.card.meaning}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void speakText(item.card.word, {
                        accent: settings.accent,
                        rate: 1.0,
                        pos: item.card.pos,
                        ipa: item.card.ipa,
                        audioSource: settings.audioSource ?? 'online_first',
                        audioScope: 'word',
                        onUnsupported: onToast
                      })
                    }
                    className="p-2 rounded-xl bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-300 border border-slate-200/70 dark:border-slate-700 shrink-0 active:scale-90"
                    title="Nghe phát âm"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            {topMistakes.length > 5 && (
              <button
                type="button"
                onClick={() => setShowAllMistakes((prev) => !prev)}
                className="w-full py-1.5 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                {showAllMistakes ? 'Thu gọn' : `Xem tất cả ${topMistakes.length} từ`}
              </button>
            )}

            {/* Quick actions: Practice Dictation + Save to Custom Deck */}
            <div className="pt-1 space-y-2">
              <button
                type="button"
                onClick={() => onPracticeMistakes(topMistakes.map((m) => m.cardId))}
                className="w-full py-2.5 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm shadow-indigo-500/20 transition active:scale-[0.98]"
              >
                <Headphones className="w-3.5 h-3.5" />
                <span>Ôn nhanh {topMistakes.length} từ hay sai (Nghe & gõ)</span>
              </button>

              <div className="flex items-center gap-1.5">
                <select
                  id="readiness-mistakes-target-deck"
                  name="targetDeck"
                  aria-label="Chọn bộ từ lưu lỗi chính tả"
                  value={selectedTargetDeck}
                  onChange={(e) => setSelectedTargetDeck(e.target.value)}
                  className="flex-1 min-w-0 px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none truncate"
                >
                  <option value="__auto__">🎧 Lỗi chính tả IELTS (Tự động)</option>
                  {customDecks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.icon} {d.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={savingMistakes}
                  onClick={() => void handleSaveMistakes()}
                  className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 dark:bg-slate-700/80 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-1 shrink-0 transition active:scale-95"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>{savingMistakes ? 'Đang lưu...' : 'Lưu bộ từ'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
