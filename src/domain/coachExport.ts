import {
  HEAD_CHIN_SHADE,
  HEAD_LEFT_EAR,
  HEAD_LEFT_EAR_TIP,
  HEAD_OUTLINE,
  HEAD_RIGHT_EAR,
  HEAD_RIGHT_EAR_TIP,
  KIWI_VOCAB_BRAND
} from '../brand/kiwiBrand';
import type { CoreIeltsSkillId, EffectiveCard, ReviewLog } from '../types/vocab';
import { CORE_IELTS_SKILLS, formatPointsVi } from './practiceMotivation';
import { computeTopSpellingMistakes } from './stats';
import type { StreakEvaluation } from './streak';
import type { WeeklyDigestSummary } from './weeklyDigest';

export const COACH_STUDENT_NAME_STORAGE_KEY = 'kiwivocab_coach_student_name';
export const COACH_CARD_WIDTH = 1080;
export const COACH_CARD_HEIGHT = 1350;
export const COACH_TOP_TROUBLED_LIMIT = 5;

const DEFAULT_LEECH_THRESHOLD = 8;
const MAX_STUDENT_NAME_LENGTH = 40;
const CANVAS_FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

const SKILL_SHORT_LABEL: Record<CoreIeltsSkillId, string> = {
  listening: 'Nghe',
  speaking: 'Nói',
  reading: 'Đọc',
  writing: 'Viết'
};

export interface CoachTroubledWord {
  cardId: string;
  word: string;
  reason: 'both' | 'leech' | 'spelling';
  lapses: number;
  wrongCount: number;
  totalSpellingAttempts: number;
  detailLabel: string;
}

/**
 * Forward-compatible summary shape for external book/paper tasks (populated in v2.4).
 * Automatically hidden in both text and PNG outputs when empty.
 */
export interface CoachExternalTaskSummary {
  title: string;
  scoreText?: string;
  completedDate?: string;
}

export interface CoachSnapshotInput {
  summary: WeeklyDigestSummary;
  cards?: EffectiveCard[];
  reviewLogs?: ReviewLog[];
  leechThreshold?: number;
  studentName?: string | null;
  streakMode?: StreakEvaluation['mode'];
  externalTasks?: CoachExternalTaskSummary[];
  now?: number;
}

export interface CoachSnapshotData {
  summary: WeeklyDigestSummary;
  studentName: string | null;
  streakMode?: StreakEvaluation['mode'];
  topTroubledWords: CoachTroubledWord[];
  externalTasks: CoachExternalTaskSummary[];
  generatedAt: number;
  generatedDateLabel: string;
  fileName: string;
}

