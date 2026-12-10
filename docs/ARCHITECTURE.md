# VIGIL architecture

## Goal
Implement the official BYTE CITY AI HACKATHON — NIGHT WATCH API exactly. VIGIL is a deterministic banking decision engine with optional AI-assisted compilation of English rules.

## Request lifecycle
1. Receive and parse HTTP request.
2. Validate envelope and event fields without mutating state on 400 errors.
3. Resolve the isolated session.
4. Apply duplicate/in-flight idempotency and sequence handling.
5. Process accepted events in the official sequence order.
6. Compile or update rules where required; reject invalid compilation according to the official 422 behavior.
7. Evaluate facts and rules deterministically.
8. Apply the official money pipeline and ledger effects.
9. Store the exact response for idempotent replay.
10. Return the specification-defined JSON response.

## Design constraints
- The official PDFs are the source of truth.
- Do not add independent fraud heuristics or ML-based decisions.
- Keep rule compilation separate from transaction decision execution.
- Keep unresolved multiple-match decision aggregation isolated until verified from official material.
- Use event timestamp semantics specified by the rules; do not substitute network receipt time.
- Keep sessions isolated, including identical account IDs in different sessions.
- Never commit API credentials. Use environment variables and keep .env ignored.
- Do not add Redis, a database, queues or multiple service instances without proving compatibility and need.

## Operational target
The supplied challenge requirements include a continuous 48-hour availability window and an 8-second request timeout. Validate actual hosting limits and restart behavior before claiming production readiness.

## Known unresolved specification question
How outcomes from multiple matching rules combine into one final decision must be confirmed from the official participant material. Do not silently assume strictest-wins.
