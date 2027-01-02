import type { IeltsBandTarget } from '../types/vocab';
import type { RawSeedWord } from './grade11';
import ielts6to65Data from './ielts6to65.json';

export type Ielts65TopicId = 'hedging' | 'abstract' | 'paraphrase';

/**
 * Compact tuple format matching ielts4to6.json:
 * [word, pos, ipa, meaning, exampleEn, exampleVi, topicId, bandTarget, collocations, synonyms, wordFamily]
 * Validated by scripts/validate-ielts6to65.py.
 *
 * Zero static MP3s are bundled for this deck — pronunciation plays on demand via
 * Dictionary API / `/api/tts` (cached locally in IndexedDB) with Web Speech fallback.
 */
export type Ielts65WordTuple = [
  word: string,
  pos: string,
  ipa: string,
  meaning: string,
  exampleEn: string,
  exampleVi: string,
  topicId: Ielts65TopicId,
  bandTarget: IeltsBandTarget,
  collocations: string[],
  synonyms: string[],
  wordFamily: string[]
];

export interface RawIelts65SeedWord extends RawSeedWord {
  topicId: Ielts65TopicId;
}

export const IELTS_65_TOPIC_TAG_MAP: Record<Ielts65TopicId, string> = {
  hedging: 'IELTS 6.5: Hedging & Stance',
  abstract: 'IELTS 6.5: Abstract Academic Nouns',
  paraphrase: 'IELTS 6.5: Paraphrase Pairs P3/P4'
};

export function buildIelts6To65Deck(): RawIelts65SeedWord[] {
  const rows = ielts6to65Data as Ielts65WordTuple[];
  return rows.map(
    ([
      word,
      pos,
      ipa,
      meaning,
      exampleEn,
      exampleVi,
      topicId,
      bandTarget,
      collocations,
      synonyms,
      wordFamily
    ]) => ({
      word,
      pos,
      ipa,
      meaning,
      exampleEn,
      exampleVi,
      tag: IELTS_65_TOPIC_TAG_MAP[topicId] || 'IELTS 6.5: Academic Core',
      topicId,
      bandTarget,
      ...(Array.isArray(collocations) && collocations.length > 0 ? { collocations } : {}),
      ...(Array.isArray(synonyms) && synonyms.length > 0 ? { synonyms } : {}),
      ...(Array.isArray(wordFamily) && wordFamily.length > 0 ? { wordFamily } : {})
    })
  );
}

export const IELTS_6_TO_65_WORDS: RawIelts65SeedWord[] = buildIelts6To65Deck();
