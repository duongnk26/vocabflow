import { describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import {
  buildCollocationQuestion,
  buildLexicalDrillSession,
  buildLexicalRetrySession,
  buildWordFormQuestion,
  getCleanCollocations,
  getCleanWordFamily,
  isCollocationEligible,
  isWordFormEligible,
  parseWordFamilyEntry
} from '../src/domain/lexicalDrill';
import { composeEffectiveCards } from '../src/storage/repository';
import type { EffectiveCard } from '../src/types/vocab';

function makeCard(
  overrides: Partial<EffectiveCard> & { id: string; word: string }
): EffectiveCard {
  return {
    deck: 'ielts4to6',
    pos: 'verb',
    ipa: '',
    meaning: 'nghĩa mẫu',
    exampleEn: `We should ${overrides.word} this problem.`,
    exampleVi: 'Chúng ta nên giải quyết vấn đề này.',
    note: '',
    tag: 'IELTS: Environment',
    repetitions: 0,
    interval: 0,
    easeFactor: 2.5,
    nextReview: 0,
    isNew: true,
    lastReviewed: null,
    createdAt: 1,
    isCatalog: false,
    isCustom: true,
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

function makeSeededRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('Collocation & Word Form Drill domain engine', () => {
  it('parses word family entries with and without POS tags', () => {
    expect(parseWordFamilyEntry('sustainable (adj)')).toEqual({
      form: 'sustainable',
      pos: 'adj'
    });
    expect(parseWordFamilyEntry('  economy ( N ) ')).toEqual({
      form: 'economy',
      pos: 'n'
    });
    expect(parseWordFamilyEntry('sustain')).toEqual({
      form: 'sustain',
      pos: null
    });
    expect(parseWordFamilyEntry('   ')).toBeNull();
  });

  it('filters bogus short-stem word family matches and keeps valid families', () => {
    expect(
      getCleanWordFamily(
        makeCard({ id: '1', word: 'being', wordFamily: ['being (n)', 'bee (v)'] })
      )
    ).toEqual([{ form: 'being', pos: 'n' }]);

    expect(
      getCleanWordFamily(
        makeCard({ id: '2', word: 'legal', wordFamily: ['legal (adj)', 'leg (n)'] })
      )
    ).toEqual([{ form: 'legal', pos: 'adj' }]);

    expect(
      getCleanWordFamily(
        makeCard({ id: '3', word: 'fatal', wordFamily: ['fatal (adj)', 'fat (n)'] })
      )
    ).toEqual([{ form: 'fatal', pos: 'adj' }]);

    const valid = getCleanWordFamily(
      makeCard({
        id: '4',
        word: 'sustainable',
        wordFamily: ['sustain (v)', 'sustainable (adj)', 'sustainability (n)']
      })
    );
    expect(valid.map((e) => e.form)).toEqual(['sustain', 'sustainable', 'sustainability']);

    const econ = getCleanWordFamily(
      makeCard({
        id: '5',
        word: 'economy',
        wordFamily: ['economy (n)', 'economic (adj)', 'economical (adj)', 'ECONOMY (n)']
      })
    );
    expect(econ.map((e) => e.form)).toEqual(['economy', 'economic', 'economical']);
  });

  it('filters templated noise and clipped fragments from collocations', () => {
    const noisy = makeCard({
      id: 'n1',
      word: 'used',
      collocations: ['used factor', 'highly used', "i'm used to"]
    });
    expect(getCleanCollocations(noisy)).toEqual([]);

    const noisy2 = makeCard({
      id: 'n2',
      word: 'wonder',
      collocations: ['address wonder', 'major wonder', 'of wonder']
    });
    expect(getCleanCollocations(noisy2)).toEqual([]);

    const noisy3 = makeCard({
      id: 'n3',
      word: 'drop out of',
      collocations: ['help drop out of', 'effectively drop out of', 'to drop out of secondary']
    });
    expect(getCleanCollocations(noisy3)).toEqual([]);

    const curated = makeCard({
      id: 'c1',
      word: 'pose a serious threat',
      collocations: [
        'pose a serious threat to wildlife',
        'pose a threat to public health',
        'Pose a threat to public health'
      ]
    });
    expect(getCleanCollocations(curated)).toEqual([
      'pose a serious threat to wildlife',
      'pose a threat to public health'
    ]);

    const curated2 = makeCard({
      id: 'c2',
      word: 'mitigate',
      collocations: ['mitigate climate change', 'mitigate the effects of']
    });
    expect(getCleanCollocations(curated2)).toEqual(['mitigate climate change']);

    const curated3 = makeCard({
      id: 'c3',
      word: 'rigorous',
      collocations: ['rigorous admission standards', 'rigorous testing']
    });
    expect(getCleanCollocations(curated3)).toEqual([
      'rigorous admission standards',
      'rigorous testing'
    ]);
  });

  it('builds collocation questions for single-word and multi-word cards without synonym collisions', () => {
    const rng = makeSeededRng(123);
    const targetSingle = makeCard({
      id: 't1',
      word: 'mitigate',
      pos: 'verb',
      tag: 'IELTS: Environment',
      synonyms: ['alleviate', 'reduce'],
      collocations: ['mitigate climate change']
    });
    const targetMulti = makeCard({
      id: 't2',
      word: 'pose a serious threat',
      pos: 'verb phrase',
      tag: 'IELTS: Environment',
      synonyms: ['endanger'],
      collocations: ['pose a serious threat to wildlife']
    });
    const pool = [
      targetSingle,
      targetMulti,
      makeCard({ id: 'd0', word: 'alleviate', pos: 'verb', tag: 'IELTS: Environment' }),
      makeCard({ id: 'd1', word: 'contaminate', pos: 'verb', tag: 'IELTS: Environment' }),
      makeCard({ id: 'd2', word: 'deplete', pos: 'verb', tag: 'IELTS: Environment' }),
      makeCard({ id: 'd3', word: 'preserve', pos: 'verb', tag: 'IELTS: Environment' }),
      makeCard({ id: 'd4', word: 'exploit', pos: 'verb', tag: 'IELTS: Environment' })
    ];

    const qSingle = buildCollocationQuestion(targetSingle, pool, rng);
    expect(qSingle).not.toBeNull();
    expect(qSingle!.correctAnswer.toLowerCase()).toBe('mitigate');
    expect(qSingle!.options).toHaveLength(4);
    expect(qSingle!.options.filter((o) => o.isCorrect)).toHaveLength(1);
    const optionTexts = qSingle!.options.map((o) => o.text.toLowerCase());
    expect(new Set(optionTexts).size).toBe(4);
    expect(optionTexts).not.toContain('alleviate');

    const qMulti = buildCollocationQuestion(targetMulti, pool, rng);
    expect(qMulti).not.toBeNull();
    expect(qMulti!.options).toHaveLength(4);
    expect(qMulti!.options.filter((o) => o.isCorrect)).toHaveLength(1);
    expect(qMulti!.before.trim() || qMulti!.after.trim()).toBeTruthy();
  });

  it('builds word form questions with masked sentence, distinct rootCue, and same-family options', () => {
    const rng = makeSeededRng(7);
    const card = makeCard({
      id: 'wf1',
      word: 'sustainable',
      pos: 'adj',
      exampleEn: 'Modern cities should invest in sustainable public transport.',
      exampleVi: 'Các thành phố hiện đại nên đầu tư vào giao thông công cộng bền vững.',
      wordFamily: ['sustain (v)', 'sustainable (adj)', 'sustainability (n)']
    });

    const q = buildWordFormQuestion(card, rng);
    expect(q).not.toBeNull();
    expect(q!.mode).toBe('word_form');
    expect(q!.correctAnswer.toLowerCase()).toBe('sustainable');
    expect(q!.rootCue).not.toBeNull();
    expect(q!.rootCue!.toLowerCase()).not.toBe(q!.correctAnswer.toLowerCase());
    expect(q!.options.length).toBeGreaterThanOrEqual(2);
    expect(q!.options.length).toBeLessThanOrEqual(4);
    expect(q!.options.filter((o) => o.isCorrect)).toHaveLength(1);

    const noFamily = makeCard({
      id: 'wf2',
      word: 'mentor',
      wordFamily: ['mentor (n)']
    });
    expect(buildWordFormQuestion(noFamily, rng)).toBeNull();

    const unmatchable = makeCard({
      id: 'wf3',
      word: 'sustainable',
      exampleEn: 'Green transport helps every city thrive.',
      wordFamily: ['sustain (v)', 'sustainable (adj)', 'sustainability (n)']
    });
    expect(buildWordFormQuestion(unmatchable, rng)).toBeNull();
  });

  it('builds collocation, word_form, mixed, and retry sessions accurately', () => {
    const rng = makeSeededRng(99);
    const cards: EffectiveCard[] = [
      makeCard({
        id: 'c1',
        word: 'sustainable',
        pos: 'adj',
        collocations: ['sustainable public transport'],
        exampleEn: 'Cities need sustainable transport systems.',
        wordFamily: ['sustain (v)', 'sustainable (adj)', 'sustainability (n)']
      }),
      makeCard({
        id: 'c2',
        word: 'mitigate',
        pos: 'verb',
        collocations: ['mitigate climate change'],
        exampleEn: 'Trees help mitigate extreme urban heat.',
        wordFamily: ['mitigate (v)', 'mitigation (n)']
      }),
      makeCard({
        id: 'c3',
        word: 'deplete',
        pos: 'verb',
        collocations: ['deplete natural resources'],
        exampleEn: 'Overfishing can deplete ocean fish stocks.',
        wordFamily: ['deplete (v)', 'depletion (n)']
      }),
      makeCard({
        id: 'c4',
        word: 'deteriorate',
        pos: 'verb',
        collocations: ['rapidly deteriorate'],
        exampleEn: 'Air quality may deteriorate in winter.',
        wordFamily: ['deteriorate (v)', 'deterioration (n)']
      }),
      makeCard({
        id: 'c5',
        word: 'exploit',
        pos: 'verb',
        collocations: ['exploit natural resources'],
        exampleEn: 'Nations should not exploit fragile forests.',
        wordFamily: ['exploit (v)', 'exploitation (n)']
      }),
      makeCard({
        id: 'c6',
        word: 'preserve',
        pos: 'verb',
        collocations: ['preserve cultural heritage'],
        exampleEn: 'Parks help preserve untouched forests.',
        wordFamily: ['preserve (v)', 'preservation (n)']
      })
    ];

    const colSession = buildLexicalDrillSession({
      allCards: cards,
      deckFilter: 'ielts4to6',
      unitFilter: 'all',
      scope: 'current_deck',
      mode: 'collocation',
      count: 4,
      rng
    });
    expect(colSession.questions.length).toBe(4);
    expect(colSession.questions.every((q) => q.mode === 'collocation')).toBe(true);

    const wfSession = buildLexicalDrillSession({
      allCards: cards,
      deckFilter: 'ielts4to6',
      unitFilter: 'all',
      scope: 'current_deck',
      mode: 'word_form',
      count: 4,
      rng
    });
    expect(wfSession.questions.length).toBe(4);
    expect(wfSession.questions.every((q) => q.mode === 'word_form')).toBe(true);

    const mixedSession = buildLexicalDrillSession({
      allCards: cards,
      deckFilter: 'ielts4to6',
      unitFilter: 'all',
      scope: 'current_deck',
      mode: 'mixed',
      count: 6,
      rng
    });
    expect(mixedSession.questions.length).toBe(6);
    const colCount = mixedSession.questions.filter((q) => q.mode === 'collocation').length;
    const wfCount = mixedSession.questions.filter((q) => q.mode === 'word_form').length;
    expect(colCount).toBe(3);
    expect(wfCount).toBe(3);

    const retry = buildLexicalRetrySession([cards[0], cards[1], cards[0]], cards, 'mixed', rng);
    expect(retry.length).toBe(2);
  });

  it('has high clean coverage across the real IELTS 4.0-6.0 catalog with zero malformed questions', () => {
    const cards = composeEffectiveCards(STATIC_CATALOG, [], []).filter(
      (c) => c.deck === 'ielts4to6'
    );
    const colEligible = cards.filter(isCollocationEligible);
    const wfEligible = cards.filter(isWordFormEligible);

    expect(colEligible.length).toBeGreaterThanOrEqual(250);
    expect(wfEligible.length).toBeGreaterThanOrEqual(150);

    const rng = makeSeededRng(2026);
    const colSession = buildLexicalDrillSession({
      allCards: cards,
      deckFilter: 'ielts4to6',
      unitFilter: 'all',
      scope: 'current_deck',
      mode: 'collocation',
      count: 50,
      rng
    });
    expect(colSession.questions.length).toBe(50);
    for (const q of colSession.questions) {
      expect(q.options.length).toBe(4);
      expect(q.options.filter((o) => o.isCorrect).length).toBe(1);
      expect(q.before.trim() || q.after.trim()).toBeTruthy();
      expect(q.correctAnswer.trim().length).toBeGreaterThan(0);
    }

    const wfSession = buildLexicalDrillSession({
      allCards: cards,
      deckFilter: 'ielts4to6',
      unitFilter: 'all',
      scope: 'current_deck',
      mode: 'word_form',
      count: 50,
      rng
    });
    expect(wfSession.questions.length).toBe(50);
    for (const q of wfSession.questions) {
      expect(q.options.length).toBeGreaterThanOrEqual(2);
      expect(q.options.length).toBeLessThanOrEqual(4);
      expect(q.options.filter((o) => o.isCorrect).length).toBe(1);
      expect(q.correctAnswer.trim().length).toBeGreaterThan(0);
      if (q.rootCue) {
        expect(q.rootCue.toLowerCase()).not.toBe(q.correctAnswer.toLowerCase());
      }
    }
  });

  it('generates clean collocation and word-form drills from ielts6to65', () => {
    const cards = composeEffectiveCards(STATIC_CATALOG, [], []).filter(
      (c) => c.deck === 'ielts6to65'
    );
    const rng = makeSeededRng(2027);
    const colSession = buildLexicalDrillSession({
      allCards: cards,
      deckFilter: 'ielts6to65',
      unitFilter: 'all',
      scope: 'current_deck',
      mode: 'collocation',
      count: 20,
      rng
    });
    expect(colSession.questions.length).toBeGreaterThanOrEqual(15);
    for (const q of colSession.questions) {
      expect(q.options.filter((o) => o.isCorrect).length).toBe(1);
    }

    const wfSession = buildLexicalDrillSession({
      allCards: cards,
      deckFilter: 'ielts6to65',
      unitFilter: 'all',
      scope: 'current_deck',
      mode: 'word_form',
      count: 20,
      rng
    });
    expect(wfSession.questions.length).toBeGreaterThanOrEqual(15);
    for (const q of wfSession.questions) {
      expect(q.options.filter((o) => o.isCorrect).length).toBe(1);
    }
  });
});
