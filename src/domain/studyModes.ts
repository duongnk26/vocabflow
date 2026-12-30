import { inferCardState } from './sm2';
import type {
  ConcreteStudyMode,
  EffectiveCard,
  Rating,
  SpellingTolerance,
  StudyMode
} from '../types/vocab';

export const DEFAULT_STUDY_MODE: StudyMode = 'mixed_smart';
export const DEFAULT_SPELLING_TOLERANCE: SpellingTolerance = 'us_uk';
export const SMART_HIGH_INTERVAL_DAYS = 14;
export const FAST_RECALL_THRESHOLD_MS = 5000;

export const CONCRETE_MODE_META: Record<
  ConcreteStudyMode,
  { icon: string; shortLabel: string; promptTitle: string }
> = {
  flashcard: {
    icon: '🃏',
    shortLabel: 'Flashcard',
    promptTitle: 'Nhận diện từ vựng'
  },
  dictation: {
    icon: '🎧',
    shortLabel: 'Nghe & Gõ',
    promptTitle: 'Nghe phát âm & gõ chính tả'
  },
  cloze: {
    icon: '✏️',
    shortLabel: 'Điền từ',
    promptTitle: 'Điền từ còn thiếu vào câu'
  },
  vi_to_en: {
    icon: '🇻🇳→🇬🇧',
    shortLabel: 'Nhớ từ',
    promptTitle: 'Nhớ & gõ từ tiếng Anh'
  }
};

export interface ClozeResult {
  before: string;
  after: string;
  matchedText: string;
  maskedSentence: string;
  wordCount: number;
}

export interface ResolvedStudyMode {
  mode: ConcreteStudyMode;
  cloze: ClozeResult | null;
}

export interface SpellingDiffChar {
  char: string;
  status: 'correct' | 'wrong' | 'missing' | 'extra';
}

export interface SpellingEvaluation {
  isEmpty: boolean;
  isExact: boolean;
  isVariantMatch: boolean;
  isCorrect: boolean;
  editDistance: number;
  matchedTarget: string;
  userDiff: SpellingDiffChar[];
  expectedDiff: SpellingDiffChar[];
  suggestedRating: Rating;
  statusTone: 'exact' | 'variant' | 'close' | 'wrong';
  feedbackLabel: string;
}

/**
 * Curated bidirectional US <-> UK spelling pairs common in IELTS & Oxford 3000.
 * Intentionally excludes homograph/semantic collisions like story/storey.
 */
