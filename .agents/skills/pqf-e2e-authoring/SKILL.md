---
name: pqf-e2e-authoring
description: Use when authoring or diagnosing PQF Playwright E2E tests.
---

# PQF E2E Authoring

Use this skill when implementing a canonical scenario, reviewing a locator failure, or using the Selector Doctor in this repository. Follow `AGENTS.md`, `policies/ARCHITECTURE_CONTRACT.md`, `policies/AGENT_RULES.md`, and `policies/AUTOMATION_RULES.md` as the governing contracts.

## Author a scenario

1. Use the supplied feature, expected result, test data, pre-condition, and manual/Codegen flow. If the expected result is not deterministic, ask for the missing oracle; never invent business behavior.
2. Organize by capability → behavior → scenario. Inspect existing specs, Page Objects, fixtures, and data before creating files.
3. Keep scenario flow and business assertions in `tests/e2e/**`; page locators and interactions in `src/pages/**`; reusable non-sensitive inputs in `src/data/**` only when reuse justifies it.
4. Import `test` and `expect` through `src/fixtures/test.fixture.js`. Prefer semantic locators and observable conditions. Do not weaken assertions to make a test pass.
5. Run `npm run policy:check` before test changes, then the targeted test and repository validation.

## Diagnose a locator failure

Use the Selector Doctor only after Playwright reports an actual failed attempt. For a large or changing suite, normalize the standard Playwright JSON report first:

```powershell
Get-Content -Raw artifacts/playwright-results.json | npm run doctor:selector -- --report
```

This local-only mode handles nested suites/projects and keeps retry attempts separate. It does not contact an AI provider. It accepts reports up to 16 MiB, limits suite nesting to 256 levels, returns at most 1,000 failures, and marks truncated output. Select one normalized failure record for optional advice; do not fan out provider calls across a whole report. A direct evidence object can also be supplied with exactly these fields:

```json
{
  "testName": "approved scenario title",
  "playwrightStatus": "failed",
  "originalSelector": "button.submit-old",
  "failureMessage": "Expected the submit button to be visible.",
  "observedCandidates": ["getByRole('button', { name: 'Submit' })"]
}
```

- Candidates must have been explicitly observed by an approved/manual method. The Doctor does not inspect or navigate a browser, DOM, page, screenshot, or trace, and never infers candidates from error text.
- When the owning layer already has those explicit facts, it may add a `pqf.selector-evidence.v1` Playwright annotation whose JSON description contains `originalSelector` and `observedCandidates`. Annotations are optional; missing or invalid annotations leave normalized report entries usable but non-actionable (`INCONCLUSIVE`). Do not duplicate Page Object locator logic into every test merely to annotate it.
- Include only bounded facts. Remove credentials, tokens, personal data, HTML, DOM snapshots, screenshots, and unrelated report/stack content before sending evidence to an AI provider.
- `observedCandidates` accepts at most 8 selectors. The Doctor rejects likely credential strings and markup; this heuristic is not a substitute for manual sanitization.
- Run `Get-Content -Raw selector-evidence.json | npm run doctor:selector` in PowerShell, or pipe the JSON to the same command from another shell. Direct input is capped at 16 KiB. `.env.ai` is optional; without a configured provider, the result is `INCONCLUSIVE` and no request is made.
- For versioned report evidence, identity, paths, and detailed failure text stay local. The configured provider receives `originalSelector`, a generic failure summary, and `observedCandidates`. Direct legacy evidence sends the operator-provided failure message after the sensitive-content check.
- Treat `PROPOSED` as review material only. It is accepted only when it exactly matches a supplied candidate and differs from the original selector. A human must decide whether to edit the Page Object and then verify that separate change.

The Doctor never writes source, changes assertions, reruns Playwright, replays application actions, or changes a test verdict. Preserve the original failed result and evidence. Never replay a state-changing application action without explicit idempotency and cleanup guarantees.
