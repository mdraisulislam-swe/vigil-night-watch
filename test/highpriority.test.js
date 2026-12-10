// High-priority mission: parser regressions (round 3), Q1 policy isolation, end-to-end chain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRuleText } from '../src/parser.js';
import { combine, DECISION_POLICY, DECISION_POLICIES } from '../src/engine.js';
import { send } from './helpers.js';
import { sid, start, transfer, salary, verdict, rule, rulesUpdate } from './fixtures.js';

delete process.env.LLM_API_KEY;
const H = (c, o = 'hold it for the analysts as mule activity, and keep checking the rest') => `If ${c}, ${o}.`;
const W = (c) => parseRuleText(H(c)).when;
const L = (fact, op, value) => ({ fact, op, value });

// ---- Mission A: confirmed parser defects (each failed on production 61732d2) ----
const CASES = [
  ['the customer\'s account age in days is less than the number 30', L('event.customer.account_age_days', 'lt', 30)],
  ['the amount is more than the number 7', L('event.amount', 'gt', 7)],
  ['it is not the case that the event city or district is the customer\'s usual city or district', { not: L('txn.geo_is_home', 'eq', true) }],
  ['the memo of the latest earlier transfer or MFS cash-out of the same account contains any of these, ignoring case: "gift"', L('f.last_out_memo', 'contains_any', ['gift'])],
  ['the payee was first seen 0 days ago', L('counterparty.first_seen_days', 'eq', 0)],
  ['the payee has never been paid before', L('counterparty.is_new', 'eq', true)],
  ['the payee has already been paid before', L('counterparty.is_new', 'eq', false)],
  ['the payee is new', L('counterparty.is_new', 'eq', true)],
];
for (const [c, when] of CASES) test(`parser r3: ${c.slice(0, 70)}`, () => assert.deepEqual(W(c), when));

test('parser r3: unchanged neighbours still map as before', () => {
  assert.deepEqual(W('the customer\'s usual city or district is "Dhaka"'), L('event.customer.home_geo', 'eq', 'Dhaka'));
  assert.deepEqual(W('the payment was made in the customer\'s home city or district'), L('txn.geo_is_home', 'eq', true));
  assert.deepEqual(W('the amount is 300 percent or more of the customer\'s usual monthly outgoing amount'), L('txn.amount_pct_of_monthly_avg', 'gte', 300));
  assert.deepEqual(W('the memo is missing or null'), L('event.memo', 'is_missing', null));
});

test('parser: a phrase with no keyword reads a missing fact (RL §1.1, §2), never a guessed keyword', () => {
  const w = W('the number of different payees the same account sent transfers to in the 60 minutes before this one is 4 or more');
  assert.ok(w.fact.startsWith('undefined.'));
  // was event.geo neq "BD" on 61732d2 (true for every cash-out): a country is not a city
  assert.ok(W('the country the cash-out was made from is not equal to "BD"').fact.startsWith('undefined.'));
  assert.deepEqual(W('the merchant\'s country is none of these: "BD"'), L('event.merchant.country', 'not_in', ['BD']));
  // was f.out_cnt_60m (a count) on 61732d2: a memo phrase must never become a count
  assert.ok(W('the memo of the latest earlier outgoing payment of the same customer contains any of these, ignoring case: "gift"').fact.startsWith('undefined.'));
});

// ---- Mission B: Q1 policy is isolated; live policy pinned ----
const R = (id, decision, reason) => ({ id, then: { decision, reason } });
test('Q1: live policy is strictest; alternatives differ only in the decision', () => {
  assert.equal(DECISION_POLICY, 'strictest');
  const m = [R('A', 'APPROVE', 'NONE'), R('B', 'DECLINE', 'MULE_ACTIVITY'), R('C', 'HOLD', 'ACCOUNT_TAKEOVER')];
  const def = { decision: 'APPROVE', reason: 'NONE' };
  assert.deepEqual(combine(m, def), { decision: 'DECLINE', reason_codes: ['MULE_ACTIVITY', 'ACCOUNT_TAKEOVER'] });
  assert.equal(combine(m, def, 'first').decision, 'APPROVE');
  assert.equal(combine(m, def, 'last').decision, 'HOLD');
  for (const p of Object.keys(DECISION_POLICIES)) assert.deepEqual(combine(m, def, p).reason_codes, ['MULE_ACTIVITY', 'ACCOUNT_TAKEOVER']);
  assert.deepEqual(combine([], { decision: 'HOLD', reason: 'NONE' }), { decision: 'HOLD', reason_codes: ['NONE'] });
});

