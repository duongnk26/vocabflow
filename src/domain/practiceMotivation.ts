import { DEFAULT_DAY_ROLLOVER_HOUR, diffCalendarDays, getStudyDateStr } from './date.js';
import type { PracticeHistoryMap } from './practiceHub.js';
import type {
  CoreIeltsSkillId,
  PracticeSessionLog,
  PracticeSkillId,
  WeeklyRealTestTarget
} from '../types/vocab.js';

export const WEEKLY_IELTS_TARGET_POINTS = 6;
export const DAILY_IELTS_CAP_POINTS = 3;
export const QUALITY_GATE_MIN_ACCURACY_PCT = 60;
export const SPEAKING_MIN_DURATION_SEC = 15;
export const REAL_TEST_MIN_MINUTES = 30;
export const REAL_TEST_MIN_DURATION_SEC = REAL_TEST_MIN_MINUTES * 60;
export const REAL_TEST_PHASE_TARGETS: Record<1 | 2 | 3, WeeklyRealTestTarget> = {
  1: 2,
  2: 3,
  3: 4
};

export const CORE_IELTS_SKILLS: readonly CoreIeltsSkillId[] = [
  'listening',
  'speaking',
  'reading',
  'writing'
];

export const ALL_PRACTICE_SKILLS: readonly PracticeSkillId[] = [
  'listening',
  'speaking',
  'reading',
  'writing',
  'colloc'
];

export const SKILL_BASE_POINTS: Record<PracticeSkillId, number> = {
  listening: 1,
  reading: 1,
  colloc: 1,
  writing: 1.5,
  speaking: 2
};

export const VALID_BASE_POINTS = new Set<number>([0, 1, 1.5, 2]);

export type WeeklyIeltsRewardTier = 'none' | 'weekly_goal' | 'balanced_master';

export interface PracticeSessionInput {
  id?: string;
  skill: PracticeSkillId;
  totalItems: number;
  correctItems: number;
  durationSec: number;
  takesCount?: number;
  /** True when recording a completed external book / paper real-test proof (tracked under 🏆 Weekly Cup, NOT the 6pt App Star ring). */
  isExternalProof?: boolean;
  /** Planned block size in minutes (e.g. 40 for Reading P1+2, 60 for Full Reading, 30 for Full Listening) used for ≥30p Cup eligibility. */
  plannedMinutes?: number;
  /** Number of answered questions on a Book Answer Sheet (anti-blank-submit guard). */
  answeredItems?: number;
}

export interface WeeklyRealTestTargetInfo {
  targetPerWeek: WeeklyRealTestTarget;
  phase: 1 | 2 | 3;
  source: 'auto' | 'manual';
}

export interface WeeklyRealTestSkillCounts {
  reading: number;
  listening: number;
  writing: number;
  other: number;
}

export interface WeeklyRealTestProgress {
  currentWeekKey: string;
  todayStudyDate: string;
  targetPerWeek: WeeklyRealTestTarget;
  phase: 1 | 2 | 3;
  targetSource: 'auto' | 'manual';
  completedThisWeek: number;
  remainingCount: number;
  progressPct: number;
  goalReached: boolean;
  totalCups: number;
  cupStreak: number;
  longestCupStreak: number;
  shortSessionsThisWeek: number;
  thisWeekSkillCounts: WeeklyRealTestSkillCounts;
}

export interface WeeklyIeltsProgress {
  currentWeekKey: string;
  todayStudyDate: string;
  targetPoints: number;
  dailyCapPoints: number;
  weeklyPoints: number;
  rawWeeklyPoints: number;
  remainingPoints: number;
  progressPct: number;
  goalReached: boolean;
  todayPointsCounted: number;
  todayRawPoints: number;
  todayCapReached: boolean;
  activeDaysThisWeek: number;
  qualifiedSessionsThisWeek: number;
  totalSessionsThisWeek: number;
  coreSkillsCompleted: Record<CoreIeltsSkillId, boolean>;
  coreSkillsCount: number;
  allFourSkillsBalanced: boolean;
  rewardTier: WeeklyIeltsRewardTier;
  weeklyStreak: number;
  longestWeeklyStreak: number;
  totalAppStars: number;
}

