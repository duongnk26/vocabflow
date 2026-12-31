import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  buildPracticeSessionLog,
  computeSessionRewardDelta,
  DAILY_IELTS_CAP_POINTS,
  derivePracticeHistoryFromSessions,
  evaluateWeeklyIeltsProgress,
  getIsoWeekKeyFromStudyDate,
  shiftIsoWeekKey,
  SKILL_BASE_POINTS,
  WEEKLY_IELTS_TARGET_POINTS
} from '../src/domain/practiceMotivation';
import { applyIeltsComboShieldBonus } from '../src/domain/streak';
import { VocabFlowDB } from '../src/storage/db';
import { VocabRepository } from '../src/storage/repository';
import { createEmptyPracticeHistory } from '../src/domain/practiceHub';
import type { PracticeSessionLog, UserStats } from '../src/types/vocab';

function utcMs(iso: string): number {
  return new Date(iso).getTime();
}

describe('IELTS Weekly Motivation (PA2)', () => {
  it('applies exact skill weights (1 / 1.5 / 2) and fixed 6pt weekly / 3pt daily constants', () => {
    expect(WEEKLY_IELTS_TARGET_POINTS).toBe(6);
    expect(DAILY_IELTS_CAP_POINTS).toBe(3);
    expect(SKILL_BASE_POINTS).toEqual({
      listening: 1,
      reading: 1,
      colloc: 1,
      writing: 1.5,
      speaking: 2
    });
  });

  it('enforces Quality Gate: >= 60% for quiz drills, takesCount >= 1 or duration >= 15s for speaking', () => {
    const now = utcMs('2026-12-30T10:00:00Z'); // Wed

    const failListening = buildPracticeSessionLog(
      { skill: 'listening', totalItems: 10, correctItems: 5, durationSec: 120 },
      { now }
    );
    expect(failListening.accuracyPct).toBe(50);
    expect(failListening.qualified).toBe(false);
    expect(failListening.basePoints).toBe(0);

    const passListening = buildPracticeSessionLog(
      { skill: 'listening', totalItems: 10, correctItems: 6, durationSec: 120 },
      { now }
    );
    expect(passListening.accuracyPct).toBe(60);
    expect(passListening.qualified).toBe(true);
    expect(passListening.basePoints).toBe(1);

    const passWriting = buildPracticeSessionLog(
      { skill: 'writing', totalItems: 5, correctItems: 4, durationSec: 180 },
      { now }
    );
    expect(passWriting.qualified).toBe(true);
    expect(passWriting.basePoints).toBe(1.5);

    const failSpeaking = buildPracticeSessionLog(
      { skill: 'speaking', totalItems: 1, correctItems: 0, durationSec: 10, takesCount: 0 },
      { now }
    );
    expect(failSpeaking.qualified).toBe(false);
    expect(failSpeaking.basePoints).toBe(0);

    const passSpeakingByTake = buildPracticeSessionLog(
      { skill: 'speaking', totalItems: 1, correctItems: 1, durationSec: 8, takesCount: 1 },
      { now }
    );
    expect(passSpeakingByTake.qualified).toBe(true);
    expect(passSpeakingByTake.basePoints).toBe(2);

    const passSpeakingByDuration = buildPracticeSessionLog(
      { skill: 'speaking', totalItems: 1, correctItems: 0, durationSec: 20, takesCount: 0 },
      { now }
    );
    expect(passSpeakingByDuration.qualified).toBe(true);
    expect(passSpeakingByDuration.basePoints).toBe(2);
  });

  it('caps daily counted points at 3 pts/day to prevent Sunday cramming while keeping raw history', () => {
    const wed = utcMs('2026-12-30T10:00:00Z');
    const thu = utcMs('2026-12-31T10:00:00Z');

    const s1 = buildPracticeSessionLog(
      { id: 's1', skill: 'speaking', totalItems: 1, correctItems: 1, durationSec: 60, takesCount: 1 },
      { now: wed }
    );
    const s2 = buildPracticeSessionLog(
      { id: 's2', skill: 'speaking', totalItems: 1, correctItems: 1, durationSec: 60, takesCount: 1 },
      { now: wed + 600_000 }
    );
    const evalWed = evaluateWeeklyIeltsProgress([s1, s2], { now: wed + 700_000 });
    expect(evalWed.rawWeeklyPoints).toBe(4);
    expect(evalWed.weeklyPoints).toBe(3);
    expect(evalWed.todayPointsCounted).toBe(3);
    expect(evalWed.todayCapReached).toBe(true);
    expect(evalWed.goalReached).toBe(false);

    // Extra session on capped day yields cappedOut delta
    const s3 = buildPracticeSessionLog(
      { id: 's3', skill: 'reading', totalItems: 10, correctItems: 8, durationSec: 120 },
      { now: wed + 900_000 }
    );
    const evalWedAfter = evaluateWeeklyIeltsProgress([s1, s2, s3], { now: wed + 900_000 });
    const delta = computeSessionRewardDelta(evalWed, evalWedAfter, s3);
    expect(delta.cappedOut).toBe(true);
    expect(delta.pointsAdded).toBe(0);

    // Continuing on Thursday reaches the 6pt goal cleanly
    const s4 = buildPracticeSessionLog(
      { id: 's4', skill: 'writing', totalItems: 10, correctItems: 8, durationSec: 180 },
      { now: thu }
    );
    const s5 = buildPracticeSessionLog(
      { id: 's5', skill: 'writing', totalItems: 10, correctItems: 8, durationSec: 180 },
      { now: thu + 600_000 }
    );
    const evalThu = evaluateWeeklyIeltsProgress([s1, s2, s3, s4, s5], { now: thu + 700_000 });
    expect(evalThu.weeklyPoints).toBe(6);
    expect(evalThu.goalReached).toBe(true);
    expect(evalThu.activeDaysThisWeek).toBe(2);
  });

  it('tracks 4-skill balance excluding colloc and sets rewardTier accurately', () => {
    const mon = utcMs('2026-12-28T10:00:00Z');
    const tue = utcMs('2026-12-29T10:00:00Z');
    const wed = utcMs('2026-12-30T10:00:00Z');

    const sessions: PracticeSessionLog[] = [
      buildPracticeSessionLog({ id: 'l', skill: 'listening', totalItems: 10, correctItems: 8, durationSec: 120 }, { now: mon }),
      buildPracticeSessionLog({ id: 'r', skill: 'reading', totalItems: 10, correctItems: 8, durationSec: 120 }, { now: mon + 1000 }),
      buildPracticeSessionLog({ id: 'c', skill: 'colloc', totalItems: 10, correctItems: 8, durationSec: 120 }, { now: mon + 2000 }),
      buildPracticeSessionLog({ id: 'w', skill: 'writing', totalItems: 10, correctItems: 8, durationSec: 180 }, { now: tue })
    ];

    const partial = evaluateWeeklyIeltsProgress(sessions, { now: tue + 1000 });
    expect(partial.coreSkillsCount).toBe(3);
    expect(partial.allFourSkillsBalanced).toBe(false);
    expect(partial.rewardTier).toBe('none');

    const speaking = buildPracticeSessionLog(
      { id: 'sp', skill: 'speaking', totalItems: 1, correctItems: 1, durationSec: 45, takesCount: 1 },
      { now: wed }
    );
    const full = evaluateWeeklyIeltsProgress([...sessions, speaking], { now: wed + 1000 });
    expect(full.weeklyPoints).toBe(6.5);
    expect(full.coreSkillsCount).toBe(4);
    expect(full.allFourSkillsBalanced).toBe(true);
    expect(full.rewardTier).toBe('balanced_master');
  });

  it('computes consecutive weekly streak across ISO week and year boundaries', () => {
    expect(shiftIsoWeekKey('2026-W53', 1)).toBe('2027-W01');
    expect(shiftIsoWeekKey('2027-W01', -1)).toBe('2026-W53');
    expect(getIsoWeekKeyFromStudyDate('2026-12-31')).toBe('2026-W53');

    const sessions: PracticeSessionLog[] = [
      // 2026-W52 (6 pts across 3 days)
      buildPracticeSessionLog({ id: 'w52a', skill: 'speaking', totalItems: 1, correctItems: 1, durationSec: 30, takesCount: 1 }, { now: utcMs('2026-12-21T10:00:00Z') }),
      buildPracticeSessionLog({ id: 'w52b', skill: 'speaking', totalItems: 1, correctItems: 1, durationSec: 30, takesCount: 1 }, { now: utcMs('2026-12-22T10:00:00Z') }),
      buildPracticeSessionLog({ id: 'w52c', skill: 'speaking', totalItems: 1, correctItems: 1, durationSec: 30, takesCount: 1 }, { now: utcMs('2026-12-23T10:00:00Z') }),
      // 2026-W53 (6 pts across 3 days)
      buildPracticeSessionLog({ id: 'w53a', skill: 'speaking', totalItems: 1, correctItems: 1, durationSec: 30, takesCount: 1 }, { now: utcMs('2026-12-28T10:00:00Z') }),
      buildPracticeSessionLog({ id: 'w53b', skill: 'speaking', totalItems: 1, correctItems: 1, durationSec: 30, takesCount: 1 }, { now: utcMs('2026-12-29T10:00:00Z') }),
      buildPracticeSessionLog({ id: 'w53c', skill: 'speaking', totalItems: 1, correctItems: 1, durationSec: 30, takesCount: 1 }, { now: utcMs('2026-12-30T10:00:00Z') })
    ];

    // Still active at end of 2026-W53
    const endOfW53 = evaluateWeeklyIeltsProgress(sessions, { now: utcMs('2026-12-31T10:00:00Z') });
    expect(endOfW53.weeklyStreak).toBe(2);

    // On Monday morning of 2027-W01 (before practicing this week), streak is preserved at 2
    const mondayW01 = evaluateWeeklyIeltsProgress(sessions, { now: utcMs('2027-01-04T10:00:00Z') });
    expect(mondayW01.currentWeekKey).toBe('2027-W01');
    expect(mondayW01.goalReached).toBe(false);
    expect(mondayW01.weeklyStreak).toBe(2);
  });

  it('awards Combo Shield Bonus at most once per day and forges shield at 14 progress days', () => {
    const stats: UserStats = {
      streak: 10,
      longestStreak: 10,
      lastStudyDate: '2026-12-31',
      todayDate: '2026-12-31',
      todayNewStudied: 0,
      todayReviewedCount: 15,
      todayQualifyingCount: 15,
      streakShields: 0,
      shieldProgressDays: 13
    };

    const first = applyIeltsComboShieldBonus(stats, '2026-12-31');
    expect(first.awarded).toBe(true);
    expect(first.forgedShield).toBe(true);
    expect(first.stats.streakShields).toBe(1);
    expect(first.stats.shieldProgressDays).toBe(0);
    expect(first.stats.lastComboBonusDate).toBe('2026-12-31');

    // Second call same day does NOT award again
    const second = applyIeltsComboShieldBonus(first.stats, '2026-12-31');
    expect(second.awarded).toBe(false);

    // Next day with full shield (1/1) also does NOT over-forge
    const nextDay = applyIeltsComboShieldBonus(
      { ...first.stats, lastStudyDate: '2027-01-01', todayDate: '2027-01-01' },
      '2027-01-01'
    );
    expect(nextDay.awarded).toBe(false);
  });

  it('persists practiceSessions in Dexie v3 and queues sync dirty IDs', async () => {
    const testDb = new VocabFlowDB(`test_motivation_${Date.now()}_${Math.random()}`);
    const repo = new VocabRepository(testDb);
    const now = utcMs('2026-12-31T10:00:00Z');

    await testDb.meta.put({
      key: 'profile',
      stats: {
        streak: 5,
        longestStreak: 5,
        lastStudyDate: '2026-12-31',
        todayDate: '2026-12-31',
        todayNewStudied: 0,
        todayReviewedCount: 15,
        todayQualifyingCount: 15,
        streakShields: 0,
        shieldProgressDays: 2
      },
      settings: {
        accent: 'en-US',
        autoPlay: false,
        dailyNewLimit: 15,
        theme: 'system'
      },
      updatedAt: now
    });

    const result = await repo.recordPracticeSession(
      { skill: 'writing', totalItems: 5, correctItems: 4, durationSec: 150 },
      now
    );

    expect(result.session.qualified).toBe(true);
    expect(result.session.basePoints).toBe(1.5);
    expect(result.rewardDelta.comboShieldAwarded).toBe(true);
    expect(result.stats.shieldProgressDays).toBe(3);

    const syncMeta = await testDb.meta.get('sync');
    expect(syncMeta && 'pendingPracticeSessionIds' in syncMeta ? syncMeta.pendingPracticeSessionIds : []).toContain(
      result.session.id
    );

    const history = derivePracticeHistoryFromSessions(result.sessions, createEmptyPracticeHistory());
    expect(history.writing.sessionsCount).toBe(1);
    expect(history.writing.lastPracticedDate).toBe('2026-12-31');

    await testDb.delete();
  });
});
