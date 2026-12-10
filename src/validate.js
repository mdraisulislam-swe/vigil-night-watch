// Request validation (Problem Statement §7, §8.4). Returns an error code or null.
// A 400 never mutates state (the caller only touches state after this passes).
import { parseTs, parseDate } from './time.js';

export const MONEY_IN = new Set(['SALARY_CREDIT', 'REMITTANCE_IN']);
export const MONEY_OUT = new Set(['TRANSFER', 'MFS_CASHOUT', 'CARD_TXN', 'BILL_PAY']);
export const isMoney = (t) => MONEY_IN.has(t) || MONEY_OUT.has(t);

export const ENUMS = {
  segment: ['STUDENT', 'SALARIED', 'BUSINESS', 'ELDERLY', 'EXPAT_FAMILY', 'GENERAL'],
  age_band: ['18-25', '26-35', '36-45', '46-59', '60+'],
  rail: ['NPSB', 'BEFTN', 'RTGS', 'INTERNAL'],
  entry_mode: ['ONLINE', 'POS'],
  verdict: ['FRAUD', 'LEGIT'],
  decision: ['APPROVE', 'HOLD', 'DECLINE'],
  reason: ['ACCOUNT_TAKEOVER', 'MULE_ACTIVITY', 'SOCIAL_ENGINEERING_SCAM', 'CARD_TESTING', 'DORMANT_REACTIVATION', 'NONE'],
};

class Invalid extends Error { constructor(code) { super(code); this.code = code; } }
const MISSING = () => new Invalid('MISSING_FIELD');
const INVALID = () => new Invalid('INVALID_FIELD');

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => typeof v === 'number' && Number.isInteger(v);

const C = {
  str: (v) => typeof v === 'string',
  bool: (v) => typeof v === 'boolean',
  posInt: (v) => isInt(v) && v > 0,
  nonNegInt: (v) => isInt(v) && v >= 0,
  int: (v) => isInt(v),
  ts: (v) => parseTs(v) !== null,
  enumOf: (list) => (v) => typeof v === 'string' && list.includes(v),
};

/** fields: [name, checker | {block: fields} | {custom: fn}, {nullable, optional}] */
function check(obj, fields) {
  for (const [name, chk, opts = {}] of fields) {
    const has = Object.prototype.hasOwnProperty.call(obj, name);
    const v = obj[name];
    if (!has || v === undefined) { if (opts.optional) continue; throw MISSING(); }
    if (v === null) { if (opts.nullable || opts.optional) continue; throw MISSING(); }
    if (typeof chk === 'function') { if (!chk(v)) throw INVALID(); }
    else if (chk.block) { if (!isObj(v)) throw INVALID(); check(v, chk.block); }
    else if (chk.custom) chk.custom(v);
  }
}

const CUSTOMER = { block: [
  ['id', C.str], ['segment', C.enumOf(ENUMS.segment)], ['age_band', C.enumOf(ENUMS.age_band)],
  ['account_age_days', C.nonNegInt], ['last_active_days', C.nonNegInt],
  ['avg_monthly_out', C.nonNegInt], ['home_geo', C.str],
] };
const COUNTERPARTY = { block: [
  ['account_id', C.str], ['bank', C.str], ['name', C.str],
  ['first_seen', (v) => parseDate(v) !== null, { nullable: true }],
] };
const MERCHANT = { block: [['id', C.str], ['category', C.str], ['country', C.str]] };
const BENEFICIARY = { block: [['account_id', C.str], ['bank', C.str], ['name', C.str]] };
const RULESET = { custom: (v) => {
  if (!isObj(v)) throw INVALID();
  check(v, [['rules', { custom: (r) => { if (!Array.isArray(r)) throw INVALID(); } }]]);
} };
const ACCOUNT = { custom: (v) => {
  if (!isObj(v)) throw INVALID();
  check(v, [['account_id', C.str], ['customer_id', C.str], ['balance', C.int]]);
} };
const CONFIG = { block: [
  ['night_start', C.ts], ['night_end', C.ts], ['hold_capacity_per_hour', C.nonNegInt],
  ['gap_timeout_ms', C.nonNegInt],
  ['accounts', { custom: (v) => { if (!Array.isArray(v)) throw INVALID(); v.forEach((a) => ACCOUNT.custom(a)); } }],
  ['rules', RULESET],
] };

const cust = ['customer', CUSTOMER];
const acct = ['account_id', C.str];
const amt = ['amount', C.posInt];

export const TYPE_FIELDS = {
  SESSION_START: [['config', CONFIG]],
  SESSION_END: [],
  RULES_UPDATE: [['rules', RULESET]],
  LOGIN: [cust, ['device_id', C.str], ['geo', C.str], ['success', C.bool]],
  DEVICE_CHANGE: [cust, ['old_device_id', C.str], ['new_device_id', C.str]],
  SIM_SWAP: [cust],
  PASSWORD_RESET: [cust, ['device_id', C.str], ['method', C.str]],
  BENEFICIARY_ADD: [cust, ['beneficiary', BENEFICIARY]],
  TRANSFER: [cust, acct, amt, ['rail', C.enumOf(ENUMS.rail)], ['device_id', C.str], ['geo', C.str],
    ['counterparty', COUNTERPARTY], ['memo', C.str, { optional: true }]],
  MFS_CASHOUT: [cust, acct, amt, ['agent_id', C.str], ['geo', C.str], ['memo', C.str, { optional: true }]],
  CARD_TXN: [cust, acct, amt, ['card_id', C.str], ['merchant', MERCHANT], ['entry_mode', C.enumOf(ENUMS.entry_mode)]],
  BILL_PAY: [cust, acct, amt, ['biller_category', C.str]],
  SALARY_CREDIT: [cust, acct, amt, ['source', C.str]],
  REMITTANCE_IN: [cust, acct, amt, ['source_country', C.str]],
  ANALYST_VERDICT: [['ref_seq', C.posInt], ['verdict', C.enumOf(ENUMS.verdict)]],
};

const ENVELOPE = [['session_id', C.str], ['seq', C.posInt], ['type', C.str], ['ts', C.ts], ['received_at', C.ts]];

/** Structural validation of one event. Returns an error code string or null. */
export function validateEvent(ev) {
  try {
    check(ev, ENVELOPE);
    const fields = TYPE_FIELDS[ev.type];
    if (!fields) return 'UNKNOWN_TYPE';
    check(ev, fields);
    return null;
  } catch (e) {
    if (e instanceof Invalid) return e.code;
    throw e;
  }
}
