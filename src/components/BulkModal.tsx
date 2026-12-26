import { useEffect, useState } from 'react';
import { isCustomDeckId } from '../domain/customDecks';
import type { CustomDeck, DeckId } from '../types/vocab';

interface BulkModalProps {
  open: boolean;
  customDecks: CustomDeck[];
  defaultDeck?: DeckId;
  onClose: () => void;
  onSubmit: (rawText: string, tag: string, deck: DeckId) => Promise<void>;
}

function defaultTagForDeck(deck: DeckId): string {
  if (deck === 'grade11') return 'Unit 1';
  if (deck === 'ielts4to6') return 'IELTS: Education';
  if (isCustomDeckId(deck)) return 'general';
  return 'Oxford 3000: Core';
}

export function BulkModal({
  open,
  customDecks,
  defaultDeck,
  onClose,
  onSubmit
}: BulkModalProps) {
  const [text, setText] = useState('');
  const [deck, setDeck] = useState<DeckId>(defaultDeck || 'ielts4to6');
  const [tag, setTag] = useState(() => defaultTagForDeck(defaultDeck || 'ielts4to6'));

  useEffect(() => {
    if (!open) return;
    const nextDeck = defaultDeck || 'ielts4to6';
    setDeck(nextDeck);
    setTag(defaultTagForDeck(nextDeck));
  }, [open, defaultDeck]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        style={{ paddingBottom: 'max(16px, var(--sab))' }}
        className="sheet-enter w-full max-w-[480px] max-h-[90dvh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-5 flex flex-col shadow-2xl border-t sm:border border-slate-200 dark:border-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-base font-extrabold">Thêm nhanh hàng loạt</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
          >
            ✕
          </button>
        </div>

        <div className="py-3 space-y-3 overflow-y-auto">
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Nhập mỗi từ 1 dòng theo cú pháp:{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-indigo-600 dark:text-indigo-400">
              từ | phiên âm | nghĩa | ví dụ
            </code>{' '}
            (có thể bỏ qua phiên âm hoặc ví dụ).
          </p>
          <textarea
            rows={6}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'life expectancy | /ˈlaɪf ɪkspektənsi/ | tuổi thọ | Life expectancy has increased significantly.\nmitigate | làm giảm nhẹ | We need to mitigate the risks.\ncrowdfunding | gây quỹ cộng đồng'}
            className="w-full p-3.5 rounded-2xl bg-slate-100 dark:bg-slate-800 text-sm font-mono outline-none focus:ring-2 focus:ring-indigo-500"
          />

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Bộ từ đích (Deck)
            </label>
            <select
              value={deck}
              onChange={(e) => {
                const next = e.target.value as DeckId;
                setDeck(next);
                setTag(defaultTagForDeck(next));
              }}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-semibold outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <optgroup label="Kho từ chuẩn">
                <option value="ielts4to6">🎯 IELTS 4.0 → 6.0</option>
                <option value="oxford3000">🌍 Oxford 3000</option>
                <option value="grade11">📘 Tiếng Anh 11</option>
              </optgroup>
              {customDecks.length > 0 && (
                <optgroup label="Bộ từ của tôi">
                  {customDecks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.icon} {d.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Tag chủ đề chung cho đợt này
            </label>
            <input
              type="text"
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm outline-none"
            />
          </div>
        </div>

        <div className="pt-2 flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 font-semibold text-sm"
          >
            Đóng
          </button>
          <button
            type="button"
            onClick={async () => {
              await onSubmit(text, tag, deck);
              setText('');
            }}
            className="flex-[2] py-3 rounded-2xl bg-indigo-600 text-white font-bold text-sm shadow-md shadow-indigo-500/20"
          >
            Nhập vào kho
          </button>
        </div>
      </div>
    </div>
  );
}
