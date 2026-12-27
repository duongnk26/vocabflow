import { useCallback, useRef, useState } from 'react';
import { AuthModal } from './components/AuthModal';
import { BottomNav } from './components/BottomNav';
import { BulkModal } from './components/BulkModal';
import { ConfirmModal, type ConfirmState } from './components/ConfirmModal';
import { DeckPickerModal, type DeckPickerInitialMode } from './components/DeckPickerModal';
import { Header } from './components/Header';
import { ImportChoiceModal } from './components/ImportChoiceModal';
import { LexicalDrillView } from './components/LexicalDrillView';
import { OnboardingModal } from './components/OnboardingModal';
import { ParaphraseMatchView } from './components/ParaphraseMatchView';
import { ProgressView } from './components/ProgressView';
import { SettingsView } from './components/SettingsView';
import { StreakModal } from './components/StreakModal';
import { StudyView } from './components/StudyView';
import { Toast } from './components/Toast';
import { VocabView } from './components/VocabView';
import { WordModal } from './components/WordModal';
import type { ParsedBackup } from './domain/backup';
import { useVocabStore } from './hooks/useVocabStore';
import type { DeckId, EffectiveCard, TabId } from './types/vocab';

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
  const [paraphraseOpen, setParaphraseOpen] = useState(false);
  const [lexicalDrillOpen, setLexicalDrillOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [streakModalOpen, setStreakModalOpen] = useState(false);
  const [pendingBackup, setPendingBackup] = useState<ParsedBackup | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(null), 2400);
  }, []);

  const store = useVocabStore(showToast);

  return (
    <div className="mx-auto w-full max-w-[480px] h-[100dvh] flex flex-col bg-slate-50 dark:bg-slate-900 shadow-2xl relative overflow-hidden border-x border-slate-200/70 dark:border-slate-800/80">
      <Header
        streakEval={store.streakEval}
        status={store.saveState}
        userEmail={store.user?.email ?? null}
        userImage={store.user?.image ?? null}
        onOpenAuth={() => {
          if (store.user) {
            setActiveTab('settings');
          } else {
            setAuthModalOpen(true);
          }
        }}
        onOpenStreak={() => setStreakModalOpen(true)}
      />

      {!store.ready ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white font-extrabold animate-pulse">
            VF
          </div>
          <p className="text-xs font-semibold">Đang nạp kho từ vựng an toàn...</p>
        </div>
      ) : (
        <>
          {activeTab === 'study' && paraphraseOpen && (
            <ParaphraseMatchView
              cards={store.cards}
              deckFilter={store.studyDeckFilter}
              unitFilter={store.studyUnitFilter}
              accent={store.settings.accent}
              audioSource={store.settings.audioSource}
              onRecordPass={store.recordParaphrasePass}
              onClose={() => setParaphraseOpen(false)}
              onToast={showToast}
            />
          )}

          {activeTab === 'study' && lexicalDrillOpen && (
            <LexicalDrillView
              cards={store.cards}
              deckFilter={store.studyDeckFilter}
              unitFilter={store.studyUnitFilter}
              accent={store.settings.accent}
              audioSource={store.settings.audioSource}
              onRecordPass={store.recordParaphrasePass}
              onClose={() => setLexicalDrillOpen(false)}
              onToast={showToast}
            />
          )}

          {activeTab === 'study' && !paraphraseOpen && !lexicalDrillOpen && (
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
              onStartParaphrase={() => {
                setLexicalDrillOpen(false);
                setParaphraseOpen(true);
                void store.ensureParaphraseCatalog();
              }}
              onStartLexicalDrill={() => {
                setParaphraseOpen(false);
                setLexicalDrillOpen(true);
                void store.ensureLexicalDrillCatalog();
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
              streakEval={store.streakEval}
              settings={store.settings}
              activeStudyDeck={store.studyDeckFilter}
              onUpdateSettings={store.updateSettings}
              onOpenStreak={() => setStreakModalOpen(true)}
              onJumpToTier={(deckId, unitFilter) => {
                store.exitPracticeMode();
                store.selectStudyDeck(deckId);
                store.selectStudyUnit(unitFilter);
                setParaphraseOpen(false);
                setLexicalDrillOpen(false);
                setActiveTab('study');
              }}
              onPracticeMistakes={(cardIds) => {
                store.startTargetedPractice(cardIds, {
                  label: '🎧 Luyện chính tả (Top từ hay sai)',
                  forcedMode: 'dictation'
                });
                setParaphraseOpen(false);
                setLexicalDrillOpen(false);
                setActiveTab('study');
              }}
              onPracticeLeeches={(cardIds, label) => {
                store.startTargetedPractice(cardIds, { label });
                setParaphraseOpen(false);
                setLexicalDrillOpen(false);
                setActiveTab('study');
              }}
              onToggleSuspend={store.toggleSuspendCard}
              onSaveMistakesToDeck={store.saveCardsToCustomDeck}
              onToast={showToast}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              customDecks={store.customDecks}
              settings={store.settings}
              isPersisted={store.isPersisted}
              migrationMeta={store.migrationMeta}
              user={store.user}
              lastSyncedAt={store.lastSyncedAt}
              isSyncing={store.isSyncing}
              syncError={store.syncError}
              cloudConfigured={store.cloudConfigured}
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

      <BottomNav
        activeTab={activeTab}
        dueBadgeCount={store.studyQueue.length}
        onSelectTab={(tab) => {
          setParaphraseOpen(false);
          setLexicalDrillOpen(false);
          setActiveTab(tab);
          if (tab === 'vocab' || tab === 'progress' || tab === 'settings') {
            void store.ensureAllCatalogLoaded();
          }
        }}
      />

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

      <ConfirmModal state={confirmState} onCancel={() => setConfirmState(null)} />

      <Toast message={toastMsg} />
    </div>
  );
}
