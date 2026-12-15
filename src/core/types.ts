export const SCHEMA_VERSION = 4;
export const MAX_DOWNTIME_PERIODS = 100;
export const MAX_HISTORY_PER_TARGET = 120;
export const MAX_GLOBAL_STREAM = 500;

export type ProbeStatus = 'UP' | 'WARNING' | 'DOWN';
export type HttpMethod = 'GET' | 'HEAD' | 'POST';
export type ChaosMode = 'none' | 'outage_timeout' | 'degraded_503' | 'high_latency' | 'ssl_expiring';

export interface TargetConfig {
  id: string;
  name: string;
  url: string;
  group: string;
  method: HttpMethod;
  expectedStatuses: number[];
  timeoutSec: number;
  retries: number;
  verifySsl: boolean;
  alertThreshold: number;
  cooldownChecks: number;
  latencySlaMs: number;
  slaTargetPct: number;
  keywordMatch?: string;
  enabled: boolean;
  chaosMode: ChaosMode;
}

export interface TimingBreakdown {
  dnsMs: number;
  tcpTlsMs: number;
  ttfbMs: number;
  transferMs: number;
  totalMs: number;
}

export interface SslCertInfo {
  valid: boolean;
  issuer: string;
  subject: string;
  protocol: string;
  validTo: string;
  daysRemaining: number;
}

export interface CheckResult {
  id: string;
  v: number;
  targetId: string;
  targetName: string;
  url: string;
  timestamp: string;
  status: ProbeStatus;
  statusCode: number | null;
  responseTimeMs: number | null;
  timing: TimingBreakdown | null;
  ssl: SslCertInfo | null;
  bodyBytes: number | null;
  keywordMatched: boolean | null;
  error: string | null;
  attempt: number;
  simulated?: boolean;
}

export interface TargetAlertState {
  consecutiveDown: number;
  alertFired: boolean;
  outageStart: string | null;
  cooldownRemaining: number;
  lastTransition: string | null;
  lastStatus: ProbeStatus | null;
}

export interface DowntimePeriod {
  start: string;
  end: string | null;
  durationSec: number;
}

export interface LatencyPercentiles {
  min: number;
  avg: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  sampleCount: number;
}

export interface TargetMetrics {
  total: number;
  up: number;
  warning: number;
  down: number;
  uptimePct: number;
  strictUptimePct: number;
  apdex: number;
  errorBudgetRemainingPct: number;
  errorBudgetUsedMin: number;
  errorBudgetTotalMin: number;
  mttrSec: number;
  percentiles: LatencyPercentiles;
  downtimePeriods: DowntimePeriod[];
}

export interface IncidentEvent {
  timestamp: string;
  type: 'DETECTED' | 'ALERT_SENT' | 'DEGRADED' | 'ACKNOWLEDGED' | 'NOTE' | 'RECOVERED' | 'COOLDOWN_SUPPRESSED';
  message: string;
}

export interface Incident {
  id: string;
  targetId: string;
  targetName: string;
  url: string;
  status: 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED';
  severity: 'CRITICAL' | 'WARNING';
  startedAt: string;
  resolvedAt: string | null;
  durationSec: number;
  rootCause: string;
  acknowledgedBy: string | null;
  postmortemNote: string;
  events: IncidentEvent[];
}

export interface AlertChannelConfig {
  emailEnabled: boolean;
  emailRecipient: string;
  smtpConfigured: boolean;
  smtpHost: string;
  smtpPort: number;
  webhookEnabled: boolean;
  webhookUrl: string;
  webhookFormat: 'generic' | 'slack' | 'discord';
}

export interface AlertDelivery {
  id: string;
  timestamp: string;
  channel: 'EMAIL' | 'WEBHOOK';
  destination: string;
  kind: 'OUTAGE' | 'RECOVERY' | 'TEST';
  targetName: string;
  url: string;
  status: 'DELIVERED' | 'SIMULATED_DRY_RUN' | 'FAILED';
  detail: string;
}

export interface SchedulerState {
  running: boolean;
  intervalSec: number;
  cycleCount: number;
  lastCycleAt: string | null;
  nextCycleAt: string | null;
  lastCycleDurationMs: number;
}

export interface EnrichedTarget {
  config: TargetConfig;
  latest: CheckResult | null;
  alertState: TargetAlertState;
  metrics: TargetMetrics;
  history: CheckResult[];
}

export interface FleetSummary {
  totalTargets: number;
  operationalCount: number;
  degradedCount: number;
  downCount: number;
  pausedCount: number;
  fleetUptimePct: number;
  meanP95Ms: number;
  activeIncidents: number;
  expiringCerts: number;
  totalChecks: number;
}

export interface FleetSnapshot {
  generatedAt: string;
  scheduler: SchedulerState;
  summary: FleetSummary;
  targets: EnrichedTarget[];
  incidents: Incident[];
  recentStream: CheckResult[];
  alertConfig: AlertChannelConfig;
  alertDeliveries: AlertDelivery[];
}

export interface LegacyMonitorConfig {
  global?: {
    expected_statuses?: number[];
    timeout?: number;
    retries?: number;
    verify_ssl?: boolean;
    alert_threshold?: number;
    cooldown_checks?: number;
    latency_sla_ms?: number;
    interval?: number;
  };
  targets: Array<{
    name?: string;
    url: string;
    group?: string;
    method?: HttpMethod;
    expected_statuses?: number[];
    timeout?: number;
    retries?: number;
    verify_ssl?: boolean;
    alert_threshold?: number;
    cooldown_checks?: number;
    latency_sla_ms?: number;
    sla_target_pct?: number;
    keyword_match?: string;
  }>;
}
