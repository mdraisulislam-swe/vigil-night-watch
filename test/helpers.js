// Shared test helpers: replay a night file and compare graded fields.
import { handleDecide } from '../src/session.js';

export const GRADED = ['decision', 'reason_codes', 'matched_rules', 'actions', 'balance_after', 'facts', 'error'];

export async function send(ev) {
  return handleDecide(typeof ev === 'string' ? ev : JSON.stringify(ev));
}

/** Replays deliveries respecting waves: consecutive "ooo" deliveries of one block go out concurrently. */
export async function replay(deliveries, sender = send) {
  const results = new Array(deliveries.length);
  let i = 0;
  while (i < deliveries.length) {
    const d = deliveries[i];
    if (d.wave === 'ooo') {
      const idx = [];
      while (i < deliveries.length && deliveries[i].wave === 'ooo' && deliveries[i].block === d.block) idx.push(i++);
      await Promise.all(idx.map((k) => sender(deliveries[k].event).then((r) => { results[k] = r; })));
    } else {
      results[i] = await sender(d.event);
      i++;
    }
  }
  return results;
}

/** Returns a list of mismatches between expected {status, body} and actual. */
export function diff(expected, actual) {
  const out = [];
  if (expected.status !== actual.status) out.push(`status ${actual.status} != ${expected.status}`);
  for (const k of GRADED) {
    const e = expected.body?.[k];
    const a = actual.body?.[k];
    if (k === 'balance_after' && (e === undefined || e === null) && (a === undefined || a === null)) continue;
    if (k === 'facts' && e === undefined && (a === undefined || (a && Object.keys(a).length === 0))) continue;
    if (JSON.stringify(sortKeys(e)) !== JSON.stringify(sortKeys(a))) out.push(`${k}: got ${JSON.stringify(a)} want ${JSON.stringify(e)}`);
  }
  return out;
}

const sortKeys = (v) => (v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
