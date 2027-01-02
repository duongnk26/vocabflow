import { describe, expect, it } from 'vitest';
import {
  areEquivalentNumericOrDate,
  BLANK_SHEET_PRESETS,
  buildBlankTimedSheet,
  buildBookSubSection,
  buildCambridgeWeeklyPlan,
  checkWordLimit,
  clearBookSheetWip,
  computeElapsedSeconds,
  countIeltsTokens,
  estimateAcademicBand,
  expandCambridgeAnswerNotation,
  formatWordLimitVi,
  getAvailableSlicesForSection,
  gradeBookAnswer,
  gradeBookSection,
  parseParaphraseBridge,
  parseWordLimit,
  readBookSheetHistory,
  readBookSheetWip,
  recordBookSheetCompletion,
  resolveBookRepairDrill,
  saveBookSheetWip,
  type BookAnswerKeyItem,
  type BookSheetWipDraft
} from '../src/domain/bookAnswerSheet';
import {
  BOOK_PACK_MANIFEST,
  CORE_CAMBRIDGE_BOOK_IDS,
  DEMO_CALIBRATION_PACK,
  getBookTestPartOutlines,
  loadBookPack
} from '../src/data/books';
import {
  createStudyAssignment,
  QUICK_BOOK_REFS,
  WEEKLY_ASSIGNMENT_PRESETS
} from '../src/domain/studyAssignments';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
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

describe('expandCambridgeAnswerNotation', () => {
  it('expands optional parenthetical words and plural suffixes', () => {
    expect(expandCambridgeAnswerNotation('(the) museum')).toEqual(['museum', 'the museum']);
    expect(expandCambridgeAnswerNotation('colour(s)')).toEqual(['colour', 'colours']);
    expect(expandCambridgeAnswerNotation('in (the) winter')).toEqual([
      'in winter',
      'in the winter'
    ]);
  });

  it('expands slash alternatives outside parentheses', () => {
    expect(expandCambridgeAnswerNotation('19 / nineteen')).toEqual(['19', 'nineteen']);
    expect(expandCambridgeAnswerNotation('color/colour')).toEqual(['color', 'colour']);
    expect(expandCambridgeAnswerNotation('(very) fast / quick')).toEqual([
      'fast',
      'very fast',
      'quick'
    ]);
  });

  it('supports slash choices inside parentheses', () => {
    expect(expandCambridgeAnswerNotation('(a/the) bridge')).toEqual([
      'bridge',
      'a bridge',
      'the bridge'
    ]);
  });
});

