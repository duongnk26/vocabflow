import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import { createBackupV2Payload, parseBackupJSON } from '../src/domain/backup';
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
    const v1Json = JSON.stringify({
      app: 'VocabFlow',
      version: 1,
      exportedAt: '2026-12-25T10:00:00.000Z',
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
          lastStudyDate: '2026-12-25',
          todayDate: '2026-12-25',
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
      note: ''
    });

    const exported = createBackupV2Payload(await repo.exportAll());
    const json = JSON.stringify(exported);
    const parsed = parseBackupJSON(json, STATIC_CATALOG);

    expect(parsed.version).toBe(2);
    await repo.applyImportedBackup(parsed, 'overwrite');
    const after = await repo.loadHydrated();
    expect(after.cards.find((c) => c.word === 'ephemeral')?.meaning).toBe('phù du, ngắn ngủi');

    testDb.close();
  });
});
