import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Flame,
  Lock,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ChaosMode, EnrichedTarget, TargetConfig } from '../core/types';
import { HeartbeatBar } from './HeartbeatBar';
import { formatBytes, formatDateTime, formatDuration, formatTimeShort } from '../lib/api';

interface EndpointDetailViewProps {
  targets: EnrichedTarget[];
  selectedTargetId: string | null;
  theme: 'dark' | 'light';
  probingTargetId: string | null;
  chaosBusy: boolean;
  onSelectTarget: (id: string) => void;
  onProbeTarget: (id: string) => void;
  onEditTarget: (target: TargetConfig) => void;
  onToggleEnabled: (target: TargetConfig) => void;
  onDeleteTarget: (target: TargetConfig) => void;
  onSetChaosMode: (targetId: string, mode: ChaosMode) => void;
}

const CHAOS_MODES: Array<{ mode: ChaosMode; label: string; desc: string }> = [
  { mode: 'none', label: 'Live Probing', desc: 'Restore real outbound HTTP/TLS checks' },
  { mode: 'outage_timeout', label: 'Inject Timeout (DOWN)', desc: 'Triggers threshold & outage alerts' },
  { mode: 'degraded_503', label: 'Inject HTTP 503', desc: 'Tests WARNING ≠ recovery rule' },
  { mode: 'high_latency', label: 'Inject SLA Spike', desc: 'Breaches latency SLA threshold' },
  { mode: 'ssl_expiring', label: 'Inject Expiring TLS', desc: 'Simulates 5-day certificate warning' },
];

