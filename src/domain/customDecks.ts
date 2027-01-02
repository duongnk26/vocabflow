import type { BuiltInDeckId, CustomDeck, CustomDeckColor, DeckId } from '../types/vocab.js';

export const BUILT_IN_DECK_IDS: readonly BuiltInDeckId[] = [
  'ielts4to6',
  'ielts6to65',
  'oxford3000',
  'grade11'
];

export const CUSTOM_DECK_ID_PREFIX = 'deck:';
const CUSTOM_DECK_ID_REGEX = /^deck:[a-z0-9_-]{3,80}$/i;

export const CUSTOM_DECK_ICONS: readonly string[] = [
  '📚',
  '📖',
  '✍️',
  '🎧',
  '🗣️',
  '🧠',
  '🎯',
  '🌿',
  '💼',
  '🏥',
  '💻',
  '🏙️',
  '⭐',
  '🔥'
];

export const CUSTOM_DECK_COLORS: readonly CustomDeckColor[] = [
  'indigo',
  'emerald',
  'amber',
  'rose',
  'sky',
  'violet',
  'teal',
  'slate'
];

export const CUSTOM_DECK_COLOR_STYLES: Record<
  CustomDeckColor,
  {
    swatch: string;
    pillActive: string;
    badge: string;
    border: string;
  }
> = {
  indigo: {
    swatch: 'bg-indigo-500',
    pillActive: 'bg-indigo-600 text-white shadow-xs',
    badge: 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300',
    border: 'border-indigo-200 dark:border-indigo-800/60'
  },
  emerald: {
    swatch: 'bg-emerald-500',
    pillActive: 'bg-emerald-600 text-white shadow-xs',
    badge: 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300',
    border: 'border-emerald-200 dark:border-emerald-800/60'
  },
  amber: {
    swatch: 'bg-amber-500',
    pillActive: 'bg-amber-500 text-white shadow-xs',
    badge: 'bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300',
    border: 'border-amber-200 dark:border-amber-800/60'
  },
  rose: {
    swatch: 'bg-rose-500',
    pillActive: 'bg-rose-600 text-white shadow-xs',
    badge: 'bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300',
    border: 'border-rose-200 dark:border-rose-800/60'
  },
  sky: {
    swatch: 'bg-sky-500',
    pillActive: 'bg-sky-600 text-white shadow-xs',
    badge: 'bg-sky-50 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300',
    border: 'border-sky-200 dark:border-sky-800/60'
  },
  violet: {
    swatch: 'bg-violet-500',
    pillActive: 'bg-violet-600 text-white shadow-xs',
    badge: 'bg-violet-50 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300',
    border: 'border-violet-200 dark:border-violet-800/60'
  },
  teal: {
    swatch: 'bg-teal-500',
    pillActive: 'bg-teal-600 text-white shadow-xs',
    badge: 'bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300',
    border: 'border-teal-200 dark:border-teal-800/60'
  },
  slate: {
    swatch: 'bg-slate-600',
    pillActive: 'bg-slate-700 text-white shadow-xs',
    badge: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300',
    border: 'border-slate-200 dark:border-slate-700'
  }
};

export function isBuiltInDeckId(raw: unknown): raw is BuiltInDeckId {
  return raw === 'grade11' || raw === 'oxford3000' || raw === 'ielts4to6' || raw === 'ielts6to65';
}

export function isCustomDeckId(raw: unknown): raw is string {
  return typeof raw === 'string' && CUSTOM_DECK_ID_REGEX.test(raw);
}

export function normalizeDeckId(raw: unknown): DeckId {
  if (isBuiltInDeckId(raw)) return raw;
  if (isCustomDeckId(raw)) return raw;
  return 'oxford3000';
}

export function normalizeCustomDeckColor(raw: unknown): CustomDeckColor {
  if (typeof raw === 'string' && (CUSTOM_DECK_COLORS as readonly string[]).includes(raw)) {
    return raw as CustomDeckColor;
  }
  return 'indigo';
}

export function createCustomDeckId(name: string, now: number = Date.now()): string {
  const slug = String(name || 'deck')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const ts = Math.max(0, Math.floor(now)).toString(36);
  const rand = Math.random().toString(36).slice(2, 6);
  return `${CUSTOM_DECK_ID_PREFIX}${slug || 'custom'}-${ts}-${rand}`;
}

export function sanitizeCustomDeck(
  raw: Partial<CustomDeck> | null | undefined,
  fallbackNow: number = Date.now()
): CustomDeck | null {
  if (!raw || typeof raw !== 'object') return null;
  if (!isCustomDeckId(raw.id)) return null;

  const cleanName = String(raw.name || '').trim().slice(0, 60);
  if (!cleanName && !raw.isDeleted) return null;

  const cleanIcon = String(raw.icon || '📚').trim().slice(0, 8) || '📚';
  const cleanDescription = String(raw.description || '').trim().slice(0, 200);
  const rawNew = Number(raw.dailyNewLimit);
  const rawReview = Number(raw.dailyReviewLimit);
  const dailyNewLimit = Number.isFinite(rawNew) ? Math.min(200, Math.max(0, Math.round(rawNew))) : 15;
  const dailyReviewLimit = Number.isFinite(rawReview)
    ? Math.min(9999, Math.max(0, Math.round(rawReview)))
    : 100;

  const safeFallback = Number.isFinite(fallbackNow) ? Math.round(fallbackNow) : 0;
  const createdAt =
    typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
      ? Math.round(raw.createdAt)
      : safeFallback;
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
      ? Math.round(raw.updatedAt)
      : safeFallback;

  return {
    id: raw.id,
    name: cleanName || 'Bộ từ tùy chỉnh',
    icon: cleanIcon,
    color: normalizeCustomDeckColor(raw.color),
    description: cleanDescription,
    dailyNewLimit,
    dailyReviewLimit,
    isDeleted: Boolean(raw.isDeleted),
    createdAt,
    updatedAt
  };
}
