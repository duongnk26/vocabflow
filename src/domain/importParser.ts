import type { StaticCatalog } from '../data/catalogCore';
import { getLoadedCatalog } from '../data/catalogLoader';
import type { BuiltInDeckId, CatalogCard, IeltsBandTarget } from '../types/vocab';
import { getUsUkVariants } from './studyModes';

export type ImportFormat = 'pipe' | 'tsv' | 'csv' | 'word_list';

export interface ParsedImportRow {
  id: string;
  word: string;
  pos: string;
  ipa: string;
  meaning: string;
  exampleEn: string;
  exampleVi: string;
  tag: string;
  collocations?: string[];
  synonyms?: string[];
  wordFamily?: string[];
  bandTarget?: IeltsBandTarget;
  catalogSource: BuiltInDeckId | null;
  matchedHeadword?: string;
  autoFilledFields: string[];
  isDuplicateInDeck: boolean;
  isDuplicateInBatch: boolean;
  needsMeaning: boolean;
  selected: boolean;
}

export interface ImportParseStats {
  total: number;
  readyToImport: number;
  autoFilledCount: number;
  duplicateCount: number;
  missingMeaningCount: number;
}

export interface ImportParseResult {
  format: ImportFormat;
  hasHeaderRow: boolean;
  rows: ParsedImportRow[];
  stats: ImportParseStats;
}

export interface ParseSmartImportOptions {
  catalog?: StaticCatalog;
  defaultTag?: string;
  existingWordsInDeck?: ReadonlySet<string> | ReadonlyArray<string>;
  autoFill?: boolean;
}

interface RawRowFields {
  word: string;
  pos?: string;
  ipa?: string;
  meaning?: string;
  exampleEn?: string;
  exampleVi?: string;
  tag?: string;
}

type ColumnRole = 'word' | 'pos' | 'ipa' | 'meaning' | 'exampleEn' | 'exampleVi' | 'tag';

const HEADER_SYNONYMS: Record<ColumnRole, ReadonlySet<string>> = {
  word: new Set([
    'word',
    'term',
    'english',
    'en',
    'vocab',
    'vocabulary',
    'front',
    'từ',
    'tu',
    'từ vựng',
    'tu vung'
  ]),
  meaning: new Set([
    'meaning',
    'definition',
    'def',
    'vietnamese',
    'vi',
    'back',
    'translation',
    'nghĩa',
    'nghia',
    'nghĩa tiếng việt'
  ]),
  ipa: new Set([
    'ipa',
    'phonetic',
    'phonetics',
    'pronunciation',
    'phiên âm',
    'phien am'
  ]),
  pos: new Set([
    'pos',
    'part of speech',
    'part_of_speech',
    'type',
    'word type',
    'loại từ',
    'loai tu'
  ]),
  exampleEn: new Set([
    'example',
    'exampleen',
    'example_en',
    'example en',
    'sentence',
    'ví dụ',
    'vi du'
  ]),
  exampleVi: new Set([
    'examplevi',
    'example_vi',
    'example vi',
    'example translation',
    'dịch ví dụ',
    'dich vi du'
  ]),
  tag: new Set(['tag', 'topic', 'unit', 'category', 'chủ đề', 'chu de'])
};

const POS_TOKEN_REGEX =
  /^(?:n|v|adj|adv|prep|conj|pron|det|num|excl|noun|verb|adjective|adverb|preposition|conjunction|pronoun|modal|phrase|noun phrase|verb phrase|adj phrase|phrasal verb)\.?$/i;

function stripBom(raw: string): string {
  return raw.replace(/^\uFEFF/, '');
}

function cleanWordToken(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:\d+[.)]\s+|[-*•–—]\s+)/, '')
    .trim();
}

function looksLikeIpa(val: string): boolean {
  const s = val.trim();
  return (s.startsWith('/') && s.endsWith('/') && s.length >= 3) || (s.startsWith('[') && s.endsWith(']') && s.length >= 3);
}

function looksLikePos(val: string): boolean {
  return POS_TOKEN_REGEX.test(val.trim());
}

function normalizePosToken(raw: string): string {
  const lower = raw.trim().toLowerCase().replace(/\.$/, '');
  if (lower === 'n') return 'noun';
  if (lower === 'v') return 'verb';
  if (lower === 'adjective') return 'adj';
  if (lower === 'adverb') return 'adv';
  return lower || 'noun';
}

/**
 * RFC-4180 compliant delimited parser supporting quoted fields, escaped `""`,
 * and embedded delimiters or newlines inside quotes.
 */
export function parseDelimitedRows(rawText: string, delimiter: string): string[][] {
  const text = stripBom(rawText);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field.trim() === '') {
      field = '';
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') {
        i += 1;
      }
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }

  return rows;
}

/**
 * Detect whether pasted/uploaded content is Pipe (`|`), Quizlet/TSV (`\t`),
 * CSV (`,`), or a plain word-only list (1 word per line).
 */
