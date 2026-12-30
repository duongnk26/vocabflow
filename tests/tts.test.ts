import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AudioCacheManager,
  buildLookupCacheKey,
  formatCacheBytes
} from '../src/domain/audioCache';
import {
  detectAudioAccent,
  isDictionaryLookupEligible,
  normalizeAudioUrl,
  normalizePosCategory,
  resolveWebSpeechText,
  selectBestPronunciation,
  type DictionaryEntry
} from '../src/domain/pronunciationResolver';
import {
  __resetTtsRuntimeForTests,
  __setTtsRuntimeForTests,
  clearAudioCache,
  configureTts,
  getAudioCacheStats,
  prefetchPronunciation,
  speakSequence,
  speakText,
  stopSpeaking
} from '../src/domain/tts';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

function makeFakeAudioBlob(sizeBytes: number): Blob {
  return new Blob([new Uint8Array(sizeBytes)], { type: 'audio/mpeg' });
}

describe('pronunciationResolver', () => {
  it('checks dictionary lookup eligibility for single words vs phrases/sentences', () => {
    expect(isDictionaryLookupEligible('environment')).toBe(true);
    expect(isDictionaryLookupEligible('eco-friendly')).toBe(true);
    expect(isDictionaryLookupEligible("don't")).toBe(true);
    expect(isDictionaryLookupEligible('make a contribution')).toBe(false);
    expect(isDictionaryLookupEligible('Regular exercise helps.')).toBe(false);
    expect(isDictionaryLookupEligible('')).toBe(false);
  });

  it('normalizes protocol-relative URLs and detects US/UK accents', () => {
    expect(normalizeAudioUrl('//ssl.gstatic.com/dictionary/static/sounds/hello--_gb_1.mp3')).toBe(
      'https://ssl.gstatic.com/dictionary/static/sounds/hello--_gb_1.mp3'
    );
    expect(normalizeAudioUrl('')).toBeNull();
    expect(detectAudioAccent('https://api.dictionaryapi.dev/media/pronunciations/en/hello-us.mp3')).toBe('us');
    expect(detectAudioAccent('https://api.dictionaryapi.dev/media/pronunciations/en/hello-uk.mp3')).toBe('uk');
    expect(detectAudioAccent('https://ssl.gstatic.com/dictionary/static/sounds/hello--_gb_1.mp3')).toBe('uk');
    expect(detectAudioAccent('https://api.dictionaryapi.dev/media/pronunciations/en/hello-en.mp3')).toBe('neutral');
  });

  it('normalizes catalog POS labels', () => {
    expect(normalizePosCategory('noun')).toBe('noun');
    expect(normalizePosCategory('noun phrase')).toBe('noun');
    expect(normalizePosCategory('verb')).toBe('verb');
    expect(normalizePosCategory('phrasal verb')).toBe('verb');
    expect(normalizePosCategory('adj')).toBe('adjective');
    expect(normalizePosCategory('adv')).toBe('adverb');
  });

  it('selects US vs UK audio according to accent preference', () => {
    const entries: DictionaryEntry[] = [
      {
        word: 'schedule',
        meanings: [{ partOfSpeech: 'noun' }],
        phonetics: [
          { text: '/ˈʃedjuːl/', audio: 'https://cdn.example/schedule-uk.mp3' },
          { text: '/ˈskedʒuːl/', audio: 'https://cdn.example/schedule-us.mp3' }
        ]
      }
    ];

    expect(
      selectBestPronunciation(entries, { word: 'schedule', accent: 'en-US', pos: 'noun' }).audioUrl
    ).toBe('https://cdn.example/schedule-us.mp3');
    expect(
      selectBestPronunciation(entries, { word: 'schedule', accent: 'en-GB', pos: 'noun' }).audioUrl
    ).toBe('https://cdn.example/schedule-uk.mp3');
  });

  it('disambiguates homographs by POS and IPA stress (record, present, content)', () => {
    const recordEntries: DictionaryEntry[] = [
      {
        word: 'record',
        meanings: [{ partOfSpeech: 'noun' }],
        phonetics: [{ text: '/ˈɹɛkɚd/', audio: 'https://cdn.example/record-noun-us.mp3' }]
      },
      {
        word: 'record',
        meanings: [{ partOfSpeech: 'verb' }],
        phonetics: [{ text: '/ɹɪˈkɔɹd/', audio: 'https://cdn.example/record-verb-us.mp3' }]
      }
    ];

    expect(
      selectBestPronunciation(recordEntries, { word: 'record', accent: 'en-US', pos: 'noun' }).audioUrl
    ).toBe('https://cdn.example/record-noun-us.mp3');
    expect(
      selectBestPronunciation(recordEntries, { word: 'record', accent: 'en-US', pos: 'verb' }).audioUrl
    ).toBe('https://cdn.example/record-verb-us.mp3');

    const contentEntries: DictionaryEntry[] = [
      {
        word: 'content',
        meanings: [{ partOfSpeech: 'noun' }, { partOfSpeech: 'adjective' }],
        phonetics: [
          { text: '/ˈkɒntent/', audio: 'https://cdn.example/content-1-us.mp3' },
          { text: '/kənˈtent/', audio: 'https://cdn.example/content-2-us.mp3' }
        ]
      }
    ];
    expect(
      selectBestPronunciation(contentEntries, { word: 'content', accent: 'en-US', pos: 'noun' }).audioUrl
    ).toBe('https://cdn.example/content-1-us.mp3');
    expect(
      selectBestPronunciation(contentEntries, { word: 'content', accent: 'en-US', pos: 'adj' }).audioUrl
    ).toBe('https://cdn.example/content-2-us.mp3');
  });

  it('rejects online audio when homograph POS clearly conflicts so TTS falls back safely', () => {
    const onlyNounAudio: DictionaryEntry[] = [
      {
        word: 'record',
        meanings: [{ partOfSpeech: 'noun' }],
        phonetics: [{ text: '/ˈɹɛkɚd/', audio: 'https://cdn.example/record-us.mp3' }]
      }
    ];

    const res = selectBestPronunciation(onlyNounAudio, {
      word: 'record',
      accent: 'en-US',
      pos: 'verb'
    });
    expect(res.audioUrl).toBeNull();
    expect(res.reason).toBe('pos_conflict');
  });

  it('resolves safe Web Speech homophone hints without mangling normal words or phrases', () => {
    expect(resolveWebSpeechText('lead', 'noun', '/led/')).toBe('led');
    expect(resolveWebSpeechText('lead', 'noun', '/liːd/')).toBe('lead');
    expect(resolveWebSpeechText('lead', 'verb', '/liːd/')).toBe('lead');
    expect(resolveWebSpeechText('tear', 'verb')).toBe('tare');
    expect(resolveWebSpeechText('tear', 'noun')).toBe('teer');
    expect(resolveWebSpeechText('wind', 'verb')).toBe('wined');
    expect(resolveWebSpeechText('environment', 'noun')).toBe('environment');
    expect(resolveWebSpeechText('Take the lead now.', 'noun')).toBe('Take the lead now.');
  });
});

