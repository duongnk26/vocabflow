import {
  pgTable,
  text,
  integer,
  doublePrecision,
  boolean,
  bigint,
  smallint,
  jsonb,
  timestamp,
  primaryKey,
  index
} from 'drizzle-orm/pg-core';
import type { LexicalEnrichment, UserSettings } from '../../src/types/vocab.js';

/**
 * Better Auth core tables (PostgreSQL / Drizzle adapter)
 */
export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow()
});

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at').notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' })
});

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at'),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow()
});

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow()
});

/**
 * VocabFlow domain tables (optimized for Neon Free Tier: static catalog stays on client)
 */
export const userProfiles = pgTable('user_profiles', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  streak: integer('streak').notNull().default(0),
  longestStreak: integer('longest_streak').notNull().default(0),
  lastStudyDate: text('last_study_date'),
  todayDate: text('today_date').notNull(),
  todayNewStudied: integer('today_new_studied').notNull().default(0),
  todayReviewedCount: integer('today_reviewed_count').notNull().default(0),
  todayQualifyingCount: integer('today_qualifying_count').notNull().default(0),
  todayDuePassCount: integer('today_due_pass_count').notNull().default(0),
  streakShields: integer('streak_shields').notNull().default(0),
  shieldProgressDays: integer('shield_progress_days').notNull().default(0),
  lastDebtRecoveryDate: text('last_debt_recovery_date'),
  lastShieldUsedDate: text('last_shield_used_date'),
  lastComboBonusDate: text('last_combo_bonus_date'),
  settings: jsonb('settings').$type<UserSettings>().notNull(),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull()
});

export const cardProgress = pgTable(
  'card_progress',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    cardId: text('card_id').notNull(),
    repetitions: integer('repetitions').notNull().default(0),
    interval: doublePrecision('interval').notNull().default(0),
    easeFactor: doublePrecision('ease_factor').notNull().default(2.5),
    nextReview: bigint('next_review', { mode: 'number' }).notNull(),
    isNew: boolean('is_new').notNull().default(false),
    lastReviewed: bigint('last_reviewed', { mode: 'number' }),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
    state: text('state').notNull().default('review'),
    stepIndex: integer('step_index').notNull().default(0),
    lapses: integer('lapses').notNull().default(0),
    stability: doublePrecision('stability'),
    difficulty: doublePrecision('difficulty'),
    isSuspended: boolean('is_suspended').notNull().default(false),
    buriedUntil: text('buried_until'),
    resetAt: bigint('reset_at', { mode: 'number' })
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.cardId] }),
    index('card_progress_user_updated_idx').on(table.userId, table.updatedAt)
  ]
);

export const userCustomCards = pgTable(
  'user_custom_cards',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    cardId: text('card_id').notNull(),
    deck: text('deck').notNull(),
    word: text('word').notNull(),
    pos: text('pos').notNull().default('noun'),
    ipa: text('ipa').notNull().default(''),
    meaning: text('meaning').notNull(),
    exampleEn: text('example_en').notNull().default(''),
    exampleVi: text('example_vi').notNull().default(''),
    note: text('note').notNull().default(''),
    tag: text('tag').notNull().default('general'),
    metadata: jsonb('metadata').$type<LexicalEnrichment | null>(),
    isOverride: boolean('is_override').notNull().default(false),
    isDeleted: boolean('is_deleted').notNull().default(false),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull()
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.cardId] }),
    index('user_custom_cards_user_updated_idx').on(table.userId, table.updatedAt)
  ]
);

export const userDecks = pgTable(
  'user_decks',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    name: text('name').notNull(),
    icon: text('icon').notNull().default('📚'),
    color: text('color').notNull().default('indigo'),
    description: text('description').notNull().default(''),
    dailyNewLimit: integer('daily_new_limit').notNull().default(15),
    dailyReviewLimit: integer('daily_review_limit').notNull().default(100),
    isDeleted: boolean('is_deleted').notNull().default(false),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull()
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('user_decks_user_updated_idx').on(table.userId, table.updatedAt)
  ]
);

export const reviewLogs = pgTable(
  'review_logs',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    cardId: text('card_id').notNull(),
    rating: smallint('rating').notNull(),
    intervalAfter: doublePrecision('interval_after').notNull(),
    easeAfter: doublePrecision('ease_after').notNull(),
    reviewedAt: bigint('reviewed_at', { mode: 'number' }).notNull()
  },
  (table) => [index('review_logs_user_reviewed_idx').on(table.userId, table.reviewedAt)]
);

export const practiceSessions = pgTable(
  'practice_sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    skill: text('skill').notNull(),
    studyDate: text('study_date').notNull(),
    weekKey: text('week_key').notNull(),
    totalItems: integer('total_items').notNull().default(0),
    correctItems: integer('correct_items').notNull().default(0),
    accuracyPct: integer('accuracy_pct').notNull().default(0),
    durationSec: integer('duration_sec').notNull().default(0),
    qualified: boolean('qualified').notNull().default(false),
    basePoints: doublePrecision('base_points').notNull().default(0),
    completedAt: bigint('completed_at', { mode: 'number' }).notNull()
  },
  (table) => [
    index('practice_sessions_user_completed_idx').on(table.userId, table.completedAt),
    index('practice_sessions_user_week_idx').on(table.userId, table.weekKey)
  ]
);

export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull().unique(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    timezone: text('timezone').notNull().default('Asia/Ho_Chi_Minh'),
    userAgent: text('user_agent').notNull().default(''),
    lastDailyNotifiedDate: text('last_daily_notified_date'),
    lastRescueNotifiedDate: text('last_rescue_notified_date'),
    lastWeeklyNotifiedWeek: text('last_weekly_notified_week'),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull()
  },
  (table) => [index('push_subscriptions_user_idx').on(table.userId)]
);
