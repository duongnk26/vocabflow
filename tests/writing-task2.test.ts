import { describe, expect, it } from 'vitest';
import {
  buildDynamicFsrsGuidedPrompts,
  evaluateGuidedWriting,
  GUIDED_TOPIC_TAG_MAP,
  readGuidedDrafts,
  resolveGuidedTargets,
  saveGuidedDraft,
  WRITING_DRAFTS_STORAGE_KEY,
  type GuidedTopicId
} from '../src/domain/writingGuided';
import {
  computeWritingProgressStats,
  readWritingHistory,
  recordWritingItemResult,
  WRITING_HISTORY_STORAGE_KEY,
  type WritingHistoryMap
} from '../src/domain/writingProgress';
import {
  buildShuffledChunkIndices,
  buildWritingRetrySession,
  buildWritingSession,
  computeWritingSummary,
  evaluateSentenceBuild,
  evaluateWritingChoice,
  filterWritingItems,
  formatChunkForDisplay,
  WRITING_ALL_ITEMS,
  WRITING_GUIDED_ITEMS,
  WRITING_TASK1_ITEMS,
  WRITING_TASK2_ITEMS,
  type Task1Focus,
  type Task1VisualType,
  type WritingBand,
  type WritingBuildItem,
  type WritingChoiceItem,
  type WritingChoiceQuestion
} from '../src/domain/writingTask2';
import type { EffectiveCard } from '../src/types/vocab';

function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    key(index: number) {
      return [...data.keys()][index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    }
  };
}

describe('writingTask2 data integrity', () => {
  it('contains 105 unique items split evenly across 3 modes and keeps all 45 legacy IDs', () => {
    expect(WRITING_TASK2_ITEMS).toHaveLength(105);
    const ids = new Set(WRITING_TASK2_ITEMS.map((i) => i.id));
    expect(ids.size).toBe(105);

    for (let i = 1; i <= 15; i += 1) {
      const suffix = String(i).padStart(2, '0');
      expect(ids.has(`w-con-${suffix}`)).toBe(true);
      expect(ids.has(`w-rep-${suffix}`)).toBe(true);
      expect(ids.has(`w-bld-${suffix}`)).toBe(true);
    }

    const connectors = WRITING_TASK2_ITEMS.filter((i) => i.mode === 'connector');
    const avoidRepeat = WRITING_TASK2_ITEMS.filter((i) => i.mode === 'avoid_repeat');
    const sentenceBuild = WRITING_TASK2_ITEMS.filter((i) => i.mode === 'sentence_build');

    expect(connectors).toHaveLength(35);
    expect(avoidRepeat).toHaveLength(35);
    expect(sentenceBuild).toHaveLength(35);
  });

  it('has valid bands, options/placeholders for choice items, and matching chunks for build items', () => {
    const validBands = new Set<WritingBand>(['4.5', '5.5', '6.0']);

    for (const item of WRITING_TASK2_ITEMS) {
      expect(item.band).toBeDefined();
      expect(validBands.has(item.band!)).toBe(true);
      expect(item.explainVi.trim().length).toBeGreaterThan(8);
      if (item.mode === 'guided_write') continue;
      expect(item.fullSentenceEn.trim().length).toBeGreaterThan(10);

      if (item.mode === 'sentence_build') {
        expect(item.chunks.length).toBeGreaterThanOrEqual(5);
        expect(new Set(item.chunks).size).toBe(item.chunks.length);
        expect(item.correctOrder.length).toBe(item.chunks.length);
        const built = item.correctOrder.map((idx) => item.chunks[idx]).join(' ');
        expect(built).toBe(item.fullSentenceEn);
      } else {
        expect(item.options).toHaveLength(4);
        expect(new Set(item.options).size).toBe(4);
        expect(item.correctIndex).toBeGreaterThanOrEqual(0);
        expect(item.correctIndex).toBeLessThan(item.options.length);

        if (item.mode === 'connector') {
          expect(item.promptEn).toContain('______');
        } else {
          expect(item.promptEn).toMatch(/\[[^\]]+\]/);
        }
      }
    }
  });

  it('covers all three band levels with enough items in each mode', () => {
    for (const mode of ['connector', 'avoid_repeat', 'sentence_build'] as const) {
      for (const band of ['4.5', '5.5', '6.0'] as const) {
        const subset = filterWritingItems({ modeFilter: mode, bandFilter: band });
        expect(subset.length).toBeGreaterThanOrEqual(8);
      }
    }
  });

  it('fixes grammar issues in w-rep-04 and w-rep-10', () => {
    const rep04 = WRITING_TASK2_ITEMS.find((i) => i.id === 'w-rep-04');
    const rep10 = WRITING_TASK2_ITEMS.find((i) => i.id === 'w-rep-10');
    expect(rep04?.promptEn).toContain('to hear');
    expect(rep10?.promptEn).toContain('[the local food]');
  });
});

