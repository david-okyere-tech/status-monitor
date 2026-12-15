import React, { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Download, Send, Sliders, Upload } from 'lucide-react';
import type { AlertChannelConfig, AlertDelivery, SchedulerState } from '../core/types';
import { api, formatDateTime } from '../lib/api';

interface AlertsConfigViewProps {
  scheduler: SchedulerState;
  alertConfig: AlertChannelConfig;
  deliveries: AlertDelivery[];
  onSaveScheduler: (patch: { running?: boolean; intervalSec?: number }) => Promise<void>;
  onSaveAlertConfig: (patch: Partial<AlertChannelConfig>) => Promise<void>;
  onSendTestAlert: () => Promise<void>;
  onImportConfig: (parsed: unknown, replaceAll: boolean) => Promise<void>;
}

export const AlertsConfigView: React.FC<AlertsConfigViewProps> = ({
  scheduler,
  alertConfig,
  deliveries,
  onSaveScheduler,
  onSaveAlertConfig,
  onSendTestAlert,
  onImportConfig,
}) => {
  const [intervalSec, setIntervalSec] = useState(scheduler.intervalSec);
  const [emailEnabled, setEmailEnabled] = useState(alertConfig.emailEnabled);
  const [emailRecipient, setEmailRecipient] = useState(alertConfig.emailRecipient);
  const [webhookEnabled, setWebhookEnabled] = useState(alertConfig.webhookEnabled);
  const [webhookUrl, setWebhookUrl] = useState(alertConfig.webhookUrl);
  const [webhookFormat, setWebhookFormat] = useState(alertConfig.webhookFormat);

  const [savingScheduler, setSavingScheduler] = useState(false);
  const [savingChannels, setSavingChannels] = useState(false);
  const [testingAlert, setTestingAlert] = useState(false);

  const [configText, setConfigText] = useState('');
  const [replaceAll, setReplaceAll] = useState(false);
  const [configFeedback, setConfigFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    setIntervalSec(scheduler.intervalSec);
  }, [scheduler.intervalSec]);

  useEffect(() => {
    setEmailEnabled(alertConfig.emailEnabled);
    setEmailRecipient(alertConfig.emailRecipient);
    setWebhookEnabled(alertConfig.webhookEnabled);
    setWebhookUrl(alertConfig.webhookUrl);
    setWebhookFormat(alertConfig.webhookFormat);
  }, [alertConfig]);

  const loadCurrentConfig = async () => {
    try {
      const cfg = await api.exportConfig();
      setConfigText(JSON.stringify(cfg, null, 2));
      setConfigFeedback(null);
    } catch (err) {
      setConfigFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to load config.',
      });
    }
  };

  useEffect(() => {
    void loadCurrentConfig();
  }, []);

  const handleSaveScheduler = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingScheduler(true);
    try {
      await onSaveScheduler({ intervalSec });
    } finally {
      setSavingScheduler(false);
    }
  };

  const handleSaveChannels = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingChannels(true);
    try {
      await onSaveAlertConfig({
        emailEnabled,
        emailRecipient,
        webhookEnabled,
        webhookUrl,
        webhookFormat,
      });
    } finally {
      setSavingChannels(false);
    }
  };

  const handleTestAlert = async () => {
    setTestingAlert(true);
    try {
      await onSendTestAlert();
    } finally {
      setTestingAlert(false);
    }
  };

  const handleImport = async () => {
    setConfigFeedback(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(configText);
    } catch (err) {
      setConfigFeedback({
        kind: 'err',
        text: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse error'}`,
      });
      return;
    }

    setImporting(true);
    try {
      await onImportConfig(parsed, replaceAll);
      setConfigFeedback({
        kind: 'ok',
        text: replaceAll
          ? 'Fleet replaced from JSON config and initial probe triggered.'
          : 'Targets merged from JSON config and initial probe triggered.',
      });
    } catch (err) {
      setConfigFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Config validation failed.',
      });
    } finally {
      setImporting(false);
    }
  };

  const downloadConfig = () => {
    const blob = new Blob([configText], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'config.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const inputClass =
    'w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none';

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Probe Scheduler Settings */}
        <section className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Prober Scheduler &amp; Drift Correction
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            All enabled URLs are checked concurrently each cycle. Sleep intervals automatically subtract cycle runtime so slow targets never drift the schedule.
          </p>

          <form onSubmit={handleSaveScheduler} className="space-y-4 pt-1">
            <div>
              <label htmlFor="scheduler-interval" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Check Cycle Interval (seconds)
              </label>
              <input
                id="scheduler-interval"
                type="number"
                min={5}
                max={3600}
                value={intervalSec}
                onChange={(e) => setIntervalSec(Number(e.target.value))}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                Completed cycles: <span className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">{scheduler.cycleCount}</span>
              </span>
              <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                Last cycle {scheduler.lastCycleDurationMs}ms
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="submit"
                disabled={savingScheduler}
                className="px-4 py-2 rounded-md text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {savingScheduler ? 'Updating...' : 'Update Interval'}
              </button>
              <button
                type="button"
                onClick={() => onSaveScheduler({ running: !scheduler.running })}
                className="px-4 py-2 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {scheduler.running ? 'Pause Scheduler' : 'Resume Scheduler'}
              </button>
            </div>
          </form>
        </section>

        {/* Alert Channels (SMTP + Webhook) */}
        <section className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Alert Dispatch Channels
              </h2>
            </div>
            <button
              type="button"
              onClick={handleTestAlert}
              disabled={testingAlert}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {testingAlert ? 'Dispatching...' : 'Send Test Alert'}
            </button>
          </div>

          <form onSubmit={handleSaveChannels} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2 flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800/80">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={emailEnabled}
                    onChange={(e) => setEmailEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-blue-600"
                  />
                  Email Alerts via Server SMTP
                </label>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {alertConfig.smtpConfigured
                    ? `Live SMTP (${alertConfig.smtpHost}:${alertConfig.smtpPort})`
                    : 'Dry-run mode (configure SMTP_* in server env)'}
                </span>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="alert-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Recipient Email Address
                </label>
                <input
                  id="alert-email"
                  type="email"
                  value={emailRecipient}
                  onChange={(e) => setEmailRecipient(e.target.value)}
                  placeholder="oncall@company.com"
                  className={inputClass}
                />
              </div>

              <div className="sm:col-span-2 flex items-center justify-between gap-2 pt-2 pb-2 border-b border-slate-100 dark:border-slate-800/80">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={webhookEnabled}
                    onChange={(e) => setWebhookEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-blue-600"
                  />
                  Outbound Webhook (Slack / Discord / JSON)
                </label>
              </div>

              <div>
                <label htmlFor="webhook-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Webhook Endpoint URL
                </label>
                <input
                  id="webhook-url"
                  type="url"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://hooks.slack.com/services/..."
                  className={`${inputClass} font-mono`}
                />
              </div>

              <div>
                <label htmlFor="webhook-format" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Payload Format
                </label>
                <select
                  id="webhook-format"
                  value={webhookFormat}
                  onChange={(e) => setWebhookFormat(e.target.value as AlertChannelConfig['webhookFormat'])}
                  className={inputClass}
                >
                  <option value="generic">Generic JSON</option>
                  <option value="slack">Slack Incoming Webhook</option>
                  <option value="discord">Discord Webhook</option>
                </select>
              </div>
            </div>

            <div className="pt-1">
              <button
                type="submit"
                disabled={savingChannels}
                className="px-4 py-2 rounded-md text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {savingChannels ? 'Saving...' : 'Save Alert Channels'}
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Alert Delivery Audit Log */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722]">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800/90 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Alert Delivery Audit Log
          </h2>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {deliveries.length} record{deliveries.length === 1 ? '' : 's'}
          </span>
        </div>

        {deliveries.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No alerts dispatched yet. Click &ldquo;Send Test Alert&rdquo; above to verify your alert pipeline.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800/90 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pl-5 pr-3">Timestamp</th>
                  <th className="py-2.5 px-3">Event</th>
                  <th className="py-2.5 px-3">Channel</th>
                  <th className="py-2.5 px-3">Destination</th>
                  <th className="py-2.5 px-3">Outcome</th>
                  <th className="py-2.5 pl-3 pr-5">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {deliveries.slice(0, 12).map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 pl-5 pr-3 font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {formatDateTime(d.timestamp)}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {d.kind}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {d.channel}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300 max-w-[180px] truncate">
                      {d.destination}
                    </td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      <span
                        className={
                          d.status === 'DELIVERED'
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : d.status === 'SIMULATED_DRY_RUN'
                            ? 'text-blue-600 dark:text-blue-400 font-medium'
                            : 'text-red-600 dark:text-red-400 font-medium'
                        }
                      >
                        {d.status === 'SIMULATED_DRY_RUN' ? 'DRY RUN' : d.status}
                      </span>
                    </td>
                    <td className="py-2.5 pl-3 pr-5 text-slate-600 dark:text-slate-400 max-w-[300px] truncate">
                      {d.detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* JSON Config Studio (100% compatible with original status_monitor.py config.json) */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111722] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              JSON Config Studio (Compatible with <code className="font-mono">config.json</code>)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Import or export global defaults and per-target overrides in the exact schema used by Status Monitor.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadCurrentConfig}
              className="px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Sync From Fleet
            </button>
            <button
              type="button"
              onClick={downloadConfig}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download JSON
            </button>
          </div>
        </div>

        <label htmlFor="json-config-editor" className="sr-only">
          JSON configuration editor
        </label>
        <textarea
          id="json-config-editor"
          rows={11}
          value={configText}
          onChange={(e) => setConfigText(e.target.value)}
          spellCheck={false}
          className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] p-3.5 font-mono text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
        />

        {configFeedback && (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-md border px-3.5 py-2.5 text-xs ${
              configFeedback.kind === 'ok'
                ? 'border-emerald-300 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-300'
                : 'border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/35 text-red-800 dark:text-red-300'
            }`}
          >
            {configFeedback.kind === 'ok' && <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />}
            <span>{configFeedback.text}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              checked={replaceAll}
              onChange={(e) => setReplaceAll(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-blue-600"
            />
            Replace existing fleet instead of merging imported targets
          </label>

          <button
            type="button"
            disabled={importing}
            onClick={handleImport}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 self-start sm:self-auto whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            {importing ? 'Applying...' : 'Apply JSON Config'}
          </button>
        </div>
      </section>
    </div>
  );
};
