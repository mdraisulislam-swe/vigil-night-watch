// One hand-computed expectation for EVERY f.* keyword and built-in fact (Rule Language §2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEATURES } from '../src/keywords.js';
import { computeFeature, computeBuiltin } from '../src/features.js';
import { parseTs } from '../src/time.js';

const T = parseTs('2026-12-10T23:40:00+06:00');
const c1 = { id: 'C-1', home_geo: 'Rajshahi', avg_monthly_out: 30000 };
const c2 = { id: 'C-2', home_geo: 'Dhaka', avg_monthly_out: 0 };
const at = (minBefore, ev) => ({ ms: T - minBefore * 60000, ev });
const history = [
  at(50, { type: 'TRANSFER', account_id: 'A-1', customer: c1, device_id: 'D-1', amount: 12000, memo: 'm1', counterparty: { account_id: 'X-9', first_seen: null } }),
  at(45, { type: 'SIM_SWAP', customer: c1 }),
  at(40, { type: 'MFS_CASHOUT', account_id: 'A-1', customer: c1, agent_id: 'G-1', amount: 3000, memo: 'm2' }),
  at(35, { type: 'DEVICE_CHANGE', customer: c1, old_device_id: 'D-1', new_device_id: 'D-2' }),
  at(30, { type: 'PASSWORD_RESET', customer: c1, device_id: 'D-1', method: 'SMS_OTP' }),
  at(24, { type: 'LOGIN', customer: c1, device_id: 'D-1', success: false }),
  at(20, { type: 'CARD_TXN', account_id: 'A-1', customer: c1, card_id: 'K-1', amount: 900 }),
  at(15, { type: 'BILL_PAY', account_id: 'A-1', customer: c1, amount: 700 }),
  at(12, { type: 'TRANSFER', account_id: 'A-2', customer: c2, device_id: 'D-1', amount: 2000, counterparty: { account_id: 'X-9', first_seen: '2026-01-01' } }),
  at(10, { type: 'LOGIN', customer: c1, device_id: 'D-2', success: true }),
  at(8, { type: 'MFS_CASHOUT', account_id: 'A-1', customer: c1, agent_id: 'G-2', amount: 5000, memo: null }),
  at(5, { type: 'LOGIN', customer: c2, device_id: 'D-1', success: false }),
  at(4, { type: 'CARD_TXN', account_id: 'A-1', customer: c1, card_id: 'K-1', amount: 80 }),
];
const tr = { type: 'TRANSFER', account_id: 'A-1', customer: c1, device_id: 'D-1', amount: 500, geo: 'Dhaka', counterparty: { account_id: 'X-9', first_seen: null } };
const cardEv = { type: 'CARD_TXN', account_id: 'A-1', customer: c1, card_id: 'K-1', amount: 50 };
const mfs = { type: 'MFS_CASHOUT', account_id: 'A-1', customer: c1, agent_id: 'G-3', amount: 100, geo: 'Rajshahi' };

const EXPECT = {
  'f.out_count_10m': [tr, 2], 'f.out_count_15m': [tr, 3], 'f.out_count_20m': [tr, 4], 'f.out_count_25m': [tr, 4],
  'f.out_count_30m': [tr, 4], 'f.out_cnt_60m': [tr, 6],
  'f.out_sum_15m': [tr, 5780], 'f.out_sum_30m': [tr, 6680], 'f.out_sum_60m': [tr, 21680], 'f.out_sum_90m': [tr, 21680],
  'f.out_sum_30m_inc': [tr, 7180], 'f.out_new_sum_90m': [tr, 12000], 'f.tr_max_60m': [tr, 12000], 'f.mins_since_out': [tr, 4],
  'f.last_memo': [tr, 'm1'], 'f.last_out_memo': [tr, undefined], 'f.bills_20m': [tr, 1], 'f.cashouts_10m': [tr, 1],
  'f.cash_max_45m': [tr, 5000], 'f.cash_count_60m': [tr, 2], 'f.agents_90m': [mfs, 3],
  'f.cp_senders_30m': [tr, 2], 'f.senders_15m': [tr, 2], 'f.senders_to_cp_60m': [tr, 2], 'f.payers_60m': [tr, 2],
  'f.cust_amt_60m': [tr, 12000], 'f.dev_big_60m': [tr, 1], 'f.dev_fail_30m': [tr, 2], 'f.dev_people_60m': [tr, 2],
  'f.devices_60m': [tr, 2], 'f.failed_25m': [tr, 1], 'f.failed_logins_20m': [tr, 0], 'f.failed_logins_30m': [tr, 1],
  'f.failed_logins_45m': [tr, 1], 'f.failed_logins_60m': [tr, 1], 'f.last_reset_method': [tr, 'SMS_OTP'],
  'f.mins_since_reset': [tr, 30], 'f.mins_since_device_change': [tr, 35], 'f.new_device': [tr, 'D-2'],
  'f.mins_since_fail': [tr, 24], 'f.mins_since_login': [tr, 10], 'f.mins_since_sim_swap': [tr, 45],
  'f.card_30m': [cardEv, 2], 'f.card_cnt_5m': [cardEv, 1], 'f.card_count_10m': [cardEv, 1], 'f.card_txn_15m': [cardEv, 1],
  'f.card_max_120m': [cardEv, 900], 'f.card_max_30m': [cardEv, 900], 'f.small_card_10m': [cardEv, 1],
};

