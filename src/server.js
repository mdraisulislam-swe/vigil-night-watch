// HTTP layer: GET /health and POST /decide (Problem Statement §5).
import express from 'express';
import { pathToFileURL } from 'node:url';
import { handleDecide } from './session.js';

export const app = express();
app.disable('x-powered-by');

app.get('/health', (req, res) => res.status(200).json({ status: 'ok' }));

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
