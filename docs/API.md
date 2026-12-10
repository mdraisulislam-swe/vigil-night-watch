# API contract (as implemented)

## GET /health
`200 {"status":"ok"}`

## POST /decide
Body: one event JSON object (Problem Statement §7). The raw body is parsed whatever the content-type.

Success `200`:
```json
{ "decision": "APPROVE|HOLD|DECLINE|ACK", "reason_codes": ["..."], "matched_rules": ["..."],
  "actions": [{ "type": "FREEZE", "account_id": "A-.." }],
  "balance_after": 0, "facts": {}, "explanation": "..." }
```
- Non-money events: `{"decision":"ACK","reason_codes":["NONE"],"matched_rules":[],"actions":[]}`
- `balance_after`, `explanation`: money events only. `facts`: table facts read by enabled rules (null when missing); `{}` when the rules were not reached.

Errors `{"error": CODE}`:

| Status | Code | When |
|---|---|---|
| 400 | MALFORMED_JSON | body is not JSON or not an object |
| 400 | MISSING_FIELD | required field absent or null |
| 400 | INVALID_FIELD | wrong type / impossible value |
| 400 | UNKNOWN_TYPE | type not an event type |
| 400 | UNKNOWN_SESSION | no SESSION_START for session_id |
| 400 | UNKNOWN_ACCOUNT | money event account (or INTERNAL payee) not in config.accounts |
| 409 | PAYLOAD_MISMATCH | known seq, different payload (`received_at` ignored) |
| 409 | STALE_SEQ | seq whose slot was already given up |
| 422 | COMPILATION_FAILED | SESSION_START / RULES_UPDATE rules could not be compiled |
