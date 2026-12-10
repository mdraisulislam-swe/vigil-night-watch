// Deterministic fallback compiler for rule texts (used when no LLM key is set, or the LLM fails).
// It relies on the desk's published conventions (Rule Language §1.7). It does NOT understand
// arbitrary English: a phrase it cannot link to a keyword becomes a leaf on an undefined fact
// (which reads as missing), so the rest of the ruleset still compiles.
import { parseOutcome } from './verify.js';

const OUTKINDS = /\(?\s*(?:a |the )?transfers?,\s*(?:an? )?MFS cash-outs?,\s*(?:a )?card payments?,?\s*or\s*(?:a )?bill payments?\s*\)?/gi;

const SEGMENTS = [['STUDENT', /student/i], ['SALARIED', /salaried/i], ['BUSINESS', /business/i],
  ['ELDERLY', /elderly/i], ['EXPAT_FAMILY', /expat/i], ['GENERAL', /general/i]];

function protect(text) {
  const q = [];
  let t = text.replace(/[“”]/g, '"').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  t = t.replace(/"([^"]*)"/g, (_, s) => { q.push(s); return ` QQ${q.length - 1}QQ `; });
  t = t.replace(OUTKINDS, ' OUTKINDS ');
  t = t.replace(/\bor\s+(more|less|fewer|older)\b/gi, 'OR_$1');
  // Fixed §1.7 phrases and noun phrases that contain "or"/"," but are one unit (must not be split).
  t = t.replace(/\bmissing\s+or\s+null\b/gi, 'MISSING_OR_NULL');
  // Exclusion qualifiers say the default (current event not counted): drop them.
  t = t.replace(/,?\s*(?:(?:the\s+)?(?:current|this)\s+(?:one|event|payment|transfer)\s+(?:is\s+)?not\s+(?:included|counted)|(?:not\s+counting|excluding|without)\s+(?:the\s+)?(?:current|this)\s+(?:one|event|payment|transfer))(?:\s*,(?=\s*(?:is|are|was|were|has|have|reaches|totals?|comes|equals)\b))?/gi, ' ');
  // Current-event inclusion qualifiers belong to the feature phrase: drop the comma so they are not split off.
  t = t.replace(/,\s*((?:including|counting|with|plus)\s+(?:the\s+)?(?:current|this)\s+(?:one|event|payment|transfer)|(?:the\s+)?(?:current|this)\s+(?:one|event|payment|transfer)\s+(?:included|counted|(?:also\s+)?counts?))(?:\s*,(?=\s*(?:is|are|was|were|has|have|reaches|totals?|comes|equals)\b))?/gi, ' $1');
  t = t.replace(/\bcontains\s+any\s+of\s+(?:these|the\s+following)\s*,?\s*(?:while\s+)?ignoring\s+case\s*:?/gi, ' CONTAINS_ANY ');
  t = t.replace(/\bcontains\s+any\s+of\s+(?:these|the\s+following)\s*:/gi, ' CONTAINS_ANY ');
  t = t.replace(/\s*,?\s*which\s+is\s+(?:never|always)\s+true\b/gi, '');
  t = t.replace(/\b(transfers?|logins?|MFS\s+cash-outs?|city|town)\s+or\s+(transfers?|logins?|MFS\s+cash-outs?|district)\b/gi,
    (_, a, b) => `${a.replace(/\s+/g, '_')}_or_${b.replace(/\s+/g, '_')}`);
  // Lists of quoted values: A, B or C / A and B
  const lists = [];
  t = t.replace(/QQ\d+QQ(?:\s*(?:,\s*(?:or\s+|and\s+)?|\s+or\s+|\s+and\s+)QQ\d+QQ)+/g, (m) => {
    lists.push([...m.matchAll(/QQ(\d+)QQ/g)].map((x) => q[+x[1]]));
    return ` LL${lists.length - 1}LL `;
  });
  // Lists of numbers after "is one of / is none of (these)": 5, 10 or 20
  t = t.replace(/(\b(?:one|none)\s+of(?:\s+these)?\s*:?\s*)(-?\d+(?:\s*(?:,\s*(?:or\s+|and\s+)?|\s+or\s+|\s+and\s+)-?\d+)+)/gi, (_, head, m) => {
    lists.push([...m.matchAll(/-?\d+/g)].map((x) => +x[0]));
    return `${head} LL${lists.length - 1}LL `;
  });
  return { t: t.replace(/\s+/g, ' ').trim(), q, lists };
}

