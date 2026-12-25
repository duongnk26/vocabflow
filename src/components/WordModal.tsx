import { useEffect, useRef, useState } from 'react';
import type { EffectiveCard } from '../types/vocab';

interface WordModalProps {
  open: boolean;
  editingCard: EffectiveCard | null;
  onClose: () => void;
  onSave: (input: {
    id?: string;
    word: string;
    pos: string;
    ipa: string;
    tag: string;
    meaning: string;
    exampleEn: string;
    exampleVi: string;
    note: string;
  }) => Promise<void>;
}

export function WordModal({ open, editingCard, onClose, onSave }: WordModalProps) {
  const [word, setWord] = useState('');
  const [pos, setPos] = useState('noun');
  const [ipa, setIpa] = useState('');
  const [tag, setTag] = useState('');
  const [meaning, setMeaning] = useState('');
  const [exampleEn, setExampleEn] = useState('');
  const [exampleVi, setExampleVi] = useState('');
  const [note, setNote] = useState('');
  const wordInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    if (editingCard) {
      setWord(editingCard.word);
      setPos(editingCard.pos || 'noun');
      setIpa(editingCard.ipa || '');
      setTag(editingCard.tag || '');
      setMeaning(editingCard.meaning);
      setExampleEn(editingCard.exampleEn || '');
      setExampleVi(editingCard.exampleVi || '');
      setNote(editingCard.note || '');
    } else {
      setWord('');
      setPos('noun');
      setIpa('');
      setTag('');
      setMeaning('');
      setExampleEn('');
      setExampleVi('');
      setNote('');
    }
    const t = setTimeout(() => wordInputRef.current?.focus(), 100);
    return () => clearTimeout(t);
  }, [open, editingCard]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        style={{ paddingBottom: 'max(16px, var(--sab))' }}
        className="sheet-enter w-full max-w-[480px] max-h-[92dvh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-5 flex flex-col shadow-2xl border-t sm:border border-slate-200 dark:border-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <h3 className="text-base font-extrabold">
            {editingCard ? 'Chỉnh sửa từ vựng' : 'Thêm từ vựng mới'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
          >
            ✕
          </button>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!word.trim() || !meaning.trim()) return;
            await onSave({
              id: editingCard?.id,
              word: word.trim(),
              pos,
              ipa: ipa.trim(),
              tag: tag.trim() || 'general',
              meaning: meaning.trim(),
              exampleEn: exampleEn.trim(),
              exampleVi: exampleVi.trim(),
              note: note.trim()
            });
          }}
          className="flex-1 overflow-y-auto space-y-3 py-3 no-scrollbar"
        >
          <div className="grid grid-cols-3 gap-2.5">
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Từ tiếng Anh *
              </label>
              <input
                ref={wordInputRef}
                type="text"
                required
                value={word}
                onChange={(e) => setWord(e.target.value)}
                placeholder="vd: resilient"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-semibold outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Loại từ
              </label>
              <select
                value={pos}
                onChange={(e) => setPos(e.target.value)}
                className="w-full px-2.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="noun">noun (n)</option>
                <option value="verb">verb (v)</option>
                <option value="adj">adj</option>
                <option value="adv">adv</option>
                <option value="phrase">phrase</option>
                <option value="idiom">idiom</option>
                <option value="noun phrase">noun phrase</option>
                <option value="word">word</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Phiên âm IPA
              </label>
              <input
                type="text"
                value={ipa}
                onChange={(e) => setIpa(e.target.value)}
                placeholder="/rɪˈzɪliənt/"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-mono outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Tag chủ đề
              </label>
              <input
                type="text"
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                placeholder="ielts, work, daily..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Nghĩa tiếng Việt *
            </label>
            <input
              type="text"
              required
              value={meaning}
              onChange={(e) => setMeaning(e.target.value)}
              placeholder="vd: kiên cường, phục hồi nhanh"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-medium outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Câu ví dụ tiếng Anh
            </label>
            <textarea
              rows={2}
              value={exampleEn}
              onChange={(e) => setExampleEn(e.target.value)}
              placeholder="She is resilient enough to overcome any setback."
              className="w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Dịch nghĩa ví dụ
            </label>
            <input
              type="text"
              value={exampleVi}
              onChange={(e) => setExampleVi(e.target.value)}
              placeholder="Cô ấy đủ kiên cường để vượt qua mọi trở ngại."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Ghi chú / Mẹo nhớ
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Collocation, từ đồng nghĩa..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="pt-2 flex gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold text-sm"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="flex-[2] py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-md shadow-indigo-500/20"
            >
              Lưu từ vựng
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
