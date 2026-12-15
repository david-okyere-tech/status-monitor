import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Edit3,
  PauseCircle,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { EnrichedTarget, FleetSnapshot, TargetConfig } from '../core/types';
import { HeartbeatBar } from './HeartbeatBar';
import { formatTimeShort } from '../lib/api';

interface OverviewViewProps {
  snapshot: FleetSnapshot;
  theme: 'dark' | 'light';
  probingTargetId: string | null;
  onInspectTarget: (targetId: string) => void;
  onProbeTarget: (targetId: string) => void;
  onEditTarget: (target: TargetConfig) => void;
  onDeleteTarget: (target: TargetConfig) => void;
  onOpenAddModal: () => void;
  onGoToIncidents: () => void;
}

type StatusFilter = 'all' | 'UP' | 'WARNING' | 'DOWN';

const SERIES_COLORS = ['#2563EB', '#16A34A', '#D97706', '#0891B2', '#64748B', '#DC2626'];

export const OverviewView: React.FC<OverviewViewProps> = ({
  snapshot,
  theme,
  probingTargetId,
  onInspectTarget,
  onProbeTarget,
  onEditTarget,
  onDeleteTarget,
  onOpenAddModal,
  onGoToIncidents,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [chartMode, setChartMode] = useState<'fleet' | 'compare'>('compare');

  const { summary, targets, incidents } = snapshot;
  const activeIncidents = incidents.filter((i) => i.status !== 'RESOLVED');

  const filteredTargets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return targets.filter((t) => {
      const currentStatus = t.latest?.status ?? 'UP';
      if (statusFilter !== 'all' && currentStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        t.config.name.toLowerCase().includes(q) ||
        t.config.url.toLowerCase().includes(q) ||
        t.config.group.toLowerCase().includes(q)
      );
    });
  }, [targets, search, statusFilter]);

  // Build aligned time-series data from last 30 probes across top 4 targets
  const chartTargets = useMemo(() => targets.slice(0, 4), [targets]);

  const chartData = useMemo(() => {
    const maxLen = Math.min(
      30,
      Math.max(0, ...targets.map((t) => t.history.length))
    );
    const rows: Array<Record<string, string | number | null>> = [];

    for (let i = 0; i < maxLen; i += 1) {
      const row: Record<string, string | number | null> = {};
      let sum = 0;
      let count = 0;
      let label = '';

      targets.forEach((t) => {
        const slice = t.history.slice(-maxLen);
        const pt = slice[i];
        if (pt) {
          if (!label) label = formatTimeShort(pt.timestamp);
          if (pt.responseTimeMs !== null) {
            sum += pt.responseTimeMs;
            count += 1;
          }
          row[t.config.id] = pt.responseTimeMs;
        }
      });

      row.time = label || `#${i + 1}`;
      row.fleetAvg = count > 0 ? Math.round((sum / count) * 10) / 10 : null;
      rows.push(row);
    }

    return rows;
  }, [targets]);

  const gridStroke = theme === 'dark' ? '#1E293B' : '#E2E8F0';
  const axisTick = theme === 'dark' ? '#94A3B8' : '#64748B';

  const renderStatusLabel = (t: EnrichedTarget) => {
    if (!t.config.enabled) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
          <PauseCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Paused
        </span>
      );
    }
    const status = t.latest?.status ?? 'UP';
    if (status === 'UP') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Operational
        </span>
      );
    }
    if (status === 'WARNING') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400 whitespace-nowrap">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Degraded
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400 whitespace-nowrap">
        <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Outage
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Active outage alert strip (only when active incidents exist) */}
      {activeIncidents.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-red-300 dark:border-red-900/80 bg-red-50 dark:bg-red-950/35 px-4 py-3">
          <div className="flex items-start sm:items-center gap-2.5">
            <XCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
            <div className="text-sm text-red-900 dark:text-red-200">
              <span className="font-semibold">
                {activeIncidents.length} active outage{activeIncidents.length > 1 ? 's' : ''}
              </span>
              <span className="mx-2 text-red-400 dark:text-red-700" aria-hidden="true">·</span>
              <span className="text-red-700 dark:text-red-300">
                {activeIncidents[0].targetName}: {activeIncidents[0].rootCause}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onGoToIncidents}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:underline whitespace-nowrap shrink-0"
          >
            Inspect Incidents
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Primary KPI Row (single elevation, hairline borders, tabular numerals) */}
      <section aria-label="Fleet summary metrics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Fleet Health
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {summary.operationalCount}/{summary.totalTargets}
            </span>
            <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
              Operational
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {summary.degradedCount} degraded · {summary.downCount} down · {summary.pausedCount} paused
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Rolling Availability
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {summary.fleetUptimePct.toFixed(2)}%
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              across {summary.totalChecks.toLocaleString()} checks
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Crash-safe state · drift-corrected {snapshot.scheduler.intervalSec}s loop
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Mean p95 Latency
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {summary.meanP95Ms.toFixed(0)} ms
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              last cycle {snapshot.scheduler.lastCycleDurationMs}ms
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Updated {formatTimeShort(snapshot.scheduler.lastCycleAt || snapshot.generatedAt)}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Active Incidents &amp; TLS
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`font-mono text-2xl font-semibold tabular-nums ${
                summary.activeIncidents > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {summary.activeIncidents}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              open outage{summary.activeIncidents === 1 ? '' : 's'}
            </span>
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <span>
              {summary.expiringCerts === 0
                ? 'All TLS certificates healthy (>30d)'
                : `${summary.expiringCerts} certificate(s) expiring within 30d`}
            </span>
          </div>
        </div>
      </section>

      {/* Latency Telemetry Chart */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Response Latency Telemetry
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              End-to-end HTTP probe latency (DNS + TLS + TTFB + Transfer) over the last 30 checks
            </p>
          </div>

          <div className="inline-flex items-center p-1 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 self-start">
            <button
              type="button"
              onClick={() => setChartMode('compare')}
              className={`px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                chartMode === 'compare'
                  ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Endpoint Comparison
            </button>
            <button
              type="button"
              onClick={() => setChartMode('fleet')}
              className={`px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                chartMode === 'fleet'
                  ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Fleet Mean
            </button>
          </div>
        </div>

        <div className="h-[240px] w-full">
          {chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 28, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis
                  dataKey="time"
                  tick={{ fill: axisTick, fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  axisLine={{ stroke: gridStroke }}
                  tickLine={false}
                  minTickGap={36}
                  padding={{ left: 6, right: 10 }}
                />
                <YAxis
                  tick={{ fill: axisTick, fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  axisLine={false}
                  tickLine={false}
                  unit="ms"
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: theme === 'dark' ? '#161E2E' : '#FFFFFF',
                    borderColor: theme === 'dark' ? '#334155' : '#E2E8F0',
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontFamily: 'JetBrains Mono, monospace',
                  }}
                />
                {chartMode === 'fleet' ? (
                  <Line
                    type="monotone"
                    dataKey="fleetAvg"
                    name="Fleet Mean (ms)"
                    stroke="#2563EB"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                ) : (
                  chartTargets.map((t, idx) => (
                    <Line
                      key={t.config.id}
                      type="monotone"
                      dataKey={t.config.id}
                      name={t.config.name}
                      stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                      strokeWidth={1.75}
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  ))
                )}
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-slate-500">
              Waiting for probe telemetry...
            </div>
          )}
        </div>

        {chartMode === 'compare' && chartTargets.length > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-600 dark:text-slate-400">
            {chartTargets.map((t, idx) => (
              <button
                key={t.config.id}
                type="button"
                onClick={() => onInspectTarget(t.config.id)}
                className="inline-flex items-center gap-2 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
              >
                <span
                  className="h-2 w-2 rounded-xs shrink-0"
                  style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                  aria-hidden="true"
                />
                <span>{t.config.name}</span>
                <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500">
                  {t.metrics.percentiles.p95.toFixed(0)}ms p95
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Monitored Endpoints High-Density Table */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722]">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800/90 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Monitored Endpoints
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Click any service to inspect DNS/TLS waterfalls, SSL certificates, alert state, and chaos testing
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Filter endpoints"
                placeholder="Search endpoints..."
                className="w-48 sm:w-56 pl-8 pr-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="inline-flex items-center p-1 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              {(['all', 'UP', 'WARNING', 'DOWN'] as StatusFilter[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                    statusFilter === key
                      ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {key === 'all' ? 'All' : key === 'UP' ? 'Up' : key === 'WARNING' ? 'Degraded' : 'Down'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredTargets.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              {targets.length === 0 ? 'No monitored endpoints yet' : 'No endpoints match your current filter'}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {targets.length === 0
                ? 'Add an HTTP or HTTPS endpoint to begin concurrent monitoring.'
                : 'Clear your search query or switch status filters to see all monitors.'}
            </p>
            {targets.length === 0 && (
              <button
                type="button"
                onClick={onOpenAddModal}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium bg-blue-600 text-white hover:bg-blue-700"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add First Monitor
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800/90 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 pl-5 pr-3">Status</th>
                  <th className="py-3 px-3">Endpoint</th>
                  <th className="py-3 px-3 min-w-[160px]">Recent Heartbeat</th>
                  <th className="py-3 px-3 text-right">Uptime</th>
                  <th className="py-3 px-3 text-right">Latency / p95</th>
                  <th className="py-3 px-3 text-right">TLS Cert</th>
                  <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                {filteredTargets.map((t) => {
                  const isProbing = probingTargetId === t.config.id;
                  const certDays = t.latest?.ssl?.daysRemaining ?? null;

                  return (
                    <tr
                      key={t.config.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/35 transition-colors"
                    >
                      <td className="py-3.5 pl-5 pr-3 align-middle">
                        {renderStatusLabel(t)}
                        <div className="mt-0.5 font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                          {t.latest?.statusCode ? `HTTP ${t.latest.statusCode}` : t.latest ? 'No reply' : 'Pending'}
                          {t.config.chaosMode !== 'none' ? ' · Chaos' : ''}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-middle max-w-[260px]">
                        <button
                          type="button"
                          onClick={() => onInspectTarget(t.config.id)}
                          className="text-left group focus-visible:outline-2 focus-visible:outline-blue-600 rounded"
                        >
                          <div className="font-medium text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 truncate">
                            {t.config.name}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {t.config.group} · {t.config.url.replace(/^https?:\/\//, '')}
                          </div>
                        </button>
                      </td>

                      <td className="py-3.5 px-3 align-middle">
                        <HeartbeatBar history={t.history} slots={28} heightClass="h-5" />
                      </td>

                      <td className="py-3.5 px-3 align-middle text-right font-mono tabular-nums">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {t.metrics.uptimePct.toFixed(2)}%
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Apdex {t.metrics.apdex.toFixed(2)}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-middle text-right font-mono tabular-nums">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {t.latest?.responseTimeMs !== null && t.latest?.responseTimeMs !== undefined
                            ? `${t.latest.responseTimeMs.toFixed(0)} ms`
                            : '—'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          p95 {t.metrics.percentiles.p95.toFixed(0)} ms
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-middle text-right font-mono tabular-nums">
                        {certDays !== null ? (
                          <>
                            <div
                              className={
                                certDays <= 14
                                  ? 'text-red-600 dark:text-red-400 font-medium'
                                  : certDays <= 30
                                  ? 'text-amber-600 dark:text-amber-400 font-medium'
                                  : 'text-slate-700 dark:text-slate-300'
                              }
                            >
                              {certDays}d left
                            </div>
                            <div className="text-[11px] text-slate-400 dark:text-slate-500">
                              {t.latest?.ssl?.protocol || 'TLS'}
                            </div>
                          </>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500">—</span>
                        )}
                      </td>

                      <td className="py-3.5 pl-3 pr-5 align-middle text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onProbeTarget(t.config.id)}
                            disabled={isProbing}
                            aria-label={`Probe ${t.config.name}`}
                            title="Run immediate probe"
                            className="p-2 rounded-md text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditTarget(t.config)}
                            aria-label={`Edit ${t.config.name}`}
                            title="Edit monitor"
                            className="p-2 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTarget(t.config)}
                            aria-label={`Delete ${t.config.name}`}
                            title="Delete monitor"
                            className="p-2 rounded-md text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
