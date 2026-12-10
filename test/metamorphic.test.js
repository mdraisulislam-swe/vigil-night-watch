// Metamorphic delivery test: shuffled (within a small window) + duplicated delivery of the same
// night must give exactly the same answer per seq as in-order delivery. No expected answers needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { send } from './helpers.js';
import { sid, start, transfer, login, simSwap, card, salary, verdict, rule } from './fixtures.js';

delete process.env.LLM_API_KEY;
const RULES = [
  rule('R-1', 10, 'If the customer\'s SIM was swapped 60 minutes ago or less, and it\'s a transfer to a payee they have never paid before, decline it as an account takeover, freeze the account, and don\'t check any further rules.'),
  rule('R-2', 20, 'If the customer has failed to log in 2 or more times in the 30 minutes before this event, hold it for the analysts as an account takeover, and keep checking the rest.'),
  rule('R-3', 30, 'If the account already made 3 or more outgoing payments (transfers, MFS cash-outs, card payments or bill payments) in the 10 minutes before this one, hold it for the analysts as mule activity, and keep checking the rest.'),
];

function rng(seed) { let x = seed; return () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648; }

function makeNight(s, seed) {
  const r = rng(seed);
  const evs = [start(s, { rules: RULES, cap: 2, gap: 300 })];
  let min = 0;
  for (let seq = 2; seq <= 40; seq++) {
    min += Math.floor(r() * 3);
    const k = r();
    const cust = r() < 0.5 ? 'C-1' : 'C-2';
    const acct = cust === 'C-1' ? 'A-1' : 'A-2';
    if (k < 0.35) evs.push(transfer(s, seq, min, 1000 + Math.floor(r() * 30000), { cust, acct, first_seen: r() < 0.5 ? null : '2026-01-01', rail: r() < 0.2 ? 'INTERNAL' : 'NPSB', to: r() < 0.2 ? (acct === 'A-1' ? 'A-2' : 'A-1') : 'X-7' }));
    else if (k < 0.5) evs.push(login(s, seq, min, r() < 0.6, { cust }));
    else if (k < 0.58) evs.push(simSwap(s, seq, min, { cust }));
    else if (k < 0.75) evs.push(card(s, seq, min, 50 + Math.floor(r() * 5000), { cust, acct }));
    else if (k < 0.85) evs.push(salary(s, seq, min, 5000, { cust, acct }));
    else evs.push(verdict(s, seq, min, 2 + Math.floor(r() * (seq - 2)), r() < 0.5 ? 'FRAUD' : 'LEGIT'));
  }
  return evs;
}

const strip = (r) => ({ status: r.status, body: { ...r.body, explanation: undefined } });

for (const seed of [1, 7, 42, 99, 2026]) {
  test(`metamorphic: shuffled + duplicated delivery equals in-order delivery (seed ${seed})`, async () => {
    const a = sid();
    const base = [];
    for (const ev of makeNight(a, seed)) base.push(strip(await send(ev)));

    const b = sid();
    const evs = makeNight(b, seed);
    await send(evs[0]);
    const r = rng(seed + 1);
    const rest = evs.slice(1);
    const got = new Map();
    for (let i = 0; i < rest.length; i += 5) {
      const block = rest.slice(i, i + 5).sort(() => r() - 0.5);
      const dups = block.filter(() => r() < 0.3);
      await Promise.all([...block, ...dups].map((ev, j) => new Promise((res) => setTimeout(res, j * 5))
        .then(() => send(ev)).then((resp) => { if (!got.has(ev.seq)) got.set(ev.seq, []); got.get(ev.seq).push(strip(resp)); })));
    }
    for (let i = 1; i < evs.length; i++) {
      const answers = got.get(evs[i].seq);
      for (const ans of answers) assert.deepEqual(ans, base[i], `seq ${evs[i].seq}`);
    }
  });
}
