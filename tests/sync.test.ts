import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  mergeCardProgress,
  mergeCustomCard,
  mergeCustomDeck,
  mergePracticeSessions,
  mergeReviewLogs,
  mergeUserProfile,
  sanitizeCardProgress,
  toNullableInt,
  toSafeInt
} from '../server/syncLogic';
import { sanitizeCustomDeck } from '../src/domain/customDecks';
import { VocabFlowDB } from '../src/storage/db';
import { SyncEngine } from '../src/storage/syncEngine';
import type {
  CardProgress,
  CustomDeck,
  PracticeSessionLog,
  ReviewLog,
  SyncMetaRecord,
  SyncPayload,
  SyncResponse,
  UserCustomCard,
  UserProfileRecord
} from '../src/types/vocab';

describe('Cloud sync conflict resolution', () => {
  it('merges cardProgress using newest lastReviewed timestamp', () => {
    const older: CardProgress = {
      cardId: 'ox3k:achieve',
      repetitions: 2,
      interval: 6,
      easeFactor: 2.5,
      nextReview: 1000,
      isNew: false,
      lastReviewed: 500,
      updatedAt: 500
    };
    const newer: CardProgress = {
      ...older,
      repetitions: 3,
      interval: 15,
      lastReviewed: 900,
      updatedAt: 900
    };
    expect(mergeCardProgress(older, newer)).toBe(newer);
    expect(mergeCardProgress(newer, older)).toBe(newer);
  });

  it('preserves an explicit progress reset over older reviewed cloud data', () => {
    const cloudReviewed: CardProgress = {
      cardId: 'ox3k:achieve',
      repetitions: 5,
      interval: 25,
      easeFactor: 2.5,
      nextReview: 999999,
      isNew: false,
      lastReviewed: 1000,
      updatedAt: 1000
    };
    const localReset: CardProgress = {
      cardId: 'ox3k:achieve',
      repetitions: 0,
      interval: 0,
      easeFactor: 2.5,
      nextReview: 2000,
      isNew: true,
      lastReviewed: null,
      updatedAt: 2000,
      resetAt: 2000,
      state: 'new'
    };
    expect(mergeCardProgress(cloudReviewed, localReset)).toBe(localReset);
    expect(mergeCardProgress(localReset, cloudReviewed)).toBe(localReset);
  });

  it('merges userCustomCards by updatedAt including soft deletes', () => {
    const live: UserCustomCard = {
      cardId: 'custom:1',
      deck: 'oxford3000',
      word: 'test',
      pos: 'noun',
      ipa: '',
      meaning: 'thử nghiệm',
      exampleEn: '',
      exampleVi: '',
      note: '',
      tag: 'general',
      isOverride: false,
      isDeleted: false,
      createdAt: 100,
      updatedAt: 200
    };
    const deletedLater: UserCustomCard = {
      ...live,
      isDeleted: true,
      updatedAt: 300
    };
    expect(mergeCustomCard(live, deletedLater).isDeleted).toBe(true);
    expect(mergeCustomCard(deletedLater, live).isDeleted).toBe(true);

    // Same timestamp tie-break prefers card carrying lexical enrichment
    const enrichedSameTs: UserCustomCard = {
      ...live,
      collocations: ['run a test', 'pass a test'],
      bandTarget: '5.5'
    };
    expect(mergeCustomCard(live, enrichedSameTs).collocations).toEqual(['run a test', 'pass a test']);
    expect(mergeCustomCard(enrichedSameTs, live).collocations).toEqual(['run a test', 'pass a test']);
  });

  it('merges customDecks by updatedAt including soft deletes and deterministic tie-break', () => {
    const live: CustomDeck = {
      id: 'deck:cambridge-16',
      name: 'Cambridge 16',
      icon: '📖',
      color: 'emerald',
      description: 'Reading',
      dailyNewLimit: 15,
      dailyReviewLimit: 100,
      isDeleted: false,
      createdAt: 100,
      updatedAt: 200
    };
    const renamedLater: CustomDeck = {
      ...live,
      name: 'Cambridge 16 — Reading',
      updatedAt: 300
    };
    const deletedLater: CustomDeck = {
      ...live,
      isDeleted: true,
      updatedAt: 400
    };
    const deletedSameTs: CustomDeck = {
      ...live,
      isDeleted: true,
      updatedAt: 200
    };

    expect(mergeCustomDeck(live, renamedLater).name).toBe('Cambridge 16 — Reading');
    expect(mergeCustomDeck(renamedLater, deletedLater).isDeleted).toBe(true);
    expect(mergeCustomDeck(live, deletedSameTs).isDeleted).toBe(false);
    expect(mergeCustomDeck(deletedSameTs, live).isDeleted).toBe(false);
  });

  it('preserves the higher streak across adjacent or identical study dates', () => {
    const local = {
      stats: {
        streak: 32,
        lastStudyDate: '2026-12-25',
        todayDate: '2026-12-25',
        todayNewStudied: 5,
        todayReviewedCount: 15
      },
      settings: { accent: 'en-US' as const, autoPlay: false, dailyNewLimit: 15, theme: 'system' as const },
      updatedAt: 1000
    };
    const freshDevice = {
      stats: {
        streak: 1,
        lastStudyDate: '2026-12-26',
        todayDate: '2026-12-26',
        todayNewStudied: 2,
        todayReviewedCount: 3
      },
      settings: { accent: 'en-GB' as const, autoPlay: true, dailyNewLimit: 25, theme: 'dark' as const },
      updatedAt: 2000
    };
    const merged = mergeUserProfile(local, freshDevice);
    expect(merged.stats.streak).toBe(32);
    expect(merged.stats.lastStudyDate).toBe('2026-12-26');
    expect(merged.settings.accent).toBe('en-GB');
  });

  it('deduplicates append-only reviewLogs by id', () => {
    const a: ReviewLog = { id: 'r1', cardId: 'ox3k:a', rating: 3, intervalAfter: 1, easeAfter: 2.5, reviewedAt: 10 };
    const b: ReviewLog = { id: 'r2', cardId: 'ox3k:b', rating: 4, intervalAfter: 4, easeAfter: 2.65, reviewedAt: 20 };
    const union = mergeReviewLogs([a], [a, b]);
    expect(union).toHaveLength(2);
    expect(union.map((r) => r.id)).toEqual(['r1', 'r2']);
  });

  it('merges hardcore streak fields, respects cooldown dates and explicit breaks, and preserves cloud streak on empty login', () => {
    const baseSettings = {
      accent: 'en-US' as const,
      autoPlay: false,
      dailyNewLimit: 15,
      theme: 'system' as const
    };

    // 1. Fresh empty device login preserves active cloud streak & shield
    const cloudActive = {
      stats: {
        streak: 18,
        longestStreak: 25,
        lastStudyDate: '2026-12-25',
        todayDate: '2026-12-26',
        todayNewStudied: 0,
        todayReviewedCount: 0,
        todayQualifyingCount: 6,
        todayDuePassCount: 4,
        streakShields: 1,
        shieldProgressDays: 0,
        lastDebtRecoveryDate: '2026-12-01',
        lastShieldUsedDate: null
      },
      settings: baseSettings,
      updatedAt: 1000
    };
    const emptyFreshDevice = {
      stats: {
        streak: 0,
        longestStreak: 0,
        lastStudyDate: null,
        todayDate: '2026-12-26',
        todayNewStudied: 0,
        todayReviewedCount: 0,
        todayQualifyingCount: 0,
        todayDuePassCount: 0,
        streakShields: 0,
        shieldProgressDays: 0,
        lastDebtRecoveryDate: null,
        lastShieldUsedDate: null
      },
      settings: baseSettings,
      updatedAt: 2000
    };
    const mergedFresh = mergeUserProfile(cloudActive, emptyFreshDevice);
    expect(mergedFresh.stats.streak).toBe(18);
    expect(mergedFresh.stats.longestStreak).toBe(25);
    expect(mergedFresh.stats.streakShields).toBe(1);
    expect(mergedFresh.stats.todayQualifyingCount).toBe(6);
    expect(mergedFresh.stats.todayDuePassCount).toBe(4);
    expect(mergedFresh.stats.lastDebtRecoveryDate).toBe('2026-12-01');

    // 2. Explicit streak break on newer device resets active streak while preserving longestStreak
    const brokenNewer = {
      stats: {
        streak: 0,
        longestStreak: 25,
        lastStudyDate: null,
        todayDate: '2026-12-29',
        todayNewStudied: 0,
        todayReviewedCount: 0,
        streakShields: 0,
        shieldProgressDays: 0,
        brokenStreakCount: 18,
        brokenStreakDate: '2026-12-29'
      },
      settings: baseSettings,
      updatedAt: 5000
    };
    const mergedBreak = mergeUserProfile(cloudActive, brokenNewer);
    expect(mergedBreak.stats.streak).toBe(0);
    expect(mergedBreak.stats.lastStudyDate).toBeNull();
    expect(mergedBreak.stats.streakShields).toBe(0);
    expect(mergedBreak.stats.longestStreak).toBe(25);
    expect(mergedBreak.stats.brokenStreakCount).toBe(18);
  });

  it('merges append-only practiceSessions without duplicates and preserves lastComboBonusDate', () => {
    const s1: PracticeSessionLog = {
      id: 'ps_1',
      skill: 'listening',
      studyDate: '2026-12-30',
      weekKey: '2026-W53',
      totalItems: 10,
      correctItems: 8,
      accuracyPct: 80,
      durationSec: 120,
      qualified: true,
      basePoints: 1,
      completedAt: 1000
    };
    const s2: PracticeSessionLog = {
      id: 'ps_2',
      skill: 'speaking',
      studyDate: '2026-12-31',
      weekKey: '2026-W53',
      totalItems: 1,
      correctItems: 1,
      accuracyPct: 100,
      durationSec: 90,
      qualified: true,
      basePoints: 2,
      completedAt: 2000
    };

    const merged = mergePracticeSessions([s2, s1], [s1]);
    expect(merged.map((s) => s.id)).toEqual(['ps_1', 'ps_2']);

    const baseSettings = {
      accent: 'en-US' as const,
      autoPlay: false,
      dailyNewLimit: 15,
      theme: 'system' as const
    };
    const profileMerged = mergeUserProfile(
      {
        stats: {
          streak: 5,
          lastStudyDate: '2026-12-31',
          todayDate: '2026-12-31',
          todayNewStudied: 0,
          todayReviewedCount: 15,
          lastComboBonusDate: '2026-12-30'
        },
        settings: baseSettings,
        updatedAt: 1000
      },
      {
        stats: {
          streak: 5,
          lastStudyDate: '2026-12-31',
          todayDate: '2026-12-31',
          todayNewStudied: 0,
          todayReviewedCount: 15,
          lastComboBonusDate: '2026-12-31'
        },
        settings: baseSettings,
        updatedAt: 2000
      }
    );
    expect(profileMerged.stats.lastComboBonusDate).toBe('2026-12-31');
  });
});

