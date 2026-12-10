// HTTP layer: GET /health and POST /decide (Problem Statement §5).
import express from 'express';
import { pathToFileURL } from 'node:url';
import { handleDecide } from './session.js';

export const app = express();
app.disable('x-powered-by');

app.get('/health', (req, res) => res.status(200).json({ status: 'ok' }));

// Human-readable status page. Not part of the graded API; no configuration or state is shown.
const ROOT_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>VIGIL — Night Watch decision API</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:640px;margin:48px auto;padding:0 20px;color:#1a1a1a}
h1{margin:0}p.t{color:#555;margin-top:4px}.ok{display:inline-block;padding:2px 10px;border-radius:12px;background:#e6f4ea;color:#137333;font-weight:600}
code{background:#f3f3f3;padding:1px 5px;border-radius:4px}li{margin:6px 0}</style></head><body>
<h1>VIGIL</h1><p class="t">Spoken rules. Exact decisions.</p>
<p>Status: <span class="ok">online</span></p>
<p>VIGIL is an API-only banking fraud decision engine built for BYTE CITY AI Hackathon (RUET CSE Fest 2K27), Mission 01: Night Watch.
It turns the bank's English fraud rules into exact rules and decides each payment in real time, keeping balances, holds and freezes per night.</p>
<h2>Endpoints</h2><ul>
<li><code>GET /health</code> returns <code>{"status":"ok"}</code></li>
<li><code>POST /decide</code> takes one banking event as JSON and returns the decision</li></ul>
<p>There is no web interface; this page only describes the API.</p></body></html>`;
app.get('/', (req, res) => res.status(200).type('html').send(ROOT_PAGE));


// Read the raw body whatever the content-type, so malformed JSON always maps to MALFORMED_JSON.
app.post('/decide', express.text({ type: () => true, limit: '5mb' }), async (req, res) => {
  try {
    const raw = typeof req.body === 'string' ? req.body : '';
    const { status, body } = await handleDecide(raw);
    res.status(status).json(body);
  } catch (e) {
    console.error(`[decide] unexpected: ${e?.message}`);
    res.status(500).json({ error: 'INTERNAL' });
  }
});

// Body-parser failures (bad encoding, too large) -> MALFORMED_JSON; no stack traces leak.
app.use((err, req, res, _next) => {
  if (req.path === '/decide') return res.status(400).json({ error: 'MALFORMED_JSON' });
  res.status(500).json({ error: 'INTERNAL' });
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`VIGIL listening on ${port} (LLM compiler: ${process.env.LLM_API_KEY ? 'on' : 'off, deterministic parser'})`));
}
