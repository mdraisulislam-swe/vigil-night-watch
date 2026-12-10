// Deterministic parser vs Rule Language §1.7 conventions. Texts are written by us following §1.7;
// expected JSON is derived from §1.3/§1.4 and the keyword table (not official answers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRuleText } from '../src/parser.js';

const K = ', and keep checking the rest.';
const H = (c) => `If ${c}, hold it for the analysts as mule activity${K}`;
const L = (fact, op, value) => ({ fact, op, value });

const CASES = [
  [H('the amount is more than 20000 Taka'), L('event.amount', 'gt', 20000)],
  [H('the amount is less than 100 Taka'), L('event.amount', 'lt', 100)],
  [H('the amount is no more than 500 Taka'), L('event.amount', 'lte', 500)],
  [H('the amount is at least -5'), L('event.amount', 'gte', -5)],
  [H('the amount is not equal to the number 5000'), L('event.amount', 'neq', 5000)],
  [H('the memo is equal to the string "7000"'), L('event.memo', 'eq', '7000')],
  [H('the memo contains any of these, ignoring case: "gift", "lottery"'), L('event.memo', 'contains_any', ['gift', 'lottery'])],
  [H('the memo contains any of these, ignoring case: "Cash"'), L('event.memo', 'contains_any', ['Cash'])],
  [H('the memo is missing or null'), L('event.memo', 'is_missing', null)],
  [H('the amount is one of an empty list of values, which is never true'), L('event.amount', 'in', [])],
  [H('the amount is none of an empty list of values, which is always true'), L('event.amount', 'not_in', [])],
  [H('all of an empty list of conditions are met, which is always true'), { all: [] }],
  [H('the amount is one of 500, 1000 or 2000'), L('event.amount', 'in', [500, 1000, 2000])],
  [H('the merchant\'s category is one of "GAMBLING", "CRYPTO"'), L('event.merchant.category', 'in', ['GAMBLING', 'CRYPTO'])],
  [H('the merchant\'s country is none of these: "BD"'), L('event.merchant.country', 'not_in', ['BD'])],
  [H('the transfer was sent by RTGS'), L('event.rail', 'eq', 'RTGS')],
  [H('the customer is one of the elderly customers'), L('event.customer.segment', 'eq', 'ELDERLY')],
  [H('the customer is aged 60 or more'), L('event.customer.age_band', 'eq', '60+')],
  [H('the card was used online'), L('event.entry_mode', 'eq', 'ONLINE')],
  [H('the counterparty bank is "DBBL"'), L('event.counterparty.bank', 'eq', 'DBBL')],
  [H('it is not the case that the payment was made in the customer\'s home city or district'), { not: L('txn.geo_is_home', 'eq', true) }],
  [H('any one of these: the amount is 60000 Taka or more, the customer\'s SIM was swapped 30 minutes ago or less'),
    { any: [L('event.amount', 'gte', 60000), L('f.mins_since_sim_swap', 'lte', 30)] }],
  [H('all of these: the amount is at least 1000 Taka, the payee is a payee they have never paid before, and either the memo is missing or null or the amount is 9000 Taka or more'),
    { all: [L('event.amount', 'gte', 1000), L('counterparty.is_new', 'eq', true), { any: [L('event.memo', 'is_missing', null), L('event.amount', 'gte', 9000)] }] }],
  [H('both the amount is at least 1000 Taka and the payee was first paid 3 days ago or less'),
    { all: [L('event.amount', 'gte', 1000), L('counterparty.first_seen_days', 'lte', 3)] }],
  [H('the number of earlier transfers or MFS cash-outs from the same device with amount at least 10000 in the 60 minutes before this one is 2 or more'),
    L('f.dev_big_60m', 'gte', 2)],
  [H('the number of different customers among earlier logins or transfers on the same device in the 60 minutes before this one is 3 or more'),
    L('f.dev_people_60m', 'gte', 3)],
];

for (const [text, when] of CASES) {
  test(`parse: ${text.slice(3, 80)}`, () => {
    const r = parseRuleText(text);
    assert.deepEqual(r.when, when);
    assert.deepEqual([r.then.decision, r.then.reason, r.stop], ['HOLD', 'MULE_ACTIVITY', false]);
    assert.doesNotMatch(JSON.stringify(r), /QQ\d|LL\d|OR_|MISSING_OR_NULL|CONTAINS_ANY|undefined\./);
  });
}

test('parse: outcome first, stop and freeze', () => {
  const r = parseRuleText('Decline it as a social engineering scam, freeze the account, and don\'t check any further rules, when the memo contains any of these, ignoring case: "otp".');
  assert.deepEqual(r, { when: L('event.memo', 'contains_any', ['otp']), then: { decision: 'DECLINE', reason: 'SOCIAL_ENGINEERING_SCAM', freeze: true }, stop: true });
});

// Regressions: "before this one" must not imply current-event inclusion; inclusion/exclusion clauses
// with commas stay inside the leaf; sum to never-paid payees is f.out_new_sum_90m.
const OUT = 'outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account';
const SEND = 'the number of different sending accounts that sent transfers to the same payee';
const INC_CASES = [
  [`the sum of the amounts of ${OUT} in the 30 minutes before this one is 5000 Taka or more`, L('f.out_sum_30m', 'gte', 5000)],
  [`the sum of the amounts of ${OUT} in the 30 minutes before this one, including this one, is 5000 Taka or more`, L('f.out_sum_30m_inc', 'gte', 5000)],
  [`the sum of the amounts of ${OUT} in the 60 minutes before this one, not counting this one, is 5000 Taka or more`, L('f.out_sum_60m', 'gte', 5000)],
  [`${SEND} in the 60 minutes before this one is 3 or more`, L('f.payers_60m', 'gte', 3)],
  [`${SEND} in the 60 minutes before this one, counting this one, is 3 or more`, L('f.senders_to_cp_60m', 'gte', 3)],
  [`${SEND} in the 15 minutes before this one, this one included, is 3 or more`, L('f.senders_15m', 'gte', 3)],
  ['the total of earlier transfers from the same account to payees it had never paid before in the 90 minutes before this one is 50000 Taka or more', L('f.out_new_sum_90m', 'gte', 50000)],
  [`any one of these: the amount is 5 or more, ${SEND} in the 60 minutes before this one, counting this one, is 3 or more`,
    { any: [L('event.amount', 'gte', 5), L('f.senders_to_cp_60m', 'gte', 3)] }],
];
for (const [c, when] of INC_CASES) {
  test(`parse inclusion: ${c.slice(0, 70)}`, () => assert.deepEqual(parseRuleText(H(c)).when, when));
}
