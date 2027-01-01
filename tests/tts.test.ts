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
  buildStaticAudioKey,
  clearStaticAudioManifest,
  registerStaticAudioManifest,
  resolveStaticAudioUrl
} from '../src/domain/staticAudioManifest';
import {
  __resetTtsRuntimeForTests,
  __setTtsRuntimeForTests,
  buildLiveTtsUrl,
  clearAudioCache,
  configureTts,
  getAudioCacheStats,
  LIVE_TTS_MAX_CHARS,
  prefetchPronunciation,
  selectPreferredWebSpeechVoice,
  speakSequence,
  speakText,
  stopSpeaking
} from '../src/domain/tts';
import oxford3000Rows from '../src/data/oxford3000.json';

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

    // Multi-word sentence when live TTS is disabled -> always Web Speech, 0 fetch calls
    __setTtsRuntimeForTests({
      fetchFn: fetchMock as unknown as typeof fetch,
      cache,
      isOnline: () => true,
      liveTtsEnabled: false,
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

  it('uses live /api/tts for custom sentences, caches for offline replay, and opens circuit breaker on 503 or HTML fallback', async () => {
    let online = true;
    const played: string[] = [];
    const webSpeechCalls: string[] = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      expect(url).toContain('/api/tts?');
      return new Response(makeFakeAudioBlob(144), {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' }
      });
    });

    __setTtsRuntimeForTests({
      fetchFn: fetchMock as unknown as typeof fetch,
      cache,
      isOnline: () => online,
      liveTtsEnabled: true,
      playAudio: async (src) => {
        played.push(src);
      },
      speakWebSpeech: (text) => {
        webSpeechCalls.push(text);
        return true;
      }
    });

    const sentence = 'My personal IELTS example sentence.';
    const expectedUrl = buildLiveTtsUrl(sentence, 'en-GB');
    const first = await speakText(sentence, { accent: 'en-GB', audioScope: 'sentence' });
    expect(first.source).toBe('online');
    expect(first.audioUrl).toBe(expectedUrl);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(webSpeechCalls).toHaveLength(0);

    // Replay offline -> served straight from CacheStorage / AudioCacheManager
    online = false;
    const second = await speakText(sentence, { accent: 'en-GB', audioScope: 'sentence' });
    expect(second.source).toBe('cache');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(played).toHaveLength(2);

    // Text over LIVE_TTS_MAX_CHARS skips /api/tts completely
    online = true;
    const tooLong = 'word '.repeat(Math.ceil((LIVE_TTS_MAX_CHARS + 20) / 5)).trim();
    const longRes = await speakText(tooLong, { accent: 'en-GB', audioScope: 'sentence' });
    expect(longRes.source).toBe('webspeech');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 503 trips circuit breaker so subsequent call doesn't re-hit /api/tts
    const unavailableFetch = vi.fn(
      async () => new Response(JSON.stringify({ error: 'TTS service not configured' }), { status: 503 })
    );
    __setTtsRuntimeForTests({
      fetchFn: unavailableFetch as unknown as typeof fetch,
      cache,
      isOnline: () => true,
      liveTtsEnabled: true,
      playAudio: async () => {},
      speakWebSpeech: (text) => {
        webSpeechCalls.push(text);
        return true;
      }
    });
    const miss1 = await speakText('Uncached sentence one.', { accent: 'en-GB' });
    const miss2 = await speakText('Uncached sentence two.', { accent: 'en-GB' });
    expect(miss1.source).toBe('webspeech');
    expect(miss2.source).toBe('webspeech');
    expect(unavailableFetch).toHaveBeenCalledTimes(1);

    // Vite dev SPA fallback (200 text/html) is rejected and trips circuit breaker
    const htmlFallbackFetch = vi.fn(
      async () => new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      })
    );
    __setTtsRuntimeForTests({
      fetchFn: htmlFallbackFetch as unknown as typeof fetch,
      cache,
      isOnline: () => true,
      liveTtsEnabled: true,
      playAudio: async () => {},
      speakWebSpeech: (text) => {
        webSpeechCalls.push(text);
        return true;
      }
    });
    const html1 = await speakText('Dev fallback sentence one.', { accent: 'en-GB' });
    const html2 = await speakText('Dev fallback sentence two.', { accent: 'en-GB' });
    expect(html1.source).toBe('webspeech');
    expect(html2.source).toBe('webspeech');
    expect(htmlFallbackFetch).toHaveBeenCalledTimes(1);
  });

  it('cancels stale in-flight playback when speakText is called rapidly and supports prefetch', async () => {
    const slowResolver: { resolve: ((res: Response) => void) | null } = { resolve: null };
    const played: string[] = [];

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('dictionaryapi.dev') && url.includes('/slow')) {
        return new Promise<Response>((resolve) => {
          slowResolver.resolve = resolve;
        });
      }
      if (url.includes('dictionaryapi.dev') && url.includes('/fast')) {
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
      return Promise.resolve(
        new Response(makeFakeAudioBlob(64), {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg' }
        })
      );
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

describe('Phase 1 IELTS pronunciation upgrades', () => {
  let storage: MemoryStorage;
  let cache: AudioCacheManager;

  beforeEach(() => {
    storage = new MemoryStorage();
    cache = new AudioCacheManager({ storage, cacheStorage: null });
    clearStaticAudioManifest();
  });

  afterEach(() => {
    clearStaticAudioManifest();
    __resetTtsRuntimeForTests();
  });

  it('ranks Natural/Neural/Online and Google voices ahead of generic or robotic voices', () => {
    const voices = [
      { name: 'eSpeak en-gb', lang: 'en-GB', localService: true },
      { name: 'Fred', lang: 'en-GB', localService: true },
      { name: 'Basic UK Voice', lang: 'en_GB', localService: true },
      { name: 'Google UK English Female', lang: 'en_GB', localService: false },
      { name: 'Microsoft Sonia Online (Natural) - English (United Kingdom)', lang: 'en-GB', localService: false },
      { name: 'Microsoft Natasha Online (Natural) - English (Australia)', lang: 'en-AU', localService: false },
      { name: 'Karen', lang: 'en-AU', localService: true },
      { name: 'French Voice', lang: 'fr-FR', localService: false }
    ];

    expect(selectPreferredWebSpeechVoice(voices, 'en-GB')?.name).toContain('Sonia Online (Natural)');
    expect(selectPreferredWebSpeechVoice(voices, 'en-AU')?.name).toContain('Natasha Online (Natural)');

    const noNaturalUk = voices.filter((v) => !v.name.includes('Sonia'));
    expect(selectPreferredWebSpeechVoice(noNaturalUk, 'en-GB')?.name).toBe('Google UK English Female');

    const onlyFrench = [{ name: 'French Voice', lang: 'fr-FR', localService: false }];
    expect(selectPreferredWebSpeechVoice(onlyFrench, 'en-GB')).toBeUndefined();
  });

  it('plays multi-word IELTS phrases from static audio manifest, caches them, and skips on offline_only', async () => {
    const phrase = 'pursue higher education';
    const staticUrl = 'https://blob.example/ielts/pursue-higher-education-gb.mp3';
    registerStaticAudioManifest({
      version: 1,
      entries: {
        [buildStaticAudioKey(phrase, 'en-GB', 'word')]: {
          url: staticUrl,
          voice: 'en-GB-SoniaNeural',
          accent: 'en-GB'
        }
      }
    });

    expect(resolveStaticAudioUrl({ text: '  Pursue   higher education ', accent: 'en-GB', scope: 'word' })).toBe(
      staticUrl
    );

    let online = true;
    const played: Array<{ src: string; waitForEnd?: boolean }> = [];
    const webSpeechCalls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('dictionaryapi.dev')) {
        throw new Error('Dictionary API should not be called for static audio');
      }
      return new Response(makeFakeAudioBlob(96), {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' }
      });
    });

    __setTtsRuntimeForTests({
      fetchFn: fetchMock as unknown as typeof fetch,
      cache,
      isOnline: () => online,
      playAudio: async (src, _rate, _signal, waitForEnd) => {
        played.push({ src, waitForEnd });
      },
      speakWebSpeech: (text) => {
        webSpeechCalls.push(text);
        return true;
      }
    });

    // 1st call online -> hits static manifest, fetches once, caches blob
    const first = await speakText(phrase, {
      accent: 'en-GB',
      audioScope: 'word',
      waitForEnd: true
    });
    expect(first).toEqual({ source: 'static', audioUrl: staticUrl });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(played[0].waitForEnd).toBe(true);
    expect(webSpeechCalls).toHaveLength(0);

    // 2nd call offline -> replays from local cache with 0 network calls
    online = false;
    const second = await speakText(phrase, { accent: 'en-GB', audioScope: 'word' });
    expect(second).toEqual({ source: 'cache', audioUrl: staticUrl });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(played[1].waitForEnd).toBe(false);

    // offline_only bypasses static manifest and goes straight to Web Speech
    const offPref = await speakText(phrase, {
      accent: 'en-GB',
      audioScope: 'word',
      audioSource: 'offline_only'
    });
    expect(offPref.source).toBe('webspeech');
    expect(webSpeechCalls).toEqual([phrase]);
  });

  it('uses speakWebSpeechAsync when waitForEnd is true and respects cancellation', async () => {
    const syncSpy = vi.fn(() => true);
    const asyncSpy = vi.fn(
      async (_text: string, _accent: string, _rate: number, _pitch: number, signal: AbortSignal) => {
        return new Promise<'completed' | 'cancelled'>((resolve) => {
          signal.addEventListener('abort', () => resolve('cancelled'), { once: true });
        });
      }
    );

    __setTtsRuntimeForTests({
      cache,
      isOnline: () => false,
      speakWebSpeech: syncSpy,
      speakWebSpeechAsync: asyncSpy
    });

    const pending = speakText('Wait for me', { accent: 'en-GB', waitForEnd: true });
    await vi.waitFor(() => {
      expect(asyncSpy).toHaveBeenCalledTimes(1);
    });
    expect(syncSpy).not.toHaveBeenCalled();
    stopSpeaking();
    const res = await pending;
    expect(res.source).toBe('cancelled');
  });

  it('plays static audio turns in speakSequence with waitForEnd and falls back to Web Speech per turn', async () => {
    const turnAudioKey = 'listening:ld:sc:01:0';
    const turnUrl = 'https://blob.example/listening/ld-sc-01-0.mp3';
    registerStaticAudioManifest({
      version: 1,
      entries: {
        [turnAudioKey]: turnUrl
      }
    });

    const events: string[] = [];
    const fetchMock = vi.fn(
      async () =>
        new Response(makeFakeAudioBlob(64), {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg' }
        })
    );

    __setTtsRuntimeForTests({
      fetchFn: fetchMock as unknown as typeof fetch,
      cache,
      isOnline: () => true,
      playAudio: async (_src, _rate, _signal, waitForEnd) => {
        events.push(`audio:wait=${Boolean(waitForEnd)}`);
      },
      speakWebSpeechAsync: async (text) => {
        events.push(`tts:${text}`);
        return 'completed';
      }
    });

    const res = await speakSequence(
      [
        { text: 'Recorded lecturer turn', accent: 'en-GB', audioKey: turnAudioKey },
        { text: 'Fallback student turn', accent: 'en-AU' }
      ],
      { pauseMs: 0 }
    );

    expect(res).toBe('completed');
    expect(events).toEqual(['audio:wait=true', 'tts:Fallback student turn']);
  });

  it('has corrected IPA entries for verified Oxford 3000 errors', () => {
    const rows = oxford3000Rows as string[][];
    const findIpa = (word: string, pos: string) =>
      rows.find((r) => r[0] === word && r[1] === pos)?.[2];

    expect(rows).toHaveLength(3446);
    expect(findIpa('it', 'pron')).toBe('/ɪt/');
    expect(findIpa('minute', 'noun')).toBe('/ˈmɪnɪt/');
    expect(findIpa('live', 'verb')).toBe('/lɪv/');
    expect(findIpa('use', 'verb')).toBe('/juːz/');
    expect(findIpa('close', 'verb')).toBe('/kləʊz/');
    expect(findIpa('tear', 'noun')).toBe('/tɪər/');
  });

  it('resolves omitted-scope static lookups across word and sentence scopes', () => {
    clearStaticAudioManifest();
    registerStaticAudioManifest({
      version: 1,
      entries: {
        [buildStaticAudioKey('mitigate', 'en-GB', 'word')]: '/audio/ielts/words/ielts-w-001.mp3',
        [buildStaticAudioKey('Trees mitigate extreme heat.', 'en-GB', 'sentence')]:
          '/audio/ielts/examples/ielts-ex-001.mp3'
      }
    });

    expect(resolveStaticAudioUrl({ text: 'mitigate', accent: 'en-GB' })).toBe(
      '/audio/ielts/words/ielts-w-001.mp3'
    );
    expect(
      resolveStaticAudioUrl({ text: 'Trees mitigate extreme heat.', accent: 'en-GB' })
    ).toBe('/audio/ielts/examples/ielts-ex-001.mp3');
    expect(resolveStaticAudioUrl({ text: 'mitigate', accent: 'en-US' })).toBeNull();
    expect(
      resolveStaticAudioUrl({ text: 'mitigate', accent: 'en-US', allowAccentFallback: true })
    ).toBe('/audio/ielts/words/ielts-w-001.mp3');
    clearStaticAudioManifest();
  });

  it('falls back to en-GB static Neural2 for en-US sentences/phrases while preferring en-US dictionary for single words', async () => {
    clearStaticAudioManifest();
    registerStaticAudioManifest({
      version: 1,
      entries: {
        [buildStaticAudioKey('mitigate', 'en-GB', 'word')]: '/audio/ielts/words/ielts-w-062.mp3',
        [buildStaticAudioKey('pursue higher education', 'en-GB', 'word')]:
          '/audio/ielts/words/ielts-w-001.mp3',
        [buildStaticAudioKey('Trees mitigate extreme heat.', 'en-GB', 'sentence')]:
          '/audio/ielts/examples/ielts-ex-062.mp3'
      }
    });

    const requestedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes('dictionaryapi.dev')) {
        return new Response(
          JSON.stringify([
            {
              word: 'mitigate',
              meanings: [{ partOfSpeech: 'verb' }],
              phonetics: [{ text: '/ˈmɪtɪɡeɪt/', audio: 'https://cdn.example/mitigate-us.mp3' }]
            }
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(makeFakeAudioBlob(96), {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' }
      });
    });

    __setTtsRuntimeForTests({
      fetchFn: fetchMock as unknown as typeof fetch,
      cache,
      isOnline: () => true,
      playAudio: async () => {}
    });

    // en-US single word still prefers en-US dictionary audio (no en-GB static fallback)
    const singleWordUs = await speakText('mitigate', {
      accent: 'en-US',
      pos: 'verb',
      audioScope: 'word'
    });
    expect(singleWordUs.source).toBe('online');
    expect(singleWordUs.audioUrl).toBe('https://cdn.example/mitigate-us.mp3');

    // en-US sentence uses en-GB static Neural2 MP3 instead of robotic Web Speech
    const sentenceUs = await speakText('Trees mitigate extreme heat.', {
      accent: 'en-US',
      audioScope: 'sentence'
    });
    expect(sentenceUs.source).toBe('static');
    expect(sentenceUs.audioUrl).toBe('/audio/ielts/examples/ielts-ex-062.mp3');

    // en-US multi-word phrase uses en-GB static Neural2 MP3 (dictionary API ineligible)
    const phraseUs = await speakText('pursue higher education', {
      accent: 'en-US',
      audioScope: 'word'
    });
    expect(phraseUs.source).toBe('static');
    expect(phraseUs.audioUrl).toBe('/audio/ielts/words/ielts-w-001.mp3');

    clearStaticAudioManifest();
  });

  it('retries direct audioUrl when blob: playback fails (iOS Safari fallback)', async () => {
    const turnAudioKey = 'listening:ld:ce:09:0';
    const turnUrl = '/audio/listening/ld-ce-09-t0.mp3';
    registerStaticAudioManifest({
      version: 1,
      entries: { [turnAudioKey]: turnUrl }
    });

    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-ios-url');
    URL.revokeObjectURL = vi.fn();

    try {
      const attemptedSrcs: string[] = [];
      const webSpeechSpy = vi.fn(async () => 'completed' as const);
      const fetchMock = vi.fn(
        async () =>
          new Response(makeFakeAudioBlob(128), {
            status: 200,
            headers: { 'Content-Type': 'audio/mpeg' }
          })
      );

      __setTtsRuntimeForTests({
        fetchFn: fetchMock as unknown as typeof fetch,
        cache,
        isOnline: () => true,
        playAudio: async (src) => {
          attemptedSrcs.push(src);
          if (src.startsWith('blob:')) {
            throw new Error('AVFoundation blob decode error');
          }
        },
        speakWebSpeechAsync: webSpeechSpy
      });

      const res = await speakSequence(
        [{ text: "I'd love to volunteer this term.", accent: 'en-US', audioKey: turnAudioKey }],
        { pauseMs: 0 }
      );

      expect(res).toBe('completed');
      expect(attemptedSrcs).toEqual(['blob:mock-ios-url', turnUrl]);
      expect(webSpeechSpy).not.toHaveBeenCalled();

      // Subsequent play from cache also retries direct URL and purges the failing blob
      attemptedSrcs.length = 0;
      const res2 = await speakSequence(
        [{ text: "I'd love to volunteer this term.", accent: 'en-US', audioKey: turnAudioKey }],
        { pauseMs: 0 }
      );
      expect(res2).toBe('completed');
      expect(attemptedSrcs).toEqual(['blob:mock-ios-url', turnUrl]);
      expect(await cache.getAudioBlob(turnUrl)).toBeNull();
      expect(webSpeechSpy).not.toHaveBeenCalled();
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it('rejects non-audio static responses and purges poisoned cached blobs', async () => {
    const turnAudioKey = 'listening:ld:ce:09:1';
    const turnUrl = '/audio/listening/ld-ce-09-t1.mp3';
    registerStaticAudioManifest({
      version: 1,
      entries: { [turnAudioKey]: turnUrl }
    });

    const htmlFetch = vi.fn(
      async () =>
        new Response('<!doctype html><html></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' }
        })
    );
    const webSpeechSpy = vi.fn(async () => 'completed' as const);

    __setTtsRuntimeForTests({
      fetchFn: htmlFetch as unknown as typeof fetch,
      cache,
      isOnline: () => true,
      playAudio: async () => {},
      speakWebSpeechAsync: webSpeechSpy
    });

    const htmlRes = await speakSequence(
      [{ text: 'Coordinator turn.', accent: 'en-GB', audioKey: turnAudioKey }],
      { pauseMs: 0 }
    );
    expect(htmlRes).toBe('completed');
    expect(webSpeechSpy).toHaveBeenCalledTimes(1);
    expect(await cache.getAudioBlob(turnUrl)).toBeNull();

    // Pre-existing poisoned HTML blob in cache gets purged and re-fetched
    await cache.putAudioBlob(turnUrl, new Blob(['<html></html>'], { type: 'text/html' }), 'text/html');
    const mp3Fetch = vi.fn(
      async () =>
        new Response(makeFakeAudioBlob(128), {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg' }
        })
    );
    const playedSrcs: string[] = [];
    webSpeechSpy.mockClear();

    __setTtsRuntimeForTests({
      fetchFn: mp3Fetch as unknown as typeof fetch,
      cache,
      isOnline: () => true,
      playAudio: async (src) => {
        playedSrcs.push(src);
      },
      speakWebSpeechAsync: webSpeechSpy
    });

    const recoveredRes = await speakSequence(
      [{ text: 'Coordinator turn.', accent: 'en-GB', audioKey: turnAudioKey }],
      { pauseMs: 0 }
    );
    expect(recoveredRes).toBe('completed');
    expect(mp3Fetch).toHaveBeenCalledTimes(1);
    expect(playedSrcs).toHaveLength(1);
    expect(webSpeechSpy).not.toHaveBeenCalled();
  });

  it('falls back to direct audioUrl when static fetch times out while online', async () => {
    const turnAudioKey = 'listening:ld:ce:09:timeout';
    const turnUrl = '/audio/listening/ld-ce-09-t0.mp3';
    registerStaticAudioManifest({
      version: 1,
      entries: { [turnAudioKey]: turnUrl }
    });

    const playedSrcs: string[] = [];
    const webSpeechSpy = vi.fn(async () => 'completed' as const);
    const timeoutFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(Object.assign(new Error('Timeout'), { name: 'AbortError' })),
          { once: true }
        );
      });
    });

    __setTtsRuntimeForTests({
      fetchFn: timeoutFetch as unknown as typeof fetch,
      cache,
      isOnline: () => true,
      audioFetchTimeoutMs: 20,
      playAudio: async (src) => {
        playedSrcs.push(src);
      },
      speakWebSpeechAsync: webSpeechSpy
    });

    const res = await speakSequence(
      [{ text: 'Timeout fallback turn.', accent: 'en-US', audioKey: turnAudioKey }],
      { pauseMs: 0 }
    );

    expect(res).toBe('completed');
    expect(playedSrcs).toEqual([turnUrl]);
    expect(webSpeechSpy).not.toHaveBeenCalled();
  });

  it('returns failed from speakSequence when speakWebSpeechAsync fails', async () => {
    __setTtsRuntimeForTests({
      cache,
      isOnline: () => false,
      speakWebSpeechAsync: async () => 'failed'
    });

    const res = await speakSequence([{ text: 'Blocked on iOS' }], { pauseMs: 0 });
    expect(res).toBe('failed');
  });
});
