import type { AccentPreference } from '../types/vocab';

export type SpeechAccent = AccentPreference | 'en-AU';
export type StaticAudioScope = 'word' | 'sentence' | 'listening' | 'speaking' | 'any';

export interface StaticAudioManifestEntry {
  url: string;
  voice?: string;
  accent?: SpeechAccent;
}

export interface StaticAudioManifest {
  version: number;
  entries: Record<string, string | StaticAudioManifestEntry>;
}

export interface StaticAudioQuery {
  audioKey?: string;
  text?: string;
  accent?: SpeechAccent;
  scope?: StaticAudioScope;
  allowAccentFallback?: boolean;
}

const manifestMap = new Map<string, StaticAudioManifestEntry>();

export function normalizeStaticAudioText(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function buildStaticAudioKey(
  text: string,
  accent: SpeechAccent,
  scope: StaticAudioScope = 'any'
): string {
  return `${scope}|${accent}|${normalizeStaticAudioText(text)}`;
}

export function registerStaticAudioManifest(manifest: StaticAudioManifest): void {
  if (!manifest || !manifest.entries || typeof manifest.entries !== 'object') return;
  for (const [key, value] of Object.entries(manifest.entries)) {
    if (!key) continue;
    if (typeof value === 'string') {
      const url = value.trim();
      if (url) {
        manifestMap.set(key, { url });
      }
    } else if (value && typeof value.url === 'string') {
      const url = value.url.trim();
      if (url) {
        manifestMap.set(key, { ...value, url });
      }
    }
  }
}

export function clearStaticAudioManifest(): void {
  manifestMap.clear();
}

function lookupAccentKeys(
  norm: string,
  accent: SpeechAccent,
  scope?: StaticAudioScope
): string | null {
  if (scope && scope !== 'any') {
    const scopedHit = manifestMap.get(`${scope}|${accent}|${norm}`);
    if (scopedHit) return scopedHit.url;
    const anyHit = manifestMap.get(`any|${accent}|${norm}`);
    if (anyHit) return anyHit.url;
    return null;
  }
  const anyHit = manifestMap.get(`any|${accent}|${norm}`);
  if (anyHit) return anyHit.url;
  const wordHit = manifestMap.get(`word|${accent}|${norm}`);
  if (wordHit) return wordHit.url;
  const sentenceHit = manifestMap.get(`sentence|${accent}|${norm}`);
  if (sentenceHit) return sentenceHit.url;
  return null;
}

export function resolveStaticAudioUrl(query: StaticAudioQuery): string | null {
  if (query.audioKey) {
    const direct = manifestMap.get(query.audioKey);
    if (direct) return direct.url;
  }

  const rawText = query.text ?? '';
  const norm = normalizeStaticAudioText(rawText);
  if (!norm) return null;

  const accent: SpeechAccent = query.accent ?? 'en-GB';
  const primary = lookupAccentKeys(norm, accent, query.scope);
  if (primary) return primary;

  if (query.allowAccentFallback && accent !== 'en-GB') {
    return lookupAccentKeys(norm, 'en-GB', query.scope);
  }

  return null;
}