describe('writingTask1 data integrity', () => {
  it('contains 30 unique Task 1 items and merges cleanly into 135 total items', () => {
    expect(WRITING_TASK1_ITEMS).toHaveLength(30);
    const ids = new Set(WRITING_TASK1_ITEMS.map((i) => i.id));
    expect(ids.size).toBe(30);

    for (let i = 1; i <= 30; i += 1) {
      expect(ids.has(`w-t1-${String(i).padStart(2, '0')}`)).toBe(true);
    }

    expect(WRITING_ALL_ITEMS).toHaveLength(160);
    expect(new Set(WRITING_ALL_ITEMS.map((i) => i.id)).size).toBe(160);
  });

  it('balances bands evenly and covers all focus types and visual types with valid data', () => {
    const bandCounts: Record<WritingBand, number> = { '4.5': 0, '5.5': 0, '6.0': 0 };
    const focuses = new Set<Task1Focus>();
    const visuals = new Set<Task1VisualType>();

    for (const item of WRITING_TASK1_ITEMS) {
      expect(item.mode).toBe('task1_data');
      expect(item.band).toBeDefined();
      bandCounts[item.band!] += 1;
      focuses.add(item.focus);
      visuals.add(item.visual.type);

      expect(item.options).toHaveLength(4);
      expect(new Set(item.options).size).toBe(4);
      expect(item.correctIndex).toBeGreaterThanOrEqual(0);
      expect(item.correctIndex).toBeLessThan(4);
      expect(item.visual.points.length).toBeGreaterThanOrEqual(3);
      expect(item.visual.points.length).toBeLessThanOrEqual(5);
      for (const pt of item.visual.points) {
        expect(Number.isFinite(pt.value)).toBe(true);
        if (pt.secondaryValue !== undefined) {
          expect(Number.isFinite(pt.secondaryValue)).toBe(true);
        }
      }
      expect(item.fullSentenceEn.trim().length).toBeGreaterThan(15);
      expect(item.explainVi.trim().length).toBeGreaterThan(8);
    }

    expect(bandCounts).toEqual({ '4.5': 10, '5.5': 10, '6.0': 10 });
    expect(focuses).toEqual(new Set(['trend_prep', 'overview', 'comparison', 'proportion']));
    expect(visuals).toEqual(new Set(['line', 'bar', 'table']));
  });

  it('builds a filtered Task 1 session with shuffled options', () => {
    const session = buildWritingSession({
      modeFilter: 'task1_data',
      bandFilter: '5.5',
      count: 5,
      rng: () => 0.37
    }) as WritingChoiceQuestion[];

    expect(session).toHaveLength(5);
    for (const q of session) {
      expect(q.item.mode).toBe('task1_data');
      expect(q.item.band).toBe('5.5');
      expect(q.shuffledOptions).toHaveLength(4);
      expect(q.shuffledOptions[q.correctIndex]).toBe(
        (q.item as WritingChoiceItem).options[(q.item as WritingChoiceItem).correctIndex]
      );
    }
  });
});

