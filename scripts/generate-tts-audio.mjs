import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildGoogleSsml,
  buildListeningAudioFilename,
  buildListeningTurnAudioKey,
  resolveListeningItemVoiceProfiles
} from '../src/domain/listeningVoiceCore.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const LISTENING_DATA_PATH = path.join(ROOT_DIR, 'src/data/listeningDistractors.json');
const LISTENING_MANIFEST_PATH = path.join(ROOT_DIR, 'src/data/listeningAudioManifest.json');
const LISTENING_OUT_DIR = path.join(ROOT_DIR, 'public/audio/listening');

const IELTS_DATA_PATH = path.join(ROOT_DIR, 'src/data/ielts4to6.json');
const IELTS_MANIFEST_PATH = path.join(ROOT_DIR, 'src/data/ieltsAudioManifest.json');
const IELTS_WORDS_OUT_DIR = path.join(ROOT_DIR, 'public/audio/ielts/words');
const IELTS_EXAMPLES_OUT_DIR = path.join(ROOT_DIR, 'public/audio/ielts/examples');

const SPEAKING_DATA_PATH = path.join(ROOT_DIR, 'src/data/speakingCueCards.json');
const SPEAKING_MANIFEST_PATH = path.join(ROOT_DIR, 'src/data/speakingAudioManifest.json');
const SPEAKING_OUT_DIR = path.join(ROOT_DIR, 'public/audio/speaking');

const TTS_CACHE_PATH = path.join(ROOT_DIR, 'scripts/.tts-cache.json');

const SAMPLE_RATE_HERTZ = 24000;
const MAX_RETRIES = 3;
const FLUSH_INTERVAL = 20;

const SUPPORTED_SCOPES = new Set([
  'listening',
  'ielts-words',
  'ielts-examples',
  'ielts',
  'speaking'
]);

const IELTS_WORD_VOICE = 'en-GB-Neural2-A';
const IELTS_EXAMPLE_VOICE = 'en-GB-Neural2-B';
const SPEAKING_EXAMINER_VOICE = 'en-GB-Neural2-F';
const IELTS_ACCENT = 'en-GB';

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    if (!key || key in process.env) continue;
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

function parseArgs(argv) {
  const opts = {
    scope: 'listening',
    dryRun: false,
    force: false,
    limit: Infinity,
    concurrency: null
  };

  for (const arg of argv) {
    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--force') {
      opts.force = true;
    } else if (arg.startsWith('--scope=')) {
      opts.scope = arg.slice('--scope='.length).trim();
    } else if (arg.startsWith('--limit=')) {
      const n = Number(arg.slice('--limit='.length));
      if (Number.isFinite(n) && n > 0) opts.limit = Math.floor(n);
    } else if (arg.startsWith('--concurrency=')) {
      const n = Number(arg.slice('--concurrency='.length));
      if (Number.isFinite(n) && n >= 1) opts.concurrency = Math.min(6, Math.floor(n));
    }
  }

  if (opts.concurrency === null) {
    opts.concurrency = opts.scope === 'listening' ? 2 : 4;
  }

  return opts;
}