const US_UK_BASE_PAIRS: ReadonlyArray<[string, string]> = [
  ['color', 'colour'],
  ['colorful', 'colourful'],
  ['colorless', 'colourless'],
  ['behavior', 'behaviour'],
  ['behavioral', 'behavioural'],
  ['favor', 'favour'],
  ['favorable', 'favourable'],
  ['favorite', 'favourite'],
  ['flavor', 'flavour'],
  ['honor', 'honour'],
  ['honorable', 'honourable'],
  ['humor', 'humour'],
  ['humorous', 'humourous'],
  ['labor', 'labour'],
  ['neighbor', 'neighbour'],
  ['neighborhood', 'neighbourhood'],
  ['rumor', 'rumour'],
  ['vigor', 'vigour'],
  ['vigorous', 'vigourous'],
  ['odor', 'odour'],
  ['harbor', 'harbour'],
  ['armor', 'armour'],
  ['endeavor', 'endeavour'],
  ['savior', 'saviour'],
  ['splendor', 'splendour'],
  ['vapor', 'vapour'],
  ['parlor', 'parlour'],
  ['center', 'centre'],
  ['centered', 'centred'],
  ['fiber', 'fibre'],
  ['liter', 'litre'],
  ['meter', 'metre'],
  ['kilometer', 'kilometre'],
  ['centimeter', 'centimetre'],
  ['millimeter', 'millimetre'],
  ['theater', 'theatre'],
  ['caliber', 'calibre'],
  ['somber', 'sombre'],
  ['specter', 'spectre'],
  ['luster', 'lustre'],
  ['meager', 'meagre'],
  ['organize', 'organise'],
  ['organized', 'organised'],
  ['organizing', 'organising'],
  ['organization', 'organisation'],
  ['analyze', 'analyse'],
  ['analyzed', 'analysed'],
  ['analyzing', 'analysing'],
  ['paralyze', 'paralyse'],
  ['catalyze', 'catalyse'],
  ['realize', 'realise'],
  ['recognize', 'recognise'],
  ['apologize', 'apologise'],
  ['criticize', 'criticise'],
  ['emphasize', 'emphasise'],
  ['prioritize', 'prioritise'],
  ['minimize', 'minimise'],
  ['maximize', 'maximise'],
  ['summarize', 'summarise'],
  ['specialize', 'specialise'],
  ['modernize', 'modernise'],
  ['urbanize', 'urbanise'],
  ['urbanization', 'urbanisation'],
  ['civilization', 'civilisation'],
  ['globalization', 'globalisation'],
  ['industrialization', 'industrialisation'],
  ['memorize', 'memorise'],
  ['utilize', 'utilise'],
  ['visualize', 'visualise'],
  ['stabilize', 'stabilise'],
  ['characterize', 'characterise'],
  ['symbolize', 'symbolise'],
  ['authorize', 'authorise'],
  ['customizable', 'customisable'],
  ['defense', 'defence'],
  ['offense', 'offence'],
  ['pretense', 'pretence'],
  ['license', 'licence'],
  ['practice', 'practise'],
  ['traveler', 'traveller'],
  ['travelers', 'travellers'],
  ['traveling', 'travelling'],
  ['traveled', 'travelled'],
  ['canceled', 'cancelled'],
  ['canceling', 'cancelling'],
  ['counselor', 'counsellor'],
  ['counseling', 'counselling'],
  ['counseled', 'counselled'],
  ['modeling', 'modelling'],
  ['modeled', 'modelled'],
  ['labeled', 'labelled'],
  ['labeling', 'labelling'],
  ['fueled', 'fuelled'],
  ['fueling', 'fuelling'],
  ['signaled', 'signalled'],
  ['signaling', 'signalling'],
  ['equaled', 'equalled'],
  ['marveled', 'marvelled'],
  ['quarreled', 'quarrelled'],
  ['program', 'programme'],
  ['programs', 'programmes'],
  ['catalog', 'catalogue'],
  ['dialog', 'dialogue'],
  ['monolog', 'monologue'],
  ['prolog', 'prologue'],
  ['analog', 'analogue'],
  ['gray', 'grey'],
  ['check', 'cheque'],
  ['tire', 'tyre'],
  ['aging', 'ageing'],
  ['judgment', 'judgement'],
  ['acknowledgment', 'acknowledgement'],
  ['fulfill', 'fulfil'],
  ['fulfillment', 'fulfilment'],
  ['enroll', 'enrol'],
  ['enrollment', 'enrolment'],
  ['skillful', 'skilful'],
  ['willful', 'wilful'],
  ['jewelry', 'jewellery'],
  ['mold', 'mould'],
  ['smolder', 'smoulder'],
  ['molt', 'moult'],
  ['plow', 'plough'],
  ['sulfur', 'sulphur'],
  ['aluminum', 'aluminium'],
  ['pediatric', 'paediatric'],
  ['orthopedic', 'orthopaedic'],
  ['encyclopedia', 'encyclopaedia'],
  ['aesthetic', 'esthetic'],
  ['anesthetic', 'anaesthetic'],
  ['archeology', 'archaeology'],
  ['archeological', 'archaeological'],
  ['medieval', 'mediaeval'],
  ['artifact', 'artefact'],
  ['skeptic', 'sceptic'],
  ['skeptical', 'sceptical'],
  ['skepticism', 'scepticism'],
  ['livable', 'liveable'],
  ['lovable', 'loveable'],
  ['sizable', 'sizeable'],
  ['maneuver', 'manoeuvre'],
  ['cozy', 'cosy'],
  ['pajamas', 'pyjamas'],
  ['curb', 'kerb'],
  ['draft', 'draught'],
  ['inquiry', 'enquiry'],
  ['inquiries', 'enquiries'],
  ['mustache', 'moustache'],
  ['math', 'maths'],
  ['airplane', 'aeroplane'],
  ['mom', 'mum']
];

const US_UK_VARIANT_MAP = new Map<string, Set<string>>();

function addVariantPair(a: string, b: string): void {
  const la = a.toLowerCase();
  const lb = b.toLowerCase();
  if (la === lb) return;
  let setA = US_UK_VARIANT_MAP.get(la);
  if (!setA) {
    setA = new Set<string>();
    US_UK_VARIANT_MAP.set(la, setA);
  }
  setA.add(lb);

  let setB = US_UK_VARIANT_MAP.get(lb);
  if (!setB) {
    setB = new Set<string>();
    US_UK_VARIANT_MAP.set(lb, setB);
  }
  setB.add(la);
}

for (const [us, uk] of US_UK_BASE_PAIRS) {
  addVariantPair(us, uk);
  // Expand common inflections safely when base doesn't already end in -ed/-ing/-s
  if (!/(?:s|ed|ing|ly|ion|ment|al|ful|less|able|ous)$/.test(us)) {
    addVariantPair(`${us}s`, `${uk}s`);
    addVariantPair(`${us}ed`, `${uk}ed`);
    addVariantPair(`${us}ing`, `${uk}ing`);
    if (us.endsWith('e') && uk.endsWith('e')) {
      addVariantPair(`${us.slice(0, -1)}ed`, `${uk.slice(0, -1)}ed`);
      addVariantPair(`${us.slice(0, -1)}ing`, `${uk.slice(0, -1)}ing`);
    }
  }
}