describe('writingProgress storage', () => {
  it('returns empty map for missing or corrupted JSON and skips invalid entries', () => {
    expect(readWritingHistory(createMemoryStorage())).toEqual({});
    expect(
      readWritingHistory(createMemoryStorage({ [WRITING_HISTORY_STORAGE_KEY]: '{bad-json' }))
    ).toEqual({});

    const mixed = createMemoryStorage({
      [WRITING_HISTORY_STORAGE_KEY]: JSON.stringify({
        'w-con-01': { attempts: 3, correct: 5, lastResult: 'correct', lastSeenAt: 100 },
        'bad-zero': { attempts: 0, correct: 0, lastResult: 'wrong', lastSeenAt: 100 },
        'bad-result': { attempts: 2, correct: 1, lastResult: 'maybe', lastSeenAt: 100 },
        'bad-null': null
      })
    });
    expect(readWritingHistory(mixed)).toEqual({
      'w-con-01': { attempts: 3, correct: 3, lastResult: 'correct', lastSeenAt: 100 }
    });
  });

  it('tracks attempts, correct count, and transitions across wrong/correct results', () => {
    const storage = createMemoryStorage();
    recordWritingItemResult('w-con-01', true, 1000, storage);
    let history = recordWritingItemResult('w-con-01', false, 2000, storage);
    expect(history['w-con-01']).toEqual({
      attempts: 2,
      correct: 1,
      lastResult: 'wrong',
      lastSeenAt: 2000
    });

    history = recordWritingItemResult('w-con-01', true, 3000, storage);
    expect(history['w-con-01']).toEqual({
      attempts: 3,
      correct: 2,
      lastResult: 'correct',
      lastSeenAt: 3000
    });
  });

  it('computes progress stats accurately for a given item pool', () => {
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    const history: WritingHistoryMap = {
      a: { attempts: 1, correct: 1, lastResult: 'correct', lastSeenAt: 10 },
      b: { attempts: 2, correct: 1, lastResult: 'wrong', lastSeenAt: 20 },
      other: { attempts: 1, correct: 1, lastResult: 'correct', lastSeenAt: 30 }
    };
    expect(computeWritingProgressStats(items, history)).toEqual({
      total: 4,
      seen: 2,
      mastered: 1,
      missed: 1
    });
  });
});

describe('writingTask2 logic', () => {
  it('filters by mode and band and caps session count properly', () => {
    const session = buildWritingSession({
      modeFilter: 'connector',
      bandFilter: '6.0',
      count: 5,
      rng: () => 0.42
    });
    expect(session).toHaveLength(5);
    expect(session.every((q) => q.item.mode === 'connector' && q.item.band === '6.0')).toBe(true);
  });

  it('prioritizes wrong items, then unseen items, then oldest mastered items', () => {
    const subset = WRITING_TASK2_ITEMS.slice(0, 6);
    const history: WritingHistoryMap = {
      [subset[0].id]: { attempts: 2, correct: 2, lastResult: 'correct', lastSeenAt: 300 },
      [subset[1].id]: { attempts: 1, correct: 1, lastResult: 'correct', lastSeenAt: 100 },
      [subset[2].id]: { attempts: 1, correct: 0, lastResult: 'wrong', lastSeenAt: 200 },
      [subset[3].id]: { attempts: 2, correct: 1, lastResult: 'wrong', lastSeenAt: 400 }
    };

    const session = buildWritingSession({
      items: subset,
      modeFilter: 'all',
      history,
      count: 6,
      rng: () => 0.5
    });
    const pickedIds = session.map((q) => q.item.id);

    // First 2 must be wrong items
    expect(new Set(pickedIds.slice(0, 2))).toEqual(new Set([subset[2].id, subset[3].id]));
    // Next 2 must be unseen items
    expect(new Set(pickedIds.slice(2, 4))).toEqual(new Set([subset[4].id, subset[5].id]));
    // Last 2 must be mastered items ordered oldest -> newest
    expect(pickedIds.slice(4, 6)).toEqual([subset[1].id, subset[0].id]);
  });

  it('shuffles sentence_build chunks away from the exact solved order', () => {
    const buildItem = WRITING_TASK2_ITEMS.find(
      (i): i is WritingBuildItem => i.mode === 'sentence_build'
    )!;
    const shuffled = buildShuffledChunkIndices(buildItem, () => 0.99);
    expect(shuffled.length).toBe(buildItem.chunks.length);
    expect(shuffled.every((v, idx) => v === buildItem.correctOrder[idx])).toBe(false);
  });

  it('evaluates choice and build answers accurately', () => {
    const choiceItem = WRITING_TASK2_ITEMS.find(
      (i): i is WritingChoiceItem => i.mode === 'connector'
    )!;
    expect(evaluateWritingChoice(choiceItem, choiceItem.correctIndex)).toBe(true);
    expect(evaluateWritingChoice(choiceItem, (choiceItem.correctIndex + 1) % 4)).toBe(false);

    const buildItem = WRITING_TASK2_ITEMS.find(
      (i): i is WritingBuildItem => i.mode === 'sentence_build'
    )!;
    expect(evaluateSentenceBuild(buildItem, buildItem.correctOrder)).toBe(true);
    expect(evaluateSentenceBuild(buildItem, [...buildItem.correctOrder].reverse())).toBe(false);
    expect(evaluateSentenceBuild(buildItem, buildItem.correctOrder.slice(0, 2))).toBe(false);
  });

  it('shuffles choice options while preserving correct answer mapping across seeds', () => {
    const positions = new Set<number>();
    const makeRng = (seed: number) => {
      let s = seed;
      return () => {
        s = (s * 16807) % 2147483647;
        return (s - 1) / 2147483646;
      };
    };

    for (let seed = 1; seed <= 20; seed += 1) {
      const session = buildWritingSession({
        modeFilter: 'avoid_repeat',
        count: 15,
        rng: makeRng(seed)
      }) as WritingChoiceQuestion[];

      for (const q of session) {
        expect(q.shuffledOptions).toHaveLength(4);
        expect([...q.shuffledOptions].sort()).toEqual([...q.item.options].sort());
        expect(q.shuffledOptions[q.correctIndex]).toBe(q.item.options[q.item.correctIndex]);
        expect(evaluateWritingChoice(q, q.correctIndex)).toBe(true);
        expect(evaluateWritingChoice(q, (q.correctIndex + 1) % 4)).toBe(false);
        positions.add(q.correctIndex);
      }
    }

    expect(positions.size).toBe(4);
  });

  it('formats sentence_build chunks by stripping trailing period and lowering regular starts', () => {
    expect(formatChunkForDisplay('Although online learning')).toBe('although online learning');
    expect(formatChunkForDisplay('can be reduced.')).toBe('can be reduced');
    expect(formatChunkForDisplay('In conclusion,')).toBe('in conclusion,');
    expect(formatChunkForDisplay('I strongly believe')).toBe('I strongly believe');
    expect(formatChunkForDisplay('English is useful.')).toBe('English is useful');
    expect(formatChunkForDisplay('IELTS candidates need')).toBe('IELTS candidates need');
  });

  it('computes summary and builds retry session', () => {
    const summary = computeWritingSummary([
      { itemId: '1', mode: 'connector', isCorrect: true },
      { itemId: '2', mode: 'avoid_repeat', isCorrect: false },
      { itemId: '3', mode: 'sentence_build', isCorrect: true }
    ]);
    expect(summary).toEqual({ total: 3, correct: 2, accuracyPct: 67 });

    const buildItem = WRITING_TASK2_ITEMS.find((i) => i.mode === 'sentence_build')!;
    const retry = buildWritingRetrySession([WRITING_TASK2_ITEMS[0], buildItem]);
    expect(retry).toHaveLength(2);
    expect(retry[1].item.mode).toBe('sentence_build');
  });
});