export function detectImportFormat(rawText: string): ImportFormat {
  const lines = stripBom(rawText)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return 'word_list';

  let pipeLines = 0;
  let tabLines = 0;
  let commaLines = 0;

  for (const line of lines) {
    if (line.includes('|')) pipeLines++;
    if (line.includes('\t')) tabLines++;
    if (line.includes(',')) commaLines++;
  }

  const threshold = Math.max(1, Math.ceil(lines.length * 0.4));
  if (pipeLines >= threshold) return 'pipe';
  if (tabLines >= threshold) return 'tsv';
  if (commaLines >= threshold) {
    const sample = parseDelimitedRows(lines.slice(0, 5).join('\n'), ',');
    if (sample.some((r) => r.length >= 2)) {
      return 'csv';
    }
  }

  return 'word_list';
}

function detectHeaderColumnMap(firstRow: string[]): Map<ColumnRole, number> | null {
  const map = new Map<ColumnRole, number>();
  firstRow.forEach((cell, idx) => {
    const norm = cell.trim().toLowerCase();
    if (!norm) return;
    for (const [role, names] of Object.entries(HEADER_SYNONYMS) as Array<
      [ColumnRole, ReadonlySet<string>]
    >) {
      if (!map.has(role) && names.has(norm)) {
        map.set(role, idx);
      }
    }
  });

  if (map.has('word') && (map.size >= 2 || firstRow.length === 1)) {
    return map;
  }
  return null;
}

function mapColumnsWithoutHeader(cols: string[]): RawRowFields {
  const clean = cols.map((c) => c.trim());
  const word = cleanWordToken(clean[0] ?? '');
  if (!word) return { word: '' };
  if (clean.length === 1) return { word };

  if (clean.length === 2) {
    const second = clean[1];
    if (looksLikeIpa(second)) {
      return { word, ipa: second };
    }
    return { word, meaning: second };
  }

  // 3+ columns: flexibly detect optional POS and/or IPA before meaning
  let idx = 1;
  let pos: string | undefined;
  let ipa: string | undefined;

  if (idx < clean.length - 1 && looksLikePos(clean[idx])) {
    pos = normalizePosToken(clean[idx]);
    idx++;
  }
  if (idx < clean.length - 1 && looksLikeIpa(clean[idx])) {
    ipa = clean[idx];
    idx++;
  }
  if (!pos && idx < clean.length - 1 && looksLikePos(clean[idx])) {
    pos = normalizePosToken(clean[idx]);
    idx++;
  }

  const meaning = clean[idx] || '';
  const exampleEn = clean[idx + 1] || '';
  const exampleVi = clean[idx + 2] || '';

  return { word, pos, ipa, meaning, exampleEn, exampleVi };
}

function mapColumnsWithHeader(cols: string[], headerMap: Map<ColumnRole, number>): RawRowFields {
  const get = (role: ColumnRole): string => {
    const idx = headerMap.get(role);
    return idx !== undefined ? (cols[idx] ?? '').trim() : '';
  };

  const posRaw = get('pos');
  return {
    word: cleanWordToken(get('word')),
    pos: posRaw ? normalizePosToken(posRaw) : undefined,
    ipa: get('ipa') || undefined,
    meaning: get('meaning') || undefined,
    exampleEn: get('exampleEn') || undefined,
    exampleVi: get('exampleVi') || undefined,
    tag: get('tag') || undefined
  };
}

/**
 * Look up a word in the offline StaticCatalog with IELTS -> Oxford 3000 -> Grade 11 priority,
 * including bidirectional US <-> UK spelling variant fallback.
 */
export function lookupCatalogWord(
  word: string,
  catalog: StaticCatalog
): { card: CatalogCard; source: BuiltInDeckId } | null {
  const key = word.trim().toLowerCase();
  if (!key) return null;

  const lookupExact = (k: string): { card: CatalogCard; source: BuiltInDeckId } | null => {
    const ielts = catalog.ieltsByWord.get(k);
    if (ielts) return { card: ielts, source: 'ielts4to6' };
    const ielts65 = catalog.ielts65ByWord.get(k);
    if (ielts65) return { card: ielts65, source: 'ielts6to65' };
    const ox = catalog.oxfordByWord.get(k);
    if (ox) return { card: ox, source: 'oxford3000' };
    const g11 = catalog.grade11ByWord.get(k);
    if (g11 && g11.length > 0) return { card: g11[0], source: 'grade11' };
    return null;
  };

  const exact = lookupExact(key);
  if (exact) return exact;

  for (const variant of getUsUkVariants(key)) {
    const match = lookupExact(variant);
    if (match) return match;
  }

  return null;
}

/**
 * Parse raw pasted text or CSV/TSV file contents, auto-fill missing fields from the offline
 * StaticCatalog, and flag duplicates & rows missing meanings for the Preview UI.
 */