/**
 * Words ending in -ise/-yse/-ize that must NOT be treated as US/UK spelling equivalents.
 */
const ISE_IZE_EXCLUSIONS = new Set<string>([
  'size',
  'prize',
  'seize',
  'rise',
  'arise',
  'wise',
  'otherwise',
  'likewise',
  'clockwise',
  'advise',
  'devise',
  'revise',
  'supervise',
  'televise',
  'improvise',
  'surprise',
  'comprise',
  'compromise',
  'enterprise',
  'exercise',
  'promise',
  'premise',
  'demise',
  'disguise',
  'despise',
  'franchise',
  'merchandise',
  'chastise',
  'incise',
  'excise',
  'precise',
  'concise',
  'paradise',
  'treatise',
  'expertise',
  'guise',
  'bruise',
  'cruise',
  'poise',
  'noise',
  'raise',
  'praise',
  'advize',
  'surprize',
  'revize',
  'devize',
  'supervize',
  'televize',
  'improvize',
  'comprize',
  'compromize',
  'enterprize',
  'exercize',
  'promize',
  'premize',
  'demize',
  'disguize',
  'despize',
  'franchize',
  'merchandize',
  'chastize',
  'incize',
  'excize',
  'precize',
  'concize',
  'paradize',
  'treatize',
  'expertize',
  'guize',
  'bruize',
  'cruize',
  'poize',
  'noize',
  'raize',
  'praize'
]);

const SUFFIX_VARIANT_RULES: ReadonlyArray<[RegExp, string, string]> = [
  [/izations$/, 'izations', 'isations'],
  [/isations$/, 'isations', 'izations'],
  [/ization$/, 'ization', 'isation'],
  [/isation$/, 'isation', 'ization'],
  [/izing$/, 'izing', 'ising'],
  [/ising$/, 'ising', 'izing'],
  [/ized$/, 'ized', 'ised'],
  [/ised$/, 'ised', 'ized'],
  [/izes$/, 'izes', 'ises'],
  [/ises$/, 'ises', 'izes'],
  [/ize$/, 'ize', 'ise'],
  [/ise$/, 'ise', 'ize'],
  [/yzing$/, 'yzing', 'ysing'],
  [/ysing$/, 'ysing', 'yzing'],
  [/yzed$/, 'yzed', 'ysed'],
  [/ysed$/, 'ysed', 'yzed'],
  [/yzes$/, 'yzes', 'yses'],
  [/yses$/, 'yses', 'yzes'],
  [/yze$/, 'yze', 'yse'],
  [/yse$/, 'yse', 'yze']
];

function isExcludedFromSuffixRule(word: string): boolean {
  if (ISE_IZE_EXCLUSIONS.has(word)) return true;
  // Also exclude inflected forms of excluded base words (e.g. advised/advising, surprised)
  for (const base of ISE_IZE_EXCLUSIONS) {
    if (base.endsWith('e')) {
      const stem = base.slice(0, -1);
      if (word === `${base}s` || word === `${base}d` || word === `${stem}ing`) {
        return true;
      }
    } else if (word === `${base}s` || word === `${base}ed` || word === `${base}ing`) {
      return true;
    }
  }
  return false;
}

