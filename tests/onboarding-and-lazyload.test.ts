import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { STATIC_CATALOG } from '../src/data/catalog';
import {
  __resetCatalogLoaderForTests,
  getInitialCatalog,
  getLoadedCatalog,
  isDeckLoaded,
  loadCatalogDecks,
  loadFullCatalog
} from '../src/data/catalogLoader';
import { VocabFlowDB } from '../src/storage/db';
import {
  ONBOARDING_DONE_STORAGE_KEY,
  VocabRepository
} from '../src/storage/repository';

describe('Lazy catalog loader', () => {
  beforeEach(() => {
    __resetCatalogLoaderForTests();
  });

  it('starts with Grade 11 only and lazily loads Oxford 3000 & IELTS 4-6 on demand', async () => {
    const initial = getInitialCatalog();
    expect(initial.grade11Cards).toHaveLength(180);
    expect(initial.oxfordCards).toHaveLength(0);
    expect(initial.ieltsCards).toHaveLength(0);
    expect(isDeckLoaded('grade11')).toBe(true);
    expect(isDeckLoaded('oxford3000')).toBe(false);
    expect(isDeckLoaded('ielts4to6')).toBe(false);
    expect(isDeckLoaded('ielts6to65')).toBe(false);

    // Load only IELTS deck
    const withIelts = await loadCatalogDecks(['ielts4to6']);
    expect(isDeckLoaded('ielts4to6')).toBe(true);
    expect(isDeckLoaded('ielts6to65')).toBe(false);
    expect(isDeckLoaded('oxford3000')).toBe(false);
    expect(withIelts.ieltsCards.length).toBe(STATIC_CATALOG.ieltsCards.length);
    expect(withIelts.ielts65Cards).toHaveLength(0);
    expect(withIelts.oxfordCards).toHaveLength(0);

    // Load IELTS 6.0-6.5 lazily
    const withIelts65 = await loadCatalogDecks(['ielts6to65']);
    expect(isDeckLoaded('ielts6to65')).toBe(true);
    expect(withIelts65.ielts65Cards.length).toBe(STATIC_CATALOG.ielts65Cards.length);

    // Load full catalog and verify exact match with STATIC_CATALOG
    const full = await loadFullCatalog();
    expect(isDeckLoaded('oxford3000')).toBe(true);
    expect(full.allCards.length).toBe(STATIC_CATALOG.allCards.length);
    expect(getLoadedCatalog().allCards.length).toBe(STATIC_CATALOG.allCards.length);
  });
});

describe('1-step Onboarding detection', () => {
  beforeEach(() => {
    __resetCatalogLoaderForTests();
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, String(v));
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
        clear: () => {
          store.clear();
        }
      }
    });
  });

  it('triggers onboarding for a brand-new user with empty DB and loads 0 extra JSON chunks', async () => {
    const db = new VocabFlowDB(`vf_onboard_new_${Date.now()}_${Math.random()}`);
    const repo = new VocabRepository(db);

    const hydrated = await repo.init();
    expect(hydrated.needsOnboarding).toBe(true);
    expect(isDeckLoaded('oxford3000')).toBe(false);
    expect(isDeckLoaded('ielts4to6')).toBe(false);

    // Completing onboarding persists flags and skips onboarding on subsequent boots
    await repo.ensureDecksLoaded(['ielts4to6']);
    await repo.saveSettings({
      ...hydrated.settings,
      onboardingCompleted: true,
      defaultDeck: 'ielts4to6'
    });
    localStorage.setItem(ONBOARDING_DONE_STORAGE_KEY, '1');

    const secondBoot = await repo.init('ielts4to6');
    expect(secondBoot.needsOnboarding).toBe(false);
    expect(secondBoot.settings.defaultDeck).toBe('ielts4to6');
    expect(isDeckLoaded('ielts4to6')).toBe(true);

    await db.delete();
  });

  it('skips onboarding automatically for an existing user who already has card progress', async () => {
    const db = new VocabFlowDB(`vf_onboard_existing_${Date.now()}_${Math.random()}`);
    await db.cardProgress.put({
      cardId: 'ox3k:achieve',
      repetitions: 2,
      interval: 6,
      easeFactor: 2.5,
      nextReview: Date.now() + 86_400_000,
      isNew: false,
      lastReviewed: Date.now() - 10_000,
      updatedAt: Date.now()
    });

    const repo = new VocabRepository(db);
    const hydrated = await repo.init();
    expect(hydrated.needsOnboarding).toBe(false);
    // Because user has ox3k:achieve progress, oxford3000 chunk was auto-loaded for accurate streak/review counts
    expect(isDeckLoaded('oxford3000')).toBe(true);

    await db.delete();
  });

  it('auto-loads ielts6to65 when user has ielts65:* progress or targetBand 6.5', async () => {
    const db = new VocabFlowDB(`vf_onboard_65_${Date.now()}_${Math.random()}`);
    await db.cardProgress.put({
      cardId: 'ielts65:hedging:plausible',
      repetitions: 1,
      interval: 1,
      easeFactor: 2.5,
      nextReview: Date.now() + 86_400_000,
      isNew: false,
      lastReviewed: Date.now() - 5_000,
      updatedAt: Date.now()
    });

    const repo = new VocabRepository(db);
    const hydrated = await repo.init();
    expect(hydrated.needsOnboarding).toBe(false);
    expect(isDeckLoaded('ielts6to65')).toBe(true);

    await db.delete();
  });
});
