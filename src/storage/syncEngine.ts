import { createAuthClient } from 'better-auth/react';
import {
  mergeCardProgress,
  mergeCustomCard,
  mergeCustomDeck,
  mergeUserProfile,
  sanitizeCardProgress,
  toNullableInt,
  toSafeInt
} from '../../server/syncLogic';
import type {
  CardProgress,
  CustomDeck,
  PracticeSessionLog,
  Rating,
  ReviewLog,
  SyncMetaRecord,
  SyncPayload,
  SyncResponse,
  UserCustomCard,
  UserProfileRecord
} from '../types/vocab';
import { db as defaultDb, type VocabFlowDB } from './db';

export const authClient = createAuthClient({
  basePath: '/api/auth'
});

export interface HealthInfo {
  ok: boolean;
  dbConfigured: boolean;
  googleAuthEnabled: boolean;
  pushConfigured?: boolean;
  vapidPublicKey?: string | null;
}

export async function fetchServerHealth(): Promise<HealthInfo | null> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as HealthInfo;
    return data;
  } catch {
    return null;
  }
}

export interface SyncOutcome {
  ok: boolean;
  serverTime?: number;
  error?: string;
  pulledRemoteChanges?: boolean;
}

interface QueuedSync {
  userId: string;
  mode: 'delta' | 'full_claim';
  resolvers: Array<(outcome: SyncOutcome) => void>;
}

function hasNonIntegerProgressFields(raw: CardProgress, clean: CardProgress): boolean {
  return (
    raw.repetitions !== clean.repetitions ||
    raw.nextReview !== clean.nextReview ||
    raw.lastReviewed !== clean.lastReviewed ||
    raw.updatedAt !== clean.updatedAt ||
    (raw.stepIndex ?? 0) !== (clean.stepIndex ?? 0) ||
    (raw.lapses ?? 0) !== (clean.lapses ?? 0) ||
    (raw.resetAt ?? null) !== (clean.resetAt ?? null)
  );
}

function sanitizeCustomCardTimestamps(c: UserCustomCard, fallbackTime: number): UserCustomCard {
  return {
    ...c,
    createdAt: toSafeInt(c.createdAt, fallbackTime, 0),
    updatedAt: toSafeInt(c.updatedAt, fallbackTime, 0)
  };
}

function sanitizeCustomDeckTimestamps(d: CustomDeck, fallbackTime: number): CustomDeck {
  return {
    ...d,
    dailyNewLimit: toSafeInt(d.dailyNewLimit, 15, 0),
    dailyReviewLimit: toSafeInt(d.dailyReviewLimit, 100, 0),
    createdAt: toSafeInt(d.createdAt, fallbackTime, 0),
    updatedAt: toSafeInt(d.updatedAt, fallbackTime, 0)
  };
}

function sanitizeReviewLogTimestamps(l: ReviewLog, fallbackTime: number): ReviewLog {
  return {
    ...l,
    rating: toSafeInt(l.rating, 3, 1, 4) as Rating,
    reviewedAt: toSafeInt(l.reviewedAt, fallbackTime, 0)
  };
}

function sanitizePracticeSessionTimestamps(
  s: PracticeSessionLog,
  fallbackTime: number
): PracticeSessionLog {
  return {
    ...s,
    totalItems: toSafeInt(s.totalItems, 0, 0),
    correctItems: toSafeInt(s.correctItems, 0, 0),
    accuracyPct: toSafeInt(s.accuracyPct, 0, 0, 100),
    durationSec: toSafeInt(s.durationSec, 0, 0),
    completedAt: toSafeInt(s.completedAt, fallbackTime, 0)
  };
}

function isSameCardProgress(a: CardProgress, b: CardProgress): boolean {
  return (
    a.repetitions === b.repetitions &&
    a.interval === b.interval &&
    a.easeFactor === b.easeFactor &&
    a.nextReview === b.nextReview &&
    a.isNew === b.isNew &&
    (a.lastReviewed ?? null) === (b.lastReviewed ?? null) &&
    (a.state ?? 'review') === (b.state ?? 'review') &&
    (a.stepIndex ?? 0) === (b.stepIndex ?? 0) &&
    (a.lapses ?? 0) === (b.lapses ?? 0) &&
    (a.stability ?? null) === (b.stability ?? null) &&
    (a.difficulty ?? null) === (b.difficulty ?? null) &&
    Boolean(a.isSuspended) === Boolean(b.isSuspended) &&
    (a.buriedUntil ?? null) === (b.buriedUntil ?? null) &&
    (a.resetAt ?? null) === (b.resetAt ?? null)
  );
}

