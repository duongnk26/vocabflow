import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, HelpCircle, X } from 'lucide-react';
import type {
  PracticeSessionInput,
  PracticeSessionRewardDelta
} from '../domain/practiceMotivation';
import type { ReadingKeyVocab } from '../domain/readingPassage';
import type { ReadingLaunchConfig } from '../domain/readingProgress';
import { stopSpeaking } from '../domain/tts';
import type { AccentPreference, AudioSourcePreference, DeckId, EffectiveCard } from '../types/vocab';
import { MicroPassageView } from './MicroPassageView';
import { ParaphraseMatchView } from './ParaphraseMatchView';
import { SentenceLabView } from './SentenceLabView';

interface ReadingViewProps {
  cards: EffectiveCard[];
  deckFilter: DeckId;
  unitFilter: string;
  accent: AccentPreference;
  audioSource?: AudioSourcePreference;
  initialLaunch?: ReadingLaunchConfig | null;
  onCompleteSession?: (
    result: Omit<PracticeSessionInput, 'skill'>
  ) => Promise<PracticeSessionRewardDelta | null> | void;
  onSaveKeyVocab?: (vocabItems: ReadingKeyVocab[], passageTitle: string) => Promise<number | void> | void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

type ReadingWorkspace = 'passage' | 'drill';
type ReadingDrillSubMode = 'paraphrase' | 'sentence';

function ReadingHelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Safari fallback for light-dismiss when closedby="any" is unavailable
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        if (open) onClose();
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="study-sheet-dialog m-0 mt-auto sm:m-auto w-full max-w-[480px] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl p-0 overflow-hidden"
    >
      {open && (
        <div style={{ paddingBottom: 'max(16px, var(--sab))' }} className="flex flex-col">
          <div className="pt-2.5 pb-1 flex justify-center sm:hidden">
            <span
              className="w-9 h-1 rounded-full bg-slate-300 dark:bg-slate-700"
              aria-hidden="true"
            />
          </div>
          <div className="px-5 pt-2 sm:pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h3 id={titleId} className="text-base font-extrabold text-slate-900 dark:text-white">
              Chiến thuật IELTS Reading 4→6
            </h3>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300 transition active:scale-95"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="px-5 py-4 space-y-3.5">
            {[
              {
                n: '1',
                title: 'Scanning & Điền từ (ăn điểm chắc chắn)',
                desc: 'Xác định loại từ cần điền trước khi tìm trong đoạn. Chép đúng nguyên mẫu từ bài đọc và tuyệt đối không vượt giới hạn số từ.'
              },
              {
                n: '2',
                title: 'Phân biệt FALSE và NOT GIVEN',
                desc: 'FALSE chỉ khi bài đọc khẳng định điều trái ngược trực tiếp. NOT GIVEN khi không đủ dữ kiện. Luôn để ý từ cực đoan: all, only, never, most.'
              },
              {
                n: '3',
                title: 'Skimming tiêu đề (Heading Match)',
                desc: 'Đọc câu mở đầu + kết đoạn để nắm ý bao quát. Tránh phương án chỉ lặp lại 1 chi tiết phụ đúng nhưng hẹp.'
              },
              {
                n: '4',
                title: 'Paraphrase & Quy chiếu đại từ',
                desc: 'Dùng tab "Paraphrase & Câu" để quen với việc đổi cấu trúc chủ/bị động, danh từ hóa và hiểu this/they/the former đang chỉ đối tượng nào.'
              }
            ].map((step) => (
              <div key={step.n} className="flex items-start gap-3">
                <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                  {step.n}
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {step.title}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={onClose}
              className="w-full mt-1 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm transition active:scale-[0.99]"
            >
              Đã hiểu
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}

export function ReadingView({
  cards,
  deckFilter,
  unitFilter,
  accent,
  audioSource,
  initialLaunch,
  onCompleteSession,
  onSaveKeyVocab,
  onClose,
  onToast
}: ReadingViewProps) {
  const [activeWorkspace, setActiveWorkspace] = useState<ReadingWorkspace>(
    initialLaunch?.workspace ?? 'passage'
  );
  const [drillVisited, setDrillVisited] = useState(initialLaunch?.workspace === 'drill');
  const [drillSubMode, setDrillSubMode] = useState<ReadingDrillSubMode>(
    initialLaunch?.drillSubMode ?? 'paraphrase'
  );
  const [helpOpen, setHelpOpen] = useState(false);

  return (
    <main className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-900">
      {/* Unified Single-Bar Focus Header */}
      <div
        style={{ paddingTop: 'max(8px, var(--sat))' }}
        className="shrink-0 px-3.5 pb-2 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2"
      >
        <button
          type="button"
          onClick={() => {
            stopSpeaking();
            onClose();
          }}
          aria-label="Quay lại Luyện thi"
          className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 transition active:scale-95"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </button>

        <div
          role="tablist"
          aria-label="Chế độ luyện Đọc"
          className="flex-1 max-w-[270px] grid grid-cols-2 gap-0.5 p-0.5 rounded-2xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeWorkspace === 'passage'}
            onClick={() => {
              stopSpeaking();
              setActiveWorkspace('passage');
            }}
            className={`py-1.5 px-2 rounded-[13px] text-[11.5px] font-extrabold whitespace-nowrap transition active:scale-[0.99] flex items-center justify-center gap-1 ${
              activeWorkspace === 'passage'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Đoạn đọc IELTS</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeWorkspace === 'drill'}
            onClick={() => {
              stopSpeaking();
              setDrillVisited(true);
              setActiveWorkspace('drill');
            }}
            className={`py-1.5 px-2 rounded-[13px] text-[11.5px] font-extrabold whitespace-nowrap transition active:scale-[0.99] flex items-center justify-center gap-1 ${
              activeWorkspace === 'drill'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <span>Paraphrase & Câu</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          aria-label="Chiến thuật làm bài Đọc"
          className="w-9 h-9 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 flex items-center justify-center shrink-0 transition active:scale-95"
        >
          <HelpCircle className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Primary Workspace: IELTS Micro-Passages */}
      <div
        className={
          activeWorkspace === 'passage' ? 'flex-1 flex flex-col min-h-0' : 'hidden'
        }
      >
        <MicroPassageView
          accent={accent}
          audioSource={audioSource}
          initialBandFilter={initialLaunch?.bandFilter}
          initialQuestionTypeFilter={initialLaunch?.questionTypeFilter}
          onCompleteSession={onCompleteSession}
          onSaveKeyVocab={onSaveKeyVocab}
          onClose={onClose}
          onToast={onToast}
        />
      </div>

      {/* Secondary Keep-Alive Workspace: Paraphrase Match & Sentence Lab */}
      {drillVisited && (
        <div
          className={
            activeWorkspace === 'drill' ? 'flex-1 flex flex-col min-h-0' : 'hidden'
          }
        >
          {/* Calm underline sub-mode switcher */}
          <div
            role="tablist"
            aria-label="Chế độ luyện Paraphrase và Câu"
            className="shrink-0 px-4 bg-white/70 dark:bg-slate-900/70 border-b border-slate-200/80 dark:border-slate-800 grid grid-cols-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={drillSubMode === 'paraphrase'}
              onClick={() => {
                stopSpeaking();
                setDrillSubMode('paraphrase');
              }}
              className={`relative py-2.5 text-xs font-extrabold transition ${
                drillSubMode === 'paraphrase'
                  ? 'text-indigo-600 dark:text-indigo-300'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <span>Paraphrase từ vựng</span>
              {drillSubMode === 'paraphrase' && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-6 bottom-0 h-0.5 rounded-full bg-indigo-500 dark:bg-indigo-400"
                />
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={drillSubMode === 'sentence'}
              onClick={() => {
                stopSpeaking();
                setDrillSubMode('sentence');
              }}
              className={`relative py-2.5 text-xs font-extrabold transition ${
                drillSubMode === 'sentence'
                  ? 'text-sky-600 dark:text-sky-300'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <span>Câu phức & Quy chiếu</span>
              {drillSubMode === 'sentence' && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-6 bottom-0 h-0.5 rounded-full bg-sky-500 dark:bg-sky-400"
                />
              )}
            </button>
          </div>

          <div
            className={
              drillSubMode === 'paraphrase' ? 'flex-1 flex flex-col min-h-0' : 'hidden'
            }
          >
            <ParaphraseMatchView
              cards={cards}
              deckFilter={deckFilter}
              unitFilter={unitFilter}
              accent={accent}
              audioSource={audioSource}
              initialBandFilter={initialLaunch?.paraphraseBandFilter}
              embedded={true}
              onCompleteSession={onCompleteSession}
              onClose={onClose}
              onToast={onToast}
            />
          </div>

          <div
            className={
              drillSubMode === 'sentence' ? 'flex-1 flex flex-col min-h-0' : 'hidden'
            }
          >
            <SentenceLabView
              accent={accent}
              audioSource={audioSource}
              onCompleteSession={onCompleteSession}
              onClose={onClose}
              onToast={onToast}
            />
          </div>
        </div>
      )}

      <ReadingHelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </main>
  );
}