export function normalizeAnswer(raw: string, collapseHyphens = false): string {
  let s = String(raw || '')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .trim()
    .replace(/^[.,!?;:'"()[\]{}\s]+|[.,!?;:'"()[\]{}\s]+$/g, '')
    .toLowerCase();
  if (collapseHyphens) {
    s = s.replace(/[-]+/g, ' ');
  }
  return s.replace(/\s+/g, ' ').trim();
}

export function getUsUkTokenVariants(token: string): string[] {
  const lower = token.toLowerCase();
  const out = new Set<string>([lower]);

  const mapped = US_UK_VARIANT_MAP.get(lower);
  if (mapped) {
    for (const v of mapped) out.add(v);
  }

  if (lower.length >= 5 && !isExcludedFromSuffixRule(lower)) {
    for (const [regex, from, to] of SUFFIX_VARIANT_RULES) {
      if (regex.test(lower)) {
        const swapped = lower.slice(0, -from.length) + to;
        if (!isExcludedFromSuffixRule(swapped)) {
          out.add(swapped);
        }
      }
    }
  }

  return Array.from(out);
}

export function areTokensUsUkEquivalent(tokenA: string, tokenB: string): boolean {
  const a = tokenA.toLowerCase();
  const b = tokenB.toLowerCase();
  if (a === b) return true;
  if (US_UK_VARIANT_MAP.get(a)?.has(b)) return true;
  if (a.length >= 5 && b.length >= 5 && !isExcludedFromSuffixRule(a) && !isExcludedFromSuffixRule(b)) {
    for (const [regex, from, to] of SUFFIX_VARIANT_RULES) {
      if (regex.test(a) && a.slice(0, -from.length) + to === b) {
        return true;
      }
    }
  }
  return false;
}

export function areUsUkVariants(a: string, b: string): boolean {
  const na = normalizeAnswer(a, true);
  const nb = normalizeAnswer(b, true);
  if (!na || !nb) return false;
  if (na === nb) return true;

  const tokensA = na.split(' ');
  const tokensB = nb.split(' ');
  if (tokensA.length !== tokensB.length) return false;

  return tokensA.every((tok, idx) => areTokensUsUkEquivalent(tok, tokensB[idx]));
}

/**
 * Common irregular verbs and irregular noun plurals for safe cloze masking.
 */
const IRREGULAR_GROUPS: ReadonlyArray<ReadonlyArray<string>> = [
  ['arise', 'arose', 'arisen'],
  ['awake', 'awoke', 'awoken'],
  ['be', 'am', 'is', 'are', 'was', 'were', 'been', 'being'],
  ['bear', 'bore', 'borne', 'born'],
  ['beat', 'beaten'],
  ['become', 'became'],
  ['begin', 'began', 'begun'],
  ['bend', 'bent'],
  ['bet', 'bet'],
  ['bind', 'bound'],
  ['bite', 'bit', 'bitten'],
  ['bleed', 'bled'],
  ['blow', 'blew', 'blown'],
  ['break', 'broke', 'broken'],
  ['breed', 'bred'],
  ['bring', 'brought'],
  ['broadcast', 'broadcast'],
  ['build', 'built'],
  ['burn', 'burnt', 'burned'],
  ['burst', 'burst'],
  ['buy', 'bought'],
  ['catch', 'caught'],
  ['choose', 'chose', 'chosen'],
  ['cling', 'clung'],
  ['come', 'came'],
  ['cost', 'cost'],
  ['creep', 'crept'],
  ['cut', 'cut'],
  ['deal', 'dealt'],
  ['dig', 'dug'],
  ['do', 'does', 'did', 'done'],
  ['draw', 'drew', 'drawn'],
  ['dream', 'dreamt', 'dreamed'],
  ['drink', 'drank', 'drunk'],
  ['drive', 'drove', 'driven'],
  ['eat', 'ate', 'eaten'],
  ['fall', 'fell', 'fallen'],
  ['feed', 'fed'],
  ['feel', 'felt'],
  ['fight', 'fought'],
  ['find', 'found'],
  ['flee', 'fled'],
  ['fly', 'flew', 'flown'],
  ['forbid', 'forbade', 'forbidden'],
  ['forget', 'forgot', 'forgotten'],
  ['forgive', 'forgave', 'forgiven'],
  ['freeze', 'froze', 'frozen'],
  ['get', 'got', 'gotten'],
  ['give', 'gave', 'given'],
  ['go', 'goes', 'went', 'gone'],
  ['grind', 'ground'],
  ['grow', 'grew', 'grown'],
  ['hang', 'hung'],
  ['have', 'has', 'had'],
  ['hear', 'heard'],
  ['hide', 'hid', 'hidden'],
  ['hit', 'hit'],
  ['hold', 'held'],
  ['hurt', 'hurt'],
  ['keep', 'kept'],
  ['kneel', 'knelt'],
  ['know', 'knew', 'known'],
  ['lay', 'laid'],
  ['lead', 'led'],
  ['lean', 'leant', 'leaned'],
  ['leap', 'leapt', 'leaped'],
  ['learn', 'learnt', 'learned'],
  ['leave', 'left'],
  ['lend', 'lent'],
  ['let', 'let'],
  ['lie', 'lay', 'lain', 'lying'],
  ['light', 'lit'],
  ['lose', 'lost'],
  ['make', 'made'],
  ['mean', 'meant'],
  ['meet', 'met'],
  ['overcome', 'overcame'],
  ['pay', 'paid'],
  ['prove', 'proved', 'proven'],
  ['put', 'put'],
  ['quit', 'quit'],
  ['read', 'read'],
  ['ride', 'rode', 'ridden'],
  ['ring', 'rang', 'rung'],
  ['rise', 'rose', 'risen'],
  ['run', 'ran'],
  ['say', 'said'],
  ['see', 'saw', 'seen'],
  ['seek', 'sought'],
  ['sell', 'sold'],
  ['send', 'sent'],
  ['set', 'set'],
  ['shake', 'shook', 'shaken'],
  ['shine', 'shone'],
  ['shoot', 'shot'],
  ['show', 'showed', 'shown'],
  ['shrink', 'shrank', 'shrunk'],
  ['shut', 'shut'],
  ['sing', 'sang', 'sung'],
  ['sink', 'sank', 'sunk'],
  ['sit', 'sat'],
  ['sleep', 'slept'],
  ['slide', 'slid'],
  ['speak', 'spoke', 'spoken'],
  ['speed', 'sped'],
  ['spend', 'spent'],
  ['spin', 'spun'],
  ['split', 'split'],
  ['spread', 'spread'],
  ['spring', 'sprang', 'sprung'],
  ['stand', 'stood'],
  ['steal', 'stole', 'stolen'],
  ['stick', 'stuck'],
  ['sting', 'stung'],
  ['strike', 'struck'],
  ['strive', 'strove', 'striven'],
  ['swear', 'swore', 'sworn'],
  ['sweep', 'swept'],
  ['swim', 'swam', 'swum'],
  ['swing', 'swung'],
  ['take', 'took', 'taken'],
  ['teach', 'taught'],
  ['tear', 'tore', 'torn'],
  ['tell', 'told'],
  ['think', 'thought'],
  ['throw', 'threw', 'thrown'],
  ['undergo', 'underwent', 'undergone'],
  ['understand', 'understood'],
  ['undertake', 'undertook', 'undertaken'],
  ['upset', 'upset'],
  ['wake', 'woke', 'woken'],
  ['wear', 'wore', 'worn'],
  ['weep', 'wept'],
  ['win', 'won'],
  ['wind', 'wound'],
  ['withdraw', 'withdrew', 'withdrawn'],
  ['withstand', 'withstood'],
  ['write', 'wrote', 'written'],
  ['child', 'children'],
  ['foot', 'feet'],
  ['man', 'men'],
  ['woman', 'women'],
  ['tooth', 'teeth'],
  ['mouse', 'mice'],
  ['person', 'people'],
  ['life', 'lives'],
  ['knife', 'knives'],
  ['wife', 'wives'],
  ['leaf', 'leaves'],
  ['half', 'halves'],
  ['self', 'selves'],
  ['shelf', 'shelves'],
  ['wolf', 'wolves'],
  ['calf', 'calves'],
  ['loaf', 'loaves'],
  ['thief', 'thieves'],
  ['criterion', 'criteria'],
  ['phenomenon', 'phenomena'],
  ['analysis', 'analyses'],
  ['crisis', 'crises'],
  ['basis', 'bases'],
  ['thesis', 'theses'],
  ['hypothesis', 'hypotheses'],
  ['diagnosis', 'diagnoses'],
  ['oasis', 'oases'],
  ['medium', 'media'],
  ['datum', 'data'],
  ['stimulus', 'stimuli'],
  ['focus', 'foci', 'focuses'],
  ['fungus', 'fungi'],
  ['nucleus', 'nuclei'],
  ['syllabus', 'syllabi', 'syllabuses'],
  ['cactus', 'cacti'],
  ['index', 'indices', 'indexes'],
  ['appendix', 'appendices', 'appendixes'],
  ['formula', 'formulae', 'formulas']
];

const IRREGULAR_FORMS_MAP = new Map<string, string[]>();
for (const group of IRREGULAR_GROUPS) {
  const base = group[0];
  const existing = IRREGULAR_FORMS_MAP.get(base) ?? [];
  const merged = Array.from(new Set([...existing, ...group]));
  IRREGULAR_FORMS_MAP.set(base, merged);
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function generateSingleWordForms(base: string): string[] {
  const clean = base.trim().toLowerCase();
  if (!clean) return [];

  const forms = new Set<string>();
  const baseVariants = getUsUkTokenVariants(clean);

  for (const w of baseVariants) {
    forms.add(w);
    forms.add(`${w}s`);
    forms.add(`${w}es`);
    forms.add(`${w}ed`);
    forms.add(`${w}d`);
    forms.add(`${w}ing`);
    forms.add(`${w}er`);
    forms.add(`${w}est`);
    forms.add(`${w}ly`);

    if (w.endsWith('ie') && w.length > 2) {
      const stem = w.slice(0, -2);
      forms.add(`${stem}ying`);
      forms.add(`${stem}ied`);
    } else if (w.endsWith('e') && w.length > 2) {
      const stem = w.slice(0, -1);
      forms.add(`${stem}ed`);
      forms.add(`${stem}ing`);
      forms.add(`${stem}er`);
      forms.add(`${stem}est`);
    }

    if (/[^aeiou]y$/.test(w) && w.length > 2) {
      const stem = w.slice(0, -1);
      forms.add(`${stem}ies`);
      forms.add(`${stem}ied`);
      forms.add(`${stem}ier`);
      forms.add(`${stem}iest`);
      forms.add(`${stem}ily`);
    }

    if (/[aeiou][bdglmnpstz]$/.test(w) && w.length >= 3) {
      const last = w[w.length - 1];
      forms.add(`${w}${last}ed`);
      forms.add(`${w}${last}ing`);
      forms.add(`${w}${last}er`);
      forms.add(`${w}${last}est`);
    }

    const irregulars = IRREGULAR_FORMS_MAP.get(w);
    if (irregulars) {
      for (const irr of irregulars) forms.add(irr);
    }
  }

  return Array.from(forms);
}

function tokenToPattern(token: string, allowInflection: boolean): string {
  // Handle hyphenated single tokens like "eco-friendly"
  if (token.includes('-')) {
    const parts = token.split('-').filter(Boolean);
    if (parts.length > 1) {
      const rendered = parts.map((part, idx) => {
        const isLast = idx === parts.length - 1;
        const candidates = allowInflection && isLast
          ? generateSingleWordForms(part)
          : getUsUkTokenVariants(part);
        candidates.sort((a, b) => b.length - a.length);
        return `(?:${candidates.map(escapeRegExp).join('|')})`;
      });
      return rendered.join('[\\s-]+');
    }
  }

  const candidates = allowInflection
    ? generateSingleWordForms(token)
    : getUsUkTokenVariants(token);
  candidates.sort((a, b) => b.length - a.length);
  return candidates.map(escapeRegExp).join('|');
}

/**
 * Safely masks a target word or multi-word phrase (including basic inflections,
 * irregular forms, and US/UK spelling variants) inside `exampleEn`.
 * Returns `null` if the sentence is empty or no safe whole-word match exists.
 */
export function buildClozeSentence(word: string, exampleEn: string): ClozeResult | null {
  const cleanWord = String(word || '').trim();
  const cleanSentence = String(exampleEn || '').trim();
  if (!cleanWord || !cleanSentence) return null;

  const tokens = cleanWord.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  const patternParts: string[] = [];

  if (tokens.length === 1) {
    patternParts.push(tokenToPattern(tokens[0], true));
  } else {
    // Allow inflecting the first word (verb phrases) OR the last word (noun phrases)
    const firstInflected = tokens
      .map((t, idx) => tokenToPattern(t, idx === 0))
      .map((p) => `(?:${p})`)
      .join('[\\s-]+');
    const lastInflected = tokens
      .map((t, idx) => tokenToPattern(t, idx === tokens.length - 1))
      .map((p) => `(?:${p})`)
      .join('[\\s-]+');
    patternParts.push(firstInflected);
    if (lastInflected !== firstInflected) {
      patternParts.push(lastInflected);
    }
  }

  const combined = patternParts.sort((a, b) => b.length - a.length).join('|');
  const regex = new RegExp(`(^|[^A-Za-z0-9'])(${combined})(?=$|[^A-Za-z0-9'])`, 'i');
  const match = regex.exec(cleanSentence);
  if (!match) return null;

  const prefix = match[1] ?? '';
  const matchedText = match[2] ?? '';
  if (!matchedText) return null;

  const startIndex = match.index + prefix.length;
  const endIndex = startIndex + matchedText.length;
  const before = cleanSentence.slice(0, startIndex);
  const after = cleanSentence.slice(endIndex);

  const wordCount = Math.max(1, matchedText.trim().split(/\s+/).filter(Boolean).length);
  const blankMask = Array.from({ length: wordCount }, () => '_____').join(' ');

  return {
    before,
    after,
    matchedText,
    maskedSentence: `${before}${blankMask}${after}`,
    wordCount
  };
}

/**
 * Resolves a cloze gap inside `exampleEn` for sentence-level dictation (Part 4 style).
 * Returns `null` when the example sentence does not cleanly match `card.word`.
 */
export function resolveDictationContext(
  card: Pick<EffectiveCard, 'word' | 'exampleEn'>
): ClozeResult | null {
  return buildClozeSentence(card.word, card.exampleEn);
}

function hashStringToBit(input: string): 0 | 1 {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 2 === 0 ? 0 : 1;
}

export type ResolvableCard = Pick<
  EffectiveCard,
  'id' | 'word' | 'exampleEn' | 'isNew' | 'interval' | 'repetitions' | 'easeFactor'
> &
  Partial<Pick<EffectiveCard, 'state' | 'lapses'>>;

/**
 * Resolves the active recall exercise mode strictly under the `mixed_smart` rule:
 * - new / learning / relearning -> `flashcard`
 * - review (< 14 days) -> rotates `cloze` / `dictation` (falls back from `cloze` to `dictation` if unmatched)
 * - review (>= 14 days) -> rotates `vi_to_en` / `dictation`
 */
export function resolveSmartStudyMode(
  card: ResolvableCard,
  attemptSeed = 0
): ResolvedStudyMode {
  const state = inferCardState(card);
  if (card.isNew || state === 'new' || state === 'learning' || state === 'relearning') {
    return { mode: 'flashcard', cloze: null };
  }

  const bit = hashStringToBit(`${card.id}:${card.repetitions}:${attemptSeed}`);

  if (card.interval < SMART_HIGH_INTERVAL_DAYS) {
    if (bit === 0) {
      const cloze = buildClozeSentence(card.word, card.exampleEn);
      if (cloze) {
        return { mode: 'cloze', cloze };
      }
      return { mode: 'dictation', cloze: null };
    }
    return { mode: 'dictation', cloze: null };
  }

  return {
    mode: bit === 0 ? 'vi_to_en' : 'dictation',
    cloze: null
  };
}

function buildLevenshteinAlignment(
  userStr: string,
  expectedStr: string
): { distance: number; userDiff: SpellingDiffChar[]; expectedDiff: SpellingDiffChar[] } {
  const m = userStr.length;
  const n = expectedStr.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = userStr[i - 1] === expectedStr[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j - 1] + cost, // match or substitute
        dp[i - 1][j] + 1,        // deletion from user (extra char typed)
        dp[i][j - 1] + 1         // insertion into user (missing char)
      );
    }
  }

  const userDiff: SpellingDiffChar[] = [];
  const expectedDiff: SpellingDiffChar[] = [];
  let i = m;
  let j = n;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && userStr[i - 1] === expectedStr[j - 1] && dp[i][j] === dp[i - 1][j - 1]) {
      userDiff.push({ char: userStr[i - 1], status: 'correct' });
      expectedDiff.push({ char: expectedStr[j - 1], status: 'correct' });
      i--;
      j--;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      userDiff.push({ char: userStr[i - 1], status: 'wrong' });
      expectedDiff.push({ char: expectedStr[j - 1], status: 'wrong' });
      i--;
      j--;
    } else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      userDiff.push({ char: userStr[i - 1], status: 'extra' });
      i--;
    } else {
      expectedDiff.push({ char: expectedStr[j - 1], status: 'missing' });
      j--;
    }
  }

  userDiff.reverse();
  expectedDiff.reverse();

  return {
    distance: dp[m][n],
    userDiff,
    expectedDiff
  };
}

