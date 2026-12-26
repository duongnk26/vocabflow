import { useState } from 'react';
import { ChevronDown, ChevronUp, Volume2 } from 'lucide-react';
import { hasLexicalEnrichment } from '../domain/lexical';
import { speakText } from '../domain/tts';
import type { AccentPreference, AudioSourcePreference, EffectiveCard } from '../types/vocab';

const STORAGE_KEY = 'vocabflow_lexical_expanded';

function readInitialExpanded(): boolean {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (saved === '0') return false;
    return true;
  } catch {
    return true;
  }
}

interface LexicalSectionProps {
  card: EffectiveCard;
  accent: AccentPreference;
  audioSource?: AudioSourcePreference;
  onToast: (msg: string) => void;
}

export function LexicalSection({ card, accent, audioSource, onToast }: LexicalSectionProps) {
  const [expanded, setExpanded] = useState<boolean>(readInitialExpanded);

  if (!hasLexicalEnrichment(card)) return null;

  const collocations = card.collocations ?? [];
  const synonyms = card.synonyms ?? [];
  const wordFamily = card.wordFamily ?? [];

  const summaryParts: string[] = [];
  if (collocations.length > 0) summaryParts.push(`${collocations.length} cụm từ`);
  if (synonyms.length > 0) summaryParts.push(`${synonyms.length} đồng nghĩa`);
  if (wordFamily.length > 0) summaryParts.push(`${wordFamily.length} họ từ`);

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    setExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  return (
    <div
      className="mt-3 rounded-2xl bg-indigo-50/50 dark:bg-indigo-950/25 border border-indigo-200/60 dark:border-indigo-800/50 overflow-hidden"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={toggle}
        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-indigo-50/80 dark:hover:bg-indigo-950/40 transition"
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
            📚 Mở rộng IELTS
          </span>
          <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate">
            {summaryParts.join(' • ')}
          </span>
        </div>
        {expanded ? (
          <ChevronUp className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="px-3 pb-3 pt-0.5 space-y-2.5 border-t border-indigo-100/80 dark:border-indigo-900/50">
          {collocations.length > 0 && (
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1">
                Cụm từ (Collocations)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {collocations.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() =>
                      void speakText(item, {
                        accent,
                        rate: 0.95,
                        audioSource,
                        onUnsupported: onToast
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800/90 border border-indigo-200/70 dark:border-indigo-800/60 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 active:scale-95 transition"
                    title="Chạm để nghe phát âm"
                  >
                    <span>{item}</span>
                    <Volume2 className="w-3 h-3 opacity-60 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {synonyms.length > 0 && (
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1">
                Paraphrase / Đồng nghĩa
              </span>
              <div className="flex flex-wrap gap-1.5">
                {synonyms.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() =>
                      void speakText(item, {
                        accent,
                        rate: 0.95,
                        audioSource,
                        onUnsupported: onToast
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50/80 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-800/60 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/60 active:scale-95 transition"
                    title="Chạm để nghe phát âm"
                  >
                    <span>{item}</span>
                    <Volume2 className="w-3 h-3 opacity-60 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {wordFamily.length > 0 && (
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1">
                Họ từ (Word Family)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {wordFamily.map((item) => (
                  <span
                    key={item}
                    className="inline-flex items-center px-2 py-0.5 rounded-lg bg-slate-100/90 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