describe('AudioCacheManager (LRU & limits)', () => {
  it('caches metadata with positive/negative TTL and evicts least-recently-used blobs by count and bytes', async () => {
    let clock = 1_000_000;
    const storage = new MemoryStorage();
    const cache = new AudioCacheManager({
      storage,
      cacheStorage: null,
      maxMetaEntries: 10,
      positiveMetaTtlMs: 10_000,
      negativeMetaTtlMs: 2_000,
      maxBlobItems: 2,
      maxBlobBytes: 250,
      maxSingleBlobBytes: 200,
      now: () => clock
    });

    const keyOk = buildLookupCacheKey('hello', 'en-US', 'noun');
    const keyMiss = buildLookupCacheKey('unknownword', 'en-US', 'noun');
    cache.setMetadata(keyOk, 'https://cdn.example/hello-us.mp3');
    cache.setMetadata(keyMiss, null);

    expect(cache.getMetadata(keyOk)?.audioUrl).toBe('https://cdn.example/hello-us.mp3');
    expect(cache.getMetadata(keyMiss)?.audioUrl).toBeNull();

    // Negative cache expires after 2s while positive cache stays valid
    clock += 3_000;
    expect(cache.getMetadata(keyMiss)).toBeNull();
    expect(cache.getMetadata(keyOk)?.audioUrl).toBe('https://cdn.example/hello-us.mp3');

    // Reject oversized single blob
    expect(await cache.putAudioBlob('https://cdn.example/huge.mp3', makeFakeAudioBlob(300))).toBe(false);

    // Put 2 blobs (100B each = 200B <= 250B)
    clock += 100;
    expect(await cache.putAudioBlob('https://cdn.example/a.mp3', makeFakeAudioBlob(100))).toBe(true);
    clock += 100;
    expect(await cache.putAudioBlob('https://cdn.example/b.mp3', makeFakeAudioBlob(100))).toBe(true);

    // Touch a.mp3 so b.mp3 becomes least recently used
    clock += 100;
    expect(await cache.getAudioBlob('https://cdn.example/a.mp3')).not.toBeNull();

    // Put c.mp3 -> should evict b.mp3 (oldest accessed)
    clock += 100;
    expect(await cache.putAudioBlob('https://cdn.example/c.mp3', makeFakeAudioBlob(100))).toBe(true);
    expect(await cache.getAudioBlob('https://cdn.example/b.mp3')).toBeNull();
    expect(await cache.getAudioBlob('https://cdn.example/a.mp3')).not.toBeNull();
    expect(await cache.getAudioBlob('https://cdn.example/c.mp3')).not.toBeNull();

    const stats = await cache.getStats();
    expect(stats.entryCount).toBe(2);
    expect(stats.totalBytes).toBe(200);
    expect(formatCacheBytes(0)).toBe('0 KB');
    expect(formatCacheBytes(2048)).toBe('2 KB');

    await cache.clear();
    const cleared = await cache.getStats();
    expect(cleared.entryCount).toBe(0);
    expect(cleared.totalBytes).toBe(0);
    expect(cleared.metadataCount).toBe(0);
  });
});

