import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBackoffMs,
  computePercentiles,
  computeTargetMetrics,
  parseLegacyMonitorConfig,
  parseStatusCodes,
  validateUrl,
} from './analytics';
import type { CheckResult } from './types';

function makeCheck(
  overrides: Partial<CheckResult> & { status: CheckResult['status']; timestamp: string }
): CheckResult {
  return {
    id: 'chk_1',
    v: 4,
    targetId: 't1',
    targetName: 'Example',
    url: 'https://example.com',
    statusCode: overrides.status === 'UP' ? 200 : overrides.status === 'WARNING' ? 503 : null,
    responseTimeMs: overrides.status === 'DOWN' ? null : 120,
    timing: null,
    ssl: null,
    bodyBytes: 1024,
    keywordMatched: null,
    error: overrides.status === 'DOWN' ? 'Connection failed' : null,
    attempt: 1,
    ...overrides,
  };
}

test('computePercentiles accurately computes min, avg, p50, p95, p99, max', () => {
  const samples = Array.from({ length: 100 }, (_, i) => i + 1);
  const res = computePercentiles(samples);
  assert.equal(res.min, 1);
  assert.equal(res.max, 100);
  assert.equal(res.avg, 50.5);
  assert.equal(res.p50, 50);
  assert.equal(res.p95, 95);
  assert.equal(res.p99, 99);
  assert.equal(res.sampleCount, 100);
});

test('computeTargetMetrics computes uptime, strict uptime, downtime periods, and error budget', () => {
  const checks: CheckResult[] = [
    makeCheck({ status: 'UP', timestamp: '2026-12-14T10:00:00Z', responseTimeMs: 100 }),
    makeCheck({ status: 'WARNING', timestamp: '2026-12-14T10:01:00Z', responseTimeMs: 450 }),
    makeCheck({ status: 'DOWN', timestamp: '2026-12-14T10:02:00Z', responseTimeMs: null }),
    makeCheck({ status: 'UP', timestamp: '2026-12-14T10:03:00Z', responseTimeMs: 110 }),
  ];

  const metrics = computeTargetMetrics(checks, 800, 99.9, 60);
  assert.equal(metrics.total, 4);
  assert.equal(metrics.up, 2);
  assert.equal(metrics.warning, 1);
  assert.equal(metrics.down, 1);
  assert.equal(metrics.uptimePct, 75); // (2 + 1) / 4 * 100
  assert.equal(metrics.strictUptimePct, 50); // 2 / 4 * 100
  assert.equal(metrics.downtimePeriods.length, 1);
  assert.equal(metrics.downtimePeriods[0].durationSec, 60);
  assert.equal(metrics.mttrSec, 60);
  assert.equal(metrics.errorBudgetTotalMin, 43.2);
  assert.ok(metrics.errorBudgetRemainingPct < 100 && metrics.errorBudgetRemainingPct > 95);
});

test('parseLegacyMonitorConfig merges global defaults with per-target overrides', () => {
  const parsed = parseLegacyMonitorConfig({
    global: {
      expected_statuses: [200, 204],
      timeout: 12,
      retries: 3,
      verify_ssl: true,
      alert_threshold: 2,
      interval: 45,
    },
    targets: [
      { url: 'https://example.com' },
      { url: 'https://internal.local/health', verify_ssl: false, alert_threshold: 4, name: 'Internal Health' },
    ],
  });

  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.intervalSec, 45);
  assert.equal(parsed.targets.length, 2);
  assert.deepEqual(parsed.targets[0].expectedStatuses, [200, 204]);
  assert.equal(parsed.targets[0].timeoutSec, 12);
  assert.equal(parsed.targets[0].alertThreshold, 2);
  assert.equal(parsed.targets[1].name, 'Internal Health');
  assert.equal(parsed.targets[1].verifySsl, false);
  assert.equal(parsed.targets[1].alertThreshold, 4);
});

test('URL validation, status code parsing, and backoff bounds work cleanly', () => {
  assert.equal(validateUrl('https://status.example.com'), null);
  assert.notEqual(validateUrl('ftp://example.com'), null);
  assert.notEqual(validateUrl(''), null);
  assert.deepEqual(parseStatusCodes('200, 201 204'), [200, 201, 204]);
  assert.equal(computeBackoffMs(1, 0.5), 2500);
  assert.equal(computeBackoffMs(10, 0.9), 30000);
});
