# VIGIL — Night Watch

**Spoken rules. Exact decisions.**

VIGIL is the real-time rule engine for the BYTE CITY AI Hackathon (RUET CSE Fest 2K27) Mission 01, *Night Watch*. It receives a night of banking events, puts them back in order, keeps every balance, hold and freeze right, turns the desk's English rules into exact rules, and returns the one correct decision for every event.

## API
- `GET /health` → `200 {"status":"ok"}`
- `POST /decide` → one event in, one decision out. See [docs/API.md](docs/API.md).

## How it works
```
POST /decide → parse (MALFORMED_JSON) → validate (400s, no state change) → session
  → sequencer: duplicate? stored answer / in-flight promise / 409 PAYLOAD_MISMATCH
               given-up seq? 409 STALE_SEQ   else buffer until its turn (gap_timeout_ms)
  → process in seq order, one at a time per night:
       SESSION_START / RULES_UPDATE → compile English rules (+ verify) → ACK | 422
       money event → pipeline: credit | frozen | funds | rules + facts | hold capacity | freeze | apply
       other → ACK (verdicts settle holds)
```
| Module | Job |
|---|---|
| `src/validate.js` | Field, type, enum and timestamp checks; official error codes |
| `src/session.js` | Per-night state, ordered processing, gap timeout, duplicates and idempotency |
| `src/ledger.js` | Money pipeline, holds, capacity per Dhaka hour, freezes, analyst verdicts |
| `src/keywords.js`, `src/features.js` | The keyword table: every built-in fact and `f.*` feature |
| `src/engine.js` | Strict, deterministic evaluator; `combine()` holds the one unverified assumption (Q1) |
| `src/compile.js`, `src/parser.js`, `src/verify.js` | English → rule: optional LLM, deterministic parser fallback, deterministic verifier |

**Where AI is used.** AI only *translates* rule text into the structured rule language. It never decides a payment. With `LLM_API_KEY` set, an LLM (Anthropic or OpenAI) compiles each rule; the output must pass `verify.js`: known operators and shapes, numbers that appear in the text, quoted strings verbatim, and decision, reason, freeze and stop equal to a deterministic parse of the fixed outcome words. Failures get one repair attempt, then the deterministic parser is used. Without a key, the deterministic parser handles the desk's published phrasing conventions. It does not understand arbitrary English.

## Setup
Requires Node.js 24+.
```bash
npm install
npm test             # full suite
npm start            # PORT defaults to 3000
node test/live-replay.js https://<base-url> nights/night0.json 10   # replay against a deployed URL
```
Environment variables (see `.env.example`; never commit real values):

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port (Railway sets it) |
| `LLM_PROVIDER` | `anthropic` (default) or `openai`, optional |
| `LLM_API_KEY` | Enables LLM compilation, optional |
| `LLM_MODEL` | Model id, optional (defaults: `claude-haiku-5-5` / `gpt-4o-mini`) |
| `COMPILER_TIMEOUT_MS` | LLM compile budget per ruleset, default 6500 |

## Deployment (Railway)
`Dockerfile` + `railway.json` (healthcheck `/health`). **Run exactly one replica**, because all state is in memory and a second replica would split nights. Keep the instance always-on. A restart loses all live nights, so turn auto-deploy off after the final deploy and don't redeploy during the evaluation window.

## Tests (actually run: `npm test`)
72 tests: one hand-computed check for every f.* keyword and built-in fact; Night 0 exact replay; every 400/409/422 code; out-of-order, gap timeout, stale and duplicate handling (also in flight); ledger holds, verdicts, INTERNAL, freeze, capacity; 30-way concurrency; isolation; operator matrix; feature window edges; facts shape; 5 metamorphic shuffled-and-duplicated nights. A local HTTP replay of 20 parallel Night 0 copies matched every field (p99 66 ms).

## Known limitations
- **Q1:** how several matched rules combine is not stated in the text we could extract. `engine.combine()` assumes strictest decision wins, with reasons of all matched rules in order. It is isolated in one function.
- The deterministic parser covers the tested phrasings. Hidden rulesets with new wording are compiled best-effort; set `LLM_API_KEY` for better coverage.
- Feature expectations are hand-computed from the keyword table (no official per-keyword answers exist).

## Credits and tools
- Express 5 (MIT), Node.js built-in test runner.
- AI coding assistant: **Claude Code (Anthropic)** was used to help write this code, and the team reviewed it.
- Optional runtime LLM for rule translation: Anthropic Messages API or OpenAI Chat Completions, only when a key is configured.
