import type { CoachExternalTaskSummary } from './coachExport.js';
import { DEFAULT_DAY_ROLLOVER_HOUR, getStudyDateStr } from './date.js';
import {
  formatPointsVi,
  getIsoWeekKeyFromStudyDate,
  SKILL_BASE_POINTS
} from './practiceMotivation.js';
import type {
  AssignmentCompletion,
  AssignmentSkillId,
  AssignmentSourceType,
  AssignmentSubmissionMode,
  BookSheetRef,
  PracticeSkillId,
  StudyAssignment
} from '../types/vocab.js';

export const ASSIGNMENT_SKILL_ORDER: readonly AssignmentSkillId[] = [
  'reading',
  'listening',
  'writing',
  'speaking',
  'vocab'
];

export interface AssignmentSkillMeta {
  id: AssignmentSkillId;
  label: string;
  shortLabel: string;
  defaultMinutes: number;
  basePoints: number;
  pointsLabel: string;
  supportsNumericScore: boolean;
}

export const ASSIGNMENT_SKILL_META: Record<AssignmentSkillId, AssignmentSkillMeta> = {
  reading: {
    id: 'reading',
    label: 'Đọc (Reading)',
    shortLabel: 'Đọc',
    defaultMinutes: 20,
    basePoints: SKILL_BASE_POINTS.reading,
    pointsLabel: `+${formatPointsVi(SKILL_BASE_POINTS.reading)}đ`,
    supportsNumericScore: true
  },
  listening: {
    id: 'listening',
    label: 'Nghe (Listening)',
    shortLabel: 'Nghe',
    defaultMinutes: 30,
    basePoints: SKILL_BASE_POINTS.listening,
    pointsLabel: `+${formatPointsVi(SKILL_BASE_POINTS.listening)}đ`,
    supportsNumericScore: true
  },
  writing: {
    id: 'writing',
    label: 'Viết (Writing)',
    shortLabel: 'Viết',
    defaultMinutes: 40,
    basePoints: SKILL_BASE_POINTS.writing,
    pointsLabel: `+${formatPointsVi(SKILL_BASE_POINTS.writing)}đ`,
    supportsNumericScore: false
  },
  speaking: {
    id: 'speaking',
    label: 'Nói (Speaking)',
    shortLabel: 'Nói',
    defaultMinutes: 15,
    basePoints: SKILL_BASE_POINTS.speaking,
    pointsLabel: `+${formatPointsVi(SKILL_BASE_POINTS.speaking)}đ`,
    supportsNumericScore: false
  },
  vocab: {
    id: 'vocab',
    label: 'Từ vựng',
    shortLabel: 'Từ vựng',
    defaultMinutes: 20,
    basePoints: SKILL_BASE_POINTS.colloc,
    pointsLabel: `+${formatPointsVi(SKILL_BASE_POINTS.colloc)}đ`,
    supportsNumericScore: false
  }
};

export const ASSIGNMENT_ERROR_TAGS_BY_SKILL: Record<AssignmentSkillId, readonly string[]> = {
  reading: ['T/F/NG', 'Matching Info', 'Y/N/NG', 'Paraphrase', 'Thiếu giờ'],
  listening: ['Bẫy Distractor', 'Chính tả', 'Nghe trôi mạch', 'Từ đồng nghĩa'],
  writing: [
    'Từ loại (Word form)',
    'Chủ động / Bị động',
    'Liên kết (Cohesion)',
    'Chia động từ / Thì'
  ],
  speaking: ['Ngập ngừng', 'Bí ý', 'Phát âm', 'Từ nối'],
  vocab: ['Chính tả', 'Dùng sai ngữ cảnh', 'Collocation', 'Quên nghĩa']
};

export const QUICK_BOOK_REFS: readonly string[] = [
  'Cambridge 18',
  'Cambridge 19',
  'Cambridge 20',
  'Cambridge 21',
  'Cambridge 16',
  'Cambridge 17',
  'Giấy / Tài liệu khác'
];

export const QUICK_DURATION_MINUTES: readonly number[] = [15, 20, 30, 45, 60];
export const QUICK_TOTAL_COUNT_PRESETS: readonly number[] = [13, 14, 20, 40];

export type WeeklyPresetId = 'phase1' | 'phase2' | 'phase3';

