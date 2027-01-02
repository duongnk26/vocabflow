import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildCoachSnapshotData,
  formatCoachSnapshotText
} from '../src/domain/coachExport';
import { createBackupV2Payload, parseBackupJSON } from '../src/domain/backup';
import {
  computeScaledDimensions,
  formatFileSizeVi,
  MAX_PHOTOS_PER_ASSIGNMENT
} from '../src/domain/photoProof';
import {
  buildPracticeSessionLog,
  evaluateWeeklyIeltsProgress,
  evaluateWeeklyRealTestProgress,
  getIsoWeekKeyFromStudyDate
} from '../src/domain/practiceMotivation';
import {
  buildAssignmentScoreText,
  buildExternalAssignmentSessionId,
  createStudyAssignment,
  extractCompletedExternalTasksForWeek,
  materializeWeeklyPreset,
  sanitizeStudyAssignment,
  sortAssignmentsForDisplay,
  summarizeAssignmentsForWeek,
  WEEKLY_ASSIGNMENT_PRESETS
} from '../src/domain/studyAssignments';
import { VocabFlowDB } from '../src/storage/db';
import { VocabRepository } from '../src/storage/repository';
import type { LocalPhotoProofRecord, StudyAssignment, SyncMetaRecord } from '../src/types/vocab';

const FIXED_NOW = new Date('2027-01-06T13:00:00Z').getTime(); // Wednesday 20:00 +07
const TODAY = '2027-01-06';
const THIS_WEEK = getIsoWeekKeyFromStudyDate(TODAY); // 2027-W01

