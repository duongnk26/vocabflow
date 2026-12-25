import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import { VocabFlowDB } from '../src/storage/db';
import { VocabRepository, composeEffectiveCards } from '../src/storage/repository';
import type { CardProgress, UserCustomCard } from '../src/types/vocab';

function makeCustom(overrides: Partial<UserCustomCard> & Pick<UserCustomCard, 'cardId' | 'word' | 'meaning'>): UserCustomCard {
  return {
    deck: 'oxford3000',
    pos: 'word',
    ipa: '',
    exampleEn: '',
    exampleVi: '',
    note: '',
    tag: 'Oxford 3000: Core 3000',
    isOverride: false,
    isDeleted: false,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides
  };
}

function makeProgress(cardId: string, overrides: Partial<CardProgress> = {}): CardProgress {
  return {
    cardId,
    repetitions: 2,
    interval: 6,
    easeFactor: 2.5,
    nextReview: 2_000_000,
    isNew: false,
    lastReviewed: 1_500_000,
    updatedAt: 1_500_000,
    ...overrides
  };
}

describe('Legacy placeholder cleanup and progress preservation', () => {
  let testDb: VocabFlowDB;
  let repo: VocabRepository;

  beforeEach(async () => {
    testDb = new VocabFlowDB('VocabFlowDB_cleanup_test');
    await testDb.delete();
    await testDb.open();
    repo = new VocabRepository(testDb, STATIC_CATALOG);
    await repo.init();
  });

  it('soft-deletes untouched placeholders, remaps real-word progress, preserves edited/noted cards, and is idempotent', async () => {
    // 1. Untouched GitHub placeholder for a real Oxford word ("water") with newer progress
    const waterPlaceholder = makeCustom({
      cardId: 'custom:water:123',
      word: 'water',
      meaning: 'từ vựng thông dụng #2500 (chạm Sửa để thêm nghĩa cá nhân)'
    });
    const waterPlaceholderProg = makeProgress('custom:water:123', {
      repetitions: 4,
      interval: 15,
      lastReviewed: 2_000_000,
      updatedAt: 2_000_000
    });
    const waterCatalogProg = makeProgress('ox3k:water', {
      repetitions: 1,
      interval: 1,
      lastReviewed: 1_000_000,
      updatedAt: 1_000_000
    });

    // 2. Untouched fabricated variant placeholder ("angeral")
    const angeralPlaceholder = makeCustom({
      cardId: 'ox3k:angeral',
      word: 'angeral',
      meaning: 'dạng từ thông dụng của "anger" (#1432)',
      isOverride: true
    });

    // 3. Placeholder meaning BUT user added a personal note -> MUST preserve
    const notedCard = makeCustom({
      cardId: 'custom:noted:456',
      word: 'customnote',
      meaning: 'từ vựng thông dụng #2600 (chạm Sửa để thêm nghĩa cá nhân)',
      note: 'Ghi chú quan trọng của tôi'
    });

    // 4. Former placeholder where user edited the meaning -> MUST preserve
    const editedCard = makeCustom({
      cardId: 'custom:edited:789',
      word: 'customedited',
      meaning: 'nghĩa tự sửa rất rõ ràng'
    });

    await testDb.userCustomCards.bulkPut([
      waterPlaceholder,
      angeralPlaceholder,
      notedCard,
      editedCard
    ]);
    await testDb.cardProgress.bulkPut([waterPlaceholderProg, waterCatalogProg]);

    const first = await repo.cleanupLegacyPlaceholders(5_000_000);
    expect(first.cleanedCount).toBe(2);
    expect(first.remappedProgressCount).toBe(1);

    // Soft-deleted flags set
    expect((await testDb.userCustomCards.get('custom:water:123'))?.isDeleted).toBe(true);
    expect((await testDb.userCustomCards.get('ox3k:angeral'))?.isDeleted).toBe(true);

    // Edited and noted cards remain live
    expect((await testDb.userCustomCards.get('custom:noted:456'))?.isDeleted).toBe(false);
    expect((await testDb.userCustomCards.get('custom:edited:789'))?.isDeleted).toBe(false);

    // Progress remapped & merged (newer 15-day interval wins over older 1-day interval)
    const mergedWaterProg = await testDb.cardProgress.get('ox3k:water');
    expect(mergedWaterProg?.interval).toBe(15);
    expect(mergedWaterProg?.repetitions).toBe(4);

    // Sync dirty flags queued
    const syncMeta = await testDb.meta.get('sync');
    expect(syncMeta?.key).toBe('sync');
    if (syncMeta?.key === 'sync') {
      expect(syncMeta.pendingCustomCardIds).toContain('custom:water:123');
      expect(syncMeta.pendingCustomCardIds).toContain('ox3k:angeral');
      expect(syncMeta.pendingProgressIds).toContain('ox3k:water');
    }

    // Idempotency: second run finds nothing to clean
    const second = await repo.cleanupLegacyPlaceholders(6_000_000);
    expect(second.cleanedCount).toBe(0);
    expect(second.remappedProgressCount).toBe(0);

    testDb.close();
  });

  it('restoreDeletedCatalogDeck restores real deleted catalog cards without restoring soft-deleted placeholders', async () => {
    const deletedReal = makeCustom({
      cardId: 'ox3k:achieve',
      word: 'achieve',
      meaning: 'đạt được, giành được',
      isOverride: true,
      isDeleted: true
    });
    const deletedPlaceholder = makeCustom({
      cardId: 'ox3k:angeral',
      word: 'angeral',
      meaning: 'dạng từ thông dụng của "anger" (#1432)',
      isOverride: true,
      isDeleted: true
    });

    await testDb.userCustomCards.bulkPut([deletedReal, deletedPlaceholder]);
    const restored = await repo.restoreDeletedCatalogDeck('oxford3000');
    expect(restored).toBe(1);
    expect((await testDb.userCustomCards.get('ox3k:achieve'))?.isDeleted).toBe(false);
    expect((await testDb.userCustomCards.get('ox3k:angeral'))?.isDeleted).toBe(true);

    testDb.close();
  });

  it('composeEffectiveCards preserves user-edited overrides for removed legacy catalog IDs', () => {
    const editedLegacyOverride = makeCustom({
      cardId: 'ox3k:some-old-removed-id',
      word: 'oldword',
      meaning: 'nghĩa người dùng tự biên soạn',
      isOverride: true,
      isDeleted: false
    });
    const untouchedRemovedOverride = makeCustom({
      cardId: 'ox3k:angeral',
      word: 'angeral',
      meaning: 'dạng từ thông dụng của "anger" (#1432)',
      isOverride: true,
      isDeleted: false
    });

    const cards = composeEffectiveCards(STATIC_CATALOG, [], [
      editedLegacyOverride,
      untouchedRemovedOverride
    ]);

    expect(cards.some((c) => c.id === 'ox3k:some-old-removed-id')).toBe(true);
    expect(cards.some((c) => c.id === 'ox3k:angeral')).toBe(false);

    testDb.close();
  });
});
