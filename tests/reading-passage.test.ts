import { describe, expect, it } from 'vitest';
import rawPassages from '../src/data/readingPassages.json';
import {
  buildShuffledChoiceOptions,
  computePassageAttemptSummary,
  computeReadingWpm,
  countAnswerWords,
  evaluateGapFillAnswer,
  filterPassages,
  groupPassageParagraphs,
  highlightQuoteInSentence,
  pickNextPassage,
  READING_TOPICS,
  TFNG_TRAP_META,
  type GapFillQuestion,
  type HeadingMatchQuestion,
  type ReadingPassageItem
} from '../src/domain/readingPassage';
import type { ReadingHistoryMap } from '../src/domain/readingProgress';

const PASSAGES = rawPassages as ReadingPassageItem[];

describe('Reading Micro-Passage domain engine', () => {
  it('filters passages by band, topic, and question type', () => {
    const low = filterPassages(PASSAGES, { bandFilter: '4.5-5.0' });
    expect(low.length).toBeGreaterThanOrEqual(10);
    expect(low.every((p) => p.band === '4.5' || p.band === '5.0')).toBe(true);

    const eduHeading = filterPassages(PASSAGES, {
      topicFilter: 'education',
      questionTypeFilter: 'heading_match'
    });
    expect(eduHeading.length).toBeGreaterThanOrEqual(1);
    expect(
      eduHeading.every(
        (p) => p.topic === 'education' && p.questions.some((q) => q.type === 'heading_match')
      )
    ).toBe(true);
  });

  it('picks missed -> unseen (easier band first) -> oldest mastered passage', () => {
    const sample = PASSAGES.slice(0, 4).map((p, idx) => ({
      ...p,
      id: `p${idx}`,
      band: (['6.0', '4.5', '5.5', '5.0'] as const)[idx]
    }));

    // Unseen prefers easiest band (4.5 -> p1)
    expect(pickNextPassage(sample, {}, undefined, () => 0.3)?.id).toBe('p1');

    // Missed overrides unseen (p0 missed -> picked first)
    const histMissed: ReadingHistoryMap = {
      p0: { kind: 'passage', attempts: 1, correct: 0, lastResult: 'wrong', lastSeenAt: 100 }
    };
    expect(pickNextPassage(sample, histMissed, undefined, () => 0.3)?.id).toBe('p0');

    // All mastered picks oldest lastSeenAt (p3)
    const histAll: ReadingHistoryMap = {
      p0: { kind: 'passage', attempts: 1, correct: 1, lastResult: 'correct', lastSeenAt: 400 },
      p1: { kind: 'passage', attempts: 1, correct: 1, lastResult: 'correct', lastSeenAt: 300 },
      p2: { kind: 'passage', attempts: 1, correct: 1, lastResult: 'correct', lastSeenAt: 200 },
      p3: { kind: 'passage', attempts: 1, correct: 1, lastResult: 'correct', lastSeenAt: 100 }
    };
    expect(pickNextPassage(sample, histAll, undefined, () => 0.3)?.id).toBe('p3');
  });

  it('evaluates gap-fill with normalization, US/UK tolerance, and word-limit guard', () => {
    const q: GapFillQuestion = {
      id: 'gf:1',
      type: 'gap_fill',
      prompt: 'Complete',
      maxWords: 2,
      sentenceBefore: 'Cities upgraded their',
      sentenceAfter: 'system.',
      expectedPosHint: 'noun phrase',
      acceptedAnswers: ['urban center', 'city center'],
      evidenceSentenceIds: ['s1'],
      evidenceQuote: 'urban center',
      explanationVi: 'ok'
    };

    expect(evaluateGapFillAnswer('', q).isEmpty).toBe(true);
    expect(evaluateGapFillAnswer('  Urban   Centre. ', q)).toMatchObject({
      isCorrect: true,
      exceededWordLimit: false,
      userWordCount: 2
    });
    expect(evaluateGapFillAnswer('the urban center', q)).toMatchObject({
      isCorrect: false,
      exceededWordLimit: true,
      userWordCount: 3
    });
    expect(evaluateGapFillAnswer('rural village', q)).toMatchObject({
      isCorrect: false,
      exceededWordLimit: false
    });
  });

  it('shuffles heading/MCQ options, highlights evidence quotes, and computes WPM/summary', () => {
    const headingQ: HeadingMatchQuestion = {
      id: 'hm:1',
      type: 'heading_match',
      prompt: 'Pick heading',
      options: ['Main idea', 'Detail trap', 'Wrong 1', 'Wrong 2'],
      correctIndex: 0,
      detailTrapIndex: 1,
      evidenceSentenceIds: ['s1'],
      evidenceQuote: 'main idea',
      explanationVi: 'ok'
    };
    const opts = buildShuffledChoiceOptions(headingQ, () => 0.5);
    expect(opts).toHaveLength(4);
    expect(opts.filter((o) => o.isCorrect)).toHaveLength(1);
    expect(opts.filter((o) => o.isTrap)).toHaveLength(1);

    const seg = highlightQuoteInSentence('This shows the Main Idea clearly.', 'main idea');
    expect(seg).toEqual({
      before: 'This shows the ',
      match: 'Main Idea',
      after: ' clearly.'
    });
    expect(highlightQuoteInSentence('No match here.', 'absent')).toBeNull();

    expect(computeReadingWpm(180, 60)).toBe(180);
    const summary = computePassageAttemptSummary(
      [
        { questionId: '1', questionType: 'tfng', isCorrect: true, fellForTrap: false },
        { questionId: '2', questionType: 'tfng', isCorrect: false, fellForTrap: true },
        { questionId: '3', questionType: 'gap_fill', isCorrect: true, fellForTrap: false }
      ],
      180,
      90
    );
    expect(summary).toEqual({
      total: 3,
      correct: 2,
      accuracyPct: 67,
      wpm: 120,
      missedByType: { tfng: 1 },
      fellForTraps: 1
    });
  });

  it('validates integrity across all 36 curated IELTS micro-passages', () => {
    expect(PASSAGES.length).toBeGreaterThanOrEqual(36);
    const topicsCovered = new Set(PASSAGES.map((p) => p.topic));
    expect(topicsCovered.size).toBe(READING_TOPICS.length);

    for (const p of PASSAGES) {
      const sentMap = new Map(p.sentences.map((s) => [s.id, s.text]));
      expect(p.questions.length).toBeGreaterThanOrEqual(3);
      for (const q of p.questions) {
        const evText = q.evidenceSentenceIds.map((id) => sentMap.get(id) ?? '').join(' ');
        expect(evText.toLowerCase(), `${q.id} quote missing`).toContain(
          q.evidenceQuote.toLowerCase()
        );
        if (q.type === 'gap_fill') {
          const check = evaluateGapFillAnswer(q.acceptedAnswers[0], q);
          expect(check.isCorrect, `${q.id} primary answer invalid`).toBe(true);
          expect(check.exceededWordLimit, `${q.id} exceeds maxWords`).toBe(false);
        }
      }
    }
  });

  it('keeps TFNG trap labels pedagogically consistent across all 36 passages', () => {
    const extremePattern =
      /\b(all|every|only|never|always|sole|purely|completely|entire|permanently|alone|most)\b/i;

    for (const p of PASSAGES) {
      for (const q of p.questions) {
        if (q.type !== 'tfng') continue;
        expect(TFNG_TRAP_META[q.trapType], `${q.id} unknown trapType`).toBeDefined();

        if (q.answer === 'TRUE' || q.answer === 'YES') {
          expect(q.trapType, `${q.id} TRUE/YES must use paraphrase_true`).toBe('paraphrase_true');
        } else {
          expect(q.trapType, `${q.id} non-TRUE cannot use paraphrase_true`).not.toBe(
            'paraphrase_true'
          );
        }

        if (q.answer === 'NOT GIVEN') {
          expect(q.trapType, `${q.id} NOT GIVEN must use false_vs_not_given`).toBe(
            'false_vs_not_given'
          );
        } else {
          expect(q.trapType, `${q.id} FALSE/NO cannot use false_vs_not_given`).not.toBe(
            'false_vs_not_given'
          );
        }

        if (q.trapType === 'qualifier_extreme') {
          expect(
            q.prompt,
            `${q.id} qualifier_extreme missing extreme qualifier in prompt`
          ).toMatch(extremePattern);
        }
      }
    }
  });

  it('groups all 36 passages into balanced readable paragraphs and supports explicit paragraph tags', () => {
    for (const p of PASSAGES) {
      const paras = groupPassageParagraphs(p.sentences);
      expect(paras.length, `${p.id} should split into at least 2 paragraphs`).toBeGreaterThanOrEqual(
        2
      );
      for (const para of paras) {
        expect(para.length, `${p.id} paragraph should have >= 2 sentences`).toBeGreaterThanOrEqual(
          2
        );
      }
      expect(paras.flat().map((s) => s.id)).toEqual(p.sentences.map((s) => s.id));
    }

    const explicit = groupPassageParagraphs([
      { id: 'a', text: 'First.', paragraph: 1 },
      { id: 'b', text: 'Second.', paragraph: 1 },
      { id: 'c', text: 'Third.', paragraph: 2 },
      { id: 'd', text: 'Fourth.', paragraph: 3 }
    ]);
    expect(explicit.map((g) => g.map((s) => s.id))).toEqual([['a', 'b'], ['c'], ['d']]);
  });

  it('provides explicit contradiction mappings for all FALSE/NO TFNG questions', () => {
    const falseQuestions = PASSAGES.flatMap((p) =>
      p.questions.filter(
        (q) => q.type === 'tfng' && (q.answer === 'FALSE' || q.answer === 'NO')
      )
    );
    expect(falseQuestions.length).toBe(30);

    for (const q of falseQuestions) {
      const map = q.paraphraseMap ?? [];
      const contradictions = map.filter((m) => m.relation === 'contradiction');
      expect(
        contradictions.length,
        `${q.id} missing contradiction entry in paraphraseMap`
      ).toBeGreaterThanOrEqual(1);
      for (const c of contradictions) {
        expect(c.passagePhrase.trim().length, `${q.id} empty passagePhrase`).toBeGreaterThan(0);
        expect(c.questionPhrase.trim().length, `${q.id} empty questionPhrase`).toBeGreaterThan(0);
      }
    }
  });

  it('uses declarative statements for all Y/N/NG prompts and keeps every gap-fill acceptedAnswer within maxWords', () => {
    const ynngQuestions = PASSAGES.flatMap((p) =>
      p.questions.filter((q) => q.type === 'tfng' && q.mode === 'ynng')
    );
    expect(ynngQuestions.length).toBeGreaterThan(0);
    for (const q of ynngQuestions) {
      const prompt = q.prompt.trim();
      expect(prompt.endsWith('?'), `${q.id} ynng prompt must be declarative`).toBe(false);
      expect(
        /^(Does the writer|Does the passage|Do the )\b/i.test(prompt),
        `${q.id} ynng prompt must not be a yes/no question`
      ).toBe(false);
    }

    const gapQuestions = PASSAGES.flatMap((p) =>
      p.questions.filter((q): q is GapFillQuestion => q.type === 'gap_fill')
    );
    expect(gapQuestions).toHaveLength(36);
    for (const q of gapQuestions) {
      for (const ans of q.acceptedAnswers) {
        const wc = countAnswerWords(ans);
        expect(wc, `${q.id} acceptedAnswer "${ans}" empty`).toBeGreaterThanOrEqual(1);
        expect(wc, `${q.id} acceptedAnswer "${ans}" exceeds maxWords=${q.maxWords}`).toBeLessThanOrEqual(
          q.maxWords
        );
      }
    }
  });
});