export function suggestRatingFromAttempt(params: {
  isCorrect: boolean;
  editDistance: number;
  usedHint: boolean;
  isEmpty: boolean;
  elapsedMs?: number;
}): Rating {
  if (params.isEmpty || (!params.isCorrect && params.editDistance >= 2)) {
    return 1;
  }
  if ((params.isCorrect && params.usedHint) || (!params.isCorrect && params.editDistance === 1)) {
    return 2;
  }
  if (
    typeof params.elapsedMs === 'number' &&
    params.elapsedMs > 0 &&
    params.elapsedMs <= FAST_RECALL_THRESHOLD_MS
  ) {
    return 4;
  }
  return 3;
}

export function evaluateSpelling(
  input: string,
  targets: string[],
  options: {
    tolerance?: SpellingTolerance;
    usedHint?: boolean;
    elapsedMs?: number;
  } = {}
): SpellingEvaluation {
  const tolerance = options.tolerance ?? DEFAULT_SPELLING_TOLERANCE;
  const usedHint = Boolean(options.usedHint);
  const collapseHyphens = tolerance === 'us_uk';

  const validTargets = Array.from(
    new Set(targets.map((t) => String(t || '').trim()).filter(Boolean))
  );
  const primaryTarget = validTargets[0] ?? '';
  const normInput = normalizeAnswer(input, collapseHyphens);
  const isEmpty = normInput.length === 0;

  if (validTargets.length === 0) {
    return {
      isEmpty,
      isExact: false,
      isVariantMatch: false,
      isCorrect: false,
      editDistance: normInput.length,
      matchedTarget: '',
      userDiff: [],
      expectedDiff: [],
      suggestedRating: 1,
      statusTone: 'wrong',
      feedbackLabel: 'Không tìm thấy đáp án đối chiếu'
    };
  }

  // 1. Check exact normalized match
  for (const target of validTargets) {
    const normTarget = normalizeAnswer(target, collapseHyphens);
    if (!isEmpty && normInput === normTarget) {
      const userDiff = normInput.split('').map<SpellingDiffChar>((char) => ({
        char,
        status: 'correct'
      }));
      const suggestedRating = suggestRatingFromAttempt({
        isCorrect: true,
        editDistance: 0,
        usedHint,
        isEmpty: false,
        elapsedMs: options.elapsedMs
      });
      return {
        isEmpty: false,
        isExact: true,
        isVariantMatch: false,
        isCorrect: true,
        editDistance: 0,
        matchedTarget: target,
        userDiff,
        expectedDiff: userDiff,
        suggestedRating,
        statusTone: 'exact',
        feedbackLabel: usedHint ? 'Chính xác (có dùng gợi ý)' : 'Chính xác!'
      };
    }
  }

  // 2. Check US/UK variant match when enabled
  if (!isEmpty && tolerance === 'us_uk') {
    for (const target of validTargets) {
      if (areUsUkVariants(input, target)) {
        const normTarget = normalizeAnswer(target, true);
        const alignment = buildLevenshteinAlignment(normInput, normTarget);
        const suggestedRating = suggestRatingFromAttempt({
          isCorrect: true,
          editDistance: 0,
          usedHint,
          isEmpty: false,
          elapsedMs: options.elapsedMs
        });
        return {
          isEmpty: false,
          isExact: false,
          isVariantMatch: true,
          isCorrect: true,
          editDistance: 0,
          matchedTarget: target,
          userDiff: alignment.userDiff,
          expectedDiff: alignment.expectedDiff,
          suggestedRating,
          statusTone: 'variant',
          feedbackLabel: 'Chính xác (chấp nhận biến thể Anh-Anh / Anh-Mỹ)'
        };
      }
    }
  }

  // 3. Pick closest target by Levenshtein edit distance for diff rendering
  let bestTarget = primaryTarget;
  let bestAlignment = buildLevenshteinAlignment(
    normInput,
    normalizeAnswer(primaryTarget, collapseHyphens)
  );

  for (let i = 1; i < validTargets.length; i++) {
    const candidate = validTargets[i];
    const alignment = buildLevenshteinAlignment(
      normInput,
      normalizeAnswer(candidate, collapseHyphens)
    );
    if (alignment.distance < bestAlignment.distance) {
      bestTarget = candidate;
      bestAlignment = alignment;
    }
  }

  const suggestedRating = suggestRatingFromAttempt({
    isCorrect: false,
    editDistance: bestAlignment.distance,
    usedHint,
    isEmpty,
    elapsedMs: options.elapsedMs
  });

  const statusTone: SpellingEvaluation['statusTone'] =
    !isEmpty && bestAlignment.distance === 1 ? 'close' : 'wrong';
  const feedbackLabel = isEmpty
    ? 'Chưa nhập đáp án'
    : bestAlignment.distance === 1
      ? 'Gần đúng! Chỉ lệch 1 ký tự'
      : 'Chưa chính xác — xem ký tự tô màu bên dưới';

  return {
    isEmpty,
    isExact: false,
    isVariantMatch: false,
    isCorrect: false,
    editDistance: bestAlignment.distance,
    matchedTarget: bestTarget,
    userDiff: bestAlignment.userDiff,
    expectedDiff: bestAlignment.expectedDiff,
    suggestedRating,
    statusTone,
    feedbackLabel
  };
}

