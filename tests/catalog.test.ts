import { describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';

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

  it('preserves exact deduplicated v1 Oxford 3000 offline catalog (2,052 unique entries)', () => {
    expect(STATIC_CATALOG.oxfordCards).toHaveLength(2052);
    const ids = new Set(STATIC_CATALOG.oxfordCards.map((c) => c.cardId));
    expect(ids.size).toBe(2052);
  });

  it('keeps the rich BASE_SAMPLES entry for "inevitable" (with IPA)', () => {
    const inevitable = STATIC_CATALOG.byId.get('ox3k:inevitable');
    expect(inevitable).toBeDefined();
    expect(inevitable?.ipa).toBe('/ɪnˈevɪtəbl/');
  });
});
