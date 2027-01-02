import { BarChart3, BookOpen, Compass, Layers, Settings } from 'lucide-react';
import type { TabId } from '../types/vocab';

interface BottomNavProps {
  activeTab: TabId;
  dueBadgeCount: number;
  practiceBadgeCount?: number;
  onSelectTab: (tab: TabId) => void;
}

export function BottomNav({
  activeTab,
  dueBadgeCount,
  practiceBadgeCount = 0,
  onSelectTab
}: BottomNavProps) {
  const itemClass = (tab: TabId) =>
    `flex-1 min-w-0 min-h-[44px] flex flex-col items-center justify-center py-1 rounded-2xl transition ${
      activeTab === tab
        ? 'text-indigo-600 dark:text-indigo-400'
        : 'text-slate-400 dark:text-slate-500'
    }`;

  return (
    <nav
      aria-label="Điều hướng chính"
      style={{ paddingBottom: 'max(6px, var(--sab))' }}
      className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 px-1 pt-1.5 flex items-center justify-around shrink-0 z-20"
    >
      <button
        type="button"
        aria-current={activeTab === 'study' ? 'page' : undefined}
        onClick={() => onSelectTab('study')}
        className={itemClass('study')}
      >
        <div className="relative">
          <Layers className="w-5 h-5" strokeWidth={2.2} aria-hidden="true" />
          {dueBadgeCount > 0 && (
            <span className="absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full bg-indigo-600 dark:bg-indigo-500 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
              {dueBadgeCount > 99 ? '99+' : dueBadgeCount}
            </span>
          )}
        </div>
        <span className={`text-[11px] mt-0.5 whitespace-nowrap ${activeTab === 'study' ? 'font-bold' : 'font-semibold'}`}>
          Từ vựng
        </span>
      </button>

      <button
        type="button"
        aria-current={activeTab === 'practice' ? 'page' : undefined}
        onClick={() => onSelectTab('practice')}
        className={itemClass('practice')}
      >
        <div className="relative">
          <Compass className="w-5 h-5" strokeWidth={2.2} aria-hidden="true" />
          {practiceBadgeCount > 0 && (
            <span className="absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
              {practiceBadgeCount > 99 ? '99+' : practiceBadgeCount}
            </span>
          )}
        </div>
        <span className={`text-[11px] mt-0.5 whitespace-nowrap ${activeTab === 'practice' ? 'font-bold' : 'font-semibold'}`}>
          Luyện thi
        </span>
      </button>

      <button
        type="button"
        aria-current={activeTab === 'vocab' ? 'page' : undefined}
        onClick={() => onSelectTab('vocab')}
        className={itemClass('vocab')}
      >
        <BookOpen className="w-5 h-5" strokeWidth={2.2} aria-hidden="true" />
        <span className={`text-[11px] mt-0.5 whitespace-nowrap ${activeTab === 'vocab' ? 'font-bold' : 'font-semibold'}`}>
          Kho từ
        </span>
      </button>

      <button
        type="button"
        aria-current={activeTab === 'progress' ? 'page' : undefined}
        onClick={() => onSelectTab('progress')}
        className={itemClass('progress')}
      >
        <BarChart3 className="w-5 h-5" strokeWidth={2.2} aria-hidden="true" />
        <span className={`text-[11px] mt-0.5 whitespace-nowrap ${activeTab === 'progress' ? 'font-bold' : 'font-semibold'}`}>
          Tiến độ
        </span>
      </button>

      <button
        type="button"
        aria-current={activeTab === 'settings' ? 'page' : undefined}
        onClick={() => onSelectTab('settings')}
        className={itemClass('settings')}
      >
        <Settings className="w-5 h-5" strokeWidth={2.2} aria-hidden="true" />
        <span className={`text-[11px] mt-0.5 whitespace-nowrap ${activeTab === 'settings' ? 'font-bold' : 'font-semibold'}`}>
          Cài đặt
        </span>
      </button>
    </nav>
  );
}
