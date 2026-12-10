// Deterministic rule evaluator (Rule Language §1.2–1.4). No AI here.
import { getFact } from './features.js';
import { isReportedFact } from './keywords.js';

const jsonType = (v) => (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' ? typeof v : 'other');
const sameType = (a, b) => jsonType(a) !== 'other' && jsonType(a) === jsonType(b);
const norm = (s) => s.normalize('NFC').toLowerCase();

/** One leaf comparison. `f` is the fact value, `undefined` when missing. */
export function compareLeaf(op, f, v) {
  if (op === 'is_missing') return f === undefined || f === null;
  if (f === undefined || f === null) return false;
  switch (op) {
    case 'eq': return sameType(f, v) && f === v;
    case 'neq': return sameType(f, v) && f !== v;
    case 'gt': return typeof f === 'number' && typeof v === 'number' && f > v;
    case 'gte': return typeof f === 'number' && typeof v === 'number' && f >= v;
    case 'lt': return typeof f === 'number' && typeof v === 'number' && f < v;
    case 'lte': return typeof f === 'number' && typeof v === 'number' && f <= v;
    case 'in':
      if (!Array.isArray(v) || jsonType(f) === 'other') return false;
      return v.some((x) => sameType(f, x) && x === f);
    case 'not_in':
      if (!Array.isArray(v) || jsonType(f) === 'other') return false;
      return !v.some((x) => sameType(f, x) && x === f);
    case 'contains_any': {
      if (typeof f !== 'string' || !Array.isArray(v)) return false;
      const nf = norm(f);
      return v.some((x) => typeof x === 'string' && nf.includes(norm(x)));
    }
    default: return false;
  }
}

export function evalCond(c, read) {
  if (!c || typeof c !== 'object') return false;
  if (Array.isArray(c.all)) return c.all.every((x) => evalCond(x, read));
  if (Array.isArray(c.any)) return c.any.some((x) => evalCond(x, read));
  if ('not' in c) return !evalCond(c.not, read);
  if (typeof c.fact === 'string') return compareLeaf(c.op, read(c.fact), c.value);
  return false;
}

export function collectFacts(c, out = new Set()) {
  if (!c || typeof c !== 'object') return out;
  if (Array.isArray(c.all)) c.all.forEach((x) => collectFacts(x, out));
  else if (Array.isArray(c.any)) c.any.forEach((x) => collectFacts(x, out));
  else if ('not' in c) collectFacts(c.not, out);
  else if (typeof c.fact === 'string') out.add(c.fact);
  return out;
}

/** Order: priority ascending, ties by id in ascending codepoint order. Disabled rules are dropped. */
export function orderRules(rules) {
  const cp = (a, b) => { const A = [...a], B = [...b];
    for (let i = 0; i < Math.min(A.length, B.length); i++) { const d = A[i].codePointAt(0) - B[i].codePointAt(0); if (d) return d; }
    return A.length - B.length; };
  return rules.filter((r) => r.enabled !== false).sort((a, b) => (a.priority - b.priority) || cp(a.id, b.id));
}

const SEVERITY = { APPROVE: 0, HOLD: 1, DECLINE: 2 };

/**
 * ============================ Q1 — UNVERIFIED ASSUMPTION ============================
 * The extracted official text does not state how the decisions of several matched
 * (non-stop) rules combine into one final decision. Assumption, inferred from Problem
 * Statement §10.2 step 6 ("The final decision is DECLINE and ANY matched DECLINE rule
 * has freeze"): the strictest decision wins (DECLINE > HOLD > APPROVE).
 * reason_codes: reasons of all matched rules in evaluation order, de-duplicated,
 * with NONE dropped unless it is the only reason.
 * Change ONLY this function if the official semantics differ.
 * ===================================================================================
 */
// Alternative readings of Q1 (unresolved in the official text), kept for tests only.
export const DECISION_POLICIES = {
  strictest: (m) => m.reduce((d, r) => (SEVERITY[r.then.decision] > SEVERITY[d] ? r.then.decision : d), m[0].then.decision),
  first: (m) => m[0].then.decision,
  last: (m) => m[m.length - 1].then.decision,
};
export const DECISION_POLICY = 'strictest';   // the live assumption; change only here

export function combine(matched, def, policy = DECISION_POLICY) {
  if (matched.length === 0) {
    return { decision: def.decision, reason_codes: [def.reason || 'NONE'] };
  }
  const decision = DECISION_POLICIES[policy](matched);
  const reasons = [];
  for (const r of matched) if (r.then.reason !== 'NONE' && !reasons.includes(r.then.reason)) reasons.push(r.then.reason);
  return { decision, reason_codes: reasons.length ? reasons : ['NONE'] };
}

/**
 * Evaluate a compiled ruleset for one money-out event.
 * ruleset = { default:{decision,reason}, rules:[compiled, ordered] }
 */
export function evaluate(ruleset, ctx) {
  const cache = new Map();
  const read = (name) => {
    if (!cache.has(name)) cache.set(name, getFact(name, ctx));
    return cache.get(name);
  };
  const matched = [];
  for (const r of ruleset.rules) {
    if (evalCond(r.when, read)) {
      matched.push(r);
      if (r.stop) break;
    }
  }
  // facts: every table fact (not event.*) read by an enabled rule of the live ruleset.
  const facts = {};
  for (const r of ruleset.rules) {
    for (const name of collectFacts(r.when)) {
      if (!isReportedFact(name) || name in facts) continue;
      const v = read(name);
      facts[name] = v === undefined ? null : v;
    }
  }
  const { decision, reason_codes } = combine(matched, ruleset.default || { decision: 'APPROVE', reason: 'NONE' });
  return { decision, reason_codes, matched, facts };
}
