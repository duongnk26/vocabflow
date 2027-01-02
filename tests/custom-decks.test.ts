import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import {
  createCustomDeckId,
  isBuiltInDeckId,
  isCustomDeckId,
  normalizeDeckId,
  sanitizeCustomDeck
} from '../src/domain/customDecks';
import {
  buildPracticeQueue,
  buildStudyQueue,
  extractCustomDeckTags,
  getDeckLimits,
  inferDeck
} from '../src/domain/deckHelpers';
import { VocabFlowDB } from '../src/storage/db';
import { DEFAULT_SETTINGS } from '../src/storage/migration';
import { VocabRepository } from '../src/storage/repository';

describe('Custom Decks domain helpers', () => {
  it('validates built-in vs custom deck IDs and normalizes safely', () => {
    const id = createCustomDeckId('Cambridge 16 — Reading', 1_766_700_000_000);
    expect(id.startsWith('deck:cambridge-16-reading-')).toBe(true);
    expect(isCustomDeckId(id)).toBe(true);
    expect(isBuiltInDeckId(id)).toBe(false);
    expect(normalizeDeckId(id)).toBe(id);

    expect(isBuiltInDeckId('ielts4to6')).toBe(true);
    expect(isCustomDeckId('ielts4to6')).toBe(false);
    expect(normalizeDeckId('ielts4to6')).toBe('ielts4to6');

    expect(isBuiltInDeckId('ielts6to65')).toBe(true);
    expect(isCustomDeckId('ielts6to65')).toBe(false);
    expect(normalizeDeckId('ielts6to65')).toBe('ielts6to65');

    expect(normalizeDeckId('malicious; drop table')).toBe('oxford3000');
    expect(normalizeDeckId(null)).toBe('oxford3000');
  });

  it('sanitizes custom deck payloads and clamps limits', () => {
    const clean = sanitizeCustomDeck(
      {
        id: 'deck:writing-env-123',
        name: '  Writing Task 2  ',
        icon: '✍️',
        color: 'emerald',
        description: '  Collocations  ',
        dailyNewLimit: 999,
        dailyReviewLimit: -5,
        isDeleted: false,
        createdAt: 100,
        updatedAt: 200
      },
      500
    );
    expect(clean).toEqual({
      id: 'deck:writing-env-123',
      name: 'Writing Task 2',
      icon: '✍️',
      color: 'emerald',
      description: 'Collocations',
      dailyNewLimit: 200,
      dailyReviewLimit: 0,
      isDeleted: false,
      createdAt: 100,
      updatedAt: 200
    });

    expect(sanitizeCustomDeck({ id: 'bad-id', name: 'Test' })).toBeNull();
    expect(sanitizeCustomDeck({ id: 'deck:empty-name', name: '   ', isDeleted: false })).toBeNull();
  });

  it('respects custom deck in inferDeck and per-deck limits in getDeckLimits', () => {
    const deckId = 'deck:cambridge16-abc';
    expect(inferDeck({ deck: deckId, tag: 'Unit 1' })).toBe(deckId);

    const limits = getDeckLimits(DEFAULT_SETTINGS, deckId, [
      {
        id: deckId,
        name: 'Cambridge 16',
        icon: '📖',
        color: 'sky',
        description: '',
        dailyNewLimit: 8,
        dailyReviewLimit: 45,
        isDeleted: false,
        createdAt: 1,
        updatedAt: 1
      }
    ]);
    expect(limits).toEqual({ dailyNewLimit: 8, dailyReviewLimit: 45 });
  });
});

