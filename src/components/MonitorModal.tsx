import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { HttpMethod, TargetConfig } from '../core/types';
import { validateUrl } from '../core/analytics';

interface MonitorModalProps {
  open: boolean;
  editingTarget: TargetConfig | null;
  onClose: () => void;
  onSubmit: (payload: {
    id?: string;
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
  }) => Promise<void>;
}

export const MonitorModal: React.FC<MonitorModalProps> = ({
  open,
  editingTarget,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [group, setGroup] = useState('Core Infrastructure');
  const [method, setMethod] = useState<HttpMethod>('GET');
  const [expectedStatuses, setExpectedStatuses] = useState('200');
  const [timeoutSec, setTimeoutSec] = useState(10);
  const [retries, setRetries] = useState(2);
  const [verifySsl, setVerifySsl] = useState(true);
  const [alertThreshold, setAlertThreshold] = useState(2);
  const [cooldownChecks, setCooldownChecks] = useState(3);
  const [latencySlaMs, setLatencySlaMs] = useState(800);
  const [slaTargetPct, setSlaTargetPct] = useState(99.9);
  const [keywordMatch, setKeywordMatch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingTarget) {
      setName(editingTarget.name);
      setUrl(editingTarget.url);
      setGroup(editingTarget.group);
      setMethod(editingTarget.method);
      setExpectedStatuses(editingTarget.expectedStatuses.join(', '));
      setTimeoutSec(editingTarget.timeoutSec);
      setRetries(editingTarget.retries);
      setVerifySsl(editingTarget.verifySsl);
      setAlertThreshold(editingTarget.alertThreshold);
      setCooldownChecks(editingTarget.cooldownChecks);
      setLatencySlaMs(editingTarget.latencySlaMs);
      setSlaTargetPct(editingTarget.slaTargetPct);
      setKeywordMatch(editingTarget.keywordMatch ?? '');
    } else {
      setName('');
      setUrl('');
      setGroup('Core Infrastructure');
      setMethod('GET');
      setExpectedStatuses('200');
      setTimeoutSec(10);
      setRetries(2);
      setVerifySsl(true);
      setAlertThreshold(2);
      setCooldownChecks(3);
      setLatencySlaMs(800);
      setSlaTargetPct(99.9);
      setKeywordMatch('');
    }
    setError(null);
    setSubmitting(false);
  }, [open, editingTarget]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const urlErr = validateUrl(url);
    if (urlErr) {
      setError(urlErr);
      return;
    }
    if (timeoutSec <= 0 || timeoutSec > 60) {
      setError('Timeout must be between 1 and 60 seconds.');
      return;
    }
    if (retries < 0 || retries > 5) {
      setError('Retries must be between 0 and 5.');
      return;
    }
    if (alertThreshold < 1 || alertThreshold > 10) {
      setError('Alert threshold must be at least 1 consecutive failure.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        id: editingTarget?.id,
        name: name.trim(),
        url: url.trim(),
        group: group.trim() || 'Core Services',
        method,
        expectedStatuses,
        timeoutSec,
        retries,
        verifySsl,
        alertThreshold,
        cooldownChecks,
        latencySlaMs,
        slaTargetPct,
        keywordMatch: keywordMatch.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save monitor.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="monitor-modal-title"
    >
      <div className="w-full max-w-xl rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111722] shadow-xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2
            id="monitor-modal-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            {editingTarget ? 'Edit Monitor' : 'Add HTTP Monitor'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="monitor-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Endpoint URL
              </label>
              <input
                id="monitor-url"
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://api.example.com/health"
                className={`${inputClass} font-mono`}
              />
            </div>

            <div>
              <label htmlFor="monitor-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Display Name
              </label>
              <input
                id="monitor-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Production API Gateway"
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="monitor-group" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Service Group
              </label>
              <input
                id="monitor-group"
                type="text"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                placeholder="Core Infrastructure"
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="monitor-method" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                HTTP Method
              </label>
              <select
                id="monitor-method"
                value={method}
                onChange={(e) => setMethod(e.target.value as HttpMethod)}
                className={inputClass}
              >
                <option value="GET">GET</option>
                <option value="HEAD">HEAD</option>
                <option value="POST">POST</option>
              </select>
            </div>

            <div>
              <label htmlFor="monitor-statuses" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Expected Status Codes
              </label>
              <input
                id="monitor-statuses"
                type="text"
                value={expectedStatuses}
                onChange={(e) => setExpectedStatuses(e.target.value)}
                placeholder="200, 204"
                className={`${inputClass} font-mono`}
              />
            </div>

            <div>
              <label htmlFor="monitor-timeout" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Timeout (seconds)
              </label>
              <input
                id="monitor-timeout"
                type="number"
                min={1}
                max={60}
                value={timeoutSec}
                onChange={(e) => setTimeoutSec(Number(e.target.value))}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label htmlFor="monitor-retries" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Retries (Exponential Backoff)
              </label>
              <input
                id="monitor-retries"
                type="number"
                min={0}
                max={5}
                value={retries}
                onChange={(e) => setRetries(Number(e.target.value))}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label htmlFor="monitor-threshold" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Alert Threshold (Consecutive DOWN)
              </label>
              <input
                id="monitor-threshold"
                type="number"
                min={1}
                max={10}
                value={alertThreshold}
                onChange={(e) => setAlertThreshold(Number(e.target.value))}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label htmlFor="monitor-cooldown" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Recovery Cooldown (Checks)
              </label>
              <input
                id="monitor-cooldown"
                type="number"
                min={0}
                max={20}
                value={cooldownChecks}
                onChange={(e) => setCooldownChecks(Number(e.target.value))}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label htmlFor="monitor-latency-sla" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Latency SLA Threshold (ms)
              </label>
              <input
                id="monitor-latency-sla"
                type="number"
                min={50}
                max={15000}
                step={50}
                value={latencySlaMs}
                onChange={(e) => setLatencySlaMs(Number(e.target.value))}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label htmlFor="monitor-sla-target" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Availability Target (%)
              </label>
              <input
                id="monitor-sla-target"
                type="number"
                min={90}
                max={99.999}
                step={0.01}
                value={slaTargetPct}
                onChange={(e) => setSlaTargetPct(Number(e.target.value))}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="monitor-keyword" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Body Keyword Assertion (optional)
              </label>
              <input
                id="monitor-keyword"
                type="text"
                value={keywordMatch}
                onChange={(e) => setKeywordMatch(e.target.value)}
                placeholder="Expected substring in response body"
                className={inputClass}
              />
            </div>

            <div className="sm:col-span-2 flex items-center gap-2.5 pt-1">
              <input
                id="monitor-verify-ssl"
                type="checkbox"
                checked={verifySsl}
                onChange={(e) => setVerifySsl(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-600"
              />
              <label htmlFor="monitor-verify-ssl" className="text-xs text-slate-700 dark:text-slate-300">
                Verify TLS/SSL certificate chain (uncheck for self-signed internal endpoints)
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-md text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {submitting ? 'Saving...' : editingTarget ? 'Save Changes' : 'Create Monitor'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
