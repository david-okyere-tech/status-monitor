import React, { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import type { EnrichedTarget, FleetSnapshot } from '../core/types';
import { HeartbeatBar } from './HeartbeatBar';
import { formatDateTime, formatDuration } from '../lib/api';

interface StatusPageViewProps {
  snapshot: FleetSnapshot;
  onInspectTarget: (targetId: string) => void;
}

export const StatusPageView: React.FC<StatusPageViewProps> = ({ snapshot, onInspectTarget }) => {
  const { summary, targets, incidents } = snapshot;

  const overallState =
    summary.downCount > 0 ? 'MAJOR_OUTAGE' : summary.degradedCount > 0 ? 'DEGRADED' : 'OPERATIONAL';

  const grouped = useMemo(() => {
    const map = new Map<string, EnrichedTarget[]>();
    for (const t of targets) {
      const grp = t.config.group || 'Core Services';
      const list = map.get(grp) ?? [];
      list.push(t);
      map.set(grp, list);
    }
    return Array.from(map.entries());
  }, [targets]);

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Overall Public Status Banner */}
      <section
        className={`rounded-lg border p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          overallState === 'OPERATIONAL'
            ? 'border-emerald-300 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/25'
            : overallState === 'DEGRADED'
            ? 'border-amber-300 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/25'
            : 'border-red-300 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/25'
        }`}
      >
        <div className="flex items-start sm:items-center gap-3.5">
          {overallState === 'OPERATIONAL' ? (
            <CheckCircle2 className="h-6 w-6 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          ) : overallState === 'DEGRADED' ? (
            <AlertTriangle className="h-6 w-6 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
          ) : (
            <XCircle className="h-6 w-6 text-red-600 dark:text-red-400 shrink-0" aria-hidden="true" />
          )}
          <div>
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {overallState === 'OPERATIONAL'
                ? 'All Systems Operational'
                : overallState === 'DEGRADED'
                ? 'Partial Service Degradation'
                : 'Active Service Outage Detected'}
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
              Fleet uptime {summary.fleetUptimePct.toFixed(2)}% · Refreshed {formatDateTime(snapshot.generatedAt)}
            </p>
          </div>
        </div>

        <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
          {summary.operationalCount} of {summary.totalTargets} services nominal
        </div>
      </section>

      {/* Component Groups */}
      <div className="space-y-5">
        {grouped.map(([groupName, groupTargets]) => (
          <section
            key={groupName}
            className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800/90 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {groupName}
              </h2>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {groupTargets.length} component{groupTargets.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {groupTargets.map((t) => {
                const st = t.latest?.status ?? 'UP';
                return (
                  <div key={t.config.id} className="px-5 py-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onInspectTarget(t.config.id)}
                        className="text-sm font-medium text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400"
                      >
                        {t.config.name}
                      </button>

                      <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                        <span className="text-slate-500 dark:text-slate-400">
                          {t.metrics.uptimePct.toFixed(2)}% uptime
                        </span>
                        <span
                          className={
                            st === 'UP'
                              ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                              : st === 'WARNING'
                              ? 'text-amber-600 dark:text-amber-400 font-medium'
                              : 'text-red-600 dark:text-red-400 font-medium'
                          }
                        >
                          {st === 'UP' ? 'Operational' : st === 'WARNING' ? 'Degraded' : 'Major Outage'}
                        </span>
                      </div>
                    </div>

                    <HeartbeatBar history={t.history} slots={54} heightClass="h-6" />
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      {/* Public Incident History */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Recent Incident History
        </h2>
        {incidents.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No incidents recorded in this monitoring window.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {incidents.slice(0, 8).map((inc) => (
              <div key={inc.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {inc.targetName}
                  </span>
                  <span
                    className={`font-mono text-xs font-medium ${
                      inc.status === 'RESOLVED'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {inc.status} · {formatDuration(inc.durationSec)}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">{inc.rootCause}</p>
                <p className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                  {formatDateTime(inc.startedAt)}
                  {inc.resolvedAt ? ` → ${formatDateTime(inc.resolvedAt)}` : ' → Ongoing'}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
