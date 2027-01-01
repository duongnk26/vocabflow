import type { AccentPreference } from '../types/vocab';
import type { CanonicalPos, DetectedAccent } from './pronunciationResolver';

export const AUDIO_CACHE_NAME = 'vocabflow-audio-v1';
export const META_STORAGE_KEY = 'vocabflow_audio_meta_v1';
export const BLOB_MANIFEST_KEY = 'vocabflow_audio_blobs_v1';

export const DEFAULT_MAX_META_ENTRIES = 1000;
export const DEFAULT_POSITIVE_META_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const DEFAULT_NEGATIVE_META_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const DEFAULT_MAX_BLOB_ITEMS = 600;
export const DEFAULT_MAX_BLOB_BYTES = 32 * 1024 * 1024; // 32 MB
export const DEFAULT_MAX_SINGLE_BLOB_BYTES = 1024 * 1024; // 1 MB

export interface AudioMetadataEntry {
  key: string;
  audioUrl: string | null;
  resolvedAt: number;
  lastAccessedAt: number;
  matchedAccent?: DetectedAccent;
  matchedPos?: CanonicalPos;
}

export interface AudioBlobManifestEntry {
  url: string;
  sizeBytes: number;
  lastAccessedAt: number;
}

export interface AudioCacheStats {
  entryCount: number;
  totalBytes: number;
  maxBytes: number;
  metadataCount: number;
}

export interface AudioCacheOptions {
  cacheName?: string;
  metaStorageKey?: string;
  blobManifestKey?: string;
  maxMetaEntries?: number;
  positiveMetaTtlMs?: number;
  negativeMetaTtlMs?: number;
  maxBlobItems?: number;
  maxBlobBytes?: number;
  maxSingleBlobBytes?: number;
  storage?: Storage | null;
  cacheStorage?: CacheStorage | null;
  now?: () => number;
}

export function buildLookupCacheKey(
  word: string,
  accent: AccentPreference,
  posCategory: CanonicalPos
): string {
  return `${word.trim().toLowerCase()}|${accent}|${posCategory}`;
}