test('every f.* keyword of the table has an expectation', () => {
  assert.deepEqual(Object.keys(EXPECT).sort(), Object.keys(FEATURES).sort());
});

for (const [name, [ev, want]] of Object.entries(EXPECT)) {
  test(`feature ${name}`, () => assert.equal(computeFeature(name, ev, T, history), want));
}

test('features: missing key on current event, current-event inclusion variants', () => {
  assert.equal(computeFeature('f.card_30m', tr, T, history), undefined);          // transfer has no card_id
  assert.equal(computeFeature('f.agents_90m', { ...mfs, agent_id: 'G-1' }, T, history), 2);
  assert.equal(computeFeature('f.card_max_120m', { ...cardEv, amount: 5000 }, T, history), 5000);
  assert.equal(computeFeature('f.card_max_30m', { ...cardEv, amount: 5000 }, T, history), 900);
  assert.equal(computeFeature('f.cash_max_45m', tr, T, []), undefined);
});

test('built-in facts', () => {
  const ctx = (ev, extra = {}) => ({ ev, t: T, history, available: 777, confirmedFraud: new Set(['X-BAD']), ...extra });
  assert.equal(computeBuiltin('account.balance', ctx(tr)), 777);
  assert.equal(computeBuiltin('txn.hour', ctx(tr)), 23);
  assert.equal(computeBuiltin('txn.geo_is_home', ctx(tr)), false);
  assert.equal(computeBuiltin('txn.geo_is_home', ctx(mfs)), true);
  assert.equal(computeBuiltin('txn.geo_is_home', ctx(cardEv)), undefined);       // no geo on card payments
  assert.equal(computeBuiltin('txn.amount_pct_of_monthly_avg', ctx({ ...tr, amount: 4501 })), 15);
  assert.equal(computeBuiltin('txn.amount_pct_of_monthly_avg', ctx({ ...tr, customer: c2, amount: 3 })), 300);
  assert.equal(computeBuiltin('counterparty.is_new', ctx(tr)), true);
  assert.equal(computeBuiltin('counterparty.is_new', ctx(cardEv)), undefined);
  assert.equal(computeBuiltin('counterparty.first_seen_days', ctx(tr)), undefined);
  assert.equal(computeBuiltin('counterparty.first_seen_days', ctx({ ...tr, counterparty: { account_id: 'X-9', first_seen: '2026-12-01' } })), 9);
  assert.equal(computeBuiltin('counterparty.confirmed_fraud', ctx({ ...tr, counterparty: { account_id: 'X-BAD', first_seen: null } })), true);
  assert.equal(computeBuiltin('counterparty.mins_since_beneficiary_add', ctx(tr)), undefined);
  const withBen = [at(7, { type: 'BENEFICIARY_ADD', customer: c1, beneficiary: { account_id: 'X-9' } })];
  assert.equal(computeBuiltin('counterparty.mins_since_beneficiary_add', ctx(tr, { history: withBen })), 7);
  assert.equal(computeBuiltin('account.balance', ctx({ type: 'SALARY_CREDIT' })), undefined);
});
