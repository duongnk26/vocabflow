import { createCustomCardId, type StaticCatalog } from '../data/catalogCore';
import { getLoadedCatalog } from '../data/catalogLoader';
import { extractUnitNumber } from '../data/decks';
import {
  isLegacyTemplateExampleEn,
  isLegacyTemplateExampleVi,
  isUntouchedLegacyPlaceholderCard
} from '../data/legacyCleanup';
import { createDefaultStats, getLocalDateStr } from '../domain/date';
import { inferDeck } from '../domain/deckHelpers';
import type {
  CardProgress,
  CatalogCard,
  LegacyV1Card,
  LegacyV1State,
  MigrationSource,
  UserCustomCard,
  UserSettings,
  UserStats
} from '../types/vocab';
import type { VocabFlowDB } from './db';
import { readLegacyV1State } from './legacyReader';

export const DEFAULT_SETTINGS: UserSettings = {
  accent: 'en-US',
  autoPlay: false,
  dailyNewLimit: 15,
  theme: 'system',
  studyMode: 'mixed_smart',
  spellingTolerance: 'us_uk',
  audioSource: 'online_first'
};

export interface V2MigrationBundle {
  progress: CardProgress[];
  customCards: UserCustomCard[];
  stats: UserStats;
  settings: UserSettings;
  updatedAt: number;
}

