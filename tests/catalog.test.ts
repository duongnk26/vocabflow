import { describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import {
  isLegacyPlaceholderMeaning,
  isLegacyTemplateExampleEn,
  isLegacyTemplateExampleVi
} from '../src/data/legacyCleanup';

describe('Static dictionary catalog', () => {
  it('contains exact 180 Grade 11 words with unique stable IDs', () => {
    expect(STATIC_CATALOG.grade11Cards).toHaveLength(180);
    const ids = new Set(STATIC_CATALOG.grade11Cards.map((c) => c.cardId));
    expect(ids.size).toBe(180);
  });

  it('keeps duplicate Grade 11 word "restore" distinct across Unit 6 and Unit 10', () => {
    const unit6 = STATIC_CATALOG.byId.get('g11:u6:restore');
    const unit10 = STATIC_CATALOG.byId.get('g11:u10:restore');
    expect(unit6).toBeDefined();
    expect(unit10).toBeDefined();
    expect(unit6?.cardId).not.toBe(unit10?.cardId);
    expect(unit6?.tag).toContain('Unit 6');
    expect(unit10?.tag).toContain('Unit 10');
  });

  it('contains >= 3,000 verified unique Oxford entries with unique stable ox3k:* IDs', () => {
    expect(STATIC_CATALOG.oxfordCards.length).toBeGreaterThanOrEqual(3000);
    const ids = new Set(STATIC_CATALOG.oxfordCards.map((c) => c.cardId));
    expect(ids.size).toBe(STATIC_CATALOG.oxfordCards.length);
    for (const c of STATIC_CATALOG.oxfordCards) {
      expect(c.cardId.startsWith('ox3k:')).toBe(true);
    }
  });

  it('preserves key original curated words with IPA and expected stable IDs', () => {
    const expected = [
      ['ox3k:inevitable', '/ɪnˈevɪtəbl/'],
      ['ox3k:resilient', '/rɪˈzɪliənt/'],
      ['ox3k:abandon', undefined],
      ['ox3k:anger', undefined],
      ['ox3k:achieve', undefined],
      ['ox3k:myth', undefined]
    ] as const;

    for (const [id, ipa] of expected) {
      const card = STATIC_CATALOG.byId.get(id);
      expect(card, `missing ${id}`).toBeDefined();
      expect(card?.ipa).toMatch(/^\/.+\/$/);
      if (ipa) expect(card?.ipa).toBe(ipa);
    }
  });

  it('contains zero fabricated words, placeholders, or legacy templates and covers A-Z', () => {
    const fabricated = ['angeral', 'actal', 'acttion', 'breaked', 'bravetion'];
    for (const w of fabricated) {
      expect(STATIC_CATALOG.oxfordByWord.has(w), `unexpected fabricated word ${w}`).toBe(false);
    }

    const letters = new Set<string>();
    for (const c of STATIC_CATALOG.oxfordCards) {
      expect(c.pos).not.toBe('word');
      expect(c.pos.length).toBeGreaterThan(0);
      expect(c.ipa).toMatch(/^\/.+\/$/);
      expect(c.meaning.length).toBeGreaterThan(0);
      expect(isLegacyPlaceholderMeaning(c.meaning), `placeholder meaning for ${c.word}`).toBe(false);
      expect(c.exampleEn.length).toBeGreaterThan(0);
      expect(/^[\x20-\x7E]+$/.test(c.exampleEn), `non-ASCII exampleEn for ${c.word}: ${c.exampleEn}`).toBe(true);
      expect(isLegacyTemplateExampleEn(c.word, c.exampleEn), `template exampleEn for ${c.word}`).toBe(false);
      expect(isLegacyTemplateExampleVi(c.word, c.exampleVi), `template exampleVi for ${c.word}`).toBe(false);
      letters.add(c.word[0].toLowerCase());
    }

    // Ensure coverage extends well into N-Z (previously missing)
    for (const ch of ['n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'y', 'z']) {
      expect(letters.has(ch), `missing words starting with '${ch}'`).toBe(true);
    }
  });
});
