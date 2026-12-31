import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import { VocabFlowDB } from '../src/storage/db';
import {
  LEGACY_DB_NAME,
  LEGACY_LOCAL_STORAGE_KEY,
  LEGACY_RECORD_KEY,
  LEGACY_STORE_NAME,
  pickFresherLegacyState
} from '../src/storage/legacyReader';
import { runMigrationIfNeeded } from '../src/storage/migration';
import { composeEffectiveCards } from '../src/storage/repository';
import type { LegacyV1State } from '../src/types/vocab';

async function seedLegacyIndexedDB(payload: LegacyV1State): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.open(LEGACY_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
        db.createObjectStore(LEGACY_STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(LEGACY_STORE_NAME, 'readwrite');
      tx.objectStore(LEGACY_STORE_NAME).put({ id: LEGACY_RECORD_KEY, ...payload });
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  });
}

async function readLegacyIDBDirect(): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const req = indexedDB.open(LEGACY_DB_NAME, 1);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(LEGACY_STORE_NAME, 'readonly');
      const getReq = tx.objectStore(LEGACY_STORE_NAME).get(LEGACY_RECORD_KEY);
      getReq.onsuccess = () => {
        db.close();
        resolve(getReq.result || null);
      };
    };
    req.onerror = () => resolve(null);
  });
}

async function deleteDB(name: string): Promise<void> {
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

function build32DayUserState(updatedAt: number, streak = 32): LegacyV1State {
  const grade11Cards = STATIC_CATALOG.grade11Cards.map((c) => {
    if (c.cardId === 'g11:u6:restore') {
      return {
        id: 'card_restore_u6',
        deck: c.deck,
        word: c.word,
        pos: c.pos,
        ipa: c.ipa,
        meaning: c.meaning,
        exampleEn: c.exampleEn,
        exampleVi: c.exampleVi,
        note: 'Ghi chú di sản',
        tag: c.tag,
        repetitions: 4,
        interval: 21,
        easeFactor: 2.6,
        nextReview: updatedAt + 21 * 86_400_000,
        isNew: false,
        lastReviewed: updatedAt - 10_000,
        createdAt: c.defaultOrder
      };
    }
    if (c.cardId === 'g11:u10:restore') {
      return {
        id: 'card_restore_u10',
        deck: c.deck,
        word: c.word,
        pos: c.pos,
        ipa: c.ipa,
        meaning: c.meaning,
        exampleEn: c.exampleEn,
        exampleVi: c.exampleVi,
        note: '',
        tag: c.tag,
        repetitions: 1,
        interval: 1,
        easeFactor: 2.5,
        nextReview: updatedAt + 86_400_000,
        isNew: false,
        lastReviewed: updatedAt - 5_000,
        createdAt: c.defaultOrder
      };
    }
    return {
      id: `v1_${c.cardId}`,
      deck: c.deck,
      word: c.word,
      pos: c.pos,
      ipa: c.ipa,
      meaning: c.meaning,
      exampleEn: c.exampleEn,
      exampleVi: c.exampleVi,
      note: '',
      tag: c.tag,
      repetitions: 0,
      interval: 0,
      easeFactor: 2.5,
      nextReview: updatedAt,
      isNew: true,
      lastReviewed: null,
      createdAt: c.defaultOrder
    };
  });

  const resilientCard = STATIC_CATALOG.byId.get('ox3k:resilient')!;
  const oxfordSample = [
    resilientCard,
    ...STATIC_CATALOG.oxfordCards.filter((c) => c.cardId !== 'ox3k:resilient').slice(0, 9)
  ];
  const oxfordCards = oxfordSample.map((c) => ({
    id: `v1_${c.cardId}`,
    deck: c.deck,
    word: c.word,
    pos: c.pos,
    ipa: c.ipa,
    meaning: c.cardId === 'ox3k:resilient' ? 'bền bỉ (nghĩa tự sửa)' : c.meaning,
    exampleEn: c.exampleEn,
    exampleVi: c.exampleVi,
    note: '',
    tag: c.tag,
    repetitions: c.cardId === 'ox3k:resilient' ? 3 : 0,
    interval: c.cardId === 'ox3k:resilient' ? 14 : 0,
    easeFactor: 2.5,
    nextReview: updatedAt + 86_400_000,
    isNew: c.cardId !== 'ox3k:resilient',
    lastReviewed: c.cardId === 'ox3k:resilient' ? updatedAt - 2_000 : null,
    createdAt: c.defaultOrder
  }));

  const customCard = {
    id: 'card_user_custom_1',
    deck: 'oxford3000',
    word: 'serendipity',
    pos: 'noun',
    ipa: '/ˌserənˈdɪpəti/',
    meaning: 'sự tình cờ may mắn',
    exampleEn: 'Finding this book was pure serendipity.',
    exampleVi: 'Tìm thấy cuốn sách này thật là tình cờ may mắn.',
    note: 'Tự thêm ngày thứ 10',
    tag: 'ielts',
    repetitions: 2,
    interval: 6,
    easeFactor: 2.5,
    nextReview: updatedAt + 6 * 86_400_000,
    isNew: false,
    lastReviewed: updatedAt - 1_000,
    createdAt: 1_700_000_000_000
  };

  return {
    cards: [...grade11Cards, ...oxfordCards, customCard],
    stats: {
      streak,
      lastStudyDate: '2026-12-25',
      todayDate: '2026-12-25',
      todayNewStudied: 8,
      todayReviewedCount: 24
    },
    settings: {
      accent: 'en-GB',
      autoPlay: true,
      dailyNewLimit: 25,
      theme: 'dark'
    },
    updatedAt
  };
}

function installMemoryLocalStorage(): void {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    }
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true
  });
}

