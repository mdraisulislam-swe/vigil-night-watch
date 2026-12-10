// Facts and features (Rule Language §1.5–1.6). A returned `undefined` means "missing".
import { FEATURES, EVENT_FIELDS } from './keywords.js';
import { dhakaHour, dhakaDayNumber, parseDate } from './time.js';
import { MONEY_OUT } from './validate.js';

const OUT_GEO_TYPES = new Set(['TRANSFER', 'MFS_CASHOUT']);

export function getPath(obj, path) {
  let cur = obj;
  for (const p of path.split('.')) {
    if (cur === null || typeof cur !== 'object' || Array.isArray(cur)) return undefined;
    if (!Object.prototype.hasOwnProperty.call(cur, p)) return undefined;
    cur = cur[p];
  }
  return cur === null ? undefined : cur;
}

const KEY_PATH = { account: 'account_id', customer: 'customer.id', card: 'card_id', device: 'device_id', payee: 'counterparty.account_id' };
const typedKey = (v) => `${typeof v}:${v}`;

/** Compute one f.* feature for event `ev` (time `t`) against `history` (earlier processed events). */
export function computeFeature(name, ev, t, history) {
  const d = FEATURES[name];
  if (!d) return undefined;
  const keyPath = KEY_PATH[d.key];
  const myKey = getPath(ev, keyPath);
  if (myKey === undefined) return undefined;
  const qualifies = (e, ts) =>
    d.types.includes(e.type) && getPath(e, keyPath) === myKey &&
    (d.win == null || (ts >= t - d.win * 60000 && ts <= t)) && (!d.filter || d.filter(e));

  if (d.kind === 'last' || d.kind === 'mins') {
    for (let i = history.length - 1; i >= 0; i--) {
      const h = history[i];
      if (!qualifies(h.ev, h.ms)) continue;
      if (d.kind === 'mins') return Math.floor((t - h.ms) / 60000);
      return getPath(h.ev, d.field);
    }
    return undefined;
  }

  const items = [];
  for (const h of history) if (qualifies(h.ev, h.ms)) items.push(h.ev);
  if (d.inc && qualifies(ev, t)) items.push(ev);

  switch (d.kind) {
    case 'count': return items.length;
    case 'distinct': {
      const s = new Set();
      for (const e of items) { const v = getPath(e, d.field); if (v !== undefined) s.add(typedKey(v)); }
      return s.size;
    }
    case 'sum': {
      let sum = 0;
      for (const e of items) { const v = getPath(e, d.field); if (typeof v === 'number') sum += v; }
      return sum;
    }
    case 'max': {
      let m;
      for (const e of items) { const v = getPath(e, d.field); if (typeof v === 'number' && (m === undefined || v > m)) m = v; }
      return m;
    }
    default: return undefined;
  }
}

/** Built-in facts. `ctx` = { ev, t, history, available, confirmedFraud:Set } */
export function computeBuiltin(name, ctx) {
  const { ev, t } = ctx;
  const out = MONEY_OUT.has(ev.type);
  const isTransfer = ev.type === 'TRANSFER';
  switch (name) {
    case 'account.balance': return out ? ctx.available : undefined;
    case 'txn.hour': return out ? dhakaHour(t) : undefined;
    case 'txn.geo_is_home':
      if (!out || !OUT_GEO_TYPES.has(ev.type) || typeof ev.geo !== 'string') return undefined;
      return ev.geo === ev.customer?.home_geo;
    case 'txn.amount_pct_of_monthly_avg':
      if (!out) return undefined;
      return Math.floor((ev.amount * 100) / Math.max(1, ev.customer.avg_monthly_out));
    case 'counterparty.is_new': return isTransfer ? ev.counterparty.first_seen === null : undefined;
    case 'counterparty.first_seen_days': {
      if (!isTransfer || ev.counterparty.first_seen === null) return undefined;
      return dhakaDayNumber(t) - parseDate(ev.counterparty.first_seen);
    }
    case 'counterparty.confirmed_fraud':
      return isTransfer ? ctx.confirmedFraud.has(ev.counterparty.account_id) : undefined;
    case 'counterparty.mins_since_beneficiary_add': {
      if (!isTransfer) return undefined;
      for (let i = ctx.history.length - 1; i >= 0; i--) {
        const h = ctx.history[i];
        if (h.ev.type === 'BENEFICIARY_ADD' && h.ev.customer?.id === ev.customer.id &&
            h.ev.beneficiary?.account_id === ev.counterparty.account_id) return Math.floor((t - h.ms) / 60000);
      }
      return undefined;
    }
    default: return undefined;
  }
}

/** Generic fact lookup used by the rule engine. */
export function getFact(name, ctx) {
  // Anything the keyword table does not define counts as missing (Rule Language §1.4).
  if (name.startsWith('event.')) return EVENT_FIELDS.includes(name) ? getPath(ctx.ev, name.slice(6)) : undefined;
  if (name.startsWith('f.')) return computeFeature(name, ctx.ev, ctx.t, ctx.history);
  return computeBuiltin(name, ctx);
}
