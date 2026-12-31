import { registerStaticAudioManifest, type StaticAudioManifest } from './staticAudioManifest';

let loadPromise: Promise<void> | null = null;

/**
 * Lazily loads and registers the pre-generated IELTS Neural2 audio manifest
 * once, without blocking initial app paint or inflating the entry bundle.
 */
export function ensureIeltsAudioManifestLoaded(): Promise<void> {
  if (!loadPromise) {
    loadPromise = import('../data/ieltsAudioManifest.json')
      .then((mod) => {
        const manifest = (mod.default ?? mod) as StaticAudioManifest;
        registerStaticAudioManifest(manifest);
      })
      .catch(() => {
        // Reset on transient load failure so a future call can retry.
        loadPromise = null;
      });
  }
  return loadPromise;
}

export function __resetIeltsAudioRegistryForTests(): void {
  loadPromise = null;
}
