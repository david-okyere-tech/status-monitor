import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import crypto from 'node:crypto';
import {
  SCHEMA_VERSION,
  type CheckResult,
  type SslCertInfo,
  type TargetConfig,
  type TimingBreakdown,
} from '../core/types';
import { computeBackoffMs } from '../core/analytics';

interface CachedCert {
  info: SslCertInfo;
  fetchedAt: number;
}

const sslCache = new Map<string, CachedCert>();
const SSL_CACHE_TTL_MS = 15 * 60 * 1000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatOrgName(raw: string | string[] | undefined): string {
  if (!raw) return 'Unknown Authority';
  return Array.isArray(raw) ? raw.join(', ') : raw;
}

async function inspectSslCert(hostname: string, port: number, verifySsl: boolean): Promise<SslCertInfo | null> {
  const cacheKey = `${hostname}:${port}:${verifySsl}`;
  const cached = sslCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < SSL_CACHE_TTL_MS) {
    return cached.info;
  }

  return new Promise((resolve) => {
    let settled = false;
    const done = (val: SslCertInfo | null) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };

    const socket = tls.connect(
      {
        host: hostname,
        port,
        servername: hostname,
        rejectUnauthorized: verifySsl,
        timeout: 3500,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          const protocol = socket.getProtocol() || 'TLSv1.3';
          if (cert && cert.valid_to) {
            const validToMs = Date.parse(cert.valid_to);
            const daysRemaining = Number.isFinite(validToMs)
              ? Math.floor((validToMs - Date.now()) / (1000 * 60 * 60 * 24))
              : 0;
            const info: SslCertInfo = {
              valid: socket.authorized && daysRemaining > 0,
              issuer: formatOrgName(cert.issuer?.O || cert.issuer?.CN),
              subject: formatOrgName(cert.subject?.CN || hostname),
              protocol,
              validTo: new Date(validToMs).toISOString(),
              daysRemaining,
            };
            sslCache.set(cacheKey, { info, fetchedAt: Date.now() });
            socket.destroy();
            done(info);
            return;
          }
        } catch {
          // ignore parse failure
        }
        socket.destroy();
        done(null);
      }
    );

    socket.setTimeout(3500, () => {
      socket.destroy();
      done(null);
    });

    socket.on('error', () => {
      socket.destroy();
      done(null);
    });
  });
}

interface RawHttpResponse {
  statusCode: number;
  bodyText: string;
  bodyBytes: number;
  timing: TimingBreakdown;
}

async function executeHttpOnce(
  urlStr: string,
  target: TargetConfig,
  redirectDepth = 0
): Promise<RawHttpResponse> {
  if (redirectDepth > 5) {
    throw new Error('Too many redirects');
  }

  const parsed = new URL(urlStr);
  const isHttps = parsed.protocol === 'https:';
  const port = parsed.port ? Number(parsed.port) : isHttps ? 443 : 80;

  const t0 = performance.now();
  let dnsMs = 0;
  try {
    await dns.lookup(parsed.hostname);
    dnsMs = Math.max(1, Math.round((performance.now() - t0) * 10) / 10);
  } catch {
    throw new Error('DNS resolution failed');
  }

  return new Promise((resolve, reject) => {
    const reqStart = performance.now();
    let connectAt = reqStart;
    let firstByteAt = reqStart;
    let settled = false;

    const fail = (err: Error) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    };

    const transport = isHttps ? https : http;
    const req = transport.request(
      {
        hostname: parsed.hostname,
        port,
        path: `${parsed.pathname}${parsed.search}`,
        method: target.method,
        timeout: target.timeoutSec * 1000,
        rejectUnauthorized: target.verifySsl,
        headers: {
          'User-Agent': 'StatusMonitor/5.0 (+https://status-monitor.local)',
          Accept: '*/*',
        },
      },
      (res) => {
        firstByteAt = performance.now();
        const statusCode = res.statusCode ?? 0;

        // Follow 3xx redirects
        if ([301, 302, 303, 307, 308].includes(statusCode) && res.headers.location) {
          res.resume();
          const nextUrl = new URL(res.headers.location, urlStr).toString();
          executeHttpOnce(nextUrl, target, redirectDepth + 1)
            .then((r) => {
              if (!settled) {
                settled = true;
                resolve(r);
              }
            })
            .catch(fail);
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        const MAX_CAPTURE_BYTES = 128 * 1024;

        res.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes <= MAX_CAPTURE_BYTES) {
            chunks.push(chunk);
          }
        });

        res.on('end', () => {
          if (settled) return;
          settled = true;
          const endAt = performance.now();
          const tcpTlsMs = Math.max(1, Math.round((connectAt - reqStart) * 10) / 10);
          const ttfbMs = Math.max(1, Math.round((firstByteAt - connectAt) * 10) / 10);
          const transferMs = Math.max(0.5, Math.round((endAt - firstByteAt) * 10) / 10);
          const totalMs = Math.round((dnsMs + tcpTlsMs + ttfbMs + transferMs) * 10) / 10;

          resolve({
            statusCode,
            bodyText: Buffer.concat(chunks).toString('utf-8'),
            bodyBytes: totalBytes,
            timing: { dnsMs, tcpTlsMs, ttfbMs, transferMs, totalMs },
          });
        });

        res.on('error', (err) => fail(err));
      }
    );

    req.on('socket', (socket) => {
      socket.once('secureConnect', () => {
        connectAt = performance.now();
      });
      socket.once('connect', () => {
        if (!isHttps) {
          connectAt = performance.now();
        }
      });
    });

    req.on('timeout', () => {
      req.destroy();
      fail(new Error('Request timed out'));
    });

    req.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ECONNREFUSED') {
        fail(new Error('Connection refused'));
      } else if (err.code === 'CERT_HAS_EXPIRED' || err.code === 'DEPTH_ZERO_SELF_SIGNED_CERT') {
        fail(new Error(`TLS certificate error (${err.code})`));
      } else {
        fail(new Error(err.message || 'Connection failed'));
      }
    });

    req.end();
  });
}

