import type { AccentPreference } from '../types/vocab';

export type CanonicalPos = 'noun' | 'verb' | 'adjective' | 'adverb' | 'other';
export type DetectedAccent = 'us' | 'uk' | 'neutral';

export interface DictionaryPhonetic {
  text?: string;
  audio?: string;
  sourceUrl?: string;
}

export interface DictionaryMeaning {
  partOfSpeech?: string;
}

export interface DictionaryEntry {
  word?: string;
  phonetic?: string;
  phonetics?: DictionaryPhonetic[];
  meanings?: DictionaryMeaning[];
}

export interface PronunciationQuery {
  word: string;
  accent: AccentPreference;
  pos?: string;
  ipa?: string;
}

export interface PronunciationSelection {
  audioUrl: string | null;
  matchedAccent?: DetectedAccent;
  matchedPos?: CanonicalPos;
  reason: 'matched' | 'no_audio' | 'pos_conflict';
}

interface HomographPosRule {
  /** Expected IPA pattern for this POS (checked against normalized phonetic.text) */
  ipaPattern?: RegExp;
  /** Expected stress position: 'initial' (/ˈ.../) vs 'non_initial' (/...ˈ.../) */
  stress?: 'initial' | 'non_initial';
  /** Safe Web Speech API respelling ONLY when isolated OS TTS reliably mispronounces this POS */
  speechHint?: string;
}

type HomographRuleMap = Partial<Record<CanonicalPos, HomographPosRule>>;

const INITIAL_STRESS_NOUN_VERB: HomographRuleMap = {
  noun: { stress: 'initial' },
  adjective: { stress: 'initial' },
  verb: { stress: 'non_initial' }
};

/**
 * Curated rules for ~38 common English heteronyms (including the 36 found in Oxford 3000 & IELTS 4-6).
 * Used to select the right dictionary audio track by POS and avoid playing a conflicting POS track.
 */
export const HOMOGRAPH_POS_RULES: Record<string, HomographRuleMap> = {
  // Classic stress-shift noun/adj (1st syllable) vs verb (2nd syllable)
  record: INITIAL_STRESS_NOUN_VERB,
  present: INITIAL_STRESS_NOUN_VERB,
  object: INITIAL_STRESS_NOUN_VERB,
  increase: INITIAL_STRESS_NOUN_VERB,
  decrease: INITIAL_STRESS_NOUN_VERB,
  produce: INITIAL_STRESS_NOUN_VERB,
  project: INITIAL_STRESS_NOUN_VERB,
  protest: INITIAL_STRESS_NOUN_VERB,
  permit: INITIAL_STRESS_NOUN_VERB,
  progress: INITIAL_STRESS_NOUN_VERB,
  conflict: INITIAL_STRESS_NOUN_VERB,
  contrast: INITIAL_STRESS_NOUN_VERB,
  conduct: INITIAL_STRESS_NOUN_VERB,
  contract: INITIAL_STRESS_NOUN_VERB,
  export: INITIAL_STRESS_NOUN_VERB,
  import: INITIAL_STRESS_NOUN_VERB,
  insult: INITIAL_STRESS_NOUN_VERB,
  research: INITIAL_STRESS_NOUN_VERB,
  subject: INITIAL_STRESS_NOUN_VERB,
  suspect: INITIAL_STRESS_NOUN_VERB,
  transport: INITIAL_STRESS_NOUN_VERB,
  address: INITIAL_STRESS_NOUN_VERB,
  desert: INITIAL_STRESS_NOUN_VERB,
  refuse: INITIAL_STRESS_NOUN_VERB,
  rebel: INITIAL_STRESS_NOUN_VERB,
  survey: INITIAL_STRESS_NOUN_VERB,
  transfer: INITIAL_STRESS_NOUN_VERB,
  update: INITIAL_STRESS_NOUN_VERB,
  upgrade: INITIAL_STRESS_NOUN_VERB,
  attribute: INITIAL_STRESS_NOUN_VERB,
  // Special stress-shift: content (noun = 1st syllable, adj = 2nd syllable)
  content: {
    noun: { stress: 'initial' },
    adjective: { stress: 'non_initial' },
    verb: { stress: 'non_initial' }
  },
  // Vowel / consonant-shift heteronyms
  lead: {
    verb: { ipaPattern: /iː|i:/i },
    noun: { ipaPattern: /ɛ|e(?!ɪ)/i, speechHint: 'led' }
  },
  live: {
    verb: { ipaPattern: /ɪ/i },
    adjective: { ipaPattern: /aɪ/i },
    adverb: { ipaPattern: /aɪ/i }
  },
  minute: {
    noun: { stress: 'initial', ipaPattern: /ˈmɪn/i },
    adjective: { stress: 'non_initial', ipaPattern: /maɪˈn/i }
  },
  close: {
    verb: { ipaPattern: /z/i, speechHint: 'cloze' },
    adjective: { ipaPattern: /s/i },
    adverb: { ipaPattern: /s/i }
  },
  use: {
    verb: { ipaPattern: /z/i },
    noun: { ipaPattern: /s/i }
  },
  read: {
    verb: { ipaPattern: /iː|i:/i },
    adjective: { ipaPattern: /ɛ|e/i, speechHint: 'red' }
  },
  tear: {
    noun: { ipaPattern: /ɪə|ɪr|iə/i, speechHint: 'teer' },
    verb: { ipaPattern: /eə|ɛr|ɛə/i, speechHint: 'tare' }
  },
  wind: {
    noun: { ipaPattern: /ɪ/i },
    verb: { ipaPattern: /aɪ/i, speechHint: 'wined' }
  },
  bow: {
    verb: { ipaPattern: /aʊ/i, speechHint: 'bough' },
    noun: { ipaPattern: /əʊ|oʊ/i, speechHint: 'boe' }
  }
};