export function parseSmartImport(
  rawText: string,
  options: ParseSmartImportOptions = {}
): ImportParseResult {
  const catalog = options.catalog ?? getLoadedCatalog();
  const defaultTag = String(options.defaultTag || 'general').trim().replace(/^#/, '') || 'general';
  const autoFill = options.autoFill !== false;

  const existingSet = new Set<string>();
  if (options.existingWordsInDeck) {
    for (const w of options.existingWordsInDeck) {
      const k = w.trim().toLowerCase();
      if (k) existingSet.add(k);
    }
  }

  const format = detectImportFormat(rawText);
  let rawRows: RawRowFields[] = [];
  let hasHeaderRow = false;

  if (format === 'word_list') {
    const lines = stripBom(rawText)
      .split(/\r?\n/)
      .map((l) => cleanWordToken(l))
      .filter(Boolean);
    rawRows = lines.map((word) => ({ word }));
  } else {
    const delimiter = format === 'pipe' ? '|' : format === 'tsv' ? '\t' : ',';
    const matrix = parseDelimitedRows(rawText, delimiter);
    if (matrix.length > 0) {
      const headerMap = detectHeaderColumnMap(matrix[0]);
      if (headerMap) {
        hasHeaderRow = true;
        rawRows = matrix
          .slice(1)
          .map((cols) => mapColumnsWithHeader(cols, headerMap))
          .filter((r) => r.word.length > 0);
      } else {
        rawRows = matrix
          .map((cols) => mapColumnsWithoutHeader(cols))
          .filter((r) => r.word.length > 0);
      }
    }
  }

  const seenInBatch = new Set<string>();
  const rows: ParsedImportRow[] = [];

  rawRows.forEach((raw, idx) => {
    const word = raw.word.trim();
    if (!word) return;

    const wordKey = word.toLowerCase();
    const isDuplicateInDeck = existingSet.has(wordKey);
    const isDuplicateInBatch = seenInBatch.has(wordKey);
    seenInBatch.add(wordKey);

    const match = autoFill ? lookupCatalogWord(word, catalog) : null;
    const cat = match?.card ?? null;
    const autoFilledFields: string[] = [];

    const pos = raw.pos?.trim() || (cat?.pos ? (autoFilledFields.push('pos'), cat.pos) : 'noun');
    const ipa = raw.ipa?.trim() || (cat?.ipa ? (autoFilledFields.push('ipa'), cat.ipa) : '');
    const meaning =
      raw.meaning?.trim() || (cat?.meaning ? (autoFilledFields.push('meaning'), cat.meaning) : '');
    const exampleEn =
      raw.exampleEn?.trim() ||
      (cat?.exampleEn ? (autoFilledFields.push('exampleEn'), cat.exampleEn) : '');
    const exampleVi =
      raw.exampleVi?.trim() ||
      (cat?.exampleVi ? (autoFilledFields.push('exampleVi'), cat.exampleVi) : '');
    const tag = (raw.tag?.trim() || defaultTag).replace(/^#/, '') || 'general';

    const collocations = cat?.collocations?.length
      ? (autoFilledFields.push('collocations'), cat.collocations)
      : undefined;
    const synonyms = cat?.synonyms?.length
      ? (autoFilledFields.push('synonyms'), cat.synonyms)
      : undefined;
    const wordFamily = cat?.wordFamily?.length
      ? (autoFilledFields.push('wordFamily'), cat.wordFamily)
      : undefined;
    const bandTarget = cat?.bandTarget
      ? (autoFilledFields.push('bandTarget'), cat.bandTarget)
      : undefined;

    const needsMeaning = meaning.length === 0;
    const isDuplicate = isDuplicateInDeck || isDuplicateInBatch;

    rows.push({
      id: `imp_${idx}_${wordKey}`,
      word,
      pos,
      ipa,
      meaning,
      exampleEn,
      exampleVi,
      tag,
      ...(collocations ? { collocations } : {}),
      ...(synonyms ? { synonyms } : {}),
      ...(wordFamily ? { wordFamily } : {}),
      ...(bandTarget ? { bandTarget } : {}),
      catalogSource: match?.source ?? null,
      ...(cat && cat.word.toLowerCase() !== wordKey ? { matchedHeadword: cat.word } : {}),
      autoFilledFields,
      isDuplicateInDeck,
      isDuplicateInBatch,
      needsMeaning,
      selected: !needsMeaning && !isDuplicate
    });
  });

  const stats: ImportParseStats = {
    total: rows.length,
    readyToImport: rows.filter((r) => r.selected).length,
    autoFilledCount: rows.filter((r) => r.autoFilledFields.length > 0).length,
    duplicateCount: rows.filter((r) => r.isDuplicateInDeck || r.isDuplicateInBatch).length,
    missingMeaningCount: rows.filter((r) => r.needsMeaning).length
  };

  return {
    format,
    hasHeaderRow,
    rows,
    stats
  };
}
