import React, { useMemo, useState } from 'react';
import { Download, Pause, Play, Search } from 'lucide-react';
import type { CheckResult, EnrichedTarget } from '../core/types';
import { formatDateTime } from '../lib/api';

interface LiveStreamViewProps {
  stream: CheckResult[];
  targets: EnrichedTarget[];
  sseConnected: boolean;
}

export const LiveStreamView: React.FC<LiveStreamViewProps> = ({
  stream,
  targets,
  sseConnected,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UP' | 'WARNING' | 'DOWN'>('ALL');
  const [targetFilter, setTargetFilter] = useState<string>('ALL');
  const [paused, setPaused] = useState(false);
  const [frozenSnapshot, setFrozenSnapshot] = useState<CheckResult[]>([]);

  const activeList = paused ? frozenSnapshot : stream;

  const togglePause = () => {
    if (!paused) {
      setFrozenSnapshot(stream);
      setPaused(true);
    } else {
      setPaused(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeList.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (targetFilter !== 'ALL' && item.targetId !== targetFilter) return false;
      if (!q) return true;
      return (
        item.url.toLowerCase().includes(q) ||
        item.targetName.toLowerCase().includes(q) ||
        (item.error && item.error.toLowerCase().includes(q)) ||
        String(item.statusCode ?? '').includes(q)
      );
    });
  }, [activeList, search, statusFilter, targetFilter]);

  const exportCsv = () => {
    const headers = ['timestamp', 'target', 'url', 'status', 'status_code', 'response_time_ms', 'attempt', 'error'];
    const rows = filtered.map((r) =>
      [
        r.timestamp,
        `"${r.targetName.replace(/"/g, '""')}"`,
        `"${r.url.replace(/"/g, '""')}"`,
        r.status,
        r.statusCode ?? '',
        r.responseTimeMs ?? '',
        r.attempt,
        `"${(r.error ?? '').replace(/"/g, '""')}"`,
      ].join(',')
    );
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `status-monitor-stream-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Live Probe Stream (Schema v4 JSONL)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Real-time SSE tail of batched probe executions persisted to <code className="font-mono">logs/history.jsonl</code> ·{' '}
            <span className="font-mono">{sseConnected ? 'SSE Connected' : 'Reconnecting'}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={togglePause}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111722] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {paused ? <Play className="h-3.5 w-3.5" aria-hidden="true" /> : <Pause className="h-3.5 w-3.5" aria-hidden="true" />}
            {paused ? 'Resume Tail' : 'Freeze Tail'}
          </button>

          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111722] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </button>

          <a
            href="/api/history/export"
            download="history.jsonl"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download JSONL
          </a>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search probe logs"
              placeholder="Filter URL, HTTP code, error..."
              className="w-56 pl-8 pr-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by endpoint"
            value={targetFilter}
            onChange={(e) => setTargetFilter(e.target.value)}
            className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
          >
            <option value="ALL">All Endpoints</option>
            {targets.map((t) => (
              <option key={t.config.id} value={t.config.id}>
                {t.config.name}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center p-1 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
            {(['ALL', 'UP', 'WARNING', 'DOWN'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {filtered.length} matching event{filtered.length === 1 ? '' : 's'}
        </span>
      </div>

      {/* Log Table */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
            No probe events match the active filter.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
            <table className="w-full text-left border-collapse font-mono text-xs tabular-nums">
              <thead className="sticky top-0 bg-slate-50 dark:bg-[#0E131D] border-b border-slate-200 dark:border-slate-800 text-[11px] font-sans font-medium text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 pl-4 pr-3">Timestamp</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Endpoint</th>
                  <th className="py-2.5 px-3 text-right">HTTP</th>
                  <th className="py-2.5 px-3 text-right">Total</th>
                  <th className="py-2.5 px-3 text-right">Try</th>
                  <th className="py-2.5 pl-3 pr-4">Message / Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/35"
                  >
                    <td className="py-2 pl-4 pr-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatDateTime(item.timestamp)}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap font-semibold">
                      <span
                        className={
                          item.status === 'UP'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : item.status === 'WARNING'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-red-600 dark:text-red-400'
                        }
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-slate-800 dark:text-slate-200 max-w-[260px] truncate">
                      {item.targetName}{' '}
                      <span className="text-slate-400 dark:text-slate-500">
                        · {item.url.replace(/^https?:\/\//, '')}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300">
                      {item.statusCode ?? '—'}
                    </td>
                    <td className="py-2 px-3 text-right text-slate-900 dark:text-slate-100">
                      {item.responseTimeMs !== null ? `${item.responseTimeMs.toFixed(1)}ms` : '—'}
                    </td>
                    <td className="py-2 px-3 text-right text-slate-500 dark:text-slate-400">
                      {item.attempt}
                    </td>
                    <td className="py-2 pl-3 pr-4 font-sans text-slate-600 dark:text-slate-400 max-w-[300px] truncate">
                      {item.error ?? (item.simulated ? 'Simulated OK' : 'OK')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