export interface GeneratedCoachPng {
  blob: Blob;
  file: File;
  fileName: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateDdMmYyyy(epochMs: number): string {
  const d = new Date(epochMs);
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function sanitizeStudentName(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.slice(0, MAX_STUDENT_NAME_LENGTH);
}

export function readStoredCoachStudentName(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return sanitizeStudentName(window.localStorage.getItem(COACH_STUDENT_NAME_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeStoredCoachStudentName(raw: string): string | null {
  const cleaned = sanitizeStudentName(raw);
  try {
    if (typeof window === 'undefined' || !window.localStorage) return cleaned;
    if (cleaned) {
      window.localStorage.setItem(COACH_STUDENT_NAME_STORAGE_KEY, cleaned);
    } else {
      window.localStorage.removeItem(COACH_STUDENT_NAME_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / private mode failures
  }
  return cleaned;
}

export function buildCoachSnapshotFilename(weekKey: string): string {
  const safeWeek = (weekKey || '').replace(/[^A-Za-z0-9_-]/g, '') || 'weekly';
  return `kiwivocab-coach-${safeWeek}.png`;
}

/**
 * Merge active leech cards and 7-day spelling mistakes without duplicates,
 * prioritizing words that appear in both groups.
 */
export function extractTopTroubledWords(input: {
  summary: WeeklyDigestSummary;
  cards?: EffectiveCard[];
  reviewLogs?: ReviewLog[];
  leechThreshold?: number;
  limit?: number;
  now?: number;
}): CoachTroubledWord[] {
  const limit = Math.max(1, Math.floor(input.limit ?? COACH_TOP_TROUBLED_LIMIT));
  const threshold = Math.max(2, Math.floor(input.leechThreshold ?? DEFAULT_LEECH_THRESHOLD));
  const now = input.now ?? Date.now();

  if (Array.isArray(input.cards) && input.cards.length > 0) {
    const activeCards = input.cards.filter((c) => !c.isSuspended);
    const merged = new Map<
      string,
      {
        cardId: string;
        word: string;
        isLeech: boolean;
        isSpelling: boolean;
        lapses: number;
        wrongCount: number;
        totalSpellingAttempts: number;
      }
    >();

    for (const card of activeCards) {
      const lapses = Math.max(0, Math.floor(card.lapses ?? 0));
      if (lapses < threshold) continue;
      merged.set(card.id, {
        cardId: card.id,
        word: card.word,
        isLeech: true,
        isSpelling: false,
        lapses,
        wrongCount: 0,
        totalSpellingAttempts: 0
      });
    }

    if (Array.isArray(input.reviewLogs) && input.reviewLogs.length > 0) {
      const spellingMistakes = computeTopSpellingMistakes(input.reviewLogs, activeCards, {
        windowDays: 7,
        limit: 12,
        now
      });
      for (const item of spellingMistakes) {
        const existing = merged.get(item.cardId);
        if (existing) {
          existing.isSpelling = true;
          existing.wrongCount = item.wrongCount;
          existing.totalSpellingAttempts = item.totalAttempts;
        } else {
          merged.set(item.cardId, {
            cardId: item.cardId,
            word: item.card.word,
            isLeech: false,
            isSpelling: true,
            lapses: Math.max(0, Math.floor(item.card.lapses ?? 0)),
            wrongCount: item.wrongCount,
            totalSpellingAttempts: item.totalAttempts
          });
        }
      }
    }

    const reasonRank: Record<CoachTroubledWord['reason'], number> = {
      both: 0,
      leech: 1,
      spelling: 2
    };

    const list: CoachTroubledWord[] = Array.from(merged.values()).map((item) => {
      const reason: CoachTroubledWord['reason'] =
        item.isLeech && item.isSpelling ? 'both' : item.isLeech ? 'leech' : 'spelling';
      const detailLabel =
        reason === 'both'
          ? `quên ${item.lapses} lần · sai ${item.wrongCount}/${item.totalSpellingAttempts}`
          : reason === 'leech'
            ? `quên ${item.lapses} lần`
            : `sai chính tả ${item.wrongCount}/${item.totalSpellingAttempts}`;
      return {
        cardId: item.cardId,
        word: item.word,
        reason,
        lapses: item.lapses,
        wrongCount: item.wrongCount,
        totalSpellingAttempts: item.totalSpellingAttempts,
        detailLabel
      };
    });

    list.sort((a, b) => {
      const rankDiff = reasonRank[a.reason] - reasonRank[b.reason];
      if (rankDiff !== 0) return rankDiff;
      if (b.lapses !== a.lapses) return b.lapses - a.lapses;
      if (b.wrongCount !== a.wrongCount) return b.wrongCount - a.wrongCount;
      return a.word.localeCompare(b.word);
    });

    return list.slice(0, limit);
  }

  // Fallback when caller does not supply full cards array
  if (input.summary.topLeechWords.length > 0) {
    return input.summary.topLeechWords.slice(0, limit).map((word, idx) => ({
      cardId: input.summary.topLeechIds[idx] ?? `leech-${idx}`,
      word,
      reason: 'leech',
      lapses: 0,
      wrongCount: 0,
      totalSpellingAttempts: 0,
      detailLabel: 'từ hay quên'
    }));
  }

  return [];
}

/**
 * Assemble the Coach Snapshot payload directly from `WeeklyDigestSummary`
 * so text and PNG outputs stay 100% consistent with `WeeklyRecapCard`.
 */
export function buildCoachSnapshotData(input: CoachSnapshotInput): CoachSnapshotData {
  const generatedAt = input.now ?? Date.now();
  const topTroubledWords = extractTopTroubledWords({
    summary: input.summary,
    cards: input.cards,
    reviewLogs: input.reviewLogs,
    leechThreshold: input.leechThreshold,
    limit: COACH_TOP_TROUBLED_LIMIT,
    now: generatedAt
  });

  const externalTasks = Array.isArray(input.externalTasks)
    ? input.externalTasks
        .map((t) => ({
          title: (t.title ?? '').trim(),
          scoreText: t.scoreText?.trim() || undefined,
          completedDate: t.completedDate?.trim() || undefined
        }))
        .filter((t) => t.title.length > 0)
    : [];

  return {
    summary: input.summary,
    studentName: sanitizeStudentName(input.studentName),
    streakMode: input.streakMode,
    topTroubledWords,
    externalTasks,
    generatedAt,
    generatedDateLabel: formatDateDdMmYyyy(generatedAt),
    fileName: buildCoachSnapshotFilename(input.summary.weekKey)
  };
}

/**
 * Format a compact, phone-scannable plain-text report tailored for Zalo/Messenger.
 */
export function formatCoachSnapshotText(snapshot: CoachSnapshotData): string {
  const { summary, studentName, topTroubledWords, externalTasks } = snapshot;
  const lines: string[] = [
    `🐰 KIWIVOCAB — BÁO CÁO TUẦN (${summary.rangeLabel} · ${summary.weekKey})`
  ];

  if (studentName) {
    lines.push(`👤 Học viên: ${studentName}`);
  }
  if (summary.examDaysRemaining !== null) {
    if (summary.examDaysRemaining > 0) {
      lines.push(`⏳ Còn ${summary.examDaysRemaining} ngày đến ngày thi IELTS`);
    } else if (summary.examDaysRemaining === 0) {
      lines.push('🎯 Hôm nay là ngày thi IELTS!');
    }
  }

  lines.push('');
  lines.push('📌 TỔNG QUAN KỶ LUẬT');
  const longestSuffix =
    summary.longestStreak > summary.currentStreak ? ` (Kỷ lục: ${summary.longestStreak})` : '';
  lines.push(`• Chuỗi kỷ luật (Hardcore): ${summary.currentStreak} ngày 🔥${longestSuffix}`);

  const reviewsDeltaSuffix =
    summary.prevWeekReviews > 0 && summary.reviewsDelta !== 0
      ? ` (${summary.reviewsDelta > 0 ? '+' : ''}${summary.reviewsDelta} so với tuần trước)`
      : '';
  lines.push(`• Số ngày học: ${summary.activeDays}/7 ngày · ${summary.totalReviews} lượt ôn${reviewsDeltaSuffix}`);

  const retentionValue =
    summary.retentionPct !== null ? `${summary.retentionPct}%` : 'Chưa đủ dữ liệu';
  const retentionDeltaSuffix =
    summary.retentionDelta !== null && summary.retentionDelta !== 0
      ? ` (${summary.retentionDelta > 0 ? '+' : ''}${summary.retentionDelta}%)`
      : '';
  lines.push(`• Tỷ lệ nhớ (7 ngày): ${retentionValue}${retentionDeltaSuffix}`);

  lines.push(
    `• Từ mới thuộc dài hạn: +${summary.newlyMasteredCount} (Tổng: ${summary.totalMasteredCount} từ)`
  );

  const spellingValue =
    summary.spellingSampleCount > 0 && summary.spellingAccuracyPct !== null
      ? `${summary.spellingAccuracyPct}% (${summary.spellingSampleCount} lượt)`
      : 'Chưa có lượt luyện tuần này';
  lines.push(`• Chính tả (Dictation/Cloze): ${spellingValue}`);

  if (summary.ielts || summary.realTest) {
    lines.push('');
    lines.push('🎯 3 MỨC THƯỞNG ĐỘC LẬP');
    lines.push(`• 🔥 Streak ngày: ${summary.currentStreak} ngày (Từ vựng FSRS)`);
    if (summary.ielts) {
      const i = summary.ielts;
      const tierLabel =
        i.rewardTier === 'balanced_master'
          ? 'Đủ 4 kỹ năng 🌟'
          : i.goalReached
            ? 'Đạt chuẩn ✓'
            : `Chưa đạt ${i.targetPoints}đ`;
      const skillStr = CORE_IELTS_SKILLS.map(
        (skill) => `${i.coreSkillsCompleted[skill] ? '✅' : '○'} ${SKILL_SHORT_LABEL[skill]}`
      ).join(' · ');
      lines.push(
        `• ⭐ Sao tuần App: ${formatPointsVi(i.weeklyPoints)}/${i.targetPoints}đ (${tierLabel}) · Tổng ${i.totalAppStars} ⭐ · Chuỗi ${i.weeklyStreak} tuần`
      );
      lines.push(`  4 kỹ năng: ${skillStr}`);
    }
    if (summary.realTest) {
      const rt = summary.realTest;
      const rtLabel = rt.goalReached ? 'Chốt Cúp ✓' : `Còn ${rt.remainingCount} bài`;
      lines.push(
        `• 🏆 Cúp tuần Đề thật: ${rt.completedThisWeek}/${rt.targetPerWeek} bài ≥30p (${rtLabel}) · Tổng ${rt.totalCups} 🏆 · Chuỗi ${rt.cupStreak} tuần`
      );
    }
  }

  if (externalTasks.length > 0) {
    lines.push('');
    lines.push(`📚 BÀI TẬP SÁCH NGOÀI (${externalTasks.length})`);
    externalTasks.forEach((task, idx) => {
      const score = task.scoreText ? ` — ${task.scoreText}` : '';
      lines.push(`${idx + 1}. ${task.title}${score}`);
    });
  }

  if (topTroubledWords.length > 0) {
    lines.push('');
    lines.push(`⚠️ TOP TỪ KHÓ CẦN CHÚ Ý (${topTroubledWords.length})`);
    topTroubledWords.forEach((item, idx) => {
      lines.push(`${idx + 1}. ${item.word} (${item.detailLabel})`);
    });
  }

  const peakSuffix = summary.upcomingPeakDay
    ? ` (cao điểm ${summary.upcomingPeakDay.label}: ${summary.upcomingPeakDay.count} thẻ)`
    : '';
  lines.push('');
  lines.push(`📅 Dự báo 7 ngày tới: ${summary.upcoming7dDueTotal} thẻ đến hạn${peakSuffix}`);
  lines.push(`💡 Gợi ý tuần tới: ${summary.coachingTip}`);

  return lines.join('\n');
}

type TextMeasurer = { measureText: (text: string) => { width: number } };

function truncateWithEllipsis(
  ctx: TextMeasurer,
  text: string,
  maxWidth: number
): string {
  const ellipsis = '…';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let result = text;
  while (result.length > 0 && ctx.measureText(`${result}${ellipsis}`).width > maxWidth) {
    result = result.slice(0, -1).trimEnd();
  }
  return result ? `${result}${ellipsis}` : ellipsis;
}

/**
 * Word-wrap text to fit `maxWidth` pixels, optionally clamping to `maxLines` with `…`.
 */
export function wrapCanvasText(
  ctx: TextMeasurer,
  text: string,
  maxWidth: number,
  maxLines?: number
): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if (maxWidth <= 0) return [normalized];

  const words = normalized.split(' ');
  const lines: string[] = [];
  let current = '';

  const pushWrappedToken = (token: string) => {
    let chunk = '';
    for (const ch of token) {
      const next = chunk + ch;
      if (chunk && ctx.measureText(next).width > maxWidth) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk = next;
      }
    }
    current = chunk;
  };

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
      current = '';
    }

    if (ctx.measureText(word).width <= maxWidth) {
      current = word;
    } else {
      pushWrappedToken(word);
    }
  }

  if (current) {
    lines.push(current);
  }

  if (typeof maxLines === 'number' && maxLines > 0 && lines.length > maxLines) {
    const clamped = lines.slice(0, maxLines);
    const remainder = lines.slice(maxLines - 1).join(' ');
    clamped[maxLines - 1] = truncateWithEllipsis(ctx, remainder, maxWidth);
    return clamped;
  }

  return lines;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string | CanvasGradient
): void {
  drawRoundedRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokeRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  stroke: string,
  lineWidth = 2,
  dash?: number[]
): void {
  ctx.save();
  if (dash && typeof ctx.setLineDash === 'function') {
    ctx.setLineDash(dash);
  }
  drawRoundedRectPath(ctx, x, y, w, h, r);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
  ctx.restore();
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  options: {
    bg: string;
    color: string;
    border?: string;
    fontSize?: number;
    fontWeight?: number | string;
    padX?: number;
    height?: number;
    alignRight?: boolean;
  }
): number {
  const fontSize = options.fontSize ?? 22;
  const fontWeight = options.fontWeight ?? 700;
  const padX = options.padX ?? 18;
  const height = options.height ?? 42;

  ctx.save();
  ctx.font = `${fontWeight} ${fontSize}px ${CANVAS_FONT_FAMILY}`;
  const textW = ctx.measureText(text).width;
  const w = Math.ceil(textW + padX * 2);
  const drawX = options.alignRight ? x - w : x;

  fillRoundedRect(ctx, drawX, y, w, height, height / 2, options.bg);
  if (options.border) {
    strokeRoundedRect(ctx, drawX, y, w, height, height / 2, options.border, 1.5);
  }
  ctx.fillStyle = options.color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, drawX + w / 2, y + height / 2 + 1);
  ctx.restore();
  return w;
}

function drawKiwiBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number): void {
  const palette = KIWI_VOCAB_BRAND.colorway.light;
  const r = size / 2;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.stroke();

  if (typeof Path2D !== 'undefined') {
    const scale = (size * 0.86) / 128;
    const tx = cx - 64 * scale;
    const ty = cy - 60 * scale;

    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(scale, scale);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const leftEar = new Path2D(HEAD_LEFT_EAR);
    const leftEarTip = new Path2D(HEAD_LEFT_EAR_TIP);
    const rightEar = new Path2D(HEAD_RIGHT_EAR);
    const rightEarTip = new Path2D(HEAD_RIGHT_EAR_TIP);
    const head = new Path2D(HEAD_OUTLINE);
    const chinShade = new Path2D(HEAD_CHIN_SHADE);

    // Left ear
    ctx.save();
    ctx.fillStyle = palette.earTop;
    ctx.fill(leftEar);
    ctx.clip(leftEar);
    ctx.fillStyle = palette.earTip;
    ctx.fill(leftEarTip);
    ctx.restore();
    ctx.strokeStyle = '#1E1B4B';
    ctx.lineWidth = 3.8;
    ctx.stroke(leftEar);

    // Right ear
    ctx.save();
    ctx.fillStyle = palette.earTop;
    ctx.fill(rightEar);
    ctx.clip(rightEar);
    ctx.fillStyle = palette.earTip;
    ctx.fill(rightEarTip);
    ctx.restore();
    ctx.stroke(rightEar);

    // Head base
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill(head);
    ctx.clip(head);
    ctx.fillStyle = palette.shade;
    ctx.fill(chinShade);
    ctx.restore();
    ctx.stroke(head);

    // Blush
    ctx.fillStyle = 'rgba(253, 164, 175, 0.58)';
    ctx.beginPath();
    ctx.ellipse(42, 74, 6.2, 3.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(86, 74, 6.2, 3.4, 0, 0, Math.PI * 2);
    ctx.fill();

    // Eyes (gentle happy default)
    ctx.fillStyle = '#1E1B4B';
    ctx.beginPath();
    ctx.ellipse(49, 61, 3.4, 4.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(79, 61, 3.4, 4.4, 0, 0, Math.PI * 2);
    ctx.fill();

    // Glasses (KiwiVocab signature)
    ctx.strokeStyle = '#1E1B4B';
    ctx.lineWidth = 2.8;
    ctx.fillStyle = 'rgba(221, 214, 254, 0.22)';
    ctx.beginPath();
    ctx.arc(49, 61, 10.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(79, 61, 10.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(59.2, 61);
    ctx.quadraticCurveTo(64, 59, 68.8, 61);
    ctx.stroke();

    // Tiny nose & smile
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(61.5, 68.5);
    ctx.lineTo(64, 70.5);
    ctx.lineTo(66.5, 68.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(59, 74.5);
    ctx.quadraticCurveTo(61.5, 77, 64, 74.5);
    ctx.quadraticCurveTo(66.5, 77, 69, 74.5);
    ctx.stroke();

    ctx.restore();
  } else {
    // Fallback monogram when Path2D is unavailable
    ctx.fillStyle = palette.primary;
    ctx.font = `800 ${Math.round(size * 0.34)}px ${CANVAS_FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('KV', cx, cy + 2);
  }

  ctx.restore();
}

/**
 * Render the 1080×1350 Coach Snapshot PNG card using pure Canvas 2D API.
 * Designed for crisp Vietnamese typography and zero SVG-taint issues on iOS Safari.
 */
export function renderCoachSnapshotToCanvas(
  snapshot: CoachSnapshotData,
  canvas: HTMLCanvasElement
): void {
  const W = COACH_CARD_WIDTH;
  const H = COACH_CARD_HEIGHT;
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Không thể khởi tạo Canvas 2D để tạo ảnh báo cáo.');
  }

  const { summary, studentName, topTroubledWords, externalTasks, generatedDateLabel } = snapshot;
  const padX = 56;
  const contentW = W - padX * 2;
  const palette = KIWI_VOCAB_BRAND.colorway.light;

  // Base light canvas background
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, W, H);

  // ── 1. Header Banner (y: 0..226) ──
  const headerH = 226;
  const grad = ctx.createLinearGradient(0, 0, W, headerH);
  grad.addColorStop(0, '#4338CA');
  grad.addColorStop(0.55, '#5B21B6');
  grad.addColorStop(1, palette.primary);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, headerH);

  // Subtle decorative translucent rings
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.arc(W - 90, 26, 170, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.beginPath();
  ctx.arc(W - 220, headerH + 35, 110, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  drawKiwiBadge(ctx, padX + 54, 113, 108);

  const headerTextX = padX + 132;
  ctx.fillStyle = 'rgba(238, 242, 255, 0.9)';
  ctx.font = `700 22px ${CANVAS_FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('KIWIVOCAB · BÁO CÁO TUẦN', headerTextX, 52);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 50px ${CANVAS_FONT_FAMILY}`;
  ctx.fillText(summary.rangeLabel, headerTextX, 86);

  // Sub-pills row under date range
  let pillX = headerTextX;
  const pillY = 152;
  pillX +=
    drawPill(ctx, pillX, pillY, summary.weekKey, {
      bg: 'rgba(255,255,255,0.2)',
      color: '#FFFFFF',
      fontSize: 21,
      height: 38,
      padX: 16
    }) + 12;

  if (studentName) {
    const displayStudent = truncateWithEllipsis(ctx, `Học viên: ${studentName}`, 390);
    pillX +=
      drawPill(ctx, pillX, pillY, displayStudent, {
        bg: 'rgba(255,255,255,0.94)',
        color: '#3730A3',
        fontSize: 21,
        height: 38,
        padX: 18
      }) + 12;
  }

  if (summary.examDaysRemaining !== null && summary.examDaysRemaining >= 0) {
    const examLabel =
      summary.examDaysRemaining === 0
        ? '🎯 Ngày thi hôm nay'
        : `🎯 Còn ${summary.examDaysRemaining} ngày thi`;
    drawPill(ctx, W - padX, 52, examLabel, {
      bg: 'rgba(255,255,255,0.18)',
      color: '#FFFFFF',
      fontSize: 20,
      height: 38,
      padX: 18,
      alignRight: true
    });
  }

  // ── 2. Headline & Coaching Tip Callout (y: 252..374) ──
  const calloutY = 252;
  const calloutH = 122;
  fillRoundedRect(ctx, padX, calloutY, contentW, calloutH, 26, '#EEF2FF');
  strokeRoundedRect(ctx, padX, calloutY, contentW, calloutH, 26, '#C7D2FE', 2);
  fillRoundedRect(ctx, padX + 18, calloutY + 20, 8, calloutH - 40, 4, '#4F46E5');

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#1E1B4B';
  ctx.font = `800 26px ${CANVAS_FONT_FAMILY}`;
  const headlineText = truncateWithEllipsis(ctx, summary.headline, contentW - 68);
  ctx.fillText(headlineText, padX + 42, calloutY + 22);

  ctx.fillStyle = '#3730A3';
  ctx.font = `500 21px ${CANVAS_FONT_FAMILY}`;
  const tipLines = wrapCanvasText(ctx, summary.coachingTip, contentW - 68, 2);
  tipLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 42, calloutY + 60 + idx * 27);
  });

  // ── 3. Four Core Metric Tiles (2×2 grid, y: 398..686) ──
  const gridY = 398;
  const gap = 22;
  const tileW = (contentW - gap) / 2;
  const tileH = 134;

  const drawMetricTile = (
    x: number,
    y: number,
    opts: {
      bg: string;
      border: string;
      label: string;
      labelColor: string;
      value: string;
      valueColor: string;
      valueSuffix?: string;
      subText?: string;
      subColor?: string;
      badge?: { text: string; bg: string; color: string } | null;
    }
  ) => {
    fillRoundedRect(ctx, x, y, tileW, tileH, 26, opts.bg);
    strokeRoundedRect(ctx, x, y, tileW, tileH, 26, opts.border, 2);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = opts.labelColor;
    ctx.font = `700 21px ${CANVAS_FONT_FAMILY}`;
    ctx.fillText(opts.label, x + 28, y + 22);

    if (opts.badge) {
      drawPill(ctx, x + tileW - 22, y + 16, opts.badge.text, {
        bg: opts.badge.bg,
        color: opts.badge.color,
        fontSize: 19,
        height: 32,
        padX: 14,
        alignRight: true
      });
    }

    ctx.fillStyle = opts.valueColor;
    ctx.font = `800 50px ${CANVAS_FONT_FAMILY}`;
    ctx.fillText(opts.value, x + 28, y + 52);

    if (opts.valueSuffix) {
      const valueW = ctx.measureText(opts.value).width;
      ctx.fillStyle = '#64748B';
      ctx.font = `700 24px ${CANVAS_FONT_FAMILY}`;
      ctx.fillText(opts.valueSuffix, x + 36 + valueW, y + 73);
    }

    if (opts.subText) {
      ctx.fillStyle = opts.subColor ?? '#64748B';
      ctx.font = `600 18px ${CANVAS_FONT_FAMILY}`;
      const subClamped = truncateWithEllipsis(ctx, opts.subText, tileW - 56);
      ctx.fillText(subClamped, x + 28, y + 104);
    }
  };

  const reviewsBadge =
    summary.prevWeekReviews > 0 && summary.reviewsDelta !== 0
      ? {
          text: `${summary.reviewsDelta > 0 ? '+' : ''}${summary.reviewsDelta}`,
          bg: summary.reviewsDelta > 0 ? '#D1FAE5' : '#FFE4E6',
          color: summary.reviewsDelta > 0 ? '#047857' : '#BE123C'
        }
      : null;

  drawMetricTile(padX, gridY, {
    bg: '#FFFFFF',
    border: '#E2E8F0',
    label: 'Lượt ôn tuần qua',
    labelColor: '#475569',
    value: String(summary.totalReviews),
    valueColor: '#0F172A',
    subText:
      summary.prevWeekReviews > 0
        ? `Tuần trước: ${summary.prevWeekReviews} lượt`
        : 'Nhịp ôn 7 ngày gần nhất',
    badge: reviewsBadge
  });

  const streakSub =
    summary.longestStreak > summary.currentStreak
      ? `🔥 Chuỗi ${summary.currentStreak} ngày (Kỷ lục ${summary.longestStreak})`
      : `🔥 Chuỗi kỷ luật: ${summary.currentStreak} ngày`;

  drawMetricTile(padX + tileW + gap, gridY, {
    bg: '#FFFFFF',
    border: '#E2E8F0',
    label: 'Ngày hoạt động',
    labelColor: '#475569',
    value: String(summary.activeDays),
    valueSuffix: '/7 ngày',
    valueColor: '#0F172A',
    subText: streakSub,
    subColor: '#B45309'
  });

  const retentionBadge =
    summary.retentionDelta !== null && summary.retentionDelta !== 0
      ? {
          text: `${summary.retentionDelta > 0 ? '+' : ''}${summary.retentionDelta}%`,
          bg: summary.retentionDelta > 0 ? '#D1FAE5' : '#FFE4E6',
          color: summary.retentionDelta > 0 ? '#047857' : '#BE123C'
        }
      : null;

  drawMetricTile(padX, gridY + tileH + gap, {
    bg: '#ECFDF5',
    border: '#A7F3D0',
    label: 'Tỷ lệ nhớ (7 ngày)',
    labelColor: '#065F46',
    value: summary.retentionPct !== null ? `${summary.retentionPct}%` : '—',
    valueColor: '#059669',
    subText:
      summary.retentionPct !== null
        ? summary.retentionPct >= 85
          ? 'Đạt mục tiêu ghi nhớ ≥ 85%'
          : 'Ưu tiên ôn chắc trước khi học mới'
        : 'Chưa đủ lượt ôn trong tuần',
    subColor: '#047857',
    badge: retentionBadge
  });

  const masteredSub =
    summary.spellingSampleCount > 0 && summary.spellingAccuracyPct !== null
      ? `Tổng ${summary.totalMasteredCount} · Chính tả ${summary.spellingAccuracyPct}%`
      : `Tổng ${summary.totalMasteredCount} từ dài hạn`;

  drawMetricTile(padX + tileW + gap, gridY + tileH + gap, {
    bg: '#F5F3FF',
    border: '#DDD6FE',
    label: 'Từ mới thuộc dài hạn',
    labelColor: '#5B21B6',
    value: `+${summary.newlyMasteredCount}`,
    valueColor: '#6D28D9',
    subText: masteredSub,
    subColor: '#5B21B6'
  });

  // ── 4. IELTS Weekly Motivation Block (y: 710..944) ──
  const ieltsY = 710;
  const ieltsH = 234;
  const ielts = summary.ielts;
  const ieltsBg =
    ielts?.rewardTier === 'balanced_master'
      ? '#ECFDF5'
      : ielts?.goalReached
        ? '#F0FDFA'
        : '#FFFFFF';
  const ieltsBorder =
    ielts?.rewardTier === 'balanced_master'
      ? '#6EE7B7'
      : ielts?.goalReached
        ? '#5EEAD4'
        : '#E2E8F0';

  fillRoundedRect(ctx, padX, ieltsY, contentW, ieltsH, 28, ieltsBg);
  strokeRoundedRect(ctx, padX, ieltsY, contentW, ieltsH, 28, ieltsBorder, 2);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#0F172A';
  ctx.font = `800 24px ${CANVAS_FONT_FAMILY}`;
  ctx.fillText('⭐ Sao tuần App & 🏆 Cúp tuần Đề thật', padX + 30, ieltsY + 20);

  if (ielts) {
    const tierBadge =
      ielts.rewardTier === 'balanced_master'
        ? { text: 'Đủ 4 kỹ năng 🌟', bg: '#059669', color: '#FFFFFF' }
        : ielts.goalReached
          ? { text: 'Đạt chuẩn ✓', bg: '#0D9488', color: '#FFFFFF' }
          : { text: `Chưa đạt ${ielts.targetPoints}đ`, bg: '#E2E8F0', color: '#475569' };

    drawPill(ctx, padX + contentW - 28, ieltsY + 16, tierBadge.text, {
      bg: tierBadge.bg,
      color: tierBadge.color,
      fontSize: 18,
      height: 34,
      padX: 16,
      alignRight: true
    });

    ctx.fillStyle = '#334155';
    ctx.font = `700 21px ${CANVAS_FONT_FAMILY}`;
    ctx.fillText(
      `⭐ ${formatPointsVi(ielts.weeklyPoints)}/${ielts.targetPoints}đ  ·  Tổng ${ielts.totalAppStars} Sao`,
      padX + 30,
      ieltsY + 60
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = '#B45309';
    ctx.font = `800 20px ${CANVAS_FONT_FAMILY}`;
    ctx.fillText(`Chuỗi App: ${ielts.weeklyStreak} tuần`, padX + contentW - 30, ieltsY + 60);

    // Progress bar
    const barX = padX + 30;
    const barY = ieltsY + 94;
    const barW = contentW - 60;
    const barH = 14;
    const clampedPct = Math.max(0, Math.min(100, ielts.progressPct));
    fillRoundedRect(ctx, barX, barY, barW, barH, 7, '#E2E8F0');
    if (clampedPct > 0) {
      const fillW = Math.max(14, Math.round((barW * clampedPct) / 100));
      fillRoundedRect(
        ctx,
        barX,
        barY,
        fillW,
        barH,
        7,
        ielts.goalReached ? '#059669' : '#4F46E5'
      );
    }

    // 4 skill pills
    const skillGap = 14;
    const skillPillW = (barW - skillGap * 3) / 4;
    const skillPillY = ieltsY + 120;
    const skillPillH = 44;
    CORE_IELTS_SKILLS.forEach((skill, idx) => {
      const sx = barX + idx * (skillPillW + skillGap);
      const done = ielts.coreSkillsCompleted[skill];
      fillRoundedRect(
        ctx,
        sx,
        skillPillY,
        skillPillW,
        skillPillH,
        14,
        done ? '#FFFFFF' : '#F8FAFC'
      );
      strokeRoundedRect(
        ctx,
        sx,
        skillPillY,
        skillPillW,
        skillPillH,
        14,
        done ? '#34D399' : '#CBD5E1',
        2,
        done ? undefined : [8, 6]
      );
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = done ? '#047857' : '#64748B';
      ctx.font = `700 20px ${CANVAS_FONT_FAMILY}`;
      ctx.fillText(
        `${done ? '✓' : '○'} ${SKILL_SHORT_LABEL[skill]}`,
        sx + skillPillW / 2,
        skillPillY + skillPillH / 2 + 1
      );
    });

    // Tier-3 Real-Test Cup compact strip
    const rtY = ieltsY + 178;
    const rtH = 42;
    const rt = summary.realTest;
    fillRoundedRect(ctx, barX, rtY, barW, rtH, 12, rt?.goalReached ? '#FEF3C7' : '#F1F5F9');
    strokeRoundedRect(ctx, barX, rtY, barW, rtH, 12, rt?.goalReached ? '#F59E0B' : '#CBD5E1', 1.5);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = rt?.goalReached ? '#92400E' : '#334155';
    ctx.font = `800 19px ${CANVAS_FONT_FAMILY}`;
    ctx.fillText(
      rt
        ? `🏆 Cúp tuần Đề thật (≥30p): ${rt.completedThisWeek}/${rt.targetPerWeek} bài`
        : '🏆 Cúp tuần Đề thật (≥30p): 0/2 bài',
      barX + 18,
      rtY + rtH / 2 + 1
    );
    ctx.textAlign = 'right';
    ctx.fillStyle = '#B45309';
    ctx.font = `700 18px ${CANVAS_FONT_FAMILY}`;
    ctx.fillText(
      rt ? `Tổng ${rt.totalCups} Cúp · Chuỗi ${rt.cupStreak} tuần` : 'Cam + Writing giấy',
      barX + barW - 18,
      rtY + rtH / 2 + 1
    );
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
  } else {
    ctx.fillStyle = '#64748B';
    ctx.font = `500 23px ${CANVAS_FONT_FAMILY}`;
    ctx.fillText('Chưa có phiên luyện 4 kỹ năng IELTS trong tuần này.', padX + 30, ieltsY + 98);
    ctx.fillStyle = '#94A3B8';
    ctx.font = `500 20px ${CANVAS_FONT_FAMILY}`;
    ctx.fillText('Gợi ý: hoàn thành ít nhất 6 điểm/tuần và đủ 4 kỹ năng Nghe–Nói–Đọc–Viết.', padX + 30, ieltsY + 138);
  }

  // ── 5. Attention / Focus Block (y: 968..1240) ──
  const focusY = 968;
  const focusH = 272;
  fillRoundedRect(ctx, padX, focusY, contentW, focusH, 28, '#FFFFFF');
  strokeRoundedRect(ctx, padX, focusY, contentW, focusH, 28, '#E2E8F0', 2);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  const hasTroubled = topTroubledWords.length > 0;
  const hasExternal = externalTasks.length > 0;

  if (hasTroubled && hasExternal) {
    // Split layout for v2.4 (words on top, external tasks below)
    ctx.fillStyle = '#92400E';
    ctx.font = `800 22px ${CANVAS_FONT_FAMILY}`;
    ctx.fillText(`TỪ KHÓ CẦN CHÚ Ý (${topTroubledWords.length})`, padX + 30, focusY + 22);

    const pillsLine = topTroubledWords.map((w) => w.word).join('  ·  ');
    ctx.fillStyle = '#1E293B';
    ctx.font = `700 22px ${CANVAS_FONT_FAMILY}`;
    ctx.fillText(truncateWithEllipsis(ctx, pillsLine, contentW - 60), padX + 30, focusY + 58);

    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(padX + 30, focusY + 104, contentW - 60, 2);

    ctx.fillStyle = '#1E40AF';
    ctx.font = `800 22px ${CANVAS_FONT_FAMILY}`;
    ctx.fillText(`BÀI SÁCH NGOÀI ĐÃ HOÀN THÀNH (${externalTasks.length})`, padX + 30, focusY + 122);

    externalTasks.slice(0, 3).forEach((task, idx) => {
      const ry = focusY + 160 + idx * 34;
      const line = task.scoreText ? `${task.title} — ${task.scoreText}` : task.title;
      ctx.fillStyle = '#334155';
      ctx.font = `600 20px ${CANVAS_FONT_FAMILY}`;
      ctx.fillText(truncateWithEllipsis(ctx, `• ${line}`, contentW - 60), padX + 30, ry);
    });
  } else if (hasTroubled) {
    ctx.fillStyle = '#92400E';
    ctx.font = `800 23px ${CANVAS_FONT_FAMILY}`;
    ctx.fillText(`TOP TỪ KHÓ CẦN ÔN LẠI (${topTroubledWords.length})`, padX + 30, focusY + 24);

    if (summary.habit.peakHabitTime) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#64748B';
      ctx.font = `600 19px ${CANVAS_FONT_FAMILY}`;
      ctx.fillText(`Giờ học quen thuộc: ~${summary.habit.peakHabitTime}`, padX + contentW - 30, focusY + 26);
      ctx.textAlign = 'left';
    }

    const rowStartY = focusY + 66;
    const rowStep = 38;
    topTroubledWords.slice(0, 5).forEach((item, idx) => {
      const ry = rowStartY + idx * rowStep;
      fillRoundedRect(
        ctx,
        padX + 28,
        ry,
        contentW - 56,
        32,
        10,
        idx % 2 === 0 ? '#FFFBEB' : '#F8FAFC'
      );
      ctx.fillStyle = '#1E293B';
      ctx.font = `700 21px ${CANVAS_FONT_FAMILY}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      const wordLabel = truncateWithEllipsis(ctx, `${idx + 1}. ${item.word}`, 450);
      ctx.fillText(wordLabel, padX + 42, ry + 16);

      ctx.fillStyle = item.reason === 'spelling' ? '#6D28D9' : '#B45309';
      ctx.font = `600 19px ${CANVAS_FONT_FAMILY}`;
      ctx.textAlign = 'right';
      ctx.fillText(item.detailLabel, padX + contentW - 42, ry + 16);
    });
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
  } else if (hasExternal) {
    ctx.fillStyle = '#1E40AF';
    ctx.font = `800 23px ${CANVAS_FONT_FAMILY}`;
    ctx.fillText(`BÀI TẬP SÁCH NGOÀI ĐÃ HOÀN THÀNH (${externalTasks.length})`, padX + 30, focusY + 24);

    externalTasks.slice(0, 5).forEach((task, idx) => {
      const ry = focusY + 68 + idx * 38;
      ctx.fillStyle = '#1E293B';
      ctx.font = `600 21px ${CANVAS_FONT_FAMILY}`;
      ctx.textAlign = 'left';
      ctx.fillText(truncateWithEllipsis(ctx, `${idx + 1}. ${task.title}`, 640), padX + 30, ry);
      if (task.scoreText) {
        ctx.fillStyle = '#047857';
        ctx.font = `700 20px ${CANVAS_FONT_FAMILY}`;
        ctx.textAlign = 'right';
        ctx.fillText(task.scoreText, padX + contentW - 30, ry);
      }
    });
    ctx.textAlign = 'left';
  } else {
    // Balanced positive state so card never looks empty
    fillRoundedRect(ctx, padX + 30, focusY + 38, contentW - 60, 196, 22, '#F0FDF4');
    strokeRoundedRect(ctx, padX + 30, focusY + 38, contentW - 60, 196, 22, '#BBF7D0', 2);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#047857';
    ctx.font = `800 28px ${CANVAS_FONT_FAMILY}`;
    ctx.fillText('✨ Không có từ khó hay lỗi chính tả nổi bật tuần này', W / 2, focusY + 86);

    const habitLine = summary.habit.peakHabitTime
      ? `Khung giờ học quen thuộc: ~${summary.habit.peakHabitTime}${
          summary.habit.bestRetentionWindow
            ? ` · Nhớ tốt nhất ${summary.habit.bestRetentionWindow.label} (${summary.habit.bestRetentionWindow.retentionPct}%)`
            : ''
        }`
      : 'Giữ nhịp ôn đều mỗi ngày để chuỗi kỷ luật ngày càng bền vững!';
    ctx.fillStyle = '#065F46';
    ctx.font = `500 21px ${CANVAS_FONT_FAMILY}`;
    const lines = wrapCanvasText(ctx, habitLine, contentW - 120, 2);
    lines.forEach((line, idx) => {
      ctx.fillText(line, W / 2, focusY + 138 + idx * 28);
    });
    ctx.textAlign = 'left';
  }

  // ── 6. Footer (y: 1262..1350) ──
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(padX, 1266, contentW, 2);

  const forecastLabel = summary.upcomingPeakDay
    ? `Dự báo 7 ngày tới: ${summary.upcoming7dDueTotal} thẻ (cao điểm ${summary.upcomingPeakDay.label}: ${summary.upcomingPeakDay.count})`
    : `Dự báo 7 ngày tới: ${summary.upcoming7dDueTotal} thẻ đến hạn`;

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#475569';
  ctx.font = `700 21px ${CANVAS_FONT_FAMILY}`;
  ctx.fillText(truncateWithEllipsis(ctx, forecastLabel, 720), padX, 1308);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#94A3B8';
  ctx.font = `600 20px ${CANVAS_FONT_FAMILY}`;
  ctx.fillText(`KiwiVocab · ${generatedDateLabel}`, W - padX, 1308);
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);base64/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Render Coach Snapshot onto an offscreen canvas and return PNG Blob + File.
 */
export async function generateCoachSnapshotPng(
  snapshot: CoachSnapshotData
): Promise<GeneratedCoachPng> {
  if (typeof document === 'undefined') {
    throw new Error('Môi trường hiện tại không hỗ trợ tạo ảnh PNG.');
  }

  const canvas = document.createElement('canvas');
  renderCoachSnapshotToCanvas(snapshot, canvas);

  const blob = await new Promise<Blob>((resolve, reject) => {
    try {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(
          (result) => {
            if (result) {
              resolve(result);
            } else {
              try {
                resolve(dataUrlToBlob(canvas.toDataURL('image/png')));
              } catch (err) {
                reject(err);
              }
            }
          },
          'image/png',
          1
        );
      } else {
        resolve(dataUrlToBlob(canvas.toDataURL('image/png')));
      }
    } catch (err) {
      reject(err);
    }
  });

  let file: File;
  try {
    file = new File([blob], snapshot.fileName, { type: 'image/png' });
  } catch {
    file = blob as unknown as File;
  }

  return { blob, file, fileName: snapshot.fileName };
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    if (typeof document === 'undefined') return false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function canShareImageFile(file: File): boolean {
  try {
    if (
      typeof navigator === 'undefined' ||
      typeof navigator.share !== 'function' ||
      typeof navigator.canShare !== 'function'
    ) {
      return false;
    }
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export function downloadBlobAsFile(blob: Blob, fileName: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Delay revoke so iOS Safari does not cancel the download prematurely
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}
