import { beforeEach, describe, expect, it } from 'vitest';
import {
  analyzeParagraphOffline,
  clearParagraphWip,
  composePeelParagraph,
  countParagraphWords,
  filterParagraphItems,
  MIN_PARAGRAPH_ANALYZE_WORDS,
  PARAGRAPH_DRAFTS_STORAGE_KEY,
  PEEL_STEP_META,
  readParagraphDrafts,
  readParagraphWips,
  resolveParagraphTargets,
  saveParagraphDraft,
  saveParagraphWip,
  splitTextIntoPeelSlots,
  TASK1_FSRS_TAG,
  WRITING_PARAGRAPH_ITEMS
} from '../src/domain/writingParagraph';
import { GUIDED_TOPIC_TAG_MAP, type GuidedTopicId } from '../src/domain/writingGuided';
import type { EffectiveCard } from '../src/types/vocab';

function makeMockCard(overrides: Partial<EffectiveCard> = {}): EffectiveCard {
  return {
    id: 'card-1',
    word: 'renewable energy',
    ipa: '/rɪˈnjuːəbl ˈenədʒi/',
    meaning: 'năng lượng tái tạo',
    example: 'Renewable energy reduces carbon emissions.',
    exampleVi: 'Năng lượng tái tạo giúp giảm khí thải carbon.',
    deck: 'ielts4to6',
    tag: GUIDED_TOPIC_TAG_MAP.environment,
    isNew: false,
    isSuspended: false,
    isCustom: false,
    lapses: 1,
    lastReviewed: Date.now() - 10_000,
    ...overrides
  } as EffectiveCard;
}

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

