import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createBackupV2Payload, exportBackupJSON, parseBackupJSON, type ParsedBackup } from '../domain/backup';
import { createDefaultStats } from '../domain/date';
import { buildStudyQueue, inferDeck } from '../domain/deckHelpers';
import { formatOAuthErrorMessage, parseOAuthRedirect } from '../domain/oauth';
import { preloadVoices } from '../domain/tts';
import { DEFAULT_SETTINGS } from '../storage/migration';
import { repository } from '../storage/repository';
import { authClient, fetchServerHealth, syncEngine } from '../storage/syncEngine';
import type {
  DeckId,
  EffectiveCard,
  MigrationMetaRecord,
  Rating,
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

export function useVocabStore(showToast: (msg: string) => void) {
  const [ready, setReady] = useState(false);
  const [cards, setCards] = useState<EffectiveCard[]>([]);
  const [stats, setStats] = useState<UserStats>(() => createDefaultStats());
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [isPersisted, setIsPersisted] = useState(false);
  const [migrationMeta, setMigrationMeta] = useState<MigrationMetaRecord | null>(null);

  // Study session state
  const [studyDeckFilter, setStudyDeckFilter] = useState<DeckId>('grade11');
  const [studyUnitFilter, setStudyUnitFilter] = useState('all');
  const [allowExtraStudy, setAllowExtraStudy] = useState(false);
  const [sessionCompleted, setSessionCompleted] = useState(0);
  const [requeuedIds, setRequeuedIds] = useState<string[]>([]);

  // Save & Cloud Sync state
  const [saveState, setSaveState] = useState<SaveIndicatorState>('saved_local');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [cloudConfigured, setCloudConfigured] = useState<boolean | null>(null);
  const [googleAuthEnabled, setGoogleAuthEnabled] = useState(false);
  const [isToppingUpOxford, setIsToppingUpOxford] = useState(false);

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
    setStats(hydrated.stats);
    setSettings(hydrated.settings);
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
        setLastSyncedAt(res.serverTime ?? Date.now());
        setSyncError(null);
        setSaveState('synced');
        await refreshFromRepo();
      } else {
        setSyncError(res.error || null);
        setSaveState(navigator.onLine ? 'saved_local' : 'offline_pending');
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
        const hydrated = await repository.init();
        if (!active) return;
        setCards(hydrated.cards);
        setStats(hydrated.stats);
        setSettings(hydrated.settings);
        setIsPersisted(hydrated.isPersisted);
        setMigrationMeta(hydrated.migrationMeta);
        setLastSyncedAt(hydrated.syncMeta.lastSyncedAt);
        setSyncError(hydrated.syncMeta.lastError);
        applyThemeToDocument(hydrated.settings.theme);
        setReady(true);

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
      } else {
        setSyncError(res.error || null);
        setSaveState(navigator.onLine ? 'saved_local' : 'offline_pending');
      }
    });
  }, []);

  // Derived study queue
  const studyQueue = useMemo(() => {
    const base = buildStudyQueue({
      cards,
      deckFilter: studyDeckFilter,
      unitFilter: studyUnitFilter,
      dailyNewLimit: settings.dailyNewLimit,
      todayNewStudied: stats.todayNewStudied,
      allowExtraStudy
    });

    if (requeuedIds.length === 0) return base;
    const byId = new Map(cards.map((c) => [c.id, c]));
    const baseIds = new Set(base.map((c) => c.id));
    const extras: EffectiveCard[] = [];
    for (const id of requeuedIds) {
      if (!baseIds.has(id)) {
        const card = byId.get(id);
        if (card) extras.push(card);
      }
    }
    return [...base, ...extras];
  }, [cards, studyDeckFilter, studyUnitFilter, settings.dailyNewLimit, stats.todayNewStudied, allowExtraStudy, requeuedIds]);

  const currentCard = studyQueue[0] || null;

  const rateCard = useCallback(
    async (rating: Rating) => {
      if (!currentCard) return;
      setSaveState('saving');
      const { progress, stats: nextStats } = await repository.recordReview(currentCard, rating);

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
                lastReviewed: progress.lastReviewed
              }
            : c
        )
      );
      setStats(nextStats);

      if (rating === 1) {
        setRequeuedIds((prev) => [...prev.filter((id) => id !== currentCard.id), currentCard.id]);
      } else {
        setRequeuedIds((prev) => prev.filter((id) => id !== currentCard.id));
        setSessionCompleted((prev) => prev + 1);
      }
      queueBackgroundSync();
    },
    [currentCard, queueBackgroundSync]
  );

  const selectStudyDeck = useCallback((deck: DeckId) => {
    setStudyDeckFilter(deck);
    setStudyUnitFilter('all');
    setRequeuedIds([]);
  }, []);

  const selectStudyUnit = useCallback((unit: string) => {
    setStudyUnitFilter(unit);
    setRequeuedIds([]);
  }, []);

  const loadExtraCards = useCallback(() => {
    setAllowExtraStudy(true);
    setSessionCompleted(0);
    setRequeuedIds([]);
    showToast('Đã nạp thêm thẻ để bạn luyện tập!');
  }, [showToast]);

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

  const bulkAdd = useCallback(
    async (rawText: string, tag: string) => {
      const lines = rawText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const targetDeck: DeckId = tag.toLowerCase().startsWith('unit ') ? 'grade11' : 'oxford3000';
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

  const updateSettings = useCallback(
    async (next: UserSettings) => {
      setSaveState('saving');
      setSettings(next);
      applyThemeToDocument(next.theme);
      await repository.saveSettings(next);
      showToast('Đã lưu cài đặt.');
      queueBackgroundSync();
    },
    [applyThemeToDocument, queueBackgroundSync, showToast]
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
        return parseBackupJSON(text);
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

  const restoreGrade11 = useCallback(async () => {
    const restored = await repository.restoreDeletedCatalogDeck('grade11');
    if (restored === 0) {
      showToast('Kho của bạn đã có đủ 180 từ Tiếng Anh 11 Global Success rồi!');
      return;
    }
    await refreshFromRepo();
    showToast(`Đã khôi phục ${restored} từ từ bộ Tiếng Anh 11 Global Success!`);
    queueBackgroundSync();
  }, [queueBackgroundSync, refreshFromRepo, showToast]);

  const syncOxford3000 = useCallback(async () => {
    setIsToppingUpOxford(true);
    try {
      const restored = await repository.restoreDeletedCatalogDeck('oxford3000');
      const hydratedNow = await repository.loadHydrated(undefined, isPersisted);
      const existingWords = new Set(hydratedNow.cards.map((c) => c.word.toLowerCase().trim()));
      const currentOxfordCount = hydratedNow.cards.filter((c) => inferDeck(c) === 'oxford3000').length;

      let addedFromNet = 0;
      if (currentOxfordCount < 3000) {
        const res = await fetch(
          'https://raw.githubusercontent.com/first20hours/google-10000-english/master/google-10000-english-usa-no-swears-medium.txt'
        );
        if (res.ok) {
          const text = await res.text();
          const words = text
            .split('\n')
            .map((w) => w.trim().toLowerCase())
            .filter((w) => /^[a-z]{2,15}$/.test(w));

          let needed = Math.max(0, 3000 - currentOxfordCount);
          const entries: Array<{
            deck: DeckId;
            word: string;
            pos: string;
            meaning: string;
            exampleEn: string;
            exampleVi: string;
            tag: string;
          }> = [];

          for (let i = 0; i < words.length && needed > 0; i++) {
            const w = words[i];
            if (!existingWords.has(w)) {
              entries.push({
                deck: 'oxford3000',
                word: w,
                pos: 'word',
                meaning: `từ vựng thông dụng #${3000 - needed + 1} (chạm Sửa để thêm nghĩa cá nhân)`,
                exampleEn: `Commonly used word in English: "${w}".`,
                exampleVi: `Từ tiếng Anh thông dụng: "${w}".`,
                tag: 'Oxford 3000: Core 3000'
              });
              existingWords.add(w);
              needed--;
            }
          }
          addedFromNet = await repository.bulkAddCards(entries);
        }
      }

      await refreshFromRepo();
      const totalOx = (await repository.loadHydrated(undefined, isPersisted)).cards.filter(
        (c) => inferDeck(c) === 'oxford3000'
      ).length;
      showToast(
        restored + addedFromNet > 0
          ? `Kho 3000 Từ đã đạt ${totalOx} từ (bổ sung ${restored + addedFromNet} từ mới)!`
          : `Kho 3000 Từ hiện có ${totalOx} từ!`
      );
      if (restored + addedFromNet > 0) queueBackgroundSync();
    } catch {
      showToast('Không thể tải bổ sung khi đang offline.');
    } finally {
      setIsToppingUpOxford(false);
    }
  }, [isPersisted, queueBackgroundSync, refreshFromRepo, showToast]);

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
    cards,
    stats,
    settings,
    isPersisted,
    migrationMeta,
    studyDeckFilter,
    studyUnitFilter,
    studyQueue,
    currentCard,
    sessionCompleted,
    saveState,
    user,
    lastSyncedAt,
    isSyncing,
    syncError,
    cloudConfigured,
    googleAuthEnabled,
    isToppingUpOxford,
    selectStudyDeck,
    selectStudyUnit,
    rateCard,
    loadExtraCards,
    saveWord,
    resetCard,
    deleteCard,
    bulkAdd,
    updateSettings,
    toggleTheme,
    exportBackup,
    parseImportFile,
    confirmImport,
    restoreGrade11,
    syncOxford3000,
    signIn,
    signUp,
    signInWithGoogle,
    signOut,
    syncNow
  };
}
