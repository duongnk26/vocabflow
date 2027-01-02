import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Flame,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  X
} from 'lucide-react';
import { DEFAULT_DAY_ROLLOVER_HOUR, getLocalDateStr } from '../domain/date';
import { getDeckLimits } from '../domain/deckHelpers';
import {
  computeExamPlan,
  computeLeechSummary,
  formatIsoDateVi,
  sanitizeExamScope
} from '../domain/examPlanner';
import { sanitizeUserTargetBand } from '../domain/stats';
import { DEFAULT_LEECH_THRESHOLD } from '../domain/sm2';
import { speakText } from '../domain/tts';
import type {
  EffectiveCard,
  ExamPaceScope,
  UserSettings
} from '../types/vocab';

interface ExamPlannerCardProps {
  cards: EffectiveCard[];
  settings: UserSettings;
  now: number;
  onUpdateSettings: (next: UserSettings) => Promise<void>;
  onPracticeLeeches: (cardIds: string[], label: string) => void;
  onToggleSuspend: (card: EffectiveCard) => Promise<void>;
  onToast?: (msg: string) => void;
}

const SCOPE_OPTIONS: ReadonlyArray<{ id: ExamPaceScope; label: string }> = [
  { id: 'ielts_only', label: 'IELTS 4→6' },
  { id: 'ielts_65', label: 'IELTS 6.5' },
  { id: 'ielts_full', label: 'Ox + IELTS' },
  { id: 'all', label: 'Toàn bộ' }
];

const QUICK_DATE_OFFSETS = [
  { days: 30, label: '+30 ngày' },
  { days: 60, label: '+60 ngày' },
  { days: 90, label: '+90 ngày' }
] as const;

