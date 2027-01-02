import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AuthModal } from './components/AuthModal';
import { BottomNav } from './components/BottomNav';
import { BulkModal } from './components/BulkModal';
import { ConfirmModal, type ConfirmState } from './components/ConfirmModal';
import { DeckPickerModal, type DeckPickerInitialMode } from './components/DeckPickerModal';
import { Header } from './components/Header';
import { ImportChoiceModal } from './components/ImportChoiceModal';
import { LexicalDrillView } from './components/LexicalDrillView';
import { NotificationCenterModal } from './components/NotificationCenterModal';

const ListeningDistractorView = lazy(() =>
  import('./components/ListeningDistractorView').then((m) => ({
    default: m.ListeningDistractorView
  }))
);
const BookAnswerSheetView = lazy(() =>
  import('./components/BookAnswerSheetView').then((m) => ({
    default: m.BookAnswerSheetView
  }))
);
import { OnboardingModal } from './components/OnboardingModal';
import { ReadingView } from './components/ReadingView';
import { PracticeHubView } from './components/PracticeHubView';
import { ProgressView } from './components/ProgressView';
import { SettingsView } from './components/SettingsView';
import { SpeakingView } from './components/SpeakingView';
import { StreakModal } from './components/StreakModal';
import { StudyView } from './components/StudyView';
import { Toast } from './components/Toast';
import { VocabView } from './components/VocabView';
import { WordModal } from './components/WordModal';
import { WritingTask2View } from './components/WritingTask2View';
import type { ParsedBackup } from './domain/backup';
import { DEFAULT_DAY_ROLLOVER_HOUR, getStudyDateStr } from './domain/date';
import {
  computeSmartAlerts,
  detectUserTimezone,
  normalizeNotificationSettings,
  type SmartAlertAction
} from './domain/notifications';
import {
  getRecommendedPracticeSkill,
  recordPracticeCompletion,
  type PracticeSkillId
} from './domain/practiceHub';
import type { BookRepairDrillTarget } from './domain/bookAnswerSheet';
import type { ListeningBandFilter, ListeningPartFilter } from './domain/listeningDistractor';
import type { ReadingLaunchConfig } from './domain/readingProgress';
import type { PracticeSessionInput } from './domain/practiceMotivation';
import { summarizeAssignmentsForWeek } from './domain/studyAssignments';
import {
  dismissPushNudge,
  isPushNudgeDismissed,
  readDismissedAlertIds,
  saveDismissedAlertIds
} from './domain/pushClient';
import { useVocabStore } from './hooks/useVocabStore';
import type { DeckId, EffectiveCard, StudyAssignment, TabId } from './types/vocab';

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('study');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [wordModalOpen, setWordModalOpen] = useState(false);
  const [wordModalDefaultDeck, setWordModalDefaultDeck] = useState<DeckId | undefined>(undefined);
  const [editingCard, setEditingCard] = useState<EffectiveCard | null>(null);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkModalDefaultDeck, setBulkModalDefaultDeck] = useState<DeckId | undefined>(undefined);
  const [deckPickerOpen, setDeckPickerOpen] = useState(false);
  const [deckPickerMode, setDeckPickerMode] = useState<DeckPickerInitialMode>({ type: 'list' });
  const [activePracticeDrill, setActivePracticeDrill] = useState<PracticeSkillId | null>(null);
  const [bookSheetOpen, setBookSheetOpen] = useState(false);
  const [bookSheetAssignment, setBookSheetAssignment] = useState<StudyAssignment | null>(null);
  const [readingLaunchConfig, setReadingLaunchConfig] = useState<ReadingLaunchConfig | null>(null);
  const [listeningLaunchConfig, setListeningLaunchConfig] = useState<{
    partFilter?: ListeningPartFilter;
    bandFilter?: ListeningBandFilter;
  } | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [streakModalOpen, setStreakModalOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [weeklyRecapHighlight, setWeeklyRecapHighlight] = useState(false);
  const [pushNudgeDismissed, setPushNudgeDismissed] = useState(() => isPushNudgeDismissed());
  const [pendingBackup, setPendingBackup] = useState<ParsedBackup | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(null), 2400);
  }, []);

  const store = useVocabStore(showToast);

  const studyDateStr = getStudyDateStr(
    new Date(store.nowTick),
    store.settings.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR
  );
  const [dismissedAlertIds, setDismissedAlertIds] = useState<Set<string>>(() =>
    readDismissedAlertIds(studyDateStr)
  );

  useEffect(() => {
    setDismissedAlertIds(readDismissedAlertIds(studyDateStr));
  }, [studyDateStr]);

  const availablePracticeSkills = useMemo<PracticeSkillId[]>(
    () => ['listening', 'speaking', 'reading', 'writing', 'colloc'],
    []
  );

  const recommendedSkillId = useMemo(
    () =>
      getRecommendedPracticeSkill(
        store.practiceHistory,
        studyDateStr,
        availablePracticeSkills
      ),
    [store.practiceHistory, studyDateStr, availablePracticeSkills]
  );

  const handlePracticeComplete = useCallback(
    async (skillId: PracticeSkillId, result: Omit<PracticeSessionInput, 'skill'>) => {
      recordPracticeCompletion(skillId, studyDateStr);
      return await store.recordPracticeSession({ ...result, skill: skillId });
    },
    [store, studyDateStr]
  );

  const ensureParaphraseCatalog = store.ensureParaphraseCatalog;
  const ensureLexicalDrillCatalog = store.ensureLexicalDrillCatalog;

  const openPracticeSkill = useCallback(
    (skillId: PracticeSkillId, options?: { readingLaunch?: ReadingLaunchConfig | null }) => {
      setActiveTab('practice');
      setActivePracticeDrill(skillId);
      if (skillId === 'reading') {
        setReadingLaunchConfig(options?.readingLaunch ?? null);
        void ensureParaphraseCatalog();
      } else if (skillId === 'listening') {
        // Keep listeningLaunchConfig if explicitly set by repair drill right before calling openPracticeSkill
      } else if (skillId === 'speaking') {
        void ensureParaphraseCatalog();
      } else if (skillId === 'colloc') {
        void ensureLexicalDrillCatalog();
      }
    },
    [ensureLexicalDrillCatalog, ensureParaphraseCatalog]
  );

  const handleLaunchBookRepairDrill = useCallback(
    (target: BookRepairDrillTarget) => {
      setBookSheetOpen(false);
      setBookSheetAssignment(null);
      if (target.kind === 'reading_passage') {
        openPracticeSkill('reading', {
          readingLaunch: {
            workspace: 'passage',
            questionTypeFilter: target.questionTypeFilter
          }
        });
      } else if (target.kind === 'sentence_lab') {
        openPracticeSkill('reading', {
          readingLaunch: {
            workspace: 'drill',
            drillSubMode: 'sentence'
          }
        });
      } else if (target.kind === 'paraphrase_65') {
        openPracticeSkill('reading', {
          readingLaunch: {
            workspace: 'drill',
            drillSubMode: 'paraphrase',
            paraphraseBandFilter: '6.5'
          }
        });
      } else if (target.kind === 'listening_distractors') {
        setListeningLaunchConfig({
          partFilter: target.partFilter,
          bandFilter: target.bandFilter
        });
        openPracticeSkill('listening');
      } else if (target.kind === 'dictation_cam_listening') {
        const camDeck = store.customDecks.find(
          (d) =>
            !d.isDeleted &&
            d.name.trim().toLowerCase() === 'cam listening — spelling & traps'
        );
        const deckCards = camDeck
          ? store.cards.filter((c) => !c.isSuspended && c.deck === camDeck.id)
          : [];
        if (deckCards.length > 0) {
          store.startTargetedPractice(
            deckCards.map((c) => c.id),
            { label: '🎧 Dictation · Cam Listening', forcedMode: 'dictation' }
          );
          setActivePracticeDrill(null);
          setActiveTab('study');
        } else {
          const fallbackIds = store.cards
            .filter(
              (c) =>
                !c.isSuspended &&
                (c.deck === 'ielts4to6' || c.deck === 'ielts6to65')
            )
            .slice(0, 15)
            .map((c) => c.id);
          if (fallbackIds.length > 0) {
            store.startTargetedPractice(fallbackIds, {
              label: '🎧 Dictation ôn chính tả IELTS',
              forcedMode: 'dictation'
            });
            setActivePracticeDrill(null);
            setActiveTab('study');
            showToast('Deck Cam Listening chưa có từ — mở Dictation nhanh từ kho IELTS (hãy lưu từ sai vào deck nhé!).');
          } else {
            showToast('Chưa có từ để luyện Dictation — hãy lưu từ sai từ phiếu Listening vào Deck.');
          }
        }
      }
    },
    [openPracticeSkill, showToast, store]
  );

  const ensureAllCatalogLoaded = store.ensureAllCatalogLoaded;
  const triggerWeeklyRecapFocus = useCallback(() => {
    setActivePracticeDrill(null);
    setActiveTab('progress');
    void ensureAllCatalogLoaded();
    setWeeklyRecapHighlight(true);
    setTimeout(() => setWeeklyRecapHighlight(false), 3200);
  }, [ensureAllCatalogLoaded]);

  // Handle deep-link query (?tab=study|practice|speaking|progress|settings&section=weekly-recap&source=push...) & SW notificationclick messages
  useEffect(() => {
    const applyDeepLink = (rawUrl: string) => {
      try {
        const parsed = new URL(rawUrl, window.location.origin);
        const tab = parsed.searchParams.get('tab');
        const section = parsed.searchParams.get('section');
        if (section === 'weekly-recap') {
          triggerWeeklyRecapFocus();
          return;
        }
        if (tab === 'speaking') {
          openPracticeSkill('speaking');
          return;
        }
        if (
          tab === 'study' ||
          tab === 'practice' ||
          tab === 'vocab' ||
          tab === 'progress' ||
          tab === 'settings'
        ) {
          setActivePracticeDrill(null);
          setActiveTab(tab);
        }
      } catch {
        // ignore invalid url
      }
    };

    const params = new URLSearchParams(window.location.search);
    if (params.has('tab') || params.has('source') || params.has('section')) {
      applyDeepLink(window.location.href);
      params.delete('tab');
      params.delete('source');
      params.delete('section');
      const nextSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    }

    if (!('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: string } | null;
      if (data?.type === 'KIWI_NOTIFICATION_CLICK' && data.url) {
        applyDeepLink(data.url);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    };
  }, [openPracticeSkill, triggerWeeklyRecapFocus]);

  const smartAlerts = useMemo(() => {
    if (!store.ready) return [];
    return computeSmartAlerts({
      cards: store.cards,
      streakEval: store.streakEval,
      settings: store.settings,
      reviewLogs: store.reviewLogs,
      now: store.nowTick
    });
  }, [store.ready, store.cards, store.streakEval, store.settings, store.reviewLogs, store.nowTick]);

  const unreadAlerts = useMemo(
    () => smartAlerts.filter((a) => !a.dismissible || !dismissedAlertIds.has(a.id)),
    [smartAlerts, dismissedAlertIds]
  );

  const hasUrgentAlert = useMemo(
    () => unreadAlerts.some((a) => a.severity === 'urgent'),
    [unreadAlerts]
  );

  const handleDismissAlert = useCallback(
    (id: string) => {
      setDismissedAlertIds((prev) => {
        const next = new Set(prev);
        next.add(id);
        saveDismissedAlertIds(studyDateStr, next);
        return next;
      });
    },
    [studyDateStr]
  );

  const handleDismissAllAlerts = useCallback(() => {
    setDismissedAlertIds((prev) => {
      const next = new Set(prev);
      for (const alert of smartAlerts) {
        if (alert.dismissible) next.add(alert.id);
      }
      saveDismissedAlertIds(studyDateStr, next);
      return next;
    });
  }, [smartAlerts, studyDateStr]);

  const handleSmartAlertAction = useCallback(
    (action: SmartAlertAction) => {
      if (action.type === 'study') {
        setActivePracticeDrill(null);
        setActiveTab('study');
      } else if (action.type === 'streak') {
        setStreakModalOpen(true);
      } else if (action.type === 'progress') {
        setActivePracticeDrill(null);
        setActiveTab('progress');
        void store.ensureAllCatalogLoaded();
      } else if (action.type === 'open_weekly_recap') {
        triggerWeeklyRecapFocus();
      } else if (action.type === 'apply_smart_time') {
        const currentNotif = normalizeNotificationSettings(
          store.settings.notifications,
          detectUserTimezone()
        );
        void store
          .updateSettings({
            ...store.settings,
            notifications: {
              ...currentNotif,
              dailyReminderTime: action.recommendedTime,
              timezone: detectUserTimezone()
            }
          })
          .then(() => {
            showToast(`Đã đổi giờ nhắc sang ${action.recommendedTime}!`);
          });
      } else if (action.type === 'settings') {
        setActivePracticeDrill(null);
        setActiveTab('settings');
      } else if (action.type === 'practice_leeches') {
        store.startTargetedPractice(action.cardIds, { label: action.label });
        setActivePracticeDrill(null);
        setActiveTab('study');
      }
    },
    [showToast, store, triggerWeeklyRecapFocus]
  );

  const isPracticeFocusMode =
    activeTab === 'practice' && (activePracticeDrill !== null || bookSheetOpen);

  const assignmentBadgeCount = useMemo(
    () =>
      summarizeAssignmentsForWeek(
        store.studyAssignments,
        studyDateStr,
        store.weeklyIeltsEval.currentWeekKey
      ).urgentPendingCount,
    [store.studyAssignments, studyDateStr, store.weeklyIeltsEval.currentWeekKey]
  );

  return (
    <div className="mx-auto w-full max-w-[480px] h-[100dvh] flex flex-col bg-slate-50 dark:bg-slate-900 shadow-2xl relative overflow-hidden border-x border-slate-200/70 dark:border-slate-800/80">
      {!isPracticeFocusMode && (
        <Header
          streakEval={store.streakEval}
          status={store.saveState}
          userEmail={store.user?.email ?? null}
          userImage={store.user?.image ?? null}
          unreadAlertCount={unreadAlerts.length}
          hasUrgentAlert={hasUrgentAlert}
          onOpenNotifications={() => setNotificationsOpen(true)}
          onOpenAuth={() => {
            if (store.user) {
              setActiveTab('settings');
            } else {
              setAuthModalOpen(true);
            }
          }}
          onOpenStreak={() => setStreakModalOpen(true)}
        />
      )}

      {!store.ready ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white font-extrabold animate-pulse">
            VF
          </div>
          <p className="text-xs font-semibold">Đang nạp kho từ vựng an toàn...</p>
        </div>
      ) : (
        <>
          {activeTab === 'study' && (
            <StudyView
              cards={store.cards}
              customDecks={store.customDecks}
              streakEval={store.streakEval}
              studyDeckFilter={store.studyDeckFilter}
              studyUnitFilter={store.studyUnitFilter}
              studyQueue={store.studyQueue}
              currentCard={store.currentCard}
              queueCounts={store.queueCounts}
              practiceMode={store.practiceMode}
              practiceLabel={store.practiceLabel}
              practiceForcedMode={store.practiceForcedMode}
              sessionCompleted={store.sessionCompleted}
              reviewAttemptSeq={store.reviewAttemptSeq}
              canUndo={store.canUndo}
              nowTick={store.nowTick}
              accent={store.settings.accent}
              autoPlay={store.settings.autoPlay}
              settings={store.settings}
              onSelectDeck={store.selectStudyDeck}
              onSelectUnit={store.selectStudyUnit}
              onRate={store.rateCard}
              onUndo={store.undoLastReview}
              onBury={store.buryCard}
              onToggleSuspend={store.toggleSuspendCard}
              onLoadExtraNew={store.loadExtraNewCards}
              onStartPractice={store.startPracticeMode}
              onExitPractice={store.exitPracticeMode}
              recommendedSkillId={recommendedSkillId}
              onOpenPracticeSkill={openPracticeSkill}
              onGoToPracticeHub={() => {
                setActivePracticeDrill(null);
                setActiveTab('practice');
              }}
              onUpdateDictationStyle={(dictationStyle) => {
                void store.updateSettings({ ...store.settings, dictationStyle });
              }}
              onSavePersonalSentence={store.savePersonalSentence}
              onGoToVocab={() => setActiveTab('vocab')}
              onOpenDeckPicker={() => {
                setDeckPickerMode({ type: 'list' });
                setDeckPickerOpen(true);
              }}
              onAddWordToDeck={(deckId) => {
                setEditingCard(null);
                setWordModalDefaultDeck(deckId);
                setWordModalOpen(true);
              }}
              onBulkAddToDeck={(deckId) => {
                setBulkModalDefaultDeck(deckId);
                setBulkModalOpen(true);
              }}
              onOpenStreak={() => setStreakModalOpen(true)}
              onToast={showToast}
            />
          )}

          {activeTab === 'practice' && activePracticeDrill === null && !bookSheetOpen && (
            <PracticeHubView
              history={store.practiceHistory}
              weeklyEval={store.weeklyIeltsEval}
              realTestEval={store.weeklyRealTestEval}
              streakEval={store.streakEval}
              studyDateStr={studyDateStr}
              writingEnabled={true}
              assignments={store.studyAssignments}
              photoProofSummary={store.photoProofSummary}
              onSelectSkill={openPracticeSkill}
              onChangeRealTestTarget={(target) => {
                void store.updateSettings({
                  ...store.settings,
                  weeklyRealTestTarget: target
                });
              }}
              onOpenBookSheet={(assignment) => {
                setActivePracticeDrill(null);
                setBookSheetAssignment(assignment ?? null);
                setBookSheetOpen(true);
              }}
              onOpenVocabStudy={() => {
                setActivePracticeDrill(null);
                setActiveTab('study');
              }}
              onSaveAssignment={async (input) => {
                await store.saveStudyAssignment(input);
              }}
              onSaveAssignmentsBulk={async (inputs) => {
                await store.saveStudyAssignmentsBulk(inputs);
              }}
              onCompleteAssignment={async (id, input, options) => {
                await store.completeStudyAssignment(id, input, options);
              }}
              onReopenAssignment={store.reopenStudyAssignment}
              onDeleteAssignment={(assignment) =>
                setConfirmState({
                  title: 'Xóa bài tập này?',
                  message: `Bài "${assignment.title}" và các ảnh đính kèm trên máy sẽ bị xóa. Điểm tuần IELTS đã ghi nhận vẫn giữ nguyên.`,
                  onConfirm: () => {
                    void store.deleteStudyAssignment(assignment.id);
                  }
                })
              }
              onGetAssignmentPhotos={store.getAssignmentPhotos}
              onPruneOldPhotos={() =>
                setConfirmState({
                  title: 'Dọn ảnh cũ hơn 30 ngày?',
                  message:
                    'Chỉ xóa ảnh bài làm đã lưu trên máy quá 30 ngày để giải phóng bộ nhớ. Toàn bộ lịch sử bài tập, điểm số và Streak vẫn giữ nguyên 100%.',
                  onConfirm: () => {
                    void store.pruneOldAssignmentPhotos(30);
                  }
                })
              }
              onToast={showToast}
            />
          )}

          {activeTab === 'practice' && bookSheetOpen && (
            <Suspense
              fallback={
                <div className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin text-teal-500" aria-hidden="true" />
                  <span className="text-xs font-semibold">Đang mở phiếu trả lời...</span>
                </div>
              }
            >
              <BookAnswerSheetView
                initialAssignment={bookSheetAssignment}
                realTestEval={store.weeklyRealTestEval}
                onCompleteStandalone={(skill, result) => handlePracticeComplete(skill, result)}
                onCompleteAssignment={async (assignmentId, input) => {
                  await store.completeStudyAssignment(assignmentId, input);
                }}
                onSaveMistakeVocab={store.saveBookMistakeVocab}
                onLaunchRepairDrill={handleLaunchBookRepairDrill}
                onClose={() => {
                  setBookSheetOpen(false);
                  setBookSheetAssignment(null);
                }}
                onToast={showToast}
              />
            </Suspense>
          )}

          {activeTab === 'practice' && activePracticeDrill === 'reading' && (
            <ReadingView
              cards={store.cards}
              deckFilter={store.studyDeckFilter}
              unitFilter={store.studyUnitFilter}
              accent={store.settings.accent}
              audioSource={store.settings.audioSource}
              initialLaunch={readingLaunchConfig}
              onCompleteSession={(result) => handlePracticeComplete('reading', result)}
              onSaveKeyVocab={store.saveReadingKeyVocab}
              onClose={() => {
                setReadingLaunchConfig(null);
                setActivePracticeDrill(null);
              }}
              onToast={showToast}
            />
          )}

          {activeTab === 'practice' && activePracticeDrill === 'colloc' && (
            <LexicalDrillView
              cards={store.cards}
              deckFilter={store.studyDeckFilter}
              unitFilter={store.studyUnitFilter}
              accent={store.settings.accent}
              audioSource={store.settings.audioSource}
              onCompleteSession={(result) => handlePracticeComplete('colloc', result)}
              onClose={() => setActivePracticeDrill(null)}
              onToast={showToast}
            />
          )}

          {activeTab === 'practice' && activePracticeDrill === 'listening' && (
            <Suspense
              fallback={
                <div className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin text-sky-500" aria-hidden="true" />
                  <span className="text-xs font-semibold">Đang tải bài luyện Nghe...</span>
                </div>
              }
            >
              <ListeningDistractorView
                initialPartFilter={listeningLaunchConfig?.partFilter}
                initialBandFilter={listeningLaunchConfig?.bandFilter}
                onCompleteSession={(result) => handlePracticeComplete('listening', result)}
                onClose={() => {
                  setListeningLaunchConfig(null);
                  setActivePracticeDrill(null);
                }}
                onToast={showToast}
              />
            </Suspense>
          )}

          {activeTab === 'practice' && activePracticeDrill === 'speaking' && (
            <SpeakingView
              cards={store.cards}
              accent={store.settings.accent}
              audioSource={store.settings.audioSource}
              onCompleteSession={(result) => handlePracticeComplete('speaking', result)}
              onClose={() => setActivePracticeDrill(null)}
              onToast={showToast}
            />
          )}

          {activeTab === 'practice' && activePracticeDrill === 'writing' && (
            <WritingTask2View
              cards={store.cards}
              accent={store.settings.accent}
              audioSource={store.settings.audioSource}
              onCompleteSession={(result) => handlePracticeComplete('writing', result)}
              onClose={() => setActivePracticeDrill(null)}
              onToast={showToast}
            />
          )}

          {activeTab === 'vocab' && (
            <VocabView
              cards={store.cards}
              customDecks={store.customDecks}
              accent={store.settings.accent}
              audioSource={store.settings.audioSource}
              leechThreshold={store.settings.leechThreshold}
              onAddWord={(targetDeck) => {
                setEditingCard(null);
                setWordModalDefaultDeck(targetDeck);
                setWordModalOpen(true);
              }}
              onEditWord={(card) => {
                setEditingCard(card);
                setWordModalDefaultDeck(card.deck);
                setWordModalOpen(true);
              }}
              onResetWord={(card) =>
                setConfirmState({
                  title: 'Đặt lại tiến trình học?',
                  message: `Từ "${card.word}" sẽ quay về trạng thái "Từ mới" để bạn ôn lại từ đầu.`,
                  onConfirm: () => store.resetCard(card)
                })
              }
              onToggleSuspend={store.toggleSuspendCard}
              onDeleteWord={(card) =>
                setConfirmState({
                  title: `Xóa từ "${card.word}"?`,
                  message: 'Từ này sẽ bị ẩn khỏi kho học của bạn (có thể đồng bộ trên mọi thiết bị).',
                  onConfirm: () => store.deleteCard(card)
                })
              }
              onOpenBulk={(targetDeck) => {
                setBulkModalDefaultDeck(targetDeck);
                setBulkModalOpen(true);
              }}
              onCreateDeck={() => {
                setDeckPickerMode({ type: 'create' });
                setDeckPickerOpen(true);
              }}
              onEditDeck={(deck) => {
                setDeckPickerMode({ type: 'edit', deck });
                setDeckPickerOpen(true);
              }}
              onToast={showToast}
            />
          )}

          {activeTab === 'progress' && (
            <ProgressView
              cards={store.cards}
              customDecks={store.customDecks}
              reviewLogs={store.reviewLogs}
              practiceSessions={store.practiceSessions}
              studyAssignments={store.studyAssignments}
              weeklyEval={store.weeklyIeltsEval}
              realTestEval={store.weeklyRealTestEval}
              streakEval={store.streakEval}
              settings={store.settings}
              studentName={store.user?.name ?? null}
              activeStudyDeck={store.studyDeckFilter}
              highlightWeeklyRecap={weeklyRecapHighlight}
              onUpdateSettings={store.updateSettings}
              onOpenStreak={() => setStreakModalOpen(true)}
              onJumpToTier={(deckId, unitFilter) => {
                store.exitPracticeMode();
                store.selectStudyDeck(deckId);
                store.selectStudyUnit(unitFilter);
                setActivePracticeDrill(null);
                setActiveTab('study');
              }}
              onPracticeMistakes={(cardIds) => {
                store.startTargetedPractice(cardIds, {
                  label: '🎧 Luyện chính tả (Top từ hay sai)',
                  forcedMode: 'dictation'
                });
                setActivePracticeDrill(null);
                setActiveTab('study');
              }}
              onPracticeLeeches={(cardIds, label) => {
                store.startTargetedPractice(cardIds, { label });
                setActivePracticeDrill(null);
                setActiveTab('study');
              }}
              onToggleSuspend={store.toggleSuspendCard}
              onSaveMistakesToDeck={store.saveCardsToCustomDeck}
              onOpenReading={(config) =>
                openPracticeSkill('reading', { readingLaunch: config ?? null })
              }
              onToast={showToast}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              customDecks={store.customDecks}
              reviewLogs={store.reviewLogs}
              settings={store.settings}
              isPersisted={store.isPersisted}
              migrationMeta={store.migrationMeta}
              user={store.user}
              lastSyncedAt={store.lastSyncedAt}
              isSyncing={store.isSyncing}
              syncError={store.syncError}
              cloudConfigured={store.cloudConfigured}
              pushConfigured={store.pushConfigured}
              vapidPublicKey={store.vapidPublicKey}
              onUpdateSettings={store.updateSettings}
              onUpdateCustomDeck={store.saveCustomDeck}
              onOpenDeckManager={() => {
                setDeckPickerMode({ type: 'list' });
                setDeckPickerOpen(true);
              }}
              onExportBackup={store.exportBackup}
              onImportFile={async (file) => {
                const parsed = await store.parseImportFile(file);
                if (parsed) setPendingBackup(parsed);
              }}
              onOpenAuth={() => setAuthModalOpen(true)}
              onSyncNow={store.syncNow}
              onSignOut={store.signOut}
              onToast={showToast}
            />
          )}
        </>
      )}

      {!isPracticeFocusMode && (
        <BottomNav
          activeTab={activeTab}
          dueBadgeCount={store.studyQueue.length}
          practiceBadgeCount={assignmentBadgeCount}
          onSelectTab={(tab) => {
            setActivePracticeDrill(null);
            setBookSheetOpen(false);
            setBookSheetAssignment(null);
            setActiveTab(tab);
            if (tab === 'vocab' || tab === 'progress' || tab === 'settings') {
              void store.ensureAllCatalogLoaded();
            }
          }}
        />
      )}

      <OnboardingModal
        open={store.ready && store.needsOnboarding}
        onComplete={store.completeOnboarding}
      />

      <DeckPickerModal
        open={deckPickerOpen}
        initialMode={deckPickerMode}
        activeDeckId={store.studyDeckFilter}
        cards={store.cards}
        customDecks={store.customDecks}
        rolloverHour={store.settings.dayRolloverHour ?? 4}
        nowTick={store.nowTick}
        onClose={() => setDeckPickerOpen(false)}
        onSelectDeck={store.selectStudyDeck}
        onSaveDeck={store.saveCustomDeck}
        onDeleteDeck={store.deleteCustomDeck}
      />

      <WordModal
        open={wordModalOpen}
        editingCard={editingCard}
        customDecks={store.customDecks}
        defaultDeck={wordModalDefaultDeck ?? store.studyDeckFilter}
        onClose={() => {
          setWordModalOpen(false);
          setEditingCard(null);
        }}
        onSave={async (input) => {
          await store.saveWord(input);
          setWordModalOpen(false);
          setEditingCard(null);
        }}
      />

      <BulkModal
        open={bulkModalOpen}
        cards={store.cards}
        customDecks={store.customDecks}
        defaultDeck={bulkModalDefaultDeck ?? store.studyDeckFilter}
        onClose={() => setBulkModalOpen(false)}
        onEnsureCatalogLoaded={store.ensureAllCatalogLoaded}
        onCreateDeck={async (name) =>
          store.saveCustomDeck({
            name,
            icon: '📖',
            color: 'indigo',
            dailyNewLimit: 15,
            dailyReviewLimit: 100
          })
        }
        onSubmitEntries={async (entries, deck) => {
          await store.bulkAddStructured(entries, deck);
          setBulkModalOpen(false);
        }}
      />

      <ImportChoiceModal
        backup={pendingBackup}
        onCancel={() => setPendingBackup(null)}
        onConfirm={async (mode) => {
          if (!pendingBackup) return;
          const b = pendingBackup;
          setPendingBackup(null);
          await store.confirmImport(b, mode);
        }}
      />

      <AuthModal
        open={authModalOpen}
        googleEnabled={store.googleAuthEnabled}
        cloudConfigured={store.cloudConfigured}
        streak={store.stats.streak}
        onClose={() => setAuthModalOpen(false)}
        onSignIn={store.signIn}
        onSignUp={store.signUp}
        onGoogleSignIn={store.signInWithGoogle}
      />

      <StreakModal
        open={streakModalOpen}
        streakEval={store.streakEval}
        onClose={() => setStreakModalOpen(false)}
        onGoToStudy={() => setActiveTab('study')}
      />

      <NotificationCenterModal
        open={notificationsOpen}
        alerts={smartAlerts}
        dismissedIds={dismissedAlertIds}
        settings={store.settings}
        isLoggedIn={Boolean(store.user)}
        pushConfigured={store.pushConfigured}
        showPushNudge={!pushNudgeDismissed}
        onClose={() => setNotificationsOpen(false)}
        onAction={handleSmartAlertAction}
        onDismissAlert={handleDismissAlert}
        onDismissAll={handleDismissAllAlerts}
        onDismissPushNudge={() => {
          dismissPushNudge();
          setPushNudgeDismissed(true);
        }}
        onOpenSettings={() => {
          setActivePracticeDrill(null);
          setActiveTab('settings');
        }}
        onToast={showToast}
      />

      <ConfirmModal state={confirmState} onCancel={() => setConfirmState(null)} />

      <Toast message={toastMsg} />
    </div>
  );
}
