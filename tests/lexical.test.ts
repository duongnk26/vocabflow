import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import {
  formatLexicalListInput,
  hasLexicalEnrichment,
  packLexicalMetadata,
  parseLexicalListInput,
  sanitizeLexicalEnrichment,
  unpackLexicalMetadata
} from '../src/domain/lexical';
import { VocabFlowDB } from '../src/storage/db';
import { composeEffectiveCards, VocabRepository } from '../src/storage/repository';
import type { UserCustomCard } from '../src/types/vocab';

describe('Lexical Resource enrichment helpers & repository', () => {
  it('sanitizes, deduplicates, packs, and unpacks lexical metadata', () => {
    const clean = sanitizeLexicalEnrichment({
      collocations: ['  pose a threat ', 'POSE A THREAT', '', 'tackle a threat'],
      synonyms: ['mitigate', 'alleviate', 'Mitigate'],
      wordFamily: ['mitigate (v)', 'mitigation (n)'],
      bandTarget: '6.0'
    });

    expect(clean).toEqual({
      collocations: ['pose a threat', 'tackle a threat'],
      synonyms: ['mitigate', 'alleviate'],
      wordFamily: ['mitigate (v)', 'mitigation (n)'],
      bandTarget: '6.0'
    });

    const packed = packLexicalMetadata(clean);
    expect(packed).toEqual(clean);
    expect(unpackLexicalMetadata(packed)).toEqual(clean);
    expect(packLexicalMetadata({})).toBeNull();
    expect(hasLexicalEnrichment(clean)).toBe(true);
    expect(hasLexicalEnrichment({ bandTarget: '5.5' })).toBe(false);
  });

  it('parses and formats comma/semicolon/newline lists for WordModal', () => {
    const parsed = parseLexicalListInput('pose a threat, tackle a threat;\npose a threat\n  curb risk ');
    expect(parsed).toEqual(['pose a threat', 'tackle a threat', 'curb risk']);
    expect(formatLexicalListInput(parsed)).toBe('pose a threat, tackle a threat, curb risk');
  });

  it('inherits catalog lexical enrichment for pre-Phase-3A overrides and respects explicit clears', () => {
    const ieltsCard = STATIC_CATALOG.ieltsCards.find((c) => c.word === 'mitigate');
    expect(ieltsCard).toBeDefined();
    expect(ieltsCard?.collocations?.length).toBeGreaterThan(0);

    // Pre-3A override (only edited note, lexical fields are undefined)
    const legacyOverride: UserCustomCard = {
      cardId: ieltsCard!.cardId,
      deck: 'ielts4to6',
      word: ieltsCard!.word,
      pos: ieltsCard!.pos,
      ipa: ieltsCard!.ipa,
      meaning: ieltsCard!.meaning,
      exampleEn: ieltsCard!.exampleEn,
      exampleVi: ieltsCard!.exampleVi,
      note: 'My custom mnemonic',
      tag: ieltsCard!.tag,
      isOverride: true,
      isDeleted: false,
      createdAt: 100,
      updatedAt: 200
    };

    const composedLegacy = composeEffectiveCards(STATIC_CATALOG, [], [legacyOverride]);
    const effectiveLegacy = composedLegacy.find((c) => c.id === ieltsCard!.cardId);
    expect(effectiveLegacy?.note).toBe('My custom mnemonic');
    expect(effectiveLegacy?.collocations).toEqual(ieltsCard!.collocations);
    expect(effectiveLegacy?.synonyms).toEqual(ieltsCard!.synonyms);
    expect(effectiveLegacy?.bandTarget).toBe(ieltsCard!.bandTarget);

    // Explicit Phase 3A override clearing collocations & bandTarget
    const explicitClear: UserCustomCard = {
      ...legacyOverride,
      collocations: [],
      bandTarget: null,
      updatedAt: 300
    };
    const composedClear = composeEffectiveCards(STATIC_CATALOG, [], [explicitClear]);
    const effectiveClear = composedClear.find((c) => c.id === ieltsCard!.cardId);
    expect(effectiveClear?.collocations).toEqual([]);
    expect(effectiveClear?.bandTarget).toBeUndefined();
    expect(effectiveClear?.synonyms).toEqual(ieltsCard!.synonyms);
  });

  describe('Repository persistence', () => {
    let testDb: VocabFlowDB;
    let repo: VocabRepository;

    beforeEach(async () => {
      testDb = new VocabFlowDB('VocabFlowDB_lexical_test');
      await testDb.delete();
      await testDb.open();
      repo = new VocabRepository(testDb, STATIC_CATALOG);
      await repo.init();
    });

    it('persists lexical enrichment on saveWord and preserves it on soft delete', async () => {
      const saved = await repo.saveWord({
        word: 'alleviate',
        pos: 'verb',
        ipa: '/əˈliːvieɪt/',
        tag: 'IELTS: Environment & Climate',
        meaning: 'làm giảm nhẹ',
        exampleEn: 'Green spaces alleviate urban heat.',
        exampleVi: 'Không gian xanh làm giảm nhiệt độ đô thị.',
        note: '',
        collocations: ['alleviate poverty', 'alleviate traffic congestion'],
        synonyms: ['ease', 'relieve', 'mitigate'],
        wordFamily: ['alleviate (v)', 'alleviation (n)'],
        bandTarget: '6.0'
      });

      const hydrated = await repo.loadHydrated();
      const card = hydrated.cards.find((c) => c.id === saved.cardId);
      expect(card?.collocations).toEqual(['alleviate poverty', 'alleviate traffic congestion']);
      expect(card?.synonyms).toEqual(['ease', 'relieve', 'mitigate']);
      expect(card?.wordFamily).toEqual(['alleviate (v)', 'alleviation (n)']);
      expect(card?.bandTarget).toBe('6.0');

      await repo.deleteCard(card!);
      const rawDeleted = await testDb.userCustomCards.get(saved.cardId);
      expect(rawDeleted?.isDeleted).toBe(true);
      expect(rawDeleted?.collocations).toEqual(['alleviate poverty', 'alleviate traffic congestion']);

      testDb.close();
    });
  });
});