export interface WeeklyPresetItem {
  key: string;
  dayOffset: number; // 0 = Mon .. 6 = Sun
  title: string;
  skill: AssignmentSkillId;
  sourceType: AssignmentSourceType;
  bookRef?: string;
  targetMinutes: number;
  notes?: string;
}

export interface WeeklyPresetMeta {
  id: WeeklyPresetId;
  label: string;
  periodLabel: string;
  description: string;
  items: WeeklyPresetItem[];
}

export const WEEKLY_ASSIGNMENT_PRESETS: readonly WeeklyPresetMeta[] = [
  {
    id: 'phase1',
    label: 'GĐ 1 · Xây nền',
    periodLabel: 'Tháng 1–2',
    description: '5 buổi chính (1 skill/buổi) + 2 ngày ôn từ nhẹ · 2 bài Đề thật Cam 18 (≥30p)',
    items: [
      {
        key: 'p1-mon-r',
        dayOffset: 0,
        title: 'Cam 18 · Reading Passage 1+2 (40p + tra paraphrase)',
        skill: 'reading',
        sourceType: 'external_book',
        bookRef: 'Cambridge 18',
        targetMinutes: 40,
        notes: 'Mở Phiếu trả lời Cam 18, ghép Passage 1+2 để tính 1 suất Cúp tuần (≥30p).'
      },
      {
        key: 'p1-tue-l',
        dayOffset: 1,
        title: 'Listening Distractors + Dictation từ sai',
        skill: 'listening',
        sourceType: 'in_app',
        targetMinutes: 25,
        notes: 'Nghe lại đoạn bẫy không xem chữ, lưu từ hay nhầm vào Custom Deck.'
      },
      {
        key: 'p1-wed-w',
        dayOffset: 2,
        title: 'Viết 1 đoạn Task 2 PEEL + Writing Error Hunt',
        skill: 'writing',
        sourceType: 'in_app',
        targetMinutes: 30
      },
      {
        key: 'p1-thu-s',
        dayOffset: 3,
        title: 'Speaking 2 Cue Cards (3 lượt + AI nhận xét)',
        skill: 'speaking',
        sourceType: 'in_app',
        targetMinutes: 20
      },
      {
        key: 'p1-fri-l',
        dayOffset: 4,
        title: 'Cam 18 · Full Listening Test (30p + 10p chuyển đáp án)',
        skill: 'listening',
        sourceType: 'external_book',
        bookRef: 'Cambridge 18',
        targetMinutes: 40,
        notes: 'Làm chuẩn nhịp thi trên Phiếu trả lời, lưu từ chính tả sai vào Deck.'
      },
      {
        key: 'p1-sat-v',
        dayOffset: 5,
        title: 'Ôn nhẹ thẻ FSRS đến hạn (nghỉ đề dài)',
        skill: 'vocab',
        sourceType: 'in_app',
        targetMinutes: 15
      },
      {
        key: 'p1-sun-v',
        dayOffset: 6,
        title: 'Ôn Deck Cam Reading/Listening & xuất báo cáo tuần',
        skill: 'vocab',
        sourceType: 'in_app',
        targetMinutes: 20
      }
    ]
  },
  {
    id: 'phase2',
    label: 'GĐ 2 · Lên bài dài',
    periodLabel: 'Tháng 3–4',
    description: '5 buổi chính + 2 ngày ôn từ nhẹ · 3 bài Đề thật Cam 18–19 & Writing giấy',
    items: [
      {
        key: 'p2-mon-l',
        dayOffset: 0,
        title: 'Cam 18 · Full Listening Test (30p + 10p soát bẫy)',
        skill: 'listening',
        sourceType: 'external_book',
        bookRef: 'Cambridge 18',
        targetMinutes: 40
      },
      {
        key: 'p2-tue-r',
        dayOffset: 1,
        title: 'Cam 19 · Reading Passage 1+2 (40p + bảng paraphrase)',
        skill: 'reading',
        sourceType: 'external_book',
        bookRef: 'Cambridge 19',
        targetMinutes: 40
      },
      {
        key: 'p2-wed-w',
        dayOffset: 2,
        title: 'Full Writing Task 2 trên giấy (40p + tự soát 4 lỗi)',
        skill: 'writing',
        sourceType: 'external_book',
        bookRef: 'Cambridge 18',
        targetMinutes: 45,
        notes: 'Chụp ảnh bài viết; soát từ loại, thì/chia động từ, chủ động-bị động, liên kết.'
      },
      {
        key: 'p2-thu-s',
        dayOffset: 3,
        title: 'Speaking 1 đề chuẩn thi (1p dàn ý + Part 3)',
        skill: 'speaking',
        sourceType: 'in_app',
        targetMinutes: 25
      },
      {
        key: 'p2-fri-r',
        dayOffset: 4,
        title: 'Vá lỗi Reading: Sentence Lab + Paraphrase 6.5',
        skill: 'reading',
        sourceType: 'in_app',
        targetMinutes: 25
      },
      {
        key: 'p2-sat-v',
        dayOffset: 5,
        title: 'Ôn nhẹ thẻ FSRS đến hạn (nghỉ đề dài)',
        skill: 'vocab',
        sourceType: 'in_app',
        targetMinutes: 15
      },
      {
        key: 'p2-sun-v',
        dayOffset: 6,
        title: 'Ôn Custom Deck Cambridge & nộp Coach Snapshot',
        skill: 'vocab',
        sourceType: 'in_app',
        targetMinutes: 20
      }
    ]
  },
  {
    id: 'phase3',
    label: 'GĐ 3 · Full Test',
    periodLabel: 'Tháng 5–6',
    description: '5 buổi chính + 2 ngày ôn từ nhẹ · 4 bài Full Test Cam 20–21 & Writing 60p',
    items: [
      {
        key: 'p3-mon-l',
        dayOffset: 0,
        title: 'Cam 20 · Full Listening Test (30p + 10p chuẩn thi)',
        skill: 'listening',
        sourceType: 'external_book',
        bookRef: 'Cambridge 20',
        targetMinutes: 40
      },
      {
        key: 'p3-tue-r',
        dayOffset: 1,
        title: 'Cam 20 · Full Reading Test (60p: 15–20–25p nghiêm ngặt)',
        skill: 'reading',
        sourceType: 'external_book',
        bookRef: 'Cambridge 20',
        targetMinutes: 60
      },
      {
        key: 'p3-wed-w',
        dayOffset: 2,
        title: 'Cam 20 · Full Writing 60p trên giấy (Task 1 + Task 2)',
        skill: 'writing',
        sourceType: 'external_book',
        bookRef: 'Cambridge 20',
        targetMinutes: 60
      },
      {
        key: 'p3-thu-s',
        dayOffset: 3,
        title: 'Speaking Mock chủ đề khó (Tech / Environment / Society)',
        skill: 'speaking',
        sourceType: 'in_app',
        targetMinutes: 25
      },
      {
        key: 'p3-fri-r',
        dayOffset: 4,
        title: 'Cam 21 · Full Reading Test (60p + phân tích lỗi sai)',
        skill: 'reading',
        sourceType: 'external_book',
        bookRef: 'Cambridge 21',
        targetMinutes: 60
      },
      {
        key: 'p3-sat-v',
        dayOffset: 5,
        title: 'Ôn nhẹ thẻ FSRS đến hạn (nghỉ đề dài)',
        skill: 'vocab',
        sourceType: 'in_app',
        targetMinutes: 15
      },
      {
        key: 'p3-sun-v',
        dayOffset: 6,
        title: 'Tổng kết Deck sai Cam 20–21 & xuất báo cáo tuần',
        skill: 'vocab',
        sourceType: 'in_app',
        targetMinutes: 20
      }
    ]
  }
];

