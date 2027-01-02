import { DEFAULT_DAY_ROLLOVER_HOUR, getStudyDateStr, getStudyDayStartMs } from './date';
import { inferDeck, matchesUnitFilter } from './deckHelpers';
import { inferCardState, MATURE_INTERVAL_DAYS } from './sm2';
import type {
  BuiltInDeckId,
  EffectiveCard,
  ReviewLog,
  UserSettings,
  UserTargetBand
} from '../types/vocab';

const DAY_MS = 24 * 60 * 60 * 1000;

export const RETENTION_WARNING_THRESHOLD = 85;
export const RETENTION_MIN_SAMPLE = 10;
export const SPELLING_WARNING_THRESHOLD = 75;
export const SPELLING_MIN_SAMPLE = 5;
export const FOUNDATION_MASTERED_THRESHOLD_PCT = 60;
export const B2_JUMP_MIN_STUDIED = 15;

export interface RetentionSummary {
  totalReviews: number;
  passedReviews: number;
  retentionPct: number | null;
}

export interface ForecastDay {
  dateStr: string;
  label: string;
  count: number;
}

export type ReadinessTierId = 'a1_a2' | 'b1' | 'b2' | 'ielts_topics' | 'ielts_65';

export function sanitizeUserTargetBand(raw: unknown): UserTargetBand {
  return raw === '6.5' ? '6.5' : '6.0';
}

export interface ReadinessTierProgress {
  id: ReadinessTierId;
  label: string;
  bandLabel: string;
  deckId: BuiltInDeckId;
  unitFilter: string;
  total: number;
  studied: number;
  learning: number;
  mastered: number;
  masteredPct: number;
}

export interface IeltsReadinessSummary {
  targetBand: UserTargetBand;
  tiers: ReadinessTierProgress[];
  totalCards: number;
  totalStudied: number;
  totalMastered: number;
  overallPct: number;
  estimatedBand: number;
}

export interface SpellingAccuracySummary {
  totalAttempts: number;
  correctAttempts: number;
  incorrectAttempts: number;
  accuracyPct: number | null;
}

export interface SpellingMistakeItem {
  cardId: string;
  card: EffectiveCard;
  wrongCount: number;
  totalAttempts: number;
  accuracyPct: number;
  lastWrongAt: number;
}

export type RecommendationId =
  | 'low_retention'
  | 'low_spelling'
  | 'foundation_first'
  | 'start_ielts_65'
  | 'try_spelling_mode'
  | 'on_track';

export type RecommendationActionType =
  | 'lower_new_limit'
  | 'raise_retention'
  | 'practice_spelling'
  | 'focus_a1_a2'
  | 'focus_ielts_65';

export interface ReadinessRecommendation {
  id: RecommendationId;
  severity: 'warning' | 'info' | 'success';
  title: string;
  description: string;
  actionLabel?: string;
  actionType?: RecommendationActionType;
}

export function computeRetention(
  logs: ReviewLog[],
  windowDays: number,
  now: number = Date.now()
): RetentionSummary {
  const cutoff = now - windowDays * DAY_MS;
  let totalReviews = 0;
  let passedReviews = 0;

  for (const log of logs) {
    if (log.reviewedAt < cutoff) continue;
    totalReviews++;
    if (log.rating >= 2) passedReviews++;
  }

  return {
    totalReviews,
    passedReviews,
    retentionPct: totalReviews > 0 ? Math.round((passedReviews / totalReviews) * 100) : null
  };
}

