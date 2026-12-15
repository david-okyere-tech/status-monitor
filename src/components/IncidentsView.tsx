import React, { useState } from 'react';
import { AlertOctagon, CheckCircle2, Clock, FileText, ShieldCheck } from 'lucide-react';
import type { Incident } from '../core/types';
import { formatDateTime, formatDuration } from '../lib/api';

interface IncidentsViewProps {
  incidents: Incident[];
  onAcknowledge: (id: string) => Promise<void>;
  onSaveNote: (id: string, note: string) => Promise<void>;
  onInspectTarget: (targetId: string) => void;
}

export const IncidentsView: React.FC<IncidentsViewProps> = ({
  incidents,
  onAcknowledge,
  onSaveNote,
  onInspectTarget,
}) => {
  const [filter, setFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);

  const openCount = incidents.filter((i) => i.status !== 'RESOLVED').length;
  const resolvedList = incidents.filter((i) => i.status === 'RESOLVED');
  const avgMttr =
    resolvedList.length > 0
      ? Math.round(resolvedList.reduce((acc, i) => acc + i.durationSec, 0) / resolvedList.length)
      : 0;

  const visible = incidents.filter((inc) => {
    if (filter === 'open') return inc.status !== 'RESOLVED';
    if (filter === 'resolved') return inc.status === 'RESOLVED';
    return true;
  });

  const startEditNote = (inc: Incident) => {
    setEditingId(inc.id);
    setNoteDraft(inc.postmortemNote);
  };

  const commitNote = async (id: string) => {
    if (!noteDraft.trim()) return;
    setSavingId(id);
    try {
      await onSaveNote(id, noteDraft);
      setEditingId(null);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top summary row */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Open Incidents</div>
          <div
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${
              openCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {openCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {openCount > 0 ? 'Requires operator acknowledgement or recovery' : 'All monitored endpoints operational'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Resolved History</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {resolvedList.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Tracked with full state transition audit logs
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Mean Time to Recovery</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {avgMttr > 0 ? formatDuration(avgMttr) : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Measured from threshold breach to UP recovery
          </div>
        </div>
      </section>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Incident Command Timeline
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Automatically created on alert threshold breach and resolved upon verified UP recovery
          </p>
        </div>

        <div className="inline-flex items-center p-1 rounded-md bg-slate-100 dark:bg-[#111722] border border-slate-200 dark:border-slate-800">
          {(['all', 'open', 'resolved'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                filter === tab
                  ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab === 'all' ? `All (${incidents.length})` : tab === 'open' ? `Open (${openCount})` : `Resolved (${resolvedList.length})`}
            </button>
          ))}
        </div>
      </div>

      {/* Incident List */}
      {visible.length === 0 ? (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-12 text-center">
          <ShieldCheck className="h-7 w-7 mx-auto text-emerald-500 mb-2" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
            No incidents in this view
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            You can test incident detection anytime using the Chaos Fault Simulator inside the Endpoints view.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visible.map((inc) => {
            const isResolved = inc.status === 'RESOLVED';
            const isAck = inc.status === 'ACKNOWLEDGED';

            return (
              <article
                key={inc.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      {isResolved ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Resolved
                        </span>
                      ) : isAck ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          Acknowledged
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400">
                          <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
                          Active Outage
                        </span>
                      )}

                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>

                      <button
                        type="button"
                        onClick={() => onInspectTarget(inc.targetId)}
                        className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 text-left"
                      >
                        {inc.targetName}
                      </button>
                    </div>

                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      {inc.rootCause}
                    </div>

                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>Started {formatDateTime(inc.startedAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>Duration {formatDuration(inc.durationSec)}</span>
                      {inc.acknowledgedBy && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Ack by {inc.acknowledgedBy}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {inc.status === 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() => onAcknowledge(inc.id)}
                        className="px-3.5 py-1.5 rounded-md text-xs font-medium bg-amber-600 text-white hover:bg-amber-700 whitespace-nowrap"
                      >
                        Acknowledge
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => startEditNote(inc)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      {inc.postmortemNote ? 'Edit Note' : 'Add Note'}
                    </button>
                  </div>
                </div>

                {/* Postmortem note display or inline editor */}
                {editingId === inc.id ? (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800/80 space-y-2.5">
                    <label
                      htmlFor={`note-${inc.id}`}
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Postmortem / Triage Note
                    </label>
                    <textarea
                      id={`note-${inc.id}`}
                      rows={3}
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="Document root cause, mitigation steps, or follow-up actions..."
                      className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingId === inc.id || !noteDraft.trim()}
                        onClick={() => commitNote(inc.id)}
                        className="px-3.5 py-1.5 rounded-md text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        {savingId === inc.id ? 'Saving...' : 'Save Note'}
                      </button>
                    </div>
                  </div>
                ) : inc.postmortemNote ? (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-medium text-slate-800 dark:text-slate-200">Postmortem: </span>
                    {inc.postmortemNote}
                  </div>
                ) : null}

                {/* State Transition Event Timeline */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
                    State Transition Timeline
                  </div>
                  <ol className="space-y-1.5 text-xs">
                    {inc.events.map((ev, idx) => (
                      <li key={`${inc.id}_ev_${idx}`} className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
                        <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                          {formatDateTime(ev.timestamp)}
                        </span>
                        <span className="text-slate-700 dark:text-slate-300">{ev.message}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
