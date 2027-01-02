import { describe, expect, it } from 'vitest';
import listeningAudioManifest from '../src/data/listeningAudioManifest.json';
import {
  buildGoogleSsml,
  buildListeningAudioFilename,
  buildListeningTurnAudioKey,
  inferSpeakerGender,
  resolveListeningItemVoiceProfiles,
  resolveListeningTurnVoiceProfile
} from '../src/domain/listeningVoicePlan';
import { COMMONWEALTH_LEXICON_RE } from '../src/domain/listeningVoiceCore.mjs';
import {
  buildDistractorRetrySession,
  buildDistractorSession,
  computeDistractorSummary,
  highlightPivotInText,
  LISTENING_DISTRACTOR_ITEMS,
  type DistractorTrapType
} from '../src/domain/listeningDistractor';

function makeSeededRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function findOptionMentionIndex(fullTextLower: string, optionText: string): number {
  const stripped = optionText
    .trim()
    .toLowerCase()
    .replace(/^(the|a|an)\s+/, '');
  const exactIdx = fullTextLower.indexOf(stripped);
  if (exactIdx !== -1) return exactIdx;

  const words = stripped.split(/\s+/).filter((w) => w.length >= 2);
  for (let len = Math.min(3, words.length); len >= 2; len--) {
    for (let start = 0; start <= words.length - len; start++) {
      const phrase = words.slice(start, start + len).join(' ');
      const idx = fullTextLower.indexOf(phrase);
      if (idx !== -1) return idx;
    }
  }

  return -1;
}

