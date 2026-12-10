# VIGIL — Night Watch

**Spoken rules. Exact decisions.**

VIGIL is a deterministic banking decision engine being developed for the BYTE CITY AI HACKATHON — NIGHT WATCH challenge.

Its purpose is to process the official banking event stream, evaluate the supplied rule language, maintain transaction state and return the exact decisions required by the challenge specification.

## Project status

The repository scaffold and initial engineering documentation are in place. Core API behavior is **not yet implemented**. Do not treat this repository as a working or deployed service until the acceptance tests pass.

## Technology

- Node.js 24+
- Express 5
- JavaScript (ES modules)
- Node.js built-in test runner
- Optional LLM-assisted rule compilation, guarded by deterministic verification

## Official requirements

The official Problem Statement, Rule Language and Night 0 fixture are the source of truth. Implementation must cover all nine scoring categories:

| Category | Marks |
|---|---:|
| Facts & Features | 18 |
| Rule Engine | 14 |
| Concurrency | 12 |
| Out-of-order Handling | 12 |
| Consequences | 12 |
| Ledger | 10 |
| Idempotency | 9 |
| Validation | 7 |
| Isolation | 6 |
| **Total** | **100** |

## Planned API

- `GET /health`
- `POST /decide`

The endpoints will be considered complete only when their behavior matches the official contract and replay tests.

## Repository structure

- `src/` — API, validation, session sequencing, ledger, facts, rules and compiler
- `test/` — unit, replay, concurrency, metamorphic and load tests
- `nights/` — official and locally generated scenario fixtures
- `docs/` — architecture, API contract and test plan

## Local setup

Requires Node.js 24 or later.

```bash
npm install
cp .env.example .env
npm run dev
```

Never put real API keys in Git. The `.env` file is ignored; only variable names and safe placeholders belong in `.env.example`.

## Quality gates

1. Exact Night 0 replay.
2. Tests for every documented validation error and rule operator.
3. Correct sequencing, duplicate handling and session isolation.
4. Ledger and Taka consequence invariants.
5. Metamorphic and concurrent request tests.
6. Live deployment smoke tests and required uptime verification.

## Important

No extra fraud heuristics or ML-based transaction decisions may be added unless the official specification explicitly requires them. Unresolved specification details must be verified, not guessed.
