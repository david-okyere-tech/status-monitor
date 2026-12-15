import {
  MAX_DOWNTIME_PERIODS,
  type CheckResult,
  type DowntimePeriod,
  type LatencyPercentiles,
  type LegacyMonitorConfig,
  type TargetConfig,
  type TargetMetrics,
} from './types';

export function computePercentiles(samples: number[]): LatencyPercentiles {
  const valid = samples.filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
  if (valid.length === 0) {
    return { min: 0, avg: 0, p50: 0, p95: 0, p99: 0, max: 0, sampleCount: 0 };
  }

  const pick = (p: number): number => {
    const idx = Math.min(valid.length - 1, Math.max(0, Math.ceil((p / 100) * valid.length) - 1));
    return Math.round(valid[idx] * 10) / 10;
  };

  const sum = valid.reduce((acc, v) => acc + v, 0);
  return {
    min: Math.round(valid[0] * 10) / 10,
    avg: Math.round((sum / valid.length) * 10) / 10,
    p50: pick(50),
    p95: pick(95),
    p99: pick(99),
    max: Math.round(valid[valid.length - 1] * 10) / 10,
    sampleCount: valid.length,
  };
}

export function computeTargetMetrics(
  history: CheckResult[],
  latencySlaMs = 800,
  slaTargetPct = 99.9,
  intervalSec = 30
): TargetMetrics {
  const total = history.length;
  let up = 0;
  let warning = 0;
  let down = 0;
  let satisfied = 0;
  let tolerating = 0;
  const latencies: number[] = [];

  const downtimePeriods: DowntimePeriod[] = [];
  let inDowntime = false;
  let downtimeStart: string | null = null;

  for (const r of history) {
    if (r.status === 'UP') {
      up += 1;
      if (r.responseTimeMs !== null) {
        if (r.responseTimeMs <= latencySlaMs) {
          satisfied += 1;
        } else if (r.responseTimeMs <= latencySlaMs * 4) {
          tolerating += 1;
        }
      } else {
        satisfied += 1;
      }
    } else if (r.status === 'WARNING') {
      warning += 1;
      tolerating += 0.5;
    } else {
      down += 1;
    }

    if (r.responseTimeMs !== null && Number.isFinite(r.responseTimeMs)) {
      latencies.push(r.responseTimeMs);
    }

    if (r.status === 'DOWN' && !inDowntime) {
      inDowntime = true;
      downtimeStart = r.timestamp;
    } else if (r.status !== 'DOWN' && inDowntime && downtimeStart) {
      inDowntime = false;
      const durationSec = Math.max(
        intervalSec,
        Math.round((Date.parse(r.timestamp) - Date.parse(downtimeStart)) / 1000) || intervalSec
      );
      downtimePeriods.push({ start: downtimeStart, end: r.timestamp, durationSec });
      downtimeStart = null;
      if (downtimePeriods.length > MAX_DOWNTIME_PERIODS) {
        downtimePeriods.shift();
      }
    }
  }

  if (inDowntime && downtimeStart && history.length > 0) {
    const lastTs = history[history.length - 1].timestamp;
    const durationSec = Math.max(
      intervalSec,
      Math.round((Date.parse(lastTs) - Date.parse(downtimeStart)) / 1000) || intervalSec
    );
    downtimePeriods.push({ start: downtimeStart, end: null, durationSec });
    if (downtimePeriods.length > MAX_DOWNTIME_PERIODS) {
      downtimePeriods.shift();
    }
  }

  // Matches status_monitor.py: uptime = (up + warning) / total * 100
  const uptimePct = total > 0 ? Math.round(((up + warning) / total) * 10000) / 100 : 100;
  const strictUptimePct = total > 0 ? Math.round((up / total) * 10000) / 100 : 100;
  const apdex = total > 0 ? Math.round(((satisfied + tolerating * 0.5) / total) * 100) / 100 : 1;

  // Monthly 30-day error budget (43,200 minutes)
  const monthlyMinutes = 30 * 24 * 60;
  const allowedDowntimeFrac = Math.max(0.0001, (100 - slaTargetPct) / 100);
  const errorBudgetTotalMin = Math.round(monthlyMinutes * allowedDowntimeFrac * 10) / 10;
  const observedDownFrac = total > 0 ? down / total : 0;
  // Scale observed outage window to real minutes spent down (each down check ≈ intervalSec)
  const observedDownMin = Math.round(((down * intervalSec) / 60) * 10) / 10;
  const errorBudgetUsedMin = Math.min(errorBudgetTotalMin, observedDownMin);
  const errorBudgetRemainingPct =
    errorBudgetTotalMin > 0
      ? Math.max(0, Math.round(((errorBudgetTotalMin - observedDownMin) / errorBudgetTotalMin) * 1000) / 10)
      : observedDownFrac > 0
      ? 0
      : 100;

  const resolvedDowntimes = downtimePeriods.filter((d) => d.end !== null);
  const mttrSec =
    resolvedDowntimes.length > 0
      ? Math.round(resolvedDowntimes.reduce((acc, d) => acc + d.durationSec, 0) / resolvedDowntimes.length)
      : 0;

  return {
    total,
    up,
    warning,
    down,
    uptimePct,
    strictUptimePct,
    apdex,
    errorBudgetRemainingPct,
    errorBudgetUsedMin,
    errorBudgetTotalMin,
    mttrSec,
    percentiles: computePercentiles(latencies),
    downtimePeriods,
  };
}

