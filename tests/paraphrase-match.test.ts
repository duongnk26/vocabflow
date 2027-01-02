import { describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import {
  buildParaphraseQuestion,
  buildParaphraseSession,
  buildRetrySession,
  endsWithTrailingPreposition,
  getCleanSynonyms,
  getParaphraseEligibleCards,
  matchesParaphraseBand,
  normalizePhrase,
  sharesContentToken
} from '../src/domain/paraphraseMatch';
import { buildClozeSentence } from '../src/domain/studyModes';
import type { ReadingHistoryMap } from '../src/domain/readingProgress';
import { composeEffectiveCards } from '../src/storage/repository';
import type { EffectiveCard } from '../src/types/vocab';

function makeCard(overrides: Partial<EffectiveCard> & { id: string; word: string }): EffectiveCard {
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

describe('Paraphrase Match domain engine', () => {
  it('filters out suspended cards and cards without valid synonyms', () => {
    const cards = [
      makeCard({ id: '1', word: 'mitigate', synonyms: ['alleviate', 'reduce'] }),
      makeCard({ id: '2', word: 'suspended', synonyms: ['paused'], isSuspended: true }),
      makeCard({ id: '3', word: 'nosyn', synonyms: [] }),
      makeCard({ id: '4', word: 'selfonly', synonyms: ['selfonly', '  '] })
    ];

    const eligible = getParaphraseEligibleCards(cards);
    expect(eligible.map((c) => c.id)).toEqual(['1']);
  });

  it('prevents mutually synonymous cards and overlapping synonyms from appearing as distractors', () => {
    const assess = makeCard({
      id: 'c:assess',
      word: 'assess',
      pos: 'verb',
      tag: 'IELTS: Education',
      synonyms: ['evaluate', 'measure', 'appraise']
    });
    const evaluate = makeCard({
      id: 'c:evaluate',
      word: 'evaluate',
      pos: 'verb',
      tag: 'IELTS: Education',
      synonyms: ['assess', 'judge', 'appraise']
    });
    const sharedSyn = makeCard({
      id: 'c:gauge',
      word: 'gauge',
      pos: 'verb',
      tag: 'IELTS: Education',
      synonyms: ['measure', 'estimate']
    });
    const safe1 = makeCard({
      id: 'c:enroll',
      word: 'enroll',
      pos: 'verb',
      tag: 'IELTS: Education',
      synonyms: ['register', 'sign up']
    });
    const safe2 = makeCard({
      id: 'c:graduate',
      word: 'graduate',
      pos: 'verb',
      tag: 'IELTS: Education',
      synonyms: ['complete a degree']
    });
    const safe3 = makeCard({
      id: 'c:cultivate',
      word: 'cultivate',
      pos: 'verb',
      tag: 'IELTS: Education',
      synonyms: ['foster', 'nurture']
    });

    const pool = [assess, evaluate, sharedSyn, safe1, safe2, safe3];

    const q = buildParaphraseQuestion(assess, pool, 'context_to_paraphrase', () => 0.1);
    expect(q).not.toBeNull();
    expect(q!.options).toHaveLength(4);
    expect(q!.options.filter((o) => o.isCorrect)).toHaveLength(1);

    const distractorSourceIds = q!.options.filter((o) => !o.isCorrect).map((o) => o.sourceCardId);
    expect(distractorSourceIds).not.toContain('c:evaluate');
    expect(distractorSourceIds).not.toContain('c:gauge');
    expect(new Set(distractorSourceIds)).toEqual(new Set(['c:enroll', 'c:graduate', 'c:cultivate']));
  });

  it('highlights the target word in exampleEn and supports both directions', () => {
    const target = makeCard({
      id: 'c:mitigate',
      word: 'mitigate',
      pos: 'verb',
      exampleEn: 'Planting more urban trees can help mitigate the effects of extreme heat.',
      synonyms: ['alleviate', 'lessen']
    });
    const pool = [
      target,
      makeCard({ id: 'd1', word: 'deplete', synonyms: ['exhaust', 'drain'] }),
      makeCard({ id: 'd2', word: 'preserve', synonyms: ['protect', 'conserve'] }),
      makeCard({ id: 'd3', word: 'contaminate', synonyms: ['pollute', 'taint'] })
    ];

    const qForward = buildParaphraseQuestion(target, pool, 'context_to_paraphrase', () => 0.2);
    expect(qForward?.contextHighlight).not.toBeNull();
    expect(qForward?.contextHighlight?.matchedText.toLowerCase()).toBe('mitigate');
    expect(qForward?.options).toHaveLength(4);

    const qReverse = buildParaphraseQuestion(target, pool, 'paraphrase_to_word', () => 0.2);
    expect(qReverse?.correctAnswer).toBe('mitigate');
    expect(qReverse?.options.find((o) => o.isCorrect)?.text).toBe('mitigate');
    expect(qReverse?.contextHighlight).not.toBeNull();
    expect(qReverse?.contextHighlight?.matchedText.toLowerCase()).toBe('mitigate');
    expect(qReverse?.options).toHaveLength(4);
  });

  it('prevents 2-hop near-synonym distractor collisions when clean candidates exist', () => {
    const target = makeCard({
      id: 'c:sig',
      word: 'significantly',
      pos: 'adv',
      tag: 'IELTS: Task 1',
      synonyms: ['markedly', 'considerably']
    });
    const hop1 = makeCard({
      id: 'c:hop1',
      word: 'dramatically',
      pos: 'adv',
      tag: 'IELTS: Task 1',
      synonyms: ['considerably', 'sharply']
    });
    const hop2 = makeCard({
      id: 'c:hop2',
      word: 'steeply',
      pos: 'adv',
      tag: 'IELTS: Task 1',
      synonyms: ['sharply', 'abruptly']
    });
    const safe1 = makeCard({
      id: 'c:grad',
      word: 'gradually',
      pos: 'adv',
      tag: 'IELTS: Task 1',
      synonyms: ['slowly', 'steadily']
    });
    const safe2 = makeCard({
      id: 'c:slight',
      word: 'slightly',
      pos: 'adv',
      tag: 'IELTS: Task 1',
      synonyms: ['marginally', 'minimally']
    });
    const safe3 = makeCard({
      id: 'c:even',
      word: 'evenly',
      pos: 'adv',
      tag: 'IELTS: Task 1',
      synonyms: ['uniformly', 'equally']
    });

    const pool = [target, hop1, hop2, safe1, safe2, safe3];
    const q = buildParaphraseQuestion(target, pool, 'context_to_paraphrase', () => 0.1);
    expect(q).not.toBeNull();
    const distractorIds = q!.options.filter((o) => !o.isCorrect).map((o) => o.sourceCardId);
    expect(distractorIds).not.toContain('c:hop1');
    expect(distractorIds).not.toContain('c:hop2');
    expect(new Set(distractorIds)).toEqual(new Set(['c:grad', 'c:slight', 'c:even']));
  });

  it('prefers synonyms that do not leak content words from the prompt', () => {
    const target = makeCard({
      id: 'c:plastic',
      word: 'single-use plastic',
      pos: 'noun phrase',
      synonyms: ['disposable plastic', 'throwaway items']
    });
    const pool = [
      target,
      makeCard({ id: 'd1', word: 'landfill', pos: 'noun', synonyms: ['waste site'] }),
      makeCard({ id: 'd2', word: 'deforestation', pos: 'noun', synonyms: ['forest loss'] }),
      makeCard({ id: 'd3', word: 'emissions', pos: 'noun', synonyms: ['polluting gases'] })
    ];

    // Even with rng returning 0 (first index), it should pick 'throwaway items' over leaking 'disposable plastic'
    const q = buildParaphraseQuestion(target, pool, 'context_to_paraphrase', () => 0);
    expect(q?.correctAnswer).toBe('throwaway items');
  });

  it('filters by band and topic and orders questions using smart picker priority', () => {
    const missed = makeCard({
      id: 'c:missed',
      word: 'alpha',
      bandTarget: '5.0',
      tag: 'IELTS: Education & Learning',
      synonyms: ['first item'],
      isNew: true
    });
    const unseenActive = makeCard({
      id: 'c:active',
      word: 'beta',
      bandTarget: '5.0',
      tag: 'IELTS: Education & Learning',
      synonyms: ['second item'],
      isNew: false
    });
    const unseenNew = makeCard({
      id: 'c:new',
      word: 'gamma',
      bandTarget: '5.0',
      tag: 'IELTS: Education & Learning',
      synonyms: ['third item'],
      isNew: true
    });
    const masteredOld = makeCard({
      id: 'c:old',
      word: 'delta',
      bandTarget: '5.0',
      tag: 'IELTS: Education & Learning',
      synonyms: ['fourth item'],
      isNew: false
    });
    const masteredNew = makeCard({
      id: 'c:recent',
      word: 'epsilon',
      bandTarget: '5.0',
      tag: 'IELTS: Education & Learning',
      synonyms: ['fifth item'],
      isNew: false
    });
    const otherBand = makeCard({
      id: 'c:b6',
      word: 'zeta',
      bandTarget: '6.0',
      tag: 'IELTS: Education & Learning',
      synonyms: ['sixth item']
    });
    const otherTopic = makeCard({
      id: 'c:env',
      word: 'eta',
      bandTarget: '5.0',
      tag: 'IELTS: Environment & Climate',
      synonyms: ['seventh item']
    });

    const history: ReadingHistoryMap = {
      'c:missed': { kind: 'paraphrase', attempts: 1, correct: 0, lastResult: 'wrong', lastSeenAt: 500 },
      'c:old': { kind: 'paraphrase', attempts: 2, correct: 2, lastResult: 'correct', lastSeenAt: 100 },
      'c:recent': { kind: 'paraphrase', attempts: 2, correct: 2, lastResult: 'correct', lastSeenAt: 900 }
    };

    const session = buildParaphraseSession({
      allCards: [masteredNew, unseenNew, otherBand, otherTopic, masteredOld, unseenActive, missed],
      deckFilter: 'ielts4to6',
      unitFilter: 'all',
      scope: 'all_ielts',
      bandFilter: '4.5-5.0',
      topicFilter: 'education',
      history,
      count: 5,
      rng: () => 0.42
    });

    expect(session.filteredEligibleCount).toBe(5);
    expect(session.questions.map((q) => q.card.id)).toEqual([
      'c:missed',
      'c:active',
      'c:new',
      'c:old',
      'c:recent'
    ]);
  });

  it('has at least 100 Band 4.5-5.0 eligible paraphrase cards in the real catalog', () => {
    const allCards = composeEffectiveCards(STATIC_CATALOG, [], []);
    const eligible = getParaphraseEligibleCards(allCards);
    const band45to50 = eligible.filter((c) => matchesParaphraseBand(c, '4.5-5.0'));
    expect(band45to50.length).toBeGreaterThanOrEqual(100);
  });

  it('generates valid 4-option collision-free questions across the real ielts4to6 catalog (682 cards)', () => {
    const allCards = composeEffectiveCards(STATIC_CATALOG, [], []);
    const { questions, effectiveScope, totalEligibleInScope } = buildParaphraseSession({
      allCards,
      deckFilter: 'ielts4to6',
      unitFilter: 'all',
      scope: 'current_deck',
      count: 30,
      rng: () => 0.37
    });

    expect(effectiveScope).toBe('current_deck');
    expect(totalEligibleInScope).toBe(682);
    expect(questions).toHaveLength(30);

    for (const q of questions) {
      expect(q.options).toHaveLength(4);
      expect(q.options.filter((o) => o.isCorrect)).toHaveLength(1);
      const uniqueNormalized = new Set(q.options.map((o) => normalizePhrase(o.text)));
      expect(uniqueNormalized.size).toBe(4);
    }

    // Retry session from first 3 questions
    const retry = buildRetrySession(
      questions.slice(0, 3).map((q) => q.card),
      allCards,
      () => 0.5
    );
    expect(retry).toHaveLength(3);
  });

  it('generates valid 4-option collision-free questions across ielts6to65 with band 6.5 filter', () => {
    const allCards = composeEffectiveCards(STATIC_CATALOG, [], []);
    const { questions, effectiveScope, totalEligibleInScope } = buildParaphraseSession({
      allCards,
      deckFilter: 'ielts6to65',
      unitFilter: 'all',
      scope: 'current_deck',
      bandFilter: '6.5',
      count: 30,
      rng: () => 0.41
    });

    expect(effectiveScope).toBe('current_deck');
    expect(totalEligibleInScope).toBe(STATIC_CATALOG.ielts65Cards.length);
    expect(questions).toHaveLength(30);

    for (const q of questions) {
      expect(q.card.bandTarget).toBe('6.5');
      expect(q.options).toHaveLength(4);
      expect(q.options.filter((o) => o.isCorrect)).toHaveLength(1);
    }
  });

  it('falls back to all_ielts scope when active deck has 0 synonym cards (e.g. grade11)', () => {
    const allCards = composeEffectiveCards(STATIC_CATALOG, [], []);
    const res = buildParaphraseSession({
      allCards,
      deckFilter: 'grade11',
      unitFilter: 'all',
      scope: 'current_deck',
      count: 5,
      rng: () => 0.42
    });

    expect(res.effectiveScope).toBe('all_ielts');
    expect(res.questions).toHaveLength(5);
  });

  it('avoids context-word leaks and trailing-preposition distractors for pursue higher education', () => {
    const target = makeCard({
      id: 'c:pursue',
      word: 'pursue higher education',
      pos: 'verb phrase',
      tag: 'IELTS: Education & Learning',
      exampleEn:
        'Many rural students move to major cities to pursue higher education at reputable universities.',
      synonyms: ['attend university', 'continue to tertiary study']
    });
    const pool = [
      target,
      makeCard({
        id: 'd:uni',
        word: 'graduate',
        pos: 'verb phrase',
        tag: 'IELTS: Education & Learning',
        synonyms: ['finish university']
      }),
      makeCard({
        id: 'd:prep',
        word: 'keep pace with',
        pos: 'verb phrase',
        tag: 'IELTS: Education & Learning',
        synonyms: ['keep up with', 'stay abreast of']
      }),
      makeCard({
        id: 'd:clean1',
        word: 'acquire practical skills',
        pos: 'verb phrase',
        tag: 'IELTS: Education & Learning',
        synonyms: ['develop job-ready abilities']
      }),
      makeCard({
        id: 'd:clean2',
        word: 'bridge the gap',
        pos: 'verb phrase',
        tag: 'IELTS: Education & Learning',
        synonyms: ['narrow the divide']
      }),
      makeCard({
        id: 'd:clean3',
        word: 'absorb information',
        pos: 'verb phrase',
        tag: 'IELTS: Education & Learning',
        synonyms: ['assimilate facts']
      })
    ];

    const q = buildParaphraseQuestion(target, pool, 'context_to_paraphrase', () => 0);
    expect(q).not.toBeNull();
    expect(q!.correctAnswer).toBe('continue to tertiary study');

    const distractors = q!.options.filter((o) => !o.isCorrect).map((o) => o.text);
    expect(distractors).not.toContain('finish university');
    expect(distractors).not.toContain('keep up with');
    expect(distractors).not.toContain('stay abreast of');
    expect(distractors.every((d) => !endsWithTrailingPreposition(d))).toBe(true);
  });

  it('aligns trailing-preposition shape between answer and distractors', () => {
    const target = makeCard({
      id: 'c:drop',
      word: 'drop out of',
      pos: 'phrasal verb',
      tag: 'IELTS: Education & Learning',
      exampleEn: 'Financial hardship forces teenagers to drop out of school.',
      synonyms: ['withdraw from']
    });
    const pool = [
      target,
      makeCard({
        id: 'p1',
        word: 'keep pace with',
        pos: 'phrasal verb',
        tag: 'IELTS: Education & Learning',
        synonyms: ['stay abreast of']
      }),
      makeCard({
        id: 'p2',
        word: 'crack down on',
        pos: 'phrasal verb',
        tag: 'IELTS: Education & Learning',
        synonyms: ['clamp down on']
      }),
      makeCard({
        id: 'p3',
        word: 'rely heavily on',
        pos: 'phrasal verb',
        tag: 'IELTS: Education & Learning',
        synonyms: ['depend strongly on']
      }),
      makeCard({
        id: 'np1',
        word: 'bridge the gap',
        pos: 'phrasal verb',
        tag: 'IELTS: Education & Learning',
        synonyms: ['narrow the divide']
      }),
      makeCard({
        id: 'np2',
        word: 'earn a degree',
        pos: 'phrasal verb',
        tag: 'IELTS: Education & Learning',
        synonyms: ['obtain a diploma']
      }),
      makeCard({
        id: 'np3',
        word: 'refresh memory',
        pos: 'phrasal verb',
        tag: 'IELTS: Education & Learning',
        synonyms: ['review notes']
      })
    ];

    const q = buildParaphraseQuestion(target, pool, 'context_to_paraphrase', () => 0.1);
    expect(q).not.toBeNull();
    expect(endsWithTrailingPreposition(q!.correctAnswer)).toBe(true);
    const distractors = q!.options.filter((o) => !o.isCorrect).map((o) => o.text);
    expect(distractors.every((d) => endsWithTrailingPreposition(d))).toBe(true);
  });

  it('ensures every eligible card in the real catalog has at least one non-leaking synonym', () => {
    const allCards = composeEffectiveCards(STATIC_CATALOG, [], []);
    const eligible = getParaphraseEligibleCards(allCards);
    expect(eligible.length).toBeGreaterThanOrEqual(800);

    const leakingCards: Array<{ id: string; word: string; syns: string[]; context: string }> = [];
    for (const card of eligible) {
      const cloze = card.exampleEn ? buildClozeSentence(card.word, card.exampleEn) : null;
      if (!cloze) continue;
      const surroundingContext = `${cloze.before} ${cloze.after}`;
      const syns = getCleanSynonyms(card);
      const hasCleanSyn = syns.some((s) => !sharesContentToken(surroundingContext, s));
      if (!hasCleanSyn) {
        leakingCards.push({
          id: card.id,
          word: card.word,
          syns,
          context: surroundingContext
        });
      }
    }

    expect(leakingCards).toEqual([]);
  });
});
