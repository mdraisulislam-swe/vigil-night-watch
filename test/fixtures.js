// Event builders for synthetic test nights (locally written; not official answers).
let n = 0;
export const sid = () => `T-${process.pid}-${++n}`;
export const ts = (min, sec = 0) => {
  const d = new Date(Date.UTC(2026, 11, 10, 16, 30) + min * 60000 + sec * 1000); // 22:30 Dhaka
  return new Date(d.getTime() + 6 * 3600e3).toISOString().slice(0, 19) + '+06:00';
};
export const customer = (id = 'C-1', extra = {}) => ({ id, segment: 'SALARIED', age_band: '26-35', account_age_days: 1000,
  last_active_days: 1, avg_monthly_out: 30000, home_geo: 'Rajshahi', ...extra });

export function start(session, { rules = [], accounts, cap = 5, gap = 150, def } = {}) {
  return { session_id: session, seq: 1, type: 'SESSION_START', ts: ts(0), received_at: ts(0),
    config: { night_start: ts(0), night_end: ts(300), hold_capacity_per_hour: cap, gap_timeout_ms: gap,
      accounts: accounts || [{ account_id: 'A-1', customer_id: 'C-1', balance: 100000 }, { account_id: 'A-2', customer_id: 'C-2', balance: 50000 }],
      rules: { version: 'R-1', default: def || { decision: 'APPROVE', reason: 'NONE' }, rules } } };
}
const env = (session, seq, type, min) => ({ session_id: session, seq, type, ts: ts(min, seq % 60), received_at: ts(min, seq % 60) });
export const transfer = (s, seq, min, amount, o = {}) => ({ ...env(s, seq, 'TRANSFER', min), customer: customer(o.cust || 'C-1'),
  account_id: o.acct || 'A-1', amount, rail: o.rail || 'NPSB', device_id: o.device || 'D-1', geo: o.geo || 'Dhaka',
  counterparty: { account_id: o.to || 'X-9', bank: 'B', name: 'N', first_seen: o.first_seen === undefined ? null : o.first_seen }, memo: o.memo ?? null });
export const login = (s, seq, min, success, o = {}) => ({ ...env(s, seq, 'LOGIN', min), customer: customer(o.cust || 'C-1'),
  device_id: o.device || 'D-1', geo: 'Dhaka', success });
export const simSwap = (s, seq, min, o = {}) => ({ ...env(s, seq, 'SIM_SWAP', min), customer: customer(o.cust || 'C-1') });
export const card = (s, seq, min, amount, o = {}) => ({ ...env(s, seq, 'CARD_TXN', min), customer: customer(o.cust || 'C-1'),
  account_id: o.acct || 'A-1', amount, card_id: o.card || 'K-1', merchant: { id: 'M', category: 'GROCERY', country: 'BD' }, entry_mode: 'ONLINE' });
export const salary = (s, seq, min, amount, o = {}) => ({ ...env(s, seq, 'SALARY_CREDIT', min), customer: customer(o.cust || 'C-1'),
  account_id: o.acct || 'A-1', amount, source: 'ACME' });
export const verdict = (s, seq, min, ref, v) => ({ ...env(s, seq, 'ANALYST_VERDICT', min), ref_seq: ref, verdict: v });
export const rulesUpdate = (s, seq, min, rules, def) => ({ ...env(s, seq, 'RULES_UPDATE', min),
  rules: { version: 'R-x', default: def || { decision: 'APPROVE', reason: 'NONE' }, rules } });
export const end = (s, seq, min) => env(s, seq, 'SESSION_END', min);
export const rule = (id, priority, text, enabled = true) => ({ id, priority, enabled, text });