function isSameCustomCard(a: UserCustomCard, b: UserCustomCard): boolean {
  return (
    a.deck === b.deck &&
    a.word === b.word &&
    a.pos === b.pos &&
    a.ipa === b.ipa &&
    a.meaning === b.meaning &&
    a.exampleEn === b.exampleEn &&
    a.exampleVi === b.exampleVi &&
    a.note === b.note &&
    a.tag === b.tag &&
    Boolean(a.isOverride) === Boolean(b.isOverride) &&
    Boolean(a.isDeleted) === Boolean(b.isDeleted) &&
    (a.bandTarget ?? null) === (b.bandTarget ?? null) &&
    (a.personalSentence ?? null) === (b.personalSentence ?? null) &&
    JSON.stringify(a.collocations ?? null) === JSON.stringify(b.collocations ?? null) &&
    JSON.stringify(a.synonyms ?? null) === JSON.stringify(b.synonyms ?? null) &&
    JSON.stringify(a.wordFamily ?? null) === JSON.stringify(b.wordFamily ?? null)
  );
}

function isSameCustomDeck(a: CustomDeck, b: CustomDeck): boolean {
  return (
    a.name === b.name &&
    a.icon === b.icon &&
    a.color === b.color &&
    a.description === b.description &&
    a.dailyNewLimit === b.dailyNewLimit &&
    a.dailyReviewLimit === b.dailyReviewLimit &&
    Boolean(a.isDeleted) === Boolean(b.isDeleted)
  );
}

export class SyncEngine {
  private readonly db: VocabFlowDB;
  private inFlight = false;
  private queuedFollowUp: QueuedSync | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(db: VocabFlowDB = defaultDb) {
    this.db = db;
  }