export interface PracticeSessionRewardDelta {
  skill: PracticeSkillId;
  qualified: boolean;
  accuracyPct: number;
  basePoints: number;
  pointsAdded: number;
  cappedOut: boolean;
  partiallyCapped: boolean;
  justReachedWeeklyGoal: boolean;
  justBalancedFourSkills: boolean;
  comboShieldAwarded: boolean;
  comboShieldForged: boolean;
  beforeWeeklyPoints: number;
  afterWeeklyPoints: number;
  targetPoints: number;
  todayCapReached: boolean;
  rewardTierAfter: WeeklyIeltsRewardTier;
  isRealTest: boolean;
  countedForRealTestCup: boolean;
  realTestBeforeCount: number;
  realTestAfterCount: number;
  realTestTarget: number;
  justReachedRealTestCup: boolean;
}

export function isRealTestSession(session: Pick<PracticeSessionLog, 'id'>): boolean {
  return (
    typeof session.id === 'string' &&
    (session.id.startsWith('ps_ext_') || session.id.startsWith('ps_book_'))
  );
}

export function isRealTestSessionCupEligible(session: PracticeSessionLog): boolean {
  if (!isRealTestSession(session)) return false;
  // Backward compatibility: legacy v2.4-v2.8 external rows had basePoints > 0 and qualified=true regardless of length.
  if (session.id.startsWith('ps_ext_') && session.basePoints > 0) {
    return session.durationSec >= REAL_TEST_MIN_DURATION_SEC;
  }
  return Boolean(session.qualified);
}

export function resolveWeeklyRealTestTarget(options?: {
  examDate?: string | null;
  manualTarget?: WeeklyRealTestTarget | null;
  now?: number;
  rolloverHour?: number;
}): WeeklyRealTestTargetInfo {
  const manual = options?.manualTarget;
  if (manual === 2 || manual === 3 || manual === 4) {
    return {
      targetPerWeek: manual,
      phase: manual === 4 ? 3 : manual === 3 ? 2 : 1,
      source: 'manual'
    };
  }

  const rawDate = typeof options?.examDate === 'string' ? options.examDate.trim() : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    const nowMs = options?.now ?? Date.now();
    const rolloverHour = options?.rolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
    const todayStudyDate = getStudyDateStr(new Date(nowMs), rolloverHour);
    const daysRemaining = diffCalendarDays(todayStudyDate, rawDate);
    if (Number.isFinite(daysRemaining)) {
      if (daysRemaining <= 8 * 7) {
        return { targetPerWeek: REAL_TEST_PHASE_TARGETS[3], phase: 3, source: 'auto' };
      }
      if (daysRemaining <= 16 * 7) {
        return { targetPerWeek: REAL_TEST_PHASE_TARGETS[2], phase: 2, source: 'auto' };
      }
    }
  }

  return { targetPerWeek: REAL_TEST_PHASE_TARGETS[1], phase: 1, source: 'auto' };
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function formatPointsVi(v: number): string {
  const rounded = round1(v);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function isValidPracticeSkill(value: unknown): value is PracticeSkillId {
  return (
    value === 'listening' ||
    value === 'speaking' ||
    value === 'reading' ||
    value === 'writing' ||
    value === 'colloc'
  );
}

/**
 * Compute ISO-8601 week key (e.g. "2026-W53") from a studyDate string "YYYY-MM-DD"
 * using pure UTC calendar math so DST/local timezone never shifts weeks.
 */
export function getIsoWeekKeyFromStudyDate(studyDateStr: string): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(studyDateStr);
  if (!parts) {
    return getIsoWeekKeyFromStudyDate(getStudyDateStr(new Date(), DEFAULT_DAY_ROLLOVER_HOUR));
  }
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  const dayNum = utcDate.getUTCDay() || 7; // Mon=1..Sun=7
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
  const isoYear = utcDate.getUTCFullYear();
  const yearStart = Date.UTC(isoYear, 0, 1);
  const weekNo = Math.ceil(((utcDate.getTime() - yearStart) / DAY_MS + 1) / 7);
  return `${isoYear}-W${pad2(weekNo)}`;
}

