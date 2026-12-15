import React, { useCallback, useEffect, useState } from 'react';
import type { AlertChannelConfig, ChaosMode, FleetSnapshot, TargetConfig } from './core/types';
import { api } from './lib/api';
import { Sidebar, type NavView } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { OverviewView } from './components/OverviewView';
import { EndpointDetailView } from './components/EndpointDetailView';
import { IncidentsView } from './components/IncidentsView';
import { LiveStreamView } from './components/LiveStreamView';
import { AlertsConfigView } from './components/AlertsConfigView';
import { StatusPageView } from './components/StatusPageView';
import { MonitorModal } from './components/MonitorModal';

export function App() {
  const [snapshot, setSnapshot] = useState<FleetSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sseConnected, setSseConnected] = useState(false);

  const [activeView, setActiveView] = useState<NavView>('overview');
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('sm_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const [isProbingAll, setIsProbingAll] = useState(false);
  const [probingTargetId, setProbingTargetId] = useState<string | null>(null);
  const [chaosBusy, setChaosBusy] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTarget, setEditingTarget] = useState<TargetConfig | null>(null);
  const [pendingDelete, setPendingDelete] = useState<TargetConfig | null>(null);
  const [toast, setToast] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  const showToast = useCallback((text: string, kind: 'info' | 'error' = 'info') => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Sync theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('sm_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  // Subscribe to SSE live fleet stream + initial snapshot fetch
  useEffect(() => {
    let mounted = true;

    api
      .getSnapshot()
      .then((snap) => {
        if (!mounted) return;
        setSnapshot(snap);
        setLoadError(null);
      })
      .catch((err) => {
        if (!mounted) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to connect to Status Monitor backend.');
      });

    const source = new EventSource('/api/stream');
    source.onopen = () => {
      if (mounted) setSseConnected(true);
    };
    source.addEventListener('snapshot', (ev) => {
      if (!mounted) return;
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as FleetSnapshot;
        setSnapshot(parsed);
        setSseConnected(true);
        setLoadError(null);
      } catch {
        // ignore malformed frame
      }
    });
    source.onerror = () => {
      if (mounted) setSseConnected(false);
    };

    return () => {
      mounted = false;
      source.close();
    };
  }, []);

  const handleProbeAll = async () => {
    setIsProbingAll(true);
    try {
      const res = await api.probeAll();
      setSnapshot(res.snapshot);
      showToast(`Probe cycle completed across ${res.count} endpoint${res.count === 1 ? '' : 's'}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Probe cycle failed.', 'error');
    } finally {
      setIsProbingAll(false);
    }
  };

  const handleProbeSingle = async (targetId: string) => {
    setProbingTargetId(targetId);
    try {
      const res = await api.probeTarget(targetId);
      setSnapshot(res.snapshot);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Probe failed.', 'error');
    } finally {
      setProbingTargetId(null);
    }
  };

  const handleSaveMonitor = async (payload: Parameters<typeof api.createTarget>[0] & { id?: string }) => {
    if (payload.id) {
      const { id, ...patch } = payload;
      const res = await api.updateTarget(id, patch);
      setSnapshot(res.snapshot);
      showToast(`Updated monitor "${payload.name || payload.url}".`);
    } else {
      const res = await api.createTarget(payload);
      setSnapshot(res.snapshot);
      showToast(`Added monitor "${payload.name || payload.url}" — initial probe running.`);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      const res = await api.deleteTarget(pendingDelete.id);
      setSnapshot(res.snapshot);
      if (selectedTargetId === pendingDelete.id) {
        setSelectedTargetId(null);
      }
      showToast(`Removed monitor "${pendingDelete.name}".`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    } finally {
      setPendingDelete(null);
    }
  };

  const handleToggleTargetEnabled = async (target: TargetConfig) => {
    try {
      const res = await api.updateTarget(target.id, { enabled: !target.enabled });
      setSnapshot(res.snapshot);
      showToast(`${target.name} ${target.enabled ? 'paused' : 'resumed'}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const handleSetChaosMode = async (targetId: string, mode: ChaosMode) => {
    setChaosBusy(true);
    try {
      const res = await api.setChaosMode(targetId, mode, true);
      setSnapshot(res.snapshot);
      showToast(
        mode === 'none'
          ? 'Restored live probing and executed verification check.'
          : `Injected chaos mode "${mode}" and ran probe.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Chaos injection failed.', 'error');
    } finally {
      setChaosBusy(false);
    }
  };

  const handleAcknowledgeIncident = async (id: string) => {
    try {
      const res = await api.acknowledgeIncident(id);
      setSnapshot(res.snapshot);
      showToast('Incident acknowledged.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to acknowledge.', 'error');
    }
  };

  const handleSaveIncidentNote = async (id: string, note: string) => {
    try {
      const res = await api.addIncidentNote(id, note);
      setSnapshot(res.snapshot);
      showToast('Postmortem note saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save note.', 'error');
    }
  };

  const handleUpdateScheduler = async (patch: { running?: boolean; intervalSec?: number }) => {
    try {
      const res = await api.updateScheduler(patch);
      setSnapshot(res.snapshot);
      showToast('Scheduler configuration updated.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Scheduler update failed.', 'error');
    }
  };

  const handleUpdateAlertChannels = async (patch: Partial<AlertChannelConfig>) => {
    try {
      const res = await api.updateAlertChannels(patch);
      setSnapshot(res.snapshot);
      showToast('Alert channels saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save channels.', 'error');
    }
  };

  const handleSendTestAlert = async () => {
    try {
      const res = await api.sendTestAlert();
      setSnapshot(res.snapshot);
      showToast('Test alert dispatched — see delivery audit log.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Test alert failed.', 'error');
    }
  };

  const handleImportConfig = async (parsed: unknown, replaceAll: boolean) => {
    const res = await api.importConfig(parsed, replaceAll);
    setSnapshot(res.snapshot);
    showToast(`Imported ${res.imported} monitor(s) from JSON config.`);
  };

  const openInspectTarget = (targetId: string) => {
    setSelectedTargetId(targetId);
    setActiveView('endpoints');
  };

  const selectedTargetName =
    snapshot?.targets.find((t) => t.config.id === (selectedTargetId ?? snapshot.targets[0]?.config.id))
      ?.config.name ?? null;

  if (!snapshot) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-[#0B0F17]">
        <div className="max-w-md w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111722] p-6 text-center space-y-3">
          <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {loadError ? 'Unable to reach Status Monitor' : 'Connecting to Status Monitor'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {loadError ?? 'Loading live telemetry, alert state machine, and SSL certificate inventory...'}
          </p>
          {loadError && (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-md text-xs font-medium bg-blue-600 text-white hover:bg-blue-700"
            >
              Retry Connection
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        summary={snapshot.summary}
        scheduler={snapshot.scheduler}
        sseConnected={sseConnected}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onToggleScheduler={() => handleUpdateScheduler({ running: !snapshot.scheduler.running })}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeView={activeView}
          selectedTargetName={selectedTargetName}
          theme={theme}
          isProbingAll={isProbingAll}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          onProbeAll={handleProbeAll}
          onOpenAddModal={() => {
            setEditingTarget(null);
            setModalOpen(true);
          }}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeView === 'overview' && (
            <OverviewView
              snapshot={snapshot}
              theme={theme}
              probingTargetId={probingTargetId}
              onInspectTarget={openInspectTarget}
              onProbeTarget={handleProbeSingle}
              onEditTarget={(t) => {
                setEditingTarget(t);
                setModalOpen(true);
              }}
              onDeleteTarget={(t) => setPendingDelete(t)}
              onOpenAddModal={() => {
                setEditingTarget(null);
                setModalOpen(true);
              }}
              onGoToIncidents={() => setActiveView('incidents')}
            />
          )}

          {activeView === 'endpoints' && (
            <EndpointDetailView
              targets={snapshot.targets}
              selectedTargetId={selectedTargetId}
              theme={theme}
              probingTargetId={probingTargetId}
              chaosBusy={chaosBusy}
              onSelectTarget={setSelectedTargetId}
              onProbeTarget={handleProbeSingle}
              onEditTarget={(t) => {
                setEditingTarget(t);
                setModalOpen(true);
              }}
              onToggleEnabled={handleToggleTargetEnabled}
              onDeleteTarget={(t) => setPendingDelete(t)}
              onSetChaosMode={handleSetChaosMode}
            />
          )}

          {activeView === 'incidents' && (
            <IncidentsView
              incidents={snapshot.incidents}
              onAcknowledge={handleAcknowledgeIncident}
              onSaveNote={handleSaveIncidentNote}
              onInspectTarget={openInspectTarget}
            />
          )}

          {activeView === 'stream' && (
            <LiveStreamView
              stream={snapshot.recentStream}
              targets={snapshot.targets}
              sseConnected={sseConnected}
            />
          )}

          {activeView === 'alerts' && (
            <AlertsConfigView
              scheduler={snapshot.scheduler}
              alertConfig={snapshot.alertConfig}
              deliveries={snapshot.alertDeliveries}
              onSaveScheduler={handleUpdateScheduler}
              onSaveAlertConfig={handleUpdateAlertChannels}
              onSendTestAlert={handleSendTestAlert}
              onImportConfig={handleImportConfig}
            />
          )}

          {activeView === 'status' && (
            <StatusPageView snapshot={snapshot} onInspectTarget={openInspectTarget} />
          )}
        </main>
      </div>

      {/* Add / Edit Monitor Modal */}
      <MonitorModal
        open={modalOpen}
        editingTarget={editingTarget}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSaveMonitor}
      />

      {/* Delete Confirmation Dialog */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-dialog-title"
        >
          <div className="w-full max-w-md rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111722] p-6 shadow-xl space-y-4">
            <h2 id="delete-dialog-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Delete Monitor
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Remove <span className="font-semibold text-slate-900 dark:text-slate-100">{pendingDelete.name}</span>{' '}
              (<span className="font-mono">{pendingDelete.url}</span>) from active monitoring? Its in-memory check history will be cleared.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="px-4 py-2 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className="px-4 py-2 rounded-md text-xs font-medium bg-red-600 text-white hover:bg-red-700"
              >
                Delete Monitor
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Subtle Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-md border px-4 py-2.5 text-xs shadow-lg ${
            toast.kind === 'error'
              ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950 text-red-800 dark:text-red-200'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161E2E] text-slate-800 dark:text-slate-100'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

export default App;