  scheduleSync(userId: string | null, onComplete?: (outcome: SyncOutcome) => void): void {
    if (!userId) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.syncNow(userId, 'delta').then((res) => onComplete?.(res));
    }, 2500);
  }

  cancelScheduled(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  async syncNow(userId: string, mode: 'delta' | 'full_claim' = 'delta'): Promise<SyncOutcome> {
    if (this.inFlight) {
      return new Promise<SyncOutcome>((resolve) => {
        if (this.queuedFollowUp && this.queuedFollowUp.userId === userId) {
          if (mode === 'full_claim') {
            this.queuedFollowUp.mode = 'full_claim';
          }
          this.queuedFollowUp.resolvers.push(resolve);
        } else {
          this.queuedFollowUp = {
            userId,
            mode,
            resolvers: [resolve]
          };
        }
      });
    }

    this.inFlight = true;
    let firstOutcome: SyncOutcome = { ok: false, error: 'Lỗi kết nối đồng bộ.' };
    try {
      firstOutcome = await this.runSyncPass(userId, mode);

      while (this.queuedFollowUp) {
        const next = this.queuedFollowUp;
        this.queuedFollowUp = null;
        const followOutcome = await this.runSyncPass(next.userId, next.mode);
        for (const resolve of next.resolvers) {
          resolve(followOutcome);
        }
      }
    } finally {
      this.inFlight = false;
      if (this.queuedFollowUp) {
        const stray = this.queuedFollowUp;
        this.queuedFollowUp = null;
        for (const resolve of stray.resolvers) {
          resolve(firstOutcome);
        }
      }
    }

    return firstOutcome;
  }

  private async runSyncPass(
    userId: string,
    mode: 'delta' | 'full_claim'
  ): Promise<SyncOutcome> {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { ok: false, error: 'Offline' };
    }

    let hasRemainingPending = false;

    try {
      const clientTime = Math.round(Date.now());
      const syncMeta = (await this.db.meta.get('sync')) as SyncMetaRecord | undefined;
      const isFullClaim =
        mode === 'full_claim' ||
        !syncMeta ||
        syncMeta.lastSyncedAt === null ||
        syncMeta.userId !== userId;

      const lastSyncedAt = isFullClaim ? null : toNullableInt(syncMeta?.lastSyncedAt, 0);

      const pendingDeckIds = syncMeta?.pendingCustomDeckIds ?? [];
      const pendingSessionIds = syncMeta?.pendingPracticeSessionIds ?? [];

      const [
        rawProgress,
        rawCustomCards,
        rawCustomDecks,
        rawReviewLogs,
        rawPracticeSessions,
        profileRaw
      ] = await Promise.all([
        isFullClaim
          ? this.db.cardProgress.toArray()
          : syncMeta && syncMeta.pendingProgressIds.length > 0
            ? this.db.cardProgress
                .bulkGet(syncMeta.pendingProgressIds)
                .then((rows) => rows.filter((r): r is NonNullable<typeof r> => Boolean(r)))
            : Promise.resolve([]),
        isFullClaim
          ? this.db.userCustomCards.toArray()
          : syncMeta && syncMeta.pendingCustomCardIds.length > 0
            ? this.db.userCustomCards
                .bulkGet(syncMeta.pendingCustomCardIds)
                .then((rows) => rows.filter((r): r is NonNullable<typeof r> => Boolean(r)))
            : Promise.resolve([]),
        isFullClaim
          ? this.db.customDecks.toArray()
          : pendingDeckIds.length > 0
            ? this.db.customDecks
                .bulkGet(pendingDeckIds)
                .then((rows) => rows.filter((r): r is NonNullable<typeof r> => Boolean(r)))
            : Promise.resolve([]),
        isFullClaim
          ? this.db.reviewLogs.toArray()
          : syncMeta && syncMeta.pendingReviewLogIds.length > 0
            ? this.db.reviewLogs
                .bulkGet(syncMeta.pendingReviewLogIds)
                .then((rows) => rows.filter((r): r is NonNullable<typeof r> => Boolean(r)))
            : Promise.resolve([]),
        isFullClaim
          ? this.db.practiceSessions.toArray()
          : pendingSessionIds.length > 0
            ? this.db.practiceSessions
                .bulkGet(pendingSessionIds)
                .then((rows) => rows.filter((r): r is NonNullable<typeof r> => Boolean(r)))
            : Promise.resolve([]),
        this.db.meta.get('profile')
      ]);

      const profileRec = profileRaw as UserProfileRecord | undefined;
      const shouldSendProfile = isFullClaim || Boolean(syncMeta?.profileDirty);

      // Snapshot exactly what was sent so concurrent edits during fetch are never cleared
      const sentProgressUpdatedAt = new Map(rawProgress.map((p) => [p.cardId, p.updatedAt]));
      const sentCustomCardUpdatedAt = new Map(rawCustomCards.map((c) => [c.cardId, c.updatedAt]));
      const sentCustomDeckUpdatedAt = new Map(rawCustomDecks.map((d) => [d.id, d.updatedAt]));
      const sentReviewLogIds = new Set(rawReviewLogs.map((l) => l.id));
      const sentPracticeSessionIds = new Set(rawPracticeSessions.map((s) => s.id));
      const sentProfileUpdatedAt = shouldSendProfile && profileRec ? profileRec.updatedAt : null;

      // Sanitize outbound records & collect any local progress rows that need self-healing
      const healedLocalProgress: Array<{ originalUpdatedAt: number; clean: CardProgress }> = [];
      const progress = rawProgress.map((raw) => {
        const clean = sanitizeCardProgress(raw, clientTime);
        if (hasNonIntegerProgressFields(raw, clean)) {
          healedLocalProgress.push({ originalUpdatedAt: raw.updatedAt, clean });
        }
        return clean;
      });
      const customCards = rawCustomCards.map((c) => sanitizeCustomCardTimestamps(c, clientTime));
      const customDecks = rawCustomDecks.map((d) => sanitizeCustomDeckTimestamps(d, clientTime));
      const reviewLogs = rawReviewLogs.map((l) => sanitizeReviewLogTimestamps(l, clientTime));
      const practiceSessions = rawPracticeSessions.map((s) =>
        sanitizePracticeSessionTimestamps(s, clientTime)
      );

      const payload: SyncPayload = {
        lastSyncedAt,
        clientTime,
        profile:
          shouldSendProfile && profileRec
            ? {
                stats: profileRec.stats,
                settings: profileRec.settings,
                updatedAt: toSafeInt(profileRec.updatedAt, clientTime, 0)
              }
            : null,
        progress,
        customCards,
        customDecks,
        reviewLogs,
        practiceSessions
      };

      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        const msg =
          typeof (errBody as { error?: unknown }).error === 'string'
            ? (errBody as { error: string }).error
            : `Lỗi đồng bộ (${res.status})`;
        await this.recordSyncError(userId, msg);
        return { ok: false, error: msg };
      }

      const data = (await res.json()) as SyncResponse;
      const safeServerTime = toSafeInt(data.serverTime, Date.now(), 0);
      let pulledRemoteChanges = false;

      await this.db.transaction(
        'rw',
        [
          this.db.cardProgress,
          this.db.userCustomCards,
          this.db.customDecks,
          this.db.reviewLogs,
          this.db.practiceSessions,
          this.db.meta
        ],
        async () => {
          // Read latest sync meta & profile BEFORE applying server merges so edits made during fetch are preserved
          const latestSyncMeta = (await this.db.meta.get('sync')) as SyncMetaRecord | undefined;
          const curProfileBeforeMerge = (await this.db.meta.get('profile')) as
            | UserProfileRecord
            | undefined;

          const serverProgressIds = new Set<string>();
          if (data.progress.length > 0) {
            const sanitizedIncoming = data.progress
              .filter((p): p is CardProgress => Boolean(p && p.cardId))
              .map((p) => sanitizeCardProgress(p, safeServerTime));
            for (const p of sanitizedIncoming) serverProgressIds.add(p.cardId);

            const existing = await this.db.cardProgress.bulkGet(
              sanitizedIncoming.map((p) => p.cardId)
            );
            const toPut: CardProgress[] = [];
            sanitizedIncoming.forEach((incoming, i) => {
              const prev = existing[i];
              if (!prev) {
                pulledRemoteChanges = true;
                toPut.push(incoming);
                return;
              }
              const merged = mergeCardProgress(prev, incoming);
              const cleanMerged = sanitizeCardProgress(merged, safeServerTime);
              if (!isSameCardProgress(prev, cleanMerged)) {
                pulledRemoteChanges = true;
              }
              if (
                merged !== prev ||
                hasNonIntegerProgressFields(prev, cleanMerged)
              ) {
                toPut.push(cleanMerged);
              }
            });
            if (toPut.length > 0) {
              await this.db.cardProgress.bulkPut(toPut);
            }
          }

          // Self-heal any legacy float local progress rows not already covered by server response
          if (healedLocalProgress.length > 0) {
            const healCandidates = healedLocalProgress.filter(
              (h) => !serverProgressIds.has(h.clean.cardId)
            );
            if (healCandidates.length > 0) {
              const currentRows = await this.db.cardProgress.bulkGet(
                healCandidates.map((h) => h.clean.cardId)
              );
              const healedToPut: CardProgress[] = [];
              healCandidates.forEach((h, i) => {
                const cur = currentRows[i];
                // Only heal if the row wasn't edited again during the in-flight request
                if (cur && cur.updatedAt === h.originalUpdatedAt) {
                  healedToPut.push(h.clean);
                }
              });
              if (healedToPut.length > 0) {
                await this.db.cardProgress.bulkPut(healedToPut);
              }
            }
          }

          if (data.customCards.length > 0) {
            const sanitizedIncoming = data.customCards
              .filter((c): c is UserCustomCard => Boolean(c && c.cardId))
              .map((c) => sanitizeCustomCardTimestamps(c, safeServerTime));
            const existing = await this.db.userCustomCards.bulkGet(
              sanitizedIncoming.map((c) => c.cardId)
            );
            const toPut: UserCustomCard[] = [];
            sanitizedIncoming.forEach((incoming, i) => {
              const prev = existing[i];
              if (!prev) {
                pulledRemoteChanges = true;
                toPut.push(incoming);
                return;
              }
              const merged = mergeCustomCard(prev, incoming);
              if (!isSameCustomCard(prev, merged)) {
                pulledRemoteChanges = true;
              }
              toPut.push(sanitizeCustomCardTimestamps(merged, safeServerTime));
            });
            if (toPut.length > 0) {
              await this.db.userCustomCards.bulkPut(toPut);
            }
          }

          const incomingDecks = Array.isArray(data.customDecks) ? data.customDecks : [];
          if (incomingDecks.length > 0) {
            const sanitizedIncoming = incomingDecks
              .filter((d): d is CustomDeck => Boolean(d && d.id))
              .map((d) => sanitizeCustomDeckTimestamps(d, safeServerTime));
            const existingDecks = await this.db.customDecks.bulkGet(
              sanitizedIncoming.map((d) => d.id)
            );
            const toPut: CustomDeck[] = [];
            sanitizedIncoming.forEach((incoming, i) => {
              const prev = existingDecks[i];
              if (!prev) {
                pulledRemoteChanges = true;
                toPut.push(incoming);
                return;
              }
              const merged = mergeCustomDeck(prev, incoming);
              if (!isSameCustomDeck(prev, merged)) {
                pulledRemoteChanges = true;
              }
              toPut.push(sanitizeCustomDeckTimestamps(merged, safeServerTime));
            });
            if (toPut.length > 0) {
              await this.db.customDecks.bulkPut(toPut);
            }
          }

          if (data.reviewLogs.length > 0) {
            const sanitizedIncoming = data.reviewLogs
              .filter((l): l is ReviewLog => Boolean(l && l.id && l.cardId))
              .map((l) => sanitizeReviewLogTimestamps(l, safeServerTime));
            const existingLogs = await this.db.reviewLogs.bulkGet(
              sanitizedIncoming.map((l) => l.id)
            );
            const mergedLogs = sanitizedIncoming.map((incoming, i) => {
              const prev = existingLogs[i];
              if (!prev) {
                pulledRemoteChanges = true;
                return incoming;
              }
              return {
                ...incoming,
                ...(incoming.mode !== undefined
                  ? { mode: incoming.mode }
                  : prev.mode !== undefined
                    ? { mode: prev.mode }
                    : {}),
                ...(incoming.spellingCorrect !== undefined
                  ? { spellingCorrect: incoming.spellingCorrect }
                  : prev.spellingCorrect !== undefined
                    ? { spellingCorrect: prev.spellingCorrect }
                    : {})
              };
            });
            if (mergedLogs.length > 0) {
              await this.db.reviewLogs.bulkPut(mergedLogs);
            }
          }

          const incomingSessions = Array.isArray(data.practiceSessions)
            ? data.practiceSessions
            : [];
          if (incomingSessions.length > 0) {
            const sanitizedIncoming = incomingSessions
              .filter((s): s is PracticeSessionLog => Boolean(s && s.id))
              .map((s) => sanitizePracticeSessionTimestamps(s, safeServerTime));
            const existingSessions = await this.db.practiceSessions.bulkGet(
              sanitizedIncoming.map((s) => s.id)
            );
            if (existingSessions.some((prev) => !prev)) {
              pulledRemoteChanges = true;
            }
            if (sanitizedIncoming.length > 0) {
              await this.db.practiceSessions.bulkPut(sanitizedIncoming);
            }
          }

          if (data.profile) {
            const mergedProfile = curProfileBeforeMerge
              ? mergeUserProfile(
                  {
                    stats: curProfileBeforeMerge.stats,
                    settings: curProfileBeforeMerge.settings,
                    updatedAt: curProfileBeforeMerge.updatedAt
                  },
                  data.profile
                )
              : data.profile;

            if (
              !curProfileBeforeMerge ||
              JSON.stringify(curProfileBeforeMerge.stats) !== JSON.stringify(mergedProfile.stats) ||
              JSON.stringify(curProfileBeforeMerge.settings) !==
                JSON.stringify(mergedProfile.settings)
            ) {
              pulledRemoteChanges = true;
            }

            await this.db.meta.put({
              key: 'profile',
              stats: mergedProfile.stats,
              settings: mergedProfile.settings,
              updatedAt: toSafeInt(mergedProfile.updatedAt, safeServerTime, 0)
            });
          }

          // Reconcile pending IDs: only clear items that were actually sent AND not modified during fetch
          const latestPendingProgress = latestSyncMeta?.pendingProgressIds ?? [];
          const remainingProgressIds: string[] = [];
          if (latestPendingProgress.length > 0) {
            const currentRows = await this.db.cardProgress.bulkGet(latestPendingProgress);
            latestPendingProgress.forEach((id, i) => {
              if (!sentProgressUpdatedAt.has(id)) {
                remainingProgressIds.push(id);
                return;
              }
              const cur = currentRows[i];
              if (cur && cur.updatedAt !== sentProgressUpdatedAt.get(id)) {
                remainingProgressIds.push(id);
              }
            });
          }

          const latestPendingCustom = latestSyncMeta?.pendingCustomCardIds ?? [];
          const remainingCustomCardIds: string[] = [];
          if (latestPendingCustom.length > 0) {
            const currentRows = await this.db.userCustomCards.bulkGet(latestPendingCustom);
            latestPendingCustom.forEach((id, i) => {
              if (!sentCustomCardUpdatedAt.has(id)) {
                remainingCustomCardIds.push(id);
                return;
              }
              const cur = currentRows[i];
              if (cur && cur.updatedAt !== sentCustomCardUpdatedAt.get(id)) {
                remainingCustomCardIds.push(id);
              }
            });
          }

          const latestPendingDecks = latestSyncMeta?.pendingCustomDeckIds ?? [];
          const remainingCustomDeckIds: string[] = [];
          if (latestPendingDecks.length > 0) {
            const currentRows = await this.db.customDecks.bulkGet(latestPendingDecks);
            latestPendingDecks.forEach((id, i) => {
              if (!sentCustomDeckUpdatedAt.has(id)) {
                remainingCustomDeckIds.push(id);
                return;
              }
              const cur = currentRows[i];
              if (cur && cur.updatedAt !== sentCustomDeckUpdatedAt.get(id)) {
                remainingCustomDeckIds.push(id);
              }
            });
          }

          const remainingReviewLogIds = (latestSyncMeta?.pendingReviewLogIds ?? []).filter(
            (id) => !sentReviewLogIds.has(id)
          );
          const remainingPracticeSessionIds = (
            latestSyncMeta?.pendingPracticeSessionIds ?? []
          ).filter((id) => !sentPracticeSessionIds.has(id));

          const nextProfileDirty =
            sentProfileUpdatedAt !== null
              ? Boolean(
                  curProfileBeforeMerge && curProfileBeforeMerge.updatedAt !== sentProfileUpdatedAt
                )
              : Boolean(latestSyncMeta?.profileDirty);

          hasRemainingPending =
            remainingProgressIds.length > 0 ||
            remainingCustomCardIds.length > 0 ||
            remainingCustomDeckIds.length > 0 ||
            remainingReviewLogIds.length > 0 ||
            remainingPracticeSessionIds.length > 0 ||
            nextProfileDirty;

          await this.db.meta.put({
            key: 'sync',
            lastSyncedAt: safeServerTime,
            userId,
            pendingProgressIds: remainingProgressIds,
            pendingCustomCardIds: remainingCustomCardIds,
            pendingCustomDeckIds: remainingCustomDeckIds,
            pendingReviewLogIds: remainingReviewLogIds,
            pendingPracticeSessionIds: remainingPracticeSessionIds,
            profileDirty: nextProfileDirty,
            lastError: null
          });
        }
      );

      if (
        hasRemainingPending &&
        !this.queuedFollowUp &&
        (typeof navigator === 'undefined' || navigator.onLine)
      ) {
        this.scheduleSync(userId);
      }

      return { ok: true, serverTime: safeServerTime, pulledRemoteChanges };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi kết nối đồng bộ.';
      if (typeof navigator === 'undefined' || navigator.onLine) {
        await this.recordSyncError(userId, msg).catch(() => {});
      }
      return { ok: false, error: msg };
    }
  }

  private async recordSyncError(userId: string, error: string): Promise<void> {
    await this.db.transaction('rw', [this.db.meta], async () => {
      const latest = (await this.db.meta.get('sync')) as SyncMetaRecord | undefined;
      await this.db.meta.put({
        key: 'sync',
        lastSyncedAt: latest?.lastSyncedAt ?? null,
        userId: latest?.userId ?? userId,
        pendingProgressIds: latest?.pendingProgressIds ?? [],
        pendingCustomCardIds: latest?.pendingCustomCardIds ?? [],
        pendingCustomDeckIds: latest?.pendingCustomDeckIds ?? [],
        pendingReviewLogIds: latest?.pendingReviewLogIds ?? [],
        pendingPracticeSessionIds: latest?.pendingPracticeSessionIds ?? [],
        profileDirty: latest?.profileDirty ?? false,
        lastError: error
      });
    });
  }
}

export const syncEngine = new SyncEngine();
