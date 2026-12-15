import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  MAX_GLOBAL_STREAM,
  MAX_HISTORY_PER_TARGET,
  SCHEMA_VERSION,
  type AlertChannelConfig,
  type AlertDelivery,
  type ChaosMode,
  type CheckResult,
  type EnrichedTarget,
  type FleetSnapshot,
  type Incident,
  type SchedulerState,
  type TargetAlertState,
  type TargetConfig,
} from '../core/types';
import { createDefaultAlertState, transitionAlertState } from '../core/alertState';
import { computeTargetMetrics } from '../core/analytics';
import { probeTarget } from './prober';
import { dispatchAlerts, readSmtpEnv } from './alerter';

const LOG_DIR = path.resolve(process.cwd(), 'logs');
const STATE_PATH = path.join(LOG_DIR, '.state.json');
const HISTORY_PATH = path.join(LOG_DIR, 'history.jsonl');

function createSeedTargets(): TargetConfig[] {
  return [
    {
      id: 'tgt_cloudflare',
      name: 'Cloudflare Global Edge',
      url: 'https://www.cloudflare.com',
      group: 'Edge & CDN',
      method: 'GET',
      expectedStatuses: [200],
      timeoutSec: 10,
      retries: 2,
      verifySsl: true,
      alertThreshold: 2,
      cooldownChecks: 3,
      latencySlaMs: 650,
      slaTargetPct: 99.99,
      enabled: true,
      chaosMode: 'none',
    },
    {
      id: 'tgt_github_api',
      name: 'GitHub REST API',
      url: 'https://api.github.com/zen',
      group: 'Developer Platforms',
      method: 'GET',
      expectedStatuses: [200],
      timeoutSec: 10,
      retries: 2,
      verifySsl: true,
      alertThreshold: 2,
      cooldownChecks: 3,
      latencySlaMs: 800,
      slaTargetPct: 99.95,
      enabled: true,
      chaosMode: 'none',
    },
    {
      id: 'tgt_google_dns',
      name: 'Google Public DNS API',
      url: 'https://dns.google/resolve?name=example.com&type=A',
      group: 'Core Infrastructure',
      method: 'GET',
      expectedStatuses: [200],
      timeoutSec: 8,
      retries: 2,
      verifySsl: true,
      alertThreshold: 2,
      cooldownChecks: 3,
      latencySlaMs: 500,
      slaTargetPct: 99.99,
      keywordMatch: 'Status',
      enabled: true,
      chaosMode: 'none',
    },
    {
      id: 'tgt_example_web',
      name: 'IANA Reference Origin',
      url: 'https://example.com',
      group: 'Web Properties',
      method: 'GET',
      expectedStatuses: [200],
      timeoutSec: 10,
      retries: 2,
      verifySsl: true,
      alertThreshold: 1,
      cooldownChecks: 3,
      latencySlaMs: 700,
      slaTargetPct: 99.9,
      keywordMatch: 'Example Domain',
      enabled: true,
      chaosMode: 'none',
    },
    {
      id: 'tgt_npm_registry',
      name: 'NPM Package Registry',
      url: 'https://registry.npmjs.org/-/ping',
      group: 'Developer Platforms',
      method: 'GET',
      expectedStatuses: [200],
      timeoutSec: 10,
      retries: 2,
      verifySsl: true,
      alertThreshold: 2,
      cooldownChecks: 3,
      latencySlaMs: 750,
      slaTargetPct: 99.9,
      enabled: true,
      chaosMode: 'none',
    },
    {
      id: 'tgt_httpbin',
      name: 'HTTPBin Health Gateway',
      url: 'https://httpbin.org/status/200',
      group: 'API Gateway',
      method: 'GET',
      expectedStatuses: [200],
      timeoutSec: 12,
      retries: 2,
      verifySsl: true,
      alertThreshold: 2,
      cooldownChecks: 3,
      latencySlaMs: 1100,
      slaTargetPct: 99.9,
      enabled: true,
      chaosMode: 'none',
    },
  ];
}

