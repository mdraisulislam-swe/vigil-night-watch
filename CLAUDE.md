# Instructions for Claude Code — VIGIL

You are working inside the public repository `mdraisulislam-swe/vigil-night-watch`.

## Mission
Implement the BYTE CITY AI HACKATHON — NIGHT WATCH service exactly as specified by the official Problem Statement and Rule Language documents supplied by the user. The service exposes only:
- `GET /health`
- `POST /decide`

The official documents and exact Night 0 fixture are the source of truth. Do not infer unspecified behavior from common banking practice.

## Before coding
1. Inspect every existing file and the git status.
2. Locate and read the official Problem Statement PDF, Rule Language PDF, Participant Guidelines if supplied, and exact Night 0 JSON fixture.
3. Create a requirements traceability matrix mapping each specification clause and each of the nine scoring categories to implementation files and tests.
4. Explicitly list unresolved ambiguities. In particular, do not assume how multiple matched rule decisions combine; verify from official participant material or isolate the combine function behind one clearly marked implementation point.
5. Never hardcode Night 0 expected answers in production logic.

## Engineering rules
- Follow the official API schema, status codes, response shapes, event semantics, timestamps, error behavior and timeouts exactly.
- A 400 validation failure must not mutate state or consume a sequence turn; 422 compilation behavior must follow the specification.
- Keep sessions isolated.
- Implement per-session sequencing, buffering, gap timeout, duplicate/in-flight idempotency, payload mismatch and stale-sequence behavior exactly.
- Treat `received_at` only as specified; do not use it for fraud rules or event-time windows.
- Implement every keyword in the official keyword table with boundary tests.
- Strictly implement JSON types and each rule operator, including missing/null semantics, NFC normalization, priority ordering and stop behavior.
- Implement the money pipeline, holds, analyst verdicts, freeze behavior, capacity and transfer consequences exactly.
- AI may assist in translating English rule text into the specified structured rule representation. AI must never independently decide whether a payment is fraudulent. Verify all compiled output deterministically; reject invalid compilation according to the official contract.
- No extra fraud heuristics, ML risk scoring, frontend, database, Redis, Kafka or extra infrastructure unless the official spec or measured evidence requires it.
- Keep the service single-instance if using in-memory state. Do not scale to multiple replicas.
- Never commit secrets. Read credentials only from environment variables. Never print them in logs.
- Keep dependencies minimal and prefer Node.js built-ins.

## Workflow
1. Work in small, coherent stages and run tests after each stage.
2. Add tests with every behavior change.
3. Compare complete JSON responses, not just HTTP status.
4. Run Night 0 replay and all regression tests before calling a stage complete.
5. Report blockers and test evidence honestly. Never claim tests passed if they were not run.
6. Do not deploy, change repository visibility, or expose credentials without explicit user approval.

## Required deliverables
- Working Express API
- Complete validation, session sequencer, ledger, facts/features, rule engine and compilation verification
- Unit, integration, Night 0 replay, concurrency, out-of-order, idempotency, isolation, metamorphic and load tests
- CI workflow
- Railway-compatible deployment configuration and clear instructions
- README with exact setup, API contract, limitations and verified test status

## Definition of done
A category is complete only when its implementation is mapped to the official spec and its tests pass. The project is not production-ready until the deployed HTTPS URL passes the official contract and remains available for the full required evaluation window.
