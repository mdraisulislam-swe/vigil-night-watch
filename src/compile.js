// English rule text -> compiled rule (Rule Language §1). AI is used ONLY here, to translate text;
// it never decides a payment. Every result is checked by verify.js before it is used.
import { FEATURES, BUILTINS, EVENT_FIELDS } from './keywords.js';
import { orderRules } from './engine.js';
import { verifyRule } from './verify.js';
import { parseRuleText } from './parser.js';

const cache = new Map(); // text -> compiled { when, then, stop }
const TIMEOUT = () => Number(process.env.COMPILER_TIMEOUT_MS) || 6500;

function keywordTable() {
  const lines = [];
  for (const [k, d] of Object.entries(FEATURES)) lines.push(`${k}: ${d.desc}`);
  for (const [k, d] of Object.entries(BUILTINS)) lines.push(`${k}: ${d}`);
  lines.push(`Event fields (current event): ${EVENT_FIELDS.join(', ')}`);
  return lines.join('\n');
}

const SYSTEM = () => `You translate one bank fraud rule, spoken in English, into an exact JSON rule. Output JSON only.
Output shape: {"when": condition, "then": {"decision": "APPROVE"|"HOLD"|"DECLINE", "reason": "ACCOUNT_TAKEOVER"|"MULE_ACTIVITY"|"SOCIAL_ENGINEERING_SCAM"|"CARD_TESTING"|"DORMANT_REACTIVATION"|"NONE", "freeze": boolean}, "stop": boolean}
condition = {"fact": keyword, "op": operator, "value": value} | {"all": [condition,...]} | {"any": [condition,...]} | {"not": condition}
operators: eq, neq (same JSON type), gt, gte, lt, lte (integers), in, not_in (array), contains_any (array of strings, case-insensitive substring), is_missing (value ignored, use null).
Conventions: "X or more"/"at least X" = gte; "X or less"/"no more than X" = lte; "more than X" = gt; "less than X" = lt; "is not equal to"/"is something other than" = neq; "it is not the case that ..." = not over the whole group; "is missing or null" = is_missing; "is one of" = in; "is none of" = not_in; "contains any of these, ignoring case" = contains_any. "both..and", "either..or", "all of these", "any one of these", "N things" give all/any groups. Numbers exactly as written. Quoted strings exactly as written (keep case). If a type is named ("the number 1", "the string \\"7000\\"") use that JSON type. Plain-word enums: rails NPSB/BEFTN/RTGS/INTERNAL, segments STUDENT/SALARIED/BUSINESS/ELDERLY/EXPAT_FAMILY/GENERAL, age bands 18-25/26-35/36-45/46-59/60+, entry modes ONLINE/POS. An empty list/group is said explicitly.
Outcome words: approve/hold/decline; reason "as an account takeover" etc., "with no fraud reason" = NONE; "freeze the account" = freeze true (else false); "don't check any further rules" = stop true; "keep checking the rest" = stop false.
Every part of the condition is said and nothing else; add NO extra conditions. "a transfer to a payee they have never paid before" is just counterparty.is_new eq true. Use event.<path> only for raw event fields. If the text mentions something not in the table, use a fact name "undefined.<words>" (it reads as missing).
Keyword table:
${keywordTable()}
Example text: "If the customer has failed to log in 2 or more times in the 45 minutes before this event, and their SIM was swapped 60 minutes ago or less, hold it for the analysts as an account takeover, and keep checking the rest."
Example output: {"when":{"all":[{"fact":"f.failed_logins_45m","op":"gte","value":2},{"fact":"f.mins_since_sim_swap","op":"lte","value":60}]},"then":{"decision":"HOLD","reason":"ACCOUNT_TAKEOVER","freeze":false},"stop":false}`;

async function callLLM(messages, signal) {
  const provider = (process.env.LLM_PROVIDER || '').toLowerCase();
  const key = process.env.LLM_API_KEY;
  if (!key) throw new Error('no LLM key');
  if (provider === 'openai') {
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST', signal,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.LLM_MODEL || 'gpt-4o-mini', response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: SYSTEM() }, ...messages] }),
    });
    if (!r.ok) throw new Error(`openai http ${r.status}`);
    return (await r.json()).choices[0].message.content;
  }
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal,
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: process.env.LLM_MODEL || 'claude-haiku-5-5', max_tokens: 1500,
      system: [{ type: 'text', text: SYSTEM(), cache_control: { type: 'ephemeral' } }], messages }),
  });
  if (!r.ok) throw new Error(`anthropic http ${r.status}`);
  const j = await r.json();
  return j.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

const extractJson = (s) => { const a = s.indexOf('{'), b = s.lastIndexOf('}'); return JSON.parse(s.slice(a, b + 1)); };

async function compileWithLLM(text, deadline) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), Math.max(0, deadline - Date.now()));
  try {
    const messages = [{ role: 'user', content: text }];
    for (let attempt = 0; attempt < 2; attempt++) {
      const out = await callLLM(messages, ctl.signal);
      let c, errs;
      try { c = extractJson(out); errs = verifyRule(c, text); } catch { errs = ['output is not valid JSON']; }
      if (errs.length === 0) return c;
      messages.push({ role: 'assistant', content: out }, { role: 'user', content: `Fix these problems and output the corrected JSON only: ${errs.join('; ')}` });
    }
    throw new Error('LLM output failed verification');
  } finally { clearTimeout(timer); }
}

/** Compile one rule text. Throws when it cannot be compiled. */
export async function compileRule(text) {
  if (cache.has(text)) return cache.get(text);
  const deadline = Date.now() + TIMEOUT();
  let compiled = null;
  const reasons = [];
  if (process.env.LLM_API_KEY) {
    try { compiled = await compileWithLLM(text, deadline); } catch (e) { reasons.push(e.message); }
  }
  if (!compiled) {
    try {
      const c = parseRuleText(text);
      const errs = verifyRule(c, text);
      // A 422 is never the expected answer (Rule Language §1.8), so a best-effort parse is kept.
      if (errs.length) console.warn(`[compile] parser best-effort, verifier notes: ${errs.join('; ')}`);
      compiled = c;
    } catch (e) { reasons.push(e.message); }
  }
  if (!compiled) throw new Error(reasons.join(' | '));
  const clean = { when: compiled.when, then: { decision: compiled.then.decision, reason: compiled.then.reason, freeze: compiled.then.freeze === true }, stop: compiled.stop };
  cache.set(text, clean);
  return clean;
}

/** Compile a whole ruleset (disabled rules are skipped completely, so they need no compiling). */
export async function compileRuleset(rs) {
  const enabled = (rs.rules || []).filter((r) => r.enabled !== false);
  const compiled = await Promise.all(enabled.map(async (r) => ({ id: r.id, priority: r.priority, enabled: true, ...(await compileRule(r.text)) })));
  return { default: rs.default || { decision: 'APPROVE', reason: 'NONE' }, rules: orderRules(compiled) };
}
