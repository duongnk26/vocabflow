import { createCustomCardId, type StaticCatalog } from '../data/catalogCore';
import {
  getLoadedCatalog,
  getLoadedDecks,
  loadCatalogDecks,
  loadFullCatalog
} from '../data/catalogLoader';
import { isUntouchedLegacyPlaceholderCard } from '../data/legacyCleanup';
import type { ParsedBackup } from '../domain/backup';
import {
  createDefaultStats,
  DEFAULT_DAY_ROLLOVER_HOUR,
  getStudyDateStr,
  getStudyDayStartMs
} from '../domain/date';
import {
  applyIeltsComboShieldBonus,
  applyStudyActionToStreak,
  reconcileStreakForDay,
  type StreakMilestone
} from '../domain/streak';
import {
  buildPracticeSessionLog,
  computeSessionRewardDelta,
  evaluateWeeklyIeltsProgress,
  evaluateWeeklyRealTestProgress,
  getIsoWeekKeyFromStudyDate,
  isRealTestSession,
  type PracticeSessionInput,
  type PracticeSessionRewardDelta
} from '../domain/practiceMotivation';
import {
  buildAssignmentScoreText,
  buildExternalAssignmentSessionId,
  createStudyAssignment,
  mapAssignmentSkillToPracticeSkill,
  type CreateStudyAssignmentInput
} from '../domain/studyAssignments';
import { MAX_PHOTOS_PER_ASSIGNMENT } from '../domain/photoProof';
import {
  createCustomDeckId,
  isCustomDeckId,
  normalizeCustomDeckColor
} from '../domain/customDecks';
import { inferDeck } from '../domain/deckHelpers';
import { sanitizeLexicalEnrichment, sanitizePersonalSentence } from '../domain/lexical';
import { inferCardState, scheduleCardFSRS } from '../domain/sm2';
import {
  mergeCardProgress,
  mergeCustomCard,
  mergeCustomDeck,
  mergeUserProfile
} from '../../server/syncLogic';
import type {
  AssignmentCompletion,
  CardProgress,
  CustomDeck,
  CustomDeckColor,
  DeckId,
  EffectiveCard,
  IeltsBandTarget,
  LocalPhotoProofRecord,
  LocalPhotoProofSummary,
  MigrationMetaRecord,
  PracticeSessionLog,
  Rating,
  ReviewAttemptMeta,
  ReviewLog,
  StudyAssignment,
  SyncMetaRecord,
  UserCustomCard,
  UserProfileRecord,
  UserSettings,
  UserStats
} from '../types/vocab';
import { db as defaultDb, type VocabFlowDB } from './db';
import { readLegacyV1State } from './legacyReader';
import { DEFAULT_SETTINGS, runMigrationIfNeeded, type MigrationRunResult } from './migration';

export const ONBOARDING_DONE_STORAGE_KEY = 'vocabflow_onboarding_done';
export const LAST_DECK_STORAGE_KEY = 'vocabflow_last_deck';