describe('parseWordLimit, countIeltsTokens & checkWordLimit', () => {
  it('parses standard Cambridge word limit instructions', () => {
    expect(parseWordLimit('ONE WORD ONLY')).toMatchObject({
      maxWords: 1,
      allowNumber: false,
      maxNumbers: 0,
      numbersOnly: false
    });
    expect(parseWordLimit('NO MORE THAN TWO WORDS AND/OR A NUMBER')).toMatchObject({
      maxWords: 2,
      allowNumber: true,
      maxNumbers: 1,
      numbersOnly: false
    });
    expect(parseWordLimit('A NUMBER ONLY')).toMatchObject({
      maxWords: 0,
      allowNumber: true,
      maxNumbers: 1,
      numbersOnly: true
    });
  });

  it('counts hyphenated words as one word per IELTS rules', () => {
    expect(countIeltsTokens('well-known')).toEqual({
      wordCount: 1,
      numberCount: 0,
      totalCount: 1
    });
    expect(countIeltsTokens('19 June')).toEqual({
      wordCount: 1,
      numberCount: 1,
      totalCount: 2
    });
    expect(countIeltsTokens('£15')).toEqual({
      wordCount: 0,
      numberCount: 1,
      totalCount: 1
    });
  });

  it('enforces word limits strictly (including UK alphanumeric postcodes, phone numbers, and fractions)', () => {
    expect(checkWordLimit('library', 'ONE WORD ONLY').ok).toBe(true);
    expect(checkWordLimit('the library', 'ONE WORD ONLY').ok).toBe(false);
    expect(checkWordLimit('19', 'ONE WORD ONLY').ok).toBe(false);
    expect(checkWordLimit('19 June', 'ONE WORD AND/OR A NUMBER').ok).toBe(true);
    expect(checkWordLimit('19 20', 'ONE WORD AND/OR A NUMBER').ok).toBe(false);
    expect(checkWordLimit('15', 'A NUMBER ONLY').ok).toBe(true);
    expect(checkWordLimit('fifteen', 'A NUMBER ONLY').ok).toBe(true);
    expect(countIeltsTokens('DW30 7YZ')).toEqual({ wordCount: 0, numberCount: 1, totalCount: 1 });
    expect(checkWordLimit('DW30 7YZ', 'ONE WORD AND/OR A NUMBER').ok).toBe(true);
    expect(checkWordLimit('DW307YZ', 'ONE WORD AND/OR A NUMBER').ok).toBe(true);
    expect(countIeltsTokens('0412 665 903')).toEqual({ wordCount: 0, numberCount: 1, totalCount: 1 });
    expect(checkWordLimit('0412 665 903', 'ONE WORD AND/OR A NUMBER').ok).toBe(true);
    expect(checkWordLimit('3½', 'ONE WORD AND/OR A NUMBER').ok).toBe(true);
    expect(areEquivalentNumericOrDate('0412 665 903', '0412665903')).toBe(true);
    expect(areEquivalentNumericOrDate('3.30', '3:30')).toBe(true);
    expect(areEquivalentNumericOrDate('3.30', 'half 3')).toBe(true);
    expect(areEquivalentNumericOrDate('3.30', 'three thirty')).toBe(true);
  });
});

describe('areEquivalentNumericOrDate', () => {
  it('matches cardinals, ordinals, currency, percentages, and dates', () => {
    expect(areEquivalentNumericOrDate('19', 'nineteen')).toBe(true);
    expect(areEquivalentNumericOrDate('1,500', '1500')).toBe(true);
    expect(areEquivalentNumericOrDate('1st', 'first')).toBe(true);
    expect(areEquivalentNumericOrDate('£15', '15 pounds')).toBe(true);
    expect(areEquivalentNumericOrDate('£15', 'fifteen pounds')).toBe(true);
    expect(areEquivalentNumericOrDate('$20', '20 dollars')).toBe(true);
    expect(areEquivalentNumericOrDate('50%', '50 percent')).toBe(true);
    expect(areEquivalentNumericOrDate('50%', '50 per cent')).toBe(true);
    expect(areEquivalentNumericOrDate('14 June', 'June 14')).toBe(true);
    expect(areEquivalentNumericOrDate('14th Jun', 'June 14')).toBe(true);
    expect(areEquivalentNumericOrDate('14 June', '15 June')).toBe(false);
  });
});