export interface CreateStudyAssignmentInput {
  id?: string;
  title?: string;
  skill: AssignmentSkillId;
  sourceType: AssignmentSourceType;
  submissionMode?: AssignmentSubmissionMode;
  bookRef?: string;
  bookSheetRef?: BookSheetRef;
  targetMinutes?: number;
  dueDate: string; // YYYY-MM-DD
  weekIndex?: number;
  notes?: string;
}

export interface AssignmentWeekSummary {
  dueTodayPending: number;
  overdueCount: number;
  urgentPendingCount: number;
  weekTotal: number;
  weekCompleted: number;
  totalPending: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseYmdToUtcMs(ymd: string): number | null {
  const m = DATE_RE.exec(ymd);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return d.getTime();
}

function formatUtcMsToYmd(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function addDaysToStudyDate(studyDate: string, deltaDays: number): string {
  const ms = parseYmdToUtcMs(studyDate);
  if (ms === null) return studyDate;
  return formatUtcMsToYmd(ms + deltaDays * DAY_MS);
}

/**
 * Return the ISO-week Monday ("YYYY-MM-DD") for a given studyDate string using UTC calendar math.
 */
export function getIsoWeekMondayDate(studyDate: string): string {
  const ms = parseYmdToUtcMs(studyDate);
  if (ms === null) return studyDate;
  const d = new Date(ms);
  const isoDay = d.getUTCDay() || 7; // Mon=1..Sun=7
  return formatUtcMsToYmd(ms - (isoDay - 1) * DAY_MS);
}

export function getIsoWeekSundayDate(studyDate: string): string {
  return addDaysToStudyDate(getIsoWeekMondayDate(studyDate), 6);
}

export function formatStudyDateShortVi(ymd: string): string {
  const m = DATE_RE.exec(ymd);
  if (!m) return ymd;
  return `${m[3]}/${m[2]}`;
}

export function formatDueDateLabelVi(dueDate: string, todayStudyDate: string): string {
  if (dueDate === todayStudyDate) return 'Hôm nay';
  if (dueDate === addDaysToStudyDate(todayStudyDate, 1)) return 'Ngày mai';
  if (dueDate === addDaysToStudyDate(todayStudyDate, -1)) return 'Hôm qua';
  return formatStudyDateShortVi(dueDate);
}

export function isValidAssignmentSkill(value: unknown): value is AssignmentSkillId {
  return (
    value === 'vocab' ||
    value === 'listening' ||
    value === 'reading' ||
    value === 'writing' ||
    value === 'speaking'
  );
}

export function isValidAssignmentSourceType(value: unknown): value is AssignmentSourceType {
  return value === 'in_app' || value === 'external_book';
}

export function isValidAssignmentSubmissionMode(
  value: unknown
): value is AssignmentSubmissionMode {
  return value === 'in_app' || value === 'answer_sheet' || value === 'photo_proof';
}

export function mapAssignmentSkillToPracticeSkill(skill: AssignmentSkillId): PracticeSkillId {
  return skill === 'vocab' ? 'colloc' : skill;
}

export function buildExternalAssignmentSessionId(assignmentId: string): string {
  return `ps_ext_${assignmentId}`;
}

export function generateAssignmentId(nowMs: number = Date.now()): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `asg_${nowMs}_${rand}`;
}

export function buildDefaultAssignmentTitle(
  skill: AssignmentSkillId,
  sourceType: AssignmentSourceType,
  bookRef?: string
): string {
  const cleanBook = (bookRef ?? '').trim();
  const label = ASSIGNMENT_SKILL_META[skill].shortLabel;
  if (sourceType === 'external_book' && cleanBook) {
    return `${cleanBook} · ${label}`;
  }
  if (sourceType === 'external_book') {
    return `Bài ${label} ngoài sách`;
  }
  return `Luyện ${label} trong app`;
}

export function buildAssignmentScoreText(input: {
  correctCount?: number | null;
  totalCount?: number | null;
  manualScoreText?: string;
}): string | undefined {
  const manual = (input.manualScoreText ?? '').replace(/\s+/g, ' ').trim();
  const hasCorrect =
    typeof input.correctCount === 'number' &&
    Number.isFinite(input.correctCount) &&
    input.correctCount >= 0;
  const hasTotal =
    typeof input.totalCount === 'number' &&
    Number.isFinite(input.totalCount) &&
    input.totalCount > 0;

  if (hasCorrect && hasTotal) {
    const total = Math.floor(input.totalCount!);
    const correct = Math.min(total, Math.floor(input.correctCount!));
    const pct = Math.round((correct / total) * 100);
    return `${correct}/${total} (${pct}%)`;
  }
  if (manual.length > 0) {
    return manual.slice(0, 60);
  }
  return undefined;
}

export function createStudyAssignment(
  input: CreateStudyAssignmentInput,
  nowMs: number = Date.now(),
  rolloverHour: number = DEFAULT_DAY_ROLLOVER_HOUR
): StudyAssignment {
  const skill: AssignmentSkillId = isValidAssignmentSkill(input.skill) ? input.skill : 'reading';
  const sourceType: AssignmentSourceType = isValidAssignmentSourceType(input.sourceType)
    ? input.sourceType
    : 'external_book';
  const submissionMode: AssignmentSubmissionMode = isValidAssignmentSubmissionMode(
    input.submissionMode
  )
    ? input.submissionMode
    : sourceType === 'external_book'
      ? 'photo_proof'
      : 'in_app';

  const cleanBookRef = input.bookRef?.replace(/\s+/g, ' ').trim().slice(0, 80) || undefined;
  const bookSheetRef = sanitizeBookSheetRef(input.bookSheetRef);
  const rawTitle = input.title?.replace(/\s+/g, ' ').trim() || '';
  const title = (rawTitle || buildDefaultAssignmentTitle(skill, sourceType, cleanBookRef)).slice(
    0,
    120
  );

  const fallbackDate = getStudyDateStr(new Date(nowMs), rolloverHour);
  const dueDate = parseYmdToUtcMs(input.dueDate) !== null ? input.dueDate : fallbackDate;
  const weekKey = getIsoWeekKeyFromStudyDate(dueDate);
  const defaultMinutes = ASSIGNMENT_SKILL_META[skill].defaultMinutes;
  const rawMins = Number(input.targetMinutes);
  const targetMinutes =
    Number.isFinite(rawMins) && rawMins > 0 ? Math.min(240, Math.max(5, Math.round(rawMins))) : defaultMinutes;
  const notes = input.notes?.trim().slice(0, 240) || undefined;
  const id = input.id && input.id.trim().length > 0 ? input.id.trim() : generateAssignmentId(nowMs);

  return {
    id,
    title,
    skill,
    sourceType,
    submissionMode,
    ...(cleanBookRef ? { bookRef: cleanBookRef } : {}),
    ...(bookSheetRef ? { bookSheetRef } : {}),
    targetMinutes,
    dueDate,
    weekKey,
    ...(typeof input.weekIndex === 'number' && Number.isFinite(input.weekIndex)
      ? { weekIndex: Math.max(1, Math.floor(input.weekIndex)) }
      : {}),
    status: 'pending',
    ...(notes ? { notes } : {}),
    isDeleted: false,
    createdAt: nowMs,
    updatedAt: nowMs
  };
}

function sanitizeBookSheetRef(raw: unknown): BookSheetRef | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Partial<BookSheetRef>;
  const bookId = typeof obj.bookId === 'string' ? obj.bookId.trim().slice(0, 64) : '';
  const sectionId = typeof obj.sectionId === 'string' ? obj.sectionId.trim().slice(0, 64) : '';
  if (!bookId || !sectionId) return undefined;
  return { bookId, sectionId };
}

