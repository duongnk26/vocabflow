import type { IeltsBandTarget } from '../types/vocab';
import { ensureIeltsAudioManifestLoaded } from '../domain/ieltsAudioRegistry';
import type { RawSeedWord } from './grade11';
import ielts4to6Data from './ielts4to6.json';

export type IeltsTopicId =
  | 'education'
  | 'environment'
  | 'work'
  | 'health'
  | 'technology'
  | 'society'
  | 'cities'
  | 'economy'
  | 'culture'
  | 'task1'
  | 'linking'
  | 'awl';

/**
 * Compact tuple format:
 * [word, pos, ipa, meaning, exampleEn, exampleVi, topicId, bandTarget?, collocations?, synonyms?, wordFamily?]
 * Validated by scripts/validate-ielts4to6.py.
 */
export type IeltsWordTuple = [
  word: string,
  pos: string,
  ipa: string,
  meaning: string,
  exampleEn: string,
  exampleVi: string,
  topicId: IeltsTopicId,
  bandTarget?: IeltsBandTarget,
  collocations?: string[],
  synonyms?: string[],
  wordFamily?: string[]
];

export interface RawIeltsSeedWord extends RawSeedWord {
  topicId: IeltsTopicId;
}

export const IELTS_TOPIC_TAG_MAP: Record<IeltsTopicId, string> = {
  education: 'IELTS: Education & Learning',
  environment: 'IELTS: Environment & Climate',
  work: 'IELTS: Work & Career',
  health: 'IELTS: Health & Lifestyle',
  technology: 'IELTS: Technology & Media',
  society: 'IELTS: Society & Crime',
  cities: 'IELTS: Cities & Urbanization',
  economy: 'IELTS: Economy & Consumption',
  culture: 'IELTS: Culture & Heritage',
  task1: 'IELTS: Task 1 — Trends & Proportions',
  linking: 'IELTS: Linking & Stance',
  awl: 'IELTS: AWL Core'
};

export function buildIelts4To6Deck(): RawIeltsSeedWord[] {
  void ensureIeltsAudioManifestLoaded();
  const rows = ielts4to6Data as IeltsWordTuple[];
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
      tag: IELTS_TOPIC_TAG_MAP[topicId] || 'IELTS: AWL Core',
      topicId,
      ...(bandTarget ? { bandTarget } : {}),
      ...(Array.isArray(collocations) && collocations.length > 0 ? { collocations } : {}),
      ...(Array.isArray(synonyms) && synonyms.length > 0 ? { synonyms } : {}),
      ...(Array.isArray(wordFamily) && wordFamily.length > 0 ? { wordFamily } : {})
    })
  );
}

export const IELTS_4_TO_6_WORDS: RawIeltsSeedWord[] = buildIelts4To6Deck();
