export type BuiltInDeckId = 'grade11' | 'oxford3000' | 'ielts4to6' | 'ielts6to65';
export type DeckId = BuiltInDeckId | (string & {});
export type CustomDeckColor =
  | 'indigo'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'sky'
  | 'violet'
  | 'teal'
  | 'slate';

export interface CustomDeck {
  id: string;
  name: string;
  icon: string;
  color: CustomDeckColor;
  description: string;
  dailyNewLimit: number;
  dailyReviewLimit: number;
  isDeleted: boolean;
  createdAt: number;
  updatedAt: number;
}
export type Rating = 1 | 2 | 3 | 4;
export type CardState = 'new' | 'learning' | 'review' | 'relearning';
export type CardCategory = 'unlearned' | 'learning' | 'mastered';
export type ThemePreference = 'system' | 'light' | 'dark';
export type AccentPreference = 'en-US' | 'en-GB';
export type AudioSourcePreference = 'online_first' | 'offline_only';
export type TabId = 'study' | 'practice' | 'vocab' | 'progress' | 'settings';
export type CoreIeltsSkillId = 'listening' | 'speaking' | 'reading' | 'writing';
export type PracticeSkillId = CoreIeltsSkillId | 'colloc';
export type AssignmentSkillId = 'vocab' | 'listening' | 'reading' | 'writing' | 'speaking';
export type AssignmentSourceType = 'in_app' | 'external_book';
export type AssignmentSubmissionMode = 'in_app' | 'answer_sheet' | 'photo_proof';
export type AssignmentStatus = 'pending' | 'completed';

export interface AssignmentCompletion {
  completedAt: number;
  completedStudyDate: string; // YYYY-MM-DD (anchored to user's rolloverHour)
  completedWeekKey: string; // ISO week key e.g. "2027-W01"
  scoreText?: string;
  correctCount?: number | null;
  totalCount?: number | null;
  errorTags?: string[];
  photoProofIds?: string[];
  photoNote?: string;
  selfReflection?: string;
  linkedSessionId?: string | null;
}

export interface BookSheetRef {
  bookId: string;
  sectionId: string;
}

export interface StudyAssignment {
  id: string;
  title: string;
  skill: AssignmentSkillId;
  sourceType: AssignmentSourceType;
  submissionMode: AssignmentSubmissionMode;
  bookRef?: string;
  bookSheetRef?: BookSheetRef;
  targetMinutes: number;
  dueDate: string; // YYYY-MM-DD
  weekKey: string; // ISO week key e.g. "2027-W01"
  weekIndex?: number;
  status: AssignmentStatus;
  notes?: string;
  completion?: AssignmentCompletion;
  isDeleted: boolean;
  createdAt: number;
  updatedAt: number;
}

/**
 * Strictly local-only compressed photo proof record stored in IndexedDB.
 * NEVER included in cloud sync payloads or JSON backups.
 */
export interface LocalPhotoProofRecord {
  id: string;
  assignmentId: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  blob: Blob;
  thumbnailBlob?: Blob;
  createdAt: number;
}

export interface LocalPhotoProofSummary {
  totalCount: number;
  totalBytes: number;
  countByAssignmentId: Record<string, number>;
}
export type StatusFilter = 'all' | CardCategory | 'suspended' | 'leech';
export type NewCardOrder = 'reviews_first' | 'new_first' | 'mix';
export type ReviewOrder = 'due_asc' | 'interval_asc';
export type ConcreteStudyMode = 'flashcard' | 'dictation' | 'cloze' | 'vi_to_en';
export type StudyMode = ConcreteStudyMode | 'mixed_smart';
export type SpellingTolerance = 'us_uk' | 'strict';
export type DictationStyle = 'word' | 'sentence';
export type IeltsBandTarget = '4.5' | '5.0' | '5.5' | '6.0' | '6.5';
export type UserTargetBand = '6.0' | '6.5';
export type WeeklyRealTestTarget = 2 | 3 | 4;
export type ExamPaceScope = 'ielts_only' | 'ielts_65' | 'ielts_full' | 'all';

export type WeeklyDigestDay = 'sun' | 'mon';