function sanitizeCompletion(raw: unknown, fallbackNow: number): AssignmentCompletion | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Partial<AssignmentCompletion>;
  const completedAt =
    typeof obj.completedAt === 'number' && Number.isFinite(obj.completedAt)
      ? Math.round(obj.completedAt)
      : fallbackNow;
  const completedStudyDate =
    typeof obj.completedStudyDate === 'string' && DATE_RE.test(obj.completedStudyDate)
      ? obj.completedStudyDate
      : getStudyDateStr(new Date(completedAt), DEFAULT_DAY_ROLLOVER_HOUR);
  const completedWeekKey =
    typeof obj.completedWeekKey === 'string' && /^\d{4}-W\d{2}$/.test(obj.completedWeekKey)
      ? obj.completedWeekKey
      : getIsoWeekKeyFromStudyDate(completedStudyDate);

  const errorTags = Array.isArray(obj.errorTags)
    ? Array.from(
        new Set(
          obj.errorTags
            .filter((t): t is string => typeof t === 'string')
            .map((t) => t.trim().slice(0, 40))
            .filter(Boolean)
        )
      ).slice(0, 8)
    : undefined;

  const photoProofIds = Array.isArray(obj.photoProofIds)
    ? Array.from(
        new Set(obj.photoProofIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
      ).slice(0, 5)
    : undefined;

  const totalCount =
    typeof obj.totalCount === 'number' && Number.isFinite(obj.totalCount) && obj.totalCount >= 0
      ? Math.floor(obj.totalCount)
      : null;
  const correctCount =
    typeof obj.correctCount === 'number' && Number.isFinite(obj.correctCount) && obj.correctCount >= 0
      ? totalCount !== null && totalCount > 0
        ? Math.min(totalCount, Math.floor(obj.correctCount))
        : Math.floor(obj.correctCount)
      : null;

  const scoreText =
    typeof obj.scoreText === 'string' && obj.scoreText.trim().length > 0
      ? obj.scoreText.trim().slice(0, 60)
      : undefined;
  const photoNote =
    typeof obj.photoNote === 'string' && obj.photoNote.trim().length > 0
      ? obj.photoNote.trim().slice(0, 240)
      : undefined;
  const selfReflection =
    typeof obj.selfReflection === 'string' && obj.selfReflection.trim().length > 0
      ? obj.selfReflection.trim().slice(0, 320)
      : undefined;
  const linkedSessionId =
    typeof obj.linkedSessionId === 'string' && obj.linkedSessionId.trim().length > 0
      ? obj.linkedSessionId.trim()
      : null;

  return {
    completedAt,
    completedStudyDate,
    completedWeekKey,
    ...(scoreText ? { scoreText } : {}),
    ...(correctCount !== null ? { correctCount } : {}),
    ...(totalCount !== null ? { totalCount } : {}),
    ...(errorTags && errorTags.length > 0 ? { errorTags } : {}),
    ...(photoProofIds && photoProofIds.length > 0 ? { photoProofIds } : {}),
    ...(photoNote ? { photoNote } : {}),
    ...(selfReflection ? { selfReflection } : {}),
    ...(linkedSessionId ? { linkedSessionId } : {})
  };
}

