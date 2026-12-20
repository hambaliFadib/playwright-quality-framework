# Architecture Contract

Playwright is the deterministic oracle. Keep run-level status, test-level outcome, and per-attempt status distinct; a failed attempt is not automatically a failed test or run. AI may generate bounded test data, provide advisory triage, and propose a selector from explicit observed candidates; none of these actions may change deterministic results. `INCONCLUSIVE` is an AI advisory classification, not a Playwright verdict.

Layers:
- `tests/e2e`: behavior scenarios and deterministic `expect` assertions.
- `src/fixtures`: fixture gateway, lifecycle, dependency injection, and data injection.
- `src/pages`: thin Page Objects that own locators and page interactions.
- `src/data`: reusable non-sensitive test input and collision-safe data factories independent of UI implementation.
- `src/ai`: schema-validated AI data, advisory triage, and proposal-only selector diagnosis; no assertions, browser/DOM access, automatic healing, or verdict authority.
- `src/core`: reserved for small cross-cutting primitives.

Selector diagnosis accepts only bounded, sanitized failure facts and an explicit list of observed candidates. It returns `INCONCLUSIVE` unless Playwright status is `failed`, evidence is sufficient, and the proposal exactly matches a candidate different from the original selector. It never edits source, reruns tests, or replays actions; a human reviews any proposal before a separate code change.

Governed boundary: static policy blocks common syntactic weakening, but arbitrary semantic assertion weakening requires human review.
