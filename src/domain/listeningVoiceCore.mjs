const GB_FEMALE_1 = {
  voice: 'en-GB-Neural2-A',
  accent: 'en-GB',
  accentLabel: 'UK',
  flag: '🇬🇧',
  gender: 'female'
};

const GB_MALE_1 = {
  voice: 'en-GB-Neural2-B',
  accent: 'en-GB',
  accentLabel: 'UK',
  flag: '🇬🇧',
  gender: 'male'
};

const GB_FEMALE_2 = {
  voice: 'en-GB-Neural2-F',
  accent: 'en-GB',
  accentLabel: 'UK',
  flag: '🇬🇧',
  gender: 'female'
};

const AU_FEMALE_1 = {
  voice: 'en-AU-Neural2-A',
  accent: 'en-AU',
  accentLabel: 'AU',
  flag: '🇦🇺',
  gender: 'female'
};

const AU_MALE_1 = {
  voice: 'en-AU-Neural2-B',
  accent: 'en-AU',
  accentLabel: 'AU',
  flag: '🇦🇺',
  gender: 'male'
};

const US_FEMALE_1 = {
  voice: 'en-US-Neural2-F',
  accent: 'en-US',
  accentLabel: 'US',
  flag: '🇺🇸',
  gender: 'female'
};

const US_MALE_1 = {
  voice: 'en-US-Neural2-D',
  accent: 'en-US',
  accentLabel: 'US',
  flag: '🇺🇸',
  gender: 'male'
};

// Every Part 3 dialogue pair uses opposite genders (Male–Female) for clear IELTS turn separation.
export const PART3_PAIRS = [
  [GB_FEMALE_1, AU_MALE_1],
  [GB_MALE_1, GB_FEMALE_2],
  [AU_FEMALE_1, GB_MALE_1],
  [GB_FEMALE_2, US_MALE_1],
  [US_FEMALE_1, GB_MALE_1],
  [AU_MALE_1, AU_FEMALE_1]
];

export const PART4_LECTURERS = [
  GB_MALE_1,
  GB_FEMALE_1,
  AU_FEMALE_1,
  GB_FEMALE_2,
  AU_MALE_1,
  US_MALE_1
];

export const COMMONWEALTH_LEXICON_RE =
  /(?<![a-zA-Z])(?:programme|programmes|metres|metre|centre|centres|colour|colours|colour-coded|analyse|analysing|labour|organise|organiser|licences|licence|pavements|pavement|motorways|motorway|pounds|café|prioritise|adverts|timetable|flat|flats)(?![a-zA-Z])/i;

const MALE_NAMES = new Set([
  'liam',
  'ben',
  'sam',
  'tom',
  'jack',
  'david',
  'daniel',
  'james',
  'lucas',
  'noah',
  'oliver'
]);

const FEMALE_NAMES = new Set([
  'maya',
  'nadia',
  'ava',
  'emma',
  'sophie',
  'claire',
  'sarah',
  'anna',
  'chloe',
  'grace',
  'hannah',
  'lucy'
]);

const CLAUSE_BOUNDARY_RE = /[.!?,;:]$/;