export function sanitizeStudyAssignment(
  raw: unknown,
  fallbackNow: number = Date.now()
): StudyAssignment | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<StudyAssignment>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;

  const skill: AssignmentSkillId = isValidAssignmentSkill(obj.skill) ? obj.skill : 'reading';
  const sourceType: AssignmentSourceType = isValidAssignmentSourceType(obj.sourceType)
    ? obj.sourceType
    : 'external_book';
  const submissionMode: AssignmentSubmissionMode = isValidAssignmentSubmissionMode(
    obj.submissionMode
  )
    ? obj.submissionMode
    : sourceType === 'external_book'
      ? 'photo_proof'
      : 'in_app';

  const fallbackDate = getStudyDateStr(new Date(fallbackNow), DEFAULT_DAY_ROLLOVER_HOUR);
  const dueDate =
    typeof obj.dueDate === 'string' && parseYmdToUtcMs(obj.dueDate) !== null
      ? obj.dueDate
      : fallbackDate;
  const weekKey =
    typeof obj.weekKey === 'string' && /^\d{4}-W\d{2}$/.test(obj.weekKey)
      ? obj.weekKey
      : getIsoWeekKeyFromStudyDate(dueDate);
  const bookRef =
    typeof obj.bookRef === 'string' && obj.bookRef.trim().length > 0
      ? obj.bookRef.trim().slice(0, 80)
      : undefined;
  const bookSheetRef = sanitizeBookSheetRef(obj.bookSheetRef);
  const title =
    typeof obj.title === 'string' && obj.title.trim().length > 0
      ? obj.title.trim().slice(0, 120)
      : buildDefaultAssignmentTitle(skill, sourceType, bookRef);
  const rawMins = Number(obj.targetMinutes);
  const targetMinutes =
    Number.isFinite(rawMins) && rawMins > 0
      ? Math.min(240, Math.max(5, Math.round(rawMins)))
      : ASSIGNMENT_SKILL_META[skill].defaultMinutes;
  const notes =
    typeof obj.notes === 'string' && obj.notes.trim().length > 0
      ? obj.notes.trim().slice(0, 240)
      : undefined;
  const createdAt =
    typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
      ? Math.round(obj.createdAt)
      : fallbackNow;
  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
      ? Math.round(obj.updatedAt)
      : createdAt;
  const completion = sanitizeCompletion(obj.completion, updatedAt);
  const status = obj.status === 'completed' ? 'completed' : 'pending';

  return {
    id: obj.id.trim(),
    title,
    skill,
    sourceType,
    submissionMode,
    ...(bookRef ? { bookRef } : {}),
    ...(bookSheetRef ? { bookSheetRef } : {}),
    targetMinutes,
    dueDate,
    weekKey,
    ...(typeof obj.weekIndex === 'number' && Number.isFinite(obj.weekIndex)
      ? { weekIndex: Math.max(1, Math.floor(obj.weekIndex)) }
      : {}),
    status,
    ...(notes ? { notes } : {}),
    ...(completion ? { completion } : {}),
    isDeleted: Boolean(obj.isDeleted),
    createdAt,
    updatedAt
  };
}

