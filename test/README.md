# Test suite

Use Node's built-in test runner initially to keep dependencies minimal.

Required suites:
- units — validation, operators, feature boundaries and ledger transitions.
- replay — exact Night 0 response comparison.
- concurrency — simultaneous requests and session-state integrity.
- metamorphic — delivery-order and duplicate transformations.
- load — controlled local/live load tests.

A test is not considered passing merely because the server returns HTTP 200. Compare complete response fields and resulting state against the official specification or a justified invariant.