describe('Integer/bigint sanitization helpers', () => {
  it('coerces float, string, NaN, null, boolean, and out-of-range values safely', () => {
    expect(toSafeInt(1798247255572.96, 100)).toBe(1798247255573);
    expect(toSafeInt('42.7', 0)).toBe(43);
    expect(toSafeInt(Number.NaN, 99.6)).toBe(100);
    expect(toSafeInt(null, 5)).toBe(5);
    expect(toSafeInt(undefined, 5)).toBe(5);
    expect(toSafeInt('', 5)).toBe(5);
    expect(toSafeInt(true, 5)).toBe(5);
    expect(toSafeInt(10, 0, 1, 4)).toBe(4);
    expect(toSafeInt(-3, 0, 0)).toBe(0);

    expect(toNullableInt(1798247255572.4, 0)).toBe(1798247255572);
    expect(toNullableInt(null, 0)).toBeNull();
    expect(toNullableInt(undefined, 0)).toBeNull();
    expect(toNullableInt('', 0)).toBeNull();
    expect(toNullableInt(false, 0)).toBeNull();
    expect(toNullableInt(Number.POSITIVE_INFINITY, 0)).toBeNull();
  });

  it('sanitizes the exact production poison cardProgress payload with decimal nextReview', () => {
    const clean = sanitizeCardProgress(
      {
        cardId: 'ox3k:abstract',
        repetitions: 3.2,
        interval: 11.374646400000005,
        easeFactor: 2.05,
        nextReview: 1798247255572.96,
        isNew: false,
        lastReviewed: 1797264486124.6,
        updatedAt: 1798735236845.2,
        stepIndex: 1.8,
        lapses: 0.4,
        resetAt: 1798735200000.9
      },
      1798735999000
    );

    expect(clean.cardId).toBe('ox3k:abstract');
    expect(clean.repetitions).toBe(3);
    expect(clean.interval).toBeCloseTo(11.374646400000005);
    expect(clean.nextReview).toBe(1798247255573);
    expect(Number.isInteger(clean.nextReview)).toBe(true);
    expect(clean.lastReviewed).toBe(1797264486125);
    expect(clean.updatedAt).toBe(1798735236845);
    expect(clean.stepIndex).toBe(2);
    expect(clean.lapses).toBe(0);
    expect(clean.resetAt).toBe(1798735200001);

    // Explicit 0 stays 0 (valid bigint)
    const zeroNext = sanitizeCardProgress({ cardId: 'ox3k:zero', nextReview: 0, isNew: true }, 5000);
    expect(zeroNext.nextReview).toBe(0);
  });

  it('rounds float timestamps in sanitizeCustomDeck', () => {
    const deck = sanitizeCustomDeck(
      {
        id: 'deck:float-test',
        name: 'Float Test',
        createdAt: 1798000000000.7,
        updatedAt: 1798000005000.3
      },
      1798000009000.9
    );
    expect(deck?.createdAt).toBe(1798000000001);
    expect(deck?.updatedAt).toBe(1798000005000);
  });
});