export interface NotificationSettings {
  enabled: boolean;
  dailyReminderTime: string;
  timezone: string;
  streakRescueEnabled: boolean;
  examAndLoadAlerts: boolean;
  leechAlerts: boolean;
  appBadgeEnabled: boolean;
  quietHoursStart?: string;
  quietHoursEnd?: string;
  quietHoursEnabled?: boolean;
  smartReminderAuto?: boolean;
  weeklyRecapEnabled?: boolean;
  weeklyDigestDay?: WeeklyDigestDay;
}

export interface LexicalEnrichment {
  collocations?: string[];
  synonyms?: string[];
  wordFamily?: string[];
  bandTarget?: IeltsBandTarget | null;
  personalSentence?: string | null;
}

export interface ReviewAttemptMeta {
  mode?: ConcreteStudyMode;
  spellingCorrect?: boolean;
}

export interface DeckLimitConfig {
  dailyNewLimit: number;
  dailyReviewLimit: number;
}

export interface CatalogCard extends LexicalEnrichment {
  cardId: string;
  deck: BuiltInDeckId;
  word: string;
  pos: string;
  ipa: string;
  meaning: string;
  exampleEn: string;
  exampleVi: string;
  note: string;
  tag: string;
  defaultOrder: number;
  bandTarget?: IeltsBandTarget;
}

export interface CardProgress {
  cardId: string;
  repetitions: number;
  interval: number;
  easeFactor: number;
  nextReview: number;
  isNew: boolean;
  lastReviewed: number | null;
  updatedAt: number;
  // Anki / FSRS v6 fields (optional for backward compatibility with older records)
  state?: CardState;
  stepIndex?: number;
  lapses?: number;
  stability?: number | null;
  difficulty?: number | null;
  isSuspended?: boolean;
  buriedUntil?: string | null;
  resetAt?: number | null;
}

