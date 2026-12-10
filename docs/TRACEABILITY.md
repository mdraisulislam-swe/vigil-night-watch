# Requirements traceability

Spec references: PS = Problem Statement, RL = Rule Language. Status reflects tests actually run (`npm test`).

| Requirement | Spec | Module | Test | Status |
|---|---|---|---|---|
| GET /health → 200 `{"status":"ok"}` | PS §5 | server.js | live-replay.js | ✅ local |
| POST /decide, raw body parse, non-object → MALFORMED_JSON | PS §5, §8.4 | server.js, session.js | core: validation | ✅ |
| Required fields per type, null = missing (except `first_seen`), `memo` optional | PS §7.3–7.6, §8.4 | validate.js | core: validation | ✅ |
| INVALID_FIELD: types, enums, positive integer amount, timestamp format | PS §7.4, §8.4 | validate.js, time.js | core: validation | ✅ |
| UNKNOWN_TYPE / UNKNOWN_SESSION / UNKNOWN_ACCOUNT (incl. INTERNAL payee) | PS §8.4 | validate.js, session.js | core: validation | ✅ |
| 400 changes no state, does not take the seq's turn | PS §8.4 | session.js | core: validation | ✅ |
| Per-session state, nights isolated | PS §2, §6 | session.js | core: isolation | ✅ |
| Process in seq order; buffer; gap timeout `gap_timeout_ms`; give up slot | PS §6, §6.2 | session.js | core: out-of-order, gap timeout; metamorphic | ✅ |
| Late copy of given-up seq → 409 STALE_SEQ | PS §8.4 | session.js | core: gap timeout | ✅ |
| Duplicate → first answer (also while in flight); different payload → 409 PAYLOAD_MISMATCH (`received_at` ignored) | PS §6, §8.4 | session.js | core: gap timeout, in-flight; metamorphic | ✅ |
| 422 COMPILATION_FAILED takes the turn; duplicate gets 422; failed START → default; failed UPDATE → previous rules | RL §1.8 | session.js, compile.js | core: RULES_UPDATE | ✅ |
| Money-in credited (even frozen), APPROVE ["NONE"] | PS §10.1–10.2 | ledger.js | core: ledger | ✅ |
| Frozen → DECLINE ACCOUNT_FROZEN; funds → INSUFFICIENT_FUNDS | PS §10.2 | ledger.js | core: ledger, concurrency | ✅ |
| Hold capacity per Dhaka hour, only final HOLDs, never returns | PS §10.3 | ledger.js | core: hold capacity | ✅ |
| Freeze action on DECLINE with matched freeze rule | PS §10.2, §10.5 | ledger.js | core: ledger | ✅ |
| Verdicts: release / capture / INTERNAL credit / no-op cases; FRAUD marks payee | PS §10.4 | ledger.js | core: ledger, INTERNAL, confirmed_fraud | ✅ |
| balance_after = available after event | PS §8.2 | ledger.js | Night 0, core | ✅ |
| Operators, strict types, missing → false, NFC contains_any | RL §1.3–1.4 | engine.js | core: operators | ✅ |
| Priority asc, id codepoint tie-break, disabled skipped, stop | RL §1.2 | engine.js | core: operators; Night 0 | ✅ |
| **Combining several matched rules** | not found in extracted text | engine.js `combine()` | — | ⚠️ **assumption (Q1)** |
| Built-in facts and every `f.*` keyword | RL §1.5–1.6, §2 | keywords.js, features.js | core: feature windows, facts | ✅ partial (not every keyword has its own test) |
| facts = table facts of enabled rules, null if missing, no event.* | PS §8.2 | engine.js | core: facts; Night 0 | ✅ |
| English → compiled rule | RL §1, §1.7 | compile.js (LLM, optional), parser.js (deterministic) | Night 0 + core rule texts | ✅ for tested phrasings only |
| Deterministic verification of compiled rules | — (our safeguard) | verify.js | used on every compile | ✅ |
| 8 s per request | PS §12 | gap ≤ config; compile budget 6.5 s | live-replay p99 | ✅ local |