export const EndpointDetailView: React.FC<EndpointDetailViewProps> = ({
  targets,
  selectedTargetId,
  theme,
  probingTargetId,
  chaosBusy,
  onSelectTarget,
  onProbeTarget,
  onEditTarget,
  onToggleEnabled,
  onDeleteTarget,
  onSetChaosMode,
}) => {
  const selected =
    targets.find((t) => t.config.id === selectedTargetId) ?? targets[0] ?? null;

  if (!selected) {
    return (
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111722] p-12 text-center">
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
          No endpoints configured
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Use the Add Monitor button in the top bar to start inspecting latency waterfalls and TLS certificates.
        </p>
      </div>
    );
  }

  const { config, latest, alertState, metrics, history } = selected;
  const isProbing = probingTargetId === config.id;
  const gridStroke = theme === 'dark' ? '#1E293B' : '#E2E8F0';
  const axisTick = theme === 'dark' ? '#94A3B8' : '#64748B';

  const chartData = history.slice(-40).map((chk) => ({
    time: formatTimeShort(chk.timestamp),
    latency: chk.responseTimeMs,
    status: chk.status,
  }));

  const timing = latest?.timing ?? null;
  const timingTotal = timing ? Math.max(1, timing.totalMs) : 1;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Endpoint selector list */}
      <aside className="xl:col-span-3 rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800/90 flex items-center justify-between">
          <h2 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Endpoints ({targets.length})
          </h2>
          <span className="text-[11px] text-slate-400 dark:text-slate-500">Select to inspect</span>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800/70 max-h-[300px] xl:max-h-[760px] overflow-y-auto">
          {targets.map((t) => {
            const active = t.config.id === selected.config.id;
            const st = t.latest?.status ?? 'UP';
            return (
              <button
                key={t.config.id}
                type="button"
                onClick={() => onSelectTarget(t.config.id)}
                className={`w-full text-left px-4 py-3 transition-colors ${
                  active
                    ? 'bg-blue-600/10 dark:bg-blue-500/15'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    {t.config.name}
                  </span>
                  <span
                    className={`font-mono text-[11px] font-medium shrink-0 ${
                      !t.config.enabled
                        ? 'text-slate-400'
                        : st === 'UP'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : st === 'WARNING'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {!t.config.enabled ? 'PAUSED' : st}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span className="truncate max-w-[140px]">
                    {t.config.url.replace(/^https?:\/\//, '')}
                  </span>
                  <span>
                    {t.latest?.responseTimeMs !== null && t.latest?.responseTimeMs !== undefined
                      ? `${t.latest.responseTimeMs.toFixed(0)}ms`
                      : '—'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main inspector column */}
      <div className="xl:col-span-9 space-y-6 min-w-0">
        {/* Target header card */}
        <section className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {config.name}
                </h1>
                {latest?.status === 'DOWN' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400">
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Outage
                  </span>
                ) : latest?.status === 'WARNING' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    Degraded
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Operational
                  </span>
                )}
              </div>

              <div className="mt-1.5 font-mono text-xs text-slate-600 dark:text-slate-300 break-all">
                <span className="text-slate-900 dark:text-slate-100 font-medium mr-1.5">{config.method}</span>
                {config.url}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono">
                <span>{config.group}</span>
                <span aria-hidden="true">·</span>
                <span>Expect [{config.expectedStatuses.join(', ')}]</span>
                <span aria-hidden="true">·</span>
                <span>SLA {config.latencySlaMs}ms</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onProbeTarget(config.id)}
                disabled={isProbing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isProbing ? 'animate-spin' : ''}`} aria-hidden="true" />
                {isProbing ? 'Probing...' : 'Probe Now'}
              </button>
              <button
                type="button"
                onClick={() => onToggleEnabled(config)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {config.enabled ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
                {config.enabled ? 'Pause' : 'Resume'}
              </button>
              <button
                type="button"
                onClick={() => onEditTarget(config)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                Edit
              </button>
              <button
                type="button"
                onClick={() => onDeleteTarget(config)}
                aria-label={`Delete ${config.name}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="mt-5">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
              <span>Last {Math.min(history.length, 48)} probe checks</span>
              <span className="font-mono tabular-nums">
                {metrics.up} UP · {metrics.warning} WARN · {metrics.down} DOWN
              </span>
            </div>
            <HeartbeatBar history={history} slots={48} heightClass="h-7" />
          </div>
        </section>

        {/* Key SRE Percentiles & Error Budget Row */}
        <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-4">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Uptime / Strict</div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {metrics.uptimePct.toFixed(2)}%
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              Strict {metrics.strictUptimePct.toFixed(1)}%
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-4">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">p50 / p95 / p99</div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {metrics.percentiles.p95.toFixed(0)} ms
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              p50 {metrics.percentiles.p50.toFixed(0)} · p99 {metrics.percentiles.p99.toFixed(0)}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-4">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Apdex Score</div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {metrics.apdex.toFixed(2)}
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              MTTR {metrics.mttrSec > 0 ? formatDuration(metrics.mttrSec) : 'None'}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-4">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              SLA Budget ({config.slaTargetPct}%)
            </div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {metrics.errorBudgetRemainingPct.toFixed(1)}%
            </div>
            <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full ${
                  metrics.errorBudgetRemainingPct < 30
                    ? 'bg-red-500'
                    : metrics.errorBudgetRemainingPct < 70
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
                }`}
                style={{ width: `${Math.max(2, Math.min(100, metrics.errorBudgetRemainingPct))}%` }}
              />
            </div>
          </div>

          <div className="col-span-2 lg:col-span-1 rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-4">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">TLS Certificate</div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {latest?.ssl ? `${latest.ssl.daysRemaining}d` : 'HTTP'}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {latest?.ssl ? `${latest.ssl.protocol} · ${latest.ssl.issuer}` : 'No TLS handshake'}
            </div>
          </div>
        </section>

        {/* Latency Chart + Waterfall & TLS Detail */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Latency Distribution
              </h2>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                min {metrics.percentiles.min}ms · max {metrics.percentiles.max}ms · SLA {config.latencySlaMs}ms
              </span>
            </div>
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 28, left: -14, bottom: 0 }}>
                  <defs>
                    <linearGradient id="latencyFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563EB" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#2563EB" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="time"
                    tick={{ fill: axisTick, fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    axisLine={{ stroke: gridStroke }}
                    tickLine={false}
                    minTickGap={34}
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
                  <ReferenceLine
                    y={config.latencySlaMs}
                    stroke="#D97706"
                    strokeDasharray="4 4"
                    label={{
                      value: `SLA ${config.latencySlaMs}ms`,
                      position: 'insideTopRight',
                      fill: '#D97706',
                      fontSize: 11,
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="latency"
                    name="Latency (ms)"
                    stroke="#2563EB"
                    strokeWidth={2}
                    fill="url(#latencyFill)"
                    connectNulls
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Timing Waterfall & TLS Certificate Details */}
          <section className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5 flex flex-col justify-between gap-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Latest Timing Waterfall
              </h2>
              {timing ? (
                <div className="mt-4 space-y-3">
                  {/* Stacked proportional bar */}
                  <div className="h-3 w-full rounded-sm overflow-hidden flex bg-slate-100 dark:bg-slate-800">
                    <div
                      style={{ width: `${(timing.dnsMs / timingTotal) * 100}%` }}
                      className="bg-sky-500"
                      title={`DNS: ${timing.dnsMs}ms`}
                    />
                    <div
                      style={{ width: `${(timing.tcpTlsMs / timingTotal) * 100}%` }}
                      className="bg-indigo-500"
                      title={`TCP/TLS: ${timing.tcpTlsMs}ms`}
                    />
                    <div
                      style={{ width: `${(timing.ttfbMs / timingTotal) * 100}%` }}
                      className="bg-blue-600"
                      title={`TTFB: ${timing.ttfbMs}ms`}
                    />
                    <div
                      style={{ width: `${(timing.transferMs / timingTotal) * 100}%` }}
                      className="bg-emerald-500"
                      title={`Transfer: ${timing.transferMs}ms`}
                    />
                  </div>

                  <dl className="grid grid-cols-2 gap-y-2 gap-x-4 text-xs font-mono tabular-nums">
                    <div className="flex items-center justify-between">
                      <dt className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-xs bg-sky-500" aria-hidden="true" />
                        DNS Lookup
                      </dt>
                      <dd className="text-slate-900 dark:text-slate-100">{timing.dnsMs.toFixed(1)}ms</dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-xs bg-indigo-500" aria-hidden="true" />
                        TCP / TLS
                      </dt>
                      <dd className="text-slate-900 dark:text-slate-100">{timing.tcpTlsMs.toFixed(1)}ms</dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-xs bg-blue-600" aria-hidden="true" />
                        TTFB
                      </dt>
                      <dd className="text-slate-900 dark:text-slate-100">{timing.ttfbMs.toFixed(1)}ms</dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-xs bg-emerald-500" aria-hidden="true" />
                        Transfer
                      </dt>
                      <dd className="text-slate-900 dark:text-slate-100">{timing.transferMs.toFixed(1)}ms</dd>
                    </div>
                  </dl>
                </div>
              ) : (
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                  No response timing captured on the latest probe (endpoint failed or timed out).
                </p>
              )}
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800/90">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                <Lock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                X.509 Certificate Inspector
              </div>
              {latest?.ssl ? (
                <dl className="space-y-1.5 text-xs">
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400 shrink-0">Subject</dt>
                    <dd className="font-mono text-slate-900 dark:text-slate-100 truncate">
                      {latest.ssl.subject}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400 shrink-0">Protocol</dt>
                    <dd className="font-mono text-slate-900 dark:text-slate-100">
                      {latest.ssl.protocol}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400 shrink-0">Issuer</dt>
                    <dd className="text-slate-900 dark:text-slate-100 truncate">{latest.ssl.issuer}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400 shrink-0">Valid Until</dt>
                    <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {latest.ssl.validTo.slice(0, 10)} ({latest.ssl.daysRemaining}d)
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  TLS telemetry unavailable for this endpoint.
                </p>
              )}
            </div>
          </section>
        </div>

        {/* Alert State Machine Live Inspector + Chaos Fault Simulator */}
        <section className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Crash-Safe Alert State Machine
                </h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Live state persisted atomically to <code className="font-mono">.state.json</code>. WARNING never prematurely clears an active outage.
              </p>

              <dl className="pt-2 space-y-2 text-xs font-mono tabular-nums">
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/70">
                  <dt className="text-slate-500 dark:text-slate-400">Consecutive DOWN</dt>
                  <dd className="text-slate-900 dark:text-slate-100 font-semibold">
                    {alertState.consecutiveDown} / {config.alertThreshold} threshold
                  </dd>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/70">
                  <dt className="text-slate-500 dark:text-slate-400">Alert Status</dt>
                  <dd
                    className={
                      alertState.alertFired
                        ? 'text-red-600 dark:text-red-400 font-semibold'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }
                  >
                    {alertState.alertFired ? 'Alert Fired (Active Outage)' : 'Standby'}
                  </dd>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/70">
                  <dt className="text-slate-500 dark:text-slate-400">Recovery Cooldown</dt>
                  <dd className="text-slate-900 dark:text-slate-100">
                    {alertState.cooldownRemaining} / {config.cooldownChecks} checks
                  </dd>
                </div>
                <div className="flex justify-between py-1.5">
                  <dt className="text-slate-500 dark:text-slate-400">Outage Started</dt>
                  <dd className="text-slate-900 dark:text-slate-100">
                    {formatDateTime(alertState.outageStart)}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="lg:col-span-7 lg:border-l lg:border-slate-200 dark:lg:border-slate-800/90 lg:pl-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Flame className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Chaos Fault Injection Simulator
                  </h2>
                </div>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  Mode: {config.chaosMode}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Safely inject faults on this monitor to exercise threshold alerting, WARNING isolation, incident creation, and recovery cooldowns immediately.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {CHAOS_MODES.map((item) => {
                  const active = config.chaosMode === item.mode;
                  return (
                    <button
                      key={item.mode}
                      type="button"
                      disabled={chaosBusy}
                      onClick={() => onSetChaosMode(config.id, item.mode)}
                      className={`text-left px-3 py-2.5 rounded-md border text-xs transition-colors disabled:opacity-60 ${
                        active
                          ? 'border-blue-600 bg-blue-600/10 dark:bg-blue-500/15 text-slate-900 dark:text-slate-100'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <div className="font-medium">{item.label}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {item.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Recent Check Results Table */}
        <section className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722]">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800/90 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Probe Executions
            </h2>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Showing latest {Math.min(15, history.length)} checks
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800/90 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pl-5 pr-3">Timestamp</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Code</th>
                  <th className="py-2.5 px-3 text-right">Latency</th>
                  <th className="py-2.5 px-3 text-right">Payload</th>
                  <th className="py-2.5 px-3 text-right">Attempt</th>
                  <th className="py-2.5 pl-3 pr-5">Diagnostic</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                {history
                  .slice(-15)
                  .reverse()
                  .map((chk) => (
                    <tr key={chk.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 pl-5 pr-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatDateTime(chk.timestamp)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={
                            chk.status === 'UP'
                              ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                              : chk.status === 'WARNING'
                              ? 'text-amber-600 dark:text-amber-400 font-medium'
                              : 'text-red-600 dark:text-red-400 font-medium'
                          }
                        >
                          {chk.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
                        {chk.statusCode ?? '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-900 dark:text-slate-100">
                        {chk.responseTimeMs !== null ? `${chk.responseTimeMs.toFixed(1)}ms` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-500 dark:text-slate-400">
                        {formatBytes(chk.bodyBytes)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-500 dark:text-slate-400">
                        #{chk.attempt}
                      </td>
                      <td className="py-2.5 pl-3 pr-5 font-sans text-slate-600 dark:text-slate-400 max-w-[260px] truncate">
                        {chk.error ? chk.error : chk.simulated ? 'Simulated check OK' : 'Nominal response'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