describe('gradeBookAnswer across all 9 question types', () => {
  it('separates tfng from ynng constructs strictly', () => {
    const tfng: BookAnswerKeyItem = {
      questionNumber: 1,
      questionType: 'tfng',
      acceptedAnswers: ['FALSE']
    };
    expect(gradeBookAnswer(tfng, 'f').isCorrect).toBe(true);
    expect(gradeBookAnswer(tfng, 'false').isCorrect).toBe(true);
    const wrongConstruct = gradeBookAnswer(tfng, 'NO');
    expect(wrongConstruct.isCorrect).toBe(false);
    expect(wrongConstruct.reasonCode).toBe('wrong_construct_tfng');

    const ynng: BookAnswerKeyItem = {
      questionNumber: 2,
      questionType: 'ynng',
      acceptedAnswers: ['YES']
    };
    expect(gradeBookAnswer(ynng, 'y').isCorrect).toBe(true);
    const wrongYnng = gradeBookAnswer(ynng, 'TRUE');
    expect(wrongYnng.isCorrect).toBe(false);
    expect(wrongYnng.reasonCode).toBe('wrong_construct_ynng');
  });

  it('grades heading_match case-insensitively with Roman numerals', () => {
    const item: BookAnswerKeyItem = {
      questionNumber: 5,
      questionType: 'heading_match',
      acceptedAnswers: ['iv']
    };
    expect(gradeBookAnswer(item, 'IV').isCorrect).toBe(true);
    expect(gradeBookAnswer(item, 'vi').isCorrect).toBe(false);
  });

  it('grades single & multiSelect MCQ and matching types order-insensitively', () => {
    const multi: BookAnswerKeyItem = {
      questionNumber: 7,
      questionType: 'mcq',
      multiSelect: 2,
      acceptedAnswers: ['B,D']
    };
    expect(gradeBookAnswer(multi, 'D,B').isCorrect).toBe(true);
    expect(gradeBookAnswer(multi, 'b d').isCorrect).toBe(true);
    expect(gradeBookAnswer(multi, 'B').reasonVi).toContain('2 đáp án');

    const info: BookAnswerKeyItem = {
      questionNumber: 3,
      questionType: 'matching_info',
      acceptedAnswers: ['D']
    };
    expect(gradeBookAnswer(info, 'd').isCorrect).toBe(true);
    expect(gradeBookAnswer(info, 'A').isCorrect).toBe(false);
  });

  it('grades gap_fill & note_completion with US/UK variants, optionals, numbers, and word limit', () => {
    const gap: BookAnswerKeyItem = {
      questionNumber: 8,
      questionType: 'gap_fill',
      wordLimit: 'ONE WORD ONLY',
      acceptedAnswers: ['colour']
    };
    const us = gradeBookAnswer(gap, 'color');
    expect(us.isCorrect).toBe(true);
    expect(us.reasonCode).toBe('variant');

    const tooLong = gradeBookAnswer(gap, 'bright colour');
    expect(tooLong.isCorrect).toBe(false);
    expect(tooLong.reasonCode).toBe('word_limit_exceeded');

    const note: BookAnswerKeyItem = {
      questionNumber: 9,
      questionType: 'note_completion',
      wordLimit: 'NO MORE THAN TWO WORDS AND/OR A NUMBER',
      acceptedAnswers: ['(the) library', '19 / nineteen']
    };
    expect(gradeBookAnswer(note, 'library').isCorrect).toBe(true);
    expect(gradeBookAnswer(note, 'the library').isCorrect).toBe(true);
    expect(gradeBookAnswer(note, '19').isCorrect).toBe(true);
    expect(gradeBookAnswer(note, 'nineteen').isCorrect).toBe(true);
  });
});

describe('gradeBookSection & estimateAcademicBand', () => {
  it('grades the Demo Calibration Pack covering all 9 question types and sorts weakest first', () => {
    const sheet = DEMO_CALIBRATION_PACK.sections[0];
    const result = gradeBookSection(
      sheet,
      {
        1: 'NOT GIVEN',
        2: 'YES', // wrong (expected NO)
        3: 'A', // wrong (expected D) -> carries vocab discrepancy
        4: 'B',
        5: 'iv',
        6: 'C',
        7: 'D,B',
        8: 'color', // US/UK variant
        9: 'the library',
        10: 'F'
      },
      { flagged: [1] } // flagged -> includes allocation
    );

    expect(result.correctCount).toBe(8);
    expect(result.totalCount).toBe(10);
    expect(result.accuracyPct).toBe(80);
    expect(result.estimatedBand).toBeNull();
    expect(result.breakdownByType[0].accuracyPct).toBe(0); // weakest first
    expect(result.missedVocabItems.map((v) => v.word)).toEqual(['allocation', 'discrepancy']);
  });

  it('estimates Academic IELTS bands only for 40-question tests', () => {
    expect(estimateAcademicBand('reading', 27, 40)).toBe(6.5);
    expect(estimateAcademicBand('reading', 23, 40)).toBe(6.0);
    expect(estimateAcademicBand('listening', 26, 40)).toBe(6.5);
    expect(estimateAcademicBand('listening', 23, 40)).toBe(6.0);
    expect(estimateAcademicBand('reading', 10, 13)).toBeNull();
  });
});