export function validateUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return 'URL is required.';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'URL must start with http:// or https://.';
    }
    return null;
  } catch {
    return 'Enter a valid HTTP or HTTPS URL (for example, https://example.com).';
  }
}

export function parseStatusCodes(input: string | number[]): number[] {
  if (Array.isArray(input)) {
    const valid = input.filter((n) => Number.isInteger(n) && n >= 100 && n <= 599);
    return valid.length > 0 ? valid : [200];
  }
  const parts = input
    .split(/[,\s]+/)
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isInteger(n) && n >= 100 && n <= 599);
  return parts.length > 0 ? Array.from(new Set(parts)) : [200];
}

export function deriveTargetName(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
    return `${host}${path}`.slice(0, 42);
  } catch {
    return url.slice(0, 42);
  }
}

export function parseLegacyMonitorConfig(raw: unknown): {
  intervalSec?: number;
  targets: TargetConfig[];
  errors: string[];
} {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return { targets: [], errors: ['Config must be a JSON object with a "targets" array.'] };
  }

  const obj = raw as LegacyMonitorConfig;
  if (!Array.isArray(obj.targets) || obj.targets.length === 0) {
    return { targets: [], errors: ['Config must contain at least one entry in "targets".'] };
  }

  const g = obj.global ?? {};
  const targets: TargetConfig[] = [];

  obj.targets.forEach((t, idx) => {
    if (!t || typeof t !== 'object' || typeof t.url !== 'string') {
      errors.push(`Target #${idx + 1} is missing a valid "url" string.`);
      return;
    }
    const urlErr = validateUrl(t.url);
    if (urlErr) {
      errors.push(`Target #${idx + 1} (${t.url}): ${urlErr}`);
      return;
    }

    const timeoutSec = Number(t.timeout ?? g.timeout ?? 10);
    const retries = Number(t.retries ?? g.retries ?? 2);
    const alertThreshold = Number(t.alert_threshold ?? g.alert_threshold ?? 1);
    const cooldownChecks = Number(t.cooldown_checks ?? g.cooldown_checks ?? 3);
    const latencySlaMs = Number(t.latency_sla_ms ?? g.latency_sla_ms ?? 800);
    const slaTargetPct = Number(t.sla_target_pct ?? 99.9);

    if (timeoutSec <= 0) errors.push(`Target #${idx + 1}: timeout must be > 0.`);
    if (retries < 0) errors.push(`Target #${idx + 1}: retries must be >= 0.`);
    if (alertThreshold < 1) errors.push(`Target #${idx + 1}: alert_threshold must be >= 1.`);

    targets.push({
      id: `tgt_${Date.now().toString(36)}_${idx}`,
      name: (t.name && t.name.trim()) || deriveTargetName(t.url),
      url: t.url.trim(),
      group: (t.group && t.group.trim()) || 'Core Services',
      method: t.method === 'HEAD' || t.method === 'POST' ? t.method : 'GET',
      expectedStatuses: parseStatusCodes(t.expected_statuses ?? g.expected_statuses ?? [200]),
      timeoutSec: Math.max(1, Math.min(60, timeoutSec)),
      retries: Math.max(0, Math.min(5, retries)),
      verifySsl: t.verify_ssl ?? g.verify_ssl ?? true,
      alertThreshold: Math.max(1, Math.min(10, alertThreshold)),
      cooldownChecks: Math.max(0, Math.min(20, cooldownChecks)),
      latencySlaMs: Math.max(50, Math.min(15000, latencySlaMs)),
      slaTargetPct: Math.max(90, Math.min(99.999, slaTargetPct)),
      keywordMatch: t.keyword_match?.trim() || undefined,
      enabled: true,
      chaosMode: 'none',
    });
  });

  return {
    intervalSec: g.interval && g.interval >= 5 ? Math.min(3600, Math.round(g.interval)) : undefined,
    targets,
    errors,
  };
}

export function exportLegacyMonitorConfig(targets: TargetConfig[], intervalSec: number): LegacyMonitorConfig {
  return {
    global: {
      expected_statuses: [200],
      timeout: 10,
      retries: 2,
      verify_ssl: true,
      alert_threshold: 1,
      cooldown_checks: 3,
      latency_sla_ms: 800,
      interval: intervalSec,
    },
    targets: targets.map((t) => ({
      name: t.name,
      url: t.url,
      group: t.group,
      method: t.method,
      expected_statuses: t.expectedStatuses,
      timeout: t.timeoutSec,
      retries: t.retries,
      verify_ssl: t.verifySsl,
      alert_threshold: t.alertThreshold,
      cooldown_checks: t.cooldownChecks,
      latency_sla_ms: t.latencySlaMs,
      sla_target_pct: t.slaTargetPct,
      ...(t.keywordMatch ? { keyword_match: t.keywordMatch } : {}),
    })),
  };
}

export function computeBackoffMs(attempt: number, randomUnit = Math.random()): number {
  const sec = Math.min(30, Math.pow(2, attempt) + randomUnit);
  return Math.round(sec * 1000);
}
