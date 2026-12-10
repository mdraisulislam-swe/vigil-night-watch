import { test } from 'node:test';
import assert from 'node:assert/strict';
import { send } from './helpers.js';
import { sid, start, transfer, login, simSwap, card, salary, verdict, rulesUpdate, rule, ts } from './fixtures.js';
import { compareLeaf, orderRules } from '../src/engine.js';
import { computeFeature } from '../src/features.js';
import { parseTs } from '../src/time.js';

delete process.env.LLM_API_KEY;
const HOLD20 = rule('R-H', 10, 'If the amount is 20000 Taka or more, hold it for the analysts as mule activity, and keep checking the rest.');
const DECL70 = rule('R-D', 5, 'If the amount is 70000 Taka or more, decline it as an account takeover, freeze the account, and don\'t check any further rules.');
const ok = async (ev) => { const r = await send(ev); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------- Validation ----------------
test('validation: every documented 400 code', async () => {
  const s = sid();
  await ok(start(s));
  const e = (ev) => send(ev).then((r) => [r.status, r.body.error]);
  assert.deepEqual(await e('{bad'), [400, 'MALFORMED_JSON']);
  assert.deepEqual(await e('[1,2]'), [400, 'MALFORMED_JSON']);
  assert.deepEqual(await e('"x"'), [400, 'MALFORMED_JSON']);
  const t = transfer(s, 2, 1, 100);
  assert.deepEqual(await e({ ...t, amount: undefined }), [400, 'MISSING_FIELD']);
  assert.deepEqual(await e({ ...t, amount: null }), [400, 'MISSING_FIELD']);
  assert.deepEqual(await e({ ...t, customer: { ...t.customer, home_geo: null } }), [400, 'MISSING_FIELD']);
  assert.deepEqual(await e({ ...t, amount: 0 }), [400, 'INVALID_FIELD']);
  assert.deepEqual(await e({ ...t, amount: 1.5 }), [400, 'INVALID_FIELD']);
  assert.deepEqual(await e({ ...t, amount: '100' }), [400, 'INVALID_FIELD']);
  assert.deepEqual(await e({ ...t, rail: 'SWIFT' }), [400, 'INVALID_FIELD']);
  assert.deepEqual(await e({ ...t, ts: '2026-12-10 22:30:00' }), [400, 'INVALID_FIELD']);
  assert.deepEqual(await e({ ...t, memo: 5 }), [400, 'INVALID_FIELD']);
  assert.deepEqual(await e({ ...t, type: 'WIRE' }), [400, 'UNKNOWN_TYPE']);
  assert.deepEqual(await e({ ...t, session_id: 'nope' }), [400, 'UNKNOWN_SESSION']);
  assert.deepEqual(await e({ ...t, account_id: 'A-404' }), [400, 'UNKNOWN_ACCOUNT']);
  assert.deepEqual(await e(transfer(s, 2, 1, 100, { rail: 'INTERNAL', to: 'A-404' })), [400, 'UNKNOWN_ACCOUNT']);
  // first_seen null and absent memo are valid; a 400 did not take seq 2's turn
  const { memo, ...noMemo } = t;
  const b = await ok(noMemo);
  assert.equal(b.decision, 'APPROVE');
  assert.equal(b.balance_after, 99900);
});

// ---------------- Sequencing / idempotency ----------------
test('out-of-order: seq 3 before 2 is held back and processed in order', async () => {
  const s = sid();
  await ok(start(s));
  const p3 = send(transfer(s, 3, 2, 100000));
  await sleep(20);
  const r2 = await ok(transfer(s, 2, 1, 60000));
  const r3 = (await p3).body;
  assert.equal(r2.decision, 'APPROVE');
  assert.equal(r2.balance_after, 40000);
  assert.deepEqual(r3.reason_codes, ['INSUFFICIENT_FUNDS']);
});

test('gap timeout gives up a lost seq; its late copy gets STALE_SEQ; duplicates repeat first answer', async () => {
  const s = sid();
  await ok(start(s, { gap: 100 }));
  const t0 = Date.now();
  const r3 = await ok(transfer(s, 3, 2, 1000));
  assert.ok(Date.now() - t0 >= 90, 'waited for the gap timeout');
  assert.equal(r3.balance_after, 99000);
  const late = await send(transfer(s, 2, 1, 500));
  assert.deepEqual([late.status, late.body], [409, { error: 'STALE_SEQ' }]);
  const dup = await send({ ...transfer(s, 3, 2, 1000), received_at: ts(9) });
  assert.deepEqual(dup, { status: 200, body: r3 });
  const mm = await send(transfer(s, 3, 2, 1001));
  assert.deepEqual([mm.status, mm.body], [409, { error: 'PAYLOAD_MISMATCH' }]);
});

test('duplicate while in flight awaits the same answer; mismatch in flight is 409', async () => {
  const s = sid();
  await ok(start(s, { gap: 1000 }));
  const a = send(transfer(s, 3, 2, 1000));
  const b = send(transfer(s, 3, 2, 1000));
  const c = await send(transfer(s, 3, 2, 999));
  assert.deepEqual([c.status, c.body], [409, { error: 'PAYLOAD_MISMATCH' }]);
  await ok(transfer(s, 2, 1, 1000));
  const [ra, rb] = await Promise.all([a, b]);
  assert.deepEqual(ra, rb);
  assert.equal(ra.body.balance_after, 98000); // processed exactly once
});

// ---------------- Ledger / pipeline ----------------
test('ledger: hold reserves, FRAUD releases, LEGIT captures, repeat verdict no effect, frozen account', async () => {
  const s = sid();
  await ok(start(s, { rules: [HOLD20, DECL70] }));
  const h = await ok(transfer(s, 2, 1, 30000));
  assert.deepEqual([h.decision, h.reason_codes, h.matched_rules, h.balance_after], ['HOLD', ['MULE_ACTIVITY'], ['R-H'], 70000]);
  await ok(verdict(s, 3, 2, 2, 'FRAUD'));
  const h2 = await ok(transfer(s, 4, 3, 25000, { to: 'X-1' }));
  assert.equal(h2.balance_after, 75000); // 70000 + 30000 released - 25000 reserved
  await ok(verdict(s, 5, 4, 4, 'LEGIT'));
  await ok(verdict(s, 6, 5, 4, 'FRAUD')); // already resolved: no effect
  const small = await ok(transfer(s, 7, 6, 1000));
  assert.equal(small.balance_after, 74000);
  const d = await ok(transfer(s, 8, 7, 70000));
  assert.deepEqual([d.decision, d.actions], ['DECLINE', [{ type: 'FREEZE', account_id: 'A-1' }]]);
  assert.equal(d.balance_after, 74000);
  const f = await ok(transfer(s, 9, 8, 10));
  assert.deepEqual([f.decision, f.reason_codes, f.matched_rules, f.actions], ['DECLINE', ['ACCOUNT_FROZEN'], [], []]);
  const inn = await ok(salary(s, 10, 9, 500));
  assert.deepEqual([inn.decision, inn.balance_after], ['APPROVE', 74500]); // credited even when frozen
});

test('ledger: INTERNAL transfer credits receiver on approve and on LEGIT of a hold', async () => {
  const s = sid();
  await ok(start(s, { rules: [HOLD20] }));
  await ok(transfer(s, 2, 1, 1000, { rail: 'INTERNAL', to: 'A-2' }));
  await ok(transfer(s, 3, 2, 20000, { rail: 'INTERNAL', to: 'A-2' }));
  const pre = await ok(transfer(s, 4, 3, 1, { acct: 'A-2', cust: 'C-2' }));
  assert.equal(pre.balance_after, 50999);
  await ok(verdict(s, 5, 4, 3, 'LEGIT'));
  const post = await ok(transfer(s, 6, 5, 1, { acct: 'A-2', cust: 'C-2' }));
  assert.equal(post.balance_after, 70998);
});

test('hold capacity: HOLD beyond capacity becomes APPROVE with HOLD_CAPACITY_EXCEEDED; matched_rules kept', async () => {
  const s = sid();
  await ok(start(s, { rules: [HOLD20], cap: 1 }));
  await ok(transfer(s, 2, 1, 20000));
  const r = await ok(transfer(s, 3, 2, 20000));
  assert.deepEqual([r.decision, r.reason_codes, r.matched_rules, r.balance_after], ['APPROVE', ['HOLD_CAPACITY_EXCEEDED'], ['R-H'], 60000]);
  await ok(verdict(s, 4, 3, 2, 'FRAUD')); // capacity never comes back within the hour
  const r2 = await ok(transfer(s, 5, 4, 20000));
  assert.equal(r2.decision, 'APPROVE');
  const next = await ok(transfer(s, 6, 61, 20000)); // next Dhaka hour
  assert.equal(next.decision, 'HOLD');
});

test('FRAUD verdict on a transfer marks the payee confirmed_fraud', async () => {
  const s = sid();
  const R = rule('R-CF', 1, 'If the payee has been confirmed as a fraudster by the analysts, decline it as mule activity, and don\'t check any further rules.');
  await ok(start(s, { rules: [R] }));
  const a = await ok(transfer(s, 2, 1, 100, { to: 'X-BAD' }));
  assert.equal(a.facts['counterparty.confirmed_fraud'], false);
  await ok(verdict(s, 3, 2, 2, 'FRAUD'));
  const b = await ok(transfer(s, 4, 3, 100, { to: 'X-BAD' }));
  assert.deepEqual([b.decision, b.facts['counterparty.confirmed_fraud']], ['DECLINE', true]);
});

test('RULES_UPDATE replaces rules; failed compile -> 422 takes the turn, previous rules stay', async () => {
  const s = sid();
  await ok(start(s, { rules: [HOLD20] }));
  const bad = await send(rulesUpdate(s, 2, 1, [rule('R-X', 1, 'Something with no outcome words at all.')]));
  assert.deepEqual([bad.status, bad.body], [422, { error: 'COMPILATION_FAILED' }]);
  const dup = await send(rulesUpdate(s, 2, 1, [rule('R-X', 1, 'Something with no outcome words at all.')]));
  assert.equal(dup.status, 422);
  const r = await ok(transfer(s, 3, 2, 20000));
  assert.equal(r.decision, 'HOLD'); // previous ruleset still in force
  await ok(rulesUpdate(s, 4, 3, [rule('R-A', 1, 'If the amount is 1 Taka or more, approve it with no fraud reason, and keep checking the rest.')]));
  const r2 = await ok(transfer(s, 5, 4, 20000));
  assert.deepEqual([r2.decision, r2.matched_rules, r2.reason_codes], ['APPROVE', ['R-A'], ['NONE']]);
});

// ---------------- Concurrency / isolation ----------------
test('concurrency: 30 simultaneous debits never overspend', async () => {
  const s = sid();
  await ok(start(s));
  const rs = await Promise.all(Array.from({ length: 30 }, (_, i) => send(transfer(s, i + 2, 1, 10000))));
  const approved = rs.filter((r) => r.body.decision === 'APPROVE').length;
  assert.equal(approved, 10);
  assert.ok(rs.every((r) => r.body.balance_after >= 0));
});

test('isolation: two nights with the same account ids do not interfere', async () => {
  const a = sid(), b = sid();
  await ok(start(a)); await ok(start(b));
  const [ra, rb] = await Promise.all([send(transfer(a, 2, 1, 90000)), send(transfer(b, 2, 1, 5))]);
  assert.equal(ra.body.balance_after, 10000);
  assert.equal(rb.body.balance_after, 99995);
});

// ---------------- Operators / ordering ----------------
test('operators: strict types, missing, in/not_in, contains_any NFC', () => {
  assert.equal(compareLeaf('eq', true, 1), false);
  assert.equal(compareLeaf('eq', 1, 1), true);
  assert.equal(compareLeaf('neq', undefined, 1), false);
  assert.equal(compareLeaf('neq', 'a', 1), false);
  assert.equal(compareLeaf('gte', '5', 1), false);
  assert.equal(compareLeaf('in', 'x', []), false);
  assert.equal(compareLeaf('not_in', 'x', []), true);
  assert.equal(compareLeaf('not_in', undefined, ['x']), false);
  assert.equal(compareLeaf('in', 1, ['1']), false);
  assert.equal(compareLeaf('contains_any', 'Invest BONUS now', ['bonus']), true);
  assert.equal(compareLeaf('contains_any', 'café', ['CAFÉ']), true);
  assert.equal(compareLeaf('contains_any', 'abc', ['']), true);
  assert.equal(compareLeaf('contains_any', 5, ['5']), false);
  assert.equal(compareLeaf('is_missing', undefined), true);
  assert.equal(compareLeaf('is_missing', 0), false);
  const o = orderRules([{ id: 'b', priority: 1 }, { id: 'a', priority: 1 }, { id: 'z', priority: 0 }, { id: 'c', priority: 0, enabled: false }]);
  assert.deepEqual(o.map((r) => r.id), ['z', 'a', 'b']);
});

// ---------------- Feature windows ----------------
test('feature windows: inclusive edges, current event inclusion, missing key', () => {
  const t = parseTs('2026-12-10T23:20:00+06:00');
  const mk = (type, secBefore, extra) => ({ ms: t - secBefore * 1000, ev: { type, account_id: 'A-1', customer: { id: 'C-1' }, ...extra } });
  const hist = [mk('TRANSFER', 600, { amount: 5 }), mk('CARD_TXN', 601, { amount: 7, card_id: 'K' }), mk('BILL_PAY', 0, { amount: 1 })];
  const ev = { type: 'TRANSFER', account_id: 'A-1', amount: 100, customer: { id: 'C-1' }, counterparty: { account_id: 'X' } };
  assert.equal(computeFeature('f.out_count_10m', ev, t, hist), 2);   // t-600s counts, t-601s does not
  assert.equal(computeFeature('f.out_sum_15m', ev, t, hist), 13);
  assert.equal(computeFeature('f.out_sum_30m_inc', ev, t, hist), 113);
  assert.equal(computeFeature('f.tr_max_60m', ev, t, hist), 5);
  assert.equal(computeFeature('f.cash_max_45m', ev, t, hist), undefined);
  assert.equal(computeFeature('f.mins_since_out', ev, t, hist), 0);
  assert.equal(computeFeature('f.card_30m', ev, t, hist), undefined); // current event has no card_id -> missing
  assert.equal(computeFeature('f.senders_15m', ev, t, []), 1);       // current counts
  assert.equal(computeFeature('f.payers_60m', ev, t, []), 0);
});

test('facts: only facts of enabled rules, never event.*, null when missing (Night 0 shape)', async () => {
  const s = sid();
  const R = rule('R-1', 1, 'If the customer\'s SIM was swapped 60 minutes ago or less, and the amount is 1 Taka or more, hold it for the analysts as an account takeover, and keep checking the rest.');
  await ok(start(s, { rules: [R, rule('R-OFF', 2, 'If the customer has failed to log in 2 or more times in the 20 minutes before this event, decline it as an account takeover, and don\'t check any further rules.', false)] }));
  const r = await ok(transfer(s, 2, 1, 5));
  assert.deepEqual(r.facts, { 'f.mins_since_sim_swap': null });
  await ok(simSwap(s, 3, 2));
  await ok(login(s, 4, 3, false));
  const r2 = await ok(transfer(s, 5, 10, 5));
  assert.deepEqual([r2.decision, r2.facts], ['HOLD', { 'f.mins_since_sim_swap': 8 }]);
  const c = await ok(card(s, 6, 11, 5));
  assert.equal(c.decision, 'HOLD');
});
