import { DEFAULT_DAY_ROLLOVER_HOUR, diffCalendarDays } from './date.js';
import {
  DEFAULT_TIMEZONE,
  getLocalTimePartsInZone,
  getStudyDateInZone
} from './notificationSchedule.js';
import { analyzeStudyHabit, type StudyHabitInsight } from './studyHabit.js';
import {
  evaluateWeeklyIeltsProgress,
  evaluateWeeklyRealTestProgress,
  formatPointsVi,
  type WeeklyIeltsProgress,
  type WeeklyRealTestProgress
} from './practiceMotivation.js';
import type { PracticeSessionLog, WeeklyRealTestTarget } from '../types/vocab.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const MATURE_DAYS = 21;
const DEFAULT_LEECH_THRESHOLD = 8;

export interface WeeklyDigestLogInput {
  cardId: string;
  rating: number;
  intervalAfter: number;
  reviewedAt: number;
  mode?: string;
  spellingCorrect?: boolean;
}

export interface WeeklyDigestCardInput {
  id: string;
  word?: string;
  interval: number;
  nextReview: number;
  isNew: boolean;
  isSuspended: boolean;
  lapses?: number;
}

export interface WeeklyDigestInput {
  logs: WeeklyDigestLogInput[];
  cards: WeeklyDigestCardInput[];
  practiceSessions?: PracticeSessionLog[];
  streak: number;
  longestStreak: number;
  timezone?: string;
  rolloverHour?: number;
  leechThreshold?: number;
  examDate?: string | null;
  weeklyRealTestTarget?: WeeklyRealTestTarget | null;
  quietHoursEnabled?: boolean;
  quietHoursStart?: string;
  quietHoursEnd?: string;
  now?: number;
}

export interface UpcomingPeakDay {
  dateStr: string;
  label: string;
  count: number;
}

