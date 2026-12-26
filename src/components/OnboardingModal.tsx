import { useState } from 'react';
import { KiwiMascot } from './KiwiMascot';
import type { BuiltInDeckId } from '../types/vocab';

export interface OnboardingChoice {
  deck: BuiltInDeckId;
  initialUnit?: string;
}

interface OnboardingModalProps {
  open: boolean;
  onComplete: (choice: OnboardingChoice) => Promise<void>;
}

const GOAL_OPTIONS: Array<{
  id: string;
  deck: BuiltInDeckId;
  initialUnit?: string;
  icon: string;
  title: string;
  badge?: string;
  subtitle: string;
  meta: string;
}> = [
  {
    id: 'ielts',
    deck: 'ielts4to6',
    initialUnit: 'all',
    icon: '🎯',
    title: 'Luyện IELTS 4.0 → 6.0',
    badge: 'Khuyên dùng',
    subtitle: 'Từ học thuật AWL, Writing Task 1, từ nối & collocations chuẩn 12 chủ đề IELTS.',
    meta: '682 mục • 50% cụm từ & collocations'
  },
  {
    id: 'oxford',
    deck: 'oxford3000',
    initialUnit: 'a1-a2',
    icon: '🌍',
    title: 'Nền tảng Oxford 3000 (A1 → B2)',
    subtitle: 'Củng cố từ vựng cốt lõi theo tần suất thực tế, 100% có ví dụ song ngữ Anh–Việt.',
    meta: '3,446 từ • Bắt đầu từ A1–A2'
  },
  {
    id: 'grade11',
    deck: 'grade11',
    initialUnit: 'all',
    icon: '📘',
    title: 'Tiếng Anh 11 (Global Success)',
    subtitle: 'Bám sát 10 Unit sách giáo khoa THPT với phát âm chuẩn và ví dụ dễ nhớ.',
    meta: '180 từ • 10 Unit SGK'
  }
];

export function OnboardingModal({ open, onComplete }: OnboardingModalProps) {
  const [selectingId, setSelectingId] = useState<string | null>(null);

  if (!open) return null;

  const handleSelect = async (opt: (typeof GOAL_OPTIONS)[number]) => {
    if (selectingId) return;
    setSelectingId(opt.id);
    try {
      await onComplete({ deck: opt.deck, initialUnit: opt.initialUnit });
    } finally {
      setSelectingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        style={{ paddingBottom: 'max(20px, var(--sab))' }}
        className="sheet-enter w-full max-w-[460px] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl border-t sm:border border-slate-200 dark:border-slate-800 space-y-4"
      >
        <div className="text-center space-y-1.5 pt-1">
          <div className="w-16 h-16 mx-auto rounded-2xl overflow-hidden shadow-md shadow-violet-500/25">
            <KiwiMascot
              size={64}
              expression="happy"
              backdrop
              sticker
              showGlasses
              showFlashcard
              animated
              aria-label="KiwiVocab mascot"
            />
          </div>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
            Chào mừng đến với KiwiVocab
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Chọn mục tiêu học chính để bắt đầu ngay. Bạn có thể chuyển đổi qua lại cả 3 kho từ bất cứ lúc nào.
          </p>
        </div>

        <div className="space-y-2.5">
          {GOAL_OPTIONS.map((opt) => {
            const busy = selectingId === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={selectingId !== null}
                onClick={() => void handleSelect(opt)}
                className={`w-full text-left p-3.5 rounded-2xl border transition flex items-start gap-3 ${
                  opt.badge
                    ? 'bg-indigo-50/70 dark:bg-indigo-950/35 border-indigo-300 dark:border-indigo-700 hover:border-indigo-500'
                    : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                } ${selectingId !== null && !busy ? 'opacity-60' : 'active:scale-[0.99]'}`}
              >
                <span className="text-2xl leading-none mt-0.5 shrink-0">{opt.icon}</span>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {opt.title}
                    </span>
                    {opt.badge && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-600 text-white">
                        {opt.badge}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
                    {opt.subtitle}
                  </p>
                  <div className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                    {busy ? 'Đang nạp kho từ...' : opt.meta}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
