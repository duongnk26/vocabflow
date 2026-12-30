import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import { createBackupV2Payload, parseBackupJSON } from '../src/domain/backup';
import {
  areUsUkVariants,
  buildClozeSentence,
  buildSpellingHint,
  buildSpellingHintTokens,
  evaluateSpelling,
  resolveDictationContext,
  resolveSmartStudyMode,
  suggestRatingFromAttempt
} from '../src/domain/studyModes';
import { VocabFlowDB } from '../src/storage/db';
import { VocabRepository } from '../src/storage/repository';
import type { EffectiveCard } from '../src/types/vocab';

function makeCard(overrides: Partial<EffectiveCard> & { id: string }): EffectiveCard {
  return {
    deck: 'oxford3000',
    word: overrides.id,
    pos: 'noun',
    ipa: '',
    meaning: 'nghĩa',
    exampleEn: '',
    exampleVi: '',
    note: '',
    tag: 'oxford3000: b1',
    repetitions: 0,
    interval: 0,
    easeFactor: 2.5,
    nextReview: 0,
    isNew: true,
    lastReviewed: null,
    createdAt: 1,
    isCatalog: true,
    isCustom: false,
    state: 'new',
    stepIndex: 0,
    lapses: 0,
    stability: null,
    difficulty: null,
    isSuspended: false,
    buriedUntil: null,
    resetAt: null,
    ...overrides
  };
}

describe('resolveSmartStudyMode (mixed_smart)', () => {
  it('always assigns flashcard for new, learning, and relearning cards', () => {
    const states: Array<Partial<EffectiveCard>> = [
      { isNew: true, state: 'new', interval: 0 },
      { isNew: false, state: 'learning', interval: 0.007 },
      { isNew: false, state: 'relearning', interval: 0.007, lapses: 1 }
    ];
    for (const s of states) {
      const card = makeCard({
        id: `ox3k:test_${s.state}`,
        word: 'environment',
        exampleEn: 'Protect the environment every day.',
        ...s
      });
      for (let seed = 0; seed < 6; seed++) {
        expect(resolveSmartStudyMode(card, seed)).toEqual({ mode: 'flashcard', cloze: null });
      }
    }
  });

  it('rotates cloze and dictation for review cards with interval < 14 days', () => {
    const seen = new Set<string>();
    const card = makeCard({
      id: 'ox3k:achieve',
      word: 'achieve',
      exampleEn: 'She worked hard to achieve her band score goal.',
      isNew: false,
      state: 'review',
      repetitions: 2,
      interval: 7
    });

    for (let seed = 0; seed < 20; seed++) {
      const res = resolveSmartStudyMode(card, seed);
      expect(['cloze', 'dictation']).toContain(res.mode);
      if (res.mode === 'cloze') {
        expect(res.cloze?.maskedSentence).toBe('She worked hard to _____ her band score goal.');
      }
      seen.add(res.mode);
    }

    expect(seen.has('cloze')).toBe(true);
    expect(seen.has('dictation')).toBe(true);
  });

  it('falls back from cloze to dictation when exampleEn is empty or unmatched', () => {
    const noExample = makeCard({
      id: 'ox3k:empty',
      word: 'sustainable',
      exampleEn: '',
      isNew: false,
      state: 'review',
      repetitions: 2,
      interval: 5
    });
    const unmatched = makeCard({
      id: 'ox3k:unmatched',
      word: 'sustainable',
      exampleEn: 'Green cities require careful planning.',
      isNew: false,
      state: 'review',
      repetitions: 2,
      interval: 5
    });

    for (let seed = 0; seed < 12; seed++) {
      expect(resolveSmartStudyMode(noExample, seed).mode).toBe('dictation');
      expect(resolveSmartStudyMode(unmatched, seed).mode).toBe('dictation');
    }
  });

  it('rotates vi_to_en and dictation for review cards with interval >= 14 days', () => {
    const seen = new Set<string>();
    const card = makeCard({
      id: 'ox3k:resilient',
      word: 'resilient',
      exampleEn: 'Children are often very resilient.',
      isNew: false,
      state: 'review',
      repetitions: 5,
      interval: 14
    });

    for (let seed = 0; seed < 20; seed++) {
      const res = resolveSmartStudyMode(card, seed);
      expect(['vi_to_en', 'dictation']).toContain(res.mode);
      seen.add(res.mode);
    }

    expect(seen.has('vi_to_en')).toBe(true);
    expect(seen.has('dictation')).toBe(true);
  });
});

