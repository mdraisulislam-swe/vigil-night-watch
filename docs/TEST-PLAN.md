# Test plan aligned to the 100-point rubric

| Category | Marks | Required verification |
|---|---:|---|
| Facts & Features | 18 | Every supported keyword, history window and boundary |
| Rule Engine | 14 | Types, operators, priority, ID tie-break, stop and compilation |
| Concurrency | 12 | Parallel requests without state corruption |
| Out-of-order Handling | 12 | Buffer, gap timeout, late events and sequence behavior |
| Consequences | 12 | Correct fraud/legitimate Taka impact |
| Ledger | 10 | Balances, holds, capture, release, freeze and transfers |
| Idempotency | 9 | Exact duplicate replay and payload mismatch |
| Validation | 7 | Every documented error and no state mutation on 400 |
| Isolation | 6 | Interleaved sessions remain independent |

## Release gates
1. Official Night 0 replay matches all expected fields.
2. Unit and boundary tests pass.
3. Duplicate, mismatch, stale-sequence and in-flight tests pass.
4. Ledger invariants pass.
5. Metamorphic delivery tests show no unexpected differences.
6. Live endpoint smoke tests pass.
7. Deployment remains available for the full required window.

Never report a category as complete without recorded test evidence.