describe('writingParagraph dataset & analyzer', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true
    });
  });

  it('contains 18 well-formed items (12 Task 2 PEEL + 6 Task 1) with balanced bands and topics', () => {
    expect(WRITING_PARAGRAPH_ITEMS).toHaveLength(18);

    const ids = new Set(WRITING_PARAGRAPH_ITEMS.map((item) => item.id));
    expect(ids.size).toBe(18);

    const task2 = WRITING_PARAGRAPH_ITEMS.filter((i) => i.taskType === 'task2_peel');
    const task1 = WRITING_PARAGRAPH_ITEMS.filter((i) => i.taskType === 'task1_overview');
    expect(task2).toHaveLength(12);
    expect(task1).toHaveLength(6);

    // Band balance
    const t2Bands = { '4.5': 0, '5.5': 0, '6.0': 0 };
    for (const item of task2) t2Bands[item.band] += 1;
    expect(t2Bands).toEqual({ '4.5': 4, '5.5': 4, '6.0': 4 });

    const t1Bands = { '4.5': 0, '5.5': 0, '6.0': 0 };
    for (const item of task1) t1Bands[item.band] += 1;
    expect(t1Bands).toEqual({ '4.5': 2, '5.5': 2, '6.0': 2 });

    // All 9 IELTS topics covered in Task 2
    const coveredTopics = new Set(task2.map((i) => i.topicId).filter(Boolean));
    for (const topicId of Object.keys(GUIDED_TOPIC_TAG_MAP) as GuidedTopicId[]) {
      expect(coveredTopics.has(topicId), `Missing topic ${topicId}`).toBe(true);
    }

    // Task 1 visuals: 2 line, 2 bar, 2 table, valid focus
    const visualCounts = { line: 0, bar: 0, table: 0 };
    for (const item of task1) {
      expect(item.visual).toBeDefined();
      expect(item.focus).toMatch(/^(overview|comparison|trend_prep|proportion)$/);
      expect(item.visual!.points.length).toBeGreaterThanOrEqual(3);
      visualCounts[item.visual!.type] += 1;
    }
    expect(visualCounts).toEqual({ line: 2, bar: 2, table: 2 });
  });

  it('passes offline 4-criteria analysis for every sampleBand6En paragraph', () => {
    for (const item of WRITING_PARAGRAPH_ITEMS) {
      const targets = resolveParagraphTargets(item, []);
      const result = analyzeParagraphOffline(item.sampleBand6En, item, targets);

      expect(
        result.isPassed,
        `${item.id} failed (${result.passedCount}/4): ${JSON.stringify(
          result.criteria.filter((c) => !c.passed).map((c) => `${c.shortLabel}: ${c.detailVi}`)
        )}`
      ).toBe(true);
      expect(result.passedCount, `${item.id} should pass all 4 criteria`).toBe(4);
      expect(result.wordCount).toBeGreaterThanOrEqual(item.minWords);
      expect(result.wordCount).toBeLessThanOrEqual(item.maxWords);
    }
  });

  it('composes PEEL slots cleanly with automatic punctuation', () => {
    const composed = composePeelParagraph({
      point: '  Schools should teach practical skills ',
      explain: 'Theory alone is not enough.',
      example: '',
      link: 'Therefore, students adapt faster!'
    });
    expect(composed).toBe(
      'Schools should teach practical skills. Theory alone is not enough. Therefore, students adapt faster!'
    );
  });

  it('filters paragraph items by task type and band', () => {
    expect(filterParagraphItems(WRITING_PARAGRAPH_ITEMS, 'task1_overview', 'all')).toHaveLength(6);
    expect(filterParagraphItems(WRITING_PARAGRAPH_ITEMS, 'task2_peel', '6.0')).toHaveLength(4);
    expect(filterParagraphItems(WRITING_PARAGRAPH_ITEMS, 'all', '4.5')).toHaveLength(6);
  });

  it('pulls learned FSRS cards for both Task 2 topics and Task 1 charts', () => {
    const envItem = WRITING_PARAGRAPH_ITEMS.find((i) => i.topicId === 'environment')!;
    const envCard = makeMockCard({
      id: 'env-1',
      word: 'carbon footprint',
      collocations: ['reduce carbon footprint'],
      meaning: 'giảm dấu chân carbon',
      tag: GUIDED_TOPIC_TAG_MAP.environment
    });
    const envTargets = resolveParagraphTargets(envItem, [envCard], () => 0);
    expect(envTargets[0].source).toBe('fsrs');
    expect(envTargets[0].text).toBe('reduce carbon footprint');
    expect(envTargets).toHaveLength(3);

    const t1Item = WRITING_PARAGRAPH_ITEMS.find((i) => i.taskType === 'task1_overview')!;
    const t1Card = makeMockCard({
      id: 't1-1',
      word: 'fluctuate',
      collocations: ['fluctuate slightly'],
      meaning: 'dao động nhẹ',
      tag: TASK1_FSRS_TAG
    });
    const t1Targets = resolveParagraphTargets(t1Item, [t1Card], () => 0);
    expect(t1Targets[0].source).toBe('fsrs');
    expect(t1Targets[0].text).toBe('fluctuate slightly');
    expect(t1Targets).toHaveLength(3);
  });

  it('flags short paragraphs, repeated content words, overused linkers, and missing complex clauses', () => {
    const item = WRITING_PARAGRAPH_ITEMS[0];
    const targets = resolveParagraphTargets(item, []);

    const weakText =
      'People need people skills for life. However, people forget skills. However, daily life is hard for people';
    const result = analyzeParagraphOffline(weakText, item, targets);

    expect(result.isPassed).toBe(false);
    expect(countParagraphWords(weakText)).toBeLessThan(item.minWords);
    expect(result.criteria.find((c) => c.key === 'taskResponse')?.passed).toBe(false);
    expect(result.overusedLinkers.some((l) => l.linker === 'however' && l.count === 2)).toBe(true);
    expect(result.criteria.find((c) => c.key === 'coherence')?.passed).toBe(false);
    expect(result.repeatedWords.some((r) => r.word === 'people' && r.count >= 3)).toBe(true);
    expect(result.criteria.find((c) => c.key === 'lexical')?.passed).toBe(false);
    expect(result.punctuationOk).toBe(false);
    expect(result.criteria.find((c) => c.key === 'grammar')?.passed).toBe(false);
  });

  it('saves and restores paragraph drafts in localStorage', () => {
    saveParagraphDraft('w-para-01', 'Sample paragraph text.', true, 4, 1700000000000);
    const loaded = readParagraphDrafts();
    expect(loaded['w-para-01']).toEqual({
      text: 'Sample paragraph text.',
      updatedAt: 1700000000000,
      passed: true,
      passedCount: 4
    });

    window.localStorage.setItem(PARAGRAPH_DRAFTS_STORAGE_KEY, '{broken-json');
    expect(readParagraphDrafts()).toEqual({});
  });

  it('auto-saves, clears when empty, and removes paragraph WIP drafts', () => {
    saveParagraphWip(
      'w-para-01',
      {
        inputMode: 'peel',
        slots: { point: 'First sentence.', explain: '', example: '', link: '' },
        freeformText: ''
      },
      1700000000001
    );
    expect(readParagraphWips()['w-para-01']).toEqual({
      inputMode: 'peel',
      slots: { point: 'First sentence.', explain: '', example: '', link: '' },
      freeformText: '',
      updatedAt: 1700000000001
    });

    // Clearing text deletes the entry automatically
    saveParagraphWip('w-para-01', {
      inputMode: 'peel',
      slots: { point: '   ', explain: '', example: '', link: '' },
      freeformText: ''
    });
    expect(readParagraphWips()['w-para-01']).toBeUndefined();

    // Explicit clear removes submitted WIP
    saveParagraphWip('w-para-02', {
      inputMode: 'freeform',
      slots: { point: '', explain: '', example: '', link: '' },
      freeformText: 'Draft text.'
    });
    clearParagraphWip('w-para-02');
    expect(readParagraphWips()['w-para-02']).toBeUndefined();
  });

  it('splits freeform text back into PEEL slots and joins extra sentences into link', () => {
    expect(splitTextIntoPeelSlots('   ')).toEqual({
      point: '',
      explain: '',
      example: '',
      link: ''
    });

    expect(splitTextIntoPeelSlots('First sentence. Second sentence!')).toEqual({
      point: 'First sentence.',
      explain: 'Second sentence!',
      example: '',
      link: ''
    });

    expect(
      splitTextIntoPeelSlots('One. Two. Three. Four? Five.')
    ).toEqual({
      point: 'One.',
      explain: 'Two.',
      example: 'Three.',
      link: 'Four? Five.'
    });
  });

  it('defines unified 20-word analyze threshold and distinct Task 1 step metadata', () => {
    expect(MIN_PARAGRAPH_ANALYZE_WORDS).toBe(20);

    const slots: Array<keyof typeof PEEL_STEP_META> = ['point', 'explain', 'example', 'link'];
    expect(slots.map((k) => PEEL_STEP_META[k].task1Badge)).toEqual(['O', 'D1', 'D2', 'D3']);
    expect(slots.map((k) => PEEL_STEP_META[k].badge)).toEqual(['P', 'E', 'E', 'L']);

    for (const k of slots) {
      expect(PEEL_STEP_META[k].task1PlaceholderEn.length).toBeGreaterThan(0);
      expect(PEEL_STEP_META[k].placeholderEn).not.toContain('/');
      expect(PEEL_STEP_META[k].task1PlaceholderEn).not.toContain('/');
    }
  });
});
