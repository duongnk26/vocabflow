import type { IeltsBandTarget, LexicalEnrichment } from '../types/vocab.js';

export const VALID_BAND_TARGETS: readonly IeltsBandTarget[] = [
  '4.5',
  '5.0',
  '5.5',
  '6.0',
  '6.5'
] as const;
export const MAX_PERSONAL_SENTENCE_LEN = 300;

const VALID_BAND_SET = new Set<string>(VALID_BAND_TARGETS);

export function sanitizeLexicalList(
  raw: unknown,
  maxItems = 8,
  maxLen = 120
): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return undefined;

  const seen = new Set<string>();
  const out: string[] = [];

  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = item.replace(/\s+/g, ' ').trim();
    if (!cleaned || cleaned.length > maxLen) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }

  return out;
}

export function sanitizeBandTarget(raw: unknown): IeltsBandTarget | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (VALID_BAND_SET.has(trimmed)) {
    return trimmed as IeltsBandTarget;
  }
  return undefined;
}

export function sanitizePersonalSentence(
  raw: unknown,
  maxLen = MAX_PERSONAL_SENTENCE_LEN
): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen).trim() : cleaned;
}

export function sanitizeLexicalEnrichment(raw: unknown): LexicalEnrichment {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const nested =
    obj.metadata && typeof obj.metadata === 'object'
      ? (obj.metadata as Record<string, unknown>)
      : undefined;

  const collocations = sanitizeLexicalList(
    obj.collocations !== undefined ? obj.collocations : nested?.collocations
  );
  const synonyms = sanitizeLexicalList(
    obj.synonyms !== undefined ? obj.synonyms : nested?.synonyms
  );
  const wordFamily = sanitizeLexicalList(
    obj.wordFamily !== undefined ? obj.wordFamily : nested?.wordFamily
  );
  const bandTarget = sanitizeBandTarget(
    obj.bandTarget !== undefined ? obj.bandTarget : nested?.bandTarget
  );
  const personalSentence = sanitizePersonalSentence(
    obj.personalSentence !== undefined ? obj.personalSentence : nested?.personalSentence
  );

  const out: LexicalEnrichment = {};
  if (collocations !== undefined) out.collocations = collocations;
  if (synonyms !== undefined) out.synonyms = synonyms;
  if (wordFamily !== undefined) out.wordFamily = wordFamily;
  if (bandTarget !== undefined) out.bandTarget = bandTarget;
  if (personalSentence !== undefined) out.personalSentence = personalSentence;
  return out;
}

export function packLexicalMetadata(card: LexicalEnrichment): LexicalEnrichment | null {
  const clean = sanitizeLexicalEnrichment(card);
  if (
    clean.collocations === undefined &&
    clean.synonyms === undefined &&
    clean.wordFamily === undefined &&
    clean.bandTarget === undefined &&
    clean.personalSentence === undefined
  ) {
    return null;
  }
  return clean;
}

export function unpackLexicalMetadata(metadata: unknown): LexicalEnrichment {
  return sanitizeLexicalEnrichment(metadata);
}

export function parseLexicalListInput(raw: string): string[] {
  const parts = String(raw || '')
    .split(/[,;\n]+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return sanitizeLexicalList(parts) ?? [];
}

export function formatLexicalListInput(items?: string[]): string {
  if (!Array.isArray(items) || items.length === 0) return '';
  return items.join(', ');
}

export function hasLexicalEnrichment(card?: LexicalEnrichment | null): boolean {
  if (!card) return false;
  return Boolean(
    (card.collocations && card.collocations.length > 0) ||
      (card.synonyms && card.synonyms.length > 0) ||
      (card.wordFamily && card.wordFamily.length > 0)
  );
}
