import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
  formatLexicalListInput,
  hasLexicalEnrichment,
  parseLexicalListInput,
  VALID_BAND_TARGETS
} from '../domain/lexical';
import type { CustomDeck, DeckId, EffectiveCard, IeltsBandTarget } from '../types/vocab';

interface WordModalProps {
  open: boolean;
  editingCard: EffectiveCard | null;
  customDecks: CustomDeck[];
  defaultDeck?: DeckId;
  onClose: () => void;
  onSave: (input: {
    id?: string;
    deck?: DeckId;
    word: string;
    pos: string;
    ipa: string;
    tag: string;
    meaning: string;
    exampleEn: string;
    exampleVi: string;
    note: string;
    collocations?: string[];
    synonyms?: string[];
    wordFamily?: string[];
    bandTarget?: IeltsBandTarget | null;
  }) => Promise<void>;
}

export function WordModal({
  open,
  editingCard,
  customDecks,
  defaultDeck,
  onClose,
  onSave
}: WordModalProps) {
  const [deck, setDeck] = useState<DeckId>('ielts4to6');
  const [word, setWord] = useState('');
  const [pos, setPos] = useState('noun');
  const [ipa, setIpa] = useState('');
  const [tag, setTag] = useState('');
  const [meaning, setMeaning] = useState('');
  const [exampleEn, setExampleEn] = useState('');
  const [exampleVi, setExampleVi] = useState('');
  const [note, setNote] = useState('');
  const [collocationsText, setCollocationsText] = useState('');
  const [synonymsText, setSynonymsText] = useState('');
  const [wordFamilyText, setWordFamilyText] = useState('');
  const [bandTarget, setBandTarget] = useState<IeltsBandTarget | ''>('');
  const [lexicalOpen, setLexicalOpen] = useState(false);
  const wordInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    if (editingCard) {
      setDeck(editingCard.deck);
      setWord(editingCard.word);
      setPos(editingCard.pos || 'noun');
      setIpa(editingCard.ipa || '');
      setTag(editingCard.tag || '');
      setMeaning(editingCard.meaning);
      setExampleEn(editingCard.exampleEn || '');
      setExampleVi(editingCard.exampleVi || '');
      setNote(editingCard.note || '');
      setCollocationsText(formatLexicalListInput(editingCard.collocations));
      setSynonymsText(formatLexicalListInput(editingCard.synonyms));
      setWordFamilyText(formatLexicalListInput(editingCard.wordFamily));
      setBandTarget(editingCard.bandTarget || '');
      setLexicalOpen(hasLexicalEnrichment(editingCard) || Boolean(editingCard.bandTarget));
    } else {
      setDeck(defaultDeck || 'ielts4to6');
      setWord('');
      setPos('noun');
      setIpa('');
      setTag('');
      setMeaning('');
      setExampleEn('');
      setExampleVi('');
      setNote('');
      setCollocationsText('');
      setSynonymsText('');
      setWordFamilyText('');
      setBandTarget('');
      setLexicalOpen(false);
    }
    const t = setTimeout(() => wordInputRef.current?.focus(), 100);
    return () => clearTimeout(t);
  }, [open, editingCard, defaultDeck]);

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
            const parsedCols = parseLexicalListInput(collocationsText);
            const parsedSyns = parseLexicalListInput(synonymsText);
            const parsedWf = parseLexicalListInput(wordFamilyText);
            await onSave({
              id: editingCard?.id,
              deck: editingCard?.isCatalog ? editingCard.deck : deck,
              word: word.trim(),
              pos,
              ipa: ipa.trim(),
              tag: tag.trim() || 'general',
              meaning: meaning.trim(),
              exampleEn: exampleEn.trim(),
              exampleVi: exampleVi.trim(),
              note: note.trim(),
              ...(editingCard || parsedCols.length > 0 ? { collocations: parsedCols } : {}),
              ...(editingCard || parsedSyns.length > 0 ? { synonyms: parsedSyns } : {}),
              ...(editingCard || parsedWf.length > 0 ? { wordFamily: parsedWf } : {}),
              ...(editingCard || bandTarget ? { bandTarget: bandTarget || null } : {})
            });
          }}
          className="flex-1 overflow-y-auto space-y-3 py-3 no-scrollbar"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Bộ từ (Deck)
            </label>
            <select
              value={deck}
              disabled={Boolean(editingCard?.isCatalog)}
              onChange={(e) => setDeck(e.target.value as DeckId)}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-60 text-sm font-semibold outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <optgroup label="Kho từ chuẩn">
                <option value="ielts4to6">🎯 IELTS 4.0 → 6.0</option>
                <option value="ielts6to65">🚀 IELTS 6.0 → 6.5</option>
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
            {editingCard?.isCatalog && (
              <p className="text-[11px] text-slate-400 mt-1">
                Từ thuộc kho chuẩn cố định bộ từ gốc.
              </p>
            )}
          </div>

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
                <option value="noun phrase">noun phrase</option>
                <option value="verb phrase">verb phrase</option>
                <option value="phrasal verb">phrasal verb</option>
                <option value="adj phrase">adj phrase</option>
                <option value="phrase">phrase</option>
                <option value="idiom">idiom</option>
                <option value="conj">conj</option>
                <option value="prep">prep</option>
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
              placeholder="Mẹo ghi nhớ cá nhân..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {/* IELTS Lexical Resource Enrichment (Collapsible) */}
          <div className="rounded-2xl border border-indigo-200/70 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/20 overflow-hidden">
            <button
              type="button"
              onClick={() => setLexicalOpen((prev) => !prev)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-left"
            >
              <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                📚 Mở rộng IELTS (Collocations, Đồng nghĩa, Họ từ, Band)
              </span>
              {lexicalOpen ? (
                <ChevronUp className="w-4 h-4 text-indigo-500 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-indigo-500 shrink-0" />
              )}
            </button>

            {lexicalOpen && (
              <div className="px-3.5 pb-3.5 pt-1 space-y-2.5 border-t border-indigo-100 dark:border-indigo-900/50">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Mục tiêu Band IELTS
                  </label>
                  <select
                    value={bandTarget}
                    onChange={(e) => setBandTarget(e.target.value as IeltsBandTarget | '')}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">Không chọn</option>
                    {VALID_BAND_TARGETS.map((b) => (
                      <option key={b} value={b}>
                        Band {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Collocations (ngăn cách bằng dấu phẩy)
                  </label>
                  <input
                    type="text"
                    value={collocationsText}
                    onChange={(e) => setCollocationsText(e.target.value)}
                    placeholder="pose a threat, tackle a threat"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Paraphrase / Đồng nghĩa (ngăn cách bằng dấu phẩy)
                  </label>
                  <input
                    type="text"
                    value={synonymsText}
                    onChange={(e) => setSynonymsText(e.target.value)}
                    placeholder="mitigate, alleviate, ease"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Họ từ / Word Family (ngăn cách bằng dấu phẩy)
                  </label>
                  <input
                    type="text"
                    value={wordFamilyText}
                    onChange={(e) => setWordFamilyText(e.target.value)}
                    placeholder="economy (n), economic (adj), economical (adj)"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
            )}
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