/**
 * Priority order for UI:
 * 1. Pending overdue (oldest dueDate first)
 * 2. Pending due today
 * 3. Pending upcoming (nearest dueDate first)
 * 4. Completed (most recently completed first)
 */
export function sortAssignmentsForDisplay(
  assignments: readonly StudyAssignment[],
  todayStudyDate: string
): StudyAssignment[] {
  const rank = (a: StudyAssignment): number => {
    if (a.status === 'completed') return 3;
    if (a.dueDate < todayStudyDate) return 0;
    if (a.dueDate === todayStudyDate) return 1;
    return 2;
  };

  return [...assignments]
    .filter((a) => !a.isDeleted)
    .sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      if (ra === 3) {
        return (b.completion?.completedAt ?? b.updatedAt) - (a.completion?.completedAt ?? a.updatedAt);
      }
      if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      return a.createdAt - b.createdAt;
    });
}

export function summarizeAssignmentsForWeek(
  assignments: readonly StudyAssignment[],
  todayStudyDate: string,
  currentWeekKey: string
): AssignmentWeekSummary {
  let dueTodayPending = 0;
  let overdueCount = 0;
  let weekTotal = 0;
  let weekCompleted = 0;
  let totalPending = 0;

  for (const a of assignments) {
    if (a.isDeleted) continue;
    const isInWeek =
      a.weekKey === currentWeekKey || a.completion?.completedWeekKey === currentWeekKey;
    if (isInWeek) {
      weekTotal += 1;
      if (a.status === 'completed') weekCompleted += 1;
    }
    if (a.status === 'pending') {
      totalPending += 1;
      if (a.dueDate < todayStudyDate) overdueCount += 1;
      else if (a.dueDate === todayStudyDate) dueTodayPending += 1;
    }
  }

  return {
    dueTodayPending,
    overdueCount,
    urgentPendingCount: dueTodayPending + overdueCount,
    weekTotal,
    weekCompleted,
    totalPending
  };
}