function hasLocalOnboardingFlag(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(ONBOARDING_DONE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export interface HydratedState {
  cards: EffectiveCard[];
  customDecks: CustomDeck[];
  stats: UserStats;
  settings: UserSettings;
  reviewLogs: ReviewLog[];
  practiceSessions: PracticeSessionLog[];
  studyAssignments: StudyAssignment[];
  photoProofSummary: LocalPhotoProofSummary;
  profileUpdatedAt: number;
  migration: MigrationRunResult;
  migrationMeta: MigrationMetaRecord | null;
  syncMeta: SyncMetaRecord;
  isPersisted: boolean;
  needsOnboarding: boolean;
  loadedDecks: DeckId[];
}

export interface AssignmentCompletionInput {
  correctCount?: number | null;
  totalCount?: number | null;
  manualScoreText?: string;
  errorTags?: string[];
  photoNote?: string;
  selfReflection?: string;
}

export function createEmptyPhotoProofSummary(): LocalPhotoProofSummary {
  return { totalCount: 0, totalBytes: 0, countByAssignmentId: {} };
}

export async function computePhotoProofSummary(
  targetDb: VocabFlowDB
): Promise<LocalPhotoProofSummary> {
  const rows = await targetDb.localPhotoProofs.toArray();
  const countByAssignmentId: Record<string, number> = {};
  let totalBytes = 0;
  for (const row of rows) {
    if (!row) continue;
    const size =
      (typeof row.sizeBytes === 'number' && Number.isFinite(row.sizeBytes) ? row.sizeBytes : row.blob?.size ?? 0) +
      (row.thumbnailBlob?.size ?? 0);
    totalBytes += Math.max(0, size);
    countByAssignmentId[row.assignmentId] = (countByAssignmentId[row.assignmentId] ?? 0) + 1;
  }
  return {
    totalCount: rows.length,
    totalBytes,
    countByAssignmentId
  };
}

export interface ReviewUndoSnapshot {
  cardId: string;
  previousProgress: CardProgress | null;
  previousStats: UserStats;
  reviewLogId: string;
  wasNew: boolean;
}

export function composeEffectiveCards(
  catalog: StaticCatalog,
  progressRows: CardProgress[],
  customRows: UserCustomCard[]
): EffectiveCard[] {
  const progressMap = new Map<string, CardProgress>();
  for (const p of progressRows) {
    progressMap.set(p.cardId, p);
  }

  const customMap = new Map<string, UserCustomCard>();
  for (const c of customRows) {
    customMap.set(c.cardId, c);
  }

  const cards: EffectiveCard[] = [];

  for (const cat of catalog.allCards) {
    const override = customMap.get(cat.cardId);
    if (override?.isDeleted) continue;

    const progress = progressMap.get(cat.cardId);
    const isNew = progress ? progress.isNew : true;
    const interval = progress?.interval ?? 0;
    const repetitions = progress?.repetitions ?? 0;
    const easeFactor = progress?.easeFactor ?? 2.5;
    const lapses = progress?.lapses ?? 0;
    const state = progress
      ? inferCardState({
          isNew,
          interval,
          repetitions,
          easeFactor,
          state: progress.state,
          lapses
        })
      : 'new';

    const effectiveBandTarget =
      override?.bandTarget !== undefined ? (override.bandTarget ?? undefined) : cat.bandTarget;

    cards.push({
      id: cat.cardId,
      deck: override?.deck ?? cat.deck,
      word: override ? override.word : cat.word,
      pos: override ? override.pos : cat.pos,
      ipa: override ? override.ipa : cat.ipa,
      meaning: override ? override.meaning : cat.meaning,
      exampleEn: override ? override.exampleEn : cat.exampleEn,
      exampleVi: override ? override.exampleVi : cat.exampleVi,
      note: override ? override.note : cat.note,
      tag: override ? override.tag : cat.tag,
      collocations: override?.collocations !== undefined ? override.collocations : cat.collocations,
      synonyms: override?.synonyms !== undefined ? override.synonyms : cat.synonyms,
      wordFamily: override?.wordFamily !== undefined ? override.wordFamily : cat.wordFamily,
      ...(override?.personalSentence !== undefined
        ? { personalSentence: override.personalSentence }
        : cat.personalSentence !== undefined
          ? { personalSentence: cat.personalSentence }
          : {}),
      ...(effectiveBandTarget ? { bandTarget: effectiveBandTarget } : {}),
      repetitions,
      interval,
      easeFactor,
      nextReview: progress?.nextReview ?? 0,
      isNew,
      lastReviewed: progress?.lastReviewed ?? null,
      createdAt: override?.createdAt ?? cat.defaultOrder,
      isCatalog: true,
      isCustom: Boolean(override),
      state,
      stepIndex: progress?.stepIndex ?? 0,
      lapses,
      stability: progress?.stability ?? null,
      difficulty: progress?.difficulty ?? null,
      isSuspended: Boolean(progress?.isSuspended),
      buriedUntil: progress?.buriedUntil ?? null,
      resetAt: progress?.resetAt ?? null,
      progressUpdatedAt: progress?.updatedAt ?? null
    });
  }

  for (const custom of customRows) {
    if (custom.isDeleted) continue;
    if (custom.isOverride) {
      // Overrides for current catalog IDs are already handled in the catalog loop above.
      if (catalog.byId.has(custom.cardId)) continue;
      // Preserve user-edited overrides even if the old catalog ID no longer exists; skip untouched placeholders.
      if (isUntouchedLegacyPlaceholderCard(custom)) continue;
    }
    const progress = progressMap.get(custom.cardId);
    const isNew = progress ? progress.isNew : true;
    const interval = progress?.interval ?? 0;
    const repetitions = progress?.repetitions ?? 0;
    const easeFactor = progress?.easeFactor ?? 2.5;
    const lapses = progress?.lapses ?? 0;
    const state = progress
      ? inferCardState({
          isNew,
          interval,
          repetitions,
          easeFactor,
          state: progress.state,
          lapses
        })
      : 'new';

    cards.push({
      id: custom.cardId,
      deck: custom.deck,
      word: custom.word,
      pos: custom.pos,
      ipa: custom.ipa,
      meaning: custom.meaning,
      exampleEn: custom.exampleEn,
      exampleVi: custom.exampleVi,
      note: custom.note,
      tag: custom.tag,
      ...(custom.collocations !== undefined ? { collocations: custom.collocations } : {}),
      ...(custom.synonyms !== undefined ? { synonyms: custom.synonyms } : {}),
      ...(custom.wordFamily !== undefined ? { wordFamily: custom.wordFamily } : {}),
      ...(custom.personalSentence !== undefined ? { personalSentence: custom.personalSentence } : {}),
      ...(custom.bandTarget ? { bandTarget: custom.bandTarget } : {}),
      repetitions,
      interval,
      easeFactor,
      nextReview: progress?.nextReview ?? custom.createdAt,
      isNew,
      lastReviewed: progress?.lastReviewed ?? null,
      createdAt: custom.createdAt,
      isCatalog: false,
      isCustom: true,
      state,
      stepIndex: progress?.stepIndex ?? 0,
      lapses,
      stability: progress?.stability ?? null,
      difficulty: progress?.difficulty ?? null,
      isSuspended: Boolean(progress?.isSuspended),
      buriedUntil: progress?.buriedUntil ?? null,
      resetAt: progress?.resetAt ?? null,
      progressUpdatedAt: progress?.updatedAt ?? null
    });
  }

  return cards;
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
  } catch (err) {
    console.warn('Persistent storage request skipped:', err);
  }
  return false;
}

function defaultSyncMeta(): SyncMetaRecord {
  return {
    key: 'sync',
    lastSyncedAt: null,
    userId: null,
    pendingProgressIds: [],
    pendingCustomCardIds: [],
    pendingCustomDeckIds: [],
    pendingReviewLogIds: [],
    pendingPracticeSessionIds: [],
    profileDirty: false,
    lastError: null
  };
}

async function markDirty(
  db: VocabFlowDB,
  patch: {
    progressIds?: string[];
    customCardIds?: string[];
    customDeckIds?: string[];
    reviewLogIds?: string[];
    practiceSessionIds?: string[];
    profileDirty?: boolean;
  }
): Promise<SyncMetaRecord> {
  const existing = (await db.meta.get('sync')) as SyncMetaRecord | undefined;
  const current = existing || defaultSyncMeta();
  const prevDeckIds = current.pendingCustomDeckIds ?? [];
  const prevSessionIds = current.pendingPracticeSessionIds ?? [];

  const next: SyncMetaRecord = {
    ...current,
    pendingProgressIds: patch.progressIds
      ? Array.from(new Set([...current.pendingProgressIds, ...patch.progressIds]))
      : current.pendingProgressIds,
    pendingCustomCardIds: patch.customCardIds
      ? Array.from(new Set([...current.pendingCustomCardIds, ...patch.customCardIds]))
      : current.pendingCustomCardIds,
    pendingCustomDeckIds: patch.customDeckIds
      ? Array.from(new Set([...prevDeckIds, ...patch.customDeckIds]))
      : prevDeckIds,
    pendingReviewLogIds: patch.reviewLogIds
      ? Array.from(new Set([...current.pendingReviewLogIds, ...patch.reviewLogIds]))
      : current.pendingReviewLogIds,
    pendingPracticeSessionIds: patch.practiceSessionIds
      ? Array.from(new Set([...prevSessionIds, ...patch.practiceSessionIds]))
      : prevSessionIds,
    profileDirty: patch.profileDirty ? true : current.profileDirty
  };

  await db.meta.put(next);
  return next;
}

export class VocabRepository {
  readonly db: VocabFlowDB;
  private readonly explicitCatalog: StaticCatalog | null;

  constructor(db: VocabFlowDB = defaultDb, catalog?: StaticCatalog) {
    this.db = db;
    this.explicitCatalog = catalog ?? null;
  }

  get catalog(): StaticCatalog {
    return this.explicitCatalog ?? getLoadedCatalog();
  }

  async ensureDecksLoaded(decks: ReadonlyArray<DeckId>): Promise<StaticCatalog> {
    if (this.explicitCatalog) return this.explicitCatalog;
    return loadCatalogDecks(decks);
  }

  async ensureFullCatalog(): Promise<StaticCatalog> {
    if (this.explicitCatalog) return this.explicitCatalog;
    return loadFullCatalog();
  }

  async init(preferredDeck?: DeckId): Promise<HydratedState> {
    const isPersisted = await requestPersistentStorage();

    // Only load full catalog before migration if legacy v1 data actually exists
    if (!this.explicitCatalog) {
      const existingMig = await this.db.meta.get('migration');
      if (!existingMig) {
        const legacyProbe = await readLegacyV1State();
        if (legacyProbe.source !== null) {
          await this.ensureFullCatalog();
        }
      }
    }

    const migration = await runMigrationIfNeeded(this.db, this.catalog);
    await this.cleanupLegacyPlaceholders();
    await this.autoRestoreCatalogOnce();

    // Determine whether user is brand-new (needs 1-step onboarding) and which deck chunks are needed now
    const [progressRows, customRows, customDeckRows, reviewLogs, profile] = await Promise.all([
      this.db.cardProgress.toArray(),
      this.db.userCustomCards.toArray(),
      this.db.customDecks.toArray(),
      this.db.reviewLogs.toArray(),
      this.db.meta.get('profile') as Promise<UserProfileRecord | undefined>
    ]);

    const settings: UserSettings = { ...DEFAULT_SETTINGS, ...(profile?.settings || {}) };
    const stats: UserStats = profile?.stats || createDefaultStats();

    const isExistingUser =
      Boolean(settings.onboardingCompleted) ||
      hasLocalOnboardingFlag() ||
      migration.source !== 'fresh' ||
      progressRows.length > 0 ||
      customRows.length > 0 ||
      customDeckRows.length > 0 ||
      reviewLogs.length > 0 ||
      stats.streak > 0 ||
      stats.lastStudyDate !== null ||
      stats.todayReviewedCount > 0;

    const needsOnboarding = !isExistingUser;

    if (!this.explicitCatalog && !needsOnboarding) {
      const neededDecks = new Set<DeckId>([preferredDeck || settings.defaultDeck || 'grade11']);
      if (settings.targetBand === '6.5') {
        neededDecks.add('ielts6to65');
      }
      for (const p of progressRows) {
        if (p.cardId.startsWith('ox3k:')) neededDecks.add('oxford3000');
        else if (p.cardId.startsWith('ielts:')) neededDecks.add('ielts4to6');
        else if (p.cardId.startsWith('ielts65:')) neededDecks.add('ielts6to65');
      }
      await this.ensureDecksLoaded(Array.from(neededDecks));
    }

    const snapshot = await this.loadHydrated(migration, isPersisted, needsOnboarding);
    return snapshot;
  }

  /**
   * One-time automatic top-up (replaces the old manual "restore Grade 11 / Oxford 3000" buttons).
   * Restores catalog words hidden by the v1 migration; runs once per device so later
   * user deletions are never undone.
   */
  async autoRestoreCatalogOnce(): Promise<void> {
    const FLAG = 'vocabflow_catalog_autorestore_v1';
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem(FLAG)) return;
    } catch {
      return;
    }
    await this.restoreDeletedCatalogDeck('grade11');
    await this.restoreDeletedCatalogDeck('oxford3000');
    try {
      localStorage.setItem(FLAG, '1');
    } catch {
      // ignore storage errors
    }
  }

  /**
   * Idempotently soft-deletes untouched legacy placeholder cards from userCustomCards
   * (e.g. old GitHub wordlist top-ups or migrated placeholders) and remaps any SM-2 progress
   * from real-word placeholders onto the corresponding official ox3k:<slug> catalog card.
   */
  async cleanupLegacyPlaceholders(nowMs: number = Date.now()): Promise<{
    cleanedCount: number;
    remappedProgressCount: number;
  }> {
    const candidates = await this.db.userCustomCards
      .filter((c) => !c.isDeleted && isUntouchedLegacyPlaceholderCard(c))
      .toArray();

    if (candidates.length === 0) {
      return { cleanedCount: 0, remappedProgressCount: 0 };
    }

    let remappedProgressCount = 0;

    await this.db.transaction(
      'rw',
      [this.db.userCustomCards, this.db.cardProgress, this.db.meta],
      async () => {
        const softDeleted: UserCustomCard[] = [];
        const progressUpdates: CardProgress[] = [];
        const progressMap = new Map<string, CardProgress>();

        for (const c of candidates) {
          softDeleted.push({
            ...c,
            isDeleted: true,
            updatedAt: nowMs
          });

          const matchedCatalog = this.catalog.oxfordByWord.get(c.word.toLowerCase().trim());
          if (matchedCatalog && c.cardId !== matchedCatalog.cardId) {
            const oldProg = await this.db.cardProgress.get(c.cardId);
            if (oldProg) {
              const targetProg =
                progressMap.get(matchedCatalog.cardId) ??
                (await this.db.cardProgress.get(matchedCatalog.cardId));
              const remapped: CardProgress = {
                ...oldProg,
                cardId: matchedCatalog.cardId,
                updatedAt: nowMs
              };
              const merged = targetProg ? mergeCardProgress(targetProg, remapped) : remapped;
              progressMap.set(matchedCatalog.cardId, merged);
              remappedProgressCount++;
            }
          }
        }

        for (const p of progressMap.values()) {
          progressUpdates.push(p);
        }

        if (softDeleted.length > 0) {
          await this.db.userCustomCards.bulkPut(softDeleted);
        }
        if (progressUpdates.length > 0) {
          await this.db.cardProgress.bulkPut(progressUpdates);
        }

        await markDirty(this.db, {
          customCardIds: softDeleted.map((c) => c.cardId),
          progressIds: progressUpdates.map((p) => p.cardId)
        });
      }
    );

    return {
      cleanedCount: candidates.length,
      remappedProgressCount
    };
  }

  async loadHydrated(
    migration: MigrationRunResult = { ran: false, source: 'fresh', migratedProgressCount: 0, migratedCustomCount: 0 },
    isPersisted = false,
    needsOnboarding = false
  ): Promise<HydratedState> {
    const [
      progressRows,
      customRows,
      customDeckRows,
      reviewLogs,
      practiceSessions,
      assignmentRows,
      photoProofSummary,
      profileRaw,
      migrationRaw,
      syncRaw
    ] = await Promise.all([
      this.db.cardProgress.toArray(),
      this.db.userCustomCards.toArray(),
      this.db.customDecks.toArray(),
      this.db.reviewLogs.toArray(),
      this.db.practiceSessions.toArray(),
      this.db.studyAssignments.toArray(),
      computePhotoProofSummary(this.db),
      this.db.meta.get('profile'),
      this.db.meta.get('migration'),
      this.db.meta.get('sync')
    ]);

    const profile = (profileRaw as UserProfileRecord | undefined) || {
      key: 'profile' as const,
      stats: createDefaultStats(),
      settings: { ...DEFAULT_SETTINGS },
      updatedAt: Date.now()
    };

    const rolloverHour = profile.settings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
    const reconciled = reconcileStreakForDay(profile.stats, new Date(), rolloverHour);
    const rolledStats = reconciled.stats;
    let profileUpdatedAt = profile.updatedAt;
    if (reconciled.changed) {
      profileUpdatedAt = Date.now();
      await this.db.transaction('rw', [this.db.meta], async () => {
        await this.db.meta.put({
          key: 'profile',
          stats: rolledStats,
          settings: profile.settings,
          updatedAt: profileUpdatedAt
        });
        if (reconciled.shieldConsumedYesterday || reconciled.streakBroken) {
          await markDirty(this.db, { profileDirty: true });
        }
      });
    }

    const cards = composeEffectiveCards(this.catalog, progressRows, customRows);
    const customDecks = customDeckRows
      .filter((d) => !d.isDeleted)
      .sort((a, b) => a.createdAt - b.createdAt);
    const loadedDecks: DeckId[] = this.explicitCatalog
      ? ['grade11', 'oxford3000', 'ielts4to6', 'ielts6to65']
      : getLoadedDecks();

    const studyAssignments = assignmentRows
      .filter((a) => !a.isDeleted)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.createdAt - b.createdAt);

    return {
      cards,
      customDecks,
      stats: rolledStats,
      settings: profile.settings,
      reviewLogs,
      practiceSessions: practiceSessions.sort((a, b) => a.completedAt - b.completedAt),
      studyAssignments,
      photoProofSummary,
      profileUpdatedAt,
      migration,
      migrationMeta: (migrationRaw as MigrationMetaRecord | undefined) || null,
      syncMeta: (syncRaw as SyncMetaRecord | undefined) || defaultSyncMeta(),
      isPersisted,
      needsOnboarding,
      loadedDecks
    };
  }

  async reconcileToday(nowMs: number = Date.now()): Promise<{
    stats: UserStats;
    changed: boolean;
    shieldConsumedYesterday: boolean;
    streakBroken: boolean;
  }> {
    const profileRaw = (await this.db.meta.get('profile')) as UserProfileRecord | undefined;
    const settings = profileRaw?.settings || { ...DEFAULT_SETTINGS };
    const rolloverHour = settings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
    const reconciled = reconcileStreakForDay(profileRaw?.stats, new Date(nowMs), rolloverHour);

    if (reconciled.changed) {
      await this.db.transaction('rw', [this.db.meta], async () => {
        await this.db.meta.put({
          key: 'profile',
          stats: reconciled.stats,
          settings,
          updatedAt: nowMs
        });
        if (reconciled.shieldConsumedYesterday || reconciled.streakBroken) {
          await markDirty(this.db, { profileDirty: true });
        }
      });
    }

    return reconciled;
  }

  async recordPracticePass(
    currentCards: EffectiveCard[],
    nowMs: number = Date.now()
  ): Promise<{ stats: UserStats; milestone: StreakMilestone }> {
    let updatedStats!: UserStats;
    let milestone: StreakMilestone = 'none';

    await this.db.transaction('rw', [this.db.meta], async () => {
      const profile = (await this.db.meta.get('profile')) as UserProfileRecord | undefined;
      const baseSettings = profile?.settings || { ...DEFAULT_SETTINGS };
      const rolloverHour = baseSettings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
      const baseStats = profile?.stats || createDefaultStats(new Date(nowMs), rolloverHour);

      const applied = applyStudyActionToStreak(baseStats, {
        rating: 3,
        wasExistingDueCard: false,
        isPractice: true,
        cardsAfterAction: currentCards,
        now: new Date(nowMs),
        rolloverHour
      });
      updatedStats = applied.stats;
      milestone = applied.milestone;

      await this.db.meta.put({
        key: 'profile',
        stats: updatedStats,
        settings: baseSettings,
        updatedAt: nowMs
      });
      await markDirty(this.db, { profileDirty: true });
    });

    return { stats: updatedStats, milestone };
  }

  async getPracticeSessions(): Promise<PracticeSessionLog[]> {
    const rows = await this.db.practiceSessions.toArray();
    return rows.sort((a, b) => a.completedAt - b.completedAt);
  }

  async getStudyAssignments(): Promise<StudyAssignment[]> {
    const rows = await this.db.studyAssignments.toArray();
    return rows
      .filter((a) => !a.isDeleted)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.createdAt - b.createdAt);
  }

  async saveStudyAssignment(
    input: CreateStudyAssignmentInput,
    nowMs: number = Date.now()
  ): Promise<StudyAssignment> {
    const profileRaw = (await this.db.meta.get('profile')) as UserProfileRecord | undefined;
    const rolloverHour = profileRaw?.settings?.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
    const existing = input.id ? await this.db.studyAssignments.get(input.id) : undefined;
    const built = createStudyAssignment(input, nowMs, rolloverHour);

    const record: StudyAssignment = existing
      ? {
          ...existing,
          title: built.title,
          skill: built.skill,
          sourceType: built.sourceType,
          submissionMode: built.submissionMode,
          bookRef: built.bookRef,
          bookSheetRef: built.bookSheetRef ?? existing.bookSheetRef,
          targetMinutes: built.targetMinutes,
          dueDate: built.dueDate,
          weekKey: built.weekKey,
          weekIndex: built.weekIndex ?? existing.weekIndex,
          notes: built.notes,
          isDeleted: false,
          updatedAt: nowMs
        }
      : built;

    await this.db.studyAssignments.put(record);
    return record;
  }

  async saveStudyAssignmentsBulk(
    inputs: CreateStudyAssignmentInput[],
    nowMs: number = Date.now()
  ): Promise<StudyAssignment[]> {
    if (inputs.length === 0) return [];
    const profileRaw = (await this.db.meta.get('profile')) as UserProfileRecord | undefined;
    const rolloverHour = profileRaw?.settings?.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
    const records = inputs.map((input, idx) =>
      createStudyAssignment(input, nowMs + idx, rolloverHour)
    );
    await this.db.studyAssignments.bulkPut(records);
    return records;
  }

  async completeStudyAssignment(
    id: string,
    input: AssignmentCompletionInput = {},
    options?: {
      newPhotos?: LocalPhotoProofRecord[];
      removedPhotoIds?: string[];
      nowMs?: number;
    }
  ): Promise<{
    assignment: StudyAssignment;
    rewardDelta: PracticeSessionRewardDelta | null;
    stats: UserStats;
    sessions: PracticeSessionLog[];
    photoProofSummary: LocalPhotoProofSummary;
  }> {
    const nowMs = options?.nowMs ?? Date.now();
    const newPhotos = options?.newPhotos ?? [];
    const removedIds = new Set(options?.removedPhotoIds ?? []);

    let updatedAssignment!: StudyAssignment;
    let rewardDelta: PracticeSessionRewardDelta | null = null;
    let updatedStats!: UserStats;
    let allSessions: PracticeSessionLog[] = [];

    await this.db.transaction(
      'rw',
      [
        this.db.studyAssignments,
        this.db.localPhotoProofs,
        this.db.practiceSessions,
        this.db.meta
      ],
      async () => {
        const existing = await this.db.studyAssignments.get(id);
        if (!existing || existing.isDeleted) {
          throw new Error('Không tìm thấy bài tập này.');
        }

        const [profileRaw, existingSessions, existingPhotos] = await Promise.all([
          this.db.meta.get('profile'),
          this.db.practiceSessions.toArray(),
          this.db.localPhotoProofs.where('assignmentId').equals(id).toArray()
        ]);

        const profile = profileRaw as UserProfileRecord | undefined;
        const baseSettings = profile?.settings || { ...DEFAULT_SETTINGS };
        const rolloverHour = baseSettings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
        const baseStats = profile?.stats || createDefaultStats(new Date(nowMs), rolloverHour);
        updatedStats = baseStats;
        allSessions = existingSessions.sort((a, b) => a.completedAt - b.completedAt);

        // Manage local-only compressed photo proofs (hard cap MAX_PHOTOS_PER_ASSIGNMENT)
        if (removedIds.size > 0) {
          const toDelete = existingPhotos.filter((p) => removedIds.has(p.id)).map((p) => p.id);
          if (toDelete.length > 0) {
            await this.db.localPhotoProofs.bulkDelete(toDelete);
          }
        }

        const keptLocalPhotoIds = existingPhotos
          .filter((p) => !removedIds.has(p.id))
          .sort((a, b) => a.createdAt - b.createdAt)
          .map((p) => p.id);

        // Preserve any non-local photo IDs (e.g., metadata from backup) minus explicitly removed ones
        const existingMetaPhotoIds = (existing.completion?.photoProofIds ?? []).filter(
          (pid) => !removedIds.has(pid) && !keptLocalPhotoIds.includes(pid)
        );

        const availableSlots = Math.max(0, MAX_PHOTOS_PER_ASSIGNMENT - keptLocalPhotoIds.length);
        const photosToInsert = newPhotos.slice(0, availableSlots).map((p) => ({
          ...p,
          assignmentId: id
        }));
        if (photosToInsert.length > 0) {
          await this.db.localPhotoProofs.bulkPut(photosToInsert);
        }

        const mergedPhotoIds = Array.from(
          new Set([
            ...existingMetaPhotoIds,
            ...keptLocalPhotoIds,
            ...photosToInsert.map((p) => p.id)
          ])
        ).slice(0, MAX_PHOTOS_PER_ASSIGNMENT);

        const prevCompletion = existing.completion;
        const studyDate =
          prevCompletion?.completedStudyDate ?? getStudyDateStr(new Date(nowMs), rolloverHour);
        const weekKey = prevCompletion?.completedWeekKey ?? getIsoWeekKeyFromStudyDate(studyDate);
        const completedAt = prevCompletion?.completedAt ?? nowMs;

        const cleanTotal =
          typeof input.totalCount === 'number' && Number.isFinite(input.totalCount) && input.totalCount > 0
            ? Math.floor(input.totalCount)
            : null;
        const cleanCorrect =
          typeof input.correctCount === 'number' &&
          Number.isFinite(input.correctCount) &&
          input.correctCount >= 0
            ? cleanTotal !== null
              ? Math.min(cleanTotal, Math.floor(input.correctCount))
              : Math.floor(input.correctCount)
            : null;

        const scoreText = buildAssignmentScoreText({
          correctCount: cleanCorrect,
          totalCount: cleanTotal,
          manualScoreText: input.manualScoreText
        });
        const cleanErrorTags = Array.isArray(input.errorTags)
          ? Array.from(new Set(input.errorTags.map((t) => t.trim()).filter(Boolean))).slice(0, 8)
          : undefined;
        const cleanPhotoNote = input.photoNote?.trim().slice(0, 240) || undefined;
        const cleanReflection = input.selfReflection?.trim().slice(0, 320) || undefined;

        let linkedSessionId = prevCompletion?.linkedSessionId ?? null;

        // Idempotent motivation wiring: ONLY for external_book when no linkedSessionId exists yet
        if (existing.sourceType === 'external_book' && !linkedSessionId) {
          const deterministicId = buildExternalAssignmentSessionId(existing.id);
          const alreadyExistsInDb = existingSessions.some((s) => s.id === deterministicId);
          linkedSessionId = deterministicId;

          if (!alreadyExistsInDb) {
            const beforeEval = evaluateWeeklyIeltsProgress(existingSessions, {
              now: nowMs,
              rolloverHour
            });
            const beforeRealTest = evaluateWeeklyRealTestProgress(existingSessions, {
              now: nowMs,
              rolloverHour,
              examDate: baseSettings.examDate,
              manualTarget: baseSettings.weeklyRealTestTarget
            });

            const session = buildPracticeSessionLog(
              {
                id: deterministicId,
                skill: mapAssignmentSkillToPracticeSkill(existing.skill),
                totalItems: cleanTotal ?? 0,
                correctItems: cleanCorrect ?? 0,
                durationSec: Math.max(60, existing.targetMinutes * 60),
                plannedMinutes: existing.targetMinutes,
                isExternalProof: true
              },
              { now: nowMs, rolloverHour }
            );
            await this.db.practiceSessions.put(session);

            allSessions = [...existingSessions.filter((s) => s.id !== session.id), session].sort(
              (a, b) => a.completedAt - b.completedAt
            );

            const afterEval = evaluateWeeklyIeltsProgress(allSessions, {
              now: nowMs,
              rolloverHour
            });
            const afterRealTest = evaluateWeeklyRealTestProgress(allSessions, {
              now: nowMs,
              rolloverHour,
              examDate: baseSettings.examDate,
              manualTarget: baseSettings.weeklyRealTestTarget
            });

            let comboResult = { awarded: false, forgedShield: false };
            const combo = applyIeltsComboShieldBonus(
              baseStats,
              session.studyDate,
              new Date(nowMs),
              rolloverHour
            );
            if (combo.awarded) {
              updatedStats = combo.stats;
              comboResult = { awarded: true, forgedShield: combo.forgedShield };
              await this.db.meta.put({
                key: 'profile',
                stats: updatedStats,
                settings: baseSettings,
                updatedAt: nowMs
              });
            }

            // ONLY sync practiceSessions (+ profile if combo shield awarded). NEVER sync localPhotoProofs!
            await markDirty(this.db, {
              practiceSessionIds: [session.id],
              profileDirty: comboResult.awarded
            });

            rewardDelta = computeSessionRewardDelta(beforeEval, afterEval, session, comboResult, {
              before: beforeRealTest,
              after: afterRealTest
            });
          }
        }

        const completion: AssignmentCompletion = {
          completedAt,
          completedStudyDate: studyDate,
          completedWeekKey: weekKey,
          ...(scoreText ? { scoreText } : {}),
          ...(cleanCorrect !== null ? { correctCount: cleanCorrect } : {}),
          ...(cleanTotal !== null ? { totalCount: cleanTotal } : {}),
          ...(cleanErrorTags && cleanErrorTags.length > 0 ? { errorTags: cleanErrorTags } : {}),
          ...(mergedPhotoIds.length > 0 ? { photoProofIds: mergedPhotoIds } : {}),
          ...(cleanPhotoNote ? { photoNote: cleanPhotoNote } : {}),
          ...(cleanReflection ? { selfReflection: cleanReflection } : {}),
          ...(linkedSessionId ? { linkedSessionId } : {})
        };

        updatedAssignment = {
          ...existing,
          status: 'completed',
          completion,
          updatedAt: nowMs
        };

        await this.db.studyAssignments.put(updatedAssignment);
      }
    );

    const photoProofSummary = await computePhotoProofSummary(this.db);
    return {
      assignment: updatedAssignment,
      rewardDelta,
      stats: updatedStats,
      sessions: allSessions,
      photoProofSummary
    };
  }

  async reopenStudyAssignment(
    id: string,
    nowMs: number = Date.now()
  ): Promise<StudyAssignment | null> {
    const existing = await this.db.studyAssignments.get(id);
    if (!existing || existing.isDeleted) return null;
    // Preserve completion.linkedSessionId so re-submitting later stays strictly idempotent
    const updated: StudyAssignment = {
      ...existing,
      status: 'pending',
      updatedAt: nowMs
    };
    await this.db.studyAssignments.put(updated);
    return updated;
  }

  async deleteStudyAssignment(
    id: string,
    nowMs: number = Date.now()
  ): Promise<LocalPhotoProofSummary> {
    await this.db.transaction(
      'rw',
      [this.db.studyAssignments, this.db.localPhotoProofs],
      async () => {
        const existing = await this.db.studyAssignments.get(id);
        if (existing) {
          await this.db.studyAssignments.put({
            ...existing,
            isDeleted: true,
            updatedAt: nowMs
          });
        }
        const photoKeys = await this.db.localPhotoProofs
          .where('assignmentId')
          .equals(id)
          .primaryKeys();
        if (photoKeys.length > 0) {
          await this.db.localPhotoProofs.bulkDelete(photoKeys as string[]);
        }
      }
    );
    return computePhotoProofSummary(this.db);
  }

  async getPhotoProofsForAssignment(assignmentId: string): Promise<LocalPhotoProofRecord[]> {
    const rows = await this.db.localPhotoProofs
      .where('assignmentId')
      .equals(assignmentId)
      .toArray();
    return rows.sort((a, b) => a.createdAt - b.createdAt);
  }

  async deletePhotoProof(
    photoId: string,
    nowMs: number = Date.now()
  ): Promise<{ photoProofSummary: LocalPhotoProofSummary; assignment: StudyAssignment | null }> {
    let updatedAssignment: StudyAssignment | null = null;
    await this.db.transaction(
      'rw',
      [this.db.localPhotoProofs, this.db.studyAssignments],
      async () => {
        const photo = await this.db.localPhotoProofs.get(photoId);
        if (!photo) return;
        await this.db.localPhotoProofs.delete(photoId);
        const assignment = await this.db.studyAssignments.get(photo.assignmentId);
        if (assignment?.completion?.photoProofIds) {
          const nextIds = assignment.completion.photoProofIds.filter((pid) => pid !== photoId);
          updatedAssignment = {
            ...assignment,
            completion: {
              ...assignment.completion,
              photoProofIds: nextIds.length > 0 ? nextIds : undefined
            },
            updatedAt: nowMs
          };
          await this.db.studyAssignments.put(updatedAssignment);
        }
      }
    );
    const photoProofSummary = await computePhotoProofSummary(this.db);
    return { photoProofSummary, assignment: updatedAssignment };
  }

  async pruneOldPhotoProofs(
    olderThanDays: number = 30,
    nowMs: number = Date.now()
  ): Promise<{
    deletedCount: number;
    freedBytes: number;
    photoProofSummary: LocalPhotoProofSummary;
    studyAssignments: StudyAssignment[];
  }> {
    const cutoffMs = nowMs - Math.max(0, olderThanDays) * 24 * 60 * 60 * 1000;
    let deletedCount = 0;
    let freedBytes = 0;

    await this.db.transaction(
      'rw',
      [this.db.localPhotoProofs, this.db.studyAssignments],
      async () => {
        const oldPhotos = await this.db.localPhotoProofs
          .where('createdAt')
          .below(cutoffMs)
          .toArray();
        if (oldPhotos.length === 0) return;

        const removedByAssignment = new Map<string, Set<string>>();
        for (const p of oldPhotos) {
          freedBytes += (p.sizeBytes || p.blob?.size || 0) + (p.thumbnailBlob?.size ?? 0);
          let set = removedByAssignment.get(p.assignmentId);
          if (!set) {
            set = new Set();
            removedByAssignment.set(p.assignmentId, set);
          }
          set.add(p.id);
        }

        await this.db.localPhotoProofs.bulkDelete(oldPhotos.map((p) => p.id));
        deletedCount = oldPhotos.length;

        for (const [assignmentId, removedSet] of removedByAssignment.entries()) {
          const assignment = await this.db.studyAssignments.get(assignmentId);
          if (!assignment?.completion?.photoProofIds) continue;
          const nextIds = assignment.completion.photoProofIds.filter((pid) => !removedSet.has(pid));
          await this.db.studyAssignments.put({
            ...assignment,
            completion: {
              ...assignment.completion,
              photoProofIds: nextIds.length > 0 ? nextIds : undefined
            },
            updatedAt: nowMs
          });
        }
      }
    );

    const [photoProofSummary, studyAssignments] = await Promise.all([
      computePhotoProofSummary(this.db),
      this.getStudyAssignments()
    ]);

    return { deletedCount, freedBytes, photoProofSummary, studyAssignments };
  }

  async recordPracticeSession(
    input: PracticeSessionInput,
    nowMs: number = Date.now()
  ): Promise<{
    session: PracticeSessionLog;
    stats: UserStats;
    rewardDelta: PracticeSessionRewardDelta;
    sessions: PracticeSessionLog[];
  }> {
    let session!: PracticeSessionLog;
    let updatedStats!: UserStats;
    let rewardDelta!: PracticeSessionRewardDelta;
    let allSessions: PracticeSessionLog[] = [];

    await this.db.transaction('rw', [this.db.practiceSessions, this.db.meta], async () => {
      const [profileRaw, existingSessions] = await Promise.all([
        this.db.meta.get('profile'),
        this.db.practiceSessions.toArray()
      ]);
      const profile = profileRaw as UserProfileRecord | undefined;
      const baseSettings = profile?.settings || { ...DEFAULT_SETTINGS };
      const rolloverHour = baseSettings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
      const baseStats = profile?.stats || createDefaultStats(new Date(nowMs), rolloverHour);

      const beforeEval = evaluateWeeklyIeltsProgress(existingSessions, {
        now: nowMs,
        rolloverHour
      });
      const beforeRealTest = evaluateWeeklyRealTestProgress(existingSessions, {
        now: nowMs,
        rolloverHour,
        examDate: baseSettings.examDate,
        manualTarget: baseSettings.weeklyRealTestTarget
      });

      session = buildPracticeSessionLog(input, { now: nowMs, rolloverHour });
      await this.db.practiceSessions.put(session);

      allSessions = [...existingSessions.filter((s) => s.id !== session.id), session].sort(
        (a, b) => a.completedAt - b.completedAt
      );

      const afterEval = evaluateWeeklyIeltsProgress(allSessions, {
        now: nowMs,
        rolloverHour
      });
      const afterRealTest = evaluateWeeklyRealTestProgress(allSessions, {
        now: nowMs,
        rolloverHour,
        examDate: baseSettings.examDate,
        manualTarget: baseSettings.weeklyRealTestTarget
      });

      let comboResult = { awarded: false, forgedShield: false };
      updatedStats = baseStats;

      if (session.qualified || isRealTestSession(session)) {
        const combo = applyIeltsComboShieldBonus(
          baseStats,
          session.studyDate,
          new Date(nowMs),
          rolloverHour
        );
        if (combo.awarded) {
          updatedStats = combo.stats;
          comboResult = { awarded: true, forgedShield: combo.forgedShield };
          await this.db.meta.put({
            key: 'profile',
            stats: updatedStats,
            settings: baseSettings,
            updatedAt: nowMs
          });
        }
      }

      await markDirty(this.db, {
        practiceSessionIds: [session.id],
        profileDirty: comboResult.awarded
      });

      rewardDelta = computeSessionRewardDelta(beforeEval, afterEval, session, comboResult, {
        before: beforeRealTest,
        after: afterRealTest
      });
    });

    return { session, stats: updatedStats, rewardDelta, sessions: allSessions };
  }

  async recordReview(
    card: EffectiveCard,
    rating: Rating,
    nowMs: number = Date.now(),
    currentCards?: EffectiveCard[],
    meta?: ReviewAttemptMeta
  ): Promise<{
    progress: CardProgress;
    stats: UserStats;
    reviewLog: ReviewLog;
    becameLeech: boolean;
    milestone: StreakMilestone;
    undoSnapshot: ReviewUndoSnapshot;
  }> {
    const profileBefore = (await this.db.meta.get('profile')) as UserProfileRecord | undefined;
    const baseSettings = profileBefore?.settings || { ...DEFAULT_SETTINGS };
    const rolloverHour = baseSettings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;

    const scheduled = scheduleCardFSRS(card, rating, {
      applyRandom: true,
      now: nowMs,
      rolloverHour,
      maxIntervalDays: baseSettings.maxIntervalDays,
      desiredRetention: baseSettings.desiredRetention,
      leechThreshold: baseSettings.leechThreshold
    });

    const wasNew = card.isNew || card.state === 'new';
    const tomorrowStartMs = getStudyDayStartMs(new Date(nowMs), rolloverHour, 1);
    const wasExistingDueCard = !wasNew && !card.isSuspended && card.nextReview < tomorrowStartMs;
    const deckId = inferDeck(card);
    const previousProgress = (await this.db.cardProgress.get(card.id)) ?? null;

    const progress: CardProgress = {
      cardId: card.id,
      repetitions: scheduled.repetitions,
      interval: scheduled.interval,
      easeFactor: scheduled.easeFactor,
      nextReview: scheduled.nextReview,
      isNew: false,
      lastReviewed: nowMs,
      updatedAt: nowMs,
      state: scheduled.state,
      stepIndex: scheduled.stepIndex,
      lapses: scheduled.lapses,
      stability: scheduled.stability,
      difficulty: scheduled.difficulty,
      isSuspended: card.isSuspended,
      buriedUntil: null,
      resetAt: card.resetAt ?? null
    };

    const reviewLog: ReviewLog = {
      id: `rl_${nowMs}_${Math.random().toString(36).slice(2, 8)}`,
      cardId: card.id,
      rating,
      intervalAfter: scheduled.interval,
      easeAfter: scheduled.easeFactor,
      reviewedAt: nowMs,
      ...(meta?.mode ? { mode: meta.mode } : {}),
      ...(typeof meta?.spellingCorrect === 'boolean'
        ? { spellingCorrect: meta.spellingCorrect }
        : {})
    };

    let updatedStats!: UserStats;
    let previousStats!: UserStats;
    let milestone: StreakMilestone = 'none';

    await this.db.transaction(
      'rw',
      [
        this.db.cardProgress,
        this.db.userCustomCards,
        this.db.reviewLogs,
        this.db.practiceSessions,
        this.db.meta
      ],
      async () => {
        const profile = (await this.db.meta.get('profile')) as UserProfileRecord | undefined;
        previousStats = profile?.stats
          ? JSON.parse(JSON.stringify(profile.stats))
          : createDefaultStats(new Date(nowMs), rolloverHour);
        const baseStats = profile?.stats || createDefaultStats(new Date(nowMs), rolloverHour);

        let cardsAfterAction: EffectiveCard[];
        if (currentCards) {
          let found = false;
          cardsAfterAction = currentCards.map((c) => {
            if (c.id !== card.id) return c;
            found = true;
            return {
              ...c,
              repetitions: progress.repetitions,
              interval: progress.interval,
              easeFactor: progress.easeFactor,
              nextReview: progress.nextReview,
              isNew: false,
              lastReviewed: progress.lastReviewed,
              state: progress.state ?? c.state,
              stepIndex: progress.stepIndex ?? 0,
              lapses: progress.lapses ?? c.lapses,
              stability: progress.stability ?? null,
              difficulty: progress.difficulty ?? null,
              isSuspended: Boolean(progress.isSuspended),
              buriedUntil: null,
              resetAt: progress.resetAt ?? null,
              progressUpdatedAt: nowMs
            };
          });
          if (!found) {
            cardsAfterAction.push({
              ...card,
              repetitions: progress.repetitions,
              interval: progress.interval,
              easeFactor: progress.easeFactor,
              nextReview: progress.nextReview,
              isNew: false,
              lastReviewed: progress.lastReviewed,
              state: progress.state ?? card.state,
              stepIndex: progress.stepIndex ?? 0,
              lapses: progress.lapses ?? card.lapses,
              stability: progress.stability ?? null,
              difficulty: progress.difficulty ?? null,
              isSuspended: Boolean(progress.isSuspended),
              buriedUntil: null,
              resetAt: progress.resetAt ?? null,
              progressUpdatedAt: nowMs
            });
          }
        } else {
          const [allProgress, allCustom] = await Promise.all([
            this.db.cardProgress.toArray(),
            this.db.userCustomCards.toArray()
          ]);
          const replaced = allProgress.some((p) => p.cardId === progress.cardId)
            ? allProgress.map((p) => (p.cardId === progress.cardId ? progress : p))
            : [...allProgress, progress];
          cardsAfterAction = composeEffectiveCards(this.catalog, replaced, allCustom);
        }

        const applied = applyStudyActionToStreak(baseStats, {
          rating,
          wasExistingDueCard,
          isPractice: false,
          cardsAfterAction,
          now: new Date(nowMs),
          rolloverHour
        });
        updatedStats = applied.stats;
        milestone = applied.milestone;

        // 2-way Combo Shield Bonus: if learner already finished a qualified IELTS session today,
        // completing today's Vocab Daily Streak also awards +1 shield forge day.
        if (milestone === 'earned_daily' || milestone === 'rescued_debt') {
          const todayLocal = getStudyDateStr(new Date(nowMs), rolloverHour);
          const todaySessions = await this.db.practiceSessions
            .where('studyDate')
            .equals(todayLocal)
            .toArray();
          if (todaySessions.some((s) => s.qualified)) {
            const combo = applyIeltsComboShieldBonus(
              updatedStats,
              todayLocal,
              new Date(nowMs),
              rolloverHour
            );
            if (combo.awarded) {
              updatedStats = combo.stats;
            }
          }
        }

        if (wasNew) {
          updatedStats.todayNewStudied += 1;
          updatedStats.todayNewByDeck = {
            ...(updatedStats.todayNewByDeck || {}),
            [deckId]: (updatedStats.todayNewByDeck?.[deckId] || 0) + 1
          };
        } else if (card.state === 'review') {
          updatedStats.todayReviewedByDeck = {
            ...(updatedStats.todayReviewedByDeck || {}),
            [deckId]: (updatedStats.todayReviewedByDeck?.[deckId] || 0) + 1
          };
        }

        await this.db.cardProgress.put(progress);
        await this.db.reviewLogs.put(reviewLog);
        await this.db.meta.put({
          key: 'profile',
          stats: updatedStats,
          settings: baseSettings,
          updatedAt: nowMs
        });
        await markDirty(this.db, {
          progressIds: [card.id],
          reviewLogIds: [reviewLog.id],
          profileDirty: true
        });
      }
    );

    return {
      progress,
      stats: updatedStats,
      reviewLog,
      becameLeech: scheduled.becameLeech,
      milestone,
      undoSnapshot: {
        cardId: card.id,
        previousProgress,
        previousStats,
        reviewLogId: reviewLog.id,
        wasNew
      }
    };
  }

  async undoReview(snapshot: ReviewUndoSnapshot, nowMs: number = Date.now()): Promise<void> {
    await this.db.transaction('rw', [this.db.cardProgress, this.db.reviewLogs, this.db.meta], async () => {
      if (snapshot.previousProgress) {
        await this.db.cardProgress.put({
          ...snapshot.previousProgress,
          updatedAt: nowMs
        });
      } else {
        await this.db.cardProgress.put({
          cardId: snapshot.cardId,
          repetitions: 0,
          interval: 0,
          easeFactor: 2.5,
          nextReview: nowMs,
          isNew: true,
          lastReviewed: null,
          updatedAt: nowMs,
          state: 'new',
          stepIndex: 0,
          lapses: 0,
          stability: null,
          difficulty: null,
          isSuspended: false,
          buriedUntil: null,
          resetAt: nowMs
        });
      }

      await this.db.reviewLogs.delete(snapshot.reviewLogId);

      const profile = (await this.db.meta.get('profile')) as UserProfileRecord | undefined;
      await this.db.meta.put({
        key: 'profile',
        stats: snapshot.previousStats,
        settings: profile?.settings || { ...DEFAULT_SETTINGS },
        updatedAt: nowMs
      });

      await markDirty(this.db, {
        progressIds: [snapshot.cardId],
        profileDirty: true
      });
    });
  }

  async buryCard(card: EffectiveCard, rolloverHour: number = DEFAULT_DAY_ROLLOVER_HOUR, nowMs: number = Date.now()): Promise<CardProgress> {
    const todayStudyDate = getStudyDateStr(new Date(nowMs), rolloverHour);
    const existing = await this.db.cardProgress.get(card.id);
    const progress: CardProgress = {
      ...(existing || {
        cardId: card.id,
        repetitions: card.repetitions,
        interval: card.interval,
        easeFactor: card.easeFactor,
        nextReview: card.nextReview,
        isNew: card.isNew,
        lastReviewed: card.lastReviewed,
        state: card.state,
        stepIndex: card.stepIndex,
        lapses: card.lapses,
        stability: card.stability,
        difficulty: card.difficulty,
        isSuspended: card.isSuspended,
        resetAt: card.resetAt
      }),
      cardId: card.id,
      buriedUntil: todayStudyDate,
      updatedAt: nowMs
    };

    await this.db.transaction('rw', [this.db.cardProgress, this.db.meta], async () => {
      await this.db.cardProgress.put(progress);
      await markDirty(this.db, { progressIds: [card.id] });
    });

    return progress;
  }

  async setCardSuspended(card: EffectiveCard, isSuspended: boolean, nowMs: number = Date.now()): Promise<CardProgress> {
    const existing = await this.db.cardProgress.get(card.id);
    const progress: CardProgress = {
      ...(existing || {
        cardId: card.id,
        repetitions: card.repetitions,
        interval: card.interval,
        easeFactor: card.easeFactor,
        nextReview: card.nextReview,
        isNew: card.isNew,
        lastReviewed: card.lastReviewed,
        state: card.state,
        stepIndex: card.stepIndex,
        lapses: card.lapses,
        stability: card.stability,
        difficulty: card.difficulty,
        buriedUntil: card.buriedUntil,
        resetAt: card.resetAt
      }),
      cardId: card.id,
      isSuspended,
      updatedAt: nowMs
    };

    await this.db.transaction('rw', [this.db.cardProgress, this.db.meta], async () => {
      await this.db.cardProgress.put(progress);
      await markDirty(this.db, { progressIds: [card.id] });
    });

    return progress;
  }

  async saveWord(input: {
    id?: string;
    word: string;
    pos: string;
    ipa: string;
    tag: string;
    meaning: string;
    exampleEn: string;
    exampleVi: string;
    note: string;
    deck?: DeckId;
    collocations?: string[];
    synonyms?: string[];
    wordFamily?: string[];
    bandTarget?: IeltsBandTarget | null;
    personalSentence?: string | null;
  }): Promise<UserCustomCard> {
    const nowMs = Date.now();
    const cleanTag = String(input.tag || 'general').trim().replace(/^#/, '');
    const cleanWord = String(input.word || '').trim();

    const isExistingCatalog = Boolean(input.id && this.catalog.byId.has(input.id));
    const existingCustom = input.id ? await this.db.userCustomCards.get(input.id) : undefined;
    const cardId = input.id || createCustomCardId(cleanWord);
    const catalogCard = isExistingCatalog ? this.catalog.byId.get(cardId) : undefined;
    const cleanLexical = sanitizeLexicalEnrichment({
      collocations: input.collocations !== undefined ? input.collocations : existingCustom?.collocations,
      synonyms: input.synonyms !== undefined ? input.synonyms : existingCustom?.synonyms,
      wordFamily: input.wordFamily !== undefined ? input.wordFamily : existingCustom?.wordFamily,
      bandTarget: input.bandTarget !== undefined ? input.bandTarget : existingCustom?.bandTarget,
      personalSentence:
        input.personalSentence !== undefined
          ? input.personalSentence
          : existingCustom?.personalSentence
    });

    const record: UserCustomCard = {
      cardId,
      deck: input.deck || catalogCard?.deck || existingCustom?.deck || inferDeck({ tag: cleanTag }),
      word: cleanWord,
      pos: String(input.pos || 'noun').trim(),
      ipa: String(input.ipa || '').trim(),
      meaning: String(input.meaning || '').trim(),
      exampleEn: String(input.exampleEn || '').trim(),
      exampleVi: String(input.exampleVi || '').trim(),
      note: String(input.note || '').trim(),
      tag: cleanTag,
      ...cleanLexical,
      isOverride: isExistingCatalog,
      isDeleted: false,
      createdAt: existingCustom?.createdAt ?? catalogCard?.defaultOrder ?? nowMs,
      updatedAt: nowMs
    };

    await this.db.transaction('rw', [this.db.userCustomCards, this.db.meta], async () => {
      await this.db.userCustomCards.put(record);
      await markDirty(this.db, { customCardIds: [record.cardId] });
    });

    return record;
  }

  async savePersonalSentence(card: EffectiveCard, sentence: string): Promise<UserCustomCard> {
    const nowMs = Date.now();
    const existingCustom = await this.db.userCustomCards.get(card.id);
    const cleanSentence = sanitizePersonalSentence(sentence);
    const cleanLexical = sanitizeLexicalEnrichment({
      collocations:
        existingCustom?.collocations !== undefined ? existingCustom.collocations : card.collocations,
      synonyms: existingCustom?.synonyms !== undefined ? existingCustom.synonyms : card.synonyms,
      wordFamily:
        existingCustom?.wordFamily !== undefined ? existingCustom.wordFamily : card.wordFamily,
      bandTarget:
        existingCustom?.bandTarget !== undefined ? existingCustom.bandTarget : card.bandTarget,
      personalSentence: cleanSentence ?? null
    });

    const record: UserCustomCard = {
      cardId: card.id,
      deck: existingCustom?.deck ?? card.deck,
      word: existingCustom?.word ?? card.word,
      pos: existingCustom?.pos ?? card.pos,
      ipa: existingCustom?.ipa ?? card.ipa,
      meaning: existingCustom?.meaning ?? card.meaning,
      exampleEn: existingCustom?.exampleEn ?? card.exampleEn,
      exampleVi: existingCustom?.exampleVi ?? card.exampleVi,
      note: existingCustom?.note ?? card.note,
      tag: existingCustom?.tag ?? card.tag,
      ...cleanLexical,
      personalSentence: cleanSentence ?? null,
      isOverride: Boolean(card.isCatalog || this.catalog.byId.has(card.id)),
      isDeleted: false,
      createdAt: existingCustom?.createdAt ?? card.createdAt,
      updatedAt: nowMs
    };

    await this.db.transaction('rw', [this.db.userCustomCards, this.db.meta], async () => {
      await this.db.userCustomCards.put(record);
      await markDirty(this.db, { customCardIds: [record.cardId] });
    });

    return record;
  }

  async resetCardProgress(cardId: string, nowMs: number = Date.now()): Promise<CardProgress> {
    const progress: CardProgress = {
      cardId,
      repetitions: 0,
      interval: 0,
      easeFactor: 2.5,
      nextReview: nowMs,
      isNew: true,
      lastReviewed: null,
      updatedAt: nowMs,
      state: 'new',
      stepIndex: 0,
      lapses: 0,
      stability: null,
      difficulty: null,
      isSuspended: false,
      buriedUntil: null,
      resetAt: nowMs
    };

    await this.db.transaction('rw', [this.db.cardProgress, this.db.meta], async () => {
      await this.db.cardProgress.put(progress);
      await markDirty(this.db, { progressIds: [cardId] });
    });

    return progress;
  }

  async deleteCard(card: EffectiveCard): Promise<void> {
    const nowMs = Date.now();
    const existingCustom = await this.db.userCustomCards.get(card.id);
    const preservedLexical = existingCustom ? sanitizeLexicalEnrichment(existingCustom) : {};
    const softDeleted: UserCustomCard = {
      cardId: card.id,
      deck: card.deck,
      word: card.word,
      pos: card.pos,
      ipa: card.ipa,
      meaning: card.meaning,
      exampleEn: card.exampleEn,
      exampleVi: card.exampleVi,
      note: card.note,
      tag: card.tag,
      ...preservedLexical,
      isOverride: card.isCatalog,
      isDeleted: true,
      createdAt: card.createdAt,
      updatedAt: nowMs
    };

    await this.db.transaction('rw', [this.db.userCustomCards, this.db.meta], async () => {
      await this.db.userCustomCards.put(softDeleted);
      await markDirty(this.db, { customCardIds: [card.id] });
    });
  }

  async bulkAddCards(
    entries: Array<{
      word: string;
      pos?: string;
      ipa?: string;
      meaning: string;
      exampleEn?: string;
      exampleVi?: string;
      tag: string;
      deck?: DeckId;
      collocations?: string[];
      synonyms?: string[];
      wordFamily?: string[];
      bandTarget?: IeltsBandTarget | null;
    }>
  ): Promise<number> {
    if (entries.length === 0) return 0;
    const nowMs = Date.now();
    const records: UserCustomCard[] = entries.map((e, idx) => {
      const cleanTag = String(e.tag || 'general').trim().replace(/^#/, '');
      const lexical = sanitizeLexicalEnrichment({
        collocations: e.collocations,
        synonyms: e.synonyms,
        wordFamily: e.wordFamily,
        bandTarget: e.bandTarget
      });
      return {
        cardId: createCustomCardId(e.word) + `_${idx}`,
        deck: e.deck || inferDeck({ tag: cleanTag }),
        word: String(e.word || '').trim(),
        pos: String(e.pos || 'noun').trim(),
        ipa: String(e.ipa || '').trim(),
        meaning: String(e.meaning || '').trim(),
        exampleEn: String(e.exampleEn || '').trim(),
        exampleVi: String(e.exampleVi || '').trim(),
        note: '',
        tag: cleanTag,
        ...lexical,
        isOverride: false,
        isDeleted: false,
        createdAt: nowMs + idx,
        updatedAt: nowMs
      };
    });

    await this.db.transaction('rw', [this.db.userCustomCards, this.db.meta], async () => {
      await this.db.userCustomCards.bulkPut(records);
      await markDirty(this.db, { customCardIds: records.map((r) => r.cardId) });
    });

    return records.length;
  }

  async restoreDeletedCatalogDeck(deck: DeckId): Promise<number> {
    const deletedOverrides = await this.db.userCustomCards
      .filter(
        (c) =>
          c.deck === deck &&
          c.isOverride &&
          c.isDeleted &&
          this.catalog.byId.has(c.cardId) &&
          !isUntouchedLegacyPlaceholderCard(c)
      )
      .toArray();
    if (deletedOverrides.length === 0) return 0;

    const nowMs = Date.now();
    const restored = deletedOverrides.map((c) => ({
      ...c,
      isDeleted: false,
      updatedAt: nowMs
    }));

    await this.db.transaction('rw', [this.db.userCustomCards, this.db.meta], async () => {
      await this.db.userCustomCards.bulkPut(restored);
      await markDirty(this.db, { customCardIds: restored.map((r) => r.cardId) });
    });

    return restored.length;
  }

  async saveCustomDeck(input: {
    id?: string;
    name: string;
    icon?: string;
    color?: CustomDeckColor;
    description?: string;
    dailyNewLimit?: number;
    dailyReviewLimit?: number;
  }): Promise<CustomDeck> {
    const nowMs = Date.now();
    const cleanName = String(input.name || '').trim().slice(0, 60);
    if (!cleanName) {
      throw new Error('Tên bộ từ không được để trống.');
    }

    const existing = input.id ? await this.db.customDecks.get(input.id) : undefined;
    const id = existing?.id || (input.id && isCustomDeckId(input.id) ? input.id : createCustomDeckId(cleanName, nowMs));
    const record: CustomDeck = {
      id,
      name: cleanName,
      icon: String(input.icon || existing?.icon || '📚').trim().slice(0, 8) || '📚',
      color: normalizeCustomDeckColor(input.color ?? existing?.color),
      description: String(input.description ?? existing?.description ?? '').trim().slice(0, 200),
      dailyNewLimit: Math.min(200, Math.max(0, Math.round(Number(input.dailyNewLimit ?? existing?.dailyNewLimit ?? 15)))),
      dailyReviewLimit: Math.min(9999, Math.max(0, Math.round(Number(input.dailyReviewLimit ?? existing?.dailyReviewLimit ?? 100)))),
      isDeleted: false,
      createdAt: existing?.createdAt ?? nowMs,
      updatedAt: nowMs
    };

    await this.db.transaction('rw', [this.db.customDecks, this.db.meta], async () => {
      await this.db.customDecks.put(record);
      await markDirty(this.db, { customDeckIds: [record.id] });
    });

    return record;
  }

  async deleteCustomDeck(
    deckId: string,
    options?: { cardAction?: 'delete_cards' | 'move_to_oxford' }
  ): Promise<{ affectedCards: number }> {
    const existing = await this.db.customDecks.get(deckId);
    if (!existing) return { affectedCards: 0 };

    const cardAction = options?.cardAction ?? 'delete_cards';
    const nowMs = Date.now();
    let affectedCards = 0;

    await this.db.transaction(
      'rw',
      [this.db.customDecks, this.db.userCustomCards, this.db.meta],
      async () => {
        await this.db.customDecks.put({
          ...existing,
          isDeleted: true,
          updatedAt: nowMs
        });

        const deckCards = await this.db.userCustomCards
          .filter((c) => c.deck === deckId && !c.isDeleted && !c.isOverride)
          .toArray();

        const updatedCards: UserCustomCard[] = deckCards.map((c) =>
          cardAction === 'move_to_oxford'
            ? { ...c, deck: 'oxford3000', updatedAt: nowMs }
            : { ...c, isDeleted: true, updatedAt: nowMs }
        );

        affectedCards = updatedCards.length;
        if (updatedCards.length > 0) {
          await this.db.userCustomCards.bulkPut(updatedCards);
        }

        const profile = (await this.db.meta.get('profile')) as UserProfileRecord | undefined;
        let profileDirty = false;
        if (profile && profile.settings.defaultDeck === deckId) {
          await this.db.meta.put({
            ...profile,
            settings: { ...profile.settings, defaultDeck: 'ielts4to6' },
            updatedAt: nowMs
          });
          profileDirty = true;
        }

        await markDirty(this.db, {
          customDeckIds: [deckId],
          customCardIds: updatedCards.map((c) => c.cardId),
          profileDirty
        });
      }
    );

    return { affectedCards };
  }

  async saveSettings(settings: UserSettings): Promise<UserSettings> {
    const nowMs = Date.now();
    await this.db.transaction('rw', [this.db.meta], async () => {
      const profile = (await this.db.meta.get('profile')) as UserProfileRecord | undefined;
      await this.db.meta.put({
        key: 'profile',
        stats: profile?.stats || createDefaultStats(new Date(nowMs)),
        settings,
        updatedAt: nowMs
      });
      await markDirty(this.db, { profileDirty: true });
    });
    return settings;
  }

  async exportAll(): Promise<{
    stats: UserStats;
    settings: UserSettings;
    progress: CardProgress[];
    customCards: UserCustomCard[];
    customDecks: CustomDeck[];
    reviewLogs: ReviewLog[];
    practiceSessions: PracticeSessionLog[];
    studyAssignments: StudyAssignment[];
  }> {
    const [
      profileRaw,
      progress,
      customCards,
      customDecks,
      reviewLogs,
      practiceSessions,
      studyAssignments
    ] = await Promise.all([
      this.db.meta.get('profile'),
      this.db.cardProgress.toArray(),
      this.db.userCustomCards.toArray(),
      this.db.customDecks.toArray(),
      this.db.reviewLogs.toArray(),
      this.db.practiceSessions.toArray(),
      this.db.studyAssignments.toArray()
    ]);
    const profile = (profileRaw as UserProfileRecord | undefined) || {
      key: 'profile' as const,
      stats: createDefaultStats(),
      settings: { ...DEFAULT_SETTINGS },
      updatedAt: Date.now()
    };
    return {
      stats: profile.stats,
      settings: profile.settings,
      progress,
      customCards,
      customDecks,
      reviewLogs,
      practiceSessions: practiceSessions.sort((a, b) => a.completedAt - b.completedAt),
      // Note: localPhotoProofs blobs are strictly local-only and intentionally excluded from backups
      studyAssignments: studyAssignments.sort((a, b) => a.createdAt - b.createdAt)
    };
  }

  async applyImportedBackup(backup: ParsedBackup, mode: 'merge' | 'overwrite'): Promise<{ addedCustom: number; mergedProgress: number }> {
    const nowMs = Date.now();
    let addedCustom = 0;
    let mergedProgress = 0;

    await this.db.transaction(
      'rw',
      [
        this.db.cardProgress,
        this.db.userCustomCards,
        this.db.customDecks,
        this.db.reviewLogs,
        this.db.practiceSessions,
        this.db.studyAssignments,
        this.db.meta
      ],
      async () => {
        const incomingSessions = Array.isArray(backup.practiceSessions)
          ? backup.practiceSessions
          : [];
        const incomingAssignments = Array.isArray(backup.studyAssignments)
          ? backup.studyAssignments
          : [];
        if (mode === 'overwrite') {
          await this.db.cardProgress.clear();
          await this.db.userCustomCards.clear();
          await this.db.customDecks.clear();
          await this.db.reviewLogs.clear();
          await this.db.practiceSessions.clear();
          if (incomingAssignments.length > 0 || backup.studyAssignments !== undefined) {
            await this.db.studyAssignments.clear();
          }

          if (backup.progress.length > 0) await this.db.cardProgress.bulkPut(backup.progress);
          if (backup.customCards.length > 0) await this.db.userCustomCards.bulkPut(backup.customCards);
          if (backup.customDecks.length > 0) await this.db.customDecks.bulkPut(backup.customDecks);
          if (backup.reviewLogs.length > 0) await this.db.reviewLogs.bulkPut(backup.reviewLogs);
          if (incomingSessions.length > 0) await this.db.practiceSessions.bulkPut(incomingSessions);
          if (incomingAssignments.length > 0) {
            await this.db.studyAssignments.bulkPut(incomingAssignments);
          }

          await this.db.meta.put({
            key: 'profile',
            stats: backup.stats,
            settings: backup.settings,
            updatedAt: nowMs
          });

          mergedProgress = backup.progress.length;
          addedCustom = backup.customCards.filter((c) => !c.isDeleted).length;

          await markDirty(this.db, {
            progressIds: backup.progress.map((p) => p.cardId),
            customCardIds: backup.customCards.map((c) => c.cardId),
            customDeckIds: backup.customDecks.map((d) => d.id),
            reviewLogIds: backup.reviewLogs.map((r) => r.id),
            practiceSessionIds: incomingSessions.map((s) => s.id),
            profileDirty: true
          });
          return;
        }

        // Merge mode: preserve existing data and merge safely
        const [existingProgress, existingCustom, existingDecks, profileRaw] = await Promise.all([
          this.db.cardProgress.toArray(),
          this.db.userCustomCards.toArray(),
          this.db.customDecks.toArray(),
          this.db.meta.get('profile')
        ]);

        const deckMap = new Map(existingDecks.map((d) => [d.id, d]));
        const changedDecks: CustomDeck[] = [];
        for (const incomingDeck of backup.customDecks) {
          const prev = deckMap.get(incomingDeck.id);
          if (!prev) {
            changedDecks.push(incomingDeck);
          } else {
            const winner = mergeCustomDeck(prev, incomingDeck);
            if (winner !== prev) changedDecks.push(winner);
          }
        }

        const progressMap = new Map(existingProgress.map((p) => [p.cardId, p]));
        const changedProgress: CardProgress[] = [];
        for (const incoming of backup.progress) {
          const prev = progressMap.get(incoming.cardId);
          if (!prev) {
            changedProgress.push(incoming);
            mergedProgress++;
          } else {
            const winner = mergeCardProgress(prev, incoming);
            if (winner !== prev) {
              changedProgress.push(winner);
              mergedProgress++;
            }
          }
        }

        const customMap = new Map(existingCustom.map((c) => [c.cardId, c]));
        const existingWords = new Set(
          this.catalog.allCards.map((c) => c.word.toLowerCase().trim())
        );
        const existingDeckWordKeys = new Set<string>();
        for (const c of existingCustom) {
          if (!c.isDeleted) {
            const wLow = c.word.toLowerCase().trim();
            existingWords.add(wLow);
            existingDeckWordKeys.add(`${c.deck}::${wLow}`);
          }
        }

        const changedCustom: UserCustomCard[] = [];
        for (const incoming of backup.customCards) {
          const wLow = incoming.word.toLowerCase().trim();
          if (incoming.isOverride) {
            const prev = customMap.get(incoming.cardId);
            if (!prev) {
              changedCustom.push(incoming);
            } else {
              const winner = mergeCustomCard(prev, incoming);
              if (winner !== prev) changedCustom.push(winner);
            }
          } else if (customMap.has(incoming.cardId)) {
            const prev = customMap.get(incoming.cardId)!;
            const winner = mergeCustomCard(prev, incoming);
            if (winner !== prev) changedCustom.push(winner);
          } else if (!incoming.isDeleted) {
            if (isCustomDeckId(incoming.deck)) {
              const deckWordKey = `${incoming.deck}::${wLow}`;
              if (!existingDeckWordKeys.has(deckWordKey)) {
                changedCustom.push(incoming);
                existingDeckWordKeys.add(deckWordKey);
                addedCustom++;
              }
            } else if (!existingWords.has(wLow)) {
              changedCustom.push(incoming);
              existingWords.add(wLow);
              addedCustom++;
            }
          }
        }

        if (changedDecks.length > 0) await this.db.customDecks.bulkPut(changedDecks);
        if (changedProgress.length > 0) await this.db.cardProgress.bulkPut(changedProgress);
        if (changedCustom.length > 0) await this.db.userCustomCards.bulkPut(changedCustom);
        if (backup.reviewLogs.length > 0) await this.db.reviewLogs.bulkPut(backup.reviewLogs);
        if (incomingSessions.length > 0) await this.db.practiceSessions.bulkPut(incomingSessions);

        if (incomingAssignments.length > 0) {
          const existingAssignments = await this.db.studyAssignments.toArray();
          const asgMap = new Map(existingAssignments.map((a) => [a.id, a]));
          const changedAssignments: StudyAssignment[] = [];
          for (const incoming of incomingAssignments) {
            const prev = asgMap.get(incoming.id);
            if (!prev || incoming.updatedAt > prev.updatedAt) {
              changedAssignments.push(incoming);
            }
          }
          if (changedAssignments.length > 0) {
            await this.db.studyAssignments.bulkPut(changedAssignments);
          }
        }

        const currentProfile = (profileRaw as UserProfileRecord | undefined) || {
          key: 'profile' as const,
          stats: createDefaultStats(new Date(nowMs)),
          settings: { ...DEFAULT_SETTINGS },
          updatedAt: nowMs
        };
        const mergedProfile = mergeUserProfile(
          { stats: currentProfile.stats, settings: currentProfile.settings, updatedAt: currentProfile.updatedAt },
          { stats: backup.stats, settings: backup.settings, updatedAt: nowMs }
        );
        await this.db.meta.put({
          key: 'profile',
          stats: mergedProfile.stats,
          settings: mergedProfile.settings,
          updatedAt: mergedProfile.updatedAt
        });

        await markDirty(this.db, {
          progressIds: changedProgress.map((p) => p.cardId),
          customCardIds: changedCustom.map((c) => c.cardId),
          customDeckIds: changedDecks.map((d) => d.id),
          reviewLogIds: backup.reviewLogs.map((r) => r.id),
          practiceSessionIds: incomingSessions.map((s) => s.id),
          profileDirty: true
        });
      }
    );

    await this.cleanupLegacyPlaceholders(nowMs);
    return { addedCustom, mergedProgress };
  }
}

export const repository = new VocabRepository();