async function deleteDb(name: string): Promise<void> {
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

function makeFakePhoto(
  id: string,
  assignmentId: string,
  sizeBytes: number,
  createdAt: number
): LocalPhotoProofRecord {
  const payload = new Uint8Array(Math.min(sizeBytes, 1024));
  const blob = new Blob([payload], { type: 'image/webp' });
  const thumb = new Blob([payload.slice(0, 64)], { type: 'image/webp' });
  return {
    id,
    assignmentId,
    mimeType: 'image/webp',
    width: 1280,
    height: 960,
    sizeBytes,
    blob,
    thumbnailBlob: thumb,
    createdAt
  };
}

describe('studyAssignments domain helpers', () => {
  it('creates and sanitizes assignments with sensible defaults', () => {
    const created = createStudyAssignment(
      {
        skill: 'reading',
        sourceType: 'external_book',
        bookRef: 'Cambridge 15',
        dueDate: TODAY
      },
      FIXED_NOW
    );

    expect(created.title).toBe('Cambridge 15 · Đọc');
    expect(created.submissionMode).toBe('photo_proof');
    expect(created.weekKey).toBe(THIS_WEEK);
    expect(created.status).toBe('pending');
    expect(created.isDeleted).toBe(false);

    const sanitized = sanitizeStudyAssignment(created, FIXED_NOW);
    expect(sanitized).toEqual(created);
    expect(sanitizeStudyAssignment({ invalid: true }, FIXED_NOW)).toBeNull();
  });

  it('formats numeric and manual score texts accurately', () => {
    expect(buildAssignmentScoreText({ correctCount: 17, totalCount: 40 })).toBe('17/40 (43%)');
    expect(buildAssignmentScoreText({ correctCount: 45, totalCount: 40 })).toBe('40/40 (100%)');
    expect(buildAssignmentScoreText({ manualScoreText: '  ~5.5 · 260 từ  ' })).toBe('~5.5 · 260 từ');
    expect(buildAssignmentScoreText({})).toBeUndefined();
  });

  it('sorts overdue -> due today -> upcoming -> completed', () => {
    const overdue = createStudyAssignment(
      { id: 'a-over', title: 'Quá hạn', skill: 'reading', sourceType: 'external_book', dueDate: '2027-01-04' },
      FIXED_NOW
    );
    const todayTask = createStudyAssignment(
      { id: 'a-today', title: 'Hôm nay', skill: 'listening', sourceType: 'external_book', dueDate: TODAY },
      FIXED_NOW
    );
    const upcoming = createStudyAssignment(
      { id: 'a-up', title: 'Sắp tới', skill: 'writing', sourceType: 'in_app', dueDate: '2027-01-09' },
      FIXED_NOW
    );
    const done: StudyAssignment = {
      ...createStudyAssignment(
        { id: 'a-done', title: 'Đã xong', skill: 'speaking', sourceType: 'in_app', dueDate: '2027-01-05' },
        FIXED_NOW
      ),
      status: 'completed',
      completion: {
        completedAt: FIXED_NOW,
        completedStudyDate: TODAY,
        completedWeekKey: THIS_WEEK
      }
    };

    const sorted = sortAssignmentsForDisplay([done, upcoming, todayTask, overdue], TODAY);
    expect(sorted.map((a) => a.id)).toEqual(['a-over', 'a-today', 'a-up', 'a-done']);

    const summary = summarizeAssignmentsForWeek(sorted, TODAY, THIS_WEEK);
    expect(summary.overdueCount).toBe(1);
    expect(summary.dueTodayPending).toBe(1);
    expect(summary.urgentPendingCount).toBe(2);
    expect(summary.weekCompleted).toBe(1);
    expect(summary.weekTotal).toBe(4);
  });

  it('materializes all 3 weekly presets inside Mon-Sun with 5 main sessions, Cam 18-21, answer_sheet defaults, and >=30p Cup targets', () => {
    const expectedExternalCounts: Record<string, number> = {
      phase1: 2,
      phase2: 3,
      phase3: 4
    };
    for (const preset of WEEKLY_ASSIGNMENT_PRESETS) {
      const items = materializeWeeklyPreset(preset.id, TODAY, FIXED_NOW);
      expect(items).toHaveLength(7);
      const externalItems = items.filter((it) => it.sourceType === 'external_book');
      expect(externalItems).toHaveLength(expectedExternalCounts[preset.id]);

      for (const item of items) {
        expect(item.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(getIsoWeekKeyFromStudyDate(item.dueDate)).toBe(THIS_WEEK);
      }

      for (const ext of externalItems) {
        expect(ext.targetMinutes).toBeGreaterThanOrEqual(30);
        expect(ext.bookRef).toMatch(/^Cambridge (18|19|20|21)$/);
        if (ext.skill === 'reading' || ext.skill === 'listening') {
          expect(ext.submissionMode).toBe('answer_sheet');
        } else {
          expect(ext.submissionMode).toBe('photo_proof');
        }
      }
    }
  });

  it('computes scaled dimensions and file size labels safely', () => {
    expect(computeScaledDimensions(4000, 3000, 1280)).toEqual({ width: 1280, height: 960 });
    expect(computeScaledDimensions(800, 600, 1280)).toEqual({ width: 800, height: 600 });
    expect(formatFileSizeVi(142 * 1024)).toBe('142 KB');
    expect(formatFileSizeVi(1.5 * 1024 * 1024)).toBe('1.5 MB');
  });
});

describe('external proof motivation & fairness', () => {
  it('qualifies honest Band 4.5-5.0 Cambridge scores (< 60%) and paper essays (0/0) for Weekly Cup with 0 App Star pts', () => {
    const readingLog = buildPracticeSessionLog(
      {
        id: buildExternalAssignmentSessionId('cam15-t1-r'),
        skill: 'reading',
        totalItems: 40,
        correctItems: 17,
        durationSec: 3600,
        plannedMinutes: 60,
        isExternalProof: true
      },
      { now: FIXED_NOW, rolloverHour: 4 }
    );

    expect(readingLog.qualified).toBe(true);
    expect(readingLog.accuracyPct).toBe(43);
    expect(readingLog.basePoints).toBe(0);

    const writingLog = buildPracticeSessionLog(
      {
        id: buildExternalAssignmentSessionId('paper-w-t2'),
        skill: 'writing',
        totalItems: 0,
        correctItems: 0,
        durationSec: 2400,
        plannedMinutes: 45,
        isExternalProof: true
      },
      { now: FIXED_NOW, rolloverHour: 4 }
    );

    expect(writingLog.qualified).toBe(true);
    expect(writingLog.accuracyPct).toBe(100);
    expect(writingLog.basePoints).toBe(0);
  });

  it('keeps strict in-app 60% quality gate unchanged', () => {
    const failLog = buildPracticeSessionLog(
      { skill: 'reading', totalItems: 10, correctItems: 5, durationSec: 120 },
      { now: FIXED_NOW, rolloverHour: 4 }
    );
    expect(failLog.qualified).toBe(false);
    expect(failLog.basePoints).toBe(0);
  });

  it('counts external >=30p submissions exclusively toward Weekly Real-Test Cup, not App Star 6pt ring', () => {
    const r = buildPracticeSessionLog(
      { id: 'ps_ext_1', skill: 'reading', totalItems: 40, correctItems: 18, durationSec: 1800, plannedMinutes: 40, isExternalProof: true },
      { now: FIXED_NOW, rolloverHour: 4 }
    );
    const l = buildPracticeSessionLog(
      { id: 'ps_ext_2', skill: 'listening', totalItems: 40, correctItems: 19, durationSec: 1800, plannedMinutes: 40, isExternalProof: true },
      { now: FIXED_NOW, rolloverHour: 4 }
    );
    const w = buildPracticeSessionLog(
      { id: 'ps_ext_3', skill: 'writing', totalItems: 0, correctItems: 0, durationSec: 2400, plannedMinutes: 45, isExternalProof: true },
      { now: FIXED_NOW, rolloverHour: 4 }
    );
    const shortS = buildPracticeSessionLog(
      { id: 'ps_ext_4', skill: 'reading', totalItems: 13, correctItems: 10, durationSec: 900, plannedMinutes: 20, isExternalProof: true },
      { now: FIXED_NOW, rolloverHour: 4 }
    );

    const appProgress = evaluateWeeklyIeltsProgress([r, l, w, shortS], { now: FIXED_NOW, rolloverHour: 4 });
    expect(appProgress.weeklyPoints).toBe(0);

    const cupProgress = evaluateWeeklyRealTestProgress([r, l, w, shortS], {
      now: FIXED_NOW,
      rolloverHour: 4,
      manualTarget: 3
    });
    expect(cupProgress.completedThisWeek).toBe(3);
    expect(cupProgress.goalReached).toBe(true);
    expect(cupProgress.shortSessionsThisWeek).toBe(1);
  });
});

describe('Dexie v4 upgrade, repository idempotency, local-only photos & backup', () => {
  const dbName = 'TestVocabFlow_v24_Assignments';

  beforeEach(async () => {
    await deleteDb(dbName);
  });

  it('upgrades an existing v3 database to v4 without losing records', async () => {
    const v3 = new Dexie(dbName);
    v3.version(1).stores({
      cardProgress: 'cardId, updatedAt, nextReview',
      userCustomCards: 'cardId, deck, updatedAt, isDeleted',
      reviewLogs: 'id, cardId, reviewedAt',
      meta: 'key',
      legacySnapshots: 'id'
    });
    v3.version(2).stores({
      cardProgress: 'cardId, updatedAt, nextReview',
      userCustomCards: 'cardId, deck, updatedAt, isDeleted',
      customDecks: 'id, updatedAt, isDeleted',
      reviewLogs: 'id, cardId, reviewedAt',
      meta: 'key',
      legacySnapshots: 'id'
    });
    v3.version(3).stores({
      cardProgress: 'cardId, updatedAt, nextReview',
      userCustomCards: 'cardId, deck, updatedAt, isDeleted',
      customDecks: 'id, updatedAt, isDeleted',
      reviewLogs: 'id, cardId, reviewedAt',
      practiceSessions: 'id, skill, studyDate, weekKey, completedAt',
      meta: 'key',
      legacySnapshots: 'id'
    });
    await v3.open();
    await v3.table('cardProgress').put({
      cardId: 'ielts:edu:curriculum',
      repetitions: 2,
      interval: 7,
      easeFactor: 2.5,
      nextReview: FIXED_NOW + 86_400_000,
      isNew: false,
      lastReviewed: FIXED_NOW,
      updatedAt: FIXED_NOW
    });
    await v3.table('practiceSessions').put({
      id: 'ps_legacy_1',
      skill: 'listening',
      studyDate: TODAY,
      weekKey: THIS_WEEK,
      totalItems: 10,
      correctItems: 8,
      accuracyPct: 80,
      durationSec: 180,
      qualified: true,
      basePoints: 1,
      completedAt: FIXED_NOW
    });
    v3.close();

    const dbV4 = new VocabFlowDB(dbName);
    await dbV4.open();
    expect(dbV4.verno).toBe(4);
    expect(await dbV4.cardProgress.count()).toBe(1);
    expect(await dbV4.practiceSessions.count()).toBe(1);
    expect(await dbV4.studyAssignments.count()).toBe(0);
    expect(await dbV4.localPhotoProofs.count()).toBe(0);
    dbV4.close();
  });

  it('wires external submission to Weekly IELTS + Combo Shield, stays idempotent on edit/reopen, and keeps photos strictly local-only', async () => {
    const db = new VocabFlowDB(dbName);
    await db.open();
    const repo = new VocabRepository(db);

    // Seed profile with Vocab Streak already earned today so Combo Shield triggers
    await db.meta.put({
      key: 'profile',
      stats: {
        streak: 5,
        longestStreak: 5,
        lastStudyDate: TODAY,
        todayDate: TODAY,
        todayNewStudied: 5,
        todayReviewedCount: 15,
        todayQualifyingCount: 15,
        todayDuePassCount: 10,
        streakShields: 0,
        shieldProgressDays: 13
      },
      settings: {
        accent: 'en-US',
        autoPlay: true,
        dailyNewLimit: 15,
        theme: 'system',
        dayRolloverHour: 4
      },
      updatedAt: FIXED_NOW
    });

    const extAsg = await repo.saveStudyAssignment(
      {
        title: 'Cambridge 15 · Test 1 · Reading P1–P2',
        skill: 'reading',
        sourceType: 'external_book',
        bookRef: 'Cambridge 15',
        targetMinutes: 40,
        dueDate: TODAY
      },
      FIXED_NOW
    );

    const photos = [
      makeFakePhoto('ph-1', extAsg.id, 120_000, FIXED_NOW),
      makeFakePhoto('ph-2', extAsg.id, 130_000, FIXED_NOW + 1),
      makeFakePhoto('ph-3', extAsg.id, 140_000, FIXED_NOW + 2),
      makeFakePhoto('ph-4-overflow', extAsg.id, 150_000, FIXED_NOW + 3)
    ];

    const firstSubmit = await repo.completeStudyAssignment(
      extAsg.id,
      {
        correctCount: 18,
        totalCount: 40,
        errorTags: ['T/F/NG', 'Matching Info'],
        selfReflection: 'Chậm ở đoạn Matching Info'
      },
      { newPhotos: photos, nowMs: FIXED_NOW }
    );

    // Photo hard cap of 3 enforced
    expect(firstSubmit.photoProofSummary.totalCount).toBe(MAX_PHOTOS_PER_ASSIGNMENT);
    expect(firstSubmit.assignment.completion?.photoProofIds).toHaveLength(3);
    expect(firstSubmit.assignment.completion?.scoreText).toBe('18/40 (45%)');

    // Real-Test Cup awarded independently (0 App Star pts) + Combo Shield forged (13 -> 14 -> 1 shield)
    expect(firstSubmit.rewardDelta?.isRealTest).toBe(true);
    expect(firstSubmit.rewardDelta?.pointsAdded).toBe(0);
    expect(firstSubmit.rewardDelta?.countedForRealTestCup).toBe(true);
    expect(firstSubmit.rewardDelta?.realTestAfterCount).toBe(1);
    expect(firstSubmit.rewardDelta?.comboShieldAwarded).toBe(true);
    expect(firstSubmit.rewardDelta?.comboShieldForged).toBe(true);
    expect(firstSubmit.stats.streakShields).toBe(1);

    // Sync meta ONLY tracks practiceSession id (+ profileDirty), NEVER photo proofs or assignment ids
    const syncMeta = (await db.meta.get('sync')) as SyncMetaRecord;
    expect(syncMeta.pendingPracticeSessionIds).toEqual([buildExternalAssignmentSessionId(extAsg.id)]);
    expect(syncMeta.profileDirty).toBe(true);
    expect(JSON.stringify(syncMeta)).not.toContain('ph-1');

    // Idempotency: editing score/reflection does NOT create a second session or double-award points
    const edited = await repo.completeStudyAssignment(
      extAsg.id,
      {
        correctCount: 20,
        totalCount: 40,
        errorTags: ['Matching Info']
      },
      { removedPhotoIds: ['ph-2'], nowMs: FIXED_NOW + 5000 }
    );
    expect(edited.rewardDelta).toBeNull();
    expect(edited.sessions).toHaveLength(1);
    expect(edited.assignment.completion?.scoreText).toBe('20/40 (50%)');
    expect(edited.photoProofSummary.totalCount).toBe(2);

    // Reopen + re-submit also stays strictly idempotent
    await repo.reopenStudyAssignment(extAsg.id, FIXED_NOW + 6000);
    const resubmitted = await repo.completeStudyAssignment(
      extAsg.id,
      { correctCount: 20, totalCount: 40 },
      { nowMs: FIXED_NOW + 7000 }
    );
    expect(resubmitted.rewardDelta).toBeNull();
    expect(resubmitted.sessions).toHaveLength(1);

    // Completing an in_app assignment NEVER creates a PracticeSessionLog
    const inApp = await repo.saveStudyAssignment(
      {
        title: 'Reading Micro-passage',
        skill: 'reading',
        sourceType: 'in_app',
        targetMinutes: 15,
        dueDate: TODAY
      },
      FIXED_NOW
    );
    const inAppRes = await repo.completeStudyAssignment(inApp.id, {}, { nowMs: FIXED_NOW + 8000 });
    expect(inAppRes.rewardDelta).toBeNull();
    expect(await db.practiceSessions.count()).toBe(1);

    // Backup export includes studyAssignments metadata, NEVER localPhotoProofs blobs
    const exported = await repo.exportAll();
    expect(exported.studyAssignments).toHaveLength(2);
    expect('localPhotoProofs' in exported).toBe(false);
    const payload = createBackupV2Payload(exported);
    const parsed = parseBackupJSON(JSON.stringify(payload));
    expect(parsed.studyAssignments).toHaveLength(2);

    // Coach Snapshot integration picks up completed external tasks
    const weeklyExternalTasks = extractCompletedExternalTasksForWeek(exported.studyAssignments, THIS_WEEK);
    expect(weeklyExternalTasks).toHaveLength(1);
    expect(weeklyExternalTasks[0].title).toContain('Cambridge 15');
    expect(weeklyExternalTasks[0].scoreText).toBe('20/40 (50%)');

    const snapshot = buildCoachSnapshotData({
      summary: {
        weekKey: THIS_WEEK,
        rangeLabel: '04/01–10/01',
        headline: 'Tuần tốt!',
        coachingTip: 'Giữ nhịp',
        totalReviews: 40,
        prevWeekReviews: 30,
        reviewsDelta: 10,
        activeDays: 5,
        retentionPct: 86,
        prevRetentionPct: 84,
        retentionDelta: 2,
        newlyMasteredCount: 6,
        totalMasteredCount: 50,
        currentStreak: 5,
        longestStreak: 5,
        spellingAccuracyPct: 82,
        spellingSampleCount: 12,
        activeLeechCount: 0,
        topLeechIds: [],
        topLeechWords: [],
        upcoming7dDueTotal: 30,
        upcomingPeakDay: null,
        examDaysRemaining: 160,
        habit: {
          hasEnoughData: false,
          confidence: 'low',
          peakHabitTime: null,
          recommendedReminderTime: null,
          bestRetentionWindow: null
        } as never,
        ielts: evaluateWeeklyIeltsProgress(edited.sessions, { now: FIXED_NOW, rolloverHour: 4 })
      },
      externalTasks: weeklyExternalTasks,
      now: FIXED_NOW
    });
    const text = formatCoachSnapshotText(snapshot);
    expect(text).toContain('BÀI TẬP SÁCH NGOÀI (1)');
    expect(text).toContain('Cambridge 15 · Test 1 · Reading P1–P2 — 20/40 (50%)');

    // Prune old photos removes only blobs older than 30 days and keeps assignments & scores intact
    const pruned = await repo.pruneOldPhotoProofs(30, FIXED_NOW + 40 * 86_400_000);
    expect(pruned.deletedCount).toBe(2);
    expect(pruned.photoProofSummary.totalCount).toBe(0);
    const keptAsg = await db.studyAssignments.get(extAsg.id);
    expect(keptAsg?.status).toBe('completed');
    expect(keptAsg?.completion?.scoreText).toBe('20/40 (50%)');
    expect(keptAsg?.completion?.photoProofIds).toBeUndefined();
    expect(await db.practiceSessions.count()).toBe(1);

    db.close();
  });
});