export interface WeeklyDigestSummary {
  weekKey: string;
  rangeLabel: string;
  totalReviews: number;
  prevWeekReviews: number;
  reviewsDelta: number;
  activeDays: number;
  retentionPct: number | null;
  prevRetentionPct: number | null;
  retentionDelta: number | null;
  newlyMasteredCount: number;
  totalMasteredCount: number;
  spellingAccuracyPct: number | null;
  spellingSampleCount: number;
  upcoming7dDueTotal: number;
  upcomingPeakDay: UpcomingPeakDay | null;
  activeLeechCount: number;
  topLeechWords: string[];
  topLeechIds: string[];
  currentStreak: number;
  longestStreak: number;
  examDaysRemaining: number | null;
  habit: StudyHabitInsight;
  ielts: WeeklyIeltsProgress | null;
  realTest?: WeeklyRealTestProgress | null;
  headline: string;
  coachingTip: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Compute ISO-8601 week key (e.g. "2026-W52") anchored in the user's IANA timezone.
 * Used as a stable idempotency key for weekly recap notifications.
 */
export function getIsoWeekKeyInZone(date: Date, timeZone: string = DEFAULT_TIMEZONE): string {
  const local = getLocalTimePartsInZone(date, timeZone);
  const utcDate = new Date(Date.UTC(local.year, local.month - 1, local.day));
  const dayNum = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
  const isoYear = utcDate.getUTCFullYear();
  const yearStart = Date.UTC(isoYear, 0, 1);
  const weekNo = Math.ceil(((utcDate.getTime() - yearStart) / DAY_MS + 1) / 7);
  return `${isoYear}-W${pad2(weekNo)}`;
}

function formatShortDdMm(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}`;
}

function shiftDateStr(dateStr: string, offsetDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + offsetDays));
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

/**
 * Compute a personalized 7-day learning recap from review logs and card progress.
 * Runs identically on client (offline IndexedDB) and server (Neon Postgres).
 */
export function computeWeeklyDigestSummary(input: WeeklyDigestInput): WeeklyDigestSummary {
  const now = input.now ?? Date.now();
  const nowDate = new Date(now);
  const timezone = input.timezone || DEFAULT_TIMEZONE;
  const rolloverHour = input.rolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const leechThreshold = Math.max(2, Math.floor(input.leechThreshold || DEFAULT_LEECH_THRESHOLD));

  const weekKey = getIsoWeekKeyInZone(nowDate, timezone);
  const todayStudyDate = getStudyDateInZone(nowDate, timezone, rolloverHour);
  const startStudyDate = shiftDateStr(todayStudyDate, -6);
  const rangeLabel = `${formatShortDdMm(startStudyDate)} – ${formatShortDdMm(todayStudyDate)}`;

  const cutoff7 = now - 7 * DAY_MS;
  const cutoff14 = now - 14 * DAY_MS;

  let totalReviews = 0;
  let passedReviews = 0;
  let prevWeekReviews = 0;
  let prevPassedReviews = 0;
  let spellingTotal = 0;
  let spellingCorrect = 0;

  const activeDaySet = new Set<string>();
  const maturedThisWeek = new Set<string>();
  const maturedBeforeThisWeek = new Set<string>();

  for (const log of input.logs) {
    if (log.reviewedAt > now) continue;

    if (log.reviewedAt >= cutoff7) {
      totalReviews += 1;
      if (log.rating >= 2) passedReviews += 1;
      activeDaySet.add(getStudyDateInZone(new Date(log.reviewedAt), timezone, rolloverHour));
      if (log.intervalAfter >= MATURE_DAYS) {
        maturedThisWeek.add(log.cardId);
      }
      if (
        typeof log.spellingCorrect === 'boolean' &&
        (log.mode === 'dictation' || log.mode === 'cloze' || log.mode === undefined)
      ) {
        spellingTotal += 1;
        if (log.spellingCorrect) spellingCorrect += 1;
      }
    } else {
      if (log.intervalAfter >= MATURE_DAYS) {
        maturedBeforeThisWeek.add(log.cardId);
      }
      if (log.reviewedAt >= cutoff14) {
        prevWeekReviews += 1;
        if (log.rating >= 2) prevPassedReviews += 1;
      }
    }
  }

  let newlyMasteredCount = 0;
  for (const cardId of maturedThisWeek) {
    if (!maturedBeforeThisWeek.has(cardId)) {
      newlyMasteredCount += 1;
    }
  }

  const retentionPct = totalReviews > 0 ? Math.round((passedReviews / totalReviews) * 100) : null;
  const prevRetentionPct =
    prevWeekReviews > 0 ? Math.round((prevPassedReviews / prevWeekReviews) * 100) : null;
  const retentionDelta =
    retentionPct !== null && prevRetentionPct !== null ? retentionPct - prevRetentionPct : null;

  const spellingAccuracyPct =
    spellingTotal > 0 ? Math.round((spellingCorrect / spellingTotal) * 100) : null;

  // Card-level summaries: total mastered, active leeches, upcoming 7d due forecast
  let totalMasteredCount = 0;
  const leeches: WeeklyDigestCardInput[] = [];
  const upcomingBuckets = new Map<string, number>();

  for (let i = 0; i < 7; i++) {
    upcomingBuckets.set(shiftDateStr(todayStudyDate, i), 0);
  }
  const endWindowMs = now + 7 * DAY_MS;

  for (const c of input.cards) {
    if (c.isSuspended) continue;
    if (!c.isNew && c.interval >= MATURE_DAYS) {
      totalMasteredCount += 1;
    }
    if ((c.lapses ?? 0) >= leechThreshold) {
      leeches.push(c);
    }
    if (!c.isNew && c.nextReview <= endWindowMs) {
      const targetDate =
        c.nextReview <= now
          ? todayStudyDate
          : getStudyDateInZone(new Date(c.nextReview), timezone, rolloverHour);
      if (upcomingBuckets.has(targetDate)) {
        upcomingBuckets.set(targetDate, (upcomingBuckets.get(targetDate) ?? 0) + 1);
      }
    }
  }

  leeches.sort((a, b) => (b.lapses ?? 0) - (a.lapses ?? 0));
  const topLeechWords = leeches
    .slice(0, 3)
    .map((c) => c.word)
    .filter((w): w is string => Boolean(w));
  const topLeechIds = leeches.slice(0, 15).map((c) => c.id);

  let upcoming7dDueTotal = 0;
  let upcomingPeakDay: UpcomingPeakDay | null = null;
  for (const [dateStr, count] of upcomingBuckets.entries()) {
    upcoming7dDueTotal += count;
    if (count > 0 && (!upcomingPeakDay || count > upcomingPeakDay.count)) {
      const label =
        dateStr === todayStudyDate
          ? 'Hôm nay'
          : dateStr === shiftDateStr(todayStudyDate, 1)
            ? 'Ngày mai'
            : formatShortDdMm(dateStr);
      upcomingPeakDay = { dateStr, label, count };
    }
  }

  const examDaysRemaining =
    input.examDate && /^\d{4}-\d{2}-\d{2}$/.test(input.examDate)
      ? diffCalendarDays(todayStudyDate, input.examDate)
      : null;

  const habit = analyzeStudyHabit(input.logs, {
    timezone,
    rolloverHour,
    quietHoursEnabled: input.quietHoursEnabled,
    quietHoursStart: input.quietHoursStart,
    quietHoursEnd: input.quietHoursEnd,
    now
  });

  const ielts = Array.isArray(input.practiceSessions)
    ? evaluateWeeklyIeltsProgress(input.practiceSessions, { now, rolloverHour })
    : null;
  const realTest = Array.isArray(input.practiceSessions)
    ? evaluateWeeklyRealTestProgress(input.practiceSessions, {
        now,
        rolloverHour,
        examDate: input.examDate,
        manualTarget: input.weeklyRealTestTarget
      })
    : null;

  const activeDays = Math.min(7, activeDaySet.size);
  const reviewsDelta = totalReviews - prevWeekReviews;

  let headline = 'Tuần qua bạn chưa có lượt ôn nào';
  if (totalReviews > 0) {
    if (activeDays >= 6) {
      headline = `Kỷ luật cực đỉnh: học ${activeDays}/7 ngày với ${totalReviews} lượt ôn!`;
    } else if (retentionPct !== null && retentionPct >= 90) {
      headline = `Độ nhớ ấn tượng ${retentionPct}% qua ${totalReviews} lượt ôn tuần qua`;
    } else if (reviewsDelta > 15) {
      headline = `Tăng tốc +${reviewsDelta} lượt ôn so với tuần trước!`;
    } else {
      headline = `Hoàn thành ${totalReviews} lượt ôn trong ${activeDays}/7 ngày qua`;
    }
  }

  let coachingTip = 'Bắt đầu với 1 phiên ngắn 15 thẻ hôm nay để khởi động lại nhịp học nhé.';
  if (totalReviews > 0) {
    if (retentionPct !== null && retentionPct < 85) {
      coachingTip =
        'Tỷ lệ nhớ dưới 85% — tuần tới ưu tiên ôn chắc thẻ đến hạn trước khi nạp thêm từ mới nhé.';
    } else if (leeches.length >= 3) {
      coachingTip = `Có ${leeches.length} từ khó hay quên lặp lại — dành 3 phút giải cứu Leech để nhẹ tải tuần tới.`;
    } else if (upcomingPeakDay && upcomingPeakDay.count >= 40) {
      coachingTip = `Cao điểm tuần tới rơi vào ${upcomingPeakDay.label} (~${upcomingPeakDay.count} thẻ). Chia nhỏ sáng/tối sẽ rất nhẹ nhàng.`;
    } else if (habit.hasEnoughData && habit.bestRetentionWindow) {
      coachingTip = `Bạn ghi nhớ tốt nhất vào khung ${habit.bestRetentionWindow.label} (${habit.bestRetentionWindow.retentionPct}%). Giữ vững khung giờ vàng này nhé!`;
    } else if (newlyMasteredCount > 0) {
      coachingTip = `Tuyệt vời! Bạn vừa đưa thêm ${newlyMasteredCount} từ vào vùng nhớ dài hạn (≥ 21 ngày).`;
    } else {
      coachingTip = 'Nhịp học đang rất ổn định — tiếp tục giữ chuỗi kỷ luật tuần mới nhé!';
    }
  }

  return {
    weekKey,
    rangeLabel,
    totalReviews,
    prevWeekReviews,
    reviewsDelta,
    activeDays,
    retentionPct,
    prevRetentionPct,
    retentionDelta,
    newlyMasteredCount,
    totalMasteredCount,
    spellingAccuracyPct,
    spellingSampleCount: spellingTotal,
    upcoming7dDueTotal,
    upcomingPeakDay,
    activeLeechCount: leeches.length,
    topLeechWords,
    topLeechIds,
    currentStreak: Math.max(0, Math.floor(input.streak || 0)),
    longestStreak: Math.max(0, Math.floor(input.longestStreak || 0)),
    examDaysRemaining:
      examDaysRemaining !== null && Number.isFinite(examDaysRemaining) ? examDaysRemaining : null,
    habit,
    ielts,
    realTest,
    headline,
    coachingTip
  };
}

/**
 * Format a concise plain-text weekly recap suitable for clipboard sharing.
 */
export function formatWeeklyDigestShareText(summary: WeeklyDigestSummary): string {
  const lines = [
    `🐰 KiwiVocab — Tổng kết tuần (${summary.rangeLabel})`,
    `• Lượt ôn: ${summary.totalReviews} (${summary.activeDays}/7 ngày học)`,
    `• Tỷ lệ nhớ: ${summary.retentionPct !== null ? `${summary.retentionPct}%` : 'Chưa đủ dữ liệu'}${
      summary.retentionDelta !== null && summary.retentionDelta !== 0
        ? ` (${summary.retentionDelta > 0 ? '+' : ''}${summary.retentionDelta}% so với tuần trước)`
        : ''
    }`,
    `• Từ mới thuộc dài hạn: +${summary.newlyMasteredCount} (Tổng: ${summary.totalMasteredCount})`,
    `• Chuỗi kỷ luật: ${summary.currentStreak} ngày 🔥`
  ];
  if (
    summary.ielts &&
    (summary.ielts.totalSessionsThisWeek > 0 ||
      summary.ielts.weeklyStreak > 0 ||
      summary.ielts.totalAppStars > 0)
  ) {
    const i = summary.ielts;
    lines.push(
      `• ⭐ Sao tuần App: ${formatPointsVi(i.weeklyPoints)}/${i.targetPoints}đ (Tổng: ${i.totalAppStars} ⭐ • Chuỗi: ${i.weeklyStreak} tuần)`
    );
    const skillStr = [
      `${i.coreSkillsCompleted.listening ? '✅' : '⬜'} Nghe`,
      `${i.coreSkillsCompleted.speaking ? '✅' : '⬜'} Nói`,
      `${i.coreSkillsCompleted.reading ? '✅' : '⬜'} Đọc`,
      `${i.coreSkillsCompleted.writing ? '✅' : '⬜'} Viết`
    ].join(' · ');
    lines.push(
      `• 4 kỹ năng: ${skillStr}${i.allFourSkillsBalanced ? ' (Cân bằng 4 kỹ năng 🌟)' : ''}`
    );
  }
  if (summary.realTest) {
    const rt = summary.realTest;
    lines.push(
      `• 🏆 Cúp tuần Đề thật: ${rt.completedThisWeek}/${rt.targetPerWeek} bài ≥30p (Tổng: ${rt.totalCups} 🏆 • Chuỗi: ${rt.cupStreak} tuần)`
    );
  }
  if (summary.habit.peakHabitTime) {
    lines.push(`• Khung giờ học quen thuộc: ~${summary.habit.peakHabitTime}`);
  }
  lines.push(`• Dự báo 7 ngày tới: ${summary.upcoming7dDueTotal} thẻ đến hạn`);
  return lines.join('\n');
}