function maskToken(token: string, level: 1 | 2): string {
  const chars = Array.from(token);
  const letterCount = chars.filter((c) => /[A-Za-z0-9]/.test(c)).length;

  return chars
    .map((ch, idx) => {
      if (!/[A-Za-z0-9]/.test(ch)) return ch;
      if (idx === 0) return ch;
      if (level === 2) {
        if (letterCount >= 4 && idx === chars.length - 1) return ch;
        if (letterCount === 3 && idx === 1) return ch;
      }
      return '_';
    })
    .join(' ');
}

export function buildSpellingHintTokens(word: string, level: 1 | 2): string[] {
  const clean = String(word || '').trim();
  if (!clean) return [];

  return clean
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => maskToken(t, level));
}

export function buildSpellingHint(word: string, level: 0 | 1 | 2): string {
  const clean = String(word || '').trim();
  if (!clean) return '';

  const tokens = clean.split(/\s+/).filter(Boolean);
  if (level === 0) {
    const counts = tokens.map((t) => Array.from(t.replace(/[^A-Za-z0-9]/g, '')).length);
    if (tokens.length === 1) {
      return `${counts[0]} ký tự`;
    }
    return `${tokens.length} từ (${counts.join(' + ')} ký tự)`;
  }

  return tokens.map((t) => maskToken(t, level)).join('   ');
}