export function normalizePosCategory(pos?: string): CanonicalPos {
  const raw = (pos ?? '').trim().toLowerCase();
  if (!raw) return 'other';
  if (raw === 'n' || raw === 'noun' || raw.startsWith('noun')) return 'noun';
  if (raw === 'v' || raw === 'verb' || raw.startsWith('verb') || raw === 'phrasal verb') {
    return 'verb';
  }
  if (raw === 'adj' || raw === 'adjective' || raw.startsWith('adj')) return 'adjective';
  if (raw === 'adv' || raw === 'adverb' || raw.startsWith('adv')) return 'adverb';
  return 'other';
}

/**
 * Only single English words (including hyphenated/apostrophe words like `eco-friendly`)
 * should be queried against the online dictionary API. Multi-word phrases and full
 * example sentences go straight to Web Speech API to avoid wasted 404 requests.
 */
export function isDictionaryLookupEligible(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  return /^[a-z][a-z'-]{0,40}$/i.test(trimmed);
}

export function normalizeAudioUrl(raw?: string): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) return trimmed;
  return null;
}

export function detectAudioAccent(url: string): DetectedAccent {
  const lower = url.toLowerCase();
  if (/(?:^|[-_/])us(?:[-_/.]|$)|en-us/.test(lower)) return 'us';
  if (/(?:^|[-_/])(?:uk|gb)(?:[-_/.]|$)|en-gb/.test(lower)) return 'uk';
  return 'neutral';
}

function stripIpaDelimiters(ipa: string): string {
  return ipa.trim().replace(/^[/[]+/, '').replace(/[/\]]+$/, '').trim();
}

function detectIpaStress(ipa: string): 'initial' | 'non_initial' | null {
  const clean = stripIpaDelimiters(ipa);
  if (!clean) return null;
  const stressIdx = clean.indexOf('ˈ');
  if (stressIdx === -1) return null;
  // Primary stress at the very start (or right after a leading dot/space) = 1st syllable
  return stressIdx <= 1 ? 'initial' : 'non_initial';
}

function matchesHomographRule(ipa: string, rule: HomographPosRule): boolean | null {
  const clean = stripIpaDelimiters(ipa);
  if (!clean) return null;
  if (rule.ipaPattern) {
    return rule.ipaPattern.test(clean);
  }
  if (rule.stress) {
    const detected = detectIpaStress(clean);
    if (!detected) return null;
    return detected === rule.stress;
  }
  return null;
}

function detectUrlPosHint(url: string): CanonicalPos | null {
  const lower = url.toLowerCase();
  if (/(?:^|[-_/])noun(?:[-_/.]|$)/.test(lower)) return 'noun';
  if (/(?:^|[-_/])verb(?:[-_/.]|$)/.test(lower)) return 'verb';
  if (/(?:^|[-_/])adj(?:ective)?(?:[-_/.]|$)/.test(lower)) return 'adjective';
  if (/(?:^|[-_/])adv(?:erb)?(?:[-_/.]|$)/.test(lower)) return 'adverb';
  return null;
}

function normalizeIpaForCompare(ipa: string): string {
  return stripIpaDelimiters(ipa)
    .toLowerCase()
    .replace(/ɹ/g, 'r')
    .replace(/ɡ/g, 'g')
    .replace(/[ː:]/g, '')
    .replace(/\s+/g, '');
}

/**
 * Pick the best natural pronunciation audio URL from Free Dictionary API entries,
 * scoring by accent preference, entry partOfSpeech, homograph IPA/stress rules, and card IPA.
 */
