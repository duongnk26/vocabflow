import { describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import {
  buildParaphraseQuestion,
  buildParaphraseSession,
  buildRetrySession,
  getParaphraseEligibleCards,
  normalizePhrase
} from '../src/domain/paraphraseMatch';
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
    expect(qReverse?.options).toHaveLength(4);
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
});
