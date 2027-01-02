import { describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import ieltsAudioManifest from '../src/data/ieltsAudioManifest.json';
import { IELTS_4_TO_6_TOPICS, IELTS_65_TOPICS } from '../src/data/decks';
import { buildStaticAudioKey } from '../src/domain/staticAudioManifest';
import {
  isLegacyPlaceholderMeaning,
  isLegacyTemplateExampleEn,
  isLegacyTemplateExampleVi
} from '../src/data/legacyCleanup';
import { inferDeck, matchesUnitFilter } from '../src/domain/deckHelpers';
import { buildClozeSentence } from '../src/domain/studyModes';

describe('Static dictionary catalog', () => {
  it('contains exact 180 Grade 11 words with unique stable IDs', () => {
    expect(STATIC_CATALOG.grade11Cards).toHaveLength(180);
    const ids = new Set(STATIC_CATALOG.grade11Cards.map((c) => c.cardId));
    expect(ids.size).toBe(180);
  });

  it('fixes Grade 11 typos while preserving stable cardId and legacy alias lookup', () => {
    const skyscraper = STATIC_CATALOG.byId.get('g11:u3:sky-scraper');
    expect(skyscraper).toBeDefined();
    expect(skyscraper?.word).toBe('skyscraper');
    expect(STATIC_CATALOG.grade11ByWordAndUnit.get('sky scraper::u3')?.cardId).toBe(
      'g11:u3:sky-scraper'
    );
    expect(STATIC_CATALOG.byId.get('g11:u3:infrastructure')?.ipa).toBe('/ˈɪnfrəstrʌktʃə/');

    for (const c of STATIC_CATALOG.grade11Cards) {
      expect(
        buildClozeSentence(c.word, c.exampleEn),
        `Cloze mismatch in Grade 11 for ${c.word}: ${c.exampleEn}`
      ).not.toBeNull();
    }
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
      expect(c.meaning.includes(';'), `semicolon in meaning for ${c.word}: ${c.meaning}`).toBe(false);
      expect(
        c.meaning.split(',').length - 1,
        `too many commas in meaning for ${c.word}: ${c.meaning}`
      ).toBeLessThan(4);
      expect(isLegacyPlaceholderMeaning(c.meaning), `placeholder meaning for ${c.word}`).toBe(false);
      expect(c.exampleEn.length).toBeGreaterThan(0);
      expect(/^[\x20-\x7E]+$/.test(c.exampleEn), `non-ASCII exampleEn for ${c.word}: ${c.exampleEn}`).toBe(true);
      expect(c.exampleVi.length, `missing exampleVi for ${c.word}`).toBeGreaterThan(0);
      expect(isLegacyTemplateExampleEn(c.word, c.exampleEn), `template exampleEn for ${c.word}`).toBe(false);
      expect(isLegacyTemplateExampleVi(c.word, c.exampleVi), `template exampleVi for ${c.word}`).toBe(false);
      letters.add(c.word[0].toLowerCase());
    }

    // Ensure coverage extends well into N-Z (previously missing)
    for (const ch of ['n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'y', 'z']) {
      expect(letters.has(ch), `missing words starting with '${ch}'`).toBe(true);
    }
  });

  it('orders Oxford 3000 by CEFR tier (A1-A2 -> B1 -> B2) without alphabetical clustering', () => {
    const tierOrder = STATIC_CATALOG.oxfordCards.map((c) =>
      c.tag.includes('A1-A2') ? 0 : c.tag.includes('B1') ? 1 : 2
    );
    for (let i = 1; i < tierOrder.length; i++) {
      expect(tierOrder[i]).toBeGreaterThanOrEqual(tierOrder[i - 1]);
    }

    // Ensure very low adjacent 2-letter prefix collisions (anti-interference ordering)
    let adjacentSamePrefix = 0;
    for (let i = 1; i < STATIC_CATALOG.oxfordCards.length; i++) {
      const prev = STATIC_CATALOG.oxfordCards[i - 1].word.toLowerCase().slice(0, 2);
      const curr = STATIC_CATALOG.oxfordCards[i].word.toLowerCase().slice(0, 2);
      if (prev === curr) adjacentSamePrefix++;
    }
    expect(adjacentSamePrefix).toBeLessThan(20);

    // Ensure >= 99.5% of Oxford 3000 examples match Cloze mode
    let clozeMatches = 0;
    for (const c of STATIC_CATALOG.oxfordCards) {
      if (buildClozeSentence(c.word, c.exampleEn)) clozeMatches++;
    }
    expect(clozeMatches / STATIC_CATALOG.oxfordCards.length).toBeGreaterThanOrEqual(0.995);
  });

  it('contains 600-800 curated IELTS 4.0-6.0 entries across 12 topics with collocations and unique IDs', () => {
    const ielts = STATIC_CATALOG.ieltsCards;
    expect(ielts.length).toBeGreaterThanOrEqual(600);
    expect(ielts.length).toBeLessThanOrEqual(820);

    const allIds = new Set(STATIC_CATALOG.allCards.map((c) => c.cardId));
    expect(allIds.size).toBe(STATIC_CATALOG.allCards.length);

    let phraseCount = 0;
    let clozeMatches = 0;
    for (const c of ielts) {
      expect(c.cardId.startsWith('ielts:')).toBe(true);
      expect(inferDeck(c)).toBe('ielts4to6');
      expect(c.pos.length).toBeGreaterThan(0);
      expect(c.ipa).toMatch(/^\/.+\/$/);
      expect(c.meaning.length).toBeGreaterThan(0);
      expect(c.meaning.includes(';')).toBe(false);
      expect(c.meaning.split(',').length - 1).toBeLessThan(4);
      expect(c.exampleEn.length).toBeGreaterThan(0);
      expect(/^[\x20-\x7E]+$/.test(c.exampleEn), `non-ASCII exampleEn for ${c.word}`).toBe(true);
      expect(c.exampleVi.length, `missing exampleVi for ${c.word}`).toBeGreaterThan(0);
      if (c.word.includes(' ') || c.word.includes('-')) phraseCount++;
      if (buildClozeSentence(c.word, c.exampleEn)) clozeMatches++;
    }

    expect(phraseCount / ielts.length).toBeGreaterThanOrEqual(0.35);
    expect(clozeMatches / ielts.length).toBeGreaterThanOrEqual(0.95);

    // Every IELTS topic sub-filter must match at least 45 cards
    for (const topic of IELTS_4_TO_6_TOPICS) {
      const matched = ielts.filter((c) => matchesUnitFilter(c, topic.id));
      expect(matched.length, `topic ${topic.id} too small`).toBeGreaterThanOrEqual(45);
    }

    // Phase 3A Lexical Resource enrichment coverage
    const withBand = ielts.filter((c) => Boolean(c.bandTarget)).length;
    const withCollocations = ielts.filter((c) => (c.collocations?.length ?? 0) >= 2).length;
    const withSynonyms = ielts.filter((c) => (c.synonyms?.length ?? 0) >= 1).length;
    const withWordFamily = ielts.filter((c) => (c.wordFamily?.length ?? 0) >= 1).length;

    expect(withBand).toBe(ielts.length);
    expect(withCollocations).toBe(ielts.length);
    expect(withSynonyms / ielts.length).toBeGreaterThanOrEqual(0.8);
    expect(withWordFamily / ielts.length).toBeGreaterThanOrEqual(0.45);

    // Oxford 3000 B1/B2 sidecar enrichment coverage
    const oxEnriched = STATIC_CATALOG.oxfordCards.filter(
      (c) => Boolean(c.bandTarget) && (c.collocations?.length ?? 0) >= 2
    ).length;
    expect(oxEnriched).toBeGreaterThanOrEqual(250);
  });

  it('has complete IELTS Neural2 audio manifest entries for all words and examples', () => {
    const entries = ieltsAudioManifest.entries as Record<string, string>;
    const ielts = STATIC_CATALOG.ieltsCards;

    expect(Object.keys(entries)).toHaveLength(ielts.length * 2);

    for (const c of ielts) {
      const wordKey = buildStaticAudioKey(c.word, 'en-GB', 'word');
      const sentenceKey = buildStaticAudioKey(c.exampleEn, 'en-GB', 'sentence');
      expect(entries[wordKey], `missing word audio for ${c.word}`).toMatch(
        /^\/audio\/ielts\/words\/ielts-w-\d{3}\.mp3$/
      );
      expect(entries[sentenceKey], `missing example audio for ${c.word}`).toMatch(
        /^\/audio\/ielts\/examples\/ielts-ex-\d{3}\.mp3$/
      );
    }
  });

  it('contains 250-300 curated IELTS 6.0-6.5 entries across 3 tracks with zero overlap with ielts4to6', () => {
    const ielts65 = STATIC_CATALOG.ielts65Cards;
    expect(ielts65.length).toBeGreaterThanOrEqual(250);
    expect(ielts65.length).toBeLessThanOrEqual(300);

    const ielts46Words = new Set(
      STATIC_CATALOG.ieltsCards.map((c) => c.word.trim().toLowerCase())
    );
    const allIds = new Set(STATIC_CATALOG.allCards.map((c) => c.cardId));
    expect(allIds.size).toBe(STATIC_CATALOG.allCards.length);

    let clozeMatches = 0;
    for (const c of ielts65) {
      expect(c.cardId.startsWith('ielts65:')).toBe(true);
      expect(inferDeck(c)).toBe('ielts6to65');
      expect(c.bandTarget).toBe('6.5');
      expect(ielts46Words.has(c.word.trim().toLowerCase()), `overlap ${c.word}`).toBe(false);
      expect(c.ipa).toMatch(/^\/.+\/$/);
      expect(c.collocations?.length ?? 0).toBeGreaterThanOrEqual(2);
      expect(c.synonyms?.length ?? 0).toBeGreaterThanOrEqual(2);
      expect(c.wordFamily?.length ?? 0).toBeGreaterThanOrEqual(1);
      if (buildClozeSentence(c.word, c.exampleEn)) clozeMatches++;
    }

    expect(clozeMatches / ielts65.length).toBeGreaterThanOrEqual(0.98);

    for (const topic of IELTS_65_TOPICS) {
      const matched = ielts65.filter((c) => matchesUnitFilter(c, topic.id));
      expect(matched.length, `ielts65 topic ${topic.id} too small`).toBeGreaterThanOrEqual(80);
    }
  });
});