export function ExamPlannerCard({
  cards,
  settings,
  now,
  onUpdateSettings,
  onPracticeLeeches,
  onToggleSuspend,
  onToast
}: ExamPlannerCardProps) {
  const [showAllLeeches, setShowAllLeeches] = useState(false);
  const examDateInputId = 'exam-planner-date-input';

  const rolloverHour = settings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const leechThreshold = settings.leechThreshold ?? DEFAULT_LEECH_THRESHOLD;
  const scope = sanitizeExamScope(settings.examScope);
  const targetBand = sanitizeUserTargetBand(settings.targetBand);

  const currentScopeNewLimit = useMemo(() => {
    if (scope === 'ielts_only') return getDeckLimits(settings, 'ielts4to6').dailyNewLimit;
    if (scope === 'ielts_65') return getDeckLimits(settings, 'ielts6to65').dailyNewLimit;
    if (scope === 'ielts_full') {
      return (
        getDeckLimits(settings, 'ielts4to6').dailyNewLimit +
        getDeckLimits(settings, 'oxford3000').dailyNewLimit +
        (targetBand === '6.5' ? getDeckLimits(settings, 'ielts6to65').dailyNewLimit : 0)
      );
    }
    return settings.dailyNewLimit ?? 15;
  }, [scope, settings, targetBand]);

  const plan = useMemo(
    () =>
      computeExamPlan(cards, {
        examDate: settings.examDate,
        scope,
        targetBand,
        now,
        rolloverHour,
        currentNewLimit: currentScopeNewLimit
      }),
    [cards, settings.examDate, scope, targetBand, now, rolloverHour, currentScopeNewLimit]
  );

  const leechSummary = useMemo(
    () => computeLeechSummary(cards, leechThreshold),
    [cards, leechThreshold]
  );

  const handleSetExamDate = (nextDate: string | null) => {
    void onUpdateSettings({
      ...settings,
      examDate: nextDate
    });
  };

  const handleSetScope = (nextScope: ExamPaceScope) => {
    void onUpdateSettings({
      ...settings,
      examScope: nextScope
    });
  };

  const handleApplySuggestedPace = async () => {
    const targetLimit = plan.suggestedPresetLimit;
    if (!targetLimit) return;

    const currentDeckLimits = settings.deckLimits || {};
    if (scope === 'ielts_only') {
      const ieltsCur = getDeckLimits(settings, 'ielts4to6');
      await onUpdateSettings({
        ...settings,
        deckLimits: {
          ...currentDeckLimits,
          ielts4to6: { ...ieltsCur, dailyNewLimit: targetLimit }
        }
      });
      onToast?.(`Đã đặt hạn mức IELTS 4→6: ${targetLimit} từ mới/ngày.`);
      return;
    }

    if (scope === 'ielts_65') {
      const ielts65Cur = getDeckLimits(settings, 'ielts6to65');
      await onUpdateSettings({
        ...settings,
        deckLimits: {
          ...currentDeckLimits,
          ielts6to65: { ...ielts65Cur, dailyNewLimit: targetLimit }
        }
      });
      onToast?.(`Đã đặt hạn mức IELTS 6.5: ${targetLimit} từ mới/ngày.`);
      return;
    }

    if (scope === 'ielts_full') {
      const ieltsCur = getDeckLimits(settings, 'ielts4to6');
      const oxCur = getDeckLimits(settings, 'oxford3000');
      if (targetBand === '6.5') {
        const ielts65Cur = getDeckLimits(settings, 'ielts6to65');
        const ieltsShare = Math.max(5, Math.min(targetLimit, Math.round((targetLimit * 0.35) / 5) * 5));
        const ielts65Share = Math.max(5, Math.min(targetLimit, Math.round((targetLimit * 0.25) / 5) * 5));
        const oxShare = Math.max(5, Math.min(50, Math.round((targetLimit - ieltsShare - ielts65Share) / 5) * 5));
        await onUpdateSettings({
          ...settings,
          dailyNewLimit: targetLimit,
          deckLimits: {
            ...currentDeckLimits,
            ielts4to6: { ...ieltsCur, dailyNewLimit: ieltsShare },
            ielts6to65: { ...ielts65Cur, dailyNewLimit: ielts65Share },
            oxford3000: { ...oxCur, dailyNewLimit: oxShare }
          }
        });
        onToast?.(
          `Đã chia nhịp học: IELTS 4→6 (${ieltsShare}) + 6.5 (${ielts65Share}) + Oxford (${oxShare}) từ mới/ngày.`
        );
        return;
      }
      const ieltsShare = Math.max(5, Math.min(targetLimit, Math.round((targetLimit * 0.4) / 5) * 5));
      const oxShare = Math.max(5, Math.min(50, Math.round((targetLimit - ieltsShare) / 5) * 5));
      await onUpdateSettings({
        ...settings,
        dailyNewLimit: targetLimit,
        deckLimits: {
          ...currentDeckLimits,
          ielts4to6: { ...ieltsCur, dailyNewLimit: ieltsShare },
          oxford3000: { ...oxCur, dailyNewLimit: oxShare }
        }
      });
      onToast?.(`Đã chia nhịp học: IELTS ${ieltsShare} + Oxford ${oxShare} từ mới/ngày.`);
      return;
    }

    await onUpdateSettings({
      ...settings,
      dailyNewLimit: targetLimit
    });
    onToast?.(`Đã đặt hạn mức chung: ${targetLimit} từ mới/ngày.`);
  };

  const allLeechCards = useMemo(
    () => [...leechSummary.activeLeeches, ...leechSummary.suspendedLeeches],
    [leechSummary.activeLeeches, leechSummary.suspendedLeeches]
  );

  const visibleLeeches = showAllLeeches ? allLeechCards : allLeechCards.slice(0, 5);
  const rescueTargetCards =
    leechSummary.activeLeeches.length > 0
      ? leechSummary.activeLeeches
      : leechSummary.atRiskCards.slice(0, 15);

  const statusTone = (() => {
    switch (plan.paceStatus) {
      case 'completed':
      case 'comfortable':
        return 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-800/60 text-emerald-950 dark:text-emerald-100';
      case 'moderate':
      case 'consolidation':
        return 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/60 text-amber-950 dark:text-amber-100';
      case 'intense':
        return 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200/80 dark:border-rose-800/60 text-rose-950 dark:text-rose-100';
      case 'exam_today':
        return 'bg-indigo-50/80 dark:bg-indigo-950/35 border-indigo-200/80 dark:border-indigo-800/60 text-indigo-950 dark:text-indigo-100';
      default:
        return 'bg-slate-50 dark:bg-slate-900/70 border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-200';
    }
  })();

  const minDateStr = getLocalDateStr(new Date(now));

  return (
    <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-4">
      {/* Section 1: Exam Countdown & Pace Calculator */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <CalendarClock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
              Đếm ngược ngày thi & Nhịp học
            </h2>
          </div>
          {plan.daysRemaining !== null && plan.daysRemaining >= 0 && (
            <span className="text-xs font-extrabold px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 shrink-0">
              {plan.daysRemaining === 0 ? 'Thi hôm nay 🎯' : `Còn ${plan.daysRemaining} ngày`}
            </span>
          )}
        </div>

        {/* Date Picker + Quick Presets */}
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <input
              id={examDateInputId}
              name="examDate"
              type="date"
              aria-label="Chọn ngày thi dự kiến"
              min={minDateStr}
              value={plan.examDate ?? ''}
              onChange={(e) => handleSetExamDate(e.target.value || null)}
              className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-indigo-500/40"
            />
            {plan.examDate && (
              <button
                type="button"
                onClick={() => handleSetExamDate(null)}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/80 text-slate-500 dark:text-slate-300 transition active:scale-95"
                title="Xóa ngày thi"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              {QUICK_DATE_OFFSETS.map((preset) => (
                <button
                  key={preset.days}
                  type="button"
                  onClick={() =>
                    handleSetExamDate(getLocalDateStr(new Date(now), preset.days))
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 dark:bg-slate-700/70 dark:hover:bg-indigo-950/50 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 transition active:scale-95"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Scope Selector — dedicated full-width 4-column row for mobile ergonomics */}
            <div
              role="group"
              aria-label="Phạm vi ôn tập theo ngày thi"
              className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 dark:bg-slate-900/80 p-1"
            >
              {SCOPE_OPTIONS.map((opt) => {
                const active = scope === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSetScope(opt.id)}
                    className={`min-h-[34px] px-1.5 py-1 rounded-lg text-[11px] font-bold truncate transition active:scale-[0.98] ${
                      active
                        ? opt.id === 'ielts_65'
                          ? 'bg-gradient-to-r from-fuchsia-600 to-rose-500 text-white shadow-xs'
                          : 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Pace Result Panel */}
        <div className={`p-3 rounded-2xl border space-y-2 ${statusTone}`}>
          {plan.paceStatus === 'unset' && (
            <div className="text-xs leading-relaxed opacity-90">
              Chọn <strong>ngày thi dự kiến</strong> để tính số từ mới cần học mỗi ngày (tự động chừa{' '}
              <strong>{plan.bufferDays} ngày cuối</strong> chỉ ôn củng cố giúp FSRS chốt trí nhớ dài hạn).
              {plan.projectedTotalDays !== null && plan.projectedTotalDays > 0 && (
                <div className="mt-1 text-[11px] opacity-80">
                  Với hạn mức hiện tại ({currentScopeNewLimit} từ mới/ngày), dự kiến cần khoảng{' '}
                  <strong>{plan.projectedTotalDays} ngày</strong> để thuộc vững mục tiêu này.
                </div>
              )}
            </div>
          )}

          {plan.paceStatus === 'exam_passed' && (
            <div className="text-xs leading-relaxed">
              Ngày thi <strong>{formatIsoDateVi(plan.examDate!)}</strong> đã qua. Hãy chọn mốc thi mới để tiếp tục tính nhịp học.
            </div>
          )}

          {plan.paceStatus === 'exam_today' && (
            <div className="flex items-start gap-2 text-xs leading-relaxed">
              <Sparkles className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>Hôm nay là ngày thi ({formatIsoDateVi(plan.examDate!)})!</strong> Không nên nhồi thêm từ mới — hãy ôn nhẹ các thẻ đến hạn và giữ tinh thần thoải mái.
              </div>
            </div>
          )}

          {plan.paceStatus === 'completed' && (
            <div className="flex items-start gap-2 text-xs leading-relaxed">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>Đã mở hết từ mới trong mục tiêu!</strong> Còn{' '}
                <strong>{plan.daysRemaining} ngày</strong> đến {formatIsoDateVi(plan.examDate!)} — chỉ cần ôn đều thẻ đến hạn để nâng tỷ lệ thuộc vững ({plan.masteredPct}%).
              </div>
            </div>
          )}

          {plan.paceStatus === 'consolidation' && (
            <div className="space-y-1.5">
              <div className="flex items-start gap-2 text-xs leading-relaxed">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <strong>Giai đoạn nước rút ({plan.daysRemaining} ngày cuối):</strong> Trong{' '}
                  {plan.bufferDays} ngày trước thi, nên <strong>giảm từ mới xuống 0–5/ngày</strong> và dồn 100% thời gian ôn Review + cứu hộ từ Leech để chốt điểm chắc chắn.
                </div>
              </div>
            </div>
          )}

          {(plan.paceStatus === 'comfortable' ||
            plan.paceStatus === 'moderate' ||
            plan.paceStatus === 'intense') && (
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <div className="text-xs font-bold">
                  Nhịp đề xuất: <span className="text-base font-extrabold">{plan.recommendedNewPerDay}</span> từ mới/ngày
                </div>
                <span className="text-[10px] font-bold opacity-80">
                  {plan.effectiveNewCardDays} ngày học mới + {plan.bufferDays} ngày ôn chốt
                </span>
              </div>
              <p className="text-[11px] leading-relaxed opacity-85">
                Còn <strong>{plan.remainingNewCards} từ mới</strong> trong mục tiêu ({plan.masteredCards}/{plan.totalCards} đã thuộc vững).
                {plan.paceStatus === 'intense'
                  ? ' Nhịp này khá căng (>30 từ mới/ngày dễ gây dồn thẻ ôn) — cân nhắc chọn phạm vi IELTS 4→6 hoặc lùi ngày thi.'
                  : plan.paceStatus === 'moderate'
                    ? ' Nhịp vừa sức nếu duy trì ôn đều mỗi ngày không bỏ buổi.'
                    : ' Nhịp rất thoải mái và bền vững cho FSRS.'}
              </p>
              {plan.suggestedPresetLimit !== null && (
                <button
                  type="button"
                  onClick={() => void handleApplySuggestedPace()}
                  className="w-full py-2 px-3 rounded-xl bg-white/90 hover:bg-white dark:bg-slate-900/80 dark:hover:bg-slate-900 text-xs font-bold text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 transition active:scale-[0.98]"
                >
                  Áp dụng hạn mức {plan.suggestedPresetLimit} từ mới/ngày
                </button>
              )}
            </div>
          )}

          {/* Compact Breakdown Footer */}
          <div className="pt-1.5 border-t border-black/5 dark:border-white/10 flex items-center justify-between text-[10px] font-semibold opacity-80">
            <span>Mới: {plan.remainingNewCards}</span>
            <span>Đang học: {plan.learningCards}</span>
            <span>Đã thuộc: {plan.masteredCards} ({plan.masteredPct}%)</span>
          </div>
        </div>
      </div>

      {/* Section 2: Leech Rescue */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-700/70 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Flame className="w-4 h-4 text-rose-500 shrink-0" />
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
              Cứu hộ từ hay quên (Leech)
            </h3>
          </div>
          <span
            className={`text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
              leechSummary.totalLeeches > 0
                ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/60'
                : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {leechSummary.totalLeeches > 0
              ? `${leechSummary.totalLeeches} thẻ (≥${leechSummary.threshold} lần quên)`
              : '0 thẻ Leech'}
          </span>
        </div>

        {leechSummary.totalLeeches === 0 ? (
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 space-y-2">
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {leechSummary.atRiskCards.length > 0 ? (
                <>
                  Chưa có thẻ Leech nào, nhưng có{' '}
                  <strong className="text-amber-600 dark:text-amber-400">
                    {leechSummary.atRiskCards.length} từ dễ quên
                  </strong>{' '}
                  (quên ≥{leechSummary.atRiskThreshold} lần). Ôn sớm và viết 1 câu cá nhân sẽ chặn thẻ biến thành Leech.
                </>
              ) : (
                <>
                  Tuyệt vời! Chưa có từ nào chạm ngưỡng hay quên (≥{leechSummary.threshold} lần bấm Quên).
                </>
              )}
            </p>
            {leechSummary.atRiskCards.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onPracticeLeeches(
                    rescueTargetCards.map((c) => c.id),
                    '⚠️ Ôn sớm từ dễ quên (Cận Leech)'
                  )
                }
                className="w-full py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Ôn sớm {rescueTargetCards.length} từ dễ quên</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Các từ bị bấm Quên quá nhiều dễ làm kẹt lịch FSRS. Bấm <strong>Cứu hộ</strong> để luyện tập trung, bật <strong>Shadowing</strong> và viết <strong>1 câu cá nhân</strong> phá vòng lặp quên.
            </p>

            <div className="space-y-1.5">
              {visibleLeeches.map((card) => (
                <div
                  key={card.id}
                  className="p-2.5 rounded-2xl bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200/60 dark:border-rose-900/40 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                        {card.word}
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300">
                        Quên {card.lapses} lần
                      </span>
                      {card.isSuspended && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                          Đang tạm ngừng
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                      {card.meaning}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {card.isSuspended && (
                      <button
                        type="button"
                        onClick={() => void onToggleSuspend(card)}
                        className="p-2 rounded-xl bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 border border-slate-200/70 dark:border-slate-700 active:scale-90"
                        title="Kích hoạt lại thẻ"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void speakText(card.word, {
                          accent: settings.accent,
                          rate: 1.0,
                          pos: card.pos,
                          ipa: card.ipa,
                          audioSource: settings.audioSource ?? 'online_first',
                          audioScope: 'word',
                          onUnsupported: onToast
                        })
                      }
                      className="p-2 rounded-xl bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-300 border border-slate-200/70 dark:border-slate-700 active:scale-90"
                      title="Nghe phát âm"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {allLeechCards.length > 5 && (
              <button
                type="button"
                onClick={() => setShowAllLeeches((prev) => !prev)}
                className="w-full py-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                {showAllLeeches ? 'Thu gọn' : `Xem tất cả ${allLeechCards.length} từ Leech`}
              </button>
            )}

            {leechSummary.activeLeeches.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onPracticeLeeches(
                    leechSummary.activeLeeches.slice(0, 20).map((c) => c.id),
                    '🩸 Cứu hộ từ hay quên (Leech)'
                  )
                }
                className="w-full py-2.5 px-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm shadow-rose-500/20 transition active:scale-[0.98]"
              >
                <Flame className="w-3.5 h-3.5" />
                <span>
                  Cứu hộ {Math.min(20, leechSummary.activeLeeches.length)} từ Leech ngay
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