/**
 * Return known US <-> UK spelling variants for a single word (used by offline catalog auto-fill).
 */
export function getUsUkVariants(word: string): string[] {
  const lower = word.trim().toLowerCase();
  if (!lower) return [];
  const results = new Set<string>();

  const mapped = US_UK_VARIANT_MAP.get(lower);
  if (mapped) {
    for (const v of mapped) results.add(v);
  }

  if (!ISE_IZE_EXCLUSIONS.has(lower)) {
    if (lower.endsWith('isation')) results.add(lower.slice(0, -7) + 'ization');
    else if (lower.endsWith('ization')) results.add(lower.slice(0, -7) + 'isation');
    else if (lower.endsWith('isations')) results.add(lower.slice(0, -8) + 'izations');
    else if (lower.endsWith('izations')) results.add(lower.slice(0, -8) + 'isations');
    else if (lower.endsWith('ise') && lower.length > 4) results.add(lower.slice(0, -3) + 'ize');
    else if (lower.endsWith('ize') && lower.length > 4) results.add(lower.slice(0, -3) + 'ise');
    else if (lower.endsWith('yse') && lower.length > 4) results.add(lower.slice(0, -3) + 'yze');
    else if (lower.endsWith('yze') && lower.length > 4) results.add(lower.slice(0, -3) + 'yse');
  }

  results.delete(lower);
  return Array.from(results);
}
