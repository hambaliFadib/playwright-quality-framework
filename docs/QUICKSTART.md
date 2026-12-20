# Quickstart

## 1. Install and verify the starter

```powershell
npm ci
npx playwright install chromium
npm run doctor:setup
npm run validate:framework
npm run test:browser-smoke
```

Optional local visual check:

```powershell
npm run test:browser-smoke:headed
```

The starter has no product-specific E2E tests. Its browser smoke is local and deterministic; it does not access an AUT or require credentials.
Each mode writes a separate HTML report and JSON result under `playwright-report/browser-smoke/<mode>/` and `artifacts/browser-smoke/<mode>/`. For example, inspect headless output with `npx playwright show-report playwright-report/browser-smoke/headless`.

## Command guide

Use `npm run help` to list all package scripts. The list reads `package.json`, so newly added commands appear without maintaining a second command inventory. For detailed usage, run `npm run doctor:setup -- --help` or `npm run doctor:selector -- --help`.

`doctor:setup` is read-only: it checks the supported Node.js version, project files, dependency resolution, Chromium installation, and `BASE_URL` format without contacting the AUT or printing the URL. Missing `BASE_URL` is valid while the application E2E suite is empty.

## 2. Configure an application (when ready)

Copy `.env.example` to the ignored `.env` and set `BASE_URL` to the approved test environment. Store credentials only in environment variables or approved secret management; never commit them. Leave `PQF_TRACE_MODE=off` unless trace storage and retention are approved.

## 3. Add a scenario

Give the coding agent the canonical input from `docs/AGENT_TASK_TEMPLATE.md`, including a deterministic expected result. `AGENTS.md` and `policies/` define the repository architecture and safety rules.

- Put scenario flow and business assertions in `tests/e2e/<capability>/<behavior>.spec.js`.
- Put page-specific locators/interactions in `src/pages/` only when needed.
- Keep reusable non-sensitive test data in `src/data/` only when reuse justifies it.
- All E2E specs import `test` and `expect` from `src/fixtures/test.fixture.js`.
- Never invent business outcomes or bypass the behavior under test with a fixture.

Codegen can capture a flow for the agent to normalize:

```powershell
npm run record -- <AUT_URL>
```

## 4. Run and inspect

```powershell
npm run validate
npm run test:headed
npm run test:ui
npm run report
```

`npm run test:e2e` skips safely while `tests/e2e` is empty. After adding scenarios, configure the approved AUT and test data before running. Standard Playwright report output is under `playwright-report/`, `test-results/`, and `artifacts/`; review and retain evidence according to data policy.

## 5. AI boundary

AI is optional and is not required for deterministic validation. Provider settings belong in `.env.ai` (based on `.env.ai.example`), not `.env`. Playwright assertions own PASS/FAIL; triage and Selector Doctor are advisory only. Automatic selector healing is not enabled in this starter.

```powershell
npm run triage:selftest
```

For a growing E2E suite, normalize the completed Playwright JSON report locally first. The adapter traverses nested suites and projects, retains each failed/timed-out retry attempt, and produces versioned records without requiring test-title parsing or edits to every spec. It accepts reports up to 16 MiB, limits suite nesting to 256 levels, emits at most 1,000 failures, and marks truncated output. This mode does not call an AI provider:

```powershell
Get-Content -Raw artifacts/playwright-results.json | npm run doctor:selector -- --report
```

To request advice for one failure, put that single normalized failure object (not the report wrapper) in `selector-evidence.json`, then run:

```powershell
Get-Content -Raw selector-evidence.json | npm run doctor:selector
```

An explicit selector annotation is optional. When it is useful and the owning layer already has independently observed selector facts, attach `pqf.selector-evidence.v1` as a Playwright annotation with a JSON description containing `originalSelector` and up to 8 `observedCandidates`. The Doctor never derives candidates from a test title, error text, browser, DOM, screenshot, or trace. If annotations are absent or invalid, normalization still works, but diagnosis stays `INCONCLUSIVE` without contacting the provider. Report identity, paths, and detailed failure text remain local; normalized evidence sends only the original selector, a generic failure summary, and supplied candidates. Direct legacy evidence sends its operator-provided failure message after the sensitive-content check. Direct evidence input is capped at 16 KiB.

The result is only a selector proposal, never a verdict or source edit. Review it manually before changing a Page Object. Do not automatically replay state-changing application actions.

## CI boundary

`npm run validate:framework` and `npm run test:browser-smoke` require no external application. The default GitHub Actions workflow validates the framework and browser runtime. Product-specific CI qualification should be added only when the AUT, safe test data, credential handling, and cleanup behavior are explicitly configured.
