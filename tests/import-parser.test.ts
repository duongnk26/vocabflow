import { describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import {
  detectImportFormat,
  lookupCatalogWord,
  parseDelimitedRows,
  parseSmartImport
} from '../src/domain/importParser';

describe('importParser — format detection & RFC-4180 CSV/TSV', () => {
  it('detects pipe, tsv (Quizlet), csv, and word_list formats accurately', () => {
    expect(detectImportFormat('mitigate | làm giảm nhẹ\nalleviate | làm dịu')).toBe('pipe');
    expect(detectImportFormat('mitigate\tlàm giảm nhẹ\nalleviate\tlàm dịu')).toBe('tsv');
    expect(detectImportFormat('word,meaning\nmitigate,"làm giảm nhẹ, làm dịu"')).toBe('csv');
    expect(detectImportFormat('1. alleviate\n- deteriorate\n• urbanization')).toBe('word_list');
  });

  it('parses RFC-4180 CSV with quoted commas, escaped quotes, and UTF-8 BOM', () => {
    const raw =
      '\uFEFFWord,Meaning,Example\n"mitigate","làm giảm nhẹ, làm dịu","Policies, ""if enforced"", mitigate risk."';
    const rows = parseDelimitedRows(raw, ',');
    expect(rows).toEqual([
      ['Word', 'Meaning', 'Example'],
      ['mitigate', 'làm giảm nhẹ, làm dịu', 'Policies, "if enforced", mitigate risk.']
    ]);
  });
});

describe('importParser — Smart Import & Offline Catalog Auto-fill', () => {
  it('supports legacy pipe format and preserves user-provided meaning while enriching missing fields', () => {
    const res = parseSmartImport(
      'mitigate | giảm thiểu rủi ro\nalleviate | /əˈliːvieɪt/ | làm dịu bớt | Exercise helps alleviate stress.',
      { catalog: STATIC_CATALOG, defaultTag: 'Cambridge 18', autoFill: true }
    );

    expect(res.format).toBe('pipe');
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0].meaning).toBe('giảm thiểu rủi ro');
    expect(res.rows[0].ipa).toBeTruthy();
    expect(res.rows[0].catalogSource).toBe('ielts4to6');
    expect(res.rows[0].selected).toBe(true);

    expect(res.rows[1].meaning).toBe('làm dịu bớt');
    expect(res.rows[1].exampleEn).toBe('Exercise helps alleviate stress.');
    expect(res.rows[1].selected).toBe(true);
  });

  it('parses Quizlet TSV exports and CSV files with header row auto-mapping', () => {
    const quizlet = 'deteriorate\txấu đi, suy thoái\nsustainable\tbền vững';
    const tsvRes = parseSmartImport(quizlet, { catalog: STATIC_CATALOG, autoFill: true });
    expect(tsvRes.format).toBe('tsv');
    expect(tsvRes.rows).toHaveLength(2);
    expect(tsvRes.rows[0]).toMatchObject({
      word: 'deteriorate',
      meaning: 'xấu đi, suy thoái',
      selected: true
    });
    expect(tsvRes.rows[0].ipa).toBeTruthy();

    const csv = [
      'Term,POS,Definition,Example',
      '"obesity","noun","bệnh béo phì, thừa cân","Fast food contributes to obesity."'
    ].join('\n');
    const csvRes = parseSmartImport(csv, { catalog: STATIC_CATALOG, autoFill: true });
    expect(csvRes.format).toBe('csv');
    expect(csvRes.hasHeaderRow).toBe(true);
    expect(csvRes.rows).toHaveLength(1);
    expect(csvRes.rows[0]).toMatchObject({
      word: 'obesity',
      pos: 'noun',
      meaning: 'bệnh béo phì, thừa cân',
      exampleEn: 'Fast food contributes to obesity.',
      selected: true
    });
  });

  it('auto-fills Cambridge word-only lists including US/UK variants and flags unknown words', () => {
    const raw = ['1. alleviate', '- deteriorate', '• urbanisation', 'xyzunknownword'].join('\n');
    const res = parseSmartImport(raw, {
      catalog: STATIC_CATALOG,
      defaultTag: 'Cambridge 17',
      autoFill: true
    });

    expect(res.format).toBe('word_list');
    expect(res.rows).toHaveLength(4);

    // Known IELTS words are auto-filled and selected
    expect(res.rows[0].word).toBe('alleviate');
    expect(res.rows[0].catalogSource).toBe('ielts4to6');
    expect(res.rows[0].meaning.length).toBeGreaterThan(0);
    expect(res.rows[0].exampleEn.length).toBeGreaterThan(0);
    expect(res.rows[0].selected).toBe(true);

    // British spelling `urbanisation` matches `urbanization` in IELTS catalog
    expect(res.rows[2].word).toBe('urbanisation');
    expect(res.rows[2].catalogSource).toBe('ielts4to6');
    expect(res.rows[2].matchedHeadword).toBe('urbanization');
    expect(res.rows[2].meaning.length).toBeGreaterThan(0);
    expect(res.rows[2].selected).toBe(true);

    // Unknown word -> needsMeaning = true, selected = false
    expect(res.rows[3].word).toBe('xyzunknownword');
    expect(res.rows[3].catalogSource).toBeNull();
    expect(res.rows[3].needsMeaning).toBe(true);
    expect(res.rows[3].selected).toBe(false);

    expect(res.stats).toMatchObject({
      total: 4,
      readyToImport: 3,
      autoFilledCount: 3,
      missingMeaningCount: 1
    });
  });

  it('flags duplicates in target deck and within the same pasted batch', () => {
    const res = parseSmartImport('alleviate\nalleviate\ndeteriorate', {
      catalog: STATIC_CATALOG,
      existingWordsInDeck: ['deteriorate'],
      autoFill: true
    });

    expect(res.rows[0]).toMatchObject({
      word: 'alleviate',
      isDuplicateInBatch: false,
      isDuplicateInDeck: false,
      selected: true
    });
    expect(res.rows[1]).toMatchObject({
      word: 'alleviate',
      isDuplicateInBatch: true,
      selected: false
    });
    expect(res.rows[2]).toMatchObject({
      word: 'deteriorate',
      isDuplicateInDeck: true,
      selected: false
    });
    expect(res.stats.duplicateCount).toBe(2);
    expect(res.stats.readyToImport).toBe(1);
  });

  it('prioritizes ielts4to6 over oxford3000 when a word exists in both catalogs', () => {
    const match = lookupCatalogWord('sustainable', STATIC_CATALOG);
    expect(match).not.toBeNull();
    expect(match?.source).toBe('ielts4to6');
  });
});