export function selectBestPronunciation(
  entries: DictionaryEntry[],
  query: PronunciationQuery
): PronunciationSelection {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { audioUrl: null, reason: 'no_audio' };
  }

  const targetAccent: DetectedAccent = query.accent === 'en-GB' ? 'uk' : 'us';
  const targetPos = normalizePosCategory(query.pos);
  const wordKey = query.word.trim().toLowerCase();
  const homographRules = HOMOGRAPH_POS_RULES[wordKey];
  const targetRule = homographRules && targetPos !== 'other' ? homographRules[targetPos] : undefined;
  const conflictingRules =
    homographRules && targetPos !== 'other'
      ? (Object.entries(homographRules)
          .filter(([pos]) => pos !== targetPos)
          .map(([, rule]) => rule)
          .filter(Boolean) as HomographPosRule[])
      : [];
  const normCardIpa = query.ipa ? normalizeIpaForCompare(query.ipa) : '';

  interface ScoredCandidate {
    audioUrl: string;
    accent: DetectedAccent;
    score: number;
    posConflict: boolean;
  }

  const candidates: ScoredCandidate[] = [];
  const seenUrls = new Set<string>();

  for (const entry of entries) {
    const entryPosSet = new Set<CanonicalPos>(
      (entry.meanings ?? [])
        .map((m) => normalizePosCategory(m.partOfSpeech))
        .filter((p) => p !== 'other')
    );

    const phonetics = entry.phonetics ?? [];
    for (const ph of phonetics) {
      const audioUrl = normalizeAudioUrl(ph.audio);
      if (!audioUrl) continue;

      const dedupeKey = `${audioUrl}|${ph.text ?? ''}|${Array.from(entryPosSet).join(',')}`;
      if (seenUrls.has(dedupeKey)) continue;
      seenUrls.add(dedupeKey);

      const accent = detectAudioAccent(audioUrl);
      let score = 0;
      let posConflict = false;

      // 1. Accent score
      if (accent === targetAccent) {
        score += 40;
      } else if (accent === 'neutral') {
        score += 15;
      }

      // 2. Entry-level POS score
      if (targetPos !== 'other' && entryPosSet.size > 0) {
        if (entryPosSet.has(targetPos) && entryPosSet.size === 1) {
          score += 35;
        } else if (entryPosSet.has(targetPos)) {
          score += 15;
        } else {
          score -= 25;
          if (homographRules) {
            posConflict = true;
          }
        }
      }

      // 3. URL POS hint
      const urlPos = detectUrlPosHint(audioUrl);
      if (urlPos && targetPos !== 'other') {
        if (urlPos === targetPos) {
          score += 30;
        } else {
          score -= 30;
          if (homographRules) {
            posConflict = true;
          }
        }
      }

      // 4. Homograph IPA / stress check
      const phText = ph.text ?? entry.phonetic ?? '';
      if (targetRule && phText) {
        const matched = matchesHomographRule(phText, targetRule);
        if (matched === true) {
          score += 50;
          posConflict = false;
        } else if (matched === false) {
          const matchesConflict = conflictingRules.some(
            (cr) => matchesHomographRule(phText, cr) === true
          );
          if (matchesConflict) {
            score -= 60;
            posConflict = true;
          }
        }
      }

      // 5. Card IPA similarity (non-homograph tie-breaker)
      if (normCardIpa && phText && !homographRules) {
        const normPh = normalizeIpaForCompare(phText);
        if (normPh && (normPh === normCardIpa || normPh.includes(normCardIpa) || normCardIpa.includes(normPh))) {
          score += 10;
        }
      }

      candidates.push({ audioUrl, accent, score, posConflict });
    }
  }

  if (candidates.length === 0) {
    return { audioUrl: null, reason: 'no_audio' };
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];

  if (best.posConflict) {
    return { audioUrl: null, reason: 'pos_conflict' };
  }

  return {
    audioUrl: best.audioUrl,
    matchedAccent: best.accent,
    matchedPos: targetPos,
    reason: 'matched'
  };
}

/**
 * Conservative Web Speech API text resolver:
 * Only applies safe single-word homophone hints for unambiguous heteronyms
 * (e.g. `lead` as metal noun /led/, `tear` as verb /tare/, `wind` as verb /wined/)
 * when the card's POS/IPA clearly indicates the non-default reading.
 */
export function resolveWebSpeechText(text: string, pos?: string, ipa?: string): string {
  const trimmed = text.trim();
  if (!isDictionaryLookupEligible(trimmed)) return text;

  const wordKey = trimmed.toLowerCase();
  const rules = HOMOGRAPH_POS_RULES[wordKey];
  if (!rules) return text;

  const posCat = normalizePosCategory(pos);
  if (posCat === 'other') return text;

  const rule = rules[posCat];
  if (!rule?.speechHint) return text;

  // Extra safety for `lead` (noun can be /liːd/ "take the lead" OR /led/ "metal"):
  // only hint "led" if IPA does not explicitly show /iː/
  if (wordKey === 'lead' && posCat === 'noun' && ipa && /iː|i:/i.test(ipa)) {
    return text;
  }

  return rule.speechHint;
}
