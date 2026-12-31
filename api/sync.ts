import type { VercelRequest, VercelResponse } from '@vercel/node';
import { fromNodeHeaders } from 'better-auth/node';
import { and, eq, gt, inArray } from 'drizzle-orm';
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
  mergeUserProfile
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

function isValidNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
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
  const lastSyncedAt = isValidNumber(body.lastSyncedAt) ? body.lastSyncedAt : null;
  const serverTime = Date.now();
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
        updatedAt: Math.max(isValidNumber(body.profile.updatedAt) ? body.profile.updatedAt : serverTime, 0)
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

      await db
        .insert(userProfiles)
        .values({
          userId,
          streak: merged.stats.streak,
          longestStreak: merged.stats.longestStreak ?? merged.stats.streak,
          lastStudyDate: merged.stats.lastStudyDate,
          todayDate: merged.stats.todayDate,
          todayNewStudied: merged.stats.todayNewStudied,
          todayReviewedCount: merged.stats.todayReviewedCount,
          todayQualifyingCount: merged.stats.todayQualifyingCount ?? 0,
          todayDuePassCount: merged.stats.todayDuePassCount ?? 0,
          streakShields: merged.stats.streakShields ?? 0,
          shieldProgressDays: merged.stats.shieldProgressDays ?? 0,
          lastDebtRecoveryDate: merged.stats.lastDebtRecoveryDate ?? null,
          lastShieldUsedDate: merged.stats.lastShieldUsedDate ?? null,
          lastComboBonusDate: merged.stats.lastComboBonusDate ?? null,
          settings: merged.settings,
          updatedAt: Math.max(merged.updatedAt, serverTime)
        })
        .onConflictDoUpdate({
          target: userProfiles.userId,
          set: {
            streak: merged.stats.streak,
            longestStreak: merged.stats.longestStreak ?? merged.stats.streak,
            lastStudyDate: merged.stats.lastStudyDate,
            todayDate: merged.stats.todayDate,
            todayNewStudied: merged.stats.todayNewStudied,
            todayReviewedCount: merged.stats.todayReviewedCount,
            todayQualifyingCount: merged.stats.todayQualifyingCount ?? 0,
            todayDuePassCount: merged.stats.todayDuePassCount ?? 0,
            streakShields: merged.stats.streakShields ?? 0,
            shieldProgressDays: merged.stats.shieldProgressDays ?? 0,
            lastDebtRecoveryDate: merged.stats.lastDebtRecoveryDate ?? null,
            lastShieldUsedDate: merged.stats.lastShieldUsedDate ?? null,
            lastComboBonusDate: merged.stats.lastComboBonusDate ?? null,
            settings: merged.settings,
            updatedAt: Math.max(merged.updatedAt, serverTime)
          }
        });
    }

    // 2. Merge & persist incoming card progress (timestamp-guarded LWW)
    const incomingProgress = Array.isArray(body.progress) ? body.progress : [];
    if (incomingProgress.length > 0) {
      const cardIds = incomingProgress.map((p) => p.cardId).filter(Boolean);
      const existingRows =
        cardIds.length > 0
          ? await db
              .select()
              .from(cardProgress)
              .where(and(eq(cardProgress.userId, userId), inArray(cardProgress.cardId, cardIds)))
          : [];
      const existingMap = new Map<string, CardProgress>(
        existingRows.map((r) => [
          r.cardId,
          {
            cardId: r.cardId,
            repetitions: r.repetitions,
            interval: r.interval,
            easeFactor: r.easeFactor,
            nextReview: r.nextReview,
            isNew: r.isNew,
            lastReviewed: r.lastReviewed,
            updatedAt: r.updatedAt,
            state: (r.state === 'new' || r.state === 'learning' || r.state === 'relearning' ? r.state : 'review'),
            stepIndex: r.stepIndex,
            lapses: r.lapses,
            stability: r.stability,
            difficulty: r.difficulty,
            isSuspended: r.isSuspended,
            buriedUntil: r.buriedUntil,
            resetAt: r.resetAt
          }
        ])
      );

      const winners: CardProgress[] = [];
      for (const p of incomingProgress) {
        if (!p.cardId) continue;
        const normalized: CardProgress = {
          cardId: p.cardId,
          repetitions: Number(p.repetitions) || 0,
          interval: Number(p.interval) || 0,
          easeFactor: Math.max(1.3, Number(p.easeFactor) || 2.5),
          nextReview: Number(p.nextReview) || serverTime,
          isNew: Boolean(p.isNew),
          lastReviewed: isValidNumber(p.lastReviewed) ? p.lastReviewed : null,
          updatedAt: isValidNumber(p.updatedAt) ? p.updatedAt : serverTime,
          state:
            p.state === 'new' || p.state === 'learning' || p.state === 'relearning' || p.state === 'review'
              ? p.state
              : Boolean(p.isNew)
                ? 'new'
                : 'review',
          stepIndex: Math.max(0, Number(p.stepIndex) || 0),
          lapses: Math.max(0, Number(p.lapses) || 0),
          stability: isValidNumber(p.stability) ? p.stability : null,
          difficulty: isValidNumber(p.difficulty) ? p.difficulty : null,
          isSuspended: Boolean(p.isSuspended),
          buriedUntil: typeof p.buriedUntil === 'string' && p.buriedUntil ? p.buriedUntil : null,
          resetAt: isValidNumber(p.resetAt) ? p.resetAt : null
        };
        const prev = existingMap.get(p.cardId);
        const winner = prev ? mergeCardProgress(prev, normalized) : normalized;
        if (!prev || winner !== prev) {
          winners.push({ ...winner, updatedAt: Math.max(winner.updatedAt, serverTime) });
        }
      }

      for (const row of winners) {
        await db
          .insert(cardProgress)
          .values({
            userId,
            ...row
          })
          .onConflictDoUpdate({
            target: [cardProgress.userId, cardProgress.cardId],
            set: {
              repetitions: row.repetitions,
              interval: row.interval,
              easeFactor: row.easeFactor,
              nextReview: row.nextReview,
              isNew: row.isNew,
              lastReviewed: row.lastReviewed,
              updatedAt: row.updatedAt,
              state: row.state ?? 'review',
              stepIndex: row.stepIndex ?? 0,
              lapses: row.lapses ?? 0,
              stability: row.stability ?? null,
              difficulty: row.difficulty ?? null,
              isSuspended: row.isSuspended ?? false,
              buriedUntil: row.buriedUntil ?? null,
              resetAt: row.resetAt ?? null
            }
          });
      }
    }

    // 3. Merge & persist incoming custom cards & overrides
    const incomingCustom = Array.isArray(body.customCards) ? body.customCards : [];
    if (incomingCustom.length > 0) {
      const cardIds = incomingCustom.map((c) => c.cardId).filter(Boolean);
      const existingRows =
        cardIds.length > 0
          ? await db
              .select()
              .from(userCustomCards)
              .where(and(eq(userCustomCards.userId, userId), inArray(userCustomCards.cardId, cardIds)))
          : [];
      const existingMap = new Map<string, UserCustomCard>(
        existingRows.map((r) => [
          r.cardId,
          {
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
          }
        ])
      );

      const winners: UserCustomCard[] = [];
      for (const c of incomingCustom) {
        if (!c.cardId) continue;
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
          createdAt: isValidNumber(c.createdAt) ? c.createdAt : serverTime,
          updatedAt: isValidNumber(c.updatedAt) ? c.updatedAt : serverTime
        };
        const prev = existingMap.get(c.cardId);
        const winner = prev ? mergeCustomCard(prev, normalized) : normalized;
        if (!prev || winner !== prev) {
          winners.push({ ...winner, updatedAt: Math.max(winner.updatedAt, serverTime) });
        }
      }

      for (const row of winners) {
        const metadata = packLexicalMetadata(row);
        await db
          .insert(userCustomCards)
          .values({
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
            metadata,
            isOverride: row.isOverride,
            isDeleted: row.isDeleted,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt
          })
          .onConflictDoUpdate({
            target: [userCustomCards.userId, userCustomCards.cardId],
            set: {
              deck: row.deck,
              word: row.word,
              pos: row.pos,
              ipa: row.ipa,
              meaning: row.meaning,
              exampleEn: row.exampleEn,
              exampleVi: row.exampleVi,
              note: row.note,
              tag: row.tag,
              metadata,
              isOverride: row.isOverride,
              isDeleted: row.isDeleted,
              createdAt: row.createdAt,
              updatedAt: row.updatedAt
            }
          });
      }
    }

    // 3b. Merge & persist incoming custom decks
    const incomingDecks = Array.isArray(body.customDecks) ? body.customDecks : [];
    if (incomingDecks.length > 0) {
      const deckIds = incomingDecks.map((d) => d?.id).filter((id): id is string => Boolean(id));
      const existingDeckRows =
        deckIds.length > 0
          ? await db
              .select()
              .from(userDecks)
              .where(and(eq(userDecks.userId, userId), inArray(userDecks.id, deckIds)))
          : [];
      const existingDeckMap = new Map<string, CustomDeck>(
        existingDeckRows.map((r) => [
          r.id,
          {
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
          }
        ])
      );

      const deckWinners: CustomDeck[] = [];
      for (const rawDeck of incomingDecks) {
        const sanitized = sanitizeCustomDeck(rawDeck, serverTime);
        if (!sanitized) continue;
        const prev = existingDeckMap.get(sanitized.id);
        const winner = prev ? mergeCustomDeck(prev, sanitized) : sanitized;
        if (!prev || winner !== prev) {
          deckWinners.push({ ...winner, updatedAt: Math.max(winner.updatedAt, serverTime) });
        }
      }

      for (const row of deckWinners) {
        await db
          .insert(userDecks)
          .values({
            userId,
            id: row.id,
            name: row.name,
            icon: row.icon,
            color: row.color,
            description: row.description,
            dailyNewLimit: row.dailyNewLimit,
            dailyReviewLimit: row.dailyReviewLimit,
            isDeleted: row.isDeleted,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt
          })
          .onConflictDoUpdate({
            target: [userDecks.userId, userDecks.id],
            set: {
              name: row.name,
              icon: row.icon,
              color: row.color,
              description: row.description,
              dailyNewLimit: row.dailyNewLimit,
              dailyReviewLimit: row.dailyReviewLimit,
              isDeleted: row.isDeleted,
              createdAt: row.createdAt,
              updatedAt: row.updatedAt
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
          rating: Math.min(4, Math.max(1, Number(l.rating) || 3)) as Rating,
          intervalAfter: Number(l.intervalAfter) || 0,
          easeAfter: Number(l.easeAfter) || 2.5,
          reviewedAt: isValidNumber(l.reviewedAt) ? l.reviewedAt : serverTime
        }));

      if (validLogs.length > 0) {
        await db.insert(reviewLogs).values(validLogs).onConflictDoNothing({ target: reviewLogs.id });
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
          const safePts = qualified
            ? VALID_BASE_POINTS.has(rawPts) && rawPts > 0
              ? rawPts
              : SKILL_BASE_POINTS[s.skill]
            : 0;
          const totalItems = Math.max(0, Math.floor(Number(s.totalItems) || 0));
          const correctItems = Math.max(
            0,
            Math.min(totalItems > 0 ? totalItems : Number.MAX_SAFE_INTEGER, Math.floor(Number(s.correctItems) || 0))
          );
          return {
            id: s.id.trim(),
            userId,
            skill: s.skill,
            studyDate: s.studyDate,
            weekKey: s.weekKey,
            totalItems,
            correctItems,
            accuracyPct: Math.max(0, Math.min(100, Math.round(Number(s.accuracyPct) || 0))),
            durationSec: Math.max(0, Math.floor(Number(s.durationSec) || 0)),
            qualified,
            basePoints: safePts,
            completedAt: isValidNumber(s.completedAt) ? s.completedAt : serverTime
          };
        });

      if (validSessions.length > 0) {
        await db
          .insert(practiceSessions)
          .values(validSessions)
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