describe('buildClozeSentence', () => {
  it('masks exact words and regular inflections (-s, -es, -ed, -ing, y->ies, doubled consonant)', () => {
    expect(buildClozeSentence('achieve', 'They achieved great results.')?.maskedSentence).toBe(
      'They _____ great results.'
    );
    expect(buildClozeSentence('amenity', 'Modern flats offer many amenities.')?.maskedSentence).toBe(
      'Modern flats offer many _____.'
    );
    expect(buildClozeSentence('restore', 'Experts are restoring old houses.')?.maskedSentence).toBe(
      'Experts are _____ old houses.'
    );
    expect(buildClozeSentence('cancel', 'All flights were cancelled today.')?.maskedSentence).toBe(
      'All flights were _____ today.'
    );
  });

  it('masks irregular verbs and cross-matches US/UK spellings in examples', () => {
    expect(buildClozeSentence('arise', 'An opportunity arose last year.')?.matchedText).toBe('arose');
    expect(buildClozeSentence('cling', 'Leaves still clung to the branch.')?.matchedText).toBe('clung');
    expect(
      buildClozeSentence('behavior', 'Aggressive behaviour causes conflict.')?.matchedText
    ).toBe('behaviour');
    expect(
      buildClozeSentence('analyse', 'Scientists have analyzed the data.')?.matchedText
    ).toBe('analyzed');
  });

  it('masks multi-word phrases and hyphenated words', () => {
    const multiWord = buildClozeSentence('balanced diet', 'A balanced diet improves health.');
    expect(multiWord?.maskedSentence).toBe('A _____ _____ improves health.');
    expect(multiWord?.wordCount).toBe(2);

    const singleWord = buildClozeSentence('achieve', 'They achieved great results.');
    expect(singleWord?.wordCount).toBe(1);

    expect(
      buildClozeSentence('greenhouse gas', 'Factories release greenhouse gases.')?.matchedText
    ).toBe('greenhouse gases');
    expect(
      buildClozeSentence('smart city', 'Future smart cities use sensors.')?.matchedText
    ).toBe('smart cities');

    const spacedHyphen = buildClozeSentence('eco-friendly', 'Electric buses are eco friendly choices.');
    expect(spacedHyphen?.maskedSentence).toBe('Electric buses are _____ _____ choices.');
    expect(spacedHyphen?.wordCount).toBe(2);

    const inSentenceHyphen = buildClozeSentence('eco-friendly', 'Electric buses are eco-friendly choices.');
    expect(inSentenceHyphen?.wordCount).toBe(1);
  });

  it('returns null when empty, unmatched, or only present as substring inside another word', () => {
    expect(buildClozeSentence('cat', '')).toBeNull();
    expect(buildClozeSentence('cat', 'Pick the right category.')).toBeNull();
    expect(buildClozeSentence('mitigate', 'We need better infrastructure.')).toBeNull();
  });
});

