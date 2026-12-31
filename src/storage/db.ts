import Dexie, { type Table } from 'dexie';
import type {
  CardProgress,
  CustomDeck,
  LegacySnapshotRecord,
  MigrationMetaRecord,
  PracticeSessionLog,
  ReviewLog,
  SyncMetaRecord,
  UserCustomCard,
  UserProfileRecord
} from '../types/vocab';

export const V2_DB_NAME = 'VocabFlowDB_v2';

export type MetaRecord = UserProfileRecord | MigrationMetaRecord | SyncMetaRecord;

export class VocabFlowDB extends Dexie {
  cardProgress!: Table<CardProgress, string>;
  userCustomCards!: Table<UserCustomCard, string>;
  customDecks!: Table<CustomDeck, string>;
  reviewLogs!: Table<ReviewLog, string>;
  practiceSessions!: Table<PracticeSessionLog, string>;
  meta!: Table<MetaRecord, MetaRecord['key']>;
  legacySnapshots!: Table<LegacySnapshotRecord, string>;

  constructor(dbName: string = V2_DB_NAME) {
    super(dbName);
    this.version(1).stores({
      cardProgress: 'cardId, updatedAt, nextReview',
      userCustomCards: 'cardId, deck, updatedAt, isDeleted',
      reviewLogs: 'id, cardId, reviewedAt',
      meta: 'key',
      legacySnapshots: 'id'
    });
    this.version(2).stores({
      cardProgress: 'cardId, updatedAt, nextReview',
      userCustomCards: 'cardId, deck, updatedAt, isDeleted',
      customDecks: 'id, updatedAt, isDeleted',
      reviewLogs: 'id, cardId, reviewedAt',
      meta: 'key',
      legacySnapshots: 'id'
    });
    this.version(3).stores({
      cardProgress: 'cardId, updatedAt, nextReview',
      userCustomCards: 'cardId, deck, updatedAt, isDeleted',
      customDecks: 'id, updatedAt, isDeleted',
      reviewLogs: 'id, cardId, reviewedAt',
      practiceSessions: 'id, skill, studyDate, weekKey, completedAt',
      meta: 'key',
      legacySnapshots: 'id'
    });
  }
}

export const db = new VocabFlowDB();