function normalizeTag(tag?: string): string {
  return String(tag || 'general').trim().replace(/^#/, '');
}

function hasCardProgress(raw: LegacyV1Card): boolean {
  const reps = Number(raw.repetitions || 0);
  const interval = Number(raw.interval || 0);
  const lastReviewed = Number(raw.lastReviewed);
  return raw.isNew === false || reps > 0 || interval > 0 || (Number.isFinite(lastReviewed) && lastReviewed > 0);
}

function matchCatalogCard(raw: LegacyV1Card, catalog: StaticCatalog): CatalogCard | null {
  const word = String(raw.word || '').trim().toLowerCase();
  if (!word) return null;

  const deck = inferDeck(raw);
  const tag = normalizeTag(raw.tag);

  if (deck === 'grade11') {
    const unit = extractUnitNumber(tag);
    if (unit) {
      const exact = catalog.grade11ByWordAndUnit.get(`${word}::u${unit}`);
      if (exact) return exact;
    }
    const matches = catalog.grade11ByWord.get(word);
    if (matches && matches.length === 1) {
      return matches[0];
    }
    // If word exists in multiple units and tag didn't specify a unit, match by meaning if possible
    if (matches && matches.length > 1) {
      const rawMeaning = String(raw.meaning || '').trim().toLowerCase();
      const byMeaning = matches.find((m) => m.meaning.trim().toLowerCase() === rawMeaning);
      if (byMeaning) return byMeaning;
      return matches[0];
    }
    return null;
  }

  return catalog.oxfordByWord.get(word) || null;
}

function isCatalogContentCustomized(raw: LegacyV1Card, catalogCard: CatalogCard): boolean {
  if (isUntouchedLegacyPlaceholderCard(raw)) {
    return false;
  }
  const norm = (s: unknown) => String(s || '').trim();
  const rawIpa = norm(raw.ipa);
  const ipaChanged = rawIpa !== '' && rawIpa !== catalogCard.ipa;

  const rawExEn = norm(raw.exampleEn);
  const exEnChanged =
    rawExEn !== '' &&
    rawExEn !== catalogCard.exampleEn &&
    !isLegacyTemplateExampleEn(catalogCard.word, rawExEn);

  const rawExVi = norm(raw.exampleVi);
  const exViChanged =
    rawExVi !== '' &&
    rawExVi !== catalogCard.exampleVi &&
    !isLegacyTemplateExampleVi(catalogCard.word, rawExVi);

  return (
    norm(raw.word) !== catalogCard.word ||
    norm(raw.pos || catalogCard.pos) !== catalogCard.pos ||
    ipaChanged ||
    norm(raw.meaning) !== catalogCard.meaning ||
    exEnChanged ||
    exViChanged ||
    norm(raw.note) !== catalogCard.note ||
    normalizeTag(raw.tag || catalogCard.tag) !== catalogCard.tag
  );
}

function pickBetterProgress(a: CardProgress, b: CardProgress): CardProgress {
  const lrA = a.lastReviewed ?? 0;
  const lrB = b.lastReviewed ?? 0;
  if (lrA !== lrB) return lrB > lrA ? b : a;
  if (a.repetitions !== b.repetitions) return b.repetitions > a.repetitions ? b : a;
  if (a.interval !== b.interval) return b.interval > a.interval ? b : a;
  return b.updatedAt > a.updatedAt ? b : a;
}

function buildCustomCardIdStableForMigration(raw: LegacyV1Card, index: number): string {
  const legacyId = String(raw.id || '').trim();
  if (legacyId && !legacyId.startsWith('g11:') && !legacyId.startsWith('ox3k:')) {
    return `custom:v1:${legacyId}`;
  }
  const created = Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : index;
  const wordSlug = String(raw.word || 'word')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `custom:v1:${wordSlug || 'word'}:${created}:${index}`;
}

/**
 * Pure conversion from LegacyV1State to normalized VocabFlowDB_v2 records.
 * Reused for BOTH automatic browser migration AND v1 JSON backup import.
 */
export function migrateV1PayloadToV2(
  legacyState: LegacyV1State,
  catalog: StaticCatalog = getLoadedCatalog(),
  now: number = Date.now()
): V2MigrationBundle {
  const baseUpdatedAt = Number.isFinite(Number(legacyState.updatedAt))
    ? Number(legacyState.updatedAt)
    : now;

  const progressMap = new Map<string, CardProgress>();
  const customCardsMap = new Map<string, UserCustomCard>();
  const seenGrade11CatalogIds = new Set<string>();
  let sawAnyGrade11Card = false;

  legacyState.cards.forEach((raw, idx) => {
    const word = String(raw?.word || '').trim();
    if (!word) return;

    const deck = inferDeck(raw);
    if (deck === 'grade11') {
      sawAnyGrade11Card = true;
    }

    const matched = matchCatalogCard(raw, catalog);
    // Drop untouched fabricated/placeholder non-words completely during v1 migration/import
    if (!matched && isUntouchedLegacyPlaceholderCard(raw)) {
      return;
    }
    const createdAt = Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : baseUpdatedAt + idx;
    const lastReviewed =
      raw.lastReviewed != null && Number.isFinite(Number(raw.lastReviewed))
        ? Number(raw.lastReviewed)
        : null;
    const cardUpdatedAt = Math.max(lastReviewed ?? 0, baseUpdatedAt);

    let targetCardId: string;

    if (matched) {
      targetCardId = matched.cardId;
      if (matched.deck === 'grade11') {
        seenGrade11CatalogIds.add(matched.cardId);
      }

      if (isCatalogContentCustomized(raw, matched)) {
        const override: UserCustomCard = {
          cardId: matched.cardId,
          deck: matched.deck,
          word: word || matched.word,
          pos: String(raw.pos || matched.pos).trim(),
          ipa: String(raw.ipa || '').trim(),
          meaning: String(raw.meaning || matched.meaning).trim(),
          exampleEn: String(raw.exampleEn || '').trim(),
          exampleVi: String(raw.exampleVi || '').trim(),
          note: String(raw.note || '').trim(),
          tag: normalizeTag(raw.tag || matched.tag),
          isOverride: true,
          isDeleted: false,
          createdAt,
          updatedAt: cardUpdatedAt
        };
        const existing = customCardsMap.get(override.cardId);
        if (!existing || override.updatedAt >= existing.updatedAt) {
          customCardsMap.set(override.cardId, override);
        }
      }
    } else {
      targetCardId = buildCustomCardIdStableForMigration(raw, idx) || createCustomCardId(word);
      customCardsMap.set(targetCardId, {
        cardId: targetCardId,
        deck,
        word,
        pos: String(raw.pos || 'noun').trim(),
        ipa: String(raw.ipa || '').trim(),
        meaning: String(raw.meaning || '').trim(),
        exampleEn: String(raw.exampleEn || '').trim(),
        exampleVi: String(raw.exampleVi || '').trim(),
        note: String(raw.note || '').trim(),
        tag: normalizeTag(raw.tag),
        isOverride: false,
        isDeleted: false,
        createdAt,
        updatedAt: cardUpdatedAt
      });
    }

    if (hasCardProgress(raw)) {
      const progress: CardProgress = {
        cardId: targetCardId,
        repetitions: Number.isFinite(Number(raw.repetitions)) ? Number(raw.repetitions) : 0,
        interval: Number.isFinite(Number(raw.interval)) ? Number(raw.interval) : 0,
        easeFactor: Number.isFinite(Number(raw.easeFactor)) ? Math.max(1.3, Number(raw.easeFactor)) : 2.5,
        nextReview: Number.isFinite(Number(raw.nextReview)) ? Number(raw.nextReview) : now,
        isNew: false,
        lastReviewed,
        updatedAt: cardUpdatedAt
      };
      const prev = progressMap.get(targetCardId);
      progressMap.set(targetCardId, prev ? pickBetterProgress(prev, progress) : progress);
    }
  });

  // Only treat missing Grade 11 seed words as explicitly deleted if v1 actually contained Grade 11 cards
  if (sawAnyGrade11Card) {
    for (const seed of catalog.grade11Cards) {
      if (!seenGrade11CatalogIds.has(seed.cardId)) {
        customCardsMap.set(seed.cardId, {
          cardId: seed.cardId,
          deck: seed.deck,
          word: seed.word,
          pos: seed.pos,
          ipa: seed.ipa,
          meaning: seed.meaning,
          exampleEn: seed.exampleEn,
          exampleVi: seed.exampleVi,
          note: seed.note,
          tag: seed.tag,
          isOverride: true,
          isDeleted: true,
          createdAt: seed.defaultOrder,
          updatedAt: baseUpdatedAt
        });
      }
    }
  }

  const rawStats = legacyState.stats;
  const streak = Math.max(0, Number(rawStats?.streak || 0));
  const todayLocal = getLocalDateStr(new Date(now));
  const rawTodayDate = rawStats?.todayDate || todayLocal;
  const isSameDay = rawTodayDate === todayLocal;

  const stats: UserStats = {
    streak,
    lastStudyDate: rawStats?.lastStudyDate || null,
    todayDate: todayLocal,
    todayNewStudied: isSameDay ? Math.max(0, Number(rawStats?.todayNewStudied || 0)) : 0,
    todayReviewedCount: isSameDay ? Math.max(0, Number(rawStats?.todayReviewedCount || 0)) : 0,
    utcMigrationGracePending: streak > 0
  };

  const rawSettings = legacyState.settings;
  const settings: UserSettings = {
    accent: rawSettings?.accent === 'en-GB' ? 'en-GB' : 'en-US',
    autoPlay: Boolean(rawSettings?.autoPlay),
    dailyNewLimit: Math.max(1, Number(rawSettings?.dailyNewLimit) || 15),
    theme:
      rawSettings?.theme === 'light' || rawSettings?.theme === 'dark' || rawSettings?.theme === 'system'
        ? rawSettings.theme
        : 'system'
  };

  return {
    progress: Array.from(progressMap.values()),
    customCards: Array.from(customCardsMap.values()),
    stats,
    settings,
    updatedAt: baseUpdatedAt
  };
}

export interface MigrationRunResult {
  ran: boolean;
  source: MigrationSource;
  migratedProgressCount: number;
  migratedCustomCount: number;
}

/**
 * Idempotent v1 -> v2 migration runner.
 * Freezes a copy of the legacy v1 payload in legacySnapshots before migrating,
 * and NEVER modifies or deletes VocabFlowDB_v1 or localStorage['vocabflow_backup_state_v1'].
 */
export async function runMigrationIfNeeded(
  db: VocabFlowDB,
  catalog: StaticCatalog = getLoadedCatalog(),
  now: number = Date.now()
): Promise<MigrationRunResult> {
  const existingMeta = await db.meta.get('migration');
  if (existingMeta && existingMeta.key === 'migration') {
    return {
      ran: false,
      source: existingMeta.source,
      migratedProgressCount: existingMeta.migratedProgressCount,
      migratedCustomCount: existingMeta.migratedCustomCount
    };
  }

  const legacyRead = await readLegacyV1State();

  if (legacyRead.chosen && legacyRead.source) {
    const bundle = migrateV1PayloadToV2(legacyRead.chosen, catalog, now);

    await db.transaction(
      'rw',
      [db.cardProgress, db.userCustomCards, db.meta, db.legacySnapshots],
      async () => {
        await db.legacySnapshots.put({
          id: 'vocabflow_v1_frozen_backup',
          source: legacyRead.source!,
          capturedAt: now,
          payload: legacyRead.chosen!
        });

        if (bundle.progress.length > 0) {
          await db.cardProgress.bulkPut(bundle.progress);
        }
        if (bundle.customCards.length > 0) {
          await db.userCustomCards.bulkPut(bundle.customCards);
        }

        await db.meta.put({
          key: 'profile',
          stats: bundle.stats,
          settings: bundle.settings,
          updatedAt: bundle.updatedAt
        });

        await db.meta.put({
          key: 'migration',
          completedAt: now,
          source: legacyRead.source!,
          v1CardCount: legacyRead.chosen!.cards.length,
          migratedProgressCount: bundle.progress.length,
          migratedCustomCount: bundle.customCards.length
        });

        // Mark migrated data dirty so first Cloud Login claims everything automatically
        await db.meta.put({
          key: 'sync',
          lastSyncedAt: null,
          userId: null,
          pendingProgressIds: bundle.progress.map((p) => p.cardId),
          pendingCustomCardIds: bundle.customCards.map((c) => c.cardId),
          pendingReviewLogIds: [],
          profileDirty: true,
          lastError: null
        });
      }
    );

    return {
      ran: true,
      source: legacyRead.source,
      migratedProgressCount: bundle.progress.length,
      migratedCustomCount: bundle.customCards.length
    };
  }

  // Fresh browser with no v1 data
  await db.transaction('rw', [db.meta], async () => {
    await db.meta.put({
      key: 'profile',
      stats: createDefaultStats(new Date(now)),
      settings: { ...DEFAULT_SETTINGS },
      updatedAt: now
    });
    await db.meta.put({
      key: 'migration',
      completedAt: now,
      source: 'fresh',
      v1CardCount: 0,
      migratedProgressCount: 0,
      migratedCustomCount: 0
    });
    await db.meta.put({
      key: 'sync',
      lastSyncedAt: null,
      userId: null,
      pendingProgressIds: [],
      pendingCustomCardIds: [],
      pendingReviewLogIds: [],
      profileDirty: false,
      lastError: null
    });
  });

  return {
    ran: true,
    source: 'fresh',
    migratedProgressCount: 0,
    migratedCustomCount: 0
  };
}
