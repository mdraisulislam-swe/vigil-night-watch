// Money pipeline and ledger (Problem Statement §10). Operates on one session's state.
import { MONEY_IN } from './validate.js';
import { evaluate } from './engine.js';
import { dhakaHourKey } from './time.js';

export function initLedger(s, config) {
  s.avail = new Map();                 // account_id -> available balance
  for (const a of config.accounts) s.avail.set(a.account_id, a.balance);
  s.frozen = new Set();
  s.holds = new Map();                 // seq -> { account_id, amount, internalTo, open }
  s.capacityUsed = new Map();          // Dhaka hour key -> final HOLDs
  s.capacity = config.hold_capacity_per_hour;
  s.confirmedFraud = new Set();        // payee account ids
}

const explain = (decision, reasons, matched, facts) => {
  const f = Object.entries(facts).map(([k, v]) => `${k}=${v}`).join(', ');
  const by = matched.length ? `by ${matched.map((r) => r.id).join(', ')}` : 'by pipeline/default';
  return `${decision} ${by} (${reasons.join(', ')})${f ? `; facts: ${f}` : ''}.`;
};

/** §10.2 steps 1–7 for a valid, new money event. Returns the response body. */
export function processMoney(s, ev, t) {
  const acct = ev.account_id;
  const isInternal = ev.type === 'TRANSFER' && ev.rail === 'INTERNAL';

  // 1. Money coming in: always credited, even into a frozen account. No rules.
  if (MONEY_IN.has(ev.type)) {
    s.avail.set(acct, s.avail.get(acct) + ev.amount);
    return { decision: 'APPROVE', reason_codes: ['NONE'], matched_rules: [], actions: [],
      balance_after: s.avail.get(acct), facts: {}, explanation: `APPROVE: incoming ${ev.type} of ${ev.amount} credited.` };
  }
  const available = s.avail.get(acct);
  // 2. Frozen account.
  if (s.frozen.has(acct)) {
    return { decision: 'DECLINE', reason_codes: ['ACCOUNT_FROZEN'], matched_rules: [], actions: [],
      balance_after: available, facts: {}, explanation: `DECLINE: account ${acct} is frozen.` };
  }
  // 3. Funds.
  if (available < ev.amount) {
    return { decision: 'DECLINE', reason_codes: ['INSUFFICIENT_FUNDS'], matched_rules: [], actions: [],
      balance_after: available, facts: {}, explanation: `DECLINE: available ${available} is lower than ${ev.amount}.` };
  }
  // 4. Rule engine.
  const ctx = { ev, t, history: s.history, available, confirmedFraud: s.confirmedFraud };
  const r = evaluate(s.ruleset, ctx);
  let decision = r.decision;
  let reasons = r.reason_codes;
  const matchedIds = r.matched.map((x) => x.id);
  // 5. Hold capacity (only final HOLDs use capacity, per Dhaka hour of the event).
  const hour = dhakaHourKey(t);
  if (decision === 'HOLD' && (s.capacityUsed.get(hour) || 0) >= s.capacity) {
    decision = 'APPROVE';
    reasons = ['HOLD_CAPACITY_EXCEEDED'];
  }
  // 6. Freeze.
  let actions = [];
  if (decision === 'DECLINE' && r.matched.some((x) => x.then.decision === 'DECLINE' && x.then.freeze === true)) {
    actions = [{ type: 'FREEZE', account_id: acct }];
    s.frozen.add(acct);
  }
  // 7. Apply.
  if (decision === 'APPROVE') {
    s.avail.set(acct, available - ev.amount);
    if (isInternal) s.avail.set(ev.counterparty.account_id, s.avail.get(ev.counterparty.account_id) + ev.amount);
  } else if (decision === 'HOLD') {
    s.avail.set(acct, available - ev.amount);
    s.holds.set(ev.seq, { account_id: acct, amount: ev.amount, internalTo: isInternal ? ev.counterparty.account_id : null, open: true });
    s.capacityUsed.set(hour, (s.capacityUsed.get(hour) || 0) + 1);
  }
  return { decision, reason_codes: reasons, matched_rules: matchedIds, actions,
    balance_after: s.avail.get(acct), facts: r.facts, explanation: explain(decision, reasons, r.matched, r.facts) };
}

/** §10.4 analyst verdict effects. The response itself is the plain ACK. */
export function applyVerdict(s, ev) {
  const hold = s.holds.get(ev.ref_seq);
  if (hold && hold.open && ev.ref_seq < ev.seq) {
    hold.open = false;
    if (ev.verdict === 'FRAUD') {
      s.avail.set(hold.account_id, s.avail.get(hold.account_id) + hold.amount);   // released
    } else if (hold.internalTo) {
      s.avail.set(hold.internalTo, s.avail.get(hold.internalTo) + hold.amount);   // captured + credited
    }
  }
  if (ev.verdict === 'FRAUD') {
    const ref = s.eventsBySeq.get(ev.ref_seq);
    if (ref && ref.type === 'TRANSFER' && ev.ref_seq < ev.seq) s.confirmedFraud.add(ref.counterparty.account_id);
  }
}
