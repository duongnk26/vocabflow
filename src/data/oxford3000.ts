import type { IeltsBandTarget } from '../types/vocab';
import type { RawSeedWord } from './grade11';
import oxford3000Data from './oxford3000.json';
import oxford3000Enrichment from './oxford3000Enrichment.json';

export type OxfordTupleLevel = 'a1-a2' | 'b1' | 'b2';

type OxfordEnrichmentTuple = [
  bandTarget: IeltsBandTarget,
  collocations: string[],
  synonyms: string[],
  wordFamily: string[]
];

const ENRICHMENT_MAP = oxford3000Enrichment as unknown as Record<string, OxfordEnrichmentTuple>;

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
  return rows.map(([word, pos, ipa, meaning, exampleEn, exampleVi, level]) => {
    const enrich = ENRICHMENT_MAP[word.toLowerCase().trim()];
    return {
      word,
      pos,
      ipa,
      meaning,
      exampleEn,
      exampleVi,
      tag: LEVEL_TAG_MAP[level] || 'Oxford 3000: B2',
      ...(enrich
        ? {
            bandTarget: enrich[0],
            ...(enrich[1]?.length ? { collocations: enrich[1] } : {}),
            ...(enrich[2]?.length ? { synonyms: enrich[2] } : {}),
            ...(enrich[3]?.length ? { wordFamily: enrich[3] } : {})
          }
        : {})
    };
  });
}

export const OXFORD_3000_COMPLETE_3000: RawSeedWord[] = buildOffline3000Deck();