describe('speakText orchestration (online, cache, offline fallback, cancellation)', () => {
  let storage: MemoryStorage;
  let cache: AudioCacheManager;

  beforeEach(() => {
    storage = new MemoryStorage();
    cache = new AudioCacheManager({ storage, cacheStorage: null });
  });

  afterEach(() => {
    __resetTtsRuntimeForTests();
  });

  it('plays online audio, caches it, and replays from cache even when offline', async () => {
    let online = true;
    const played: Array<{ src: string; rate: number }> = [];
    const webSpeechCalls: string[] = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('dictionaryapi.dev')) {
        return new Response(
          JSON.stringify([
            {
              word: 'achieve',
              meanings: [{ partOfSpeech: 'verb' }],
              phonetics: [{ text: '/əˈtʃiːv/', audio: 'https://cdn.example/achieve-us.mp3' }]
            }
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(makeFakeAudioBlob(128), {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' }
      });
    });

    __setTtsRuntimeForTests({
      fetchFn: fetchMock as unknown as typeof fetch,
      cache,
      isOnline: () => online,
      playAudio: async (src, rate) => {
        played.push({ src, rate });
      },
      speakWebSpeech: (text) => {
        webSpeechCalls.push(text);
        return true;
      }
    });

    // 1st call online -> fetches API + MP3 and plays at 1.0x
    const first = await speakText('achieve', { accent: 'en-US', rate: 1.0, pos: 'verb' });
    expect(first.source).toBe('online');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(played).toHaveLength(1);
    expect(played[0].rate).toBe(1.0);
    expect(webSpeechCalls).toHaveLength(0);

    // 2nd call offline at 0.7x -> hits local cache with 0 network calls!
    online = false;
    const second = await speakText('achieve', { accent: 'en-US', rate: 0.7, pos: 'verb' });
    expect(second.source).toBe('cache');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(played).toHaveLength(2);
    expect(played[1].rate).toBe(0.7);
    expect(webSpeechCalls).toHaveLength(0);

    const stats = await getAudioCacheStats();
    expect(stats.entryCount).toBe(1);
    await clearAudioCache();
    expect((await getAudioCacheStats()).entryCount).toBe(0);
  });

  it('falls back immediately to Web Speech API when offline (uncached), offline_only, or network fails', async () => {
    const webSpeechCalls: Array<{ text: string; accent: string; rate: number }> = [];
    const fetchMock = vi.fn(async () => new Response('Server Error', { status: 500 }));

    __setTtsRuntimeForTests({
      fetchFn: fetchMock as unknown as typeof fetch,
      cache,
      isOnline: () => false,
      playAudio: async () => undefined,
      speakWebSpeech: (text, accent, rate) => {
        webSpeechCalls.push({ text, accent, rate });
        return true;
      }
    });

    // Offline uncached -> 0 fetch calls, instant Web Speech fallback
    const offlineRes = await speakText('urbanization', { accent: 'en-GB', rate: 0.7, pos: 'noun' });
    expect(offlineRes.source).toBe('webspeech');
    expect(fetchMock).toHaveBeenCalledTimes(0);
    expect(webSpeechCalls[0]).toEqual({ text: 'urbanization', accent: 'en-GB', rate: 0.7 });

    // Multi-word sentence -> always Web Speech, 0 fetch calls even if online
    __setTtsRuntimeForTests({
      fetchFn: fetchMock as unknown as typeof fetch,
      cache,
      isOnline: () => true,
      playAudio: async () => undefined,
      speakWebSpeech: (text, accent, rate) => {
        webSpeechCalls.push({ text, accent, rate });
        return true;
      }
    });
    const sentenceRes = await speakText('Regular exercise builds stamina.', { accent: 'en-US', rate: 0.95 });
    expect(sentenceRes.source).toBe('webspeech');
    expect(fetchMock).toHaveBeenCalledTimes(0);

    // offline_only preference -> skips network
    configureTts({ audioSource: 'offline_only' });
    const prefRes = await speakText('sustainable', 'en-US', 1.0);
    expect(prefRes.source).toBe('webspeech');
    expect(fetchMock).toHaveBeenCalledTimes(0);

    // Network 500 error -> falls back cleanly
    configureTts({ audioSource: 'online_first' });
    const errRes = await speakText('sustainable', { accent: 'en-US', rate: 1.0, pos: 'adj' });
    expect(errRes.source).toBe('webspeech');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('cancels stale in-flight playback when speakText is called rapidly and supports prefetch', async () => {
    const slowResolver: { resolve: ((res: Response) => void) | null } = { resolve: null };
    const played: string[] = [];

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/slow')) {
        return new Promise<Response>((resolve) => {
          slowResolver.resolve = resolve;
        });
      }
      if (url.includes('/fast')) {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                word: 'fast',
                meanings: [{ partOfSpeech: 'adj' }],
                phonetics: [{ audio: 'https://cdn.example/fast-us.mp3' }]
              }
            ]),
            { status: 200 }
          )
        );
      }
      return Promise.resolve(new Response(makeFakeAudioBlob(64), { status: 200 }));
    });

    __setTtsRuntimeForTests({
      fetchFn: fetchMock as unknown as typeof fetch,
      cache,
      isOnline: () => true,
      playAudio: async (src) => {
        played.push(src);
      },
      speakWebSpeech: () => true
    });

    const slowPromise = speakText('slow', { accent: 'en-US' });
    const fastPromise = speakText('fast', { accent: 'en-US' });

    // Resolve slow lookup after fast has already superseded it
    slowResolver.resolve?.(
      new Response(
        JSON.stringify([
          {
            word: 'slow',
            meanings: [{ partOfSpeech: 'adj' }],
            phonetics: [{ audio: 'https://cdn.example/slow-us.mp3' }]
          }
        ]),
        { status: 200 }
      )
    );

    const [slowRes, fastRes] = await Promise.all([slowPromise, fastPromise]);
    expect(slowRes.source).toBe('cancelled');
    expect(fastRes.source).toBe('online');
    expect(played).toHaveLength(1);

    // Prefetch caches audio without triggering playback
    await prefetchPronunciation('fast', { accent: 'en-US', pos: 'adj' });
    expect(played).toHaveLength(1);
  });

  it('plays dialogue turns sequentially with speakSequence and cancels cleanly on stopSpeaking', async () => {
    const events: string[] = [];
    const turnedIndices: number[] = [];

    __setTtsRuntimeForTests({
      speakWebSpeechAsync: async (text, accent, _rate, _pitch, signal) => {
        events.push(`start:${accent}:${text}`);
        if (signal.aborted) return 'cancelled';
        return 'completed';
      }
    });

    const okRes = await speakSequence(
      [
        { text: 'First turn', accent: 'en-GB', pitch: 1.0 },
        { text: 'Second turn', accent: 'en-US', pitch: 1.06 }
      ],
      {
        rate: 1.0,
        pauseMs: 0,
        onTurnStart: (idx) => turnedIndices.push(idx)
      }
    );

    expect(okRes).toBe('completed');
    expect(turnedIndices).toEqual([0, 1]);
    expect(events).toEqual([
      'start:en-GB:First turn',
      'start:en-US:Second turn'
    ]);

    // Cancellation mid-sequence
    const cancelEvents: string[] = [];
    __setTtsRuntimeForTests({
      speakWebSpeechAsync: async (text, _accent, _rate, _pitch, signal) => {
        cancelEvents.push(text);
        return new Promise((resolve) => {
          signal.addEventListener('abort', () => resolve('cancelled'), { once: true });
        });
      }
    });

    const pending = speakSequence(
      [
        { text: 'Turn one', accent: 'en-GB' },
        { text: 'Turn two', accent: 'en-US' }
      ],
      { pauseMs: 10 }
    );
    await Promise.resolve();
    stopSpeaking();

    const cancelRes = await pending;
    expect(cancelRes).toBe('cancelled');
    expect(cancelEvents).toEqual(['Turn one']);

    // Unsupported Web Speech
    __setTtsRuntimeForTests({
      speakWebSpeechAsync: async () => 'unsupported'
    });
    const unsupportedRes = await speakSequence([{ text: 'Hello' }]);
    expect(unsupportedRes).toBe('unsupported');
  });
});