describe('Custom Decks repository CRUD, study queue, and Dexie v1->v2 upgrade', () => {
  let testDb: VocabFlowDB;
  let repo: VocabRepository;

  beforeEach(async () => {
    testDb = new VocabFlowDB('VocabFlowDB_custom_decks_test');
    await testDb.delete();
    await testDb.open();
    repo = new VocabRepository(testDb, STATIC_CATALOG);
    await repo.init();
  });

  it('creates, updates, populates, studies, and deletes a custom deck (both card actions)', async () => {
    const deckA = await repo.saveCustomDeck({
      name: 'Cambridge 16 — Reading',
      icon: '📖',
      color: 'emerald',
      description: 'Paraphrase & keywords',
      dailyNewLimit: 10,
      dailyReviewLimit: 50
    });

    const deckB = await repo.saveCustomDeck({
      name: 'Listening — Spelling',
      icon: '🎧',
      color: 'amber'
    });

    // Update deck A
    const updatedA = await repo.saveCustomDeck({
      id: deckA.id,
      name: 'Cambridge 16 Reading',
      dailyNewLimit: 12
    });
    expect(updatedA.id).toBe(deckA.id);
    expect(updatedA.name).toBe('Cambridge 16 Reading');
    expect(updatedA.dailyNewLimit).toBe(12);
    expect(updatedA.icon).toBe('📖');

    // Add single & bulk cards to deck A
    const savedUbiquitous = await repo.saveWord({
      deck: deckA.id,
      word: 'ubiquitous',
      pos: 'adj',
      ipa: '/juːˈbɪkwɪtəs/',
      tag: 'passage 1',
      meaning: 'có mặt ở khắp nơi',
      exampleEn: 'Smartphones have become ubiquitous.',
      exampleVi: 'Điện thoại thông minh đã trở nên phổ biến khắp nơi.',
      note: ''
    });

    await repo.bulkAddCards([
      {
        deck: deckA.id,
        word: 'ameliorate',
        meaning: 'cải thiện',
        tag: 'passage 2'
      },
      {
        deck: deckB.id,
        word: 'accommodation',
        meaning: 'chỗ ở',
        tag: 'part 1'
      }
    ]);

    const state = await repo.loadHydrated();
    expect(state.customDecks.map((d) => d.id)).toEqual([deckA.id, deckB.id]);

    const deckACards = state.cards.filter((c) => inferDeck(c) === deckA.id);
    expect(deckACards).toHaveLength(2);
    expect(extractCustomDeckTags(deckACards)).toHaveLength(2);

    const queue = buildStudyQueue({
      cards: state.cards,
      deckFilter: deckA.id,
      unitFilter: 'passage 1',
      dailyNewLimit: 12,
      dailyReviewLimit: 50,
      todayNewStudied: 0,
      now: Date.now()
    });
    expect(queue.queue).toHaveLength(1);
    expect(queue.queue[0].word).toBe('ubiquitous');

    // Record a review so practice queue also works
    await repo.recordReview(queue.queue[0], 3, Date.now(), state.cards);
    const afterReview = await repo.loadHydrated();
    const practice = buildPracticeQueue(afterReview.cards, deckA.id, 'all', 10);
    expect(practice.some((c) => c.word === 'ubiquitous')).toBe(true);

    // Delete deck A with move_to_oxford: preserves cards & progress under oxford3000
    const resMove = await repo.deleteCustomDeck(deckA.id, { cardAction: 'move_to_oxford' });
    expect(resMove.affectedCards).toBe(2);
    const afterMove = await repo.loadHydrated();
    expect(afterMove.customDecks.some((d) => d.id === deckA.id)).toBe(false);
    const movedCard = afterMove.cards.find((c) => c.id === savedUbiquitous.cardId);
    expect(movedCard?.deck).toBe('oxford3000');
    expect(movedCard?.isNew).toBe(false);

    // Delete deck B with delete_cards: soft-deletes both deck and its cards
    const resDel = await repo.deleteCustomDeck(deckB.id, { cardAction: 'delete_cards' });
    expect(resDel.affectedCards).toBe(1);
    const afterDel = await repo.loadHydrated();
    expect(afterDel.customDecks).toHaveLength(0);
    expect(afterDel.cards.some((c) => c.word === 'accommodation' && c.deck === deckB.id)).toBe(false);

    testDb.close();
  });

  it('upgrades an existing Dexie v1 database to v2 without losing any data', async () => {
    const dbName = 'VocabFlowDB_v1_to_v2_upgrade_test';
    await Dexie.delete(dbName);

    // Seed a v1-only Dexie database
    const v1 = new Dexie(dbName);
    v1.version(1).stores({
      cardProgress: 'cardId, updatedAt, nextReview',
      userCustomCards: 'cardId, deck, updatedAt, isDeleted',
      reviewLogs: 'id, cardId, reviewedAt',
      meta: 'key',
      legacySnapshots: 'id'
    });
    await v1.open();
    await v1.table('cardProgress').put({
      cardId: 'ox3k:achieve',
      repetitions: 4,
      interval: 21,
      easeFactor: 2.5,
      nextReview: 2_000_000_000_000,
      isNew: false,
      lastReviewed: 1_766_600_000_000,
      updatedAt: 1_766_600_000_000
    });
    v1.close();

    // Re-open with VocabFlowDB (v2)
    const v2 = new VocabFlowDB(dbName);
    await v2.open();
    const preserved = await v2.cardProgress.get('ox3k:achieve');
    expect(preserved?.interval).toBe(21);
    expect(await v2.customDecks.count()).toBe(0);
    v2.close();
    await Dexie.delete(dbName);
  });
});