export function hashItemId(itemId) {
  let hash = 2166136261;
  for (let i = 0; i < itemId.length; i++) {
    hash ^= itemId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function inferSpeakerGender(speakerLabel) {
  if (!speakerLabel) return null;
  const firstWord = String(speakerLabel)
    .trim()
    .split(/\s+/)[0]
    ?.toLowerCase()
    .replace(/[^a-z]/g, '');
  if (!firstWord) return null;
  if (MALE_NAMES.has(firstWord)) return 'male';
  if (FEMALE_NAMES.has(firstWord)) return 'female';
  return null;
}

export function buildListeningTurnAudioKey(itemId, turnIndex) {
  return `listening:${itemId}:${turnIndex}`;
}

export function buildListeningAudioFilename(itemId, turnIndex) {
  const slug = String(itemId)
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return `${slug}-t${turnIndex}.mp3`;
}

function resolvePart3Pair(itemId, itemText) {
  const h = hashItemId(itemId);
  let [p0, p1] = PART3_PAIRS[h % PART3_PAIRS.length];
  if (itemText && COMMONWEALTH_LEXICON_RE.test(itemText)) {
    if (p0.accent === 'en-US') {
      p0 =
        p0.gender === 'male'
          ? p1.voice === AU_MALE_1.voice
            ? GB_MALE_1
            : AU_MALE_1
          : p1.voice === AU_FEMALE_1.voice
            ? GB_FEMALE_1
            : AU_FEMALE_1;
    }
    if (p1.accent === 'en-US') {
      p1 =
        p1.gender === 'male'
          ? p0.voice === AU_MALE_1.voice
            ? GB_MALE_1
            : AU_MALE_1
          : p0.voice === AU_FEMALE_1.voice
            ? GB_FEMALE_1
            : AU_FEMALE_1;
    }
  }
  return [p0, p1];
}

function resolvePart4Profile(itemId, itemText) {
  const h = hashItemId(itemId);
  const base = PART4_LECTURERS[h % PART4_LECTURERS.length];
  if (itemText && COMMONWEALTH_LEXICON_RE.test(itemText) && base.accent === 'en-US') {
    if (base.gender === 'male') {
      return h % 2 === 0 ? GB_MALE_1 : AU_MALE_1;
    }
    return GB_FEMALE_1;
  }
  return base;
}

export function resolveListeningTurnVoiceProfile(itemId, speaker, part, options = {}) {
  const itemText = options?.itemText ?? '';
  if (part === 'part3') {
    const [p0, p1] = resolvePart3Pair(itemId, itemText);
    const explicitGender = inferSpeakerGender(options?.speakerLabel);
    if (explicitGender) {
      return p0.gender === explicitGender ? p0 : p1;
    }
    return speaker === 'A' ? p0 : p1;
  }
  return resolvePart4Profile(itemId, itemText);
}

export function resolveListeningItemVoiceProfiles(item) {
  const turns = Array.isArray(item?.turns) ? item.turns : [];
  const itemText = turns.map((t) => t?.text ?? '').join(' ');

  if (item?.part === 'part4') {
    const profile = resolvePart4Profile(item.id, itemText);
    return turns.map(() => profile);
  }

  let [voiceA, voiceB] = resolvePart3Pair(item.id, itemText);
  let genderA = null;
  let genderB = null;
  for (const turn of turns) {
    const g = inferSpeakerGender(turn?.speakerLabel);
    if (!g) continue;
    if (turn.speaker === 'A' && !genderA) genderA = g;
    if (turn.speaker === 'B' && !genderB) genderB = g;
  }

  if (genderA && voiceA.gender !== genderA) {
    [voiceA, voiceB] = [voiceB, voiceA];
  } else if (genderB && voiceB.gender !== genderB) {
    [voiceA, voiceB] = [voiceB, voiceA];
  }

  return turns.map((t) => (t.speaker === 'A' ? voiceA : voiceB));
}

export function escapeXml(input) {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildGoogleSsml(text, pivotPhrase) {
  const cleanText = text ?? '';
  const cleanPivot = (pivotPhrase ?? '').trim();

  let body;
  if (cleanPivot) {
    const idx = cleanText.toLowerCase().indexOf(cleanPivot.toLowerCase());
    if (idx > 0) {
      const before = cleanText.slice(0, idx);
      const trimmedBefore = before.trimEnd();
      if (CLAUSE_BOUNDARY_RE.test(trimmedBefore)) {
        const rest = cleanText.slice(idx);
        body = `${escapeXml(before)}<break time="180ms"/>${escapeXml(rest)}`;
      } else {
        body = escapeXml(cleanText);
      }
    } else {
      body = escapeXml(cleanText);
    }
  } else {
    body = escapeXml(cleanText);
  }

  return `<speak>${body}</speak>`;
}
