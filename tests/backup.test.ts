import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import { createBackupV2Payload, parseBackupJSON } from '../src/domain/backup';
import { getStudyDateStr } from '../src/domain/date';
import { VocabFlowDB } from '../src/storage/db';
import { VocabRepository } from '../src/storage/repository';

describe('Backup export/import (v1 & v2 compatibility)', () => {
  let testDb: VocabFlowDB;
  let repo: VocabRepository;

  beforeEach(async () => {
    testDb = new VocabFlowDB('VocabFlowDB_backup_test');
    await testDb.delete();
    await testDb.open();
    repo = new VocabRepository(testDb, STATIC_CATALOG);
    await repo.init();
  });

  it('parses a legacy v1 JSON backup and preserves streak + card progress', async () => {
    const todayStr = getStudyDateStr(new Date());
    const v1Json = JSON.stringify({
      app: 'VocabFlow',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: {
        cards: [
          {
            word: 'resilient',
            pos: 'adj',
            ipa: '/rɪˈzɪliənt/',
            meaning: 'kiên cường, có khả năng phục hồi nhanh',
            exampleEn: 'Children are often very resilient and adapt quickly to change.',
            exampleVi: 'Trẻ em thường rất kiên cường và thích nghi nhanh với sự thay đổi.',
            tag: 'Oxford 3000: B2',
            deck: 'oxford3000',
            repetitions: 5,
            interval: 30,
            easeFactor: 2.6,
            nextReview: 1_800_000_000_000,
            isNew: false,
            lastReviewed: 1_766_600_000_000
          },
          {
            word: 'wanderlust',
            pos: 'noun',
            ipa: '',
            meaning: 'niềm đam mê xê dịch',
            tag: 'travel',
            deck: 'oxford3000',
            repetitions: 1,
            interval: 1,
            easeFactor: 2.5,
            nextReview: 1_766_700_000_000,
            isNew: false,
            lastReviewed: 1_766_610_000_000
          }
        ],
        stats: {
          streak: 32,
          lastStudyDate: todayStr,
          todayDate: todayStr,
          todayNewStudied: 5,
          todayReviewedCount: 12
        }
      }
    });

    const parsed = parseBackupJSON(v1Json, STATIC_CATALOG, 1_766_650_000_000);
    expect(parsed.version).toBe(1);
    expect(parsed.stats.streak).toBe(32);
    expect(parsed.progress.some((p) => p.cardId === 'ox3k:resilient' && p.interval === 30)).toBe(true);
    expect(parsed.customCards.some((c) => c.word === 'wanderlust')).toBe(true);

    await repo.applyImportedBackup(parsed, 'merge');
    const state = await repo.loadHydrated();
    expect(state.stats.streak).toBe(32);
    expect(state.cards.find((c) => c.id === 'ox3k:resilient')?.interval).toBe(30);
    expect(state.cards.find((c) => c.word === 'wanderlust')?.meaning).toBe('niềm đam mê xê dịch');

    testDb.close();
  });

  it('round-trips a v2 JSON backup in overwrite mode', async () => {
    await repo.saveWord({
      word: 'ephemeral',
      pos: 'adj',
      ipa: '/ɪˈfemərəl/',
      tag: 'ielts',
      meaning: 'phù du, ngắn ngủi',
      exampleEn: 'Fame is ephemeral.',
      exampleVi: 'Danh tiếng chỉ là phù du.',
      note: '',
      collocations: ['ephemeral fame', 'ephemeral trend'],
      synonyms: ['fleeting', 'short-lived'],
      wordFamily: ['ephemeral (adj)', 'ephemerally (adv)'],
      bandTarget: '6.0'
    });

    const exported = createBackupV2Payload(await repo.exportAll());
    const json = JSON.stringify(exported);
    const parsed = parseBackupJSON(json, STATIC_CATALOG);

    expect(parsed.version).toBe(2);
    await repo.applyImportedBackup(parsed, 'overwrite');
    const after = await repo.loadHydrated();
    const restored = after.cards.find((c) => c.word === 'ephemeral');
    expect(restored?.meaning).toBe('phù du, ngắn ngủi');
    expect(restored?.collocations).toEqual(['ephemeral fame', 'ephemeral trend']);
    expect(restored?.synonyms).toEqual(['fleeting', 'short-lived']);
    expect(restored?.bandTarget).toBe('6.0');

    testDb.close();
  });

  it('cleans legacy placeholders and remaps real-word progress when importing a v2 backup', async () => {
    const now = Date.now();
    const todayStr = getStudyDateStr(new Date(now));
    const yesterdayStr = getStudyDateStr(new Date(now), undefined, -1);
    const v2Backup = JSON.stringify({
      app: 'VocabFlow',
      version: 2,
      exportedAt: new Date(now).toISOString(),
      data: {
        stats: {
          streak: 33,
          lastStudyDate: yesterdayStr,
          todayDate: todayStr,
          todayNewStudied: 0,
          todayReviewedCount: 0
        },
        settings: {
          accent: 'en-US',
          autoPlay: false,
          dailyNewLimit: 15,
          theme: 'system'
        },
        progress: [
          {
            cardId: 'custom:water:old',
            repetitions: 3,
            interval: 12,
            easeFactor: 2.5,
            nextReview: now + 86_400_000,
            isNew: false,
            lastReviewed: now - 1000,
            updatedAt: now - 1000
          }
        ],
        customCards: [
          {
            cardId: 'custom:water:old',
            deck: 'oxford3000',
            word: 'water',
            pos: 'word',
            ipa: '',
            meaning: 'từ vựng thông dụng #2501 (chạm Sửa để thêm nghĩa cá nhân)',
            exampleEn: 'Commonly used word in English: "water".',
            exampleVi: 'Từ tiếng Anh thông dụng: "water".',
            note: '',
            tag: 'Oxford 3000: Core 3000',
            isOverride: false,
            isDeleted: false,
            createdAt: 100,
            updatedAt: now - 1000
          },
          {
            cardId: 'custom:angeral:old',
            deck: 'oxford3000',
            word: 'angeral',
            pos: 'word',
            ipa: '',
            meaning: 'dạng từ thông dụng của "anger" (#1432)',
            exampleEn: 'The word "angeral" often appears in everyday English.',
            exampleVi: 'Từ "angeral" thường xuất hiện trong tiếng Anh hằng ngày.',
            note: '',
            tag: 'Oxford 3000: A1-A2',
            isOverride: false,
            isDeleted: false,
            createdAt: 200,
            updatedAt: now - 1000
          }
        ],
        reviewLogs: []
      }
    });

    const parsed = parseBackupJSON(v2Backup, STATIC_CATALOG, now);
    await repo.applyImportedBackup(parsed, 'overwrite');
    const after = await repo.loadHydrated();

    expect(after.stats.streak).toBe(33);
    expect(after.cards.some((c) => c.word === 'angeral')).toBe(false);
    expect(after.cards.filter((c) => c.word === 'water')).toHaveLength(1);
    expect(after.cards.find((c) => c.id === 'ox3k:water')?.interval).toBe(12);

    testDb.close();
  });

  it('round-trips customDecks and custom-deck cards in v2 backup (overwrite & merge)', async () => {
    const deck = await repo.saveCustomDeck({
      name: 'Cambridge 16 — Reading',
      icon: '📖',
      color: 'emerald',
      description: 'Test 1-4',
      dailyNewLimit: 10,
      dailyReviewLimit: 50
    });

    // Even if "mitigate" exists in ielts4to6, adding it to a custom deck must survive backup merge
    await repo.saveWord({
      deck: deck.id,
      word: 'mitigate',
      pos: 'verb',
      ipa: '/ˈmɪtɪɡeɪt/',
      tag: 'test 1',
      meaning: 'làm giảm nhẹ (Cambridge 16)',
      exampleEn: 'Steps to mitigate climate change.',
      exampleVi: 'Các bước giảm nhẹ biến đổi khí hậu.',
      note: ''
    });

    const exported = createBackupV2Payload(await repo.exportAll());
    const json = JSON.stringify(exported);
    const parsed = parseBackupJSON(json, STATIC_CATALOG);

    expect(parsed.customDecks).toHaveLength(1);
    expect(parsed.customDecks[0].name).toBe('Cambridge 16 — Reading');

    // Import into a fresh DB via merge mode
    const freshDb = new VocabFlowDB('VocabFlowDB_backup_custom_decks_merge');
    await freshDb.delete();
    await freshDb.open();
    const freshRepo = new VocabRepository(freshDb, STATIC_CATALOG);
    await freshRepo.init();

    await freshRepo.applyImportedBackup(parsed, 'merge');
    const hydrated = await freshRepo.loadHydrated();
    expect(hydrated.customDecks).toHaveLength(1);
    expect(hydrated.customDecks[0].id).toBe(deck.id);
    expect(
      hydrated.cards.some((c) => c.deck === deck.id && c.word === 'mitigate')
    ).toBe(true);

    freshDb.close();
    testDb.close();
  });

  it('rounds decimal nextReview timestamps when parsing a v2 backup JSON', () => {
    const v2Json = JSON.stringify({
      app: 'VocabFlow',
      version: 2,
      exportedAt: new Date().toISOString(),
      data: {
        stats: {
          streak: 3,
          lastStudyDate: '2026-12-30',
          todayDate: '2026-12-30',
          todayNewStudied: 0,
          todayReviewedCount: 0
        },
        settings: {
          accent: 'en-US',
          autoPlay: false,
          dailyNewLimit: 15,
          theme: 'system'
        },
        progress: [
          {
            cardId: 'ox3k:abstract',
            repetitions: 3,
            interval: 11.374646400000005,
            easeFactor: 2.05,
            nextReview: 1798247255572.96,
            isNew: false,
            lastReviewed: 1797264486124.4,
            updatedAt: 1798735236845.8
          }
        ],
        customCards: [],
        reviewLogs: []
      }
    });

    const parsed = parseBackupJSON(v2Json, STATIC_CATALOG, 1798735999000);
    expect(parsed.progress[0].nextReview).toBe(1798247255573);
    expect(Number.isInteger(parsed.progress[0].nextReview)).toBe(true);
    expect(parsed.progress[0].lastReviewed).toBe(1797264486124);
    expect(parsed.progress[0].updatedAt).toBe(1798735236846);
  });
});