export function computeFutureDueForecast(
  cards: EffectiveCard[],
  days = 7,
  now: number = Date.now(),
  rolloverHour: number = DEFAULT_DAY_ROLLOVER_HOUR
): ForecastDay[] {
  const nowDate = new Date(now);
  const forecast: ForecastDay[] = [];

  for (let i = 0; i < days; i++) {
    const dateStr = getStudyDateStr(nowDate, rolloverHour, i);
    const dayStart = getStudyDayStartMs(nowDate, rolloverHour, i);
    const dayEnd = getStudyDayStartMs(nowDate, rolloverHour, i + 1);
    let count = 0;

    for (const c of cards) {
      if (c.isSuspended || c.isNew || inferCardState(c) === 'new') continue;
      if (i === 0) {
        if (c.nextReview < dayEnd) count++;
      } else {
        if (c.nextReview >= dayStart && c.nextReview < dayEnd) count++;
      }
    }

    const parts = dateStr.split('-');
    const shortLabel = i === 0 ? 'Nay' : i === 1 ? 'Mai' : `${parts[2]}/${parts[1]}`;
    forecast.push({ dateStr, label: shortLabel, count });
  }

  return forecast;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function buildTierStats(
  id: ReadinessTierId,
  label: string,
  bandLabel: string,
  deckId: BuiltInDeckId,
  unitFilter: string,
  tierCards: EffectiveCard[]
): ReadinessTierProgress {
  let studied = 0;
  let learning = 0;
  let mastered = 0;

  for (const c of tierCards) {
    if (c.isNew) continue;
    studied++;
    if (c.interval >= MATURE_INTERVAL_DAYS) {
      mastered++;
    } else {
      learning++;
    }
  }

  const total = tierCards.length;
  const masteredPct = total > 0 ? round1((mastered / total) * 100) : 0;

  return {
    id,
    label,
    bandLabel,
    deckId,
    unitFilter,
    total,
    studied,
    learning,
    mastered,
    masteredPct
  };
}

/**
 * Compute IELTS 4.0 -> 6.0 (or 6.5) mastery progress across 4 (or 5) curriculum tiers.
 */
export function computeIeltsReadinessTiers(
  cards: EffectiveCard[],
  options?: { targetBand?: UserTargetBand }
): IeltsReadinessSummary {
  const targetBand = sanitizeUserTargetBand(options?.targetBand);
  const a1a2Cards: EffectiveCard[] = [];
  const b1Cards: EffectiveCard[] = [];
  const b2Cards: EffectiveCard[] = [];
  const ieltsCards: EffectiveCard[] = [];
  const ielts65Cards: EffectiveCard[] = [];

  for (const c of cards) {
    const deck = inferDeck(c);
    if (deck === 'ielts4to6') {
      ieltsCards.push(c);
    } else if (deck === 'ielts6to65') {
      ielts65Cards.push(c);
    } else if (deck === 'oxford3000') {
      if (matchesUnitFilter(c, 'a1-a2')) {
        a1a2Cards.push(c);
      } else if (matchesUnitFilter(c, 'b1')) {
        b1Cards.push(c);
      } else if (matchesUnitFilter(c, 'b2')) {
        b2Cards.push(c);
      }
    }
  }

  const tiers: ReadinessTierProgress[] = [
    buildTierStats('a1_a2', 'A1–A2 Foundation', 'Band 4.0–4.5', 'oxford3000', 'a1-a2', a1a2Cards),
    buildTierStats('b1', 'B1 Core', 'Band 5.0', 'oxford3000', 'b1', b1Cards),
    buildTierStats('b2', 'B2 Academic', 'Band 5.5–6.0', 'oxford3000', 'b2', b2Cards),
    buildTierStats(
      'ielts_topics',
      'IELTS Topics & Collocations',
      'Band 5.0–6.0',
      'ielts4to6',
      'all',
      ieltsCards
    )
  ];

  if (targetBand === '6.5') {
    tiers.push(
      buildTierStats(
        'ielts_65',
        'IELTS 6.5 Academic & Paraphrase',
        'Band 6.0–6.5',
        'ielts6to65',
        'all',
        ielts65Cards
      )
    );
  }

  const totalCards = tiers.reduce((sum, t) => sum + t.total, 0);
  const totalStudied = tiers.reduce((sum, t) => sum + t.studied, 0);
  const totalMastered = tiers.reduce((sum, t) => sum + t.mastered, 0);

  const overallPct =
    tiers.length > 0 ? round1(tiers.reduce((sum, t) => sum + t.masteredPct, 0) / tiers.length) : 0;
  const estimatedBand =
    targetBand === '6.5'
      ? Math.min(6.5, Math.max(4.0, round1(4.0 + (overallPct / 100) * 2.5)))
      : Math.min(6.0, Math.max(4.0, round1(4.0 + (overallPct / 100) * 2.0)));

  return {
    targetBand,
    tiers,
    totalCards,
    totalStudied,
    totalMastered,
    overallPct,
    estimatedBand
  };
}

function isSpellingLog(log: ReviewLog): boolean {
  if (typeof log.spellingCorrect !== 'boolean') return false;
  return log.mode === 'dictation' || log.mode === 'cloze' || log.mode === undefined;
}

/**
 * Compute Spelling Accuracy from `dictation` and `cloze` review logs within a rolling window.
 */
export function computeSpellingAccuracy(
  logs: ReviewLog[],
  windowDays: number,
  now: number = Date.now()
): SpellingAccuracySummary {
  const cutoff = now - windowDays * DAY_MS;
  let totalAttempts = 0;
  let correctAttempts = 0;

  for (const log of logs) {
    if (log.reviewedAt < cutoff) continue;
    if (!isSpellingLog(log)) continue;
    totalAttempts++;
    if (log.spellingCorrect) correctAttempts++;
  }

  return {
    totalAttempts,
    correctAttempts,
    incorrectAttempts: totalAttempts - correctAttempts,
    accuracyPct: totalAttempts > 0 ? Math.round((correctAttempts / totalAttempts) * 100) : null
  };
}

/**
 * Rank the most frequently misspelled active cards from `dictation` / `cloze` logs.
 */
export function computeTopSpellingMistakes(
  logs: ReviewLog[],
  cards: EffectiveCard[],
  options?: { windowDays?: number; limit?: number; now?: number }
): SpellingMistakeItem[] {
  const windowDays = options?.windowDays ?? 30;
  const limit = options?.limit ?? 10;
  const now = options?.now ?? Date.now();
  const cutoff = now - windowDays * DAY_MS;

  const cardById = new Map<string, EffectiveCard>();
  for (const c of cards) {
    cardById.set(c.id, c);
  }

  const agg = new Map<
    string,
    { wrongCount: number; totalAttempts: number; lastWrongAt: number }
  >();

  for (const log of logs) {
    if (log.reviewedAt < cutoff) continue;
    if (!isSpellingLog(log)) continue;
    if (!cardById.has(log.cardId)) continue;

    const current = agg.get(log.cardId) ?? {
      wrongCount: 0,
      totalAttempts: 0,
      lastWrongAt: 0
    };
    current.totalAttempts += 1;
    if (!log.spellingCorrect) {
      current.wrongCount += 1;
      if (log.reviewedAt > current.lastWrongAt) {
        current.lastWrongAt = log.reviewedAt;
      }
    }
    agg.set(log.cardId, current);
  }

  const items: SpellingMistakeItem[] = [];
  for (const [cardId, stat] of agg.entries()) {
    if (stat.wrongCount < 1) continue;
    const card = cardById.get(cardId);
    if (!card) continue;
    const accuracyPct = Math.round(
      ((stat.totalAttempts - stat.wrongCount) / stat.totalAttempts) * 100
    );
    items.push({
      cardId,
      card,
      wrongCount: stat.wrongCount,
      totalAttempts: stat.totalAttempts,
      accuracyPct,
      lastWrongAt: stat.lastWrongAt
    });
  }

  items.sort((a, b) => {
    if (b.wrongCount !== a.wrongCount) return b.wrongCount - a.wrongCount;
    if (a.accuracyPct !== b.accuracyPct) return a.accuracyPct - b.accuracyPct;
    return b.lastWrongAt - a.lastWrongAt;
  });

  return items.slice(0, limit);
}

/**
 * Generate actionable IELTS 4.0 -> 6.0 coaching recommendations from retention,
 * spelling accuracy, and tier mastery balance.
 */
export function generateReadinessRecommendations(input: {
  readiness: IeltsReadinessSummary;
  retention7d: RetentionSummary;
  retention30d: RetentionSummary;
  spelling7d: SpellingAccuracySummary;
  spelling30d: SpellingAccuracySummary;
  topMistakesCount: number;
  settings: UserSettings;
}): ReadinessRecommendation[] {
  const {
    readiness,
    retention7d,
    retention30d,
    spelling7d,
    spelling30d,
    topMistakesCount,
    settings
  } = input;

  const recs: ReadinessRecommendation[] = [];

  // Rule 1: True Retention < 85%
  const activeRet =
    retention7d.totalReviews >= RETENTION_MIN_SAMPLE
      ? { summary: retention7d, windowLabel: '7 ngày' }
      : retention30d.totalReviews >= RETENTION_MIN_SAMPLE
        ? { summary: retention30d, windowLabel: '30 ngày' }
        : null;

  if (
    activeRet &&
    activeRet.summary.retentionPct !== null &&
    activeRet.summary.retentionPct < RETENTION_WARNING_THRESHOLD
  ) {
    const currentNewLimit = settings.dailyNewLimit ?? 15;
    const currentDesired = settings.desiredRetention ?? 0.9;
    const preferLowerNew = currentNewLimit > 10;

    recs.push({
      id: 'low_retention',
      severity: 'warning',
      title: `Tỷ lệ nhớ ${activeRet.windowLabel} đang ở mức ${activeRet.summary.retentionPct}% (< ${RETENTION_WARNING_THRESHOLD}%)`,
      description:
        'Bạn đang quên hơi nhiều thẻ đến hạn. Nên giảm số từ mới mỗi ngày hoặc nâng mục tiêu tỷ lệ nhớ FSRS lên 95% để củng cố trí nhớ dài hạn.',
      ...(preferLowerNew
        ? { actionLabel: 'Giảm từ mới xuống 10/ngày', actionType: 'lower_new_limit' as const }
        : currentDesired < 0.95
          ? { actionLabel: 'Nâng mục tiêu nhớ lên 95%', actionType: 'raise_retention' as const }
          : {})
    });
  }

  // Rule 2: Spelling Accuracy < 75%
  const activeSpell =
    spelling7d.totalAttempts >= SPELLING_MIN_SAMPLE
      ? { summary: spelling7d, windowLabel: '7 ngày' }
      : spelling30d.totalAttempts >= SPELLING_MIN_SAMPLE
        ? { summary: spelling30d, windowLabel: '30 ngày' }
        : null;

  if (
    activeSpell &&
    activeSpell.summary.accuracyPct !== null &&
    activeSpell.summary.accuracyPct < SPELLING_WARNING_THRESHOLD
  ) {
    recs.push({
      id: 'low_spelling',
      severity: 'warning',
      title: `Độ chính xác chính tả ${activeSpell.windowLabel} đạt ${activeSpell.summary.accuracyPct}% (< ${SPELLING_WARNING_THRESHOLD}%)`,
      description:
        'Dễ mất điểm ở Listening Part 1 & 4 do sai chính tả. Hãy luyện thêm chế độ Nghe & gõ (Dictation) và ôn lại nhóm từ hay gõ sai.',
      ...(topMistakesCount > 0
        ? {
            actionLabel: `Luyện gõ ${topMistakesCount} từ hay sai`,
            actionType: 'practice_spelling' as const
          }
        : {})
    });
  }

  // Rule 3: Foundation A1-A2 incomplete while studying heavy B2
  const a1a2 = readiness.tiers.find((t) => t.id === 'a1_a2');
  const b2 = readiness.tiers.find((t) => t.id === 'b2');
  if (
    a1a2 &&
    b2 &&
    a1a2.total > 0 &&
    a1a2.masteredPct < FOUNDATION_MASTERED_THRESHOLD_PCT &&
    b2.studied >= B2_JUMP_MIN_STUDIED &&
    (b2.studied >= a1a2.studied * 0.3 || a1a2.masteredPct < 30)
  ) {
    recs.push({
      id: 'foundation_first',
      severity: 'warning',
      title: `Nền A1–A2 mới đạt ${a1a2.masteredPct}% nhưng đã học ${b2.studied} từ B2`,
      description:
        'Để lên IELTS 6.0 bền vững từ 4.0, nên ưu tiên hoàn thiện nền A1–A2 và B1 Core trước khi đẩy mạnh từ học thuật B2.',
      actionLabel: 'Học Oxford A1–A2 ngay',
      actionType: 'focus_a1_a2'
    });
  }

  // Rule 3b: Ready to begin Band 6.5 academic deck
  const ieltsTopics = readiness.tiers.find((t) => t.id === 'ielts_topics');
  const ielts65 = readiness.tiers.find((t) => t.id === 'ielts_65');
  if (
    readiness.targetBand === '6.5' &&
    ieltsTopics &&
    ielts65 &&
    ieltsTopics.masteredPct >= 60 &&
    ielts65.studied === 0
  ) {
    recs.push({
      id: 'start_ielts_65',
      severity: 'info',
      title: 'Bạn đã sẵn sàng mở bộ IELTS 6.0 → 6.5',
      description:
        'Nấc IELTS 4.0–6.0 đã vững ≥60%. Hãy bắt đầu 270 mục Hedging, danh từ học thuật & paraphrase P3/P4 để kéo Reading/Listening lên 6.5.',
      actionLabel: 'Bắt đầu bộ IELTS 6.5',
      actionType: 'focus_ielts_65'
    });
  }

  // Rule 4: Active learner with zero spelling attempts in 30d
  if (retention30d.totalReviews >= RETENTION_MIN_SAMPLE && spelling30d.totalAttempts === 0) {
    recs.push({
      id: 'try_spelling_mode',
      severity: 'info',
      title: 'Chưa có dữ liệu luyện chính tả (Dictation / Cloze)',
      description:
        'Khi thẻ lên trạng thái Ôn tập, chế độ Thông minh sẽ tự chuyển sang Nghe & gõ / Điền từ để kiểm tra chính tả chủ động cho Listening & Writing.'
    });
  }

  // Rule 5: All checks healthy
  if (
    recs.every((r) => r.severity !== 'warning') &&
    retention30d.totalReviews >= RETENTION_MIN_SAMPLE
  ) {
    recs.push({
      id: 'on_track',
      severity: 'success',
      title: `Đang đi đúng lộ trình IELTS ${readiness.targetBand} (Tỷ lệ nhớ 30 ngày: ${retention30d.retentionPct}%)`,
      description:
        `Tỷ lệ ghi nhớ và cân bằng độ khó đều ổn định. Hãy duy trì chuỗi học đều mỗi ngày để nâng số từ đã thuộc ở cả ${readiness.tiers.length} nấc.`
    });
  }

  return recs;
}
