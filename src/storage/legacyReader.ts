import type { LegacyV1State } from '../types/vocab';

export const LEGACY_DB_NAME = 'VocabFlowDB_v1';
export const LEGACY_STORE_NAME = 'app_state_store';
export const LEGACY_RECORD_KEY = 'singleton_state';
export const LEGACY_LOCAL_STORAGE_KEY = 'vocabflow_backup_state_v1';

export interface LegacyReadResult {
  chosen: LegacyV1State | null;
  source: 'indexeddb' | 'localstorage' | null;
  idbState: LegacyV1State | null;
  lsState: LegacyV1State | null;
}

function isValidLegacyState(value: unknown): value is LegacyV1State {
  return Boolean(value && typeof value === 'object' && Array.isArray((value as LegacyV1State).cards));
}

function getLegacyMetrics(state: LegacyV1State): {
  updatedAt: number;
  maxLastReviewed: number;
  studiedCount: number;
  streak: number;
} {
  let maxLastReviewed = 0;
  let studiedCount = 0;
  for (const c of state.cards) {
    const lr = Number(c?.lastReviewed || 0);
    if (Number.isFinite(lr) && lr > maxLastReviewed) maxLastReviewed = lr;
    const isStudied = c?.isNew === false || Number(c?.repetitions || 0) > 0 || Number(c?.interval || 0) > 0;
    if (isStudied) studiedCount++;
  }
  const updatedAt = Number.isFinite(Number(state.updatedAt)) ? Number(state.updatedAt) : 0;
  const streak = Number.isFinite(Number(state.stats?.streak)) ? Number(state.stats?.streak) : 0;
  return { updatedAt, maxLastReviewed, studiedCount, streak };
}

/**
 * Deterministically pick the fresher v1 state when both IndexedDB and localStorage exist.
 */
export function pickFresherLegacyState(
  idbState: LegacyV1State | null,
  lsState: LegacyV1State | null
): { chosen: LegacyV1State | null; source: 'indexeddb' | 'localstorage' | null } {
  const validIdb = idbState && isValidLegacyState(idbState) && idbState.cards.length > 0 ? idbState : null;
  const validLs = lsState && isValidLegacyState(lsState) && lsState.cards.length > 0 ? lsState : null;

  if (!validIdb && !validLs) return { chosen: null, source: null };
  if (validIdb && !validLs) return { chosen: validIdb, source: 'indexeddb' };
  if (!validIdb && validLs) return { chosen: validLs, source: 'localstorage' };

  const a = getLegacyMetrics(validIdb!);
  const b = getLegacyMetrics(validLs!);

  if (a.updatedAt !== b.updatedAt) {
    return a.updatedAt > b.updatedAt
      ? { chosen: validIdb, source: 'indexeddb' }
      : { chosen: validLs, source: 'localstorage' };
  }
  if (a.maxLastReviewed !== b.maxLastReviewed) {
    return a.maxLastReviewed > b.maxLastReviewed
      ? { chosen: validIdb, source: 'indexeddb' }
      : { chosen: validLs, source: 'localstorage' };
  }
  if (a.studiedCount !== b.studiedCount) {
    return a.studiedCount > b.studiedCount
      ? { chosen: validIdb, source: 'indexeddb' }
      : { chosen: validLs, source: 'localstorage' };
  }
  if (a.streak !== b.streak) {
    return a.streak > b.streak
      ? { chosen: validIdb, source: 'indexeddb' }
      : { chosen: validLs, source: 'localstorage' };
  }
  return { chosen: validIdb, source: 'indexeddb' };
}

/**
 * Non-destructively read VocabFlowDB_v1 without EVER creating a blank v1 database on new devices.
 * If the database does not exist, onupgradeneeded immediately aborts the transaction.
 */
async function readLegacyIndexedDB(): Promise<LegacyV1State | null> {
  if (typeof indexedDB === 'undefined') return null;

  return new Promise((resolve) => {
    let abortedForNonExistent = false;
    let settled = false;
    const finish = (val: LegacyV1State | null) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };

    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(LEGACY_DB_NAME);
    } catch {
      finish(null);
      return;
    }

    request.onupgradeneeded = () => {
      // Database did not exist before — abort so we never create an empty VocabFlowDB_v1!
      abortedForNonExistent = true;
      try {
        request.transaction?.abort();
      } catch {
        // ignore abort error
      }
    };

    request.onerror = () => {
      finish(null);
    };

    request.onblocked = () => {
      finish(null);
    };

    request.onsuccess = () => {
      const db = request.result;
      if (abortedForNonExistent || !db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
        try {
          db.close();
        } catch {
          // ignore
        }
        finish(null);
        return;
      }

      try {
        const tx = db.transaction(LEGACY_STORE_NAME, 'readonly');
        const store = tx.objectStore(LEGACY_STORE_NAME);
        const getReq = store.get(LEGACY_RECORD_KEY);
        getReq.onsuccess = () => {
          const result = getReq.result;
          try {
            db.close();
          } catch {
            // ignore
          }
          finish(isValidLegacyState(result) ? result : null);
        };
        getReq.onerror = () => {
          try {
            db.close();
          } catch {
            // ignore
          }
          finish(null);
        };
      } catch {
        try {
          db.close();
        } catch {
          // ignore
        }
        finish(null);
      }
    };
  });
}

function readLegacyLocalStorage(): LegacyV1State | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LEGACY_LOCAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isValidLegacyState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Read both legacy v1 storage engines strictly read-only.
 * NEVER writes to or deletes VocabFlowDB_v1 or localStorage['vocabflow_backup_state_v1'].
 */
export async function readLegacyV1State(): Promise<LegacyReadResult> {
  const [idbState, lsState] = await Promise.all([
    readLegacyIndexedDB(),
    Promise.resolve(readLegacyLocalStorage())
  ]);
  const { chosen, source } = pickFresherLegacyState(idbState, lsState);
  return { chosen, source, idbState, lsState };
}
