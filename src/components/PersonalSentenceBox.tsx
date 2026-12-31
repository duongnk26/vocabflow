import { useEffect, useMemo, useState } from 'react';
import { Check, Pencil, PenLine, Trash2, Volume2 } from 'lucide-react';
import { MAX_PERSONAL_SENTENCE_LEN } from '../domain/lexical';
import { buildClozeSentence } from '../domain/studyModes';
import { speakText } from '../domain/tts';
import type { AccentPreference, AudioSourcePreference, EffectiveCard } from '../types/vocab';

interface PersonalSentenceBoxProps {
  card: EffectiveCard;
  isLeech: boolean;
  accent: AccentPreference;
  audioSource?: AudioSourcePreference;
  onSave: (card: EffectiveCard, sentence: string) => Promise<void>;
  onToast: (msg: string) => void;
}

export function PersonalSentenceBox({
  card,
  isLeech,
  accent,
  audioSource,
  onSave,
  onToast
}: PersonalSentenceBoxProps) {
  const savedSentence = (card.personalSentence ?? '').trim();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(savedSentence);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setEditing(false);
    setDraft((card.personalSentence ?? '').trim());
    setSaving(false);
  }, [card.id, card.personalSentence]);

  const usesTargetWord = useMemo(() => {
    const trimmed = draft.trim();
    if (!trimmed) return false;
    return Boolean(buildClozeSentence(card.word, trimmed));
  }, [card.word, draft]);

  const isMatureOrLeech = isLeech || card.interval >= 14;

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSave(card, draft.trim());
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSave(card, '');
      setDraft('');
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <div
        className="mt-3 rounded-2xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-800/60 p-3 space-y-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-teal-800 dark:text-teal-300 flex items-center gap-1">
            <PenLine className="w-3.5 h-3.5" />
            <span>Câu ví dụ cá nhân</span>
          </span>
          <span className="text-[10px] font-mono font-semibold text-slate-400">
            {draft.length}/{MAX_PERSONAL_SENTENCE_LEN}
          </span>
        </div>

        <textarea
          rows={2}
          maxLength={MAX_PERSONAL_SENTENCE_LEN}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Viết 1 câu thực tế có dùng "${card.word}"...`}
          autoFocus
          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-800/70 text-xs sm:text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500 resize-none leading-relaxed"
        />

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold ${
              usesTargetWord
                ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                : 'bg-white/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200/70 dark:border-slate-700'
            }`}
          >
            {usesTargetWord ? (
              <>
                <Check className="w-3 h-3" />
                <span>Đã dùng &ldquo;{card.word}&rdquo;</span>
              </>
            ) : (
              <span>Gợi ý: thử lồng &ldquo;{card.word}&rdquo; vào câu</span>
            )}
          </span>

          <div className="flex items-center gap-1.5 ml-auto">
            {savedSentence && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleClear()}
                className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-rose-200/80 dark:border-rose-800/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition active:scale-95 disabled:opacity-50"
                title="Xóa câu cá nhân"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setDraft(savedSentence);
                setEditing(false);
              }}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 transition active:scale-95 disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={saving || draft.trim() === savedSentence}
              onClick={() => void handleSave()}
              className="px-3 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-bold transition active:scale-95 disabled:opacity-50"
            >
              {saving ? 'Đang lưu...' : 'Lưu'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (savedSentence) {
    return (
      <div
        className="mt-3.5 pt-3 border-t border-slate-100 dark:border-slate-700/60 space-y-1"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-teal-700 dark:text-teal-300">
            ✍️ Câu của bạn
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                void speakText(savedSentence, {
                  accent,
                  rate: 0.95,
                  audioSource,
                  audioScope: 'sentence',
                  onUnsupported: onToast
                })
              }
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/50 transition active:scale-95"
              title="Nghe câu của bạn"
            >
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Nghe</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(savedSentence);
                setEditing(true);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700/60 transition active:scale-95"
            >
              <Pencil className="w-3 h-3" aria-hidden="true" />
              <span>Sửa</span>
            </button>
          </div>
        </div>
        <p className="text-sm font-medium text-slate-800 dark:text-slate-100 leading-relaxed">
          {savedSentence}
        </p>
      </div>
    );
  }

  if (isMatureOrLeech) {
    return (
      <div
        className={`mt-3 rounded-2xl p-3 border flex items-center justify-between gap-2.5 flex-wrap ${
          isLeech
            ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/50'
            : 'bg-violet-50/70 dark:bg-violet-950/30 border-violet-200/70 dark:border-violet-800/50'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <p
          className={`text-[11px] font-semibold leading-snug flex-1 min-w-[160px] ${
            isLeech
              ? 'text-amber-800 dark:text-amber-200'
              : 'text-violet-800 dark:text-violet-200'
          }`}
        >
          {isLeech
            ? 'Từ hay quên — tự đặt 1 câu để nhớ lâu'
            : 'Đã nhớ khá vững — đặt 1 câu thực tế cho Writing/Speaking'}
        </p>
        <button
          type="button"
          onClick={() => {
            setDraft('');
            setEditing(true);
          }}
          className={`shrink-0 px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-white transition active:scale-95 ${
            isLeech
              ? 'bg-amber-600 hover:bg-amber-700'
              : 'bg-violet-600 hover:bg-violet-700'
          }`}
        >
          ✍️ Viết câu của bạn
        </button>
      </div>
    );
  }

  return (
    <div
      className="mt-3.5 pt-2.5 border-t border-slate-100 dark:border-slate-700/60"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => {
          setDraft('');
          setEditing(true);
        }}
        className="w-full py-1.5 rounded-xl text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 text-left flex items-center gap-1.5 transition active:scale-[0.99]"
      >
        <PenLine className="w-3.5 h-3.5 shrink-0 opacity-75" aria-hidden="true" />
        <span>Tự đặt 1 câu với &ldquo;{card.word}&rdquo;</span>
      </button>
    </div>
  );
}
