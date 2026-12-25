import { BookOpen, Layers, Settings } from 'lucide-react';
import type { TabId } from '../types/vocab';

interface BottomNavProps {
  activeTab: TabId;
  dueBadgeCount: number;
  onSelectTab: (tab: TabId) => void;
}

export function BottomNav({ activeTab, dueBadgeCount, onSelectTab }: BottomNavProps) {
  const itemClass = (tab: TabId) =>
    `flex-1 flex flex-col items-center justify-center py-1.5 rounded-2xl transition ${
      activeTab === tab
        ? 'text-indigo-600 dark:text-indigo-400'
        : 'text-slate-400 dark:text-slate-500'
    }`;

  return (
    <nav
      style={{ paddingBottom: 'max(8px, var(--sab))' }}
      className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 px-2 pt-2 flex items-center justify-around shrink-0 z-20"
    >
      <button type="button" onClick={() => onSelectTab('study')} className={itemClass('study')}>
        <div className="relative">
          <Layers className="w-6 h-6" strokeWidth={2.2} />
          {dueBadgeCount > 0 && (
            <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center">
              {dueBadgeCount > 99 ? '99+' : dueBadgeCount}
            </span>
          )}
        </div>
        <span className={`text-[11px] mt-1 ${activeTab === 'study' ? 'font-bold' : 'font-semibold'}`}>
          Ôn tập
        </span>
      </button>

      <button type="button" onClick={() => onSelectTab('vocab')} className={itemClass('vocab')}>
        <BookOpen className="w-6 h-6" strokeWidth={2.2} />
        <span className={`text-[11px] mt-1 ${activeTab === 'vocab' ? 'font-bold' : 'font-semibold'}`}>
          Kho từ
        </span>
      </button>

      <button type="button" onClick={() => onSelectTab('settings')} className={itemClass('settings')}>
        <Settings className="w-6 h-6" strokeWidth={2.2} />
        <span className={`text-[11px] mt-1 ${activeTab === 'settings' ? 'font-bold' : 'font-semibold'}`}>
          Sao lưu & Cài đặt
        </span>
      </button>
    </nav>
  );
}
