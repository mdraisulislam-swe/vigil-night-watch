// Deterministic checks for compiled rules (structure, keywords, types, grounding, outcome).
import { OPERATORS, isKnownFact } from './keywords.js';
import { ENUMS } from './validate.js';

const DECISIONS = ENUMS.decision;
const REASONS = ENUMS.reason;
const NUMERIC_OPS = new Set(['gt', 'gte', 'lt', 'lte']);
const LIST_OPS = new Set(['in', 'not_in', 'contains_any']);

export const REASON_PHRASES = [
  ['ACCOUNT_TAKEOVER', /account[\s-]+takeover/i],
  ['MULE_ACTIVITY', /mule\s+activity/i],
  ['SOCIAL_ENGINEERING_SCAM', /social[\s-]+engineering\s+scam/i],
  ['CARD_TESTING', /card\s+testing/i],
  ['DORMANT_REACTIVATION', /dormant\s+reactivation/i],
  ['NONE', /no\s+fraud\s+reason/i],
];

/** Parse the outcome words, which the desk always says with fixed vocabulary (Rule Language §1.7). */
export function parseOutcome(text) {
  const t = text.replace(/[’‘]/g, "'");
  const dec = new Set();
  if (/\bapprov(e|es|ed|ing)\b/i.test(t)) dec.add('APPROVE');
  if (/\b(hold|holds|held|holding)\b/i.test(t)) dec.add('HOLD');
  if (/\bdeclin(e|es|ed|ing)\b/i.test(t)) dec.add('DECLINE');
  const reasons = REASON_PHRASES.filter(([, re]) => re.test(t)).map(([r]) => r);
  const stopTrue = /(don't|do not|doesn't|does not|never)\s+check\s+any\s+(further|more|other|later)\s+rules?/i.test(t) ||
    /\bno\s+(further|later|other)\s+rules?\s+(is|are|should be)?\s*checked/i.test(t);
  const stopFalse = /keep\s+checking\s+the\s+rest/i.test(t);
  return {
    decision: dec.size === 1 ? [...dec][0] : null,
    reason: reasons.length === 1 ? reasons[0] : null,
    freeze: /\bfreez(e|es|ing)\b|\bfrozen\b/i.test(t),
    stop: stopTrue && !stopFalse ? true : stopFalse && !stopTrue ? false : null,
  };
}

function checkCond(c, depth, errors, leaves) {
  if (depth > 8) { errors.push('nesting too deep'); return; }
  if (!c || typeof c !== 'object' || Array.isArray(c)) { errors.push('condition is not an object'); return; }
  const keys = Object.keys(c);
  if (keys.length === 1 && Array.isArray(c.all)) return c.all.forEach((x) => checkCond(x, depth + 1, errors, leaves));
  if (keys.length === 1 && Array.isArray(c.any)) return c.any.forEach((x) => checkCond(x, depth + 1, errors, leaves));
  if (keys.length === 1 && 'not' in c) return checkCond(c.not, depth + 1, errors, leaves);
  if (typeof c.fact !== 'string' || !OPERATORS.includes(c.op)) { errors.push(`bad leaf ${JSON.stringify(c)}`); return; }
  const v = c.value;
  if (NUMERIC_OPS.has(c.op) && !Number.isInteger(v)) errors.push(`${c.op} needs an integer value`);
  if (LIST_OPS.has(c.op) && !Array.isArray(v)) errors.push(`${c.op} needs an array value`);
  if (c.op === 'contains_any' && Array.isArray(v) && v.some((x) => typeof x !== 'string')) errors.push('contains_any needs strings');
  if ((c.op === 'eq' || c.op === 'neq') && !['string', 'number', 'boolean'].includes(typeof v) && v !== null) errors.push('eq/neq needs a scalar');
  leaves.push(c);
}

const ENUM_WORDS = new Set([...ENUMS.segment, ...ENUMS.age_band, ...ENUMS.rail, ...ENUMS.entry_mode, ...ENUMS.verdict,
  'LOGIN', 'DEVICE_CHANGE', 'SIM_SWAP', 'PASSWORD_RESET', 'BENEFICIARY_ADD', 'TRANSFER', 'MFS_CASHOUT', 'CARD_TXN',
  'BILL_PAY', 'SALARY_CREDIT', 'REMITTANCE_IN', 'ANALYST_VERDICT']);

/**
 * Verify one compiled rule against its source text. Returns a list of problems ([] = ok).
 * compiled = { when, then: { decision, reason, freeze }, stop }
 */
export function verifyRule(compiled, text) {
  const errors = [];
  const leaves = [];
  if (!compiled || typeof compiled !== 'object') return ['not an object'];
  checkCond(compiled.when, 0, errors, leaves);
  const th = compiled.then || {};
  if (!DECISIONS.includes(th.decision)) errors.push('bad decision');
  if (!REASONS.includes(th.reason)) errors.push('bad reason');
  if (typeof th.freeze !== 'boolean') errors.push('freeze must be boolean');
  if (th.freeze && th.decision !== 'DECLINE') errors.push('freeze only on DECLINE');
  if (typeof compiled.stop !== 'boolean') errors.push('stop must be boolean');

  // Outcome must agree with the fixed outcome words.
  const o = parseOutcome(text);
  if (o.decision && o.decision !== th.decision) errors.push(`decision should be ${o.decision}`);
  if (o.reason && o.reason !== th.reason) errors.push(`reason should be ${o.reason}`);
  if (o.freeze !== th.freeze) errors.push(`freeze should be ${o.freeze}`);
  if (o.stop !== null && o.stop !== compiled.stop) errors.push(`stop should be ${o.stop}`);

  // Grounding: numbers must appear as digits; quoted strings verbatim (enum values may be said in words).
  const nums = new Set((text.match(/-?\d+/g) || []).map(Number));
  const quoted = new Set([...text.matchAll(/["“”]([^"“”]*)["“”]/g)].map((m) => m[1]));
  const vals = [];
  for (const l of leaves) {
    if (l.op === 'is_missing') continue;
    if (Array.isArray(l.value)) vals.push(...l.value); else vals.push(l.value);
    if (!isKnownFact(l.fact) && !/^(f|event|txn|account|counterparty)\./.test(l.fact)) {
      // A rule may mention something undefined on purpose; such leaves read "missing". Accept the name.
    }
  }
  for (const v of vals) {
    if (typeof v === 'number' && !nums.has(v)) errors.push(`number ${v} not in text`);
    if (typeof v === 'string' && !quoted.has(v) && !ENUM_WORDS.has(v) && !nums.has(Number(v))) errors.push(`string "${v}" not in text`);
  }
  return errors;
}
