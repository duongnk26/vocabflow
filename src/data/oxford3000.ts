import type { RawSeedWord } from './grade11';
import oxford3000Data from './oxford3000.json';

export type OxfordTupleLevel = 'a1-a2' | 'b1' | 'b2';

/**
 * Compact tuple format: [word, pos, ipa, meaning, exampleEn, exampleVi, level]
 * Generated reproducibly by scripts/build-oxford3000.py from curated entries
 * and open-source dictionaries (see ATTRIBUTION.md).
 */
export type OxfordWordTuple = [
  word: string,
  pos: string,
  ipa: string,
  meaning: string,
  exampleEn: string,
  exampleVi: string,
  level: OxfordTupleLevel
];

const LEVEL_TAG_MAP: Record<OxfordTupleLevel, string> = {
  'a1-a2': 'Oxford 3000: A1-A2',
  b1: 'Oxford 3000: B1',
  b2: 'Oxford 3000: B2'
};

export function buildOffline3000Deck(): RawSeedWord[] {
  const rows = oxford3000Data as OxfordWordTuple[];
  return rows.map(([word, pos, ipa, meaning, exampleEn, exampleVi, level]) => ({
    word,
    pos,
    ipa,
    meaning,
    exampleEn,
    exampleVi,
    tag: LEVEL_TAG_MAP[level] || 'Oxford 3000: B2'
  }));
}

export const OXFORD_3000_COMPLETE_3000: RawSeedWord[] = buildOffline3000Deck();
