import { DEFAULT_DAY_ROLLOVER_HOUR, getStudyDateStr } from './date';
import {
  computeExamPlan,
  computeLeechSummary,
  computeWorkloadForecast,
  formatIsoDateVi,
  WORKLOAD_MODERATE_THRESHOLD
} from './examPlanner';
import {
  getLocalTimePartsInZone,
  getLocalWeekdayInZone,
  normalizeNotificationSettings,
  parseTimeToMinutes
} from './notificationSchedule';
import { DEBT_RECOVERY_TARGET, type StreakEvaluation } from './streak';
import { analyzeStudyHabit, circularMinutesDiff } from './studyHabit';
import { computeWeeklyDigestSummary } from './weeklyDigest';
import type { EffectiveCard, ReviewLog, UserSettings } from '../types/vocab';

export * from './notificationSchedule';
export * from './studyHabit';
export * from './weeklyDigest';

export type SmartAlertSeverity = 'urgent' | 'warning' | 'info';

export type SmartAlertKind =
  | 'debt_recovery'
  | 'shield_saved'
  | 'streak_pending'
  | 'exam_milestone'
  | 'heavy_workload'
  | 'leech_rescue'
  | 'weekly_recap'
  | 'smart_time_suggestion'
  | 'due_ready';

export type SmartAlertAction =
  | { type: 'study' }
  | { type: 'streak' }
  | { type: 'progress' }
  | { type: 'open_weekly_recap' }
  | { type: 'apply_smart_time'; recommendedTime: string }
  | { type: 'practice_leeches'; cardIds: string[]; label: string }
  | { type: 'settings' };

export interface SmartAlert {
  id: string;
  kind: SmartAlertKind;
  severity: SmartAlertSeverity;
  title: string;
  body: string;
  actionLabel: string;
  action: SmartAlertAction;
  dismissible: boolean;
}

export interface ComputeSmartAlertsInput {
  cards: EffectiveCard[];
  streakEval: StreakEvaluation;
  settings: UserSettings;
  reviewLogs?: ReviewLog[];
  now?: number;
}

/**
 * Compute prioritized, non-spammy In-App Smart Alerts directly from live FSRS,
 * Hardcore Streak, Exam Planner, and Leech state. Works 100% offline.
 */
