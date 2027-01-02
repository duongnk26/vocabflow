import { sanitizeCardProgress, toSafeInt } from '../../server/syncLogic';
import type { StaticCatalog } from '../data/catalogCore';
import { getLoadedCatalog } from '../data/catalogLoader';
import { migrateV1PayloadToV2 } from '../storage/migration';
import type {
  BackupV2Payload,
  CardProgress,
  CustomDeck,
  LegacyV1State,
  PracticeSessionLog,
  Rating,
  ReviewLog,
  StudyAssignment,
  UserCustomCard,
  UserSettings,
  UserStats
} from '../types/vocab';
import { sanitizeCustomDeck } from './customDecks';
import { getLocalDateStr } from './date';
import { sanitizeLexicalEnrichment } from './lexical';
import { sanitizeStudyAssignment } from './studyAssignments';

export interface ParsedBackup {
  version: 1 | 2;
  stats: UserStats;
  settings: UserSettings;
  progress: CardProgress[];
  customCards: UserCustomCard[];
  customDecks: CustomDeck[];
  reviewLogs: ReviewLog[];
  practiceSessions?: PracticeSessionLog[];
  studyAssignments?: StudyAssignment[];
  totalWordCount: number;
  exportedAt?: string;
}

export function createBackupV2Payload(data: {
  stats: UserStats;
  settings: UserSettings;
  progress: CardProgress[];
  customCards: UserCustomCard[];
  customDecks?: CustomDeck[];
  reviewLogs: ReviewLog[];
  practiceSessions?: PracticeSessionLog[];
  studyAssignments?: StudyAssignment[];
}): BackupV2Payload {
  return {
    app: 'VocabFlow',
    version: 2,
    exportedAt: new Date().toISOString(),
    data
  };
}

export async function exportBackupJSON(
  payload: BackupV2Payload,
  onStatus?: (msg: string) => void
): Promise<void> {
  const jsonStr = JSON.stringify(payload, null, 2);
  const fileName = `VocabFlow_Backup_${getLocalDateStr()}.json`;
  const file = new File([jsonStr], fileName, { type: 'application/json' });

  if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        files: [file],
        title: 'Sao lưu từ vựng VocabFlow',
        text: `File sao lưu VocabFlow (v2) ngày ${getLocalDateStr()}`
      });
      onStatus?.('Đã mở bảng chia sẻ file sao lưu!');
      return;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      console.warn('Web Share fallback to download:', err);
    }
  }

  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  onStatus?.(`Đã tải xuống ${fileName}`);
}

/**
 * Parse BOTH v2 backup JSON and legacy v1 backup JSON (including raw `{ cards: [...] }`).
 */
export function parseBackupJSON(
  rawText: string,
  catalog: StaticCatalog = getLoadedCatalog(),
  now: number = Date.now()
): ParsedBackup {
  const parsed = JSON.parse(rawText) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('File JSON không hợp lệ.');
  }

  // Case 1: v2 format
  if (
    parsed.version === 2 &&
    parsed.data &&
    typeof parsed.data === 'object' &&
    Array.isArray((parsed.data as Record<string, unknown>).progress) &&
    Array.isArray((parsed.data as Record<string, unknown>).customCards)
  ) {
    const data = parsed.data as BackupV2Payload['data'];
    const deletedCatalogIds = new Set(
      data.customCards.filter((c) => c.isOverride && c.isDeleted).map((c) => c.cardId)
    );
    const nonOverrideCustomCount = data.customCards.filter((c) => !c.isOverride && !c.isDeleted).length;
    const totalWordCount = catalog.allCards.length - deletedCatalogIds.size + nonOverrideCustomCount;

    const normalizedProgress = data.progress
      .filter((p): p is CardProgress => Boolean(p && p.cardId))
      .map((p) => sanitizeCardProgress(p, now));

    const normalizedCustomCards = data.customCards.map((c) => {
      const lexical = sanitizeLexicalEnrichment(c);
      return {
        ...c,
        ...lexical,
        createdAt: toSafeInt(c.createdAt, now, 0),
        updatedAt: toSafeInt(c.updatedAt, now, 0)
      };
    });

    const normalizedCustomDecks = Array.isArray(data.customDecks)
      ? data.customDecks
          .map((d) => sanitizeCustomDeck(d, now))
          .filter((d): d is CustomDeck => Boolean(d))
      : [];

    const normalizedReviewLogs = Array.isArray(data.reviewLogs)
      ? data.reviewLogs
          .filter((l): l is ReviewLog => Boolean(l && l.id && l.cardId))
          .map((l) => ({
            ...l,
            rating: toSafeInt(l.rating, 3, 1, 4) as Rating,
            reviewedAt: toSafeInt(l.reviewedAt, now, 0)
          }))
      : [];

    const normalizedPracticeSessions = Array.isArray(data.practiceSessions)
      ? data.practiceSessions
          .filter((s): s is PracticeSessionLog => Boolean(s && s.id))
          .map((s) => ({
            ...s,
            totalItems: toSafeInt(s.totalItems, 0, 0),
            correctItems: toSafeInt(s.correctItems, 0, 0),
            accuracyPct: toSafeInt(s.accuracyPct, 0, 0, 100),
            durationSec: toSafeInt(s.durationSec, 0, 0),
            completedAt: toSafeInt(s.completedAt, now, 0)
          }))
      : [];

    const normalizedStudyAssignments = Array.isArray(data.studyAssignments)
      ? data.studyAssignments
          .map((a) => sanitizeStudyAssignment(a, now))
          .filter((a): a is StudyAssignment => Boolean(a))
      : undefined;

    return {
      version: 2,
      stats: data.stats,
      settings: data.settings,
      progress: normalizedProgress,
      customCards: normalizedCustomCards,
      customDecks: normalizedCustomDecks,
      reviewLogs: normalizedReviewLogs,
      practiceSessions: normalizedPracticeSessions,
      ...(normalizedStudyAssignments !== undefined
        ? { studyAssignments: normalizedStudyAssignments }
        : {}),
      totalWordCount: Math.max(0, totalWordCount),
      exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : undefined
    };
  }

  // Case 2: v1 format ({ app, version: 1, data: { cards } }) or raw ({ cards: [...] })
  const v1Data =
    parsed.data &&
    typeof parsed.data === 'object' &&
    Array.isArray((parsed.data as Record<string, unknown>).cards)
      ? (parsed.data as LegacyV1State)
      : Array.isArray(parsed.cards)
        ? (parsed as unknown as LegacyV1State)
        : null;

  if (!v1Data) {
    throw new Error('File JSON không hợp lệ hoặc không đúng định dạng VocabFlow.');
  }

  const migrated = migrateV1PayloadToV2(v1Data, catalog, now);
  return {
    version: 1,
    stats: migrated.stats,
    settings: migrated.settings,
    progress: migrated.progress,
    customCards: migrated.customCards,
    customDecks: [],
    reviewLogs: [],
    practiceSessions: [],
    totalWordCount: v1Data.cards.length,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : undefined
  };
}
