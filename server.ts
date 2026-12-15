import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { monitorEngine } from './src/server/monitorEngine';
import {
  deriveTargetName,
  exportLegacyMonitorConfig,
  parseLegacyMonitorConfig,
  parseStatusCodes,
  validateUrl,
} from './src/core/analytics';
import type { ChaosMode, HttpMethod } from './src/core/types';

const PORT = 3000;
const HOST = '0.0.0.0';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Full fleet snapshot
  app.get('/api/snapshot', (_req, res) => {
    res.json(monitorEngine.getSnapshot());
  });

  // Server-Sent Events live stream
  app.get('/api/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendSnapshot = (data: unknown) => {
      res.write(`event: snapshot\ndata: ${JSON.stringify(data)}\n\n`);
    };

    sendSnapshot(monitorEngine.getSnapshot());
    monitorEngine.on('snapshot', sendSnapshot);

    const keepAlive = setInterval(() => {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      monitorEngine.off('snapshot', sendSnapshot);
    });
  });

  // Trigger full fleet probe immediately
  app.post('/api/probe', async (_req, res) => {
    try {
      const results = await monitorEngine.runCycle();
      res.json({ count: results.length, snapshot: monitorEngine.getSnapshot() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Probe cycle failed' });
    }
  });

  // Create target
  app.post('/api/targets', (req, res) => {
    const body = req.body ?? {};
    const urlError = validateUrl(String(body.url ?? ''));
    if (urlError) {
      res.status(400).json({ error: urlError });
      return;
    }

    const timeoutSec = Number(body.timeoutSec ?? 10);
    const retries = Number(body.retries ?? 2);
    const alertThreshold = Number(body.alertThreshold ?? 1);
    const cooldownChecks = Number(body.cooldownChecks ?? 3);
    const latencySlaMs = Number(body.latencySlaMs ?? 800);
    const slaTargetPct = Number(body.slaTargetPct ?? 99.9);

    if (!Number.isFinite(timeoutSec) || timeoutSec <= 0 || timeoutSec > 60) {
      res.status(400).json({ error: 'Timeout must be between 1 and 60 seconds.' });
      return;
    }
    if (!Number.isFinite(retries) || retries < 0 || retries > 5) {
      res.status(400).json({ error: 'Retries must be between 0 and 5.' });
      return;
    }
    if (!Number.isFinite(alertThreshold) || alertThreshold < 1 || alertThreshold > 10) {
      res.status(400).json({ error: 'Alert threshold must be between 1 and 10.' });
      return;
    }

    const method: HttpMethod =
      body.method === 'HEAD' || body.method === 'POST' ? body.method : 'GET';

    const created = monitorEngine.addTarget({
      name: String(body.name ?? '').trim() || deriveTargetName(String(body.url)),
      url: String(body.url).trim(),
      group: String(body.group ?? '').trim() || 'Core Services',
      method,
      expectedStatuses: parseStatusCodes(body.expectedStatuses ?? [200]),
      timeoutSec: Math.round(timeoutSec),
      retries: Math.round(retries),
      verifySsl: body.verifySsl !== false,
      alertThreshold: Math.round(alertThreshold),
      cooldownChecks: Math.max(0, Math.min(20, Math.round(cooldownChecks))),
      latencySlaMs: Math.max(50, Math.min(15000, Math.round(latencySlaMs))),
      slaTargetPct: Math.max(90, Math.min(99.999, slaTargetPct)),
      keywordMatch: String(body.keywordMatch ?? '').trim() || undefined,
      enabled: body.enabled !== false,
    });

    res.status(201).json({ target: created, snapshot: monitorEngine.getSnapshot() });
  });

  // Update target
  app.patch('/api/targets/:id', (req, res) => {
    const body = req.body ?? {};
    if (body.url !== undefined) {
      const urlError = validateUrl(String(body.url));
      if (urlError) {
        res.status(400).json({ error: urlError });
        return;
      }
    }
    const patch: Record<string, unknown> = {};
    if (body.name !== undefined) patch.name = String(body.name).trim();
    if (body.url !== undefined) patch.url = String(body.url).trim();
    if (body.group !== undefined) patch.group = String(body.group).trim() || 'Core Services';
    if (body.method === 'GET' || body.method === 'HEAD' || body.method === 'POST') {
      patch.method = body.method;
    }
    if (body.expectedStatuses !== undefined) {
      patch.expectedStatuses = parseStatusCodes(body.expectedStatuses);
    }
    if (body.timeoutSec !== undefined) patch.timeoutSec = Math.max(1, Math.min(60, Number(body.timeoutSec)));
    if (body.retries !== undefined) patch.retries = Math.max(0, Math.min(5, Number(body.retries)));
    if (body.verifySsl !== undefined) patch.verifySsl = Boolean(body.verifySsl);
    if (body.alertThreshold !== undefined) {
      patch.alertThreshold = Math.max(1, Math.min(10, Number(body.alertThreshold)));
    }
    if (body.cooldownChecks !== undefined) {
      patch.cooldownChecks = Math.max(0, Math.min(20, Number(body.cooldownChecks)));
    }
    if (body.latencySlaMs !== undefined) {
      patch.latencySlaMs = Math.max(50, Math.min(15000, Number(body.latencySlaMs)));
    }
    if (body.slaTargetPct !== undefined) {
      patch.slaTargetPct = Math.max(90, Math.min(99.999, Number(body.slaTargetPct)));
    }
    if (body.keywordMatch !== undefined) {
      patch.keywordMatch = String(body.keywordMatch).trim() || undefined;
    }
    if (body.enabled !== undefined) patch.enabled = Boolean(body.enabled);

    const updated = monitorEngine.updateTarget(req.params.id, patch);
    if (!updated) {
      res.status(404).json({ error: 'Target not found' });
      return;
    }
    res.json({ target: updated, snapshot: monitorEngine.getSnapshot() });
  });

  // Delete target
  app.delete('/api/targets/:id', (req, res) => {
    const ok = monitorEngine.deleteTarget(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Target not found' });
      return;
    }
    res.json({ deleted: true, snapshot: monitorEngine.getSnapshot() });
  });

  // Probe single target immediately
  app.post('/api/targets/:id/probe', async (req, res) => {
    const result = await monitorEngine.probeSingleTarget(req.params.id);
    if (!result) {
      res.status(404).json({ error: 'Target not found' });
      return;
    }
    res.json({ result, snapshot: monitorEngine.getSnapshot() });
  });

  // Chaos simulator fault injection
  app.post('/api/targets/:id/chaos', async (req, res) => {
    const mode = String(req.body?.mode ?? 'none') as ChaosMode;
    const validModes: ChaosMode[] = [
      'none',
      'outage_timeout',
      'degraded_503',
      'high_latency',
      'ssl_expiring',
    ];
    if (!validModes.includes(mode)) {
      res.status(400).json({ error: 'Invalid chaos mode' });
      return;
    }
    const updated = await monitorEngine.setChaosMode(req.params.id, mode, req.body?.probeNow !== false);
    if (!updated) {
      res.status(404).json({ error: 'Target not found' });
      return;
    }
    res.json({ target: updated, snapshot: monitorEngine.getSnapshot() });
  });

  // Incident actions
  app.post('/api/incidents/:id/ack', (req, res) => {
    const actor = String(req.body?.actor ?? 'On-Call Engineer').trim() || 'On-Call Engineer';
    const inc = monitorEngine.acknowledgeIncident(req.params.id, actor);
    if (!inc) {
      res.status(404).json({ error: 'Incident not found' });
      return;
    }
    res.json({ incident: inc, snapshot: monitorEngine.getSnapshot() });
  });

  app.post('/api/incidents/:id/note', (req, res) => {
    const note = String(req.body?.note ?? '');
    if (!note.trim()) {
      res.status(400).json({ error: 'Postmortem note cannot be empty.' });
      return;
    }
    const inc = monitorEngine.addIncidentNote(req.params.id, note);
    if (!inc) {
      res.status(404).json({ error: 'Incident not found' });
      return;
    }
    res.json({ incident: inc, snapshot: monitorEngine.getSnapshot() });
  });

  // Scheduler controls
  app.patch('/api/scheduler', (req, res) => {
    const body = req.body ?? {};
    const scheduler = monitorEngine.updateScheduler({
      running: typeof body.running === 'boolean' ? body.running : undefined,
      intervalSec: body.intervalSec !== undefined ? Number(body.intervalSec) : undefined,
    });
    res.json({ scheduler, snapshot: monitorEngine.getSnapshot() });
  });

  // Alert channels config & test fire
  app.patch('/api/alerts/channels', (req, res) => {
    const body = req.body ?? {};
    const alertConfig = monitorEngine.updateAlertConfig({
      emailEnabled: typeof body.emailEnabled === 'boolean' ? body.emailEnabled : undefined,
      emailRecipient: typeof body.emailRecipient === 'string' ? body.emailRecipient.trim() : undefined,
      webhookEnabled: typeof body.webhookEnabled === 'boolean' ? body.webhookEnabled : undefined,
      webhookUrl: typeof body.webhookUrl === 'string' ? body.webhookUrl.trim() : undefined,
      webhookFormat:
        body.webhookFormat === 'slack' || body.webhookFormat === 'discord' || body.webhookFormat === 'generic'
          ? body.webhookFormat
          : undefined,
    });
    res.json({ alertConfig, snapshot: monitorEngine.getSnapshot() });
  });

  app.post('/api/alerts/test', async (_req, res) => {
    const deliveries = await monitorEngine.sendTestAlert();
    res.json({ deliveries, snapshot: monitorEngine.getSnapshot() });
  });

  // Config import / export (100% compatible with status_monitor.py JSON schema)
  app.get('/api/config/export', (_req, res) => {
    const snap = monitorEngine.getSnapshot();
    const cfg = exportLegacyMonitorConfig(
      snap.targets.map((t) => t.config),
      snap.scheduler.intervalSec
    );
    res.json(cfg);
  });

  app.post('/api/config/import', (req, res) => {
    const parsed = parseLegacyMonitorConfig(req.body?.config);
    if (parsed.errors.length > 0) {
      res.status(400).json({ error: parsed.errors.join(' ') });
      return;
    }
    monitorEngine.importTargets(parsed.targets, Boolean(req.body?.replaceAll), parsed.intervalSec);
    res.json({ imported: parsed.targets.length, snapshot: monitorEngine.getSnapshot() });
  });

  // JSONL History Export
  app.get('/api/history/export', (_req, res) => {
    res.setHeader('Content-Type', 'application/x-ndjson');
    res.setHeader('Content-Disposition', 'attachment; filename="history.jsonl"');
    res.send(monitorEngine.getJsonlExport());
  });

  // Mount Vite middleware in development, static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Status Monitor listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Status Monitor server:', err);
  process.exit(1);
});