export function computeSmartAlerts(input: ComputeSmartAlertsInput): SmartAlert[] {
  const now = input.now ?? Date.now();
  const rolloverHour = input.settings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const studyDate = getStudyDateStr(new Date(now), rolloverHour);
  const notif = normalizeNotificationSettings(input.settings.notifications);
  const { streakEval, cards, settings } = input;
  const alerts: SmartAlert[] = [];

  // 1. Urgent: 2x Debt Recovery
  if (streakEval.mode === 'at_risk_debt') {
    alerts.push({
      id: `debt_recovery:${studyDate}`,
      kind: 'debt_recovery',
      severity: 'urgent',
      title: `Báo động trả nợ cứu chuỗi ${streakEval.stats.streak} ngày`,
      body: `Còn thiếu ${streakEval.remainingCount}/${DEBT_RECOVERY_TARGET} lượt nhớ đúng hôm nay để giữ chuỗi không bị reset về 0.`,
      actionLabel: 'Vào trả nợ ngay',
      action: { type: 'study' },
      dismissible: false
    });
  }

  // 2. Warning: Shield saved yesterday
  if (streakEval.shieldSavedYesterday && streakEval.mode !== 'earned_today') {
    alerts.push({
      id: `shield_saved:${studyDate}`,
      kind: 'shield_saved',
      severity: 'warning',
      title: 'Khiên kỷ luật vừa cứu chuỗi hôm qua 🛡️',
      body: 'Hiện bạn còn 0 khiên. Hãy hoàn thành mục tiêu hôm nay để giữ vững chuỗi nhé.',
      actionLabel: 'Xem chi tiết chuỗi',
      action: { type: 'streak' },
      dismissible: true
    });
  }

  // 3. Warning/Urgent: Pending streak today (only when user has an active streak > 0)
  if (streakEval.mode === 'pending_today' && streakEval.stats.streak > 0) {
    const nowDate = new Date(now);
    const currentMin = nowDate.getHours() * 60 + nowDate.getMinutes();
    const reminderMin = parseTimeToMinutes(notif.dailyReminderTime);
    const isLate = currentMin >= reminderMin || nowDate.getHours() < rolloverHour;

    alerts.push({
      id: `streak_pending:${studyDate}`,
      kind: 'streak_pending',
      severity: isLate ? 'warning' : 'info',
      title: `Chưa thắp lửa chuỗi ${streakEval.stats.streak} ngày`,
      body: `Còn thiếu ${streakEval.remainingCount} lượt nhớ đúng (${streakEval.progressCount}/${streakEval.targetCount}) để giữ chuỗi hôm nay.`,
      actionLabel: 'Học ngay',
      action: { type: 'study' },
      dismissible: true
    });
  }

  // 4. Exam milestones & heavy workload alerts
  if (notif.examAndLoadAlerts) {
    const examPlan = computeExamPlan(cards, {
      examDate: settings.examDate,
      scope: settings.examScope,
      now,
      rolloverHour,
      currentNewLimit: settings.dailyNewLimit
    });

    if (examPlan.examDate && examPlan.daysRemaining !== null) {
      if (examPlan.paceStatus === 'exam_today') {
        alerts.push({
          id: `exam_today:${examPlan.examDate}`,
          kind: 'exam_milestone',
          severity: 'urgent',
          title: 'Hôm nay là ngày thi! 🎯',
          body: `Bạn đã thành thạo ${examPlan.masteredCards}/${examPlan.totalCards} từ (${examPlan.masteredPct}%). Ôn nhẹ để tự tin bước vào phòng thi nhé!`,
          actionLabel: 'Xem tiến độ',
          action: { type: 'progress' },
          dismissible: true
        });
      } else if (examPlan.daysRemaining > 0 && examPlan.daysRemaining <= 7) {
        alerts.push({
          id: `exam_week:${studyDate}`,
          kind: 'exam_milestone',
          severity: 'warning',
          title: `Còn ${examPlan.daysRemaining} ngày tới ngày thi (${formatIsoDateVi(examPlan.examDate)})`,
          body: `Tập trung ôn chắc ${examPlan.learningCards} từ đang học và giữ nhịp ổn định.`,
          actionLabel: 'Mở kế hoạch thi',
          action: { type: 'progress' },
          dismissible: true
        });
      } else if (examPlan.paceStatus === 'consolidation') {
        alerts.push({
          id: `exam_consolidation:${studyDate}`,
          kind: 'exam_milestone',
          severity: 'info',
          title: `Giai đoạn nước rút (${examPlan.daysRemaining} ngày cuối)`,
          body: 'Ưu tiên củng cố từ đã học thay vì nạp quá nhiều từ mới để tối đa tỷ lệ nhớ ngày thi.',
          actionLabel: 'Xem kế hoạch thi',
          action: { type: 'progress' },
          dismissible: true
        });
      }
    }

    const workload = computeWorkloadForecast(cards, {
      days: 7,
      now,
      rolloverHour,
      examDate: settings.examDate
    });

    if (workload.todayCount >= WORKLOAD_MODERATE_THRESHOLD) {
      const isHeavy = workload.days[0]?.severity === 'heavy';
      alerts.push({
        id: `heavy_workload:${studyDate}`,
        kind: 'heavy_workload',
        severity: isHeavy ? 'warning' : 'info',
        title: isHeavy
          ? `Tải ôn hôm nay khá cao (${workload.todayCount} thẻ)`
          : `Hôm nay có ${workload.todayCount} thẻ đến hạn`,
        body: `Ước tính khoảng ${workload.todayMinutes} phút. Nên chia thành 2 phiên ngắn sáng/tối để đỡ mệt.`,
        actionLabel: 'Bắt đầu ôn',
        action: { type: 'study' },
        dismissible: true
      });
    }
  }

  // 5. Leech rescue nudge
  if (notif.leechAlerts) {
    const leeches = computeLeechSummary(cards, settings.leechThreshold);
    if (leeches.activeLeeches.length > 0) {
      const sample = leeches.activeLeeches
        .slice(0, 3)
        .map((c) => c.word)
        .join(', ');
      const topIds = leeches.activeLeeches.slice(0, 15).map((c) => c.id);
      alerts.push({
        id: `leech_rescue:${studyDate}:${leeches.activeLeeches.length}`,
        kind: 'leech_rescue',
        severity: 'info',
        title: `Có ${leeches.activeLeeches.length} từ "khó nhằn" (Leech)`,
        body: `Các từ hay quên nhất: ${sample}${leeches.activeLeeches.length > 3 ? '...' : ''}. Làm phiên giải cứu nhanh để phá bẫy nhớ nhầm!`,
        actionLabel: `Giải cứu ${topIds.length} từ`,
        action: {
          type: 'practice_leeches',
          cardIds: topIds,
          label: `🩹 Giải cứu từ khó (${topIds.length} từ)`
        },
        dismissible: true
      });
    }
  }

  // 6. Personalized Weekly Recap nudge (Sunday >= 18:00 or Monday, when user studied >= 5 reviews)
  if (notif.weeklyRecapEnabled && input.reviewLogs && input.reviewLogs.length > 0) {
    const nowDate = new Date(now);
    const local = getLocalTimePartsInZone(nowDate, notif.timezone);
    const weekday = getLocalWeekdayInZone(nowDate, notif.timezone);
    const isRecapWindow = (weekday === 0 && local.hour >= 18) || weekday === 1;

    if (isRecapWindow) {
      const digest = computeWeeklyDigestSummary({
        logs: input.reviewLogs,
        cards,
        streak: streakEval.stats.streak,
        longestStreak: streakEval.stats.longestStreak ?? streakEval.stats.streak,
        timezone: notif.timezone,
        rolloverHour,
        leechThreshold: settings.leechThreshold,
        examDate: settings.examDate,
        quietHoursEnabled: notif.quietHoursEnabled,
        quietHoursStart: notif.quietHoursStart,
        quietHoursEnd: notif.quietHoursEnd,
        now
      });
      if (digest.totalReviews >= 5) {
        alerts.push({
          id: `weekly_recap:${digest.weekKey}`,
          kind: 'weekly_recap',
          severity: 'info',
          title: `Tổng kết tuần (${digest.rangeLabel}) đã sẵn sàng 📊`,
          body: `${digest.headline}${digest.retentionPct !== null ? ` • Tỷ lệ nhớ ${digest.retentionPct}%.` : '.'}`,
          actionLabel: 'Xem tổng kết tuần',
          action: { type: 'open_weekly_recap' },
          dismissible: true
        });
      }
    }
  }

  // 7. Smart study-hour suggestion (only when high-confidence habit differs >= 60m & auto-mode is off)
  if (!notif.smartReminderAuto && input.reviewLogs && input.reviewLogs.length > 0) {
    const habit = analyzeStudyHabit(input.reviewLogs, {
      timezone: notif.timezone,
      rolloverHour,
      quietHoursEnabled: notif.quietHoursEnabled,
      quietHoursStart: notif.quietHoursStart,
      quietHoursEnd: notif.quietHoursEnd,
      now
    });
    if (
      habit.hasEnoughData &&
      habit.confidence === 'high' &&
      habit.recommendedReminderTime &&
      habit.peakHabitTime &&
      circularMinutesDiff(notif.dailyReminderTime, habit.recommendedReminderTime) >= 60
    ) {
      alerts.push({
        id: `smart_time:${studyDate}:${habit.recommendedReminderTime}`,
        kind: 'smart_time_suggestion',
        severity: 'info',
        title: `Gợi ý đổi giờ nhắc sang ${habit.recommendedReminderTime}`,
        body: `Trong ${habit.windowDaysUsed} ngày qua bạn thường bắt đầu học lúc ~${habit.peakHabitTime} (hiện đang đặt ${notif.dailyReminderTime}).`,
        actionLabel: `Áp dụng ${habit.recommendedReminderTime}`,
        action: {
          type: 'apply_smart_time',
          recommendedTime: habit.recommendedReminderTime
        },
        dismissible: true
      });
    }
  }

  // 8. Gentle due-ready summary if no urgent/streak/heavy alert is already shown
  const hasStudyNudge = alerts.some(
    (a) =>
      a.kind === 'debt_recovery' ||
      a.kind === 'streak_pending' ||
      a.kind === 'heavy_workload'
  );
  if (
    !hasStudyNudge &&
    streakEval.mode !== 'earned_today' &&
    streakEval.unresolvedDueTodayCount > 0
  ) {
    const due = streakEval.unresolvedDueTodayCount;
    alerts.push({
      id: `due_ready:${studyDate}`,
      kind: 'due_ready',
      severity: 'info',
      title: `${due} thẻ FSRS đang chờ ôn hôm nay`,
      body: `Ước tính chỉ mất ~${Math.max(1, Math.round((due * 8) / 60))} phút để dọn sạch hàng đợi.`,
      actionLabel: 'Vào ôn ngay',
      action: { type: 'study' },
      dismissible: true
    });
  }

  return alerts;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatIcsUtcStamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export interface GenerateReminderIcsOptions {
  dailyReminderTime: string;
  timezone: string;
  examDate?: string | null;
  appUrl?: string;
  now?: Date;
}

/**
 * Generate an RFC 5545 .ics calendar file with a daily recurring 15-minute study
 * reminder (plus optional exam day all-day event). Works 100% offline with Apple Calendar,
 * Google Calendar, and Outlook without requiring an account or Web Push.
 */
export function generateReminderIcs(options: GenerateReminderIcsOptions): string {
  const now = options.now ?? new Date();
  const notif = normalizeNotificationSettings({
    dailyReminderTime: options.dailyReminderTime,
    timezone: options.timezone
  });
  const [hourStr, minStr] = notif.dailyReminderTime.split(':');
  const hour = Number(hourStr);
  const minute = Number(minStr);

  // Start today (or tomorrow if today's slot already passed)
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
  if (start.getTime() < now.getTime() - 60_000) {
    start.setDate(start.getDate() + 1);
  }
  const end = new Date(start.getTime() + 15 * 60 * 1000);

  const fmtLocal = (d: Date) =>
    `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}T${pad2(d.getHours())}${pad2(d.getMinutes())}00`;

  const dtstamp = formatIcsUtcStamp(now);
  const appUrl = options.appUrl?.trim() || 'https://vocabflow.vercel.app';
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//KiwiVocab//Study Reminders//VI',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:KiwiVocab — Lịch học từ vựng',
    `X-WR-TIMEZONE:${notif.timezone}`,
    'BEGIN:VEVENT',
    `UID:kiwivocab-daily-reminder-${notif.dailyReminderTime.replace(':', '')}@kiwivocab`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART;TZID=${notif.timezone}:${fmtLocal(start)}`,
    `DTEND;TZID=${notif.timezone}:${fmtLocal(end)}`,
    'RRULE:FREQ=DAILY',
    `SUMMARY:${escapeIcsText('🐰 Ôn từ vựng cùng KiwiVocab (15 phút)')}`,
    `DESCRIPTION:${escapeIcsText(`Hoàn thành mục tiêu 15 lượt nhớ FSRS hôm nay để giữ chuỗi kỷ luật!\nMở app: ${appUrl}`)}`,
    `URL:${appUrl}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER:PT0M',
    `DESCRIPTION:${escapeIcsText('Đến giờ ôn từ vựng KiwiVocab rồi!')}`,
    'END:VALARM',
    'END:VEVENT'
  ];

  if (options.examDate && /^\d{4}-\d{2}-\d{2}$/.test(options.examDate)) {
    const compact = options.examDate.replace(/-/g, '');
    const [ey, em, ed] = options.examDate.split('-').map(Number);
    const nextDay = new Date(Date.UTC(ey, em - 1, ed + 1));
    const nextCompact = `${nextDay.getUTCFullYear()}${pad2(nextDay.getUTCMonth() + 1)}${pad2(nextDay.getUTCDate())}`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:kiwivocab-exam-${compact}@kiwivocab`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${compact}`,
      `DTEND;VALUE=DATE:${nextCompact}`,
      `SUMMARY:${escapeIcsText('🎯 Ngày thi IELTS — KiwiVocab')}`,
      `DESCRIPTION:${escapeIcsText('Chúc bạn tự tin và đạt band điểm mục tiêu!')}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:-P1D',
      `DESCRIPTION:${escapeIcsText('Còn 1 ngày tới kỳ thi — ôn nhẹ từ trọng tâm trên KiwiVocab nhé!')}`,
      'END:VALARM',
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}
