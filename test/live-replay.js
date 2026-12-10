// Replay a night file against a deployed base URL and diff graded fields; also reports latency.
// Usage: node test/live-replay.js https://your-app.example.com [nights/night0.json] [parallelNights]
import { readFileSync } from 'node:fs';
import { replay, diff } from './helpers.js';

const base = process.argv[2];
const file = process.argv[3] || 'nights/night0.json';
const copies = Number(process.argv[4] || 1);
if (!base) { console.error('usage: node test/live-replay.js <baseUrl> [night.json] [parallelNights]'); process.exit(2); }

const night = JSON.parse(readFileSync(file, 'utf8'));
const lat = [];
async function post(ev) {
  const t0 = performance.now();
  const r = await fetch(`${base}/decide`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ev) });
  lat.push(performance.now() - t0);
  let body; try { body = await r.json(); } catch { body = null; }
  return { status: r.status, body };
}

const h = await fetch(`${base}/health`);
console.log(`/health -> ${h.status} ${await h.text()}`);
let failures = 0;
await Promise.all(Array.from({ length: copies }, async (_, c) => {
  const suffix = `-${Date.now()}-${c}`;
  const deliveries = night.deliveries.map((d) => ({ ...d, event: { ...d.event, session_id: d.event.session_id + suffix } }));
  const got = await replay(deliveries, post);
  deliveries.forEach((d, i) => {
    const m = diff({ status: d.status, body: d.body }, got[i]);
    if (m.length) { failures++; console.log(`night ${c} seq ${d.event.seq}: ${m.join('; ')}`); }
  });
}));
lat.sort((a, b) => a - b);
console.log(`checked ${night.deliveries.length * copies} deliveries, ${failures} mismatching; p50=${lat[Math.floor(lat.length / 2)].toFixed(0)}ms p99=${lat[Math.floor(lat.length * 0.99)].toFixed(0)}ms`);
process.exit(failures ? 1 : 0);