function makeMockCard(overrides: Partial<EffectiveCard> & Pick<EffectiveCard, 'id' | 'word' | 'tag'>): EffectiveCard {
  return {
    deck: 'ielts4to6',
    meaning: 'nghĩa mẫu',
    ipa: '',
    pos: 'n',
    exampleEn: '',
    exampleVi: '',
    repetitions: 2,
    interval: 6,
    easeFactor: 2.5,
    nextReview: 0,
    lastReviewed: 1000,
    lapses: 0,
    isNew: false,
    isSuspended: false,
    ...overrides
  } as EffectiveCard;
}

describe('writingGuided data integrity & logic', () => {
  it('contains 25 unique guided prompts covering all 9 IELTS topics and passing sample answers', () => {
    expect(WRITING_GUIDED_ITEMS).toHaveLength(25);
    const ids = new Set(WRITING_GUIDED_ITEMS.map((i) => i.id));
    expect(ids.size).toBe(25);

    const topics = new Set<GuidedTopicId>();
    const bandCounts: Record<WritingBand, number> = { '4.5': 0, '5.5': 0, '6.0': 0 };

    for (const item of WRITING_GUIDED_ITEMS) {
      expect(item.mode).toBe('guided_write');
      expect(item.fallbackTargets).toHaveLength(3);
      topics.add(item.topicId);
      bandCounts[item.band!] += 1;

      const fallbackTargets = item.fallbackTargets.map((text) => ({
        text,
        source: 'suggested' as const,
        matchCandidates: [text]
      }));
      const evalResult = evaluateGuidedWriting(item.sampleAnswerEn, fallbackTargets);
      expect(evalResult.isPassed).toBe(true);
    }

    expect(topics.size).toBe(9);
    expect(bandCounts).toEqual({ '4.5': 8, '5.5': 9, '6.0': 8 });
  });

  it('pulls up to 2 learned FSRS cards for the matching topic and fills with fallback targets', () => {
    const item = WRITING_GUIDED_ITEMS.find((i) => i.topicId === 'education')!;
    const cards = [
      makeMockCard({
        id: 'c1',
        word: 'tuition fee',
        tag: GUIDED_TOPIC_TAG_MAP.education,
        collocations: ['high tuition fees'],
        meaning: 'học phí',
        lapses: 2
      }),
      makeMockCard({
        id: 'c2',
        word: 'curriculum',
        tag: GUIDED_TOPIC_TAG_MAP.education,
        meaning: 'chương trình học',
        lapses: 1
      }),
      makeMockCard({
        id: 'c3',
        word: 'solar panel',
        tag: GUIDED_TOPIC_TAG_MAP.environment,
        meaning: 'tấm pin mặt trời'
      })
    ];

    const targets = resolveGuidedTargets(item, cards, () => 0.2);
    expect(targets).toHaveLength(3);
    expect(targets[0].source).toBe('fsrs');
    expect(targets[1].source).toBe('fsrs');
    expect(targets[2].source).toBe('suggested');
    expect(targets.some((t) => t.text === 'high tuition fees' || t.text === 'curriculum')).toBe(true);
  });

  it('evaluates guided writing with word count, target inflection matching, and punctuation', () => {
    const targets = [
      {
        text: 'reduce waste',
        source: 'suggested' as const,
        matchCandidates: ['reduce waste']
      }
    ];

    // Too short
    expect(evaluateGuidedWriting('We reduce waste.', targets).isPassed).toBe(false);
    // Missing punctuation
    expect(
      evaluateGuidedWriting(
        'Many local families try to reduce waste every single day at home',
        targets
      ).isPassed
    ).toBe(false);
    // Missing target word
    expect(
      evaluateGuidedWriting(
        'Many local families try to protect nature every single day at home.',
        targets
      ).isPassed
    ).toBe(false);
    // Inflected target passes ("reduced waste")
    const passed = evaluateGuidedWriting(
      'Many local families successfully reduced waste by bringing reusable bags to the market.',
      targets
    );
    expect(passed.isPassed).toBe(true);
    expect(passed.matchedTargets).toEqual(['reduce waste']);
  });

  it('generates dynamic FSRS prompts only when at least 2 learned cards exist', () => {
    expect(buildDynamicFsrsGuidedPrompts([], 5)).toEqual([]);
    expect(
      buildDynamicFsrsGuidedPrompts(
        [makeMockCard({ id: 'only1', word: 'emission', tag: GUIDED_TOPIC_TAG_MAP.environment })],
        5
      )
    ).toEqual([]);

    const cards = [
      makeMockCard({ id: 'a', word: 'emission', tag: GUIDED_TOPIC_TAG_MAP.environment, lapses: 2 }),
      makeMockCard({ id: 'b', word: 'commuter', tag: GUIDED_TOPIC_TAG_MAP.cities, lapses: 1 }),
      makeMockCard({ id: 'c', word: 'curriculum', tag: GUIDED_TOPIC_TAG_MAP.education })
    ];
    const dynamic = buildDynamicFsrsGuidedPrompts(cards, 4, () => 0.3);
    expect(dynamic).toHaveLength(4);
    expect(dynamic[0].item.isDynamicFsrs).toBe(true);
    expect(dynamic[0].targets.every((t) => t.source === 'fsrs')).toBe(true);
  });

  it('saves and reads guided drafts safely', () => {
    expect(readGuidedDrafts(createMemoryStorage({ [WRITING_DRAFTS_STORAGE_KEY]: '{broken' }))).toEqual(
      {}
    );
    const storage = createMemoryStorage();
    saveGuidedDraft('w-gde-01', 'Learning English helps students get better jobs abroad.', true, 5000, storage);
    expect(readGuidedDrafts(storage)).toEqual({
      'w-gde-01': {
        text: 'Learning English helps students get better jobs abroad.',
        updatedAt: 5000,
        passed: true
      }
    });
  });
});