describe('listeningDistractors dataset invariants', () => {
  it('contains 72 unique items split evenly across all 3 trap types', () => {
    expect(LISTENING_DISTRACTOR_ITEMS).toHaveLength(72);

    const ids = new Set<string>();
    const trapCounts: Record<DistractorTrapType, number> = {
      self_correction: 0,
      speaker_disagreement: 0,
      criteria_elimination: 0
    };

    for (const item of LISTENING_DISTRACTOR_ITEMS) {
      expect(ids.has(item.id)).toBe(false);
      ids.add(item.id);
      trapCounts[item.trapType] += 1;

      expect(item.part === 'part3' || item.part === 'part4').toBe(true);
      expect(item.question.trim().length).toBeGreaterThan(0);
      expect(item.explanationVi.trim().length).toBeGreaterThan(0);
      expect(item.turns.length).toBeGreaterThan(0);

      expect(item.options).toHaveLength(4);
      const uniqueOpts = new Set(item.options.map((o) => o.trim().toLowerCase()));
      expect(uniqueOpts.size).toBe(4);
      for (const opt of item.options) {
        expect(opt.trim().length).toBeGreaterThan(0);
      }

      expect(item.correctIndex).toBeGreaterThanOrEqual(0);
      expect(item.correctIndex).toBeLessThanOrEqual(3);
      expect(item.distractorIndex).toBeGreaterThanOrEqual(0);
      expect(item.distractorIndex).toBeLessThanOrEqual(3);
      expect(item.correctIndex).not.toBe(item.distractorIndex);

      const pivotLower = item.pivotPhrase.trim().toLowerCase();
      expect(pivotLower.length).toBeGreaterThan(0);
      const matchedInTurn = item.turns.some((t) =>
        t.text.toLowerCase().includes(pivotLower)
      );
      expect(matchedInTurn, `pivotPhrase "${item.pivotPhrase}" missing in ${item.id}`).toBe(true);
    }

    expect(trapCounts.self_correction).toBe(24);
    expect(trapCounts.speaker_disagreement).toBe(24);
    expect(trapCounts.criteria_elimination).toBe(24);
  });

  it('enforces authentic Part 3 dialogues (2+ turns with A & B) and Part 4 monologues (1 turn)', () => {
    for (const item of LISTENING_DISTRACTOR_ITEMS) {
      if (item.part === 'part3') {
        expect(item.turns.length, `${item.id} should be multi-turn`).toBeGreaterThanOrEqual(2);
        const speakers = new Set(item.turns.map((t) => t.speaker));
        expect(speakers.has('A'), `${item.id} missing speaker A`).toBe(true);
        expect(speakers.has('B'), `${item.id} missing speaker B`).toBe(true);
      } else {
        expect(item.turns.length, `${item.id} should be a monologue`).toBe(1);
      }
    }
  });

  it('ensures every item has realistic IELTS listening length (>= 40 words)', () => {
    for (const item of LISTENING_DISTRACTOR_ITEMS) {
      const wordCount = item.turns
        .map((t) => t.text)
        .join(' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean).length;
      expect(wordCount, `${item.id} has only ${wordCount} words`).toBeGreaterThanOrEqual(40);
    }
  });

  it('balances spoken answer position across early, middle, and late mentions in criteria_elimination', () => {
    const ceItems = LISTENING_DISTRACTOR_ITEMS.filter(
      (i) => i.trapType === 'criteria_elimination'
    );
    const rankCounts = { 0: 0, 1: 0, 2: 0 };

    for (const item of ceItems) {
      const fullTextLower = item.turns
        .map((t) => t.text)
        .join(' ')
        .toLowerCase();

      const mentions = item.options
        .map((opt, idx) => ({
          idx,
          opt,
          pos: findOptionMentionIndex(fullTextLower, opt)
        }))
        .filter((m) => m.pos !== -1)
        .sort((a, b) => a.pos - b.pos);

      expect(mentions.length, `${item.id} should mention at least 3 options`).toBeGreaterThanOrEqual(3);
      const correctRank = mentions.findIndex((m) => m.idx === item.correctIndex);
      expect(correctRank, `${item.id} correct option not found in audio`).toBeGreaterThanOrEqual(0);
      expect(correctRank, `${item.id} rank out of expected 0..2`).toBeLessThanOrEqual(2);
      rankCounts[correctRank as 0 | 1 | 2] += 1;
    }

    expect(rankCounts[0]).toBe(8);
    expect(rankCounts[1]).toBe(8);
    expect(rankCounts[2]).toBe(8);
  });

  it('keeps listeningAudioManifest synchronized with all 131 turns across 72 items', () => {
    const entries = (listeningAudioManifest as { entries: Record<string, { url: string }> }).entries;
    const expectedKeys = new Set<string>();
    for (const item of LISTENING_DISTRACTOR_ITEMS) {
      item.turns.forEach((_turn, idx) => {
        const key = buildListeningTurnAudioKey(item.id, idx);
        expectedKeys.add(key);
        expect(entries[key], `Missing manifest entry for ${key}`).toBeDefined();
        expect(entries[key]?.url.startsWith('/audio/listening/')).toBe(true);
      });
    }
    expect(expectedKeys.size).toBe(131);
    expect(Object.keys(entries)).toHaveLength(131);
  });
});

describe('listeningDistractor domain helpers', () => {
  it('filters by part, band, and trapType and preserves option correctness after shuffling', () => {
    const rng = makeSeededRng(1234);
    const part3 = buildDistractorSession({
      partFilter: 'part3',
      trapFilter: 'speaker_disagreement',
      count: 10,
      rng
    });

    expect(part3.eligibleCount).toBe(24);
    expect(part3.questions).toHaveLength(10);

    const upperBand = buildDistractorSession({
      bandFilter: '6.0-6.5',
      count: 40,
      rng
    });
    expect(upperBand.eligibleCount).toBe(34);
    expect(upperBand.questions.every((q) => q.item.band === '6.0' || q.item.band === '6.5')).toBe(
      true
    );

    for (const q of part3.questions) {
      expect(q.item.part).toBe('part3');
      expect(q.item.trapType).toBe('speaker_disagreement');
      expect(q.options).toHaveLength(4);

      const correctOpts = q.options.filter((o) => o.isCorrect);
      const distractorOpts = q.options.filter((o) => o.isDistractor);
      expect(correctOpts).toHaveLength(1);
      expect(distractorOpts).toHaveLength(1);
      expect(correctOpts[0].text).toBe(q.item.options[q.item.correctIndex]);
      expect(distractorOpts[0].text).toBe(q.item.options[q.item.distractorIndex]);
    }
  });

  it('deduplicates missed items in retry session', () => {
    const sample = LISTENING_DISTRACTOR_ITEMS.slice(0, 3);
    const retry = buildDistractorRetrySession([sample[0], sample[1], sample[0]], makeSeededRng(7));
    expect(retry).toHaveLength(2);
    expect(new Set(retry.map((q) => q.id))).toEqual(new Set([sample[0].id, sample[1].id]));
  });

  it('highlights pivot phrases case-insensitively and returns null when missing', () => {
    const seg = highlightPivotInText(
      'Actually, wait a second—we moved it to Friday.',
      'actually, WAIT a second'
    );
    expect(seg).toEqual({
      before: '',
      match: 'Actually, wait a second',
      after: '—we moved it to Friday.'
    });
    expect(highlightPivotInText('Plain sentence.', 'on second thought')).toBeNull();
  });

  it('computes summary stats accurately', () => {
    const summary = computeDistractorSummary([
      { itemId: '1', isCorrect: true, fellForDistractor: false },
      { itemId: '2', isCorrect: true, fellForDistractor: false },
      { itemId: '3', isCorrect: false, fellForDistractor: true },
      { itemId: '4', isCorrect: false, fellForDistractor: false }
    ]);

    expect(summary).toEqual({
      total: 4,
      correct: 2,
      fellForDistractor: 1,
      otherWrong: 1,
      accuracyPct: 50,
      trapsAvoided: 2
    });
  });
});

describe('listeningVoicePlan', () => {
  it('builds stable URL-safe keys and filenames', () => {
    expect(buildListeningTurnAudioKey('ld:sc:01', 0)).toBe('listening:ld:sc:01:0');
    expect(buildListeningAudioFilename('ld:sc:01', 0)).toBe('ld-sc-01-t0.mp3');
    expect(buildListeningAudioFilename('Part 3/A:02', 1)).toBe('part-3-a-02-t1.mp3');
  });

  it('assigns UK, AU, and US accents across the dataset and keeps Part 3 voices distinct and opposite-gender', () => {
    const accents = new Set<string>();
    let part3Checked = 0;

    for (const item of LISTENING_DISTRACTOR_ITEMS) {
      const profiles = resolveListeningItemVoiceProfiles(item);
      expect(profiles).toHaveLength(item.turns.length);
      for (const p of profiles) accents.add(p.accent);

      if (item.part === 'part3') {
        const aIdx = item.turns.findIndex((t) => t.speaker === 'A');
        const bIdx = item.turns.findIndex((t) => t.speaker === 'B');
        expect(profiles[aIdx].voice, `${item.id} voices must differ`).not.toBe(
          profiles[bIdx].voice
        );
        expect(profiles[aIdx].gender, `${item.id} genders must differ`).not.toBe(
          profiles[bIdx].gender
        );
        part3Checked += 1;
      }

      // Single-turn API stays consistent for Part 4
      const single = resolveListeningTurnVoiceProfile(item.id, 'A', item.part, {
        itemText: item.turns.map((t) => t.text).join(' '),
        speakerLabel: item.turns[0].speakerLabel
      });
      expect(single.voice).toBe(profiles[0].voice);
    }

    expect(part3Checked).toBe(42);
    expect(accents.has('en-GB')).toBe(true);
    expect(accents.has('en-AU')).toBe(true);
    expect(accents.has('en-US')).toBe(true);
  });

  it('matches named speakers to the right gender voice', () => {
    expect(inferSpeakerGender('Maya')).toBe('female');
    expect(inferSpeakerGender('Nadia')).toBe('female');
    expect(inferSpeakerGender('Ava')).toBe('female');
    expect(inferSpeakerGender('Ben')).toBe('male');
    expect(inferSpeakerGender('Liam')).toBe('male');
    expect(inferSpeakerGender('Sam')).toBe('male');
    expect(inferSpeakerGender('Tutor')).toBeNull();

    for (const item of LISTENING_DISTRACTOR_ITEMS) {
      const profiles = resolveListeningItemVoiceProfiles(item);
      item.turns.forEach((turn, idx) => {
        const expected = inferSpeakerGender(turn.speakerLabel);
        if (expected) {
          expect(
            profiles[idx].gender,
            `${item.id} turn ${idx} (${turn.speakerLabel}) got ${profiles[idx].voice}`
          ).toBe(expected);
        }
      });
    }
  });

  it('never assigns an en-US voice to items containing Commonwealth lexicon', () => {
    for (const item of LISTENING_DISTRACTOR_ITEMS) {
      const fullText = item.turns.map((t) => t.text).join(' ');
      if (!COMMONWEALTH_LEXICON_RE.test(fullText)) continue;

      const profiles = resolveListeningItemVoiceProfiles(item);
      for (const p of profiles) {
        expect(p.accent, `${item.id} matched Commonwealth text but got ${p.voice}`).not.toBe(
          'en-US'
        );
      }
    }
  });

  it('escapes XML special characters and inserts 180ms pause only at clause boundaries', () => {
    const ssml = buildGoogleSsml(
      'R&D cost < 5% & "low". Actually, wait a second—it\'s 9% > 5%.',
      'actually, wait a second'
    );

    expect(ssml).toBe(
      '<speak>R&amp;D cost &lt; 5% &amp; &quot;low&quot;. <break time="180ms"/>Actually, wait a second—it&apos;s 9% &gt; 5%.</speak>'
    );

    // No break inserted when pivotPhrase is at index 0
    const startPivot = buildGoogleSsml(
      'Actually, we moved it.',
      'Actually'
    );
    expect(startPivot).not.toContain('<break');

    // No break inserted mid-clause (no preceding punctuation)
    const midClause = buildGoogleSsml(
      'The bank scheme pays well, although it requires full-time work during exam week.',
      'requires full-time work during exam week'
    );
    expect(midClause).not.toContain('<break');
  });

  it('produces zero mid-word or mid-clause SSML breaks across the entire 72-item dataset', () => {
    for (const item of LISTENING_DISTRACTOR_ITEMS) {
      item.turns.forEach((turn, idx) => {
        const ssml = buildGoogleSsml(turn.text, item.pivotPhrase);
        expect(
          /[A-Za-z0-9]\s*<break/.test(ssml),
          `${item.id} turn ${idx} has mid-clause break: ${ssml}`
        ).toBe(false);
      });
    }
  });
});