describe('evaluateSpelling & US/UK tolerance', () => {
  it('accepts exact normalized matches and distinguishes fast vs normal recall', () => {
    const fast = evaluateSpelling('  Environment! ', ['environment'], {
      tolerance: 'us_uk',
      usedHint: false,
      elapsedMs: 2500
    });
    expect(fast.isCorrect).toBe(true);
    expect(fast.isExact).toBe(true);
    expect(fast.editDistance).toBe(0);
    expect(fast.suggestedRating).toBe(4);

    const normal = evaluateSpelling('environment', ['environment'], {
      tolerance: 'us_uk',
      usedHint: false,
      elapsedMs: 8000
    });
    expect(normal.isCorrect).toBe(true);
    expect(normal.suggestedRating).toBe(3);
  });

  it('accepts US/UK variants under us_uk tolerance and rejects them under strict', () => {
    const pairs: Array<[string, string]> = [
      ['color', 'colour'],
      ['organize', 'organise'],
      ['analyze', 'analyse'],
      ['center', 'centre'],
      ['traveler', 'traveller']
    ];
    for (const [a, b] of pairs) {
      expect(areUsUkVariants(a, b)).toBe(true);
      const flexible = evaluateSpelling(a, [b], { tolerance: 'us_uk' });
      expect(flexible.isCorrect).toBe(true);
      expect(flexible.isVariantMatch).toBe(true);
      expect(flexible.statusTone).toBe('variant');

      const strict = evaluateSpelling(a, [b], { tolerance: 'strict' });
      expect(strict.isCorrect).toBe(false);
    }

    // Hyphenated compound words are flexible under us_uk and strict otherwise
    expect(areUsUkVariants('eco friendly', 'eco-friendly')).toBe(true);
    expect(evaluateSpelling('eco friendly', ['eco-friendly'], { tolerance: 'us_uk' }).isCorrect).toBe(true);
    expect(evaluateSpelling('eco friendly', ['eco-friendly'], { tolerance: 'strict' }).isCorrect).toBe(false);
  });

  it('does not falsely accept excluded -ise/-ize words as US/UK variants', () => {
    expect(areUsUkVariants('advize', 'advise')).toBe(false);
    expect(areUsUkVariants('surprize', 'surprise')).toBe(false);
    expect(areUsUkVariants('exercize', 'exercise')).toBe(false);
    expect(evaluateSpelling('advize', ['advise'], { tolerance: 'us_uk' }).isCorrect).toBe(false);
  });

  it('suggests Hard (2) when hint used or edit distance is 1, and produces character diff', () => {
    const hinted = evaluateSpelling('environment', ['environment'], {
      usedHint: true,
      elapsedMs: 2000
    });
    expect(hinted.isCorrect).toBe(true);
    expect(hinted.suggestedRating).toBe(2);

    const typo = evaluateSpelling('enviroment', ['environment'], {
      tolerance: 'us_uk',
      elapsedMs: 3000
    });
    expect(typo.isCorrect).toBe(false);
    expect(typo.editDistance).toBe(1);
    expect(typo.suggestedRating).toBe(2);
    expect(typo.statusTone).toBe('close');
    expect(typo.expectedDiff.some((c) => c.char === 'n' && c.status === 'missing')).toBe(true);
  });

  it('suggests Again (1) when empty or edit distance >= 2', () => {
    expect(
      suggestRatingFromAttempt({ isCorrect: false, editDistance: 0, usedHint: false, isEmpty: true })
    ).toBe(1);
    expect(
      evaluateSpelling('envmnt', ['environment']).suggestedRating
    ).toBe(1);
  });

  it('builds progressive hints for single words and multi-word phrases', () => {
    expect(buildSpellingHint('environment', 0)).toBe('11 ký tự');
    expect(buildSpellingHint('environment', 1)).toBe('e _ _ _ _ _ _ _ _ _ _');
    expect(buildSpellingHint('environment', 2)).toBe('e _ _ _ _ _ _ _ _ _ t');
    expect(buildSpellingHint('balanced diet', 0)).toBe('2 từ (8 + 4 ký tự)');
    expect(buildSpellingHint('balanced diet', 1)).toBe('b _ _ _ _ _ _ _   d _ _ _');
    expect(buildSpellingHint('balanced diet', 2)).toBe('b _ _ _ _ _ _ d   d _ _ t');
    expect(buildSpellingHintTokens('environment', 1)).toEqual(['e _ _ _ _ _ _ _ _ _ _']);
    expect(buildSpellingHintTokens('balanced diet', 1)).toEqual(['b _ _ _ _ _ _ _', 'd _ _ _']);
    expect(buildSpellingHintTokens('balanced diet', 2)).toEqual(['b _ _ _ _ _ _ d', 'd _ _ t']);
  });

  it('resolves sentence dictation contexts for single words, collocations, inflections, and missing examples', () => {
    const single = resolveDictationContext({
      word: 'sustainable',
      exampleEn: 'Cities need sustainable transport systems.'
    });
    expect(single?.matchedText).toBe('sustainable');
    expect(single?.wordCount).toBe(1);

    const phrase = resolveDictationContext({
      word: 'bridge the gap',
      exampleEn: 'Vocational training helps bridge the gap between school and work.'
    });
    expect(phrase?.matchedText).toBe('bridge the gap');
    expect(phrase?.wordCount).toBe(3);

    const inflected = resolveDictationContext({
      word: 'reduce',
      exampleEn: 'Solar power reduces carbon emissions sharply.'
    });
    expect(inflected?.matchedText).toBe('reduces');

    expect(resolveDictationContext({ word: 'abstract', exampleEn: '' })).toBeNull();
    expect(
      resolveDictationContext({ word: 'abstract', exampleEn: 'This sentence omits the target.' })
    ).toBeNull();
  });
});

describe('VocabRepository review attempt metadata & undo', () => {
  let testDb: VocabFlowDB;
  let repo: VocabRepository;

  beforeEach(async () => {
    testDb = new VocabFlowDB('VocabFlowDB_study_modes_test');
    await testDb.delete();
    await testDb.open();
    repo = new VocabRepository(testDb, STATIC_CATALOG);
    await repo.init();
  });

  it('persists mode and spellingCorrect in reviewLogs, exports in Backup v2, and undoes cleanly', async () => {
    const initial = await repo.loadHydrated();
    const targetCard = initial.cards[0];

    const res = await repo.recordReview(targetCard, 3, 1_766_700_000_000, initial.cards, {
      mode: 'dictation',
      spellingCorrect: true
    });

    expect(res.reviewLog.mode).toBe('dictation');
    expect(res.reviewLog.spellingCorrect).toBe(true);

    const exported = createBackupV2Payload(await repo.exportAll());
    const parsed = parseBackupJSON(JSON.stringify(exported), STATIC_CATALOG);
    const savedLog = parsed.reviewLogs.find((l) => l.id === res.reviewLog.id);
    expect(savedLog?.mode).toBe('dictation');
    expect(savedLog?.spellingCorrect).toBe(true);

    await repo.undoReview(res.undoSnapshot, 1_766_700_005_000);
    const afterUndo = await repo.loadHydrated();
    expect(afterUndo.reviewLogs.find((l) => l.id === res.reviewLog.id)).toBeUndefined();
    expect(afterUndo.cards.find((c) => c.id === targetCard.id)?.isNew).toBe(true);

    testDb.close();
  });
});
