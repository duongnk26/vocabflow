import { describe, expect, it } from 'vitest';
import { IELTS_TOPIC_TAG_MAP } from '../src/data/ielts4to6';
import {
  buildRecordingFilename,
  buildSpeakingPart2AudioKey,
  buildSpeakingPart3AudioKey,
  countLearnedTopicCollocations,
  getRecordingFileExtension,
  pickRandomCueCard,
  readSpeakingHistory,
  recordSpeakingCompletion,
  resolveTargetCollocations,
  SPEAKING_CUE_CARDS,
  SPEAKING_HISTORY_STORAGE_KEY,
  SPEAKING_TOPIC_ORDER,
  type SpeakingTopicId
} from '../src/domain/speakingDrill';
import speakingAudioManifest from '../src/data/speakingAudioManifest.json';
import type { EffectiveCard } from '../src/types/vocab';

function makeMockStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    }
  };
}

function makeCard(overrides: Partial<EffectiveCard> & Pick<EffectiveCard, 'id' | 'word' | 'tag'>): EffectiveCard {
  return {
    deck: 'ielts4to6',
    pos: 'verb phrase',
    ipa: '/test/',
    meaning: 'nghĩa mẫu',
    exampleEn: 'Example sentence.',
    exampleVi: 'Câu ví dụ.',
    note: '',
    repetitions: 1,
    interval: 1,
    easeFactor: 2.5,
    nextReview: Date.now(),
    isNew: false,
    lastReviewed: Date.now(),
    createdAt: Date.now(),
    isCatalog: true,
    isCustom: false,
    state: 'review',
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

describe('speakingCueCards.json dataset integrity', () => {
  it('contains 24 unique cue cards covering all 9 IELTS topics with complete fields', () => {
    expect(SPEAKING_CUE_CARDS).toHaveLength(24);

    const cardIds = new Set<string>();
    const part3Ids = new Set<string>();
    const topicCounts: Record<SpeakingTopicId, number> = {
      education: 0,
      environment: 0,
      work: 0,
      health: 0,
      technology: 0,
      society: 0,
      cities: 0,
      economy: 0,
      culture: 0
    };

    for (const card of SPEAKING_CUE_CARDS) {
      expect(card.id.trim().length).toBeGreaterThan(0);
      expect(cardIds.has(card.id)).toBe(false);
      cardIds.add(card.id);

      expect(SPEAKING_TOPIC_ORDER).toContain(card.topicId);
      topicCounts[card.topicId] += 1;

      expect(card.titleEn.trim().length).toBeGreaterThan(0);
      expect(card.titleVi.trim().length).toBeGreaterThan(0);
      expect(card.prompt.trim().length).toBeGreaterThan(0);
      expect(card.bullets).toHaveLength(4);
      for (const b of card.bullets) {
        expect(b.trim().length).toBeGreaterThan(0);
      }

      expect(card.ideaHintsVi.length).toBeGreaterThanOrEqual(2);
      expect(card.fallbackCollocations.length).toBeGreaterThanOrEqual(4);

      expect(card.part3).toHaveLength(3);
      for (const q of card.part3) {
        expect(q.id.trim().length).toBeGreaterThan(0);
        expect(part3Ids.has(q.id)).toBe(false);
        part3Ids.add(q.id);
        expect(q.questionEn.trim().length).toBeGreaterThan(0);
        expect(q.questionVi.trim().length).toBeGreaterThan(0);
        expect(q.frameEn.trim().length).toBeGreaterThan(0);
        expect(q.keyIdeaVi.trim().length).toBeGreaterThan(0);
      }
    }

    for (const topicId of SPEAKING_TOPIC_ORDER) {
      expect(topicCounts[topicId]).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('resolveTargetCollocations & countLearnedTopicCollocations', () => {
  const eduCard = SPEAKING_CUE_CARDS.find((c) => c.topicId === 'education')!;

  it('falls back cleanly to suggested collocations when no learned cards exist', () => {
    const result = resolveTargetCollocations(eduCard, [], 6);
    expect(result.length).toBe(eduCard.fallbackCollocations.length);
    expect(result.every((item) => item.source === 'suggested')).toBe(true);
    expect(countLearnedTopicCollocations('education', [])).toBe(0);
  });

  it('prioritizes learned non-suspended ielts4to6 cards in the same topic and deduplicates case-insensitively', () => {
    const fallbackFirst = eduCard.fallbackCollocations[0];
    const cards: EffectiveCard[] = [
      makeCard({
        id: 'c1',
        word: 'build confidence',
        tag: IELTS_TOPIC_TAG_MAP.education,
        collocations: [fallbackFirst.toUpperCase()],
        meaning: 'xây dựng sự tự tin',
        repetitions: 5
      }),
      makeCard({
        id: 'c2',
        word: 'pursue higher education',
        tag: IELTS_TOPIC_TAG_MAP.education,
        collocations: ['pursue higher education abroad'],
        meaning: 'theo đuổi đại học',
        repetitions: 2
      }),
      makeCard({
        id: 'c3-new',
        word: 'tuition fees',
        tag: IELTS_TOPIC_TAG_MAP.education,
        isNew: true,
        repetitions: 0
      }),
      makeCard({
        id: 'c4-suspended',
        word: 'drop out',
        tag: IELTS_TOPIC_TAG_MAP.education,
        isSuspended: true,
        repetitions: 10
      }),
      makeCard({
        id: 'c5-other-topic',
        word: 'reduce emissions',
        tag: IELTS_TOPIC_TAG_MAP.environment,
        repetitions: 9
      })
    ];

    expect(countLearnedTopicCollocations('education', cards)).toBe(2);

    const resolved = resolveTargetCollocations(eduCard, cards, 6);
    expect(resolved).toHaveLength(6);
    expect(resolved[0].source).toBe('learned');
    expect(resolved[0].text).toBe(fallbackFirst.toUpperCase());
    expect(resolved[0].meaningVi).toBe('xây dựng sự tự tin');
    expect(resolved[1].source).toBe('learned');
    expect(resolved[1].text).toBe('pursue higher education abroad');

    const keys = resolved.map((r) => r.text.toLowerCase());
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('pickRandomCueCard', () => {
  it('prioritizes unpracticed cue cards and respects topic filter + excludeId', () => {
    const eduCards = SPEAKING_CUE_CARDS.filter((c) => c.topicId === 'education');
    const history = {
      [eduCards[0].id]: { count: 2, lastPracticedAt: 100, lastMode: 'three_rounds' as const },
      [eduCards[1].id]: { count: 1, lastPracticedAt: 200, lastMode: 'exam' as const }
    };

    const picked = pickRandomCueCard(SPEAKING_CUE_CARDS, history, 'education', undefined, () => 0);
    expect(picked?.id).toBe(eduCards[2].id);

    const allPracticed = Object.fromEntries(
      eduCards.map((c) => [c.id, { count: 1, lastPracticedAt: 100, lastMode: 'exam' as const }])
    );
    const fallbackPicked = pickRandomCueCard(
      SPEAKING_CUE_CARDS,
      allPracticed,
      'education',
      eduCards[0].id,
      () => 0
    );
    expect(fallbackPicked?.id).not.toBe(eduCards[0].id);
    expect(fallbackPicked?.topicId).toBe('education');
  });
});

describe('recording filenames & extensions', () => {
  it('maps mime types to clean extensions and sanitizes Vietnamese labels', () => {
    expect(getRecordingFileExtension('audio/mp4')).toBe('m4a');
    expect(getRecordingFileExtension('audio/ogg;codecs=opus')).toBe('ogg');
    expect(getRecordingFileExtension('audio/webm;codecs=opus')).toBe('webm');
    expect(getRecordingFileExtension('')).toBe('webm');

    expect(
      buildRecordingFilename('edu-inspiring-teacher', 'Lượt 3', 'audio/webm;codecs=opus')
    ).toBe('speaking-edu-inspiring-teacher-luot-3.webm');
    expect(buildRecordingFilename('env-green-place', 'Phần 2', 'audio/mp4')).toBe(
      'speaking-env-green-place-phan-2.m4a'
    );
    expect(buildRecordingFilename('tech-useful-app', 'Câu 1', 'audio/ogg')).toBe(
      'speaking-tech-useful-app-cau-1.ogg'
    );
  });
});

describe('speaking history storage', () => {
  it('reads empty safely, increments counts, persists mode, and survives corrupt JSON', () => {
    const emptyStorage = makeMockStorage();
    expect(readSpeakingHistory(emptyStorage)).toEqual({});

    const first = recordSpeakingCompletion('edu-inspiring-teacher', 'three_rounds', 1000, emptyStorage);
    expect(first['edu-inspiring-teacher']).toEqual({
      count: 1,
      lastPracticedAt: 1000,
      lastMode: 'three_rounds'
    });

    const second = recordSpeakingCompletion('edu-inspiring-teacher', 'exam', 2000, emptyStorage);
    expect(second['edu-inspiring-teacher']).toEqual({
      count: 2,
      lastPracticedAt: 2000,
      lastMode: 'exam'
    });

    expect(readSpeakingHistory(emptyStorage)).toEqual(second);

    const corruptStorage = makeMockStorage({ [SPEAKING_HISTORY_STORAGE_KEY]: '{broken-json' });
    expect(readSpeakingHistory(corruptStorage)).toEqual({});
  });
});

describe('speakingAudioManifest.json coverage', () => {
  it('covers all 24 Part 2 cue cards and all 72 Part 3 questions', () => {
    const entries = speakingAudioManifest.entries as Record<string, string>;
    expect(Object.keys(entries)).toHaveLength(96);

    for (const card of SPEAKING_CUE_CARDS) {
      const p2Key = buildSpeakingPart2AudioKey(card.id);
      expect(entries[p2Key], `missing ${p2Key}`).toMatch(/^\/audio\/speaking\/p2-.+\.mp3$/);

      for (const q of card.part3) {
        const p3Key = buildSpeakingPart3AudioKey(q.id);
        expect(entries[p3Key], `missing ${p3Key}`).toMatch(/^\/audio\/speaking\/p3-.+\.mp3$/);
      }
    }
  });
});
