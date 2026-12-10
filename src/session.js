// Per-session sequencer, idempotency and event processing (Problem Statement §6, §8.4).
import { validateEvent, isMoney } from './validate.js';
import { parseTs } from './time.js';
import { initLedger, processMoney, applyVerdict } from './ledger.js';
import { compileRuleset } from './compile.js';

export const sessions = new Map();

const ACK = () => ({ decision: 'ACK', reason_codes: ['NONE'], matched_rules: [], actions: [] });
const err = (status, code) => ({ status, body: { error: code } });

/** Canonical payload for duplicate comparison: sorted keys, received_at excluded (network metadata). */
export function canonical(ev) {
  const sort = (v) => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === 'object') {
      const o = {};
      for (const k of Object.keys(v).sort()) o[k] = sort(v[k]);
      return o;
    }
    return v;
  };
  const { received_at, ...rest } = ev;
  return JSON.stringify(sort(rest));
}

function newSession(ev) {
  const s = {
    id: ev.session_id,
    accounts: new Set(ev.config.accounts.map((a) => a.account_id)),
    gapMs: ev.config.gap_timeout_ms,
    nextSeq: 1,
    pending: new Map(),     // seq -> { canon, ev, promise, resolve }
    responses: new Map(),   // seq -> { canon, status, body }
    givenUp: new Set(),
    timer: null,
    draining: false,
    history: [],            // [{ seq, ms, ev }] valid, non-duplicate, processed events in seq order
    eventsBySeq: new Map(),
    ruleset: { default: { decision: 'APPROVE', reason: 'NONE' }, rules: [] },
  };
  initLedger(s, ev.config);
  return s;
}

async function applyRules(s, rules) {
  try {
    s.ruleset = await compileRuleset(rules);
    return { status: 200, body: ACK() };
  } catch (e) {
    console.warn(`[compile] session=${s.id} failed: ${e.message}`);
    return { status: 422, body: { error: 'COMPILATION_FAILED' } };
  }
}

async function processEvent(s, ev) {
  const t = parseTs(ev.ts);
  let out;
  if (ev.type === 'SESSION_START') {
    // A failed SESSION_START leaves the night with no rules: every event gets the default.
    s.ruleset = { default: ev.config.rules.default || { decision: 'APPROVE', reason: 'NONE' }, rules: [] };
    out = await applyRules(s, ev.config.rules);
  } else if (ev.type === 'RULES_UPDATE') {
    out = await applyRules(s, ev.rules);   // on failure the previous ruleset stays in force
  } else if (isMoney(ev.type)) {
    out = { status: 200, body: processMoney(s, ev, t) };
  } else {
    if (ev.type === 'ANALYST_VERDICT') applyVerdict(s, ev);
    out = { status: 200, body: ACK() };
  }
  s.history.push({ seq: ev.seq, ms: t, ev });
  s.eventsBySeq.set(ev.seq, ev);
  return out;
}

function armGapTimer(s) {
  if (s.timer || s.pending.size === 0 || s.pending.has(s.nextSeq)) return;
  s.timer = setTimeout(() => {
    s.timer = null;
    if (s.pending.has(s.nextSeq)) return drain(s);
    s.givenUp.add(s.nextSeq);   // give up the missing slot; a late copy gets STALE_SEQ
    s.nextSeq++;
    drain(s);
  }, s.gapMs);
}

async function drain(s) {
  if (s.draining) return;
  s.draining = true;
  try {
    while (s.pending.has(s.nextSeq)) {
      if (s.timer) { clearTimeout(s.timer); s.timer = null; }
      const p = s.pending.get(s.nextSeq);
      let res;
      try { res = await processEvent(s, p.ev); }
      catch (e) { console.error(`[process] session=${s.id} seq=${p.ev.seq}: ${e.message}`); res = { status: 500, body: { error: 'INTERNAL' } }; }
      s.responses.set(p.ev.seq, { canon: p.canon, ...res });
      s.pending.delete(p.ev.seq);
      s.nextSeq++;
      p.resolve(res);
    }
  } finally {
    s.draining = false;
  }
  armGapTimer(s);
}

/** Entry point for POST /decide with the raw request body. Returns { status, body }. */
export async function handleDecide(raw) {
  let ev;
  try { ev = JSON.parse(raw); } catch { return err(400, 'MALFORMED_JSON'); }
  if (ev === null || typeof ev !== 'object' || Array.isArray(ev)) return err(400, 'MALFORMED_JSON');

  const code = validateEvent(ev);
  if (code) return err(400, code);

  let s = sessions.get(ev.session_id);
  if (!s) {
    if (ev.type !== 'SESSION_START') return err(400, 'UNKNOWN_SESSION');
    s = newSession(ev);
    sessions.set(ev.session_id, s);
  }
  if (isMoney(ev.type)) {
    if (!s.accounts.has(ev.account_id)) return err(400, 'UNKNOWN_ACCOUNT');
    if (ev.type === 'TRANSFER' && ev.rail === 'INTERNAL' && !s.accounts.has(ev.counterparty.account_id)) {
      return err(400, 'UNKNOWN_ACCOUNT');
    }
  }

  const canon = canonical(ev);
  const done = s.responses.get(ev.seq);
  if (done) return done.canon === canon ? { status: done.status, body: done.body } : err(409, 'PAYLOAD_MISMATCH');
  const inflight = s.pending.get(ev.seq);
  if (inflight) return inflight.canon === canon ? inflight.promise : err(409, 'PAYLOAD_MISMATCH');
  if (ev.seq < s.nextSeq || s.givenUp.has(ev.seq)) return err(409, 'STALE_SEQ');

  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  s.pending.set(ev.seq, { canon, ev, promise, resolve });
  drain(s);
  return promise;
}

export function resetSessions() {
  for (const s of sessions.values()) if (s.timer) clearTimeout(s.timer);
  sessions.clear();
}
