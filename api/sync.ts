import type { VercelRequest, VercelResponse } from '@vercel/node';
import { fromNodeHeaders } from 'better-auth/node';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import { getAuth } from '../server/auth.js';
import { getDb, isDatabaseConfigured } from '../server/db/index.js';
import {
  cardProgress,
  practiceSessions,
  reviewLogs,
  userCustomCards,
  userDecks,
  userProfiles
} from '../server/db/schema.js';
import {
  mergeCardProgress,
  mergeCustomCard,
  mergeCustomDeck,
  mergeUserProfile,
  sanitizeCardProgress,
  toNullableInt,
  toSafeInt
} from '../server/syncLogic.js';
import {
  normalizeCustomDeckColor,
  normalizeDeckId,
  sanitizeCustomDeck
} from '../src/domain/customDecks.js';
import {
  packLexicalMetadata,
  sanitizeLexicalEnrichment,
  unpackLexicalMetadata
} from '../src/domain/lexical.js';
import {
  isRealTestSession,
  isValidPracticeSkill,
  SKILL_BASE_POINTS,
  VALID_BASE_POINTS
} from '../src/domain/practiceMotivation.js';
import type {
  CardProgress,
  CustomDeck,
  PracticeSessionLog,
  Rating,
  ReviewLog,
  SyncPayload,
  SyncResponse,
  UserCustomCard
} from '../src/types/vocab.js';