async function runSimulatedChaosProbe(target: TargetConfig): Promise<CheckResult> {
  await sleep(60 + Math.floor(Math.random() * 80));
  const now = new Date().toISOString();
  const id = `chk_${crypto.randomBytes(5).toString('hex')}`;

  if (target.chaosMode === 'outage_timeout') {
    return {
      id,
      v: SCHEMA_VERSION,
      targetId: target.id,
      targetName: target.name,
      url: target.url,
      timestamp: now,
      status: 'DOWN',
      statusCode: null,
      responseTimeMs: null,
      timing: null,
      ssl: null,
      bodyBytes: null,
      keywordMatched: null,
      error: `Chaos fault injected: Request timed out after ${target.timeoutSec}s`,
      attempt: target.retries + 1,
      simulated: true,
    };
  }

  if (target.chaosMode === 'degraded_503') {
    const dnsMs = 14;
    const tcpTlsMs = 32;
    const ttfbMs = 285;
    const transferMs = 12;
    const totalMs = dnsMs + tcpTlsMs + ttfbMs + transferMs;
    return {
      id,
      v: SCHEMA_VERSION,
      targetId: target.id,
      targetName: target.name,
      url: target.url,
      timestamp: now,
      status: 'WARNING',
      statusCode: 503,
      responseTimeMs: totalMs,
      timing: { dnsMs, tcpTlsMs, ttfbMs, transferMs, totalMs },
      ssl: {
        valid: true,
        issuer: "Let's Encrypt",
        subject: new URL(target.url).hostname,
        protocol: 'TLSv1.3',
        validTo: new Date(Date.now() + 74 * 86400 * 1000).toISOString(),
        daysRemaining: 74,
      },
      bodyBytes: 512,
      keywordMatched: target.keywordMatch ? false : null,
      error: `Chaos fault injected: Expected [${target.expectedStatuses.join(', ')}], got 503 Service Unavailable`,
      attempt: target.retries + 1,
      simulated: true,
    };
  }

  if (target.chaosMode === 'high_latency') {
    const sla = Math.max(target.latencySlaMs, 400);
    const dnsMs = 22;
    const tcpTlsMs = 64;
    const ttfbMs = Math.round(sla * 1.45 + Math.random() * 140);
    const transferMs = 38;
    const totalMs = dnsMs + tcpTlsMs + ttfbMs + transferMs;
    return {
      id,
      v: SCHEMA_VERSION,
      targetId: target.id,
      targetName: target.name,
      url: target.url,
      timestamp: now,
      status: 'WARNING',
      statusCode: target.expectedStatuses[0] ?? 200,
      responseTimeMs: totalMs,
      timing: { dnsMs, tcpTlsMs, ttfbMs, transferMs, totalMs },
      ssl: {
        valid: true,
        issuer: 'DigiCert Inc',
        subject: new URL(target.url).hostname,
        protocol: 'TLSv1.3',
        validTo: new Date(Date.now() + 140 * 86400 * 1000).toISOString(),
        daysRemaining: 140,
      },
      bodyBytes: 4280,
      keywordMatched: target.keywordMatch ? true : null,
      error: `Chaos fault injected: Latency ${totalMs}ms exceeded SLA threshold (${target.latencySlaMs}ms)`,
      attempt: 1,
      simulated: true,
    };
  }

  // ssl_expiring
  const dnsMs = 11;
  const tcpTlsMs = 28;
  const ttfbMs = 92;
  const transferMs = 9;
  const totalMs = dnsMs + tcpTlsMs + ttfbMs + transferMs;
  return {
    id,
    v: SCHEMA_VERSION,
    targetId: target.id,
    targetName: target.name,
    url: target.url,
    timestamp: now,
    status: 'WARNING',
    statusCode: 200,
    responseTimeMs: totalMs,
    timing: { dnsMs, tcpTlsMs, ttfbMs, transferMs, totalMs },
    ssl: {
      valid: true,
      issuer: "Let's Encrypt",
      subject: new URL(target.url).hostname,
      protocol: 'TLSv1.2',
      validTo: new Date(Date.now() + 5 * 86400 * 1000).toISOString(),
      daysRemaining: 5,
    },
    bodyBytes: 3120,
    keywordMatched: target.keywordMatch ? true : null,
    error: 'Chaos fault injected: TLS certificate expires in 5 days',
    attempt: 1,
    simulated: true,
  };
}

