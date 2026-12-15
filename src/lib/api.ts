import type {
  AlertChannelConfig,
  ChaosMode,
  FleetSnapshot,
  HttpMethod,
  LegacyMonitorConfig,
} from '../core/types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getSnapshot: () => requestJson<FleetSnapshot>('/api/snapshot'),

  probeAll: () =>
    requestJson<{ count: number; snapshot: FleetSnapshot }>('/api/probe', { method: 'POST' }),

  probeTarget: (id: string) =>
    requestJson<{ snapshot: FleetSnapshot }>(`/api/targets/${encodeURIComponent(id)}/probe`, {
      method: 'POST',
    }),

  createTarget: (payload: {
    name: string;
    url: string;
    group: string;
    method: HttpMethod;
    expectedStatuses: string;
    timeoutSec: number;
    retries: number;
    verifySsl: boolean;
    alertThreshold: number;
    cooldownChecks: number;
    latencySlaMs: number;
    slaTargetPct: number;
    keywordMatch: string;
  }) =>
    requestJson<{ snapshot: FleetSnapshot }>('/api/targets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateTarget: (id: string, patch: Record<string, unknown>) =>
    requestJson<{ snapshot: FleetSnapshot }>(`/api/targets/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteTarget: (id: string) =>
    requestJson<{ snapshot: FleetSnapshot }>(`/api/targets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  setChaosMode: (id: string, mode: ChaosMode, probeNow = true) =>
    requestJson<{ snapshot: FleetSnapshot }>(`/api/targets/${encodeURIComponent(id)}/chaos`, {
      method: 'POST',
      body: JSON.stringify({ mode, probeNow }),
    }),

  acknowledgeIncident: (id: string, actor = 'On-Call Engineer') =>
    requestJson<{ snapshot: FleetSnapshot }>(`/api/incidents/${encodeURIComponent(id)}/ack`, {
      method: 'POST',
      body: JSON.stringify({ actor }),
    }),

  addIncidentNote: (id: string, note: string) =>
    requestJson<{ snapshot: FleetSnapshot }>(`/api/incidents/${encodeURIComponent(id)}/note`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),

  updateScheduler: (patch: { running?: boolean; intervalSec?: number }) =>
    requestJson<{ snapshot: FleetSnapshot }>('/api/scheduler', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  updateAlertChannels: (patch: Partial<AlertChannelConfig>) =>
    requestJson<{ snapshot: FleetSnapshot }>('/api/alerts/channels', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  sendTestAlert: () =>
    requestJson<{ snapshot: FleetSnapshot }>('/api/alerts/test', { method: 'POST' }),

  exportConfig: () => requestJson<LegacyMonitorConfig>('/api/config/export'),

  importConfig: (config: unknown, replaceAll: boolean) =>
    requestJson<{ imported: number; snapshot: FleetSnapshot }>('/api/config/import', {
      method: 'POST',
      body: JSON.stringify({ config, replaceAll }),
    }),
};

export function formatTimeShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0s';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const remSec = Math.round(seconds % 60);
  if (mins < 60) return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  return `${hrs}h ${remMin}m`;
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