// ---- Cross-mission: English -> compile -> features -> rules -> combine -> ledger -> response ----
test('end-to-end: priorities, equal-priority id order, stop, disabled, freeze, funds, internal, duplicates, out-of-order', async () => {
  const s = sid();
  const rules = [
    rule('R-B', 2, H('the amount is 20000 Taka or more')),                                                     // HOLD
    rule('R-A', 2, H('the memo contains any of these, ignoring case: "gift"', 'decline it as a social engineering scam, and keep checking the rest')),
    rule('R-X', 1, H('the amount is 1 Taka or more', 'decline it as mule activity and freeze the account, and don\'t check any further rules'), false), // disabled
    rule('R-S', 3, H('the payee was first seen 0 days ago', 'decline it as mule activity and freeze the account, and don\'t check any further rules')),
    rule('R-Z', 4, H('the amount is 1 Taka or more', 'hold it for the analysts as card testing, and keep checking the rest')),
  ];
  assert.equal((await send(start(s, { rules, cap: 10 }))).status, 200);
  // seq 2: 25000 with "Gift" memo, known payee -> R-A (id order) and R-B match, R-Z matches; strictest = DECLINE, no freeze rule matched
  // seqs 2..4 delivered out of order and seq 3 twice
  const e2 = transfer(s, 2, 1, 25000, { memo: 'Free GIFT', first_seen: '2026-11-10' });
  const e3 = transfer(s, 3, 2, 500, { first_seen: '2026-11-10', rail: 'INTERNAL', to: 'A-2' });
  const e4 = transfer(s, 4, 3, 700, { first_seen: '2026-12-10' });
  const [r4, r3, r2, r3b] = await Promise.all([send(e4), send(e3), send(e2), send(e3)]);
  assert.deepEqual([r2.status, r2.body.decision, r2.body.reason_codes, r2.body.matched_rules, r2.body.actions, r2.body.balance_after],
    [200, 'DECLINE', ['SOCIAL_ENGINEERING_SCAM', 'MULE_ACTIVITY', 'CARD_TESTING'], ['R-A', 'R-B', 'R-Z'], [], 100000]);
  // seq 3: 500 internal -> only R-Z (HOLD card testing); reserved
  assert.deepEqual([r3.body.decision, r3.body.reason_codes, r3.body.matched_rules, r3.body.balance_after], ['HOLD', ['CARD_TESTING'], ['R-Z'], 99500]);
  assert.deepEqual(r3b, r3);
  // seq 4: new payee (first seen 0 days) -> stop rule R-S declines and freezes; R-Z never evaluated
  assert.deepEqual([r4.body.decision, r4.body.matched_rules, r4.body.actions, r4.body.balance_after],
    ['DECLINE', ['R-S'], [{ type: 'FREEZE', account_id: 'A-1' }], 99500]);
  assert.equal(r4.body.facts['counterparty.first_seen_days'], 0);
  // seq 5: LEGIT on the internal hold credits A-2; seq 6: frozen account still receives money; seq 7: frozen debit declined
  assert.equal((await send(verdict(s, 5, 4, 3, 'LEGIT'))).status, 200);
  const r6 = await send(salary(s, 6, 5, 1000));
  assert.deepEqual([r6.body.decision, r6.body.balance_after], ['APPROVE', 100500]);
  const r7 = await send(transfer(s, 7, 6, 10));
  assert.deepEqual([r7.body.decision, r7.body.reason_codes, r7.body.balance_after], ['DECLINE', ['ACCOUNT_FROZEN'], 100500]);
  // seq 8: receiver A-2 got the captured 500 and can spend it; funds check uses the new balance
  const r8 = await send(transfer(s, 8, 7, 1000000, { acct: 'A-2', cust: 'C-2' }));
  assert.deepEqual([r8.body.decision, r8.body.reason_codes], ['DECLINE', ['INSUFFICIENT_FUNDS']]);
  // RULES_UPDATE then duplicate of seq 2 returns the original answer
  assert.equal((await send(rulesUpdate(s, 9, 8, []))).status, 200);
  assert.deepEqual(await send(e2), r2);
});