const UPSERT_BATCH_SIZE = 100;
const INSERT_BATCH_SIZE = 200;
const QUERY_CHUNK_SIZE = 500;

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (!isDatabaseConfigured()) {
    res.status(503).json({ error: 'DATABASE_URL is not configured.' });
    return;
  }

  const auth = getAuth();
  const sessionResult = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers)
  });

  if (!sessionResult?.user?.id) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const userId = sessionResult.user.id;
  const body = (req.body || {}) as Partial<SyncPayload>;
  const lastSyncedAt = toNullableInt(body.lastSyncedAt, 0);
  const serverTime = Math.round(Date.now());
  const db = getDb();

  try {
    // 1. Merge & persist incoming profile
    if (body.profile && body.profile.stats && body.profile.settings) {
      const existingProfiles = await db
        .select()
        .from(userProfiles)
        .where(eq(userProfiles.userId, userId));

      const incomingProfile = {
        stats: body.profile.stats,
        settings: body.profile.settings,
        updatedAt: toSafeInt(body.profile.updatedAt, serverTime, 0)
      };

      const merged =
        existingProfiles.length > 0
          ? mergeUserProfile(
              {
                stats: {
                  streak: existingProfiles[0].streak,
                  longestStreak: existingProfiles[0].longestStreak,
                  lastStudyDate: existingProfiles[0].lastStudyDate,
                  todayDate: existingProfiles[0].todayDate,
                  todayNewStudied: existingProfiles[0].todayNewStudied,
                  todayReviewedCount: existingProfiles[0].todayReviewedCount,
                  todayQualifyingCount: existingProfiles[0].todayQualifyingCount,
                  todayDuePassCount: existingProfiles[0].todayDuePassCount,
                  streakShields: existingProfiles[0].streakShields,
                  shieldProgressDays: existingProfiles[0].shieldProgressDays,
                  lastDebtRecoveryDate: existingProfiles[0].lastDebtRecoveryDate,
                  lastShieldUsedDate: existingProfiles[0].lastShieldUsedDate,
                  lastComboBonusDate: existingProfiles[0].lastComboBonusDate
                },
                settings: existingProfiles[0].settings,
                updatedAt: existingProfiles[0].updatedAt
              },
              incomingProfile
            )
          : incomingProfile;

      const profileValues = {
        streak: toSafeInt(merged.stats.streak, 0, 0),
        longestStreak: toSafeInt(merged.stats.longestStreak ?? merged.stats.streak, 0, 0),
        lastStudyDate: merged.stats.lastStudyDate,
        todayDate: merged.stats.todayDate,
        todayNewStudied: toSafeInt(merged.stats.todayNewStudied, 0, 0),
        todayReviewedCount: toSafeInt(merged.stats.todayReviewedCount, 0, 0),
        todayQualifyingCount: toSafeInt(merged.stats.todayQualifyingCount, 0, 0),
        todayDuePassCount: toSafeInt(merged.stats.todayDuePassCount, 0, 0),
        streakShields: toSafeInt(merged.stats.streakShields, 0, 0),
        shieldProgressDays: toSafeInt(merged.stats.shieldProgressDays, 0, 0),
        lastDebtRecoveryDate: merged.stats.lastDebtRecoveryDate ?? null,
        lastShieldUsedDate: merged.stats.lastShieldUsedDate ?? null,
        lastComboBonusDate: merged.stats.lastComboBonusDate ?? null,
        settings: merged.settings,
        updatedAt: toSafeInt(Math.max(toSafeInt(merged.updatedAt, serverTime, 0), serverTime), serverTime, 0)
      };

      await db
        .insert(userProfiles)
        .values({
          userId,
          ...profileValues
        })
        .onConflictDoUpdate({
          target: userProfiles.userId,
          set: profileValues
        });
    }

    // 2. Merge & persist incoming card progress (timestamp-guarded LWW)
    const incomingProgress = Array.isArray(body.progress) ? body.progress : [];
    if (incomingProgress.length > 0) {
      const uniqueCardIds = Array.from(
        new Set(incomingProgress.map((p) => p?.cardId).filter((id): id is string => Boolean(id)))
      );
      const existingMap = new Map<string, CardProgress>();
      for (const idChunk of chunkArray(uniqueCardIds, QUERY_CHUNK_SIZE)) {
        const existingRows = await db
          .select()
          .from(cardProgress)
          .where(and(eq(cardProgress.userId, userId), inArray(cardProgress.cardId, idChunk)));
        for (const r of existingRows) {
          existingMap.set(r.cardId, {
            cardId: r.cardId,
            repetitions: r.repetitions,
            interval: r.interval,
            easeFactor: r.easeFactor,
            nextReview: r.nextReview,
            isNew: r.isNew,
            lastReviewed: r.lastReviewed,
            updatedAt: r.updatedAt,
            state: r.state === 'new' || r.state === 'learning' || r.state === 'relearning' ? r.state : 'review',
            stepIndex: r.stepIndex,
            lapses: r.lapses,
            stability: r.stability,
            difficulty: r.difficulty,
            isSuspended: r.isSuspended,
            buriedUntil: r.buriedUntil,
            resetAt: r.resetAt
          });
        }
      }

      const winnerMap = new Map<string, CardProgress>();
      for (const p of incomingProgress) {
        if (!p || !p.cardId) continue;
        const normalized = sanitizeCardProgress(p, serverTime);
        const prev = winnerMap.get(p.cardId) ?? existingMap.get(p.cardId);
        const winner = prev ? mergeCardProgress(prev, normalized) : normalized;
        if (!prev || winner !== prev) {
          winnerMap.set(p.cardId, sanitizeCardProgress(
            { ...winner, updatedAt: Math.max(winner.updatedAt, serverTime) },
            serverTime
          ));
        }
      }

      const winners = Array.from(winnerMap.values());
      for (const batch of chunkArray(winners, UPSERT_BATCH_SIZE)) {
        await db
          .insert(cardProgress)
          .values(batch.map((row) => ({ userId, ...row })))
          .onConflictDoUpdate({
            target: [cardProgress.userId, cardProgress.cardId],
            set: {
              repetitions: sql`excluded.repetitions`,
              interval: sql`excluded.interval`,
              easeFactor: sql`excluded.ease_factor`,
              nextReview: sql`excluded.next_review`,
              isNew: sql`excluded.is_new`,
              lastReviewed: sql`excluded.last_reviewed`,
              updatedAt: sql`excluded.updated_at`,
              state: sql`excluded.state`,
              stepIndex: sql`excluded.step_index`,
              lapses: sql`excluded.lapses`,
              stability: sql`excluded.stability`,
              difficulty: sql`excluded.difficulty`,
              isSuspended: sql`excluded.is_suspended`,
              buriedUntil: sql`excluded.buried_until`,
              resetAt: sql`excluded.reset_at`
            }
          });
      }
    }

    // 3. Merge & persist incoming custom cards & overrides
    const incomingCustom = Array.isArray(body.customCards) ? body.customCards : [];
    if (incomingCustom.length > 0) {
      const uniqueCardIds = Array.from(
        new Set(incomingCustom.map((c) => c?.cardId).filter((id): id is string => Boolean(id)))
      );
      const existingMap = new Map<string, UserCustomCard>();
      for (const idChunk of chunkArray(uniqueCardIds, QUERY_CHUNK_SIZE)) {
        const existingRows = await db
          .select()
          .from(userCustomCards)
          .where(and(eq(userCustomCards.userId, userId), inArray(userCustomCards.cardId, idChunk)));
        for (const r of existingRows) {
          existingMap.set(r.cardId, {
            cardId: r.cardId,
            deck: normalizeDeckId(r.deck),
            word: r.word,
            pos: r.pos,
            ipa: r.ipa,
            meaning: r.meaning,
            exampleEn: r.exampleEn,
            exampleVi: r.exampleVi,
            note: r.note,
            tag: r.tag,
            ...unpackLexicalMetadata(r.metadata),
            isOverride: r.isOverride,
            isDeleted: r.isDeleted,
            createdAt: r.createdAt,
            updatedAt: r.updatedAt
          });
        }
      }

      const winnerMap = new Map<string, UserCustomCard>();
      for (const c of incomingCustom) {
        if (!c || !c.cardId) continue;
        const normalized: UserCustomCard = {
          cardId: c.cardId,
          deck: normalizeDeckId(c.deck),
          word: String(c.word || ''),
          pos: String(c.pos || 'noun'),
          ipa: String(c.ipa || ''),
          meaning: String(c.meaning || ''),
          exampleEn: String(c.exampleEn || ''),
          exampleVi: String(c.exampleVi || ''),
          note: String(c.note || ''),
          tag: String(c.tag || 'general'),
          ...sanitizeLexicalEnrichment(c),
          isOverride: Boolean(c.isOverride),
          isDeleted: Boolean(c.isDeleted),
          createdAt: toSafeInt(c.createdAt, serverTime, 0),
          updatedAt: toSafeInt(c.updatedAt, serverTime, 0)
        };
        const prev = winnerMap.get(c.cardId) ?? existingMap.get(c.cardId);
        const winner = prev ? mergeCustomCard(prev, normalized) : normalized;
        if (!prev || winner !== prev) {
          winnerMap.set(c.cardId, {
            ...winner,
            createdAt: toSafeInt(winner.createdAt, serverTime, 0),
            updatedAt: toSafeInt(Math.max(toSafeInt(winner.updatedAt, serverTime, 0), serverTime), serverTime, 0)
          });
        }
      }

      const winners = Array.from(winnerMap.values());
      for (const batch of chunkArray(winners, UPSERT_BATCH_SIZE)) {
        await db
          .insert(userCustomCards)
          .values(
            batch.map((row) => ({
              userId,
              cardId: row.cardId,
              deck: row.deck,
              word: row.word,
              pos: row.pos,
              ipa: row.ipa,
              meaning: row.meaning,
              exampleEn: row.exampleEn,
              exampleVi: row.exampleVi,
              note: row.note,
              tag: row.tag,
              metadata: packLexicalMetadata(row),
              isOverride: row.isOverride,
              isDeleted: row.isDeleted,
              createdAt: row.createdAt,
              updatedAt: row.updatedAt
            }))
          )
          .onConflictDoUpdate({
            target: [userCustomCards.userId, userCustomCards.cardId],
            set: {
              deck: sql`excluded.deck`,
              word: sql`excluded.word`,
              pos: sql`excluded.pos`,
              ipa: sql`excluded.ipa`,
              meaning: sql`excluded.meaning`,
              exampleEn: sql`excluded.example_en`,
              exampleVi: sql`excluded.example_vi`,
              note: sql`excluded.note`,
              tag: sql`excluded.tag`,
              metadata: sql`excluded.metadata`,
              isOverride: sql`excluded.is_override`,
              isDeleted: sql`excluded.is_deleted`,
              createdAt: sql`excluded.created_at`,
              updatedAt: sql`excluded.updated_at`
            }
          });
      }
    }

    // 3b. Merge & persist incoming custom decks
    const incomingDecks = Array.isArray(body.customDecks) ? body.customDecks : [];
    if (incomingDecks.length > 0) {
      const uniqueDeckIds = Array.from(
        new Set(incomingDecks.map((d) => d?.id).filter((id): id is string => Boolean(id)))
      );
      const existingDeckMap = new Map<string, CustomDeck>();
      for (const idChunk of chunkArray(uniqueDeckIds, QUERY_CHUNK_SIZE)) {
        const existingDeckRows = await db
          .select()
          .from(userDecks)
          .where(and(eq(userDecks.userId, userId), inArray(userDecks.id, idChunk)));
        for (const r of existingDeckRows) {
          existingDeckMap.set(r.id, {
            id: r.id,
            name: r.name,
            icon: r.icon,
            color: normalizeCustomDeckColor(r.color),
            description: r.description,
            dailyNewLimit: r.dailyNewLimit,
            dailyReviewLimit: r.dailyReviewLimit,
            isDeleted: r.isDeleted,
            createdAt: r.createdAt,
            updatedAt: r.updatedAt
          });
        }
      }

      const deckWinnerMap = new Map<string, CustomDeck>();
      for (const rawDeck of incomingDecks) {
        const sanitized = sanitizeCustomDeck(rawDeck, serverTime);
        if (!sanitized) continue;
        const prev = deckWinnerMap.get(sanitized.id) ?? existingDeckMap.get(sanitized.id);
        const winner = prev ? mergeCustomDeck(prev, sanitized) : sanitized;
        if (!prev || winner !== prev) {
          deckWinnerMap.set(sanitized.id, {
            ...winner,
            createdAt: toSafeInt(winner.createdAt, serverTime, 0),
            updatedAt: toSafeInt(Math.max(toSafeInt(winner.updatedAt, serverTime, 0), serverTime), serverTime, 0)
          });
        }
      }

      const deckWinners = Array.from(deckWinnerMap.values());
      for (const batch of chunkArray(deckWinners, UPSERT_BATCH_SIZE)) {
        await db
          .insert(userDecks)
          .values(
            batch.map((row) => ({
              userId,
              id: row.id,
              name: row.name,
              icon: row.icon,
              color: row.color,
              description: row.description,
              dailyNewLimit: toSafeInt(row.dailyNewLimit, 15, 0),
              dailyReviewLimit: toSafeInt(row.dailyReviewLimit, 100, 0),
              isDeleted: row.isDeleted,
              createdAt: row.createdAt,
              updatedAt: row.updatedAt
            }))
          )
          .onConflictDoUpdate({
            target: [userDecks.userId, userDecks.id],
            set: {
              name: sql`excluded.name`,
              icon: sql`excluded.icon`,
              color: sql`excluded.color`,
              description: sql`excluded.description`,
              dailyNewLimit: sql`excluded.daily_new_limit`,
              dailyReviewLimit: sql`excluded.daily_review_limit`,
              isDeleted: sql`excluded.is_deleted`,
              createdAt: sql`excluded.created_at`,
              updatedAt: sql`excluded.updated_at`
            }
          });
      }
    }

    // 4. Append-only review logs
    const incomingLogs = Array.isArray(body.reviewLogs) ? body.reviewLogs : [];
    if (incomingLogs.length > 0) {
      const validLogs = incomingLogs
        .filter((l) => l && l.id && l.cardId)
        .map((l) => ({
          id: l.id,
          userId,
          cardId: l.cardId,
          rating: toSafeInt(l.rating, 3, 1, 4) as Rating,
          intervalAfter: Number.isFinite(Number(l.intervalAfter)) ? Number(l.intervalAfter) : 0,
          easeAfter: Number.isFinite(Number(l.easeAfter)) ? Number(l.easeAfter) : 2.5,
          reviewedAt: toSafeInt(l.reviewedAt, serverTime, 0)
        }));

      for (const batch of chunkArray(validLogs, INSERT_BATCH_SIZE)) {
        await db.insert(reviewLogs).values(batch).onConflictDoNothing({ target: reviewLogs.id });
      }
    }

    // 4b. Append-only IELTS practice sessions
    const incomingSessions = Array.isArray(body.practiceSessions) ? body.practiceSessions : [];
    if (incomingSessions.length > 0) {
      const validSessions = incomingSessions
        .filter(
          (s) =>
            s &&
            typeof s.id === 'string' &&
            s.id.trim().length > 0 &&
            isValidPracticeSkill(s.skill) &&
            typeof s.studyDate === 'string' &&
            /^\d{4}-\d{2}-\d{2}$/.test(s.studyDate) &&
            typeof s.weekKey === 'string' &&
            /^\d{4}-W\d{2}$/.test(s.weekKey)
        )
        .map((s) => {
          const qualified = Boolean(s.qualified);
          const rawPts = Number(s.basePoints);
          const isRealTest = isRealTestSession(s);
          const safePts = isRealTest
            ? rawPts === 0
              ? 0
              : VALID_BASE_POINTS.has(rawPts)
                ? rawPts
                : 0
            : qualified
              ? VALID_BASE_POINTS.has(rawPts) && rawPts > 0
                ? rawPts
                : SKILL_BASE_POINTS[s.skill]
              : 0;
          const totalItems = toSafeInt(s.totalItems, 0, 0);
          const correctItems = toSafeInt(
            s.correctItems,
            0,
            0,
            totalItems > 0 ? totalItems : undefined
          );
          return {
            id: s.id.trim(),
            userId,
            skill: s.skill,
            studyDate: s.studyDate,
            weekKey: s.weekKey,
            totalItems,
            correctItems,
            accuracyPct: toSafeInt(s.accuracyPct, 0, 0, 100),
            durationSec: toSafeInt(s.durationSec, 0, 0),
            qualified,
            basePoints: safePts,
            completedAt: toSafeInt(s.completedAt, serverTime, 0)
          };
        });

      for (const batch of chunkArray(validSessions, INSERT_BATCH_SIZE)) {
        await db
          .insert(practiceSessions)
          .values(batch)
          .onConflictDoNothing({ target: practiceSessions.id });
      }
    }

    // 5. Pull delta rows (or full user snapshot when lastSyncedAt is null)
    const [
      serverProfileRows,
      serverProgressRows,
      serverCustomRows,
      serverDeckRows,
      serverLogRows,
      serverSessionRows
    ] = await Promise.all([
      db.select().from(userProfiles).where(eq(userProfiles.userId, userId)),
      lastSyncedAt === null
        ? db.select().from(cardProgress).where(eq(cardProgress.userId, userId))
        : db
            .select()
            .from(cardProgress)
            .where(and(eq(cardProgress.userId, userId), gt(cardProgress.updatedAt, lastSyncedAt))),
      lastSyncedAt === null
        ? db.select().from(userCustomCards).where(eq(userCustomCards.userId, userId))
        : db
            .select()
            .from(userCustomCards)
            .where(
              and(eq(userCustomCards.userId, userId), gt(userCustomCards.updatedAt, lastSyncedAt))
            ),
      lastSyncedAt === null
        ? db.select().from(userDecks).where(eq(userDecks.userId, userId))
        : db
            .select()
            .from(userDecks)
            .where(and(eq(userDecks.userId, userId), gt(userDecks.updatedAt, lastSyncedAt))),
      lastSyncedAt === null
        ? db.select().from(reviewLogs).where(eq(reviewLogs.userId, userId))
        : db
            .select()
            .from(reviewLogs)
            .where(and(eq(reviewLogs.userId, userId), gt(reviewLogs.reviewedAt, lastSyncedAt))),
      lastSyncedAt === null
        ? db.select().from(practiceSessions).where(eq(practiceSessions.userId, userId))
        : db
            .select()
            .from(practiceSessions)
            .where(
              and(eq(practiceSessions.userId, userId), gt(practiceSessions.completedAt, lastSyncedAt))
            )
    ]);

    const response: SyncResponse = {
      serverTime,
      profile: serverProfileRows[0]
        ? {
            stats: {
              streak: serverProfileRows[0].streak,
              longestStreak: serverProfileRows[0].longestStreak,
              lastStudyDate: serverProfileRows[0].lastStudyDate,
              todayDate: serverProfileRows[0].todayDate,
              todayNewStudied: serverProfileRows[0].todayNewStudied,
              todayReviewedCount: serverProfileRows[0].todayReviewedCount,
              todayQualifyingCount: serverProfileRows[0].todayQualifyingCount,
              todayDuePassCount: serverProfileRows[0].todayDuePassCount,
              streakShields: serverProfileRows[0].streakShields,
              shieldProgressDays: serverProfileRows[0].shieldProgressDays,
              lastDebtRecoveryDate: serverProfileRows[0].lastDebtRecoveryDate,
              lastShieldUsedDate: serverProfileRows[0].lastShieldUsedDate,
              lastComboBonusDate: serverProfileRows[0].lastComboBonusDate
            },
            settings: serverProfileRows[0].settings,
            updatedAt: serverProfileRows[0].updatedAt
          }
        : null,
      progress: serverProgressRows.map((r) => ({
        cardId: r.cardId,
        repetitions: r.repetitions,
        interval: r.interval,
        easeFactor: r.easeFactor,
        nextReview: r.nextReview,
        isNew: r.isNew,
        lastReviewed: r.lastReviewed,
        updatedAt: r.updatedAt,
        state:
          r.state === 'new' || r.state === 'learning' || r.state === 'relearning' ? r.state : 'review',
        stepIndex: r.stepIndex,
        lapses: r.lapses,
        stability: r.stability,
        difficulty: r.difficulty,
        isSuspended: r.isSuspended,
        buriedUntil: r.buriedUntil,
        resetAt: r.resetAt
      })),
      customCards: serverCustomRows.map((r) => ({
        cardId: r.cardId,
        deck: normalizeDeckId(r.deck),
        word: r.word,
        pos: r.pos,
        ipa: r.ipa,
        meaning: r.meaning,
        exampleEn: r.exampleEn,
        exampleVi: r.exampleVi,
        note: r.note,
        tag: r.tag,
        ...unpackLexicalMetadata(r.metadata),
        isOverride: r.isOverride,
        isDeleted: r.isDeleted,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt
      })),
      customDecks: serverDeckRows.map<CustomDeck>((r) => ({
        id: r.id,
        name: r.name,
        icon: r.icon,
        color: normalizeCustomDeckColor(r.color),
        description: r.description,
        dailyNewLimit: r.dailyNewLimit,
        dailyReviewLimit: r.dailyReviewLimit,
        isDeleted: r.isDeleted,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt
      })),
      reviewLogs: serverLogRows.map<ReviewLog>((r) => ({
        id: r.id,
        cardId: r.cardId,
        rating: Math.min(4, Math.max(1, r.rating)) as Rating,
        intervalAfter: r.intervalAfter,
        easeAfter: r.easeAfter,
        reviewedAt: r.reviewedAt
      })),
      practiceSessions: serverSessionRows
        .filter((r) => isValidPracticeSkill(r.skill))
        .map<PracticeSessionLog>((r) => ({
          id: r.id,
          skill: r.skill as PracticeSessionLog['skill'],
          studyDate: r.studyDate,
          weekKey: r.weekKey,
          totalItems: r.totalItems,
          correctItems: r.correctItems,
          accuracyPct: r.accuracyPct,
          durationSec: r.durationSec,
          qualified: r.qualified,
          basePoints: r.basePoints,
          completedAt: r.completedAt
        }))
    };

    res.status(200).json(response);
  } catch (err) {
    console.error('Sync API error:', err);
    res.status(500).json({ error: 'Sync failed on server.' });
  }
}