describe('buildBlankTimedSheet, WIP wall-clock timer & Cam 16–21 registry', () => {
  it('creates blank timed sheets and grades self-check status', () => {
    const fullL = buildBlankTimedSheet({ presetId: 'l-full', bookTitle: 'Cambridge 21 · Test 1' });
    expect(fullL.items).toHaveLength(40);
    expect(fullL.recommendedMinutes).toBe(30);
    expect(fullL.transferMinutes).toBe(10);
    expect(fullL.isBlankSelfCheck).toBe(true);

    const selfCheckMap: Record<number, 'correct' | 'wrong' | 'unanswered'> = {};
    for (let q = 1; q <= 40; q += 1) {
      selfCheckMap[q] = q <= 26 ? 'correct' : 'wrong';
    }
    const graded = gradeBookSection(fullL, {}, { selfCheckMap });
    expect(graded.correctCount).toBe(26);
    expect(graded.estimatedBand).toBe(6.5);

    expect(BLANK_SHEET_PRESETS.some((p) => p.id === 'r-full')).toBe(true);
  });

  it('persists WIP drafts and computes elapsed time accurately across 15-min lock screen', () => {
    const storage = createMemoryStorage();
    const sheet = buildBlankTimedSheet({ presetId: 'r-p1' });
    const startMs = 1_700_000_000_000;
    const draft: BookSheetWipDraft = {
      sheet,
      answers: { 1: 'TRUE' },
      flagged: [2],
      startedAtMs: startMs,
      elapsedBeforePauseSec: 30,
      isRunning: true,
      assignmentId: 'asg_1',
      savedAtMs: startMs
    };

    saveBookSheetWip(draft, storage);
    const loaded = readBookSheetWip(storage);
    expect(loaded?.answers[1]).toBe('TRUE');
    expect(loaded?.flagged).toEqual([2]);
    // 15 minutes later after unlocking phone
    expect(computeElapsedSeconds(loaded!, startMs + 15 * 60 * 1000)).toBe(930);

    clearBookSheetWip(storage);
    expect(readBookSheetWip(storage)).toBeNull();
  });

  it('uses Cambridge 16–21 progression with Cambridge 18 active and other packs unfabricated', async () => {
    expect(QUICK_BOOK_REFS).toContain('Cambridge 16');
    expect(QUICK_BOOK_REFS).toContain('Cambridge 21');
    expect(WEEKLY_ASSIGNMENT_PRESETS[0].description).toContain('Cam 18');
    expect(WEEKLY_ASSIGNMENT_PRESETS[1].description).toContain('Cam 18–19');
    expect(WEEKLY_ASSIGNMENT_PRESETS[2].description).toContain('Cam 20–21');

    expect(BOOK_PACK_MANIFEST.map((b) => b.bookId)).toEqual([
      'cambridge-18',
      'cambridge-19',
      'cambridge-20',
      'cambridge-21',
      'cambridge-16',
      'cambridge-17'
    ]);
    expect(BOOK_PACK_MANIFEST.find((b) => b.bookId === 'cambridge-18')).toMatchObject({
      available: true,
      sectionCount: 8
    });
    expect(BOOK_PACK_MANIFEST.find((b) => b.bookId === 'cambridge-19')).toMatchObject({
      available: true,
      sectionCount: 8
    });
    expect(BOOK_PACK_MANIFEST.find((b) => b.bookId === 'cambridge-20')).toMatchObject({
      available: true,
      sectionCount: 8
    });
    expect(BOOK_PACK_MANIFEST.find((b) => b.bookId === 'cambridge-21')).toMatchObject({
      available: true,
      sectionCount: 8
    });
    expect(
      BOOK_PACK_MANIFEST.filter(
        (b) => !['cambridge-18', 'cambridge-19', 'cambridge-20', 'cambridge-21'].includes(b.bookId)
      ).every((b) => !b.available)
    ).toBe(true);
    expect(await loadBookPack('cambridge-16')).toBeNull();
    expect((await loadBookPack('demo-calibration'))?.bookId).toBe('demo-calibration');

    const asg = createStudyAssignment({
      skill: 'reading',
      sourceType: 'external_book',
      submissionMode: 'answer_sheet',
      bookRef: 'Cambridge 18',
      bookSheetRef: { bookId: 'cambridge-18', sectionId: 'cam18-t1-reading' },
      dueDate: '2027-01-05'
    });
    expect(asg.submissionMode).toBe('answer_sheet');
    expect(asg.bookSheetRef).toEqual({ bookId: 'cambridge-18', sectionId: 'cam18-t1-reading' });
  });

  it('grades eitherOrderGroup pairs order-insensitively and blocks duplicate letters', () => {
    const sheet = {
      bookId: 'test',
      bookTitle: 'Test',
      testNumber: 1,
      skill: 'listening' as const,
      sectionId: 'test-eog',
      label: 'Test EOG',
      recommendedMinutes: 10,
      items: [
        {
          questionNumber: 14,
          questionType: 'mcq' as const,
          eitherOrderGroup: '14-15',
          options: ['A', 'B', 'C', 'D', 'E'],
          acceptedAnswers: ['B', 'E']
        },
        {
          questionNumber: 15,
          questionType: 'mcq' as const,
          eitherOrderGroup: '14-15',
          options: ['A', 'B', 'C', 'D', 'E'],
          acceptedAnswers: ['B', 'E']
        }
      ]
    };

    const reversed = gradeBookSection(sheet, { 14: 'E', 15: 'B' });
    expect(reversed.correctCount).toBe(2);

    const dup = gradeBookSection(sheet, { 14: 'B', 15: 'B' });
    expect(dup.correctCount).toBe(1);
    expect(dup.questionResults[1].isCorrect).toBe(false);
    expect(dup.questionResults[1].reasonVi).toContain('Trùng đáp án');

    const partial = gradeBookSection(sheet, { 14: 'A', 15: 'E' });
    expect(partial.correctCount).toBe(1);
  });

  it('loads Cambridge 18 pack (8 sections, 320 questions) and slices Reading/Listening cleanly', async () => {
    const cam18 = await loadBookPack('cambridge-18');
    expect(cam18).not.toBeNull();
    expect(cam18!.sections).toHaveLength(8);
    const totalQuestions = cam18!.sections.reduce((acc, s) => acc + s.items.length, 0);
    expect(totalQuestions).toBe(320);

    // Every single question has tutor noteVi
    for (const sec of cam18!.sections) {
      for (const it of sec.items) {
        expect(it.noteVi?.trim().length).toBeGreaterThan(20);
      }
    }

    const t1L = cam18!.sections.find((s) => s.sectionId === 'cam18-t1-listening')!;
    const t1R = cam18!.sections.find((s) => s.sectionId === 'cam18-t1-reading')!;

    expect(getAvailableSlicesForSection(t1L).map((s) => s.id)).toEqual(['l-p12', 'l-p34', 'l-full']);
    expect(getAvailableSlicesForSection(t1R).map((s) => s.id)).toEqual([
      'r-p1',
      'r-p2',
      'r-p3',
      'r-p12',
      'r-full'
    ]);

    const p12 = buildBookSubSection(t1R, 'r-p12');
    expect(p12.items).toHaveLength(26);
    expect(p12.recommendedMinutes).toBe(35);

    const l12 = buildBookSubSection(t1L, 'l-p12');
    expect(l12.items).toHaveLength(20);
    const l12Graded = gradeBookSection(l12, {
      1: 'DW30 7YZ',
      2: '24 April',
      14: 'E',
      15: 'B'
    });
    expect(l12Graded.correctCount).toBe(4);
  });

  it('loads Cambridge 19 pack (8 sections, 320 questions) and grades special formats cleanly', async () => {
    const cam19 = await loadBookPack('cambridge-19');
    expect(cam19).not.toBeNull();
    expect(cam19!.sections).toHaveLength(8);
    const totalQuestions = cam19!.sections.reduce((acc, s) => acc + s.items.length, 0);
    expect(totalQuestions).toBe(320);

    for (const sec of cam19!.sections) {
      for (const it of sec.items) {
        expect(it.noteVi?.trim().length).toBeGreaterThan(20);
      }
    }

    const t1L = cam19!.sections.find((s) => s.sectionId === 'cam19-t1-listening')!;
    const t1R = cam19!.sections.find((s) => s.sectionId === 'cam19-t1-reading')!;
    const t3L = cam19!.sections.find((s) => s.sectionId === 'cam19-t3-listening')!;
    const t4L = cam19!.sections.find((s) => s.sectionId === 'cam19-t4-listening')!;

    expect(
      gradeBookSection(t1L, { 1: 'sixty-nine', 9: '4.95', 21: 'D', 22: 'B', 23: 'E', 24: 'A' })
        .correctCount
    ).toBe(6);
    expect(
      gradeBookSection(t1R, { 11: 'gut', 20: 'D', 21: 'B', 22: 'E', 23: 'C' }).correctCount
    ).toBe(5);
    expect(gradeBookSection(t3L, { 1: 'harbor', 3: '3:30', 35: 'fertilizers' }).correctCount).toBe(3);
    expect(gradeBookSection(t4L, { 2: 'lockers', 5: '3rd', 6: '0412 665 903' }).correctCount).toBe(3);
  });

  it('loads Cambridge 21 pack (8 sections, 320 questions) and grades special formats cleanly', async () => {
    const cam21 = await loadBookPack('cambridge-21');
    expect(cam21).not.toBeNull();
    expect(cam21!.sections).toHaveLength(8);
    const totalQuestions = cam21!.sections.reduce((acc, s) => acc + s.items.length, 0);
    expect(totalQuestions).toBe(320);

    for (const sec of cam21!.sections) {
      for (const it of sec.items) {
        expect(it.noteVi?.trim().length).toBeGreaterThan(20);
      }
    }

    const t1L = cam21!.sections.find((s) => s.sectionId === 'cam21-t1-listening')!;
    const t2L = cam21!.sections.find((s) => s.sectionId === 'cam21-t2-listening')!;
    const t2R = cam21!.sections.find((s) => s.sectionId === 'cam21-t2-reading')!;
    const t3L = cam21!.sections.find((s) => s.sectionId === 'cam21-t3-listening')!;
    const t4R = cam21!.sections.find((s) => s.sectionId === 'cam21-t4-reading')!;

    expect(
      gradeBookSection(t1L, { 1: 'ten', 8: 'cafe', 21: 'D', 22: 'B', 23: 'E', 24: 'C' })
        .correctCount
    ).toBe(6);
    expect(
      gradeBookSection(t2L, { 1: '13 January', 6: '6.4', 8: '67.50', 11: 'E', 12: 'B' })
        .correctCount
    ).toBe(5);
    expect(
      gradeBookSection(t2R, { 20: 'D', 21: 'B', 26: 'jewelry' }).correctCount
    ).toBe(3);
    expect(
      gradeBookSection(t3L, { 3: '250', 33: 'holidays', 38: 'behavior' }).correctCount
    ).toBe(3);
    expect(
      gradeBookSection(t4R, { 8: 'cow dung', 9: 'fermentation' }).correctCount
    ).toBe(2);
  });

  it('loads Cambridge 20 pack (8 sections, 320 questions) and grades special formats cleanly', async () => {
    const cam20 = await loadBookPack('cambridge-20');
    expect(cam20).not.toBeNull();
    expect(cam20!.sections).toHaveLength(8);
    const totalQuestions = cam20!.sections.reduce((acc, s) => acc + s.items.length, 0);
    expect(totalQuestions).toBe(320);

    for (const sec of cam20!.sections) {
      for (const it of sec.items) {
        expect(it.noteVi?.trim().length).toBeGreaterThan(20);
      }
    }

    const t1L = cam20!.sections.find((s) => s.sectionId === 'cam20-t1-listening')!;
    const t2R = cam20!.sections.find((s) => s.sectionId === 'cam20-t2-reading')!;
    const t3L = cam20!.sections.find((s) => s.sectionId === 'cam20-t3-listening')!;
    const t3R = cam20!.sections.find((s) => s.sectionId === 'cam20-t3-reading')!;
    const t4L = cam20!.sections.find((s) => s.sectionId === 'cam20-t4-listening')!;

    expect(
      gradeBookSection(t1L, { 9: 'thirty', 17: 'E', 18: 'A', 19: 'E', 20: 'C' }).correctCount
    ).toBe(5);
    expect(
      gradeBookSection(t2R, { 23: 'C', 24: 'A', 25: 'E', 26: 'A' }).correctCount
    ).toBe(4);
    expect(gradeBookSection(t3L, { 1: '239', 4: 'Aaron', 8: 'space' }).correctCount).toBe(3);
    expect(
      gradeBookSection(t3R, { 14: 'v', 20: 'E', 21: 'C', 22: 'D', 23: 'B', 26: 'color' })
        .correctCount
    ).toBe(6);
    expect(
      gradeBookSection(t4L, { 1: "King's", 2: '125', 8: 'two thirty', 9: 'seventy-five', 11: 'C', 12: 'B' })
        .correctCount
    ).toBe(6);
  });

  it('maps all 9 question types across Reading & Listening to the correct 1-tap repair drill', () => {
    expect(resolveBookRepairDrill('tfng', 'reading')).toMatchObject({
      kind: 'reading_passage',
      questionTypeFilter: 'tfng'
    });
    expect(resolveBookRepairDrill('ynng', 'reading')).toMatchObject({
      kind: 'sentence_lab'
    });
    for (const qt of ['matching_info', 'matching_features', 'heading_match', 'summary_bank'] as const) {
      expect(resolveBookRepairDrill(qt, 'reading')).toMatchObject({
        kind: 'paraphrase_65'
      });
    }
    expect(resolveBookRepairDrill('mcq', 'reading')).toMatchObject({
      kind: 'paraphrase_65'
    });
    expect(resolveBookRepairDrill('mcq', 'listening', 'cam20-t1-listening--l-p34')).toMatchObject({
      kind: 'listening_distractors',
      partFilter: 'part3',
      bandFilter: '6.0-6.5'
    });
    expect(resolveBookRepairDrill('mcq', 'listening', 'cam20-t1-listening')).toMatchObject({
      kind: 'listening_distractors',
      partFilter: 'all',
      bandFilter: '6.0-6.5'
    });
    expect(resolveBookRepairDrill('gap_fill', 'listening')).toMatchObject({
      kind: 'dictation_cam_listening'
    });
    expect(resolveBookRepairDrill('note_completion', 'listening')).toMatchObject({
      kind: 'dictation_cam_listening'
    });
    expect(resolveBookRepairDrill('gap_fill', 'reading')).toMatchObject({
      kind: 'reading_passage',
      questionTypeFilter: 'gap_fill'
    });
    expect(resolveBookRepairDrill('note_completion', 'reading')).toMatchObject({
      kind: 'reading_passage',
      questionTypeFilter: 'gap_fill'
    });
  });

  it('builds deterministic Cambridge weekly roadmap, advances after completion, and provides printed booklet outlines', () => {
    const storage = createMemoryStorage();
    expect(readBookSheetHistory(storage)).toEqual([]);

    const plan1 = buildCambridgeWeeklyPlan({ phase: 1, targetPerWeek: 2, history: [] });
    expect(plan1.recommended.bookId).toBe('cambridge-18');
    expect(plan1.recommended.testNumber).toBe(1);
    expect(plan1.recommended.skill).toBe('reading');
    expect(plan1.recommended.sliceId).toBe('r-p12');
    expect(plan1.recommended.minutes).toBeGreaterThanOrEqual(30);
    expect(plan1.altSkillItem?.skill).toBe('listening');
    expect(plan1.weeklyQueue).toHaveLength(2);

    const updatedHistory = recordBookSheetCompletion(
      {
        sectionId: 'cam18-t1-reading--r-p12',
        bookId: 'cambridge-18',
        testNumber: 1,
        skill: 'reading',
        sliceId: 'r-p12',
        correctCount: 21,
        totalCount: 26,
        accuracyPct: 81,
        estimatedBand: null,
        completedAt: Date.now()
      },
      storage
    );
    expect(readBookSheetHistory(storage)).toHaveLength(1);

    const planAfter = buildCambridgeWeeklyPlan({
      phase: 1,
      targetPerWeek: 2,
      history: updatedHistory
    });
    expect(planAfter.recommended.bookId).toBe('cambridge-18');
    expect(planAfter.recommended.testNumber).toBe(1);
    expect(planAfter.recommended.skill).toBe('listening');
    expect(planAfter.bookCompletedCounts['cambridge-18']).toBe(1);

    const planPhase3 = buildCambridgeWeeklyPlan({ phase: 3, targetPerWeek: 4, history: [] });
    expect(planPhase3.recommended.bookId).toBe('cambridge-20');
    expect(planPhase3.recommended.sliceId).toBe('r-full');

    // Verify all 4 core booklets have complete Reading (3) and Listening (4) outlines for Tests 1-4
    for (const bookId of CORE_CAMBRIDGE_BOOK_IDS) {
      for (const testNum of [1, 2, 3, 4] as const) {
        expect(getBookTestPartOutlines(bookId, testNum, 'reading')).toHaveLength(3);
        expect(getBookTestPartOutlines(bookId, testNum, 'reading', 'r-p12')).toHaveLength(2);
        expect(getBookTestPartOutlines(bookId, testNum, 'listening')).toHaveLength(4);
      }
    }
  });

  it('parses paraphraseTag bridges and Vietnamese word-limit labels cleanly', () => {
    expect(parseParaphraseBridge('wide range of = something like 17 different')).toEqual({
      inQuestion: 'wide range of',
      inPassage: 'something like 17 different',
      relation: 'Cùng nghĩa'
    });
    expect(
      parseParaphraseBridge('relies more on electricity vs tiny fraction of the electricity')
    ).toEqual({
      inQuestion: 'relies more on electricity',
      inPassage: 'tiny fraction of the electricity',
      relation: 'Ngược ý'
    });
    expect(parseParaphraseBridge('equipment made by hand (not mentioned)')).toEqual({
      inQuestion: 'equipment made by hand',
      inPassage: 'Bài không nhắc tới',
      relation: 'Không nhắc'
    });
    expect(formatWordLimitVi('ONE WORD ONLY')).toBe('Tối đa 1 từ');
    expect(formatWordLimitVi('NO MORE THAN TWO WORDS AND/OR A NUMBER')).toBe('Tối đa 2 từ / số');
  });
});
