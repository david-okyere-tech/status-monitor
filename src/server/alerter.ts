import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import type { AlertChannelConfig, AlertDelivery, CheckResult } from '../core/types';

const EMAIL_TIMEOUT_MS = 15_000;

function isSafeWebhookUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function readSmtpEnv(): {
  configured: boolean;
  host: string;
  port: number;
  user: string;
  pass: string;
  tls: boolean;
} {
  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number.parseInt(process.env.SMTP_PORT || '587', 10) || 587;
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '');
  const tls = (process.env.SMTP_TLS || 'true').toLowerCase() !== 'false';
  return {
    configured: Boolean(user && pass),
    host,
    port,
    user,
    pass,
    tls,
  };
}

export async function dispatchAlerts(params: {
  config: AlertChannelConfig;
  kind: 'OUTAGE' | 'RECOVERY' | 'TEST';
  result: CheckResult;
  outageStart?: string | null;
}): Promise<AlertDelivery[]> {
  const { config, kind, result, outageStart } = params;
  const deliveries: AlertDelivery[] = [];
  const now = new Date().toISOString();

  // 1. Email via SMTP (nodemailer)
  if (config.emailEnabled && config.emailRecipient.trim()) {
    const smtp = readSmtpEnv();
    const subject =
      kind === 'RECOVERY'
        ? `[RECOVERED] Status Monitor: ${result.targetName} is back UP`
        : kind === 'TEST'
        ? `[TEST] Status Monitor alert pipeline verification`
        : `[OUTAGE] Status Monitor: ${result.targetName} is DOWN`;

    const textBody =
      kind === 'RECOVERY'
        ? `Target: ${result.targetName}\nURL: ${result.url}\nOutage started: ${outageStart ?? 'Unknown'}\nRecovered at: ${result.timestamp}\nLatency: ${result.responseTimeMs ?? 'N/A'}ms`
        : kind === 'TEST'
        ? `Status Monitor alert test triggered at ${now}.\nConfigured recipient: ${config.emailRecipient}`
        : `Target: ${result.targetName}\nURL: ${result.url}\nDetected at: ${result.timestamp}\nError: ${result.error ?? 'Unknown failure'}\nAttempts: ${result.attempt}`;

    if (!smtp.configured) {
      deliveries.push({
        id: `dlv_${crypto.randomBytes(4).toString('hex')}`,
        timestamp: now,
        channel: 'EMAIL',
        destination: config.emailRecipient.trim(),
        kind,
        targetName: result.targetName,
        url: result.url,
        status: 'SIMULATED_DRY_RUN',
        detail: `SMTP_USER/SMTP_PASS not set — logged dry-run: "${subject}"`,
      });
    } else {
      try {
        const transporter = nodemailer.createTransport({
          host: smtp.host,
          port: smtp.port,
          secure: smtp.port === 465,
          requireTLS: smtp.tls,
          connectionTimeout: EMAIL_TIMEOUT_MS,
          greetingTimeout: EMAIL_TIMEOUT_MS,
          auth: { user: smtp.user, pass: smtp.pass },
        });
        await transporter.sendMail({
          from: smtp.user,
          to: config.emailRecipient.trim(),
          subject,
          text: textBody,
        });
        deliveries.push({
          id: `dlv_${crypto.randomBytes(4).toString('hex')}`,
          timestamp: now,
          channel: 'EMAIL',
          destination: config.emailRecipient.trim(),
          kind,
          targetName: result.targetName,
          url: result.url,
          status: 'DELIVERED',
          detail: `Delivered via ${smtp.host}:${smtp.port} — "${subject}"`,
        });
      } catch (err) {
        deliveries.push({
          id: `dlv_${crypto.randomBytes(4).toString('hex')}`,
          timestamp: now,
          channel: 'EMAIL',
          destination: config.emailRecipient.trim(),
          kind,
          targetName: result.targetName,
          url: result.url,
          status: 'FAILED',
          detail: err instanceof Error ? err.message : 'SMTP delivery failed',
        });
      }
    }
  }

  // 2. Webhook delivery (Slack / Discord / Generic JSON)
  if (config.webhookEnabled && config.webhookUrl.trim()) {
    const dest = config.webhookUrl.trim();
    if (!isSafeWebhookUrl(dest)) {
      deliveries.push({
        id: `dlv_${crypto.randomBytes(4).toString('hex')}`,
        timestamp: now,
        channel: 'WEBHOOK',
        destination: dest,
        kind,
        targetName: result.targetName,
        url: result.url,
        status: 'FAILED',
        detail: 'Blocked unsafe or private network webhook URL.',
      });
    } else {
      const headline =
        kind === 'RECOVERY'
          ? `RECOVERED: ${result.targetName} (${result.url}) is back UP`
          : kind === 'TEST'
          ? `TEST: Status Monitor webhook pipeline connected`
          : `OUTAGE: ${result.targetName} (${result.url}) is DOWN — ${result.error ?? 'Connection failed'}`;

      const payload =
        config.webhookFormat === 'slack'
          ? { text: headline }
          : config.webhookFormat === 'discord'
          ? { content: headline }
          : {
              event: kind,
              target: result.targetName,
              url: result.url,
              status: result.status,
              status_code: result.statusCode,
              response_time_ms: result.responseTimeMs,
              error: result.error,
              outage_start: outageStart ?? null,
              timestamp: result.timestamp,
            };

      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 8000);
        const resp = await fetch(dest, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: ctrl.signal,
        });
        clearTimeout(timer);

        deliveries.push({
          id: `dlv_${crypto.randomBytes(4).toString('hex')}`,
          timestamp: now,
          channel: 'WEBHOOK',
          destination: dest,
          kind,
          targetName: result.targetName,
          url: result.url,
          status: resp.ok ? 'DELIVERED' : 'FAILED',
          detail: `HTTP ${resp.status} (${config.webhookFormat} payload)`,
        });
      } catch (err) {
        deliveries.push({
          id: `dlv_${crypto.randomBytes(4).toString('hex')}`,
          timestamp: now,
          channel: 'WEBHOOK',
          destination: dest,
          kind,
          targetName: result.targetName,
          url: result.url,
          status: 'FAILED',
          detail: err instanceof Error ? err.message : 'Webhook POST failed',
        });
      }
    }
  }

  return deliveries;
}