/**
 * Return UTC epoch ms for the Monday of a given ISO week key.
 */
function isoWeekKeyToMondayMs(weekKey: string): number | null {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekKey);
  if (!match) return null;
  const isoYear = Number(match[1]);
  const weekNo = Number(match[2]);
  if (weekNo < 1 || weekNo > 53) return null;
  // Jan 4 is always in ISO week 1
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1MondayMs = jan4.getTime() - (jan4Day - 1) * DAY_MS;
  return week1MondayMs + (weekNo - 1) * 7 * DAY_MS;
}

/**
 * Shift an ISO week key by an integer number of weeks (handles year boundaries cleanly).
 */
export function shiftIsoWeekKey(weekKey: string, deltaWeeks: number): string {
  const mondayMs = isoWeekKeyToMondayMs(weekKey);
  if (mondayMs === null) return weekKey;
  const target = new Date(mondayMs + deltaWeeks * 7 * DAY_MS);
  const ymd = `${target.getUTCFullYear()}-${pad2(target.getUTCMonth() + 1)}-${pad2(target.getUTCDate())}`;
  return getIsoWeekKeyFromStudyDate(ymd);
}

function generateSessionId(skill: PracticeSkillId, nowMs: number, prefix = 'ps'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${skill}_${nowMs}_${rand}`;
}

export function buildPracticeSessionLog(
  input: PracticeSessionInput,
  options?: { now?: number; rolloverHour?: number }
): PracticeSessionLog {
  const nowMs = options?.now ?? Date.now();
  const rolloverHour = options?.rolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const studyDate = getStudyDateStr(new Date(nowMs), rolloverHour);
  const weekKey = getIsoWeekKeyFromStudyDate(studyDate);
  const totalItems = Math.max(0, Math.floor(Number.isFinite(input.totalItems) ? input.totalItems : 0));
  const correctItems = Math.max(
    0,
    Math.min(totalItems > 0 ? totalItems : Number.MAX_SAFE_INTEGER, Math.floor(Number.isFinite(input.correctItems) ? input.correctItems : 0))
  );
  const durationSec = Math.max(0, Math.floor(Number.isFinite(input.durationSec) ? input.durationSec : 0));

  let qualified = false;
  let accuracyPct = 0;
  let basePoints = 0;
  const isRealTest = Boolean(input.isExternalProof) || (typeof input.id === 'string' && isRealTestSession({ id: input.id }));

  if (isRealTest) {
    // External Cambridge / paper real tests are tracked independently under 🏆 Weekly Cup (basePoints = 0).
    // Eligibility uses planned block size (>= 30 min) so finishing a real block quickly still earns a Cup,
    // plus a lightweight 50% answered guard against accidental empty submissions.
    accuracyPct = totalItems > 0 ? Math.round((correctItems / totalItems) * 100) : 100;
    const meetsSize =
      typeof input.plannedMinutes === 'number' && Number.isFinite(input.plannedMinutes)
        ? input.plannedMinutes >= REAL_TEST_MIN_MINUTES
        : durationSec >= REAL_TEST_MIN_DURATION_SEC;
    const meetsCompletion =
      totalItems === 0 ||
      input.answeredItems === undefined ||
      Math.max(0, Math.floor(input.answeredItems)) >= Math.ceil(totalItems * 0.5);
    qualified = meetsSize && meetsCompletion;
    basePoints = 0;
  } else if (input.skill === 'speaking') {
    const takesCount = Math.max(0, Math.floor(Number.isFinite(input.takesCount) ? (input.takesCount ?? 0) : 0));
    qualified = takesCount >= 1 || durationSec >= SPEAKING_MIN_DURATION_SEC;
    accuracyPct = qualified ? 100 : 0;
    basePoints = qualified ? SKILL_BASE_POINTS[input.skill] : 0;
  } else {
    accuracyPct = totalItems > 0 ? Math.round((correctItems / totalItems) * 100) : 0;
    qualified = totalItems > 0 && accuracyPct >= QUALITY_GATE_MIN_ACCURACY_PCT;
    basePoints = qualified ? SKILL_BASE_POINTS[input.skill] : 0;
  }

  return {
    id:
      input.id && input.id.trim().length > 0
        ? input.id.trim()
        : generateSessionId(input.skill, nowMs, isRealTest ? 'ps_book' : 'ps'),
    skill: input.skill,
    studyDate,
    weekKey,
    totalItems,
    correctItems: totalItems > 0 ? Math.min(correctItems, totalItems) : correctItems,
    accuracyPct: Math.max(0, Math.min(100, accuracyPct)),
    durationSec,
    qualified,
    basePoints,
    completedAt: nowMs
  };
}

export function isCoreIeltsSkill(skill: PracticeSkillId): skill is CoreIeltsSkillId {
  return (
    skill === 'listening' ||
    skill === 'speaking' ||
    skill === 'reading' ||
    skill === 'writing'
  );
}

/**
 * Pure deterministic calculation of the user's weekly IELTS motivation state
 * from append-only `PracticeSessionLog[]`.
 */
export function evaluateWeeklyIeltsProgress(
  sessions: readonly PracticeSessionLog[],
  options?: { now?: number; rolloverHour?: number }
): WeeklyIeltsProgress {
  const nowMs = options?.now ?? Date.now();
  const rolloverHour = options?.rolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const todayStudyDate = getStudyDateStr(new Date(nowMs), rolloverHour);
  const currentWeekKey = getIsoWeekKeyFromStudyDate(todayStudyDate);

  // Deduplicate by id just in case caller passes unmerged rows
  const seenIds = new Set<string>();
  const weekDayRaw = new Map<string, Map<string, number>>();
  const coreSkillsCompleted: Record<CoreIeltsSkillId, boolean> = {
    listening: false,
    speaking: false,
    reading: false,
    writing: false
  };

  let totalSessionsThisWeek = 0;
  let qualifiedSessionsThisWeek = 0;
  const activeDaySet = new Set<string>();
  let todayRawPoints = 0;

  for (const s of sessions) {
    if (!s || !s.id || seenIds.has(s.id)) continue;
    seenIds.add(s.id);
    // Keep ⭐ App Stars strictly independent from external Cambridge/paper real tests
    if (isRealTestSession(s)) continue;

    const weekKey = s.weekKey || getIsoWeekKeyFromStudyDate(s.studyDate);
    const isCurrentWeek = weekKey === currentWeekKey;
    if (isCurrentWeek) {
      totalSessionsThisWeek += 1;
    }

    if (!s.qualified) continue;
    const pts = VALID_BASE_POINTS.has(s.basePoints) ? s.basePoints : SKILL_BASE_POINTS[s.skill] ?? 0;
    if (pts <= 0) continue;

    let dayMap = weekDayRaw.get(weekKey);
    if (!dayMap) {
      dayMap = new Map<string, number>();
      weekDayRaw.set(weekKey, dayMap);
    }
    dayMap.set(s.studyDate, round1((dayMap.get(s.studyDate) ?? 0) + pts));

    if (s.studyDate === todayStudyDate) {
      todayRawPoints = round1(todayRawPoints + pts);
    }

    if (isCurrentWeek) {
      qualifiedSessionsThisWeek += 1;
      activeDaySet.add(s.studyDate);
      if (isCoreIeltsSkill(s.skill)) {
        coreSkillsCompleted[s.skill] = true;
      }
    }
  }

  // Compute capped points per ISO week
  const weekCappedPoints = new Map<string, number>();
  let rawWeeklyPoints = 0;
  for (const [weekKey, dayMap] of weekDayRaw.entries()) {
    let weekSum = 0;
    for (const dayPts of dayMap.values()) {
      weekSum = round1(weekSum + Math.min(DAILY_IELTS_CAP_POINTS, dayPts));
      if (weekKey === currentWeekKey) {
        rawWeeklyPoints = round1(rawWeeklyPoints + dayPts);
      }
    }
    weekCappedPoints.set(weekKey, weekSum);
  }

  const weeklyPoints = round1(weekCappedPoints.get(currentWeekKey) ?? 0);
  const remainingPoints = round1(Math.max(0, WEEKLY_IELTS_TARGET_POINTS - weeklyPoints));
  const progressPct = Math.min(100, Math.round((weeklyPoints / WEEKLY_IELTS_TARGET_POINTS) * 100));
  const goalReached = weeklyPoints >= WEEKLY_IELTS_TARGET_POINTS;

  const todayPointsCounted = round1(Math.min(DAILY_IELTS_CAP_POINTS, todayRawPoints));
  const todayCapReached = todayPointsCounted >= DAILY_IELTS_CAP_POINTS;

  const coreSkillsCount = CORE_IELTS_SKILLS.filter((k) => coreSkillsCompleted[k]).length;
  const allFourSkillsBalanced = coreSkillsCount === CORE_IELTS_SKILLS.length;

  const rewardTier: WeeklyIeltsRewardTier =
    goalReached && allFourSkillsBalanced
      ? 'balanced_master'
      : goalReached
        ? 'weekly_goal'
        : 'none';

  // Compute current weekly streak & longest weekly streak
  const completedWeeks = Array.from(weekCappedPoints.entries())
    .filter(([, pts]) => pts >= WEEKLY_IELTS_TARGET_POINTS)
    .map(([wk]) => wk)
    .sort();
  const completedSet = new Set(completedWeeks);

  let weeklyStreak = 0;
  const startCursor = completedSet.has(currentWeekKey)
    ? currentWeekKey
    : shiftIsoWeekKey(currentWeekKey, -1);
  let cursor = startCursor;
  while (completedSet.has(cursor)) {
    weeklyStreak += 1;
    cursor = shiftIsoWeekKey(cursor, -1);
    if (weeklyStreak > 520) break; // defensive guard
  }

  let longestWeeklyStreak = weeklyStreak;
  let run = 0;
  let prevWeek: string | null = null;
  for (const wk of completedWeeks) {
    if (prevWeek && shiftIsoWeekKey(prevWeek, 1) === wk) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestWeeklyStreak) longestWeeklyStreak = run;
    prevWeek = wk;
  }

  return {
    currentWeekKey,
    todayStudyDate,
    targetPoints: WEEKLY_IELTS_TARGET_POINTS,
    dailyCapPoints: DAILY_IELTS_CAP_POINTS,
    weeklyPoints,
    rawWeeklyPoints,
    remainingPoints,
    progressPct,
    goalReached,
    todayPointsCounted,
    todayRawPoints,
    todayCapReached,
    activeDaysThisWeek: activeDaySet.size,
    qualifiedSessionsThisWeek,
    totalSessionsThisWeek,
    coreSkillsCompleted,
    coreSkillsCount,
    allFourSkillsBalanced,
    rewardTier,
    weeklyStreak,
    longestWeeklyStreak,
    totalAppStars: completedWeeks.length
  };
}

/**
 * Pure deterministic calculation of Tier-3 🏆 Weekly Real-Test Cup progress
 * from append-only `PracticeSessionLog[]` (Cambridge Book Answer Sheets + Full Paper Writing).
 */
export function evaluateWeeklyRealTestProgress(
  sessions: readonly PracticeSessionLog[],
  options?: {
    now?: number;
    rolloverHour?: number;
    examDate?: string | null;
    manualTarget?: WeeklyRealTestTarget | null;
  }
): WeeklyRealTestProgress {
  const nowMs = options?.now ?? Date.now();
  const rolloverHour = options?.rolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const todayStudyDate = getStudyDateStr(new Date(nowMs), rolloverHour);
  const currentWeekKey = getIsoWeekKeyFromStudyDate(todayStudyDate);
  const targetInfo = resolveWeeklyRealTestTarget({
    examDate: options?.examDate,
    manualTarget: options?.manualTarget,
    now: nowMs,
    rolloverHour
  });

  const seenIds = new Set<string>();
  const weekCounts = new Map<string, number>();
  const thisWeekSkillCounts: WeeklyRealTestSkillCounts = {
    reading: 0,
    listening: 0,
    writing: 0,
    other: 0
  };
  let shortSessionsThisWeek = 0;

  for (const s of sessions) {
    if (!s || !s.id || seenIds.has(s.id)) continue;
    seenIds.add(s.id);
    if (!isRealTestSession(s)) continue;

    const weekKey = s.weekKey || getIsoWeekKeyFromStudyDate(s.studyDate);
    const eligible = isRealTestSessionCupEligible(s);
    if (!eligible) {
      if (weekKey === currentWeekKey) {
        shortSessionsThisWeek += 1;
      }
      continue;
    }

    weekCounts.set(weekKey, (weekCounts.get(weekKey) ?? 0) + 1);
    if (weekKey === currentWeekKey) {
      if (s.skill === 'reading') thisWeekSkillCounts.reading += 1;
      else if (s.skill === 'listening') thisWeekSkillCounts.listening += 1;
      else if (s.skill === 'writing') thisWeekSkillCounts.writing += 1;
      else thisWeekSkillCounts.other += 1;
    }
  }

  const completedThisWeek = weekCounts.get(currentWeekKey) ?? 0;
  const remainingCount = Math.max(0, targetInfo.targetPerWeek - completedThisWeek);
  const progressPct = Math.min(100, Math.round((completedThisWeek / targetInfo.targetPerWeek) * 100));
  const goalReached = completedThisWeek >= targetInfo.targetPerWeek;

  const completedWeeks = Array.from(weekCounts.entries())
    .filter(([, count]) => count >= targetInfo.targetPerWeek)
    .map(([wk]) => wk)
    .sort();
  const completedSet = new Set(completedWeeks);

  let cupStreak = 0;
  const startCursor = completedSet.has(currentWeekKey)
    ? currentWeekKey
    : shiftIsoWeekKey(currentWeekKey, -1);
  let cursor = startCursor;
  while (completedSet.has(cursor)) {
    cupStreak += 1;
    cursor = shiftIsoWeekKey(cursor, -1);
    if (cupStreak > 520) break;
  }

  let longestCupStreak = cupStreak;
  let run = 0;
  let prevWeek: string | null = null;
  for (const wk of completedWeeks) {
    if (prevWeek && shiftIsoWeekKey(prevWeek, 1) === wk) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestCupStreak) longestCupStreak = run;
    prevWeek = wk;
  }

  return {
    currentWeekKey,
    todayStudyDate,
    targetPerWeek: targetInfo.targetPerWeek,
    phase: targetInfo.phase,
    targetSource: targetInfo.source,
    completedThisWeek,
    remainingCount,
    progressPct,
    goalReached,
    totalCups: completedWeeks.length,
    cupStreak,
    longestCupStreak,
    shortSessionsThisWeek,
    thisWeekSkillCounts
  };
}

export function computeSessionRewardDelta(
  before: WeeklyIeltsProgress,
  after: WeeklyIeltsProgress,
  session: PracticeSessionLog,
  comboResult: { awarded: boolean; forgedShield: boolean } = { awarded: false, forgedShield: false },
  realTestDelta?: { before: WeeklyRealTestProgress; after: WeeklyRealTestProgress }
): PracticeSessionRewardDelta {
  const isRealTest = isRealTestSession(session);
  const pointsAdded = isRealTest ? 0 : round1(Math.max(0, after.weeklyPoints - before.weeklyPoints));
  const cappedOut = !isRealTest && session.qualified && pointsAdded === 0 && before.todayCapReached;
  const partiallyCapped =
    !isRealTest && session.qualified && pointsAdded > 0 && pointsAdded < session.basePoints;

  const realTestBeforeCount = realTestDelta?.before.completedThisWeek ?? 0;
  const realTestAfterCount = realTestDelta?.after.completedThisWeek ?? 0;
  const realTestTarget = realTestDelta?.after.targetPerWeek ?? REAL_TEST_PHASE_TARGETS[1];
  const countedForRealTestCup =
    isRealTest && realTestDelta ? realTestAfterCount > realTestBeforeCount : false;
  const justReachedRealTestCup =
    isRealTest && realTestDelta
      ? !realTestDelta.before.goalReached && realTestDelta.after.goalReached
      : false;

  return {
    skill: session.skill,
    qualified: session.qualified,
    accuracyPct: session.accuracyPct,
    basePoints: session.basePoints,
    pointsAdded,
    cappedOut,
    partiallyCapped,
    justReachedWeeklyGoal: !isRealTest && !before.goalReached && after.goalReached,
    justBalancedFourSkills: !isRealTest && !before.allFourSkillsBalanced && after.allFourSkillsBalanced,
    comboShieldAwarded: comboResult.awarded,
    comboShieldForged: comboResult.forgedShield,
    beforeWeeklyPoints: before.weeklyPoints,
    afterWeeklyPoints: after.weeklyPoints,
    targetPoints: after.targetPoints,
    todayCapReached: after.todayCapReached,
    rewardTierAfter: after.rewardTier,
    isRealTest,
    countedForRealTestCup,
    realTestBeforeCount,
    realTestAfterCount,
    realTestTarget,
    justReachedRealTestCup
  };
}

/**
 * Derive per-skill PracticeHistoryMap from synced DB practiceSessions while
 * preserving any older localStorage counts as a safe minimum fallback.
 */
export function derivePracticeHistoryFromSessions(
  sessions: readonly PracticeSessionLog[],
  legacyFallback?: PracticeHistoryMap
): PracticeHistoryMap {
  const base: PracticeHistoryMap = {
    listening: { lastPracticedDate: null, sessionsCount: 0 },
    speaking: { lastPracticedDate: null, sessionsCount: 0 },
    reading: { lastPracticedDate: null, sessionsCount: 0 },
    writing: { lastPracticedDate: null, sessionsCount: 0 },
    colloc: { lastPracticedDate: null, sessionsCount: 0 }
  };

  for (const s of sessions) {
    if (!s || !isValidPracticeSkill(s.skill)) continue;
    const rec = base[s.skill];
    rec.sessionsCount += 1;
    if (!rec.lastPracticedDate || s.studyDate > rec.lastPracticedDate) {
      rec.lastPracticedDate = s.studyDate;
    }
  }

  if (legacyFallback) {
    for (const skill of ALL_PRACTICE_SKILLS) {
      const leg = legacyFallback[skill];
      if (!leg) continue;
      const cur = base[skill];
      if (leg.sessionsCount > cur.sessionsCount) {
        cur.sessionsCount = leg.sessionsCount;
      }
      if (leg.lastPracticedDate && (!cur.lastPracticedDate || leg.lastPracticedDate > cur.lastPracticedDate)) {
        cur.lastPracticedDate = leg.lastPracticedDate;
      }
    }
  }

  return base;
}

/**
 * Return concise Vietnamese micro-copy for the Weekly IELTS Hero card.
 */
export function getWeeklyIeltsStatusMessage(progress: WeeklyIeltsProgress): string {
  if (progress.goalReached && progress.allFourSkillsBalanced) {
    return 'Tuần hoàn hảo! Đạt chuẩn 6đ & đủ 4 kỹ năng.';
  }
  if (progress.goalReached) {
    const missingLabels = CORE_IELTS_SKILLS.filter((s) => !progress.coreSkillsCompleted[s]).map(
      (s) =>
        s === 'listening'
          ? 'Nghe'
          : s === 'speaking'
            ? 'Nói'
            : s === 'reading'
              ? 'Đọc'
              : 'Viết'
    );
    return missingLabels.length > 0
      ? `Đã chốt 6đ ✓ · Thêm ${missingLabels.join('/')} để sáng đủ 4 kỹ năng!`
      : 'Đã hoàn thành mục tiêu tuần 6 điểm ✓';
  }
  if (progress.weeklyPoints === 0) {
    return 'Tuần mới bắt đầu — chạm mốc 6đ với 3–4 bài ngắn.';
  }
  if (progress.remainingPoints <= 2) {
    return `Sắp về đích! Chỉ cần thêm ${formatPointsVi(progress.remainingPoints)}đ nữa thôi.`;
  }
  return `Tiến độ tốt! Còn thiếu ${formatPointsVi(progress.remainingPoints)}đ để chốt mục tiêu tuần.`;
}