describe('SyncEngine hardening & race condition regression tests', () => {
  const createdDbs: VocabFlowDB[] = [];

  async function makeTestDb(suffix: string): Promise<VocabFlowDB> {
    const testDb = new VocabFlowDB(`VocabFlowDB_sync_test_${suffix}_${Math.random().toString(36).slice(2, 7)}`);
    await testDb.delete();
    await testDb.open();
    createdDbs.push(testDb);
    return testDb;
  }

  function baseProfile(updatedAt: number, accent: 'en-US' | 'en-GB' = 'en-US'): UserProfileRecord {
    return {
      key: 'profile',
      stats: {
        streak: 5,
        lastStudyDate: '2026-12-30',
        todayDate: '2026-12-30',
        todayNewStudied: 2,
        todayReviewedCount: 5
      },
      settings: {
        accent,
        autoPlay: false,
        dailyNewLimit: 15,
        theme: 'system'
      },
      updatedAt
    };
  }

  afterEach(async () => {
    vi.unstubAllGlobals();
    while (createdDbs.length > 0) {
      const db = createdDbs.pop()!;
      await db.delete();
      db.close();
    }
  });

  it('rounds legacy float nextReview before POST /api/sync and self-heals IndexedDB after sync', async () => {
    const testDb = await makeTestDb('selfheal');
    const engine = new SyncEngine(testDb);

    await testDb.cardProgress.put({
      cardId: 'ox3k:abstract',
      repetitions: 3,
      interval: 11.374646400000005,
      easeFactor: 2.05,
      nextReview: 1798247255572.96,
      isNew: false,
      lastReviewed: 1797264486124,
      updatedAt: 1798735236845,
      state: 'review'
    });
    await testDb.meta.put(baseProfile(1000));
    await testDb.meta.put({
      key: 'sync',
      lastSyncedAt: null,
      userId: 'u1',
      pendingProgressIds: ['ox3k:abstract'],
      pendingCustomCardIds: [],
      pendingReviewLogIds: [],
      profileDirty: true,
      lastError: 'old error'
    });

    const sentPayloads: SyncPayload[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        sentPayloads.push(JSON.parse(String(init?.body)) as SyncPayload);
        const resp: SyncResponse = {
          serverTime: 2000000,
          profile: null,
          progress: [],
          customCards: [],
          customDecks: [],
          reviewLogs: [],
          practiceSessions: []
        };
        return new Response(JSON.stringify(resp), { status: 200 });
      })
    );

    const outcome = await engine.syncNow('u1', 'delta');
    engine.cancelScheduled();

    expect(outcome.ok).toBe(true);
    expect(outcome.pulledRemoteChanges).toBe(false);
    expect(sentPayloads[0]?.progress[0].nextReview).toBe(1798247255573);
    expect(Number.isInteger(sentPayloads[0]?.progress[0].nextReview)).toBe(true);

    const healed = await testDb.cardProgress.get('ox3k:abstract');
    expect(healed?.nextReview).toBe(1798247255573);
    expect(Number.isInteger(healed?.nextReview)).toBe(true);
  });

  it('preserves pending edits made while fetch is in flight', async () => {
    const testDb = await makeTestDb('race');
    const engine = new SyncEngine(testDb);

    await testDb.cardProgress.put({
      cardId: 'cardA',
      repetitions: 1,
      interval: 1,
      easeFactor: 2.5,
      nextReview: 10000,
      isNew: false,
      lastReviewed: 1000,
      updatedAt: 1000,
      state: 'review'
    });
    await testDb.meta.put(baseProfile(1000));
    await testDb.meta.put({
      key: 'sync',
      lastSyncedAt: 500,
      userId: 'u1',
      pendingProgressIds: ['cardA'],
      pendingCustomCardIds: [],
      pendingReviewLogIds: [],
      profileDirty: true,
      lastError: null
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        // Simulate user editing cardA again, reviewing cardB, adding a reviewLog, and updating profile during in-flight fetch
        await testDb.cardProgress.put({
          cardId: 'cardA',
          repetitions: 2,
          interval: 4,
          easeFactor: 2.5,
          nextReview: 50000,
          isNew: false,
          lastReviewed: 2000,
          updatedAt: 2000,
          state: 'review'
        });
        await testDb.cardProgress.put({
          cardId: 'cardB',
          repetitions: 1,
          interval: 1,
          easeFactor: 2.5,
          nextReview: 20000,
          isNew: false,
          lastReviewed: 2100,
          updatedAt: 2100,
          state: 'review'
        });
        await testDb.reviewLogs.put({
          id: 'rl_new',
          cardId: 'cardB',
          rating: 3,
          intervalAfter: 1,
          easeAfter: 2.5,
          reviewedAt: 2100
        });
        await testDb.meta.put(baseProfile(2200, 'en-GB'));
        await testDb.meta.put({
          key: 'sync',
          lastSyncedAt: 500,
          userId: 'u1',
          pendingProgressIds: ['cardA', 'cardB'],
          pendingCustomCardIds: [],
          pendingReviewLogIds: ['rl_new'],
          profileDirty: true,
          lastError: null
        });

        const resp: SyncResponse = {
          serverTime: 1500,
          profile: null,
          progress: [],
          customCards: [],
          customDecks: [],
          reviewLogs: [],
          practiceSessions: []
        };
        return new Response(JSON.stringify(resp), { status: 200 });
      })
    );

    const outcome = await engine.syncNow('u1', 'delta');
    engine.cancelScheduled();

    expect(outcome.ok).toBe(true);
    const metaAfter = (await testDb.meta.get('sync')) as SyncMetaRecord;
    expect(metaAfter.pendingProgressIds.sort()).toEqual(['cardA', 'cardB']);
    expect(metaAfter.pendingReviewLogIds).toEqual(['rl_new']);
    expect(metaAfter.profileDirty).toBe(true);
    expect(metaAfter.lastError).toBeNull();
  });

  it('preserves pending IDs added during a failing fetch in recordSyncError', async () => {
    const testDb = await makeTestDb('errpreserve');
    const engine = new SyncEngine(testDb);

    await testDb.meta.put(baseProfile(1000));
    await testDb.meta.put({
      key: 'sync',
      lastSyncedAt: 500,
      userId: 'u1',
      pendingProgressIds: ['cardA'],
      pendingCustomCardIds: [],
      pendingReviewLogIds: [],
      profileDirty: false,
      lastError: null
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        await testDb.meta.put({
          key: 'sync',
          lastSyncedAt: 500,
          userId: 'u1',
          pendingProgressIds: ['cardA', 'cardNewDuringError'],
          pendingCustomCardIds: [],
          pendingReviewLogIds: [],
          profileDirty: true,
          lastError: null
        });
        return new Response(JSON.stringify({ error: 'Sync failed on server.' }), { status: 500 });
      })
    );

    const outcome = await engine.syncNow('u1', 'delta');
    engine.cancelScheduled();

    expect(outcome.ok).toBe(false);
    expect(outcome.error).toBe('Sync failed on server.');
    const metaAfter = (await testDb.meta.get('sync')) as SyncMetaRecord;
    expect(metaAfter.pendingProgressIds).toEqual(['cardA', 'cardNewDuringError']);
    expect(metaAfter.profileDirty).toBe(true);
    expect(metaAfter.lastError).toBe('Sync failed on server.');
  });

  it('queues concurrent syncNow calls instead of returning an error', async () => {
    const testDb = await makeTestDb('queue');
    const engine = new SyncEngine(testDb);

    await testDb.meta.put(baseProfile(1000));
    await testDb.meta.put({
      key: 'sync',
      lastSyncedAt: 500,
      userId: 'u1',
      pendingProgressIds: [],
      pendingCustomCardIds: [],
      pendingReviewLogIds: [],
      profileDirty: false,
      lastError: null
    });

    let calls = 0;
    let releaseFirst!: () => void;
    const firstBlocked = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          await firstBlocked;
        }
        const resp: SyncResponse = {
          serverTime: 1000 + calls,
          profile: null,
          progress: [],
          customCards: [],
          customDecks: [],
          reviewLogs: [],
          practiceSessions: []
        };
        return new Response(JSON.stringify(resp), { status: 200 });
      })
    );

    const p1 = engine.syncNow('u1', 'delta');
    const p2 = engine.syncNow('u1', 'delta');
    releaseFirst();

    const [r1, r2] = await Promise.all([p1, p2]);
    engine.cancelScheduled();

    expect(calls).toBe(2);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r1.error).toBeUndefined();
    expect(r2.error).toBeUndefined();
  });

  it('reports pulledRemoteChanges accurately when server returns new remote data', async () => {
    const testDb = await makeTestDb('pulled');
    const engine = new SyncEngine(testDb);

    await testDb.meta.put(baseProfile(1000));
    await testDb.meta.put({
      key: 'sync',
      lastSyncedAt: 500,
      userId: 'u1',
      pendingProgressIds: [],
      pendingCustomCardIds: [],
      pendingReviewLogIds: [],
      profileDirty: false,
      lastError: null
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const resp: SyncResponse = {
          serverTime: 2000,
          profile: null,
          progress: [
            {
              cardId: 'ox3k:remote',
              repetitions: 2,
              interval: 5,
              easeFactor: 2.5,
              nextReview: 999999,
              isNew: false,
              lastReviewed: 1800,
              updatedAt: 1800,
              state: 'review'
            }
          ],
          customCards: [],
          customDecks: [],
          reviewLogs: [],
          practiceSessions: []
        };
        return new Response(JSON.stringify(resp), { status: 200 });
      })
    );

    const outcome1 = await engine.syncNow('u1', 'delta');
    expect(outcome1.ok).toBe(true);
    expect(outcome1.pulledRemoteChanges).toBe(true);

    // Repeating same server response reports no new changes
    const outcome2 = await engine.syncNow('u1', 'delta');
    engine.cancelScheduled();
    expect(outcome2.ok).toBe(true);
    expect(outcome2.pulledRemoteChanges).toBe(false);
  });
});
