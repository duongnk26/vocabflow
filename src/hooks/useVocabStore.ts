import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createBackupV2Payload, exportBackupJSON, parseBackupJSON, type ParsedBackup } from '../domain/backup';
import { createDefaultStats, DEFAULT_DAY_ROLLOVER_HOUR, getStudyDateStr } from '../domain/date';
import {
  evaluateStreakStatus,
  type StreakMilestone
} from '../domain/streak';
import {
  buildPracticeQueue,
  buildStudyQueue,
  getDeckLimits,
  inferDeck
} from '../domain/deckHelpers';
import { isBuiltInDeckId, isCustomDeckId } from '../domain/customDecks';
import { isDeckLoaded } from '../data/catalogLoader';
import type { ParsedImportRow } from '../domain/importParser';
import { formatOAuthErrorMessage, parseOAuthRedirect } from '../domain/oauth';
import { normalizeNotificationSettings } from '../domain/notificationSchedule';
import { analyzeStudyHabit, circularMinutesDiff } from '../domain/studyHabit';
import { syncAppBadge } from '../domain/pushClient';
import { configureTts, preloadVoices } from '../domain/tts';
import { DEFAULT_SETTINGS } from '../storage/migration';
import {
  createEmptyPhotoProofSummary,
  LAST_DECK_STORAGE_KEY,
  ONBOARDING_DONE_STORAGE_KEY,
  repository,
  type AssignmentCompletionInput,
  type ReviewUndoSnapshot
} from '../storage/repository';
import type { OnboardingChoice } from '../components/OnboardingModal';
import { authClient, fetchServerHealth, syncEngine } from '../storage/syncEngine';
import { readPracticeHistory } from '../domain/practiceHub';
import {
  derivePracticeHistoryFromSessions,
  evaluateWeeklyIeltsProgress,
  evaluateWeeklyRealTestProgress,
  formatPointsVi,
  type PracticeSessionInput,
  type PracticeSessionRewardDelta
} from '../domain/practiceMotivation';
import { ASSIGNMENT_SKILL_META, type CreateStudyAssignmentInput } from '../domain/studyAssignments';
import type { ReadingKeyVocab } from '../domain/readingPassage';
import type {
  ConcreteStudyMode,
  CustomDeck,
  DeckId,
  EffectiveCard,
  LocalPhotoProofRecord,
  LocalPhotoProofSummary,
  MigrationMetaRecord,
  PracticeSessionLog,
  Rating,
  ReviewAttemptMeta,
  ReviewLog,
  StudyAssignment,
  UserSettings,
  UserStats
} from '../types/vocab';
import type { SaveIndicatorState } from '../components/Header';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  image?: string | null;
}

function readLastDeckFromStorage(): DeckId | null {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(LAST_DECK_STORAGE_KEY) : null;
    if (isBuiltInDeckId(saved) || isCustomDeckId(saved)) {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeLastDeckToStorage(deck: DeckId): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LAST_DECK_STORAGE_KEY, deck);
    }
  } catch {
    // ignore storage errors
  }
}