export function formatCacheBytes(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export class AudioCacheManager {
  private readonly cacheName: string;
  private readonly metaStorageKey: string;
  private readonly blobManifestKey: string;
  private readonly maxMetaEntries: number;
  private readonly positiveMetaTtlMs: number;
  private readonly negativeMetaTtlMs: number;
  private readonly maxBlobItems: number;
  private readonly maxBlobBytes: number;
  private readonly maxSingleBlobBytes: number;
  private readonly storage: Storage | null;
  private readonly cacheStorage: CacheStorage | null;
  private readonly nowFn: () => number;

  private metaMap: Map<string, AudioMetadataEntry> = new Map();
  private blobManifest: Map<string, AudioBlobManifestEntry> = new Map();
  private memoryBlobs: Map<string, Blob> = new Map();
  private hydrated = false;

  constructor(options: AudioCacheOptions = {}) {
    this.cacheName = options.cacheName ?? AUDIO_CACHE_NAME;
    this.metaStorageKey = options.metaStorageKey ?? META_STORAGE_KEY;
    this.blobManifestKey = options.blobManifestKey ?? BLOB_MANIFEST_KEY;
    this.maxMetaEntries = options.maxMetaEntries ?? DEFAULT_MAX_META_ENTRIES;
    this.positiveMetaTtlMs = options.positiveMetaTtlMs ?? DEFAULT_POSITIVE_META_TTL_MS;
    this.negativeMetaTtlMs = options.negativeMetaTtlMs ?? DEFAULT_NEGATIVE_META_TTL_MS;
    this.maxBlobItems = options.maxBlobItems ?? DEFAULT_MAX_BLOB_ITEMS;
    this.maxBlobBytes = options.maxBlobBytes ?? DEFAULT_MAX_BLOB_BYTES;
    this.maxSingleBlobBytes = options.maxSingleBlobBytes ?? DEFAULT_MAX_SINGLE_BLOB_BYTES;
    this.storage =
      options.storage !== undefined
        ? options.storage
        : typeof localStorage !== 'undefined'
          ? localStorage
          : null;
    this.cacheStorage =
      options.cacheStorage !== undefined
        ? options.cacheStorage
        : typeof window !== 'undefined' && 'caches' in window
          ? window.caches
          : null;
    this.nowFn = options.now ?? (() => Date.now());
  }

  private ensureHydrated(): void {
    if (this.hydrated) return;
    this.hydrated = true;
    if (!this.storage) return;

    try {
      const rawMeta = this.storage.getItem(this.metaStorageKey);
      if (rawMeta) {
        const parsed = JSON.parse(rawMeta) as AudioMetadataEntry[];
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && typeof item.key === 'string') {
              this.metaMap.set(item.key, item);
            }
          }
        }
      }
    } catch {
      // ignore corrupted localStorage cache
    }

    try {
      const rawBlobs = this.storage.getItem(this.blobManifestKey);
      if (rawBlobs) {
        const parsed = JSON.parse(rawBlobs) as AudioBlobManifestEntry[];
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && typeof item.url === 'string' && Number.isFinite(item.sizeBytes)) {
              this.blobManifest.set(item.url, item);
            }
          }
        }
      }
    } catch {
      // ignore corrupted manifest
    }
  }

  private persistMeta(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.metaStorageKey, JSON.stringify(Array.from(this.metaMap.values())));
    } catch {
      // ignore quota errors
    }
  }

  private persistBlobManifest(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(
        this.blobManifestKey,
        JSON.stringify(Array.from(this.blobManifest.values()))
      );
    } catch {
      // ignore quota errors
    }
  }

  getMetadata(key: string): AudioMetadataEntry | null {
    this.ensureHydrated();
    const entry = this.metaMap.get(key);
    if (!entry) return null;

    const now = this.nowFn();
    const ttl = entry.audioUrl ? this.positiveMetaTtlMs : this.negativeMetaTtlMs;
    if (now - entry.resolvedAt > ttl) {
      this.metaMap.delete(key);
      this.persistMeta();
      return null;
    }

    entry.lastAccessedAt = now;
    this.metaMap.set(key, entry);
    this.persistMeta();
    return entry;
  }

  setMetadata(
    key: string,
    audioUrl: string | null,
    extra?: { matchedAccent?: DetectedAccent; matchedPos?: CanonicalPos }
  ): void {
    this.ensureHydrated();
    const now = this.nowFn();
    this.metaMap.set(key, {
      key,
      audioUrl,
      resolvedAt: now,
      lastAccessedAt: now,
      matchedAccent: extra?.matchedAccent,
      matchedPos: extra?.matchedPos
    });

    if (this.metaMap.size > this.maxMetaEntries) {
      const sorted = Array.from(this.metaMap.values()).sort(
        (a, b) => a.lastAccessedAt - b.lastAccessedAt
      );
      const excess = this.metaMap.size - this.maxMetaEntries;
      for (let i = 0; i < excess; i++) {
        this.metaMap.delete(sorted[i].key);
      }
    }

    this.persistMeta();
  }

  async getAudioBlob(url: string): Promise<Blob | null> {
    this.ensureHydrated();
    const now = this.nowFn();

    if (this.cacheStorage) {
      try {
        const cache = await this.cacheStorage.open(this.cacheName);
        const match = await cache.match(url);
        if (match) {
          const blob = await match.blob();
          const existing = this.blobManifest.get(url);
          this.blobManifest.set(url, {
            url,
            sizeBytes: existing?.sizeBytes ?? blob.size,
            lastAccessedAt: now
          });
          this.persistBlobManifest();
          return blob;
        }
        // Entry missing from CacheStorage; clean stale manifest reference
        if (this.blobManifest.has(url)) {
          this.blobManifest.delete(url);
          this.persistBlobManifest();
        }
      } catch {
        // fall through to memory cache
      }
    }

    const memBlob = this.memoryBlobs.get(url);
    if (memBlob) {
      const existing = this.blobManifest.get(url);
      this.blobManifest.set(url, {
        url,
        sizeBytes: existing?.sizeBytes ?? memBlob.size,
        lastAccessedAt: now
      });
      this.persistBlobManifest();
      return memBlob;
    }

    return null;
  }

  async putAudioBlob(url: string, blob: Blob, contentType = 'audio/mpeg'): Promise<boolean> {
    this.ensureHydrated();
    const sizeBytes = blob.size;
    if (sizeBytes <= 0 || sizeBytes > this.maxSingleBlobBytes) {
      return false;
    }

    const now = this.nowFn();
    let stored = false;

    if (this.cacheStorage) {
      try {
        const cache = await this.cacheStorage.open(this.cacheName);
        const response = new Response(blob, {
          headers: {
            'Content-Type': blob.type || contentType,
            'Content-Length': String(sizeBytes)
          }
        });
        await cache.put(url, response);
        stored = true;
      } catch {
        stored = false;
      }
    }

    if (!stored) {
      this.memoryBlobs.set(url, blob);
    }

    this.blobManifest.set(url, {
      url,
      sizeBytes,
      lastAccessedAt: now
    });

    await this.evictIfNeeded();
    this.persistBlobManifest();
    return true;
  }

  async deleteAudioBlob(url: string): Promise<void> {
    this.ensureHydrated();
    this.memoryBlobs.delete(url);
    this.blobManifest.delete(url);
    this.persistBlobManifest();

    if (this.cacheStorage) {
      try {
        const cache = await this.cacheStorage.open(this.cacheName);
        await cache.delete(url);
      } catch {
        // ignore cache deletion errors
      }
    }
  }

  private async evictIfNeeded(): Promise<void> {
    const entries = Array.from(this.blobManifest.values()).sort(
      (a, b) => a.lastAccessedAt - b.lastAccessedAt
    );
    let totalBytes = entries.reduce((sum, e) => sum + e.sizeBytes, 0);
    let count = entries.length;
    const toRemove: string[] = [];

    for (const entry of entries) {
      if (count <= this.maxBlobItems && totalBytes <= this.maxBlobBytes) {
        break;
      }
      toRemove.push(entry.url);
      this.blobManifest.delete(entry.url);
      this.memoryBlobs.delete(entry.url);
      totalBytes -= entry.sizeBytes;
      count -= 1;
    }

    if (toRemove.length > 0 && this.cacheStorage) {
      try {
        const cache = await this.cacheStorage.open(this.cacheName);
        await Promise.all(toRemove.map((u) => cache.delete(u)));
      } catch {
        // ignore cache deletion errors
      }
    }
  }

  async getStats(): Promise<AudioCacheStats> {
    this.ensureHydrated();
    let totalBytes = 0;
    for (const entry of this.blobManifest.values()) {
      totalBytes += entry.sizeBytes;
    }
    return {
      entryCount: this.blobManifest.size,
      totalBytes,
      maxBytes: this.maxBlobBytes,
      metadataCount: this.metaMap.size
    };
  }

  async clear(): Promise<void> {
    this.metaMap.clear();
    this.blobManifest.clear();
    this.memoryBlobs.clear();
    this.hydrated = true;

    if (this.storage) {
      try {
        this.storage.removeItem(this.metaStorageKey);
        this.storage.removeItem(this.blobManifestKey);
      } catch {
        // ignore
      }
    }

    if (this.cacheStorage) {
      try {
        await this.cacheStorage.delete(this.cacheName);
      } catch {
        // ignore
      }
    }
  }
}

export const defaultAudioCache = new AudioCacheManager();
