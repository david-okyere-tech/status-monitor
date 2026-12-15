import React from 'react';
import { Menu, Moon, Plus, RefreshCw, Sun } from 'lucide-react';
import type { NavView } from './Sidebar';

interface TopBarProps {
  activeView: NavView;
  selectedTargetName?: string | null;
  theme: 'dark' | 'light';
  isProbingAll: boolean;
  onToggleTheme: () => void;
  onProbeAll: () => void;
  onOpenAddModal: () => void;
  onOpenMobileMenu: () => void;
}

const VIEW_LABELS: Record<NavView, string> = {
  overview: 'Overview',
  endpoints: 'Endpoints',
  incidents: 'Incidents',
  stream: 'Live Stream',
  alerts: 'Alerts & Config',
  status: 'Public Status Page',
};

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  selectedTargetName,
  theme,
  isProbingAll,
  onToggleTheme,
  onProbeAll,
  onOpenAddModal,
  onOpenMobileMenu,
}) => {
  return (
    <header className="sticky top-0 z-30 h-16 flex items-center justify-between gap-2 sm:gap-4 px-3.5 sm:px-6 lg:px-8 bg-white/95 dark:bg-[#0B0F17]/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800/90">
      {/* Left: Mobile drawer trigger + contextual breadcrumb */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 -ml-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="text-slate-400 dark:text-slate-500 whitespace-nowrap hidden sm:inline">
            Status Monitor
          </span>
          <span className="text-slate-300 dark:text-slate-700 hidden sm:inline" aria-hidden="true">
            /
          </span>
          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
            {VIEW_LABELS[activeView]}
          </span>
          {activeView === 'endpoints' && selectedTargetName && (
            <>
              <span className="text-slate-300 dark:text-slate-700 hidden md:inline" aria-hidden="true">
                /
              </span>
              <span className="text-slate-600 dark:text-slate-400 truncate max-w-[220px] hidden md:inline">
                {selectedTargetName}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Right: Primary actions + theme switch */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="p-2 rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={onProbeAll}
          disabled={isProbingAll}
          aria-label={isProbingAll ? 'Probing all endpoints' : 'Probe All'}
          className="inline-flex items-center gap-2 px-2.5 sm:px-3.5 py-2 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111722] text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isProbingAll ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span className="hidden sm:inline">{isProbingAll ? 'Probing...' : 'Probe All'}</span>
        </button>

        <button
          type="button"
          onClick={onOpenAddModal}
          className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-md text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sm:hidden">Add</span>
          <span className="hidden sm:inline">Add Monitor</span>
        </button>
      </div>
    </header>
  );
};
