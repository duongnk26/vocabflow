import { createAuthClient } from 'better-auth/react';
import {
  mergeCardProgress,
  mergeCustomCard,
  mergeCustomDeck,
  mergeUserProfile
} from '../../server/syncLogic';
import type {
  SyncMetaRecord,
  SyncPayload,
  SyncResponse,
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
}

export class SyncEngine {
  private readonly db: VocabFlowDB;
  private inFlight = false;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(db: VocabFlowDB = defaultDb) {
    this.db = db;
  }

  scheduleSync(userId: string | null, onComplete?: (outcome: SyncOutcome) => void): void {
    if (!userId) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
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
    if (this.inFlight) return { ok: false, error: 'Đang đồng bộ...' };
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { ok: false, error: 'Offline' };
    }

    this.inFlight = true;
    try {
      const syncMeta = (await this.db.meta.get('sync')) as SyncMetaRecord | undefined;
      const isFullClaim =
        mode === 'full_claim' ||
        !syncMeta ||
        syncMeta.lastSyncedAt === null ||
        syncMeta.userId !== userId;

      const lastSyncedAt = isFullClaim ? null : (syncMeta?.lastSyncedAt ?? null);

      const pendingDeckIds = syncMeta?.pendingCustomDeckIds ?? [];
      const pendingSessionIds = syncMeta?.pendingPracticeSessionIds ?? [];

      const [progress, customCards, customDecks, reviewLogs, practiceSessions, profileRaw] = await Promise.all([
        isFullClaim
          ? this.db.cardProgress.toArray()
          : syncMeta && syncMeta.pendingProgressIds.length > 0
            ? this.db.cardProgress.bulkGet(syncMeta.pendingProgressIds).then((rows) => rows.filter((r): r is NonNullable<typeof r> => Boolean(r)))
            : Promise.resolve([]),
        isFullClaim
          ? this.db.userCustomCards.toArray()
          : syncMeta && syncMeta.pendingCustomCardIds.length > 0
            ? this.db.userCustomCards.bulkGet(syncMeta.pendingCustomCardIds).then((rows) => rows.filter((r): r is NonNullable<typeof r> => Boolean(r)))
            : Promise.resolve([]),
        isFullClaim
          ? this.db.customDecks.toArray()
          : pendingDeckIds.length > 0
            ? this.db.customDecks.bulkGet(pendingDeckIds).then((rows) => rows.filter((r): r is NonNullable<typeof r> => Boolean(r)))
            : Promise.resolve([]),
        isFullClaim
          ? this.db.reviewLogs.toArray()
          : syncMeta && syncMeta.pendingReviewLogIds.length > 0
            ? this.db.reviewLogs.bulkGet(syncMeta.pendingReviewLogIds).then((rows) => rows.filter((r): r is NonNullable<typeof r> => Boolean(r)))
            : Promise.resolve([]),
        isFullClaim
          ? this.db.practiceSessions.toArray()
          : pendingSessionIds.length > 0
            ? this.db.practiceSessions.bulkGet(pendingSessionIds).then((rows) => rows.filter((r): r is NonNullable<typeof r> => Boolean(r)))
            : Promise.resolve([]),
        this.db.meta.get('profile')
      ]);

      const profileRec = profileRaw as UserProfileRecord | undefined;
      const shouldSendProfile = isFullClaim || Boolean(syncMeta?.profileDirty);

      const payload: SyncPayload = {
        lastSyncedAt,
        clientTime: Date.now(),
        profile:
          shouldSendProfile && profileRec
            ? {
                stats: profileRec.stats,
                settings: profileRec.settings,
                updatedAt: profileRec.updatedAt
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
        await this.recordSyncError(userId, syncMeta, msg);
        return { ok: false, error: msg };
      }

      const data = (await res.json()) as SyncResponse;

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
          if (data.progress.length > 0) {
            const existing = await this.db.cardProgress.bulkGet(data.progress.map((p) => p.cardId));
            const mergedProgress = data.progress.map((incoming, i) => {
              const prev = existing[i];
              return prev ? mergeCardProgress(prev, incoming) : incoming;
            });
            await this.db.cardProgress.bulkPut(mergedProgress);
          }

          if (data.customCards.length > 0) {
            const existing = await this.db.userCustomCards.bulkGet(
              data.customCards.map((c) => c.cardId)
            );
            const mergedCustom = data.customCards.map((incoming, i) => {
              const prev = existing[i];
              return prev ? mergeCustomCard(prev, incoming) : incoming;
            });
            await this.db.userCustomCards.bulkPut(mergedCustom);
          }

          const incomingDecks = Array.isArray(data.customDecks) ? data.customDecks : [];
          if (incomingDecks.length > 0) {
            const existingDecks = await this.db.customDecks.bulkGet(
              incomingDecks.map((d) => d.id)
            );
            const mergedDecks = incomingDecks.map((incoming, i) => {
              const prev = existingDecks[i];
              return prev ? mergeCustomDeck(prev, incoming) : incoming;
            });
            await this.db.customDecks.bulkPut(mergedDecks);
          }

          if (data.reviewLogs.length > 0) {
            const existingLogs = await this.db.reviewLogs.bulkGet(
              data.reviewLogs.map((l) => l.id)
            );
            const mergedLogs = data.reviewLogs.map((incoming, i) => {
              const prev = existingLogs[i];
              if (!prev) return incoming;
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
            await this.db.reviewLogs.bulkPut(mergedLogs);
          }

          const incomingSessions = Array.isArray(data.practiceSessions) ? data.practiceSessions : [];
          if (incomingSessions.length > 0) {
            await this.db.practiceSessions.bulkPut(incomingSessions);
          }

          if (data.profile) {
            const curProfile = (await this.db.meta.get('profile')) as UserProfileRecord | undefined;
            const mergedProfile = curProfile
              ? mergeUserProfile(
                  {
                    stats: curProfile.stats,
                    settings: curProfile.settings,
                    updatedAt: curProfile.updatedAt
                  },
                  data.profile
                )
              : data.profile;

            await this.db.meta.put({
              key: 'profile',
              stats: mergedProfile.stats,
              settings: mergedProfile.settings,
              updatedAt: mergedProfile.updatedAt
            });
          }

          await this.db.meta.put({
            key: 'sync',
            lastSyncedAt: data.serverTime,
            userId,
            pendingProgressIds: [],
            pendingCustomCardIds: [],
            pendingCustomDeckIds: [],
            pendingReviewLogIds: [],
            pendingPracticeSessionIds: [],
            profileDirty: false,
            lastError: null
          });
        }
      );

      return { ok: true, serverTime: data.serverTime };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi kết nối đồng bộ.';
      return { ok: false, error: msg };
    } finally {
      this.inFlight = false;
    }
  }

  private async recordSyncError(
    userId: string,
    prev: SyncMetaRecord | undefined,
    error: string
  ): Promise<void> {
    await this.db.meta.put({
      key: 'sync',
      lastSyncedAt: prev?.lastSyncedAt ?? null,
      userId: prev?.userId ?? userId,
      pendingProgressIds: prev?.pendingProgressIds ?? [],
      pendingCustomCardIds: prev?.pendingCustomCardIds ?? [],
      pendingCustomDeckIds: prev?.pendingCustomDeckIds ?? [],
      pendingReviewLogIds: prev?.pendingReviewLogIds ?? [],
      pendingPracticeSessionIds: prev?.pendingPracticeSessionIds ?? [],
      profileDirty: prev?.profileDirty ?? false,
      lastError: error
    });
  }
}

export const syncEngine = new SyncEngine();
