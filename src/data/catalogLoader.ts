import { isCustomDeckId } from '../domain/customDecks';
import type { DeckId } from '../types/vocab';
import { assembleStaticCatalog, type StaticCatalog } from './catalogCore';
import type { RawSeedWord } from './grade11';
import type { RawIeltsSeedWord } from './ielts4to6';
import type { RawIelts65SeedWord } from './ielts6to65';

let oxfordRowsCache: RawSeedWord[] | null = null;
let ieltsRowsCache: RawIeltsSeedWord[] | null = null;
let ielts65RowsCache: RawIelts65SeedWord[] | null = null;
let oxfordPromise: Promise<RawSeedWord[]> | null = null;
let ieltsPromise: Promise<RawIeltsSeedWord[]> | null = null;
let ielts65Promise: Promise<RawIelts65SeedWord[]> | null = null;

let currentCatalog: StaticCatalog = assembleStaticCatalog();

function rebuildCurrentCatalog(): StaticCatalog {
  currentCatalog = assembleStaticCatalog({
    oxfordRows: oxfordRowsCache ?? undefined,
    ieltsRows: ieltsRowsCache ?? undefined,
    ielts65Rows: ielts65RowsCache ?? undefined
  });
  return currentCatalog;
}

/** Returns the lightweight initial catalog (Grade 11 only) without loading large JSON chunks. */
export function getInitialCatalog(): StaticCatalog {
  return assembleStaticCatalog();
}

/** Returns the currently loaded catalog snapshot (progressively enriched as chunks load). */
export function getLoadedCatalog(): StaticCatalog {
  return currentCatalog;
}

export function isDeckLoaded(deck: DeckId): boolean {
  if (deck === 'grade11') return true;
  if (deck === 'oxford3000') return oxfordRowsCache !== null;
  if (deck === 'ielts4to6') return ieltsRowsCache !== null;
  if (deck === 'ielts6to65') return ielts65RowsCache !== null;
  if (isCustomDeckId(deck)) return true;
  return false;
}

export function getLoadedDecks(): DeckId[] {
  const decks: DeckId[] = ['grade11'];
  if (oxfordRowsCache !== null) decks.push('oxford3000');
  if (ieltsRowsCache !== null) decks.push('ielts4to6');
  if (ielts65RowsCache !== null) decks.push('ielts6to65');
  return decks;
}

/**
 * Dynamically imports the requested deck JSON chunk(s) on demand and merges them
 * into the cached catalog singleton.
 */
export async function loadCatalogDecks(decks: ReadonlyArray<DeckId>): Promise<StaticCatalog> {
  const unique = new Set(decks);
  const tasks: Promise<unknown>[] = [];
  let changed = false;

  if (unique.has('oxford3000') && oxfordRowsCache === null) {
    if (!oxfordPromise) {
      oxfordPromise = import('./oxford3000').then((mod) => {
        oxfordRowsCache = mod.OXFORD_3000_COMPLETE_3000;
        return oxfordRowsCache;
      });
    }
    tasks.push(oxfordPromise.then(() => {
      changed = true;
    }));
  }

  if (unique.has('ielts4to6') && ieltsRowsCache === null) {
    if (!ieltsPromise) {
      ieltsPromise = import('./ielts4to6').then((mod) => {
        ieltsRowsCache = mod.IELTS_4_TO_6_WORDS;
        return ieltsRowsCache;
      });
    }
    tasks.push(ieltsPromise.then(() => {
      changed = true;
    }));
  }

  if (unique.has('ielts6to65') && ielts65RowsCache === null) {
    if (!ielts65Promise) {
      ielts65Promise = import('./ielts6to65').then((mod) => {
        ielts65RowsCache = mod.IELTS_6_TO_65_WORDS;
        return ielts65RowsCache;
      });
    }
    tasks.push(ielts65Promise.then(() => {
      changed = true;
    }));
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }

  return changed ? rebuildCurrentCatalog() : currentCatalog;
}

export async function loadFullCatalog(): Promise<StaticCatalog> {
  return loadCatalogDecks(['oxford3000', 'ielts4to6', 'ielts6to65']);
}

/** Test-only helper to reset the dynamic loader cache between unit tests. */
export function __resetCatalogLoaderForTests(): void {
  oxfordRowsCache = null;
  ieltsRowsCache = null;
  ielts65RowsCache = null;
  oxfordPromise = null;
  ieltsPromise = null;
  ielts65Promise = null;
  currentCatalog = assembleStaticCatalog();
}