/**
 * Extract completed external-book assignments for a given ISO week key
 * in the exact shape consumed by `coachExport.ts`.
 */
export function extractCompletedExternalTasksForWeek(
  assignments: readonly StudyAssignment[],
  targetWeekKey: string
): CoachExternalTaskSummary[] {
  return assignments
    .filter(
      (a) =>
        !a.isDeleted &&
        a.sourceType === 'external_book' &&
        a.status === 'completed' &&
        a.completion &&
        a.completion.completedWeekKey === targetWeekKey
    )
    .sort((a, b) => (a.completion?.completedAt ?? 0) - (b.completion?.completedAt ?? 0))
    .map((a) => {
      const c = a.completion!;
      const title =
        a.bookRef && !a.title.toLowerCase().includes(a.bookRef.toLowerCase())
          ? `${a.title} (${a.bookRef})`
          : a.title;
      return {
        title,
        scoreText: c.scoreText,
        completedDate: formatStudyDateShortVi(c.completedStudyDate)
      };
    });
}

export function materializeWeeklyPreset(
  presetId: WeeklyPresetId,
  referenceStudyDate: string,
  nowMs: number = Date.now()
): Array<CreateStudyAssignmentInput & { presetKey: string }> {
  const preset =
    WEEKLY_ASSIGNMENT_PRESETS.find((p) => p.id === presetId) ?? WEEKLY_ASSIGNMENT_PRESETS[0];
  const monday = getIsoWeekMondayDate(referenceStudyDate);

  return preset.items.map((item, idx) => ({
    presetKey: item.key,
    id: `asg_${preset.id}_${monday}_${item.key}_${nowMs}_${idx}`,
    title: item.title,
    skill: item.skill,
    sourceType: item.sourceType,
    submissionMode:
      item.sourceType === 'in_app'
        ? 'in_app'
        : item.skill === 'reading' || item.skill === 'listening'
          ? 'answer_sheet'
          : 'photo_proof',
    ...(item.bookRef ? { bookRef: item.bookRef } : {}),
    targetMinutes: item.targetMinutes,
    dueDate: addDaysToStudyDate(monday, item.dayOffset),
    ...(item.notes ? { notes: item.notes } : {})
  }));
}