export function useVocabStore(showToast: (msg: string) => void) {
  const [ready, setReady] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [cards, setCards] = useState<EffectiveCard[]>([]);
  const [customDecks, setCustomDecks] = useState<CustomDeck[]>([]);
  const [stats, setStats] = useState<UserStats>(() => createDefaultStats());
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [reviewLogs, setReviewLogs] = useState<ReviewLog[]>([]);
  const [practiceSessions, setPracticeSessions] = useState<PracticeSessionLog[]>([]);
  const [studyAssignments, setStudyAssignments] = useState<StudyAssignment[]>([]);
  const [photoProofSummary, setPhotoProofSummary] = useState<LocalPhotoProofSummary>(
    createEmptyPhotoProofSummary
  );
  const [isPersisted, setIsPersisted] = useState(false);
  const [migrationMeta, setMigrationMeta] = useState<MigrationMetaRecord | null>(null);

  // Study session state
  const [studyDeckFilter, setStudyDeckFilter] = useState<DeckId>(
    () => readLastDeckFromStorage() ?? 'grade11'
  );
  const [studyUnitFilter, setStudyUnitFilter] = useState('all');
  const [extraNewCount, setExtraNewCount] = useState(0);
  const [practiceMode, setPracticeMode] = useState(false);
  const [practiceTargetIds, setPracticeTargetIds] = useState<string[] | null>(null);
  const [practiceLabel, setPracticeLabel] = useState<string | null>(null);
  const [practiceForcedMode, setPracticeForcedMode] = useState<ConcreteStudyMode | null>(null);
  const [practiceDismissedIds, setPracticeDismissedIds] = useState<string[]>([]);
  const [sessionCompleted, setSessionCompleted] = useState(0);
  const [reviewAttemptSeq, setReviewAttemptSeq] = useState(0);
  const [undoStack, setUndoStack] = useState<ReviewUndoSnapshot[]>([]);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Save & Cloud Sync state
  const [saveState, setSaveState] = useState<SaveIndicatorState>('saved_local');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [cloudConfigured, setCloudConfigured] = useState<boolean | null>(null);
  const [googleAuthEnabled, setGoogleAuthEnabled] = useState(false);
  const [pushConfigured, setPushConfigured] = useState<boolean | null>(null);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);

  const userRef = useRef<AuthUser | null>(null);
  userRef.current = user;

  const applyThemeToDocument = useCallback((theme: UserSettings['theme']) => {
    try {
      localStorage.setItem('vocabflow_theme_pref', theme);
    } catch {
      // ignore storage errors
    }
    const isDark =
      theme === 'dark' ||
      (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', isDark);
  }, []);

  const refreshFromRepo = useCallback(async () => {
    const hydrated = await repository.loadHydrated(undefined, isPersisted);
    setCards(hydrated.cards);
    setCustomDecks(hydrated.customDecks);
    setStats(hydrated.stats);
    setSettings(hydrated.settings);
    setReviewLogs(hydrated.reviewLogs);
    setPracticeSessions(hydrated.practiceSessions);
    setStudyAssignments(hydrated.studyAssignments);
    setPhotoProofSummary(hydrated.photoProofSummary);
    setMigrationMeta(hydrated.migrationMeta);
    setLastSyncedAt(hydrated.syncMeta.lastSyncedAt);
    setSyncError(hydrated.syncMeta.lastError);
    applyThemeToDocument(hydrated.settings.theme);
  }, [applyThemeToDocument, isPersisted]);

  const performSync = useCallback(
    async (userId: string, mode: 'delta' | 'full_claim' = 'delta') => {
      setIsSyncing(true);
      setSaveState('syncing');
      const res = await syncEngine.syncNow(userId, mode);
      setIsSyncing(false);

      if (res.ok) {
        const cleanup = await repository.cleanupLegacyPlaceholders();
        setLastSyncedAt(res.serverTime ?? Date.now());
        setSyncError(null);
        setSaveState('synced');
        await refreshFromRepo();
        if (cleanup.cleanedCount > 0) {
          syncEngine.scheduleSync(userId, (followUp) => {
            if (followUp.ok) {
              setLastSyncedAt(followUp.serverTime ?? Date.now());
              setSyncError(null);
              setSaveState('synced');
            }
          });
        }
      } else {
        setSyncError(res.error || null);
        setSaveState(navigator.onLine ? 'error' : 'offline_pending');
      }
      return res;
    },
    [refreshFromRepo]
  );

  // Boot local-first DB immediately (never blocked by network/auth)
  useEffect(() => {
    let active = true;
    preloadVoices();

    const oauthState = parseOAuthRedirect(window.location.href);
    if (oauthState.cleanUrl !== null) {
      window.history.replaceState({}, '', oauthState.cleanUrl);
    }
    if (oauthState.errorCode) {
      showToast(formatOAuthErrorMessage(oauthState.errorCode));
    }

    (async () => {
      try {
        const storedDeck = readLastDeckFromStorage();
        const hydrated = await repository.init(storedDeck ?? undefined);
        if (!active) return;
        setCards(hydrated.cards);
        setCustomDecks(hydrated.customDecks);
        setStats(hydrated.stats);
        setSettings(hydrated.settings);
        setReviewLogs(hydrated.reviewLogs);
        setPracticeSessions(hydrated.practiceSessions);
        setStudyAssignments(hydrated.studyAssignments);
        setPhotoProofSummary(hydrated.photoProofSummary);
        setIsPersisted(hydrated.isPersisted);
        setMigrationMeta(hydrated.migrationMeta);
        setLastSyncedAt(hydrated.syncMeta.lastSyncedAt);
        setSyncError(hydrated.syncMeta.lastError);
        setNeedsOnboarding(hydrated.needsOnboarding);
        if (!storedDeck && hydrated.settings.defaultDeck) {
          setStudyDeckFilter(hydrated.settings.defaultDeck);
        }
        applyThemeToDocument(hydrated.settings.theme);
        configureTts({ audioSource: hydrated.settings.audioSource ?? 'online_first' });
        setReady(true);

        if (!hydrated.needsOnboarding) {
          const scheduleIdlePrefetch = () => {
            void repository.ensureFullCatalog().then(async () => {
              if (!active) return;
              const full = await repository.loadHydrated(undefined, hydrated.isPersisted, false);
              if (active) setCards(full.cards);
            });
          };
          if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
            (window as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback(
              scheduleIdlePrefetch,
              { timeout: 2500 }
            );
          } else {
            setTimeout(scheduleIdlePrefetch, 1500);
          }
        }

        if (hydrated.migration.ran && hydrated.migration.source !== 'fresh') {
          showToast(
            `Đã chuyển dữ liệu an toàn từ v1 (${hydrated.stats.streak} ngày streak)!`
          );
        }

        // Background health & session check
        const health = await fetchServerHealth();
        if (!active || !health) return;
        setCloudConfigured(health.dbConfigured);
        setGoogleAuthEnabled(health.googleAuthEnabled);
        setPushConfigured(health.pushConfigured ?? false);
        setVapidPublicKey(health.vapidPublicKey ?? null);

        if (health.dbConfigured) {
          const sessionRes = await authClient.getSession();
          if (!active) return;
          const sessUser = sessionRes?.data?.user;
          if (sessUser?.id) {
            setUser({
              id: sessUser.id,
              email: sessUser.email,
              name: sessUser.name,
              image: sessUser.image ?? null
            });
            const syncRes = await performSync(sessUser.id, 'delta');
            if (active && oauthState.provider === 'google') {
              showToast(
                syncRes.ok
                  ? 'Đăng nhập Google & đồng bộ Cloud thành công!'
                  : 'Đã đăng nhập Google!'
              );
            }
          }
        }
      } catch (err) {
        console.error('Boot error:', err);
        setSaveState('error');
        setReady(true);
      }
    })();

    return () => {
      active = false;
      syncEngine.cancelScheduled();
    };
  }, []);

  // Re-sync automatically when coming back online or refocusing tab
  useEffect(() => {
    const onOnline = () => {
      if (userRef.current) {
        void performSync(userRef.current.id, 'delta');
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && userRef.current && navigator.onLine) {
        void performSync(userRef.current.id, 'delta');
      }
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [performSync]);

  const queueBackgroundSync = useCallback(() => {
    if (!userRef.current) {
      setSaveState('saved_local');
      return;
    }
    if (!navigator.onLine) {
      setSaveState('offline_pending');
      return;
    }
    setSaveState('saved_local');
    syncEngine.scheduleSync(userRef.current.id, (res) => {
      if (res.ok) {
        setLastSyncedAt(res.serverTime ?? Date.now());
        setSyncError(null);
        setSaveState('synced');
        if (res.pulledRemoteChanges) {
          void refreshFromRepo();
        }
      } else {
        setSyncError(res.error || null);
        setSaveState(navigator.onLine ? 'error' : 'offline_pending');
      }
    });
  }, [refreshFromRepo]);

  // Derived hardcore streak evaluation
  const rolloverHour = settings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const streakEval = useMemo(
    () => evaluateStreakStatus(stats, cards, new Date(nowTick), rolloverHour),
    [stats, cards, nowTick, rolloverHour]
  );

  const weeklyIeltsEval = useMemo(
    () => evaluateWeeklyIeltsProgress(practiceSessions, { now: nowTick, rolloverHour }),
    [practiceSessions, nowTick, rolloverHour]
  );

  const weeklyRealTestEval = useMemo(
    () =>
      evaluateWeeklyRealTestProgress(practiceSessions, {
        now: nowTick,
        rolloverHour,
        examDate: settings.examDate,
        manualTarget: settings.weeklyRealTestTarget
      }),
    [practiceSessions, nowTick, rolloverHour, settings.examDate, settings.weeklyRealTestTarget]
  );

  const practiceHistory = useMemo(
    () => derivePracticeHistoryFromSessions(practiceSessions, readPracticeHistory()),
    [practiceSessions]
  );

  // Live day-rollover reconciliation (consumes shield / detects debt / resets expired streak)
  const currentStudyDateStr = getStudyDateStr(new Date(nowTick), rolloverHour);
  useEffect(() => {
    if (!ready) return;
    if (stats.todayDate === currentStudyDateStr) return;
    let active = true;
    void repository.reconcileToday(nowTick).then((res) => {
      if (!active || !res.changed) return;
      setStats(res.stats);
      if (res.shieldConsumedYesterday || res.streakBroken) {
        queueBackgroundSync();
      }
    });
    return () => {
      active = false;
    };
  }, [ready, currentStudyDateStr, stats.todayDate, nowTick, queueBackgroundSync]);

  // Sync PWA App Icon Badge with due cards (respecting user preference)
  const normalizedNotif = useMemo(
    () => normalizeNotificationSettings(settings.notifications),
    [settings.notifications]
  );
  const appBadgeEnabled = normalizedNotif.appBadgeEnabled;
  useEffect(() => {
    if (!ready) return;
    void syncAppBadge(streakEval.unresolvedDueTodayCount, appBadgeEnabled);
  }, [ready, streakEval.unresolvedDueTodayCount, appBadgeEnabled]);

  // Auto-adapt daily reminder time when user opts into smartReminderAuto and 14-day habit has high confidence
  const lastAutoAdjustedTimeRef = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || !normalizedNotif.smartReminderAuto || reviewLogs.length < 15) return;
    const habit = analyzeStudyHabit(reviewLogs, {
      timezone: normalizedNotif.timezone,
      rolloverHour,
      quietHoursEnabled: normalizedNotif.quietHoursEnabled,
      quietHoursStart: normalizedNotif.quietHoursStart,
      quietHoursEnd: normalizedNotif.quietHoursEnd
    });
    if (
      !habit.hasEnoughData ||
      habit.confidence !== 'high' ||
      !habit.recommendedReminderTime ||
      habit.recommendedReminderTime === lastAutoAdjustedTimeRef.current
    ) {
      return;
    }
    if (circularMinutesDiff(normalizedNotif.dailyReminderTime, habit.recommendedReminderTime) < 30) {
      return;
    }

    lastAutoAdjustedTimeRef.current = habit.recommendedReminderTime;
    const nextSettings: UserSettings = {
      ...settings,
      notifications: {
        ...normalizedNotif,
        dailyReminderTime: habit.recommendedReminderTime
      }
    };
    setSettings(nextSettings);
    void repository.saveSettings(nextSettings).then(() => {
      queueBackgroundSync();
    });
  }, [ready, normalizedNotif, reviewLogs, rolloverHour, settings, queueBackgroundSync]);

  // Derived study queue (Anki-style intraday learning + review + new)
  const queueResult = useMemo(() => {
    if (practiceMode) {
      const dismissed = new Set(practiceDismissedIds);
      let practiceAll: EffectiveCard[];
      if (practiceTargetIds && practiceTargetIds.length > 0) {
        const byId = new Map(cards.map((c) => [c.id, c]));
        practiceAll = practiceTargetIds
          .map((id) => byId.get(id))
          .filter((c): c is EffectiveCard => Boolean(c));
      } else {
        practiceAll = buildPracticeQueue(
          cards,
          studyDeckFilter,
          studyUnitFilter,
          35,
          nowTick,
          rolloverHour
        );
      }
      const remaining = practiceAll.filter((c) => !dismissed.has(c.id));
      return {
        queue: remaining,
        nextLearningDueAt: null,
        dueLearningCount: 0,
        dueReviewCount: remaining.length,
        newInQueueCount: 0
      };
    }

    const deckLimits = getDeckLimits(settings, studyDeckFilter, customDecks);
    const todayNewForDeck = stats.todayNewByDeck?.[studyDeckFilter] ?? 0;
    const todayReviewedForDeck = stats.todayReviewedByDeck?.[studyDeckFilter] ?? 0;

    return buildStudyQueue({
      cards,
      deckFilter: studyDeckFilter,
      unitFilter: studyUnitFilter,
      dailyNewLimit: deckLimits.dailyNewLimit,
      dailyReviewLimit: deckLimits.dailyReviewLimit,
      todayNewStudied: todayNewForDeck,
      todayReviewedCount: todayReviewedForDeck,
      extraNewCount,
      learnAheadMinutes: settings.learnAheadMinutes,
      newCardOrder: settings.newCardOrder,
      reviewOrder: settings.reviewOrder,
      rolloverHour,
      now: nowTick
    });
  }, [
    cards,
    customDecks,
    studyDeckFilter,
    studyUnitFilter,
    settings,
    stats.todayNewByDeck,
    stats.todayReviewedByDeck,
    extraNewCount,
    practiceMode,
    practiceTargetIds,
    practiceDismissedIds,
    nowTick
  ]);

  // Safeguard: if active studyDeckFilter is a custom deck that was deleted (locally or via sync), fall back safely
  useEffect(() => {
    if (!ready) return;
    if (!isCustomDeckId(studyDeckFilter)) return;
    if (customDecks.some((d) => d.id === studyDeckFilter)) return;
    const fallback: DeckId =
      settings.defaultDeck &&
      (isBuiltInDeckId(settings.defaultDeck) ||
        customDecks.some((d) => d.id === settings.defaultDeck))
        ? settings.defaultDeck
        : 'ielts4to6';
    writeLastDeckToStorage(fallback);
    setStudyDeckFilter(fallback);
    setStudyUnitFilter('all');
  }, [ready, studyDeckFilter, customDecks, settings.defaultDeck]);

  const studyQueue = queueResult.queue;
  const currentCard = studyQueue[0] || null;

  // Lightweight timer: wake up when an intraday learning card becomes due or every 60s for day rollover
  useEffect(() => {
    const now = Date.now();
    const nextLearning = queueResult.nextLearningDueAt;
    let delayMs = 60_000;
    if (nextLearning && nextLearning > now) {
      delayMs = Math.min(delayMs, Math.max(1_000, nextLearning - now + 250));
    }
    const timer = setTimeout(() => setNowTick(Date.now()), delayMs);
    return () => clearTimeout(timer);
  }, [queueResult.nextLearningDueAt, nowTick]);

  const announceStreakMilestone = useCallback(
    (milestone: StreakMilestone, nextStreak: number) => {
      if (milestone === 'earned_daily_and_shield') {
        showToast(`🔥 Đạt chuỗi ${nextStreak} ngày & 🛡️ rèn thành công Khiên kỷ luật (tối đa 1)!`);
      } else if (milestone === 'rescued_debt') {
        showToast(`⚡ Cứu chuỗi thành công! Chuỗi đã lên ${nextStreak} ngày (hồi chiêu trả nợ 14 ngày).`);
      } else if (milestone === 'earned_daily') {
        showToast(`🔥 Hoàn thành mục tiêu hôm nay! Chuỗi hiện tại: ${nextStreak} ngày.`);
      }
    },
    [showToast]
  );

  const rateCard = useCallback(
    async (rating: Rating, meta?: ReviewAttemptMeta) => {
      if (!currentCard) return;
      setReviewAttemptSeq((prev) => prev + 1);

      // Practice mode reviews ahead WITHOUT mutating FSRS schedules, but counts passed recalls for Hardcore Streak
      if (practiceMode) {
        if (rating === 1) {
          setPracticeDismissedIds((prev) => prev.filter((id) => id !== currentCard.id));
        } else {
          setPracticeDismissedIds((prev) => [...prev, currentCard.id]);
          setSessionCompleted((prev) => prev + 1);
          const now = Date.now();
          const { stats: nextStats, milestone } = await repository.recordPracticePass(cards, now);
          setStats(nextStats);
          setNowTick(now);
          announceStreakMilestone(milestone, nextStats.streak);
          queueBackgroundSync();
        }
        return;
      }

      setSaveState('saving');
      const now = Date.now();
      const { progress, stats: nextStats, reviewLog, becameLeech, milestone, undoSnapshot } =
        await repository.recordReview(currentCard, rating, now, cards, meta);

      setCards((prev) =>
        prev.map((c) =>
          c.id === currentCard.id
            ? {
                ...c,
                repetitions: progress.repetitions,
                interval: progress.interval,
                easeFactor: progress.easeFactor,
                nextReview: progress.nextReview,
                isNew: false,
                lastReviewed: progress.lastReviewed,
                state: progress.state ?? c.state,
                stepIndex: progress.stepIndex ?? 0,
                lapses: progress.lapses ?? c.lapses,
                stability: progress.stability ?? null,
                difficulty: progress.difficulty ?? null,
                isSuspended: Boolean(progress.isSuspended),
                buriedUntil: progress.buriedUntil ?? null,
                resetAt: progress.resetAt ?? null,
                progressUpdatedAt: now
              }
            : c
        )
      );
      setStats(nextStats);
      setReviewLogs((prev) => [...prev, reviewLog]);
      setUndoStack((prev) => [...prev.slice(-19), undoSnapshot]);
      setNowTick(now);

      if (rating !== 1 && progress.state === 'review') {
        setSessionCompleted((prev) => prev + 1);
      }

      if (milestone !== 'none') {
        announceStreakMilestone(milestone, nextStats.streak);
      } else if (becameLeech) {
        showToast(`⚠️ "${currentCard.word}" đã quên ${progress.lapses} lần (Leech). Hãy thêm ghi chú mẹo nhớ!`);
      }

      queueBackgroundSync();
    },
    [announceStreakMilestone, cards, currentCard, practiceMode, queueBackgroundSync, showToast]
  );

  const undoLastReview = useCallback(async () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    setSaveState('saving');
    await repository.undoReview(last);
    setUndoStack((prev) => prev.slice(0, -1));
    await refreshFromRepo();
    setReviewAttemptSeq((prev) => prev + 1);
    setNowTick(Date.now());
    showToast('Đã hoàn tác lượt đánh giá vừa rồi.');
    queueBackgroundSync();
  }, [queueBackgroundSync, refreshFromRepo, showToast, undoStack]);

  const buryCard = useCallback(
    async (card: EffectiveCard) => {
      setSaveState('saving');
      const rolloverHour = settings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
      const progress = await repository.buryCard(card, rolloverHour);
      setCards((prev) =>
        prev.map((c) => (c.id === card.id ? { ...c, buriedUntil: progress.buriedUntil ?? null } : c))
      );
      setReviewAttemptSeq((prev) => prev + 1);
      showToast(`Đã tạm ẩn "${card.word}" đến ngày mai.`);
      queueBackgroundSync();
    },
    [queueBackgroundSync, settings.dayRolloverHour, showToast]
  );

  const toggleSuspendCard = useCallback(
    async (card: EffectiveCard) => {
      const nextSuspended = !card.isSuspended;
      setSaveState('saving');
      await repository.setCardSuspended(card, nextSuspended);
      setCards((prev) =>
        prev.map((c) => (c.id === card.id ? { ...c, isSuspended: nextSuspended } : c))
      );
      setReviewAttemptSeq((prev) => prev + 1);
      showToast(
        nextSuspended
          ? `Đã tạm ngừng ôn "${card.word}".`
          : `Đã kích hoạt lại "${card.word}".`
      );
      queueBackgroundSync();
    },
    [queueBackgroundSync, showToast]
  );

  const selectStudyDeck = useCallback(
    (deck: DeckId) => {
      writeLastDeckToStorage(deck);
      setStudyDeckFilter(deck);
      setStudyUnitFilter('all');
      setExtraNewCount(0);
      setPracticeMode(false);
      setPracticeDismissedIds([]);
      setSessionCompleted(0);
      void repository.ensureDecksLoaded([deck]).then(() => refreshFromRepo());
    },
    [refreshFromRepo]
  );

  const ensureAllCatalogLoaded = useCallback(async () => {
    await repository.ensureFullCatalog();
    await refreshFromRepo();
  }, [refreshFromRepo]);

  const ensureParaphraseCatalog = useCallback(async () => {
    await repository.ensureDecksLoaded(['ielts4to6', 'ielts6to65', 'oxford3000']);
    await refreshFromRepo();
  }, [refreshFromRepo]);

  const ensureLexicalDrillCatalog = useCallback(async () => {
    await repository.ensureDecksLoaded(['ielts4to6', 'ielts6to65', 'oxford3000']);
    await refreshFromRepo();
  }, [refreshFromRepo]);

  const recordPracticeSession = useCallback(
    async (input: PracticeSessionInput): Promise<PracticeSessionRewardDelta> => {
      const now = Date.now();
      const res = await repository.recordPracticeSession(input, now);
      setPracticeSessions(res.sessions);
      setStats(res.stats);
      setNowTick(now);
      if (res.rewardDelta.isRealTest) {
        if (res.rewardDelta.comboShieldForged) {
          showToast('🛡️ Đề thật hoàn thành & Combo Song Kiếm rèn xong 1 Khiên kỷ luật!');
        } else if (res.rewardDelta.justReachedRealTestCup) {
          showToast(
            `🏆 Chúc mừng! Bạn đã chốt Cúp tuần Đề thật (${res.rewardDelta.realTestAfterCount}/${res.rewardDelta.realTestTarget} bài ≥30p)!`
          );
        } else if (res.rewardDelta.countedForRealTestCup) {
          showToast(
            `🏆 +1 suất Cúp tuần Đề thật (${res.rewardDelta.realTestAfterCount}/${res.rewardDelta.realTestTarget} bài ≥30p)!`
          );
        } else {
          showToast('Đã lưu bài làm ✓ (bài ngắn < 30p hoặc chưa đủ 50% câu không tính suất Cúp tuần).');
        }
      } else if (res.rewardDelta.comboShieldForged) {
        showToast('🛡️ Combo Song Kiếm đã rèn thành công 1 Khiên kỷ luật!');
      } else if (res.rewardDelta.justBalancedFourSkills && res.rewardDelta.justReachedWeeklyGoal) {
        showToast('⭐ Tuần hoàn hảo: đạt chuẩn 6đ & sáng đủ 4 kỹ năng!');
      } else if (res.rewardDelta.justReachedWeeklyGoal) {
        showToast('⭐ Chúc mừng! Bạn đã đạt mục tiêu 6/6đ Sao tuần App!');
      } else if (res.rewardDelta.justBalancedFourSkills) {
        showToast('🌟 Tuyệt vời! Bạn đã luyện đủ 4 kỹ năng trong app tuần này!');
      }
      queueBackgroundSync();
      return res.rewardDelta;
    },
    [queueBackgroundSync, showToast]
  );

  const saveStudyAssignment = useCallback(
    async (input: CreateStudyAssignmentInput) => {
      const saved = await repository.saveStudyAssignment(input);
      const next = await repository.getStudyAssignments();
      setStudyAssignments(next);
      showToast(input.id ? 'Đã cập nhật bài tập!' : 'Đã giao bài tập mới!');
      return saved;
    },
    [showToast]
  );

  const saveStudyAssignmentsBulk = useCallback(
    async (inputs: CreateStudyAssignmentInput[]) => {
      if (inputs.length === 0) return [];
      const saved = await repository.saveStudyAssignmentsBulk(inputs);
      const next = await repository.getStudyAssignments();
      setStudyAssignments(next);
      showToast(`Đã thêm ${saved.length} bài tập vào tuần này!`);
      return saved;
    },
    [showToast]
  );

  const completeStudyAssignment = useCallback(
    async (
      id: string,
      input: AssignmentCompletionInput = {},
      options?: { newPhotos?: LocalPhotoProofRecord[]; removedPhotoIds?: string[] }
    ) => {
      const now = Date.now();
      const res = await repository.completeStudyAssignment(id, input, {
        ...options,
        nowMs: now
      });
      const nextList = await repository.getStudyAssignments();
      setStudyAssignments(nextList);
      setPhotoProofSummary(res.photoProofSummary);

      if (res.rewardDelta) {
        setPracticeSessions(res.sessions);
        setStats(res.stats);
        setNowTick(now);
        if (res.rewardDelta.isRealTest) {
          if (res.rewardDelta.comboShieldForged) {
            showToast('🛡️ Đã nộp bài & Combo Song Kiếm rèn xong 1 Khiên kỷ luật!');
          } else if (res.rewardDelta.justReachedRealTestCup) {
            showToast(
              `🏆 Đã nộp bài! Chốt Cúp tuần Đề thật (${res.rewardDelta.realTestAfterCount}/${res.rewardDelta.realTestTarget} bài ≥30p)!`
            );
          } else if (res.rewardDelta.countedForRealTestCup) {
            showToast(
              `🏆 Đã nộp bài! +1 suất Cúp tuần (${res.rewardDelta.realTestAfterCount}/${res.rewardDelta.realTestTarget} bài ≥30p)!`
            );
          } else {
            showToast('Đã nộp bài ✓ (bài ngắn < 30p không tính suất Cúp tuần).');
          }
        } else {
          const skillLabel = ASSIGNMENT_SKILL_META[res.assignment.skill].shortLabel;
          if (res.rewardDelta.comboShieldForged) {
            showToast('🛡️ Đã nộp bài & Combo Song Kiếm rèn thành công 1 Khiên kỷ luật!');
          } else if (res.rewardDelta.justBalancedFourSkills && res.rewardDelta.justReachedWeeklyGoal) {
            showToast('⭐ Đã nộp bài! Đạt chuẩn 6đ & sáng đủ 4 kỹ năng tuần!');
          } else if (res.rewardDelta.justReachedWeeklyGoal) {
            showToast('⭐ Đã nộp bài! Chúc mừng bạn đạt mục tiêu 6/6đ Sao tuần App!');
          } else if (res.rewardDelta.cappedOut) {
            showToast('Đã nộp bài ✓ (hôm nay đã đạt trần 3đ/ngày — lịch sử vẫn lưu).');
          } else if (res.rewardDelta.pointsAdded > 0) {
            showToast(
              `Đã nộp bài! +${formatPointsVi(res.rewardDelta.pointsAdded)}đ Sao tuần App · ${skillLabel} ✓`
            );
          } else {
            showToast('Đã nộp bài tập thành công ✓');
          }
        }
        queueBackgroundSync();
      } else {
        showToast(
          res.assignment.sourceType === 'external_book'
            ? 'Đã lưu cập nhật bài nộp ✓'
            : 'Đã đánh dấu hoàn thành ✓'
        );
      }
      return res;
    },
    [queueBackgroundSync, showToast]
  );

  const reopenStudyAssignment = useCallback(
    async (id: string) => {
      const updated = await repository.reopenStudyAssignment(id);
      if (updated) {
        const nextList = await repository.getStudyAssignments();
        setStudyAssignments(nextList);
        showToast('Đã mở lại bài tập.');
      }
    },
    [showToast]
  );

  const deleteStudyAssignment = useCallback(
    async (id: string) => {
      const nextSummary = await repository.deleteStudyAssignment(id);
      const nextList = await repository.getStudyAssignments();
      setStudyAssignments(nextList);
      setPhotoProofSummary(nextSummary);
      showToast('Đã xóa bài tập.');
    },
    [showToast]
  );

  const getAssignmentPhotos = useCallback(
    async (assignmentId: string) => repository.getPhotoProofsForAssignment(assignmentId),
    []
  );

  const deleteAssignmentPhoto = useCallback(
    async (photoId: string) => {
      const res = await repository.deletePhotoProof(photoId);
      setPhotoProofSummary(res.photoProofSummary);
      if (res.assignment) {
        const nextList = await repository.getStudyAssignments();
        setStudyAssignments(nextList);
      }
      showToast('Đã xóa ảnh trên máy.');
    },
    [showToast]
  );

  const pruneOldAssignmentPhotos = useCallback(
    async (olderThanDays = 30) => {
      const res = await repository.pruneOldPhotoProofs(olderThanDays);
      setPhotoProofSummary(res.photoProofSummary);
      setStudyAssignments(res.studyAssignments);
      if (res.deletedCount > 0) {
        showToast(`Đã dọn ${res.deletedCount} ảnh cũ (giữ nguyên điểm & lịch sử).`);
      } else {
        showToast('Không có ảnh nào cũ hơn 30 ngày.');
      }
      return res;
    },
    [showToast]
  );

  const completeOnboarding = useCallback(
    async (choice: OnboardingChoice) => {
      await repository.ensureDecksLoaded([choice.deck]);
      const nextSettings: UserSettings = {
        ...settings,
        onboardingCompleted: true,
        defaultDeck: choice.deck
      };
      await repository.saveSettings(nextSettings);
      try {
        localStorage.setItem(ONBOARDING_DONE_STORAGE_KEY, '1');
      } catch {
        // ignore storage errors
      }
      writeLastDeckToStorage(choice.deck);
      setSettings(nextSettings);
      setStudyDeckFilter(choice.deck);
      setStudyUnitFilter(choice.initialUnit || 'all');
      setExtraNewCount(0);
      setPracticeMode(false);
      setPracticeDismissedIds([]);
      setSessionCompleted(0);
      setNeedsOnboarding(false);
      await refreshFromRepo();
      queueBackgroundSync();

      // Prefetch remaining deck chunks quietly in the background
      setTimeout(() => {
        void repository.ensureFullCatalog().then(() => refreshFromRepo());
      }, 1500);
    },
    [queueBackgroundSync, refreshFromRepo, settings]
  );

  const selectStudyUnit = useCallback((unit: string) => {
    setStudyUnitFilter(unit);
    setExtraNewCount(0);
    setPracticeMode(false);
    setPracticeDismissedIds([]);
    setSessionCompleted(0);
  }, []);

  const loadExtraNewCards = useCallback(() => {
    setPracticeMode(false);
    setExtraNewCount((prev) => prev + 10);
    setSessionCompleted(0);
    setNowTick(Date.now());
    showToast('Đã nạp thêm 10 từ mới!');
  }, [showToast]);

  const startPracticeMode = useCallback(() => {
    setPracticeMode(true);
    setPracticeTargetIds(null);
    setPracticeLabel(null);
    setPracticeForcedMode(null);
    setPracticeDismissedIds([]);
    setSessionCompleted(0);
    setNowTick(Date.now());
    showToast('Chế độ Ôn tự do: không làm thay đổi lịch FSRS.');
  }, [showToast]);

  const startTargetedPractice = useCallback(
    (
      cardIds: string[],
      opts?: { label?: string; forcedMode?: ConcreteStudyMode }
    ) => {
      const uniqueIds = Array.from(new Set(cardIds)).filter(Boolean);
      if (uniqueIds.length === 0) return;
      setPracticeMode(true);
      setPracticeTargetIds(uniqueIds);
      setPracticeLabel(opts?.label ?? null);
      setPracticeForcedMode(opts?.forcedMode ?? null);
      setPracticeDismissedIds([]);
      setSessionCompleted(0);
      setNowTick(Date.now());
      showToast(`Bắt đầu ôn nhanh ${uniqueIds.length} từ (không đổi lịch FSRS).`);
    },
    [showToast]
  );

  const exitPracticeMode = useCallback(() => {
    setPracticeMode(false);
    setPracticeTargetIds(null);
    setPracticeLabel(null);
    setPracticeForcedMode(null);
    setPracticeDismissedIds([]);
    setSessionCompleted(0);
    setNowTick(Date.now());
  }, []);

  const saveCardsToCustomDeck = useCallback(
    async (targetCards: EffectiveCard[], targetDeckId?: DeckId) => {
      if (targetCards.length === 0) return;
      setSaveState('saving');

      let deckId = targetDeckId;
      let deckName = '';

      if (deckId) {
        const found = customDecks.find((d) => d.id === deckId && !d.isDeleted);
        deckName = found?.name ?? 'Bộ từ tùy chỉnh';
      } else {
        const existing = customDecks.find(
          (d) => !d.isDeleted && d.name.trim().toLowerCase() === 'lỗi chính tả ielts'
        );
        if (existing) {
          deckId = existing.id;
          deckName = existing.name;
        } else {
          const created = await repository.saveCustomDeck({
            name: 'Lỗi chính tả IELTS',
            icon: '🎧',
            color: 'rose',
            description: 'Tổng hợp các từ hay gõ sai từ chế độ Nghe & gõ / Điền từ.',
            dailyNewLimit: 15,
            dailyReviewLimit: 100
          });
          deckId = created.id;
          deckName = created.name;
        }
      }

      const existingWords = new Set(
        cards
          .filter((c) => inferDeck(c) === deckId)
          .map((c) => c.word.trim().toLowerCase())
      );

      const toAdd = targetCards.filter(
        (c) => !existingWords.has(c.word.trim().toLowerCase())
      );

      if (toAdd.length === 0) {
        await refreshFromRepo();
        showToast(`Tất cả ${targetCards.length} từ đã có sẵn trong "${deckName}".`);
        return;
      }

      const added = await repository.bulkAddCards(
        toAdd.map((c) => ({
          deck: deckId,
          word: c.word,
          pos: c.pos,
          ipa: c.ipa,
          meaning: c.meaning,
          exampleEn: c.exampleEn,
          exampleVi: c.exampleVi,
          tag: c.tag || 'spelling-mistakes',
          collocations: c.collocations,
          synonyms: c.synonyms,
          wordFamily: c.wordFamily,
          bandTarget: c.bandTarget
        }))
      );

      await refreshFromRepo();
      showToast(`Đã lưu ${added} từ vào bộ "${deckName}"!`);
      queueBackgroundSync();
    },
    [cards, customDecks, queueBackgroundSync, refreshFromRepo, showToast]
  );

  const saveReadingKeyVocab = useCallback(
    async (vocabItems: ReadingKeyVocab[], passageTitle: string): Promise<number> => {
      if (vocabItems.length === 0) return 0;
      setSaveState('saving');

      await repository.ensureDecksLoaded(['ielts4to6', 'ielts6to65', 'oxford3000']);
      const hydrated = await repository.loadHydrated();
      const allCards = hydrated.cards;
      const allCustomDecks = hydrated.customDecks;

      const deckName = 'Từ vựng Reading IELTS';
      let deckId: DeckId;
      const existingDeck = allCustomDecks.find(
        (d) => !d.isDeleted && d.name.trim().toLowerCase() === deckName.toLowerCase()
      );
      if (existingDeck) {
        deckId = existingDeck.id;
      } else {
        const created = await repository.saveCustomDeck({
          name: deckName,
          icon: '📖',
          color: 'emerald',
          description: 'Từ vựng học thuật & paraphrase lưu từ các đoạn đọc IELTS.',
          dailyNewLimit: 15,
          dailyReviewLimit: 100
        });
        deckId = created.id;
      }

      const existingWordsInDeck = new Set(
        allCards
          .filter((c) => inferDeck(c) === deckId)
          .map((c) => c.word.trim().toLowerCase())
      );

      const lookupByWord = new Map<string, EffectiveCard>();
      for (const c of allCards) {
        const key = c.word.trim().toLowerCase();
        if (!lookupByWord.has(key) || c.deck === 'ielts4to6' || c.deck === 'ielts6to65') {
          lookupByWord.set(key, c);
        }
      }

      const tag = `Reading: ${passageTitle}`.slice(0, 48);
      const entries = vocabItems
        .map((kv) => ({
          word: kv.word.trim(),
          meaningVi: kv.meaningVi.trim(),
          paraphraseInQuestion: kv.paraphraseInQuestion?.trim()
        }))
        .filter((kv) => kv.word && kv.meaningVi && !existingWordsInDeck.has(kv.word.toLowerCase()))
        .map((kv) => {
          const matched = lookupByWord.get(kv.word.toLowerCase());
          const synList = Array.from(
            new Set(
              [...(matched?.synonyms ?? []), ...(kv.paraphraseInQuestion ? [kv.paraphraseInQuestion] : [])]
                .map((s) => s.trim())
                .filter(Boolean)
            )
          );
          if (matched) {
            return {
              deck: deckId,
              word: matched.word,
              pos: matched.pos,
              ipa: matched.ipa,
              meaning: matched.meaning || kv.meaningVi,
              exampleEn: matched.exampleEn,
              exampleVi: matched.exampleVi,
              tag,
              collocations: matched.collocations,
              synonyms: synList.length > 0 ? synList : undefined,
              wordFamily: matched.wordFamily,
              bandTarget: matched.bandTarget
            };
          }
          return {
            deck: deckId,
            word: kv.word,
            pos: kv.word.includes(' ') ? 'phrase' : 'noun',
            ipa: '',
            meaning: kv.meaningVi,
            exampleEn: '',
            exampleVi: '',
            tag,
            synonyms: synList.length > 0 ? synList : undefined
          };
        });

      if (entries.length === 0) {
        await refreshFromRepo();
        showToast(`Tất cả từ đã có sẵn trong "${deckName}".`);
        return 0;
      }

      const added = await repository.bulkAddCards(entries);
      await refreshFromRepo();
      showToast(`Đã lưu ${added} từ vào bộ "${deckName}"!`);
      queueBackgroundSync();
      return added;
    },
    [queueBackgroundSync, refreshFromRepo, showToast]
  );

  const saveBookMistakeVocab = useCallback(
    async (
      items: Array<{ word: string; meaningVi: string; paraphraseInQuestion?: string }>,
      skill: 'reading' | 'listening',
      sourceLabel: string
    ): Promise<number> => {
      if (items.length === 0) return 0;
      setSaveState('saving');

      await repository.ensureDecksLoaded(['ielts4to6', 'ielts6to65', 'oxford3000']);
      const hydrated = await repository.loadHydrated();
      const allCards = hydrated.cards;
      const allCustomDecks = hydrated.customDecks;

      const isReading = skill === 'reading';
      const deckName = isReading
        ? 'Cam Reading — Paraphrases'
        : 'Cam Listening — Spelling & Traps';
      let deckId: DeckId;
      const existingDeck = allCustomDecks.find(
        (d) => !d.isDeleted && d.name.trim().toLowerCase() === deckName.toLowerCase()
      );
      if (existingDeck) {
        deckId = existingDeck.id;
      } else {
        const created = await repository.saveCustomDeck({
          name: deckName,
          icon: isReading ? '📖' : '🎧',
          color: isReading ? 'emerald' : 'sky',
          description: isReading
            ? 'Cặp paraphrase & từ vựng sai từ phiếu làm bài Reading Cambridge.'
            : 'Từ sai chính tả & bẫy distractor từ phiếu làm bài Listening Cambridge.',
          dailyNewLimit: 15,
          dailyReviewLimit: 100
        });
        deckId = created.id;
      }

      const existingWordsInDeck = new Set(
        allCards
          .filter((c) => inferDeck(c) === deckId)
          .map((c) => c.word.trim().toLowerCase())
      );

      const lookupByWord = new Map<string, EffectiveCard>();
      for (const c of allCards) {
        const key = c.word.trim().toLowerCase();
        if (!lookupByWord.has(key) || c.deck === 'ielts4to6' || c.deck === 'ielts6to65') {
          lookupByWord.set(key, c);
        }
      }

      const tag = `${isReading ? 'Cam R' : 'Cam L'}: ${sourceLabel}`.slice(0, 48);
      const entries = items
        .map((kv) => ({
          word: kv.word.trim(),
          meaningVi: kv.meaningVi.trim(),
          paraphraseInQuestion: kv.paraphraseInQuestion?.trim()
        }))
        .filter((kv) => kv.word && kv.meaningVi && !existingWordsInDeck.has(kv.word.toLowerCase()))
        .map((kv) => {
          const matched = lookupByWord.get(kv.word.toLowerCase());
          const synList = Array.from(
            new Set(
              [
                ...(matched?.synonyms ?? []),
                ...(kv.paraphraseInQuestion ? [kv.paraphraseInQuestion] : [])
              ]
                .map((s) => s.trim())
                .filter(Boolean)
            )
          );
          if (matched) {
            return {
              deck: deckId,
              word: matched.word,
              pos: matched.pos,
              ipa: matched.ipa,
              meaning: matched.meaning || kv.meaningVi,
              exampleEn: matched.exampleEn,
              exampleVi: matched.exampleVi,
              tag,
              collocations: matched.collocations,
              synonyms: synList.length > 0 ? synList : undefined,
              wordFamily: matched.wordFamily,
              bandTarget: matched.bandTarget
            };
          }
          return {
            deck: deckId,
            word: kv.word,
            pos: kv.word.includes(' ') ? 'phrase' : 'noun',
            ipa: '',
            meaning: kv.meaningVi,
            exampleEn: '',
            exampleVi: '',
            tag,
            synonyms: synList.length > 0 ? synList : undefined
          };
        });

      if (entries.length === 0) {
        await refreshFromRepo();
        showToast(`Tất cả từ đã có sẵn trong "${deckName}".`);
        return 0;
      }

      const added = await repository.bulkAddCards(entries);
      await refreshFromRepo();
      showToast(`Đã lưu ${added} từ vào bộ "${deckName}"!`);
      queueBackgroundSync();
      return added;
    },
    [queueBackgroundSync, refreshFromRepo, showToast]
  );

  const saveWord = useCallback(
    async (input: Parameters<typeof repository.saveWord>[0]) => {
      setSaveState('saving');
      await repository.saveWord(input);
      await refreshFromRepo();
      showToast(input.id ? 'Đã cập nhật từ vựng!' : `Đã thêm "${input.word}" vào kho!`);
      queueBackgroundSync();
    },
    [queueBackgroundSync, refreshFromRepo, showToast]
  );

  const savePersonalSentence = useCallback(
    async (card: EffectiveCard, sentence: string) => {
      setSaveState('saving');
      await repository.savePersonalSentence(card, sentence);
      await refreshFromRepo();
      const trimmed = sentence.trim();
      showToast(trimmed ? 'Đã lưu câu ví dụ cá nhân' : 'Đã xóa câu ví dụ cá nhân');
      queueBackgroundSync();
    },
    [queueBackgroundSync, refreshFromRepo, showToast]
  );

  const resetCard = useCallback(
    async (card: EffectiveCard) => {
      setSaveState('saving');
      await repository.resetCardProgress(card.id);
      await refreshFromRepo();
      showToast('Đã đặt lại tiến trình từ.');
      queueBackgroundSync();
    },
    [queueBackgroundSync, refreshFromRepo, showToast]
  );

  const deleteCard = useCallback(
    async (card: EffectiveCard) => {
      setSaveState('saving');
      await repository.deleteCard(card);
      await refreshFromRepo();
      showToast('Đã xóa từ vựng.');
      queueBackgroundSync();
    },
    [queueBackgroundSync, refreshFromRepo, showToast]
  );

  const saveCustomDeck = useCallback(
    async (input: Parameters<typeof repository.saveCustomDeck>[0]) => {
      setSaveState('saving');
      const saved = await repository.saveCustomDeck(input);
      await refreshFromRepo();
      showToast(input.id ? `Đã cập nhật bộ từ "${saved.name}"!` : `Đã tạo bộ từ "${saved.name}"!`);
      queueBackgroundSync();
      return saved;
    },
    [queueBackgroundSync, refreshFromRepo, showToast]
  );

  const deleteCustomDeck = useCallback(
    async (deckId: string, cardAction: 'delete_cards' | 'move_to_oxford' = 'delete_cards') => {
      setSaveState('saving');
      const { affectedCards } = await repository.deleteCustomDeck(deckId, { cardAction });
      await refreshFromRepo();
      if (studyDeckFilter === deckId) {
        const fallback: DeckId = 'ielts4to6';
        writeLastDeckToStorage(fallback);
        setStudyDeckFilter(fallback);
        setStudyUnitFilter('all');
      }
      if (affectedCards > 0 && cardAction === 'move_to_oxford') {
        showToast(`Đã xóa bộ từ và chuyển ${affectedCards} từ sang Oxford 3000.`);
      } else if (affectedCards > 0) {
        showToast(`Đã xóa bộ từ cùng ${affectedCards} từ bên trong.`);
      } else {
        showToast('Đã xóa bộ từ.');
      }
      queueBackgroundSync();
    },
    [queueBackgroundSync, refreshFromRepo, showToast, studyDeckFilter]
  );

  const bulkAdd = useCallback(
    async (rawText: string, tag: string, explicitDeck?: DeckId) => {
      const lines = rawText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const targetDeck: DeckId = explicitDeck || inferDeck({ tag });
      const entries: Array<{
        word: string;
        ipa?: string;
        meaning: string;
        exampleEn?: string;
        tag: string;
        deck: DeckId;
      }> = [];

      for (const line of lines) {
        const parts = line.split('|').map((p) => p.trim());
        if (parts.length >= 2 && parts[0] && parts[1]) {
          const hasIpa = parts.length >= 3 && (parts[1].startsWith('/') || parts[1].startsWith('['));
          entries.push({
            deck: targetDeck,
            word: parts[0],
            ipa: hasIpa ? parts[1] : '',
            meaning: hasIpa ? parts[2] : parts[1],
            exampleEn: hasIpa ? parts[3] || '' : parts[2] || '',
            tag
          });
        }
      }

      if (entries.length === 0) {
        showToast('Sai định dạng. Hãy dùng dấu | ngăn cách: từ | nghĩa');
        return;
      }

      setSaveState('saving');
      const count = await repository.bulkAddCards(entries);
      await refreshFromRepo();
      showToast(`Đã nhập thành công ${count} từ mới!`);
      queueBackgroundSync();
    },
    [queueBackgroundSync, refreshFromRepo, showToast]
  );

  const bulkAddStructured = useCallback(
    async (rows: ParsedImportRow[], targetDeck: DeckId) => {
      const valid = rows.filter((r) => r.word.trim().length > 0 && r.meaning.trim().length > 0);
      if (valid.length === 0) {
        showToast('Chưa có từ hợp lệ nào được chọn để nhập.');
        return;
      }

      setSaveState('saving');
      const count = await repository.bulkAddCards(
        valid.map((r) => ({
          deck: targetDeck,
          word: r.word.trim(),
          pos: r.pos || 'noun',
          ipa: r.ipa || '',
          meaning: r.meaning.trim(),
          exampleEn: r.exampleEn || '',
          exampleVi: r.exampleVi || '',
          tag: r.tag || 'general',
          collocations: r.collocations,
          synonyms: r.synonyms,
          wordFamily: r.wordFamily,
          bandTarget: r.bandTarget
        }))
      );
      await refreshFromRepo();
      showToast(`Đã nhập thành công ${count} từ mới!`);
      queueBackgroundSync();
    },
    [queueBackgroundSync, refreshFromRepo, showToast]
  );

  const updateSettings = useCallback(
    async (next: UserSettings) => {
      setSaveState('saving');
      setSettings(next);
      applyThemeToDocument(next.theme);
      configureTts({ audioSource: next.audioSource ?? 'online_first' });
      await repository.saveSettings(next);
      if (next.targetBand === '6.5' && !isDeckLoaded('ielts6to65')) {
        void repository.ensureDecksLoaded(['ielts6to65']).then(() => refreshFromRepo());
      }
      showToast('Đã lưu cài đặt.');
      queueBackgroundSync();
    },
    [applyThemeToDocument, queueBackgroundSync, refreshFromRepo, showToast]
  );

  const toggleTheme = useCallback(async () => {
    const currentlyDark = document.documentElement.classList.contains('dark');
    const next: UserSettings = { ...settings, theme: currentlyDark ? 'light' : 'dark' };
    setSettings(next);
    applyThemeToDocument(next.theme);
    await repository.saveSettings(next);
    queueBackgroundSync();
  }, [applyThemeToDocument, queueBackgroundSync, settings]);

  const exportBackup = useCallback(async () => {
    const raw = await repository.exportAll();
    const payload = createBackupV2Payload(raw);
    await exportBackupJSON(payload, showToast);
  }, [showToast]);

  const parseImportFile = useCallback(
    async (file: File): Promise<ParsedBackup | null> => {
      try {
        const text = await file.text();
        const catalog = await repository.ensureFullCatalog();
        return parseBackupJSON(text, catalog);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Không thể đọc file JSON này.');
        return null;
      }
    },
    [showToast]
  );

  const confirmImport = useCallback(
    async (backup: ParsedBackup, mode: 'merge' | 'overwrite') => {
      setSaveState('saving');
      const res = await repository.applyImportedBackup(backup, mode);
      await refreshFromRepo();
      if (mode === 'overwrite') {
        showToast(`Đã khôi phục toàn bộ dữ liệu (${backup.totalWordCount} từ vựng)!`);
      } else {
        showToast(
          `Đã gộp thêm ${res.addedCustom} từ mới và ${res.mergedProgress} tiến trình!`
        );
      }
      queueBackgroundSync();
    },
    [queueBackgroundSync, refreshFromRepo, showToast]
  );

  // Auth actions
  const signIn = useCallback(
    async (email: string, password: string) => {
      const res = await authClient.signIn.email({ email, password });
      if (res.error) throw new Error(res.error.message || 'Đăng nhập thất bại.');
      const u = res.data?.user;
      if (u?.id) {
        setUser({ id: u.id, email: u.email, name: u.name, image: u.image ?? null });
        showToast('Đang gộp dữ liệu trên máy lên Cloud...');
        const syncRes = await performSync(u.id, 'full_claim');
        if (syncRes.ok) showToast('Đăng nhập & đồng bộ Cloud thành công!');
      }
    },
    [performSync, showToast]
  );

  const signUp = useCallback(
    async (name: string, email: string, password: string) => {
      const res = await authClient.signUp.email({ name, email, password });
      if (res.error) throw new Error(res.error.message || 'Đăng ký thất bại.');
      const u = res.data?.user;
      if (u?.id) {
        setUser({ id: u.id, email: u.email, name: u.name, image: u.image ?? null });
        showToast('Đang sao lưu dữ liệu trên máy lên Cloud...');
        const syncRes = await performSync(u.id, 'full_claim');
        if (syncRes.ok) showToast('Tạo tài khoản & đồng bộ Cloud thành công!');
      }
    },
    [performSync, showToast]
  );

  const signInWithGoogle = useCallback(async () => {
    const callbackURL = new URL('?oauth=google', window.location.origin).toString();
    const errorCallbackURL = new URL('?oauth_error=1', window.location.origin).toString();
    const res = await authClient.signIn.social({
      provider: 'google',
      callbackURL,
      errorCallbackURL
    });
    if (res?.error) {
      const statusSuffix = res.error.status ? ` (HTTP ${res.error.status})` : '';
      throw new Error(res.error.message || `Không thể kết nối đăng nhập Google${statusSuffix}.`);
    }
  }, []);

  const signOut = useCallback(async () => {
    syncEngine.cancelScheduled();
    try {
      await authClient.signOut();
    } catch {
      // ignore sign out network error
    }
    setUser(null);
    setSaveState('saved_local');
    showToast('Đã đăng xuất. Dữ liệu trên máy vẫn được giữ nguyên.');
  }, [showToast]);

  const syncNow = useCallback(async () => {
    if (!user) return;
    const res = await performSync(user.id, 'delta');
    showToast(res.ok ? 'Đã đồng bộ dữ liệu mới nhất!' : res.error || 'Không thể đồng bộ.');
  }, [performSync, showToast, user]);

  return {
    ready,
    needsOnboarding,
    cards,
    customDecks,
    stats,
    streakEval,
    weeklyIeltsEval,
    weeklyRealTestEval,
    practiceSessions,
    practiceHistory,
    studyAssignments,
    photoProofSummary,
    settings,
    reviewLogs,
    isPersisted,
    migrationMeta,
    studyDeckFilter,
    studyUnitFilter,
    studyQueue,
    currentCard,
    queueCounts: {
      dueLearning: queueResult.dueLearningCount,
      dueReview: queueResult.dueReviewCount,
      newInQueue: queueResult.newInQueueCount,
      nextLearningDueAt: queueResult.nextLearningDueAt
    },
    practiceMode,
    practiceLabel,
    practiceForcedMode,
    sessionCompleted,
    reviewAttemptSeq,
    canUndo: undoStack.length > 0,
    nowTick,
    saveState,
    user,
    lastSyncedAt,
    isSyncing,
    syncError,
    cloudConfigured,
    googleAuthEnabled,
    pushConfigured,
    vapidPublicKey,
    selectStudyDeck,
    selectStudyUnit,
    ensureAllCatalogLoaded,
    ensureParaphraseCatalog,
    ensureLexicalDrillCatalog,
    recordPracticeSession,
    saveStudyAssignment,
    saveStudyAssignmentsBulk,
    completeStudyAssignment,
    reopenStudyAssignment,
    deleteStudyAssignment,
    getAssignmentPhotos,
    deleteAssignmentPhoto,
    pruneOldAssignmentPhotos,
    completeOnboarding,
    rateCard,
    undoLastReview,
    buryCard,
    toggleSuspendCard,
    loadExtraNewCards,
    startPracticeMode,
    startTargetedPractice,
    exitPracticeMode,
    saveCardsToCustomDeck,
    saveReadingKeyVocab,
    saveBookMistakeVocab,
    saveWord,
    savePersonalSentence,
    resetCard,
    deleteCard,
    saveCustomDeck,
    deleteCustomDeck,
    bulkAdd,
    bulkAddStructured,
    updateSettings,
    toggleTheme,
    exportBackup,
    parseImportFile,
    confirmImport,
    signIn,
    signUp,
    signInWithGoogle,
    signOut,
    syncNow
  };
}