export async function probeTarget(target: TargetConfig, fastRetries = false): Promise<CheckResult> {
  if (target.chaosMode !== 'none') {
    return runSimulatedChaosProbe(target);
  }

  const maxAttempts = Math.max(1, target.retries + 1);
  let lastError = 'Connection failed';
  const parsed = new URL(target.url);
  const isHttps = parsed.protocol === 'https:';
  const port = parsed.port ? Number(parsed.port) : isHttps ? 443 : 80;

  let sslInfo: SslCertInfo | null = null;
  if (isHttps) {
    sslInfo = await inspectSslCert(parsed.hostname, port, target.verifySsl);
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const resp = await executeHttpOnce(target.url, target);
      const timestamp = new Date().toISOString();
      const id = `chk_${crypto.randomBytes(5).toString('hex')}`;

      const statusExpected = target.expectedStatuses.includes(resp.statusCode);
      const keywordMatched = target.keywordMatch
        ? resp.bodyText.toLowerCase().includes(target.keywordMatch.toLowerCase())
        : null;

      if (!statusExpected) {
        lastError = `Expected [${target.expectedStatuses.join(', ')}], got ${resp.statusCode}`;
        if (attempt < maxAttempts) {
          const delay = fastRetries ? Math.min(450, 150 * attempt) : Math.min(2500, computeBackoffMs(attempt) / 2);
          await sleep(delay);
          continue;
        }
        return {
          id,
          v: SCHEMA_VERSION,
          targetId: target.id,
          targetName: target.name,
          url: target.url,
          timestamp,
          status: 'WARNING',
          statusCode: resp.statusCode,
          responseTimeMs: resp.timing.totalMs,
          timing: resp.timing,
          ssl: sslInfo,
          bodyBytes: resp.bodyBytes,
          keywordMatched,
          error: lastError,
          attempt,
        };
      }

      if (keywordMatched === false) {
        return {
          id,
          v: SCHEMA_VERSION,
          targetId: target.id,
          targetName: target.name,
          url: target.url,
          timestamp,
          status: 'WARNING',
          statusCode: resp.statusCode,
          responseTimeMs: resp.timing.totalMs,
          timing: resp.timing,
          ssl: sslInfo,
          bodyBytes: resp.bodyBytes,
          keywordMatched: false,
          error: `Keyword "${target.keywordMatch}" not found in response body`,
          attempt,
        };
      }

      if (sslInfo && sslInfo.daysRemaining <= 14) {
        return {
          id,
          v: SCHEMA_VERSION,
          targetId: target.id,
          targetName: target.name,
          url: target.url,
          timestamp,
          status: 'WARNING',
          statusCode: resp.statusCode,
          responseTimeMs: resp.timing.totalMs,
          timing: resp.timing,
          ssl: sslInfo,
          bodyBytes: resp.bodyBytes,
          keywordMatched,
          error: `TLS certificate expires in ${sslInfo.daysRemaining} day(s)`,
          attempt,
        };
      }

      if (resp.timing.totalMs > target.latencySlaMs) {
        return {
          id,
          v: SCHEMA_VERSION,
          targetId: target.id,
          targetName: target.name,
          url: target.url,
          timestamp,
          status: 'WARNING',
          statusCode: resp.statusCode,
          responseTimeMs: resp.timing.totalMs,
          timing: resp.timing,
          ssl: sslInfo,
          bodyBytes: resp.bodyBytes,
          keywordMatched,
          error: `Response time ${resp.timing.totalMs}ms exceeded SLA (${target.latencySlaMs}ms)`,
          attempt,
        };
      }

      return {
        id,
        v: SCHEMA_VERSION,
        targetId: target.id,
        targetName: target.name,
        url: target.url,
        timestamp,
        status: 'UP',
        statusCode: resp.statusCode,
        responseTimeMs: resp.timing.totalMs,
        timing: resp.timing,
        ssl: sslInfo,
        bodyBytes: resp.bodyBytes,
        keywordMatched,
        error: null,
        attempt,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Connection failed';
      if (attempt < maxAttempts) {
        const delay = fastRetries ? Math.min(450, 150 * attempt) : Math.min(2500, computeBackoffMs(attempt) / 2);
        await sleep(delay);
      }
    }
  }

  return {
    id: `chk_${crypto.randomBytes(5).toString('hex')}`,
    v: SCHEMA_VERSION,
    targetId: target.id,
    targetName: target.name,
    url: target.url,
    timestamp: new Date().toISOString(),
    status: 'DOWN',
    statusCode: null,
    responseTimeMs: null,
    timing: null,
    ssl: sslInfo,
    bodyBytes: null,
    keywordMatched: null,
    error: lastError,
    attempt: maxAttempts,
  };
}