const OUTCOME_RES = [
  /\b(?:then\s+)?(?:approve|hold|decline)\s+(?:it|this|the\s+(?:payment|event|transaction))(?:\s+for\s+(?:the\s+)?analysts)?/gi,
  /\bas\s+(?:an?\s+)?(?:account[\s-]+takeover|mule\s+activity|social[\s-]+engineering\s+scam|card\s+testing|dormant\s+reactivation)/gi,
  /\bwith\s+no\s+fraud\s+reason/gi,
  /,?\s*(?:and\s+)?freeze\s+the\s+account/gi,
  /,?\s*(?:and\s+)?(?:(?:don't|do not)\s+check\s+any\s+(?:further|more)\s+rules?|keep\s+checking\s+the\s+rest)/gi,
  /\bonce\s+(?:that|this|it)\s+matches,?/gi,
];

function conditionText(t) {
  let c = t;
  for (const re of OUTCOME_RES) c = c.replace(re, ' ');
  c = c.replace(/\b(?:when|if)\s+(?:\w+\s+)?(?:things?|conditions?)\s+(?:all\s+)?(?:come\s+together|hold|are\s+met|apply)\s*:/i, ' all of these: ');
  c = c.replace(/\b(\w+)\s+things?\s+(?:come\s+together|are\s+true|all\s+hold)\s*:/i, ' all of these: ');
  c = c.replace(/\s+/g, ' ').replace(/^[\s,.:;]*(?:if|when)\b/i, '').replace(/[\s,.;:]+$/g, '').replace(/\bthen\s*$/i, '');
  c = c.replace(/^[\s,]*(?:and\s+)?/, '').replace(/[\s,]+(?:and|then)?[\s,.]*$/i, '').trim();
  return c;
}

function splitTop(s, word) {
  // split on ", and" / " and " (or "or") but not inside "between" etc.; keep "either ... or" groups intact.
  const parts = [];
  const re = word === 'and' ? /\s*(?:,\s*and\s+|,\s*|\s+and\s+|;\s*)/gi : /\s*(?:,\s*or\s+|\s+or\s+)/gi;
  let depth = 0, last = 0, m;
  const tokens = [];
  while ((m = re.exec(s))) tokens.push([m.index, m[0].length]);
  for (const [i, len] of tokens) {
    const seg = s.slice(last, i);
    depth += (seg.match(/\b(?:either|both)\b/gi) || []).length;
    if (word === 'and' && depth > 0) {
      // the "and" belongs to a "both..and"; consume one level
      if (/\bboth\b/i.test(s.slice(0, i)) && /,/.test(s.slice(i, i + len)) === false) { depth--; continue; }
    }
    if (word === 'and' && /\beither\b/i.test(seg) && !/\bor\b/i.test(seg)) continue;
    parts.push(s.slice(last, i));
    last = i + len;
  }
  parts.push(s.slice(last));
  return parts.map((p) => p.trim()).filter(Boolean);
}

// Split a group body into its items. Commas always separate items; the group's own joining word
// ("and" for all, "or" for any) separates items unless it closes a pending inner "both ... and" /
// "either ... or"; the other word never splits at this level (§1.7: no bare "A and B or C").
function splitList(s, kind) {
  const re = /\s*,\s*(?:and|or)\s+|\s*,\s*|\s+and\s+|\s+or\s+|\s*;\s*/gi;
  const parts = [];
  let last = 0, scanned = 0, both = 0, either = 0, m;
  while ((m = re.exec(s))) {
    const seg = s.slice(scanned, m.index);
    both += (seg.match(/\bboth\b(?!\s+of\b)/gi) || []).length;
    either += (seg.match(/\beither\b/gi) || []).length;
    scanned = m.index + m[0].length;
    const w = /\band\b/i.test(m[0]) ? 'and' : /\bor\b/i.test(m[0]) ? 'or' : 'comma';
    if (w === 'or' && either > 0) { either--; continue; }
    if (w === 'and' && both > 0) { both--; continue; }
    if (either > 0 || both > 0) continue; // comma inside an inner pair
    if (w !== 'comma' && w !== kind) continue;
    parts.push(s.slice(last, m.index));
    last = m.index + m[0].length;
  }
  parts.push(s.slice(last));
  return parts.map((p) => p.trim()).filter(Boolean);
}

function parseGroup(s, ctx) {
  s = s.trim().replace(/^(?:and|,|:)\s*/i, '').replace(/[\s,.;:]+$/, '');
  s = s.replace(/^on\s+top\s+of\s+(?:both|all)\s+(?:of\s+)?(?:those|these|that)\s*,?\s*/i, '');
  let m;
  if ((m = /^it\s+is\s+not\s+the\s+case\s+that\s+(.*)$/i.exec(s))) return { not: parseGroup(m[1], ctx) };
  if (/^all\s+of\s+an\s+empty\s+list\s+of\s+conditions/i.test(s)) return { all: [] };
  if (/^(?:any|one)\s+of\s+an\s+empty\s+list\s+of\s+conditions/i.test(s)) return { any: [] };
  if ((m = /^(?:all\s+of\s+these|all\s+of\s+the\s+following)\s*:?\s*(.*)$/i.exec(s))) return { all: splitList(m[1], 'and').map((x) => parseGroup(x, ctx)) };
  if ((m = /^(?:any\s+one\s+of\s+these|any\s+of\s+these|at\s+least\s+one\s+of\s+these)\s*:?\s*(.*)$/i.exec(s))) return { any: splitList(m[1], 'or').map((x) => parseGroup(x, ctx)) };
  if ((m = /^either\s+(.*)$/i.exec(s))) return { any: splitTop(m[1], 'or').map((x) => parseGroup(x, ctx)) };
  if ((m = /^both\s+(.*)$/i.exec(s))) return { all: splitTop(m[1], 'and').map((x) => parseGroup(x, ctx)) };
  const ands = splitTop(s, 'and');
  if (ands.length > 1) return { all: ands.map((x) => parseGroup(x, ctx)) };
  const ors = splitTop(s, 'or');
  if (ors.length > 1 && !/\bLL\d+LL\b/.test(s)) return { any: ors.map((x) => parseGroup(x, ctx)) };
  return parseLeaf(s, ctx);
}

const win = (s) => { const m = /(\d+)\s+minutes?\s+before/i.exec(s); return m ? +m[1] : null; };

// Inclusion of the current event, read with the window phrase ("... minutes before this one") removed.
const INC = /\bthis one\b|\bthis (?:event|payment|transfer)\b|\bcurrent\b|\bincluding\b|\bcounting\b|\bincluded\b/;
function pickFact(s) {
  const l = s.toLowerCase();
  const lInc = l.replace(/minutes?\s+before\s+(?:this|the\s+current)\s+(?:one|event|payment|transfer)/g, ' ');
  // A memo of an earlier payment is a memo feature, never a count of payments.
  if (/memo/.test(l) && /\b(?:last|latest|previous|earlier)\b/.test(l)) {
    if (/cash-?out/.test(l)) return 'f.last_out_memo';
    if (/transfer/.test(l) && !/outgoing|card|bill/.test(l)) return 'f.last_memo';
    return null;
  }
  const w = win(s);
  const out = /OUTKINDS|outgoing payments?/i.test(s);
  if (/\bsim\b/.test(l)) return 'f.mins_since_sim_swap';
  if (/fail/.test(l) && /log/.test(l)) {
    if (/device/.test(l) && w === 30) return 'f.dev_fail_30m';
    if (/\bsince\b|\bago\b|last failed|latest failed/.test(l) && w === null) return 'f.mins_since_fail';
    if (w === 25) return 'f.failed_25m';
    if ([20, 30, 45, 60].includes(w)) return `f.failed_logins_${w}m`;
  }
  if (/log(ged)?\s*in/.test(l) && /success/.test(l)) return 'f.mins_since_login';
  if (/password|reset/.test(l)) return /method|how|by\s+QQ|reset\s+(?:by|through|via)/.test(l) ? 'f.last_reset_method' : 'f.mins_since_reset';
  if (/device/.test(l) && /chang|switch|moved/.test(l)) return /new device|which device|device id/.test(l) ? 'f.new_device' : 'f.mins_since_device_change';
  if (/beneficiar|saved .*payee|added .*payee|payee .*added/.test(l)) return 'counterparty.mins_since_beneficiary_add';
  if (/\b(?:sum|total)\b|add(?:s|ed)? up|altogether/.test(l) && /transfer/.test(l) && /never|new payee|not paid|first[ _]seen|first time/.test(l)) return 'f.out_new_sum_90m';
  if (/never (?:been )?paid|not (?:been )?paid(?: .*)? before|paid(?: .*)? before|new payee|payee (?:is|was) new|first time/.test(l) && !/days/.test(l)) return 'counterparty.is_new';
  if (/first paid|days/.test(l) && /payee|paid/.test(l)) return 'counterparty.first_seen_days';
  if (/confirmed|fraudster/.test(l)) return 'counterparty.confirmed_fraud';
  if (/different (?:sending )?accounts|different senders|senders|accounts (?:have )?sent/.test(l)) {
    const inc = INC.test(lInc);
    if (w === 15) return 'f.senders_15m';
    if (w === 30) return 'f.cp_senders_30m';
    if (w === 60) return inc ? 'f.senders_to_cp_60m' : 'f.payers_60m';
  }
  if (/agents?/.test(l) && /different/.test(l)) return 'f.agents_90m';
  if (/device/.test(l) && /10000/.test(l)) return 'f.dev_big_60m';
  if (/cash-?outs?/.test(l) && !out) {
    if (/largest|biggest|highest|max/.test(l)) return 'f.cash_max_45m';
    if (/customer/.test(l) && w === 60) return 'f.cash_count_60m';
    if (w === 10) return 'f.cashouts_10m';
    if (w === 60) return 'f.cash_count_60m';
  }
  if (/card/.test(l) && !out && /payments?|charges?|used/.test(l) && !/merchant/.test(l)) {
    if (/largest|biggest|highest|max/.test(l)) return w === 120 ? 'f.card_max_120m' : 'f.card_max_30m';
    if (/100 taka or less|at most 100|small/.test(l)) return 'f.small_card_10m';
    if (w === 5) return 'f.card_cnt_5m';
    if (w === 10) return 'f.card_count_10m';
    if (w === 15) return 'f.card_txn_15m';
    if (w === 30) return 'f.card_30m';
  }
  if (/bill payments?/.test(l) && !out && w === 20) return 'f.bills_20m';
  if (/different devices/.test(l)) return 'f.devices_60m';
  if (/different customers|different people/.test(l)) return 'f.dev_people_60m';
  if (/device/.test(l) && /10000/.test(l)) return 'f.dev_big_60m';
  if (out) {
    if (/\bsince\b|\bago\b/.test(l) && w === null) return 'f.mins_since_out';
    if (/sum|total|add(?:s|ed)? up|altogether|worth|amounts?/.test(l)) {
      if (INC.test(lInc) && w === 30) return 'f.out_sum_30m_inc';
      if ([15, 30, 60, 90].includes(w)) return `f.out_sum_${w}m`;
    }
    if (w === 60) return 'f.out_cnt_60m';
    if ([10, 15, 20, 25, 30].includes(w)) return `f.out_count_${w}m`;
  }
  if (/never paid|first_seen/.test(l) && /sum|total/.test(l)) return 'f.out_new_sum_90m';
  if (/largest|biggest|highest/.test(l) && /transfer/.test(l)) return 'f.tr_max_60m';
  if (/logins?[ _]or[ _]transfers?|transfers?[ _](?:and|or)[ _]logins?/.test(l)) return 'f.cust_amt_60m';
  if (/memo/.test(l)) {
    if (/last|latest|previous|earlier/.test(l)) return /cash-?out/.test(l) ? 'f.last_out_memo' : 'f.last_memo';
    return 'event.memo';
  }
  if (/percent|%|monthly average|average monthly/.test(l) && /amount|payment/.test(l) && /percent|%/.test(l)) return 'txn.amount_pct_of_monthly_avg';
  if (/average monthly|monthly average/.test(l)) return 'event.customer.avg_monthly_out';
  if (/balance|could still spend|available/.test(l)) return 'account.balance';
  if (/\bhour\b|o'clock|clock/.test(l)) return 'txn.hour';
  if (/home|usual/.test(l) && /(city|district|geo|place|town)/.test(l)) {
    // "the event city or district is the customer's usual city or district" compares two places: txn.geo_is_home.
    const places = (l.match(/city|district|geo\b|place|town/g) || []).length;
    return (/home/.test(l) && /made|happen|from|in/.test(l)) || /\bevent\b|\bpayment\b|\btransfer\b|\bwhere\b|\bmade\b/.test(l) || places > 2 ? 'txn.geo_is_home' : 'event.customer.home_geo';
  }
  if (/\brail\b|sent by|sent over|sent via|over (?:NPSB|BEFTN|RTGS)|internal/i.test(s)) return 'event.rail';
  if (/aged|age band|years old/.test(l)) return 'event.customer.age_band';
  if (/segment/.test(l) || SEGMENTS.some(([, re]) => re.test(l))) return 'event.customer.segment';
  if (/account was opened|account age|days old|opened/.test(l)) return 'event.customer.account_age_days';
  if (/last active|inactive|dormant|last activity/.test(l)) return 'event.customer.last_active_days';
  if (/merchant/.test(l) && /countr/.test(l)) return 'event.merchant.country';
  if (/merchant/.test(l) && /sells|category|kind/.test(l)) return 'event.merchant.category';
  if (/merchant/.test(l)) return 'event.merchant.id';
  if (/online|point of sale|\bpos\b|entry mode|how the card was used|in[- ]person/.test(l)) return 'event.entry_mode';
  if (/biller|kind of bill|bill category/.test(l)) return 'event.biller_category';
  if (/remittance/.test(l) && /countr|from/.test(l)) return 'event.source_country';
  if (/salary/.test(l) && /paid|source|who/.test(l)) return 'event.source';
  if (/agent/.test(l)) return 'event.agent_id';
  if (/(?:payee|counterparty|recipient|receiver)'?s?\s+bank|bank of the (?:payee|counterparty|recipient)/.test(l)) return 'event.counterparty.bank';
  if (/(?:payee|counterparty|recipient|receiver)'?s?\s+name|name of the (?:payee|counterparty|recipient)|named/.test(l)) return 'event.counterparty.name';
  if (/(?:payee|counterparty|recipient|receiver)'?s?\s+account|payee account/.test(l)) return 'event.counterparty.account_id';
  if (/\bcard\b/.test(l)) return 'event.card_id';
  if (/\bdevice\b/.test(l)) return 'event.device_id';
  // A country is never a city or district: only merchant / remittance countries exist (RL §2).
  if (/countr/.test(l) && !/remittance/.test(l)) return null;
  if (/\bcity\b|district|\btown\b|\bgeo\b|place|location|made from|made in/.test(l)) return 'event.geo';
  if (/amount|taka/.test(l)) return 'event.amount';
  if (/type of event|event type|kind of event/.test(l)) return 'event.type';
  return null;
}

const ENUM_FACTS = new Set(['event.rail', 'event.customer.segment', 'event.customer.age_band', 'event.entry_mode']);
const BOOL_FACTS = new Set(['counterparty.is_new', 'counterparty.confirmed_fraud', 'txn.geo_is_home', 'event.success']);

function explicitValue(s, ctx) {
  let m;
  if ((m = /the\s+number\s+(-?\d+)/i.exec(s))) return { v: +m[1] };
  if ((m = /the\s+string\s+QQ(\d+)QQ/i.exec(s))) return { v: ctx.q[+m[1]] };
  if ((m = /QQ(\d+)QQ/.exec(s))) return { v: ctx.q[+m[1]] };
  if (/\bnull\b/i.test(s)) return { v: null };
  if (/\btrue\b/i.test(s)) return { v: true };
  if (/\bfalse\b/i.test(s)) return { v: false };
  return null;
}

function enumValue(fact, s) {
  const l = s.toLowerCase();
  if (fact === 'event.rail') { const m = /\b(NPSB|BEFTN|RTGS|INTERNAL)\b/i.exec(s); return m ? m[1].toUpperCase() : null; }
  if (fact === 'event.customer.segment') { const f = SEGMENTS.find(([, re]) => re.test(l)); return f ? f[0] : null; }
  if (fact === 'event.customer.age_band') {
    if (/60\s*(?:\+|or_(?:more|older)|years?\s+(?:old\s+)?or_(?:more|older))/.test(l) || /(?:at least|over the age of)\s+60/.test(l)) return '60+';
    const m = /(18|26|36|46)\s*(?:-|to|and)\s*(25|35|45|59)/.exec(l); return m ? `${m[1]}-${m[2]}` : null;
  }
  if (fact === 'event.entry_mode') return /online|internet|e-?commerce/.test(l) ? 'ONLINE' : /point of sale|\bpos\b|in[- ]person|in a shop|at a shop|terminal/.test(l) ? 'POS' : null;
  return null;
}

function parseLeaf(raw, ctx) {
  let s = raw.trim();
  let m;
  const listM = /LL(\d+)LL/.exec(s);
  const fact = pickFact(s) || `undefined.${s.slice(0, 40).replace(/\W+/g, '_')}`;
  const neg = /\bis\s+not\s+equal\s+to\b|\bsomething\s+other\s+than\b/i.test(s);

  if (/MISSING_OR_NULL|is\s+missing\s+or\s+null|missing or null/i.test(s)) return { fact, op: 'is_missing', value: null };
  if (/one\s+of\s+an\s+empty\s+list/i.test(s)) return { fact, op: /none\s+of/i.test(s) ? 'not_in' : 'in', value: [] };
  if (/empty\s+list/i.test(s) && /contains|CONTAINS_ANY/i.test(s)) return { fact, op: 'contains_any', value: [] };
  if (/contains\s+any\s+of|CONTAINS_ANY/i.test(s)) {
    const vals = listM ? ctx.lists[+listM[1]] : [...s.matchAll(/QQ(\d+)QQ/g)].map((x) => ctx.q[+x[1]]);
    return { fact, op: 'contains_any', value: vals };
  }
  if ((m = /\bis\s+(one|none)\s+of\b/i.exec(s))) {
    let vals = listM ? ctx.lists[+listM[1]] : [...s.matchAll(/QQ(\d+)QQ/g)].map((x) => ctx.q[+x[1]]);
    if (!vals.length) vals = [...s.slice(m.index).matchAll(/-?\d+/g)].map((x) => +x[0]);
    if (!vals.length && ENUM_FACTS.has(fact) && enumValue(fact, s)) { /* plain-word enum, e.g. "one of the elderly customers" */ } else return { fact, op: m[1].toLowerCase() === 'one' ? 'in' : 'not_in', value: vals };
  }
  // A protected list with "one of" / "none of" but no leading "is" ("made in one of these: ...") is still in / not_in.
  if ((m = /\b(one|none)\s+of\b(?:\s+these)?\s*:?\s*(?:LL\d+LL|QQ\d+QQ)/i.exec(s))) {
    const vals = listM ? ctx.lists[+listM[1]] : [...s.matchAll(/QQ(\d+)QQ/g)].map((x) => ctx.q[+x[1]]);
    return { fact, op: m[1].toLowerCase() === 'one' ? 'in' : 'not_in', value: vals };
  }
  // remove window phrase so its number is not taken as the threshold
  let sNoWin = s.replace(/\bin\s+the\s+(?:last\s+)?\d+\s+minutes?\s+before\s+(?:this|the\s+current)\s+(?:one|event|payment)?/gi, ' ')
    .replace(/\b\d+\s+minutes?\s+before\s+(?:this|the\s+current)\s+(?:one|event|payment)?/gi, ' ');
  if (fact === 'f.dev_big_60m') sNoWin = sNoWin.replace(/(?:with\s+)?(?:an?\s+)?amounts?\s+(?:of\s+)?(?:at\s+least\s+10000|10000(?:\s+taka)?\s+OR_more)(?:\s+taka)?/i, ' ');
  if (fact === 'f.small_card_10m') sNoWin = sNoWin.replace(/(?:of\s+)?(?:100(?:\s+taka)?\s+OR_less|no\s+more\s+than\s+100(?:\s+taka)?|at\s+most\s+100)/i, ' ');
  const unit = '(?:\\s*(?:taka|minutes?(?:\\s+ago)?|days?(?:\\s+ago)?|times?|payments?|percent|%))?';
  const num = '(?:the\\s+number\\s+)?(-?\\d+)';   // "less than the number 30" keeps its operator
  const cmp = [
    ['gte', new RegExp(`${num}${unit}\\s+OR_more`, 'i')], ['gte', new RegExp(`at\\s+least\\s+${num}`, 'i')],
    ['lte', new RegExp(`${num}${unit}\\s+OR_(?:less|fewer)`, 'i')], ['lte', new RegExp(`no\\s+more\\s+than\\s+${num}`, 'i')],
    ['gt', new RegExp(`more\\s+than\\s+${num}`, 'i')], ['lt', new RegExp(`(?:less|fewer)\\s+than\\s+${num}`, 'i')],
  ];
  if (ENUM_FACTS.has(fact) && !/QQ\d+QQ/.test(s)) {
    const en0 = enumValue(fact, s);
    if (en0) return { fact, op: neg || /\bnot\b|other than/i.test(s) ? 'neq' : 'eq', value: en0 };
  }
  const ev = explicitValue(sNoWin, ctx);
  if (!(ev && typeof ev.v !== 'number' && ev.v !== null && typeof ev.v !== 'boolean')) {
    for (const [op, re] of cmp) if ((m = re.exec(sNoWin))) return { fact, op, value: +m[1] };
  }
  if (ev) return { fact, op: neg ? 'neq' : 'eq', value: ev.v };
  const en = enumValue(fact, s);
  if (en) return { fact, op: neg || /\bnot\b|other than/i.test(s) ? 'neq' : 'eq', value: en };
  if (BOOL_FACTS.has(fact)) {
    let v = true;
    if (fact === 'counterparty.is_new') v = !/\b(?:has|have|had)\s+(?:already\s+)?(?:been\s+)?paid\b|\bnot\s+new\b|\bknown\b/i.test(s) || /never/i.test(s);
    else if (/\bnot\b|\bnever\b|\bisn't\b|\baway\b|\boutside\b|\bfailed\b/i.test(s)) v = false;
    return { fact, op: neg ? 'neq' : 'eq', value: v };
  }
  if ((m = /(?:is|equals?|exactly|of|to)\s+(-?\d+)/i.exec(sNoWin))) return { fact, op: neg ? 'neq' : 'eq', value: +m[1] };
  // A lone number with no comparison word is equality ("first seen 0 days ago").
  if (!fact.startsWith('undefined.') && (m = /(?:^|\s)(-?\d+)(?:\s|$)/.exec(sNoWin))) return { fact, op: neg ? 'neq' : 'eq', value: +m[1] };
  return { fact, op: 'eq', value: true };
}

/** Parse a rule text into { when, then, stop }. */
export function parseRuleText(text) {
  const o = parseOutcome(text);
  if (!o.decision) throw new Error('parser: no decision word');
  const ctx = protect(text);
  const cond = conditionText(ctx.t);
  const when = cond ? parseGroup(cond, ctx) : { all: [] };
  return {
    when,
    then: { decision: o.decision, reason: o.reason || 'NONE', freeze: o.decision === 'DECLINE' && o.freeze },
    stop: o.stop === true,
  };
}
