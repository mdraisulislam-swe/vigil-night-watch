# Source modules

Implementation must follow the official NIGHT WATCH PDFs. Do not guess unresolved semantics.

Planned modules:
- server.js — HTTP server and exact endpoint wiring.
- validate.js — request shape, event-specific validation and error responses.
- session.js — per-session state, sequencing, idempotency and gap handling.
- ledger.js — money pipeline, balances, holds, freezes and verdict effects.
- keywords.js — authoritative keyword definitions shared by features and verifier.
- features.js — feature calculations and event-history windows.
- engine.js — deterministic condition evaluation, ordering, stop behavior and isolated decision-combination logic.
- compile.js — optional LLM-backed rule compilation, timeout and cache.
- verify.js — deterministic validation of compiled rule structures.

Do not add fraud heuristics outside the official rule language.