// Deterministic pseudo-random helper so initial historical telemetry is realistic & repeatable
function seededNoise(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

export class MonitorEngine extends EventEmitter {
  private targets = new Map<string, TargetConfig>();
  private history = new Map<string, CheckResult[]>();
  private alertStates = new Map<string, TargetAlertState>();
  private incidents: Incident[] = [];
  private recentStream: CheckResult[] = [];
  private alertDeliveries: AlertDelivery[] = [];
  private alertConfig: AlertChannelConfig;
  private scheduler: SchedulerState;
  private timer: NodeJS.Timeout | null = null;
  private isCycleRunning = false;

  constructor() {
    super();
    const smtp = readSmtpEnv();
    this.alertConfig = {
      emailEnabled: true,
      emailRecipient: process.env.ALERT_RECIPIENT_EMAIL || 'oncall@ops-team.internal',
      smtpConfigured: smtp.configured,
      smtpHost: smtp.host,
      smtpPort: smtp.port,
      webhookEnabled: Boolean(process.env.DEFAULT_WEBHOOK_URL),
      webhookUrl: process.env.DEFAULT_WEBHOOK_URL || '',
      webhookFormat: 'generic',
    };

    this.scheduler = {
      running: true,
      intervalSec: 30,
      cycleCount: 0,
      lastCycleAt: null,
      nextCycleAt: null,
      lastCycleDurationMs: 0,
    };

    this.ensureLogDir();
    this.bootstrapSeedFleet();
    this.scheduleNext(1200);
  }

  private ensureLogDir() {
    try {
      fs.mkdirSync(LOG_DIR, { recursive: true });
    } catch {
      // ephemeral container fallback
    }
  }

  private bootstrapSeedFleet() {
    const seeds = createSeedTargets();
    const now = Date.now();
    const points = 44;
    const stepMs = 30_000;

    const baselines: Record<string, { base: number; jitter: number; issuer: string; days: number }> = {
      tgt_cloudflare: { base: 68, jitter: 28, issuer: 'Google Trust Services', days: 82 },
      tgt_github_api: { base: 148, jitter: 55, issuer: 'Sectigo Limited', days: 114 },
      tgt_google_dns: { base: 54, jitter: 22, issuer: 'Google Trust Services', days: 64 },
      tgt_example_web: { base: 112, jitter: 40, issuer: 'DigiCert Inc', days: 196 },
      tgt_npm_registry: { base: 134, jitter: 62, issuer: 'Cloudflare, Inc.', days: 58 },
      tgt_httpbin: { base: 245, jitter: 95, issuer: 'Amazon Trust Services', days: 142 },
    };

    for (let tIdx = 0; tIdx < seeds.length; tIdx += 1) {
      const target = seeds[tIdx];
      this.targets.set(target.id, target);
      const b = baselines[target.id] ?? { base: 120, jitter: 40, issuer: "Let's Encrypt", days: 90 };
      const list: CheckResult[] = [];
      let state = createDefaultAlertState();

      for (let i = points; i >= 1; i -= 1) {
        const ts = new Date(now - i * stepMs).toISOString();
        const n = seededNoise((tIdx + 1) * 100 + i);
        const hostname = new URL(target.url).hostname;

        // Deterministic realistic resolved incident on HTTPBin ~14 minutes ago
        const isSeedOutage = target.id === 'tgt_httpbin' && (i === 28 || i === 27);
        const isSeedWarn = target.id === 'tgt_httpbin' && i === 26;
        const isNpmSpike = target.id === 'tgt_npm_registry' && i === 12;

        let status: CheckResult['status'] = 'UP';
        let statusCode: number | null = 200;
        let error: string | null = null;
        let responseTimeMs: number | null = Math.round((b.base + n * b.jitter) * 10) / 10;

        if (isSeedOutage) {
          status = 'DOWN';
          statusCode = null;
          responseTimeMs = null;
          error = 'Connection timed out after 12s (upstream gateway reset)';
        } else if (isSeedWarn) {
          status = 'WARNING';
          statusCode = 503;
          responseTimeMs = 640.4;
          error = 'Expected [200], got 503';
        } else if (isNpmSpike) {
          status = 'WARNING';
          statusCode = 200;
          responseTimeMs = 842.6;
          error = `Response time 842.6ms exceeded SLA (${target.latencySlaMs}ms)`;
        }

        const dnsMs = responseTimeMs ? Math.round(responseTimeMs * 0.12 * 10) / 10 : 0;
        const tcpTlsMs = responseTimeMs ? Math.round(responseTimeMs * 0.24 * 10) / 10 : 0;
        const ttfbMs = responseTimeMs ? Math.round(responseTimeMs * 0.56 * 10) / 10 : 0;
        const transferMs = responseTimeMs
          ? Math.max(1, Math.round((responseTimeMs - dnsMs - tcpTlsMs - ttfbMs) * 10) / 10)
          : 0;

        const chk: CheckResult = {
          id: `seed_${target.id}_${i}`,
          v: SCHEMA_VERSION,
          targetId: target.id,
          targetName: target.name,
          url: target.url,
          timestamp: ts,
          status,
          statusCode,
          responseTimeMs,
          timing: responseTimeMs
            ? { dnsMs, tcpTlsMs, ttfbMs, transferMs, totalMs: responseTimeMs }
            : null,
          ssl: {
            valid: true,
            issuer: b.issuer,
            subject: hostname,
            protocol: 'TLSv1.3',
            validTo: new Date(now + b.days * 86400 * 1000).toISOString(),
            daysRemaining: b.days,
          },
          bodyBytes: responseTimeMs ? Math.round(1400 + n * 4800) : null,
          keywordMatched: target.keywordMatch ? status !== 'DOWN' : null,
          error,
          attempt: isSeedOutage ? 3 : 1,
        };

        const transition = transitionAlertState(state, chk, target.alertThreshold, target.cooldownChecks);
        state = transition.state;
        list.push(chk);
      }

      this.history.set(target.id, list);
      this.alertStates.set(target.id, state);
    }

    // Build initial recent stream sorted newest-first
    const combined: CheckResult[] = [];
    for (const list of this.history.values()) {
      combined.push(...list.slice(-14));
    }
    combined.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
    this.recentStream = combined.slice(0, MAX_GLOBAL_STREAM);

    // Seed the resolved historical incident matching the seed outage above
    const outStart = new Date(now - 28 * stepMs).toISOString();
    const alertTs = new Date(now - 27 * stepMs).toISOString();
    const warnTs = new Date(now - 26 * stepMs).toISOString();
    const recTs = new Date(now - 25 * stepMs).toISOString();
    this.incidents.push({
      id: 'inc_seed_httpbin',
      targetId: 'tgt_httpbin',
      targetName: 'HTTPBin Health Gateway',
      url: 'https://httpbin.org/status/200',
      status: 'RESOLVED',
      severity: 'CRITICAL',
      startedAt: outStart,
      resolvedAt: recTs,
      durationSec: 90,
      rootCause: 'Connection timed out after 12s (upstream gateway reset)',
      acknowledgedBy: 'SRE Automated Triage',
      postmortemNote: 'Transient upstream gateway timeout. Alert threshold (2) crossed, WARNING 503 observed during drain (did not prematurely clear outage), recovered cleanly into 3-check cooldown window.',
      events: [
        { timestamp: outStart, type: 'DETECTED', message: 'Check #1 failed: Connection timed out after 12s' },
        { timestamp: alertTs, type: 'ALERT_SENT', message: 'Threshold reached (2/2 consecutive DOWN) — outage alert dispatched' },
        { timestamp: warnTs, type: 'DEGRADED', message: 'HTTP 503 received (WARNING ≠ recovery — outage held open)' },
        { timestamp: recTs, type: 'RECOVERED', message: 'HTTP 200 UP restored — recovery notification sent, 3-check cooldown started' },
      ],
    });

    this.alertDeliveries.push(
      {
        id: 'dlv_seed_2',
        timestamp: recTs,
        channel: 'EMAIL',
        destination: this.alertConfig.emailRecipient,
        kind: 'RECOVERY',
        targetName: 'HTTPBin Health Gateway',
        url: 'https://httpbin.org/status/200',
        status: this.alertConfig.smtpConfigured ? 'DELIVERED' : 'SIMULATED_DRY_RUN',
        detail: 'Recovery alert logged after 90s outage duration',
      },
      {
        id: 'dlv_seed_1',
        timestamp: alertTs,
        channel: 'EMAIL',
        destination: this.alertConfig.emailRecipient,
        kind: 'OUTAGE',
        targetName: 'HTTPBin Health Gateway',
        url: 'https://httpbin.org/status/200',
        status: this.alertConfig.smtpConfigured ? 'DELIVERED' : 'SIMULATED_DRY_RUN',
        detail: 'Outage alert logged after 2 consecutive DOWN checks',
      }
    );

    this.persistStateAtomic();
  }

  private persistStateAtomic() {
    try {
      const payload: Record<string, TargetAlertState> = {};
      for (const [id, st] of this.alertStates.entries()) {
        const tgt = this.targets.get(id);
        if (tgt) payload[tgt.url] = st;
      }
      const tmp = `${STATE_PATH}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf-8');
      fs.renameSync(tmp, STATE_PATH);
    } catch {
      // non-fatal on ephemeral filesystems
    }
  }

  private appendHistoryBatch(results: CheckResult[]) {
    if (results.length === 0) return;
    try {
      const lines =
        results
          .map((r) =>
            JSON.stringify({
              v: r.v,
              url: r.url,
              timestamp: r.timestamp,
              status: r.status,
              status_code: r.statusCode,
              response_time_ms: r.responseTimeMs,
              error: r.error,
              attempt: r.attempt,
            })
          )
          .join('\n') + '\n';
      fs.appendFileSync(HISTORY_PATH, lines, 'utf-8');
    } catch {
      // non-fatal on ephemeral filesystems
    }
  }

  private scheduleNext(delayMs: number) {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.scheduler.running) {
      this.scheduler.nextCycleAt = null;
      return;
    }
    const clamped = Math.max(1000, delayMs);
    this.scheduler.nextCycleAt = new Date(Date.now() + clamped).toISOString();
    this.timer = setTimeout(() => {
      void this.runCycle();
    }, clamped);
  }

  public async runCycle(): Promise<CheckResult[]> {
    if (this.isCycleRunning) return [];
    this.isCycleRunning = true;
    const cycleStart = performance.now();

    try {
      const activeTargets = Array.from(this.targets.values()).filter((t) => t.enabled);
      const results = await Promise.all(activeTargets.map((t) => probeTarget(t, true)));

      for (const result of results) {
        await this.recordResult(result);
      }

      this.persistStateAtomic();
      this.appendHistoryBatch(results);

      const durationMs = Math.round(performance.now() - cycleStart);
      this.scheduler.cycleCount += 1;
      this.scheduler.lastCycleAt = new Date().toISOString();
      this.scheduler.lastCycleDurationMs = durationMs;

      this.emit('snapshot', this.getSnapshot());

      // Interval drift correction: sleep(interval - elapsed)
      const nextDelay = Math.max(1500, this.scheduler.intervalSec * 1000 - durationMs);
      this.scheduleNext(nextDelay);
      return results;
    } finally {
      this.isCycleRunning = false;
    }
  }

  public async probeSingleTarget(targetId: string): Promise<CheckResult | null> {
    const target = this.targets.get(targetId);
    if (!target) return null;
    const result = await probeTarget(target, true);
    await this.recordResult(result);
    this.persistStateAtomic();
    this.appendHistoryBatch([result]);
    this.emit('snapshot', this.getSnapshot());
    return result;
  }

  private async recordResult(result: CheckResult) {
    const target = this.targets.get(result.targetId);
    if (!target) return;

    const list = this.history.get(target.id) ?? [];
    list.push(result);
    if (list.length > MAX_HISTORY_PER_TARGET) {
      list.splice(0, list.length - MAX_HISTORY_PER_TARGET);
    }
    this.history.set(target.id, list);

    this.recentStream.unshift(result);
    if (this.recentStream.length > MAX_GLOBAL_STREAM) {
      this.recentStream.length = MAX_GLOBAL_STREAM;
    }

    const prevState = this.alertStates.get(target.id);
    const transition = transitionAlertState(
      prevState,
      result,
      target.alertThreshold,
      target.cooldownChecks
    );
    this.alertStates.set(target.id, transition.state);

    // Update or create incidents
    const openIncident = this.incidents.find(
      (inc) => inc.targetId === target.id && inc.status !== 'RESOLVED'
    );

    if (transition.shouldAlert) {
      const incident: Incident = {
        id: `inc_${crypto.randomBytes(4).toString('hex')}`,
        targetId: target.id,
        targetName: target.name,
        url: target.url,
        status: 'ACTIVE',
        severity: 'CRITICAL',
        startedAt: transition.state.outageStart ?? result.timestamp,
        resolvedAt: null,
        durationSec: 0,
        rootCause: result.error || 'Endpoint unreachable',
        acknowledgedBy: null,
        postmortemNote: '',
        events: [
          {
            timestamp: transition.state.outageStart ?? result.timestamp,
            type: 'DETECTED',
            message: `Outage detected (${transition.state.consecutiveDown}/${target.alertThreshold} consecutive DOWN)`,
          },
          {
            timestamp: result.timestamp,
            type: 'ALERT_SENT',
            message: `Threshold crossed — alert dispatched (${result.error || 'Connection failed'})`,
          },
        ],
      };
      this.incidents.unshift(incident);
      if (this.incidents.length > 100) this.incidents.length = 100;

      const deliveries = await dispatchAlerts({
        config: this.alertConfig,
        kind: 'OUTAGE',
        result,
        outageStart: incident.startedAt,
      });
      this.alertDeliveries.unshift(...deliveries);
      if (this.alertDeliveries.length > 100) this.alertDeliveries.length = 100;
    } else if (transition.suppressedByCooldown) {
      if (openIncident) {
        openIncident.events.push({
          timestamp: result.timestamp,
          type: 'COOLDOWN_SUPPRESSED',
          message: `Flap suppressed during cooldown (${transition.state.cooldownRemaining} checks remaining)`,
        });
      }
    } else if (result.status === 'WARNING' && openIncident) {
      openIncident.events.push({
        timestamp: result.timestamp,
        type: 'DEGRADED',
        message: `HTTP ${result.statusCode ?? 'N/A'} WARNING observed (${result.error || 'Degraded'}) — outage remains open`,
      });
    } else if (transition.isRecovery) {
      if (openIncident) {
        openIncident.status = 'RESOLVED';
        openIncident.resolvedAt = result.timestamp;
        openIncident.durationSec = Math.max(
          1,
          Math.round((Date.parse(result.timestamp) - Date.parse(openIncident.startedAt)) / 1000)
        );
        openIncident.events.push({
          timestamp: result.timestamp,
          type: 'RECOVERED',
          message: `Recovered with HTTP ${result.statusCode ?? 200} (${result.responseTimeMs ?? 0}ms) — ${target.cooldownChecks}-check cooldown started`,
        });
      }

      const deliveries = await dispatchAlerts({
        config: this.alertConfig,
        kind: 'RECOVERY',
        result,
        outageStart: transition.previousOutageStart,
      });
      this.alertDeliveries.unshift(...deliveries);
      if (this.alertDeliveries.length > 100) this.alertDeliveries.length = 100;
    }

    // Keep open incident durations current
    for (const inc of this.incidents) {
      if (inc.status !== 'RESOLVED') {
        inc.durationSec = Math.max(
          1,
          Math.round((Date.now() - Date.parse(inc.startedAt)) / 1000)
        );
      }
    }
  }

  public addTarget(config: Omit<TargetConfig, 'id' | 'chaosMode'>): TargetConfig {
    const id = `tgt_${crypto.randomBytes(4).toString('hex')}`;
    const full: TargetConfig = {
      ...config,
      id,
      chaosMode: 'none',
    };
    this.targets.set(id, full);
    this.history.set(id, []);
    this.alertStates.set(id, createDefaultAlertState());
    this.persistStateAtomic();
    this.emit('snapshot', this.getSnapshot());
    // Fire an immediate probe for the new target
    void this.probeSingleTarget(id);
    return full;
  }

  public updateTarget(id: string, patch: Partial<TargetConfig>): TargetConfig | null {
    const existing = this.targets.get(id);
    if (!existing) return null;
    const updated: TargetConfig = { ...existing, ...patch, id };
    this.targets.set(id, updated);
    this.persistStateAtomic();
    this.emit('snapshot', this.getSnapshot());
    return updated;
  }

  public deleteTarget(id: string): boolean {
    if (!this.targets.has(id)) return false;
    this.targets.delete(id);
    this.history.delete(id);
    this.alertStates.delete(id);
    this.persistStateAtomic();
    this.emit('snapshot', this.getSnapshot());
    return true;
  }

  public async setChaosMode(id: string, chaosMode: ChaosMode, probeNow = true): Promise<EnrichedTarget | null> {
    const updated = this.updateTarget(id, { chaosMode });
    if (!updated) return null;
    if (probeNow) {
      await this.probeSingleTarget(id);
    }
    return this.getSnapshot().targets.find((t) => t.config.id === id) ?? null;
  }

  public acknowledgeIncident(id: string, actor = 'On-Call Operator'): Incident | null {
    const inc = this.incidents.find((i) => i.id === id);
    if (!inc) return null;
    if (inc.status === 'ACTIVE') {
      inc.status = 'ACKNOWLEDGED';
      inc.acknowledgedBy = actor;
      inc.events.push({
        timestamp: new Date().toISOString(),
        type: 'ACKNOWLEDGED',
        message: `Incident acknowledged by ${actor}`,
      });
      this.emit('snapshot', this.getSnapshot());
    }
    return inc;
  }

  public addIncidentNote(id: string, note: string): Incident | null {
    const inc = this.incidents.find((i) => i.id === id);
    if (!inc) return null;
    inc.postmortemNote = note.trim();
    inc.events.push({
      timestamp: new Date().toISOString(),
      type: 'NOTE',
      message: `Postmortem note updated: "${note.trim().slice(0, 120)}"`,
    });
    this.emit('snapshot', this.getSnapshot());
    return inc;
  }

  public updateScheduler(patch: { running?: boolean; intervalSec?: number }): SchedulerState {
    if (typeof patch.intervalSec === 'number' && Number.isFinite(patch.intervalSec)) {
      this.scheduler.intervalSec = Math.max(5, Math.min(3600, Math.round(patch.intervalSec)));
    }
    if (typeof patch.running === 'boolean') {
      this.scheduler.running = patch.running;
    }
    if (this.scheduler.running) {
      this.scheduleNext(this.scheduler.intervalSec * 1000);
    } else if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
      this.scheduler.nextCycleAt = null;
    }
    this.emit('snapshot', this.getSnapshot());
    return { ...this.scheduler };
  }

  public updateAlertConfig(patch: Partial<AlertChannelConfig>): AlertChannelConfig {
    const smtp = readSmtpEnv();
    this.alertConfig = {
      ...this.alertConfig,
      ...patch,
      smtpConfigured: smtp.configured,
      smtpHost: smtp.host,
      smtpPort: smtp.port,
    };
    this.emit('snapshot', this.getSnapshot());
    return { ...this.alertConfig };
  }

  public async sendTestAlert(): Promise<AlertDelivery[]> {
    const dummyResult: CheckResult = {
      id: `test_${crypto.randomBytes(3).toString('hex')}`,
      v: SCHEMA_VERSION,
      targetId: 'system',
      targetName: 'Status Monitor Alert Test',
      url: 'https://status-monitor.local/test',
      timestamp: new Date().toISOString(),
      status: 'UP',
      statusCode: 200,
      responseTimeMs: 42,
      timing: null,
      ssl: null,
      bodyBytes: null,
      keywordMatched: null,
      error: null,
      attempt: 1,
    };
    const deliveries = await dispatchAlerts({
      config: this.alertConfig,
      kind: 'TEST',
      result: dummyResult,
    });
    this.alertDeliveries.unshift(...deliveries);
    if (this.alertDeliveries.length > 100) this.alertDeliveries.length = 100;
    this.emit('snapshot', this.getSnapshot());
    return deliveries;
  }

  public importTargets(targets: TargetConfig[], replaceAll: boolean, intervalSec?: number) {
    if (replaceAll) {
      this.targets.clear();
      this.history.clear();
      this.alertStates.clear();
    }
    for (const t of targets) {
      this.targets.set(t.id, t);
      if (!this.history.has(t.id)) this.history.set(t.id, []);
      if (!this.alertStates.has(t.id)) this.alertStates.set(t.id, createDefaultAlertState());
    }
    if (intervalSec) {
      this.scheduler.intervalSec = intervalSec;
    }
    this.persistStateAtomic();
    this.emit('snapshot', this.getSnapshot());
    void this.runCycle();
  }

  public getJsonlExport(): string {
    return this.recentStream
      .slice()
      .reverse()
      .map((r) =>
        JSON.stringify({
          v: r.v,
          url: r.url,
          timestamp: r.timestamp,
          status: r.status,
          status_code: r.statusCode,
          response_time_ms: r.responseTimeMs,
          error: r.error,
          attempt: r.attempt,
        })
      )
      .join('\n');
  }

  public getSnapshot(): FleetSnapshot {
    const enriched: EnrichedTarget[] = [];
    let operationalCount = 0;
    let degradedCount = 0;
    let downCount = 0;
    let pausedCount = 0;
    let uptimeSum = 0;
    let p95Sum = 0;
    let p95Count = 0;
    let expiringCerts = 0;
    let totalChecks = 0;

    for (const config of this.targets.values()) {
      const hist = this.history.get(config.id) ?? [];
      const latest = hist.length > 0 ? hist[hist.length - 1] : null;
      const alertState = this.alertStates.get(config.id) ?? createDefaultAlertState();
      const metrics = computeTargetMetrics(
        hist,
        config.latencySlaMs,
        config.slaTargetPct,
        this.scheduler.intervalSec
      );

      totalChecks += metrics.total;
      uptimeSum += metrics.uptimePct;
      if (metrics.percentiles.sampleCount > 0) {
        p95Sum += metrics.percentiles.p95;
        p95Count += 1;
      }
      if (latest?.ssl && latest.ssl.daysRemaining <= 30) {
        expiringCerts += 1;
      }

      if (!config.enabled) {
        pausedCount += 1;
      } else if (!latest || latest.status === 'UP') {
        operationalCount += 1;
      } else if (latest.status === 'WARNING') {
        degradedCount += 1;
      } else {
        downCount += 1;
      }

      enriched.push({
        config,
        latest,
        alertState,
        metrics,
        history: hist.slice(-60),
      });
    }

    // Refresh open incident durations
    const incidents = this.incidents.map((inc) =>
      inc.status !== 'RESOLVED'
        ? {
            ...inc,
            durationSec: Math.max(1, Math.round((Date.now() - Date.parse(inc.startedAt)) / 1000)),
          }
        : inc
    );

    const activeIncidents = incidents.filter((i) => i.status !== 'RESOLVED').length;

    return {
      generatedAt: new Date().toISOString(),
      scheduler: { ...this.scheduler },
      summary: {
        totalTargets: enriched.length,
        operationalCount,
        degradedCount,
        downCount,
        pausedCount,
        fleetUptimePct:
          enriched.length > 0 ? Math.round((uptimeSum / enriched.length) * 100) / 100 : 100,
        meanP95Ms: p95Count > 0 ? Math.round((p95Sum / p95Count) * 10) / 10 : 0,
        activeIncidents,
        expiringCerts,
        totalChecks,
      },
      targets: enriched,
      incidents,
      recentStream: this.recentStream.slice(0, 180),
      alertConfig: { ...this.alertConfig },
      alertDeliveries: this.alertDeliveries.slice(0, 50),
    };
  }
}

export const monitorEngine = new MonitorEngine();