function normalizeStaticAudioText(text) {
  return String(text ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function escapeXml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function buildPlainSsml(text) {
  return `<speak>${escapeXml(String(text ?? '').trim())}</speak>`;
}

function buildSpeakingPart2Ssml(prompt, bullets) {
  const safePrompt = escapeXml(String(prompt ?? '').trim());
  const safeBullets = (bullets ?? []).map((b) => escapeXml(String(b ?? '').trim())).filter(Boolean);
  if (safeBullets.length === 0) {
    return `<speak>${safePrompt}</speak>`;
  }
  return `<speak>${safePrompt}<break time="280ms"/>You should say:<break time="200ms"/>${safeBullets.join('<break time="220ms"/>')}</speak>`;
}

function sanitizeFilenameSegment(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function hashSynthesisInput(voice, accent, ssml) {
  return crypto
    .createHash('sha256')
    .update(`${voice}|${accent}|${ssml}`)
    .digest('hex')
    .slice(0, 16);
}

function readJsonObject(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {
    // ignore malformed file
  }
  return fallback;
}

function readExistingManifest(filePath) {
  const parsed = readJsonObject(filePath, null);
  if (parsed && parsed.entries && typeof parsed.entries === 'object') {
    return parsed;
  }
  return { version: 1, entries: {} };
}

function writeManifest(filePath, manifest) {
  const sortedEntries = {};
  for (const key of Object.keys(manifest.entries).sort()) {
    sortedEntries[key] = manifest.entries[key];
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(
    filePath,
    `${JSON.stringify({ version: manifest.version ?? 1, entries: sortedEntries }, null, 2)}\n`,
    'utf8'
  );
}

function readTtsCache() {
  return readJsonObject(TTS_CACHE_PATH, {});
}

function writeTtsCache(cacheObj) {
  const sorted = {};
  for (const key of Object.keys(cacheObj).sort()) {
    sorted[key] = cacheObj[key];
  }
  fs.mkdirSync(path.dirname(TTS_CACHE_PATH), { recursive: true });
  fs.writeFileSync(TTS_CACHE_PATH, `${JSON.stringify(sorted, null, 2)}\n`, 'utf8');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function synthesizeGoogleSpeech(ssml, voice, accent, apiKey) {
  const endpoint = `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    let res;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8'
        },
        body: JSON.stringify({
          input: { ssml },
          voice: {
            languageCode: accent,
            name: voice
          },
          audioConfig: {
            audioEncoding: 'MP3',
            speakingRate: 1.0,
            sampleRateHertz: SAMPLE_RATE_HERTZ
          }
        })
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'network error';
      if (attempt === MAX_RETRIES) {
        throw new Error(`Google TTS request failed: ${msg.replaceAll(apiKey, '[REDACTED]')}`);
      }
      const backoffMs = 500 * Math.pow(2, attempt - 1);
      console.warn(`  Retry ${attempt}/${MAX_RETRIES} after network error (${backoffMs}ms)...`);
      await sleep(backoffMs);
      continue;
    }

    if (res.ok) {
      const data = await res.json();
      if (!data || typeof data.audioContent !== 'string' || data.audioContent.length === 0) {
        throw new Error('Google TTS returned empty audioContent');
      }
      const buf = Buffer.from(data.audioContent, 'base64');
      if (buf.length === 0) {
        throw new Error('Google TTS decoded empty audio buffer');
      }
      return buf;
    }

    const bodyText = await res.text().catch(() => '');
    const safeBody = bodyText.replaceAll(apiKey, '[REDACTED]').slice(0, 240);
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt === MAX_RETRIES) {
      throw new Error(`Google TTS HTTP ${res.status}: ${safeBody}`);
    }

    const backoffMs = 500 * Math.pow(2, attempt - 1);
    console.warn(`  Retry ${attempt}/${MAX_RETRIES} after HTTP ${res.status} (${backoffMs}ms)...`);
    await sleep(backoffMs);
  }

  throw new Error('Google TTS exhausted retries');
}

function buildListeningPlan(opts) {
  const items = JSON.parse(fs.readFileSync(LISTENING_DATA_PATH, 'utf8'));
  const manifest = readExistingManifest(LISTENING_MANIFEST_PATH);

  const tasks = [];
  const accentCounts = {};
  const voiceCounts = {};
  let skipped = 0;
  let part3Count = 0;
  let part4Count = 0;
  let ssmlBreakCount = 0;
  let minWords = Infinity;
  let maxWords = 0;

  for (const item of items) {
    if (item.part === 'part3') part3Count += 1;
    else part4Count += 1;

    const itemWords = item.turns
      .map((t) => t.text)
      .join(' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
    minWords = Math.min(minWords, itemWords);
    maxWords = Math.max(maxWords, itemWords);

    const turnProfiles = resolveListeningItemVoiceProfiles(item);

    for (let idx = 0; idx < item.turns.length; idx++) {
      const turn = item.turns[idx];
      const profile = turnProfiles[idx];
      const audioKey = buildListeningTurnAudioKey(item.id, idx);
      const filename = buildListeningAudioFilename(item.id, idx);
      const outPath = path.join(LISTENING_OUT_DIR, filename);
      const publicUrl = `/audio/listening/${filename}`;
      const ssml = buildGoogleSsml(turn.text, item.pivotPhrase);
      const hash = hashSynthesisInput(profile.voice, profile.accent, ssml);

      if (ssml.includes('<break')) ssmlBreakCount += 1;
      accentCounts[profile.accent] = (accentCounts[profile.accent] ?? 0) + 1;
      voiceCounts[profile.voice] = (voiceCounts[profile.voice] ?? 0) + 1;

      const existing = manifest.entries[audioKey];
      const fileExists = fs.existsSync(outPath) && fs.statSync(outPath).size > 0;
      const upToDate =
        !opts.force &&
        existing &&
        typeof existing === 'object' &&
        existing.hash === hash &&
        existing.url === publicUrl &&
        fileExists;

      if (upToDate) {
        skipped += 1;
        continue;
      }

      tasks.push({
        label: audioKey,
        audioKey,
        filename,
        outPath,
        publicUrl,
        ssml,
        hash,
        chars: turn.text.length,
        voice: profile.voice,
        accent: profile.accent,
        manifest,
        manifestPath: LISTENING_MANIFEST_PATH,
        entryFormat: 'object'
      });
    }
  }

  return {
    title: 'Google Cloud Neural2 TTS Generator (Listening Part 3-4)',
    metaLines: [
      `Items: ${items.length} (Part 3 dialogues: ${part3Count}, Part 4 monologues: ${part4Count})`,
      `Word count range: ${minWords}–${maxWords} words/item`,
      `Turns total: ${tasks.length + skipped} (with clause-boundary SSML break: ${ssmlBreakCount})`
    ],
    tasks,
    skipped,
    accentCounts,
    voiceCounts,
    diskDirs: [LISTENING_OUT_DIR],
    usesTtsCache: false
  };
}

function buildIeltsPlan(opts) {
  const rows = JSON.parse(fs.readFileSync(IELTS_DATA_PATH, 'utf8'));
  const manifest = readExistingManifest(IELTS_MANIFEST_PATH);
  const ttsCache = readTtsCache();

  const includeWords = opts.scope === 'ielts-words' || opts.scope === 'ielts';
  const includeExamples = opts.scope === 'ielts-examples' || opts.scope === 'ielts';

  const tasks = [];
  const accentCounts = {};
  const voiceCounts = {};
  const seenKeys = new Set();
  let skipped = 0;
  let duplicateWords = 0;
  let duplicateExamples = 0;
  let wordCount = 0;
  let exampleCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const num = String(i + 1).padStart(3, '0');
    const word = String(row[0] ?? '').trim();
    const exampleEn = String(row[4] ?? '').trim();

    if (includeWords && word) {
      const norm = normalizeStaticAudioText(word);
      const audioKey = `word|${IELTS_ACCENT}|${norm}`;
      if (seenKeys.has(audioKey)) {
        duplicateWords += 1;
      } else {
        seenKeys.add(audioKey);
        wordCount += 1;
        const filename = `ielts-w-${num}.mp3`;
        const outPath = path.join(IELTS_WORDS_OUT_DIR, filename);
        const publicUrl = `/audio/ielts/words/${filename}`;
        const ssml = buildPlainSsml(word);
        const hash = hashSynthesisInput(IELTS_WORD_VOICE, IELTS_ACCENT, ssml);

        accentCounts[IELTS_ACCENT] = (accentCounts[IELTS_ACCENT] ?? 0) + 1;
        voiceCounts[IELTS_WORD_VOICE] = (voiceCounts[IELTS_WORD_VOICE] ?? 0) + 1;

        const fileExists = fs.existsSync(outPath) && fs.statSync(outPath).size > 0;
        const existingUrl = manifest.entries[audioKey];
        const upToDate =
          !opts.force &&
          existingUrl === publicUrl &&
          ttsCache[audioKey] === hash &&
          fileExists;

        if (upToDate) {
          skipped += 1;
        } else {
          tasks.push({
            label: `word:${num} "${word}"`,
            audioKey,
            filename,
            outPath,
            publicUrl,
            ssml,
            hash,
            chars: word.length,
            voice: IELTS_WORD_VOICE,
            accent: IELTS_ACCENT,
            manifest,
            manifestPath: IELTS_MANIFEST_PATH,
            entryFormat: 'string'
          });
        }
      }
    }

    if (includeExamples && exampleEn) {
      const norm = normalizeStaticAudioText(exampleEn);
      const audioKey = `sentence|${IELTS_ACCENT}|${norm}`;
      if (seenKeys.has(audioKey)) {
        duplicateExamples += 1;
      } else {
        seenKeys.add(audioKey);
        exampleCount += 1;
        const filename = `ielts-ex-${num}.mp3`;
        const outPath = path.join(IELTS_EXAMPLES_OUT_DIR, filename);
        const publicUrl = `/audio/ielts/examples/${filename}`;
        const ssml = buildPlainSsml(exampleEn);
        const hash = hashSynthesisInput(IELTS_EXAMPLE_VOICE, IELTS_ACCENT, ssml);

        accentCounts[IELTS_ACCENT] = (accentCounts[IELTS_ACCENT] ?? 0) + 1;
        voiceCounts[IELTS_EXAMPLE_VOICE] = (voiceCounts[IELTS_EXAMPLE_VOICE] ?? 0) + 1;

        const fileExists = fs.existsSync(outPath) && fs.statSync(outPath).size > 0;
        const existingUrl = manifest.entries[audioKey];
        const upToDate =
          !opts.force &&
          existingUrl === publicUrl &&
          ttsCache[audioKey] === hash &&
          fileExists;

        if (upToDate) {
          skipped += 1;
        } else {
          tasks.push({
            label: `example:${num}`,
            audioKey,
            filename,
            outPath,
            publicUrl,
            ssml,
            hash,
            chars: exampleEn.length,
            voice: IELTS_EXAMPLE_VOICE,
            accent: IELTS_ACCENT,
            manifest,
            manifestPath: IELTS_MANIFEST_PATH,
            entryFormat: 'string'
          });
        }
      }
    }
  }

  return {
    title: `Google Cloud Neural2 TTS Generator (${opts.scope})`,
    metaLines: [
      `Source rows: ${rows.length}`,
      `Unique words: ${wordCount}${duplicateWords ? ` (deduped ${duplicateWords})` : ''}, Unique examples: ${exampleCount}${duplicateExamples ? ` (deduped ${duplicateExamples})` : ''}`
    ],
    tasks,
    skipped,
    accentCounts,
    voiceCounts,
    diskDirs: [
      ...(includeWords ? [IELTS_WORDS_OUT_DIR] : []),
      ...(includeExamples ? [IELTS_EXAMPLES_OUT_DIR] : [])
    ],
    usesTtsCache: true,
    ttsCache,
    manifestsToFlush: new Map([[IELTS_MANIFEST_PATH, manifest]])
  };
}

function buildSpeakingPlan(opts) {
  const cards = JSON.parse(fs.readFileSync(SPEAKING_DATA_PATH, 'utf8'));
  const manifest = readExistingManifest(SPEAKING_MANIFEST_PATH);
  const ttsCache = readTtsCache();

  const tasks = [];
  const accentCounts = {};
  const voiceCounts = {};
  let skipped = 0;
  let part2Count = 0;
  let part3Count = 0;

  for (const card of cards) {
    part2Count += 1;
    const p2Key = `speaking:p2:${card.id}`;
    const p2Filename = `p2-${sanitizeFilenameSegment(card.id)}.mp3`;
    const p2OutPath = path.join(SPEAKING_OUT_DIR, p2Filename);
    const p2PublicUrl = `/audio/speaking/${p2Filename}`;
    const p2Ssml = buildSpeakingPart2Ssml(card.prompt, card.bullets);
    const p2Plain = `${card.prompt} You should say: ${(card.bullets ?? []).join('. ')}`;
    const p2Hash = hashSynthesisInput(SPEAKING_EXAMINER_VOICE, IELTS_ACCENT, p2Ssml);

    accentCounts[IELTS_ACCENT] = (accentCounts[IELTS_ACCENT] ?? 0) + 1;
    voiceCounts[SPEAKING_EXAMINER_VOICE] = (voiceCounts[SPEAKING_EXAMINER_VOICE] ?? 0) + 1;

    const p2Exists = fs.existsSync(p2OutPath) && fs.statSync(p2OutPath).size > 0;
    if (
      !opts.force &&
      manifest.entries[p2Key] === p2PublicUrl &&
      ttsCache[p2Key] === p2Hash &&
      p2Exists
    ) {
      skipped += 1;
    } else {
      tasks.push({
        label: p2Key,
        audioKey: p2Key,
        filename: p2Filename,
        outPath: p2OutPath,
        publicUrl: p2PublicUrl,
        ssml: p2Ssml,
        hash: p2Hash,
        chars: p2Plain.length,
        voice: SPEAKING_EXAMINER_VOICE,
        accent: IELTS_ACCENT,
        manifest,
        manifestPath: SPEAKING_MANIFEST_PATH,
        entryFormat: 'string'
      });
    }

    for (const q of card.part3 ?? []) {
      part3Count += 1;
      const p3Key = `speaking:p3:${q.id}`;
      const p3Filename = `p3-${sanitizeFilenameSegment(q.id)}.mp3`;
      const p3OutPath = path.join(SPEAKING_OUT_DIR, p3Filename);
      const p3PublicUrl = `/audio/speaking/${p3Filename}`;
      const p3Ssml = buildPlainSsml(q.questionEn);
      const p3Hash = hashSynthesisInput(SPEAKING_EXAMINER_VOICE, IELTS_ACCENT, p3Ssml);

      accentCounts[IELTS_ACCENT] = (accentCounts[IELTS_ACCENT] ?? 0) + 1;
      voiceCounts[SPEAKING_EXAMINER_VOICE] = (voiceCounts[SPEAKING_EXAMINER_VOICE] ?? 0) + 1;

      const p3Exists = fs.existsSync(p3OutPath) && fs.statSync(p3OutPath).size > 0;
      if (
        !opts.force &&
        manifest.entries[p3Key] === p3PublicUrl &&
        ttsCache[p3Key] === p3Hash &&
        p3Exists
      ) {
        skipped += 1;
      } else {
        tasks.push({
          label: p3Key,
          audioKey: p3Key,
          filename: p3Filename,
          outPath: p3OutPath,
          publicUrl: p3PublicUrl,
          ssml: p3Ssml,
          hash: p3Hash,
          chars: String(q.questionEn ?? '').length,
          voice: SPEAKING_EXAMINER_VOICE,
          accent: IELTS_ACCENT,
          manifest,
          manifestPath: SPEAKING_MANIFEST_PATH,
          entryFormat: 'string'
        });
      }
    }
  }

  return {
    title: 'Google Cloud Neural2 TTS Generator (Speaking Part 2 & 3)',
    metaLines: [
      `Cue cards: ${part2Count}, Part 3 questions: ${part3Count} (total prompts: ${part2Count + part3Count})`
    ],
    tasks,
    skipped,
    accentCounts,
    voiceCounts,
    diskDirs: [SPEAKING_OUT_DIR],
    usesTtsCache: true,
    ttsCache,
    manifestsToFlush: new Map([[SPEAKING_MANIFEST_PATH, manifest]])
  };
}

function measureDirMp3Bytes(dir) {
  let bytes = 0;
  let files = 0;
  if (!fs.existsSync(dir)) return { bytes, files };
  for (const file of fs.readdirSync(dir)) {
    if (file.endsWith('.mp3')) {
      bytes += fs.statSync(path.join(dir, file)).size;
      files += 1;
    }
  }
  return { bytes, files };
}

async function main() {
  loadEnvFile(path.join(ROOT_DIR, '.env.local'));
  loadEnvFile(path.join(ROOT_DIR, '.env'));

  const opts = parseArgs(process.argv.slice(2));
  if (!SUPPORTED_SCOPES.has(opts.scope)) {
    console.error(
      `Unsupported scope "${opts.scope}". Supported: ${Array.from(SUPPORTED_SCOPES).join(', ')}`
    );
    process.exit(1);
  }

  const plan =
    opts.scope === 'listening'
      ? buildListeningPlan(opts)
      : opts.scope === 'speaking'
        ? buildSpeakingPlan(opts)
        : buildIeltsPlan(opts);

  const selectedTasks = plan.tasks.slice(0, opts.limit);
  const totalChars = selectedTasks.reduce((sum, t) => sum + t.chars, 0);
  const pacingDelayMs = opts.scope === 'listening' ? 150 : 120;

  console.log(`=== ${plan.title} ===`);
  for (const line of plan.metaLines) {
    console.log(line);
  }
  console.log(`Items skipped (up-to-date): ${plan.skipped}`);
  console.log(
    `Items to generate: ${selectedTasks.length}${opts.limit < plan.tasks.length ? ` (limited from ${plan.tasks.length})` : ''}`
  );
  console.log(`Characters to synthesize: ${totalChars.toLocaleString('en-US')}`);
  console.log(`Concurrency: ${opts.concurrency}, Pacing: ${pacingDelayMs}ms`);
  console.log('Accent distribution:', plan.accentCounts);
  console.log('Voice distribution:', plan.voiceCounts);

  if (opts.dryRun) {
    console.log('\n[dry-run] No API calls made.');
    return;
  }

  const apiKey = (process.env.GOOGLE_CLOUD_TTS_API_KEY ?? '').trim();
  if (!apiKey) {
    console.error('\nMissing GOOGLE_CLOUD_TTS_API_KEY.');
    console.error('Set GOOGLE_CLOUD_TTS_API_KEY in .env.local or your shell, then re-run.');
    process.exit(1);
  }

  for (const dir of plan.diskDirs) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const manifestsToFlush =
    plan.manifestsToFlush ?? new Map([[LISTENING_MANIFEST_PATH, selectedTasks[0]?.manifest]]);

  let dirtyCount = 0;
  const flushState = () => {
    for (const [mPath, mObj] of manifestsToFlush.entries()) {
      if (mPath && mObj) {
        writeManifest(mPath, mObj);
      }
    }
    if (plan.usesTtsCache && plan.ttsCache) {
      writeTtsCache(plan.ttsCache);
    }
    dirtyCount = 0;
  };

  let shuttingDown = false;
  const handleSignal = (sig) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.warn(`\nReceived ${sig}, flushing progress to disk...`);
    flushState();
    process.exit(130);
  };
  process.once('SIGINT', handleSignal);
  process.once('SIGTERM', handleSignal);

  let cursor = 0;
  let generated = 0;
  let failed = 0;
  let charsSent = 0;

  const logEvery = selectedTasks.length > 200 ? 25 : 1;

  async function worker() {
    while (!shuttingDown) {
      const idx = cursor++;
      if (idx >= selectedTasks.length) return;
      const task = selectedTasks[idx];

      try {
        const audioBuf = await synthesizeGoogleSpeech(task.ssml, task.voice, task.accent, apiKey);
        fs.writeFileSync(task.outPath, audioBuf);

        if (task.entryFormat === 'object') {
          task.manifest.entries[task.audioKey] = {
            url: task.publicUrl,
            voice: task.voice,
            accent: task.accent,
            hash: task.hash
          };
        } else {
          task.manifest.entries[task.audioKey] = task.publicUrl;
          if (plan.usesTtsCache && plan.ttsCache) {
            plan.ttsCache[task.audioKey] = task.hash;
          }
        }

        generated += 1;
        charsSent += task.chars;
        dirtyCount += 1;

        const done = generated + failed;
        if (done === selectedTasks.length || done % logEvery === 0) {
          console.log(
            `[${done}/${selectedTasks.length}] OK ${task.label} -> ${task.filename} (${Math.round(audioBuf.length / 1024)} KB, ${task.voice})`
          );
        }

        if (dirtyCount >= FLUSH_INTERVAL) {
          flushState();
        }
      } catch (err) {
        failed += 1;
        console.error(
          `[${generated + failed}/${selectedTasks.length}] FAIL ${task.label}: ${err instanceof Error ? err.message : String(err)}`
        );
      }

      if (pacingDelayMs > 0 && cursor < selectedTasks.length && !shuttingDown) {
        await sleep(pacingDelayMs);
      }
    }
  }

  const workerCount = Math.min(opts.concurrency, Math.max(1, selectedTasks.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  process.removeListener('SIGINT', handleSignal);
  process.removeListener('SIGTERM', handleSignal);

  if (dirtyCount > 0 || generated > 0) {
    flushState();
  }

  let totalBytes = 0;
  let totalFiles = 0;
  for (const dir of plan.diskDirs) {
    const stat = measureDirMp3Bytes(dir);
    totalBytes += stat.bytes;
    totalFiles += stat.files;
  }

  console.log('\n=== Summary ===');
  console.log(`Generated: ${generated}`);
  console.log(`Skipped: ${plan.skipped}`);
  console.log(`Failed: ${failed}`);
  console.log(`Chars sent: ${charsSent.toLocaleString('en-US')}`);
  console.log(`MP3 files in scope dirs: ${totalFiles}`);
  console.log(`Total disk size (scope mp3): ${(totalBytes / (1024 * 1024)).toFixed(2)} MB`);

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
