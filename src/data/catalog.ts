import { assembleStaticCatalog, type StaticCatalog } from './catalogCore';
import { IELTS_4_TO_6_WORDS } from './ielts4to6';
import { IELTS_6_TO_65_WORDS } from './ielts6to65';
import { OXFORD_3000_COMPLETE_3000 } from './oxford3000';

export { createCustomCardId, type StaticCatalog } from './catalogCore';

export function buildStaticCatalog(): StaticCatalog {
  return assembleStaticCatalog({
    oxfordRows: OXFORD_3000_COMPLETE_3000,
    ieltsRows: IELTS_4_TO_6_WORDS,
    ielts65Rows: IELTS_6_TO_65_WORDS
  });
}

/**
 * Synchronous full catalog singleton (used by unit tests).
 * Production app code should import from `./catalogLoader` so large JSON chunks stay lazy-loaded.
 */
export const STATIC_CATALOG: StaticCatalog = buildStaticCatalog();
