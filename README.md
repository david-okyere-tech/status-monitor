# Status Monitor

Real-time uptime observability, multi-protocol HTTP/HTTPS/TLS probing, crash-safe alert state management, latency waterfall analytics, and incident command center built on React, TypeScript, Tailwind CSS, and Express.

## Capabilities

- **Live Concurrent Probing**: Async HTTP/HTTPS probing (`GET`, `HEAD`, `POST`) with configurable expected status codes, retries with exponential backoff and jitter, body keyword assertions, latency SLA thresholds, and interval drift correction.
- **Timing Waterfalls & X.509 TLS Inspection**: Measures DNS lookup, TCP/TLS handshake, TTFB, and transfer times alongside live SSL certificate issuer, protocol, and expiry countdowns.
- **Crash-Safe Alert State Machine**: Preserves `status_monitor.py` v4.1 alert semantics — threshold-gated outage alerts, `WARNING ≠ recovery`, recovery cooldown suppression against flapping, and atomic `.state.json` + append-only `history.jsonl` (schema v4) persistence.
- **Chaos Fault Injection Simulator**: Inject simulated timeouts, HTTP 503 degradations, SLA latency spikes, or expiring TLS certs per monitor to validate alerting and incident pipelines safely.
- **Incident Command & SRE Analytics**: Tracks p50/p95/p99 latency percentiles, Apdex scores, SLA error budgets, MTTR, incident acknowledgements, postmortem notes, and state transition timelines.
- **Alert Dispatch & Config Studio**: Supports server-side SMTP email (`SMTP_*` env vars), Slack/Discord/Generic JSON webhooks, delivery audit logging, and `config.json` import/export.
- **Public Status Page & Live Stream**: Includes a customer-facing status board view, live Server-Sent Events (SSE) probe tail, CSV/JSONL export, and dual Light/Dark themes.

## Running Locally

```bash
npm install
npm run dev
```

The server listens on `http://0.0.0.0:3000`.

### Scripts

- `npm run dev` — Run Express API + live prober + Vite frontend on port 3000
- `npm run build` — Build production frontend bundle
- `npm run lint` — TypeScript strict type-checking (`tsc --noEmit`)
- `npm test` — Run unit tests for the alert state machine, percentile math, SLA budgets, and config parser

## Environment Variables

See `.env.example` for optional outbound SMTP email and default webhook configuration (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_TLS`, `ALERT_RECIPIENT_EMAIL`, `DEFAULT_WEBHOOK_URL`).

## License

[MIT](LICENSE)
