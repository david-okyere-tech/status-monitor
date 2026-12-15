import React from 'react';
import {
  Activity,
  AlertOctagon,
  Bell,
  Globe,
  LayoutGrid,
  Radio,
  Server,
  X,
} from 'lucide-react';
import type { FleetSummary, SchedulerState } from '../core/types';

export type NavView = 'overview' | 'endpoints' | 'incidents' | 'stream' | 'alerts' | 'status';

interface SidebarProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  summary: FleetSummary;
  scheduler: SchedulerState;
  sseConnected: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onToggleScheduler: () => void;
}

const NAV_ITEMS: Array<{ id: NavView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'endpoints', label: 'Endpoints', icon: Server },
  { id: 'incidents', label: 'Incidents', icon: AlertOctagon },
  { id: 'stream', label: 'Live Stream', icon: Radio },
  { id: 'alerts', label: 'Alerts & Config', icon: Bell },
  { id: 'status', label: 'Status Page', icon: Globe },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onSelectView,
  summary,
  scheduler,
  sseConnected,
  mobileOpen,
  onCloseMobile,
  onToggleScheduler,
}) => {
  const navContent = (
    <div className="flex h-full flex-col bg-white dark:bg-[#0E131D] border-r border-slate-200 dark:border-slate-800/90">
      {/* Brand header */}
      <div className="flex items-center justify-between h-16 px-5 border-b border-slate-200 dark:border-slate-800/90">
        <button
          type="button"
          onClick={() => {
            onSelectView('overview');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-blue-600 rounded"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-blue-600 text-white shrink-0">
            <Activity className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="font-semibold text-[15px] tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Status Monitor
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-2 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary navigation */}
      <nav aria-label="Main navigation" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          const badgeCount =
            item.id === 'incidents' && summary.activeIncidents > 0
              ? summary.activeIncidents
              : item.id === 'endpoints'
              ? summary.totalTargets
              : null;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectView(item.id);
                onCloseMobile();
              }}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </span>
              {badgeCount !== null && (
                <span
                  className={`font-mono text-xs tabular-nums ${
                    item.id === 'incidents' && summary.activeIncidents > 0
                      ? 'text-red-600 dark:text-red-400 font-semibold'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Live Prober Scheduler Controls */}
      <div className="p-4 border-t border-slate-200 dark:border-slate-800/90 space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400 font-medium">Probe Scheduler</span>
          <span
            className={`font-mono tabular-nums ${
              scheduler.running
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {scheduler.running ? `Every ${scheduler.intervalSec}s` : 'Paused'}
          </span>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>Stream</span>
          <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
            {sseConnected ? 'SSE Live' : 'Reconnecting'} · #{scheduler.cycleCount}
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleScheduler}
          className="w-full py-2 px-3 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          {scheduler.running ? 'Pause Auto-Probing' : 'Resume Auto-Probing'}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 h-screen sticky top-0">{navContent}</aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[268px] max-w-[85vw] h-full">{navContent}</aside>
        </div>
      )}
    </>
  );
};