describe('Zero-breakage v1 -> v2 migration', () => {
  beforeEach(async () => {
    installMemoryLocalStorage();
    localStorage.clear();
    await deleteDB(LEGACY_DB_NAME);
    await deleteDB('VocabFlowDB_v2_test');
  });

  it('migrates 32-day user losslessly, keeps both restore cards distinct, freezes snapshot, and leaves v1 untouched', async () => {
    const v1State = build32DayUserState(1_766_680_000_000, 32);
    await seedLegacyIndexedDB(v1State);
    localStorage.setItem(LEGACY_LOCAL_STORAGE_KEY, JSON.stringify(v1State));

    const v2Db = new VocabFlowDB('VocabFlowDB_v2_test');
    const result = await runMigrationIfNeeded(v2Db, STATIC_CATALOG, 1_766_685_000_000);

    expect(result.ran).toBe(true);
    expect(result.source).toBe('indexeddb');

    // Profile & streak preserved with UTC grace flag
    const profile = await v2Db.meta.get('profile');
    expect(profile?.key).toBe('profile');
    if (profile?.key === 'profile') {
      expect(profile.stats.streak).toBe(32);
      expect(profile.stats.utcMigrationGracePending).toBe(true);
      expect(profile.settings.accent).toBe('en-GB');
      expect(profile.settings.dailyNewLimit).toBe(25);
      expect(profile.settings.autoPlay).toBe(true);
      expect(profile.settings.theme).toBe('dark');
    }

    // Both duplicate "restore" cards preserved with distinct progress
    const u6Progress = await v2Db.cardProgress.get('g11:u6:restore');
    const u10Progress = await v2Db.cardProgress.get('g11:u10:restore');
    expect(u6Progress?.interval).toBe(21);
    expect(u6Progress?.repetitions).toBe(4);
    expect(u10Progress?.interval).toBe(1);
    expect(u10Progress?.repetitions).toBe(1);

    // Customized catalog card stored as override
    const resilientOverride = await v2Db.userCustomCards.get('ox3k:resilient');
    expect(resilientOverride?.isOverride).toBe(true);
    expect(resilientOverride?.meaning).toBe('bền bỉ (nghĩa tự sửa)');

    // Manually added custom word preserved with progress
    const allCustom = await v2Db.userCustomCards.toArray();
    const serendipity = allCustom.find((c) => c.word === 'serendipity');
    expect(serendipity).toBeDefined();
    expect(serendipity?.isOverride).toBe(false);
    const serendipityProgress = await v2Db.cardProgress.get(serendipity!.cardId);
    expect(serendipityProgress?.interval).toBe(6);

    // Effective cards composition shows customized meaning + custom card
    const effective = composeEffectiveCards(
      STATIC_CATALOG,
      await v2Db.cardProgress.toArray(),
      allCustom
    );
    expect(effective.find((c) => c.id === 'ox3k:resilient')?.meaning).toBe('bền bỉ (nghĩa tự sửa)');
    expect(effective.find((c) => c.word === 'serendipity')).toBeDefined();

    // Frozen backup snapshot exists
    const frozen = await v2Db.legacySnapshots.get('vocabflow_v1_frozen_backup');
    expect(frozen).toBeDefined();
    expect(frozen?.payload.stats?.streak).toBe(32);

    // Legacy v1 IndexedDB & localStorage remain completely intact
    expect(localStorage.getItem(LEGACY_LOCAL_STORAGE_KEY)).not.toBeNull();
    const idbStillThere = await readLegacyIDBDirect();
    expect(idbStillThere).not.toBeNull();
    expect((idbStillThere?.stats as { streak: number }).streak).toBe(32);

    // Idempotency: running again does nothing
    const secondRun = await runMigrationIfNeeded(v2Db, STATIC_CATALOG, 1_766_690_000_000);
    expect(secondRun.ran).toBe(false);

    v2Db.close();
  });

  it('picks localStorage when localStorage is newer than IndexedDB, and vice versa', () => {
    const older = build32DayUserState(1000, 31);
    const newer = build32DayUserState(2000, 32);

    const lsWins = pickFresherLegacyState(older, newer);
    expect(lsWins.source).toBe('localstorage');
    expect(lsWins.chosen?.stats?.streak).toBe(32);

    const idbWins = pickFresherLegacyState(newer, older);
    expect(idbWins.source).toBe('indexeddb');
    expect(idbWins.chosen?.stats?.streak).toBe(32);
  });

  it('does NOT create a blank VocabFlowDB_v1 on a fresh browser', async () => {
    const v2Db = new VocabFlowDB('VocabFlowDB_v2_test');
    const result = await runMigrationIfNeeded(v2Db, STATIC_CATALOG, 1_766_685_000_000);
    expect(result.ran).toBe(true);
    expect(result.source).toBe('fresh');

    const databases = await indexedDB.databases();
    expect(databases.some((d) => d.name === LEGACY_DB_NAME)).toBe(false);

    v2Db.close();
  });

  it('drops untouched fabricated v1 words, remaps real-word placeholder progress, preserves manual edits, and upgrades template-only curated entries', async () => {
    const now = 1_766_685_000_000;
    const v1State: LegacyV1State = {
      cards: [
        // 1. Fabricated non-word with SM-2 progress -> must be dropped completely
        {
          id: 'v1_angeral',
          deck: 'oxford3000',
          word: 'angeral',
          pos: 'word',
          ipa: '',
          meaning: 'dạng từ thông dụng của "anger" (#1432)',
          exampleEn: 'The word "angeral" often appears in everyday English.',
          exampleVi: 'Từ "angeral" thường xuất hiện trong tiếng Anh hằng ngày.',
          note: '',
          tag: 'Oxford 3000: A1-A2',
          repetitions: 3,
          interval: 10,
          easeFactor: 2.5,
          nextReview: now + 86_400_000,
          isNew: false,
          lastReviewed: now - 5_000,
          createdAt: 100
        },
        // 2. Placeholder for a REAL Oxford word ("water") with progress -> remap progress, no override
        {
          id: 'v1_water',
          deck: 'oxford3000',
          word: 'water',
          pos: 'word',
          ipa: '',
          meaning: 'từ vựng thông dụng #2500 (chạm Sửa để thêm nghĩa cá nhân)',
          exampleEn: 'Commonly used word in English: "water".',
          exampleVi: 'Từ tiếng Anh thông dụng: "water".',
          note: '',
          tag: 'Oxford 3000: Core 3000',
          repetitions: 2,
          interval: 6,
          easeFactor: 2.5,
          nextReview: now + 86_400_000,
          isNew: false,
          lastReviewed: now - 4_000,
          createdAt: 200
        },
        // 3. User manually edited meaning of an old placeholder -> preserve override
        {
          id: 'v1_angertion_edited',
          deck: 'oxford3000',
          word: 'angertion',
          pos: 'word',
          ipa: '',
          meaning: 'nghĩa tự sửa bởi người dùng',
          exampleEn: 'My own sentence.',
          exampleVi: '',
          note: '',
          tag: 'Oxford 3000: B1',
          repetitions: 1,
          interval: 1,
          easeFactor: 2.5,
          nextReview: now + 86_400_000,
          isNew: false,
          lastReviewed: now - 3_000,
          createdAt: 300
        },
        // 4. Existing curated extended word ("abandon") with blank IPA & old v1 template examples -> NO override, upgrade cleanly
        {
          id: 'v1_abandon',
          deck: 'oxford3000',
          word: 'abandon',
          pos: 'verb',
          ipa: '',
          meaning: 'từ bỏ, bỏ rơi',
          exampleEn: 'We should abandon this carefully in daily practice.',
          exampleVi: 'Ví dụ minh họa cho từ "abandon" (từ bỏ, bỏ rơi).',
          note: '',
          tag: 'Oxford 3000: A1-A2',
          repetitions: 5,
          interval: 30,
          easeFactor: 2.6,
          nextReview: now + 30 * 86_400_000,
          isNew: false,
          lastReviewed: now - 2_000,
          createdAt: 400
        }
      ],
      stats: {
        streak: 33,
        lastStudyDate: '2026-12-25',
        todayDate: '2026-12-25',
        todayNewStudied: 4,
        todayReviewedCount: 10
      },
      updatedAt: now - 1000
    };

    await seedLegacyIndexedDB(v1State);
    const v2Db = new VocabFlowDB('VocabFlowDB_v2_test');
    await runMigrationIfNeeded(v2Db, STATIC_CATALOG, now);

    // Streak preserved
    const profile = await v2Db.meta.get('profile');
    expect(profile?.key === 'profile' ? profile.stats.streak : -1).toBe(33);

    // Fabricated angeral dropped completely (no custom card, no progress)
    const customRows = await v2Db.userCustomCards.toArray();
    expect(customRows.some((c) => c.word === 'angeral')).toBe(false);
    expect(await v2Db.cardProgress.get('ox3k:angeral')).toBeUndefined();

    // Real word "water" kept clean catalog content AND received progress
    expect(customRows.some((c) => c.cardId === 'ox3k:water')).toBe(false);
    const waterProg = await v2Db.cardProgress.get('ox3k:water');
    expect(waterProg?.interval).toBe(6);

    // User-edited entry preserved
    expect(customRows.some((c) => c.word === 'angertion' && c.meaning === 'nghĩa tự sửa bởi người dùng')).toBe(true);

    // Curated "abandon" did NOT create an override, so it gets upgraded IPA & example while keeping SM-2 progress
    expect(customRows.some((c) => c.cardId === 'ox3k:abandon')).toBe(false);
    const abandonProg = await v2Db.cardProgress.get('ox3k:abandon');
    expect(abandonProg?.interval).toBe(30);

    const effective = composeEffectiveCards(
      STATIC_CATALOG,
      await v2Db.cardProgress.toArray(),
      customRows
    );
    const abandonCard = effective.find((c) => c.id === 'ox3k:abandon');
    expect(abandonCard?.ipa).toMatch(/^\/.+\/$/);
    expect(abandonCard?.exampleEn).not.toContain('daily practice');

    v2Db.close();
  });

  it('rounds decimal v1 nextReview timestamps to integers during migration', async () => {
    const v1State: LegacyV1State = {
      cards: [
        {
          id: 'v1_abstract',
          deck: 'oxford3000',
          word: 'abstract',
          pos: 'adj',
          ipa: '/ˈæbstrækt/',
          meaning: 'trừu tượng',
          tag: 'Oxford 3000: B2',
          repetitions: 3,
          interval: 11.374646400000005,
          easeFactor: 2.05,
          nextReview: 1798247255572.96,
          isNew: false,
          lastReviewed: 1797264486124,
          createdAt: 100
        }
      ],
      updatedAt: 1798735236845.4
    };

    await seedLegacyIndexedDB(v1State);
    const v2Db = new VocabFlowDB('VocabFlowDB_v2_test');
    await runMigrationIfNeeded(v2Db, STATIC_CATALOG, 1798735999000);

    const prog = await v2Db.cardProgress.get('ox3k:abstract');
    expect(prog?.nextReview).toBe(1798247255573);
    expect(Number.isInteger(prog?.nextReview)).toBe(true);
    expect(Number.isInteger(prog?.updatedAt)).toBe(true);

    v2Db.close();
  });
});