export interface UserCustomCard extends LexicalEnrichment {
  cardId: string;
  deck: DeckId;
  word: string;
  pos: string;
  ipa: string;
  meaning: string;
  exampleEn: string;
  exampleVi: string;
  note: string;
  tag: string;
  /** true when overriding/customizing or soft-deleting a built-in catalog card */
  isOverride: boolean;
  isDeleted: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface EffectiveCard extends LexicalEnrichment {
  id: string;
  deck: DeckId;
  word: string;
  pos: string;
  ipa: string;
  meaning: string;
  exampleEn: string;
  exampleVi: string;
  note: string;
  tag: string;
  bandTarget?: IeltsBandTarget;
  repetitions: number;
  interval: number;
  easeFactor: number;
  nextReview: number;
  isNew: boolean;
  lastReviewed: number | null;
  createdAt: number;
  isCatalog: boolean;
  isCustom: boolean;
  // Anki / FSRS v6 fields
  state: CardState;
  stepIndex: number;
  lapses: number;
  stability: number | null;
  difficulty: number | null;
  isSuspended: boolean;
  buriedUntil: string | null;
  resetAt: number | null;
  progressUpdatedAt?: number | null;
}

export interface ReviewLog {
  id: string;
  cardId: string;
  rating: Rating;
  intervalAfter: number;
  easeAfter: number;
  reviewedAt: number;
  mode?: ConcreteStudyMode;
  spellingCorrect?: boolean;
}

export interface PracticeSessionLog {
  id: string;
  skill: PracticeSkillId;
  studyDate: string; // YYYY-MM-DD (anchored to user's rolloverHour)
  weekKey: string; // ISO week key e.g. "2026-W53"
  totalItems: number;
  correctItems: number;
  accuracyPct: number; // 0..100
  durationSec: number;
  qualified: boolean;
  basePoints: number; // 0 | 1 | 1.5 | 2
  completedAt: number; // epoch ms
}

export interface UserStats {
  streak: number;
  lastStudyDate: string | null;
  todayDate: string;
  todayNewStudied: number;
  todayReviewedCount: number;
  todayNewByDeck?: Partial<Record<DeckId, number>>;
  todayReviewedByDeck?: Partial<Record<DeckId, number>>;
  /** Set during v1 -> v2 migration when streak > 0 to avoid resetting a streak on UTC -> local switch */
  utcMigrationGracePending?: boolean;
  // Hardcore Discipline Streak fields (optional for backward compatibility)
  longestStreak?: number;
  todayQualifyingCount?: number;
  todayDuePassCount?: number;
  streakShields?: number;
  shieldProgressDays?: number;
  lastDebtRecoveryDate?: string | null;
  lastShieldUsedDate?: string | null;
  lastComboBonusDate?: string | null;
  brokenStreakCount?: number;
  brokenStreakDate?: string | null;
}

export interface UserSettings {
  accent: AccentPreference;
  autoPlay: boolean;
  dailyNewLimit: number;
  theme: ThemePreference;
  // Anki / FSRS preferences (optional for backward compatibility)
  dayRolloverHour?: number;
  learnAheadMinutes?: number;
  leechThreshold?: number;
  maxIntervalDays?: number;
  desiredRetention?: number;
  newCardOrder?: NewCardOrder;
  reviewOrder?: ReviewOrder;
  deckLimits?: Partial<Record<DeckId, DeckLimitConfig>>;
  studyMode?: StudyMode;
  dictationStyle?: DictationStyle;
  spellingTolerance?: SpellingTolerance;
  onboardingCompleted?: boolean;
  defaultDeck?: DeckId;
  audioSource?: AudioSourcePreference;
  examDate?: string | null;
  examScope?: ExamPaceScope;
  targetBand?: UserTargetBand;
  weeklyRealTestTarget?: WeeklyRealTestTarget | null;
  notifications?: NotificationSettings;
}

export interface UserProfileRecord {
  key: 'profile';
  stats: UserStats;
  settings: UserSettings;
  updatedAt: number;
}

export type MigrationSource = 'indexeddb' | 'localstorage' | 'fresh';

export interface MigrationMetaRecord {
  key: 'migration';
  completedAt: number;
  source: MigrationSource;
  v1CardCount: number;
  migratedProgressCount: number;
  migratedCustomCount: number;
}

export interface SyncMetaRecord {
  key: 'sync';
  lastSyncedAt: number | null;
  userId: string | null;
  pendingProgressIds: string[];
  pendingCustomCardIds: string[];
  pendingCustomDeckIds?: string[];
  pendingReviewLogIds: string[];
  pendingPracticeSessionIds?: string[];
  profileDirty: boolean;
  lastError: string | null;
}

export interface LegacySnapshotRecord {
  id: string;
  source: 'indexeddb' | 'localstorage';
  capturedAt: number;
  payload: LegacyV1State;
}

export interface LegacyV1Card {
  id?: string;
  deck?: string;
  word?: string;
  pos?: string;
  ipa?: string;
  meaning?: string;
  exampleEn?: string;
  exampleVi?: string;
  note?: string;
  tag?: string;
  repetitions?: number;
  interval?: number;
  easeFactor?: number;
  nextReview?: number;
  isNew?: boolean;
  lastReviewed?: number | null;
  createdAt?: number;
}

export interface LegacyV1State {
  cards: LegacyV1Card[];
  stats?: Partial<UserStats>;
  settings?: Partial<UserSettings>;
  updatedAt?: number;
}

export interface BackupV2Payload {
  app: 'VocabFlow';
  version: 2;
  exportedAt: string;
  data: {
    stats: UserStats;
    settings: UserSettings;
    progress: CardProgress[];
    customCards: UserCustomCard[];
    customDecks?: CustomDeck[];
    reviewLogs: ReviewLog[];
    practiceSessions?: PracticeSessionLog[];
    studyAssignments?: StudyAssignment[];
  };
}

export interface SyncPayload {
  lastSyncedAt: number | null;
  clientTime: number;
  profile: {
    stats: UserStats;
    settings: UserSettings;
    updatedAt: number;
  } | null;
  progress: CardProgress[];
  customCards: UserCustomCard[];
  customDecks?: CustomDeck[];
  reviewLogs: ReviewLog[];
  practiceSessions?: PracticeSessionLog[];
}

export interface SyncResponse {
  serverTime: number;
  profile: {
    stats: UserStats;
    settings: UserSettings;
    updatedAt: number;
  } | null;
  progress: CardProgress[];
  customCards: UserCustomCard[];
  customDecks?: CustomDeck[];
  reviewLogs: ReviewLog[];
  practiceSessions?: PracticeSessionLog[];
}
