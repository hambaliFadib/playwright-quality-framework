# Playwright Quality Framework

Modular Playwright automation with deterministic verdicts and optional advisory AI.

## Fast Workflow

```text
Install -> Framework Smoke -> Add AUT Scenarios -> Validate -> Review Evidence
```

```powershell
npm ci
npx playwright install chromium
npm run doctor:setup
npm run validate:framework
npm run test:browser-smoke
npm run test:browser-smoke:headed
```

The starter contains no application-specific E2E scenarios. The browser smoke uses a local data URL, needs no AUT or credentials, and has identical assertions in headed and headless mode.

### After adding an approved AUT scenario

```powershell
npm run record -- <AUT_URL>
npm run validate
npm run test:ui
npm run report
```

Codegen captures the interaction. The coding agent implements it according to `AGENTS.md`. Playwright remains the deterministic test oracle.

See `docs/QUICKSTART.md` for the operator workflow.

```mermaid
flowchart TD
  T[tests/e2e] --> F[src/fixtures]
  F --> P[src/pages]
  F --> D[src/data]
  D --> AI[src/ai test data]
  PW[Playwright PASS/FAIL] --> R[JSON evidence]
  R --> AT[src/ai triage]
  AT --> ADV[advisory only]
  SE[Explicit sanitized selector evidence] --> SD[src/ai selector doctor]
  SD --> SR[Observed candidate proposal for human review]
```

Playwright assertions are the test oracle. AI can provide schema-validated data, advisory triage, and proposal-only selector advice, but cannot decide pass or fail.

## Directories

- `tests/e2e`: deterministic scenarios and assertions.
- `src/fixtures`: approved test entry point and dependency injection.
- `src/pages`: thin Page Objects and locators.
- `src/data`: reusable non-sensitive test input and data factories.
- `src/ai`: bounded AI data, triage, and proposal-only selector diagnosis modules.
- `scripts`: policy, secret, triage, and selector-doctor commands.

## Setup

```powershell
npm ci
npx playwright install chromium
```

Optional `.env` values are shown in `.env.example`. Do not commit `.env` or storage state files.

`BASE_URL` is optional for the empty starter. Set it to the approved application under test before adding or running application E2E specs.

`DATABASE` is optional environment configuration for scenarios that select a database. Set it to the exact entry for that environment. The Page Object does not choose a fallback database.

For HMX STG scenarios that need an authenticated precondition, set `HMX_USERNAME` and `HMX_PASSWORD` in the untracked local `.env` (or approved secret storage). The worker-scoped auth setup handles both observed starts: an application login page with a `Database Management` entry, or a corporate login/MFA flow after the previous session is missing or expired. Both paths select the exact configured `DATABASE` before completing any remaining application login. A headed local run lets a human complete MFA; configured AUT runs allow up to 180 seconds for this interactive setup. After authentication, Playwright saves cookies, local storage, and IndexedDB state under the ignored `.auth/` directory. Each scenario gets a fresh browser context restored from that state and must reach the existing `Switch App` app-shell marker. The marker is not a dashboard/business assertion. With `BASE_URL` configured, E2E runs use one worker so the suite reuses one interactive auth setup instead of prompting once per parallel worker. Do not use this authenticated fixture when login itself is the behavior under test. Trace and screenshot capture are disabled for configured AUT runs to avoid persisting credentials or MFA content. Never commit or share `.auth/` state files because they contain session credentials.

## Commands

- `npm run help` (complete command index; new package scripts appear automatically)
- `npm run doctor:setup` (read-only local setup check; `-- --help` shows checks and fixes)
- `npm run doctor:selector -- --help` (selector diagnosis and offline report mode)
- `npm run lint`
- `npm run policy:check`
- `npm run secret:check`
- `npm run test:browser-smoke` (headless Chromium)
- `npm run test:browser-smoke:headed` (headed Chromium for local observation; the window appears on the runner host)
- Browser-smoke HTML/JSON are isolated by mode under `playwright-report/browser-smoke/<mode>/` and `artifacts/browser-smoke/<mode>/`.
- `npm run test:ui`
- `npm run test:headed`
- `npm run test:debug`
- `npm run record -- <URL>`
- `npm run report`
- `Get-Content -Raw artifacts/playwright-results.json | npm run doctor:selector -- --report` (local, bounded report normalization; no AI call)
- `Get-Content -Raw selector-evidence.json | npm run doctor:selector` (optional, one-failure proposal; requires explicit observed candidates)
- `npm run policy:selftest`
- `npm run triage:selftest`
- `npm run validate:framework` (policy, integration, and AI-boundary checks; no AUT or AI provider)
- `npm run validate` (framework checks plus application E2E; the empty suite is skipped safely)
- `npm run test:e2e` (prints an explicit skip until application scenarios are added)

## Policy As Code

ESLint Flat Config and scripts reject direct `@playwright/test` imports from E2E tests, raw locators in tests, `waitForTimeout`, swallowed assertions, focused/skipped tests, force clicks, inline ESLint disables, Page Object assertions, and AI module assertions.

## AI Boundary

AI data must be JSON and pass caller-supplied Zod validation. Invalid or unavailable AI output uses a safe fallback. AI triage keeps `runStatus`, `testOutcome`, and final `attemptStatus` separate: the standard JSON report does not carry run-level `FullResult.status`, so `runStatus` remains `unknown`; unexpected final failures with a failure message are eligible. The CLI processes up to 1,000 eligible failures in report order within a five-minute batch budget; `eligibleFailureCount`, `omittedEligibleFailures`, and `truncated` make the report cap explicit, while pending failures at budget expiry remain `INCONCLUSIVE`. Reports larger than 16 MiB or nested beyond 256 suite levels are rejected with a stable diagnostic. Provider payloads omit test titles, stacks, and paths, keep only the latest 32 attempts, and truncate the failure message to 2,000 characters; heuristic matches for common credentials or email addresses are skipped, but the heuristic is not exhaustive. Failed-then-passed retries remain `flaky`, and expected, skipped, interrupted, or evidence-incomplete cases are not sent to AI. `INCONCLUSIVE` is advice, not a Playwright verdict. Selector Doctor can normalize the Playwright JSON report through a versioned, bounded adapter, then diagnose one selected failure from explicit observed candidates. Report normalization is local-only; for normalized evidence, detailed failure text, report identity, and paths stay local while the provider receives a generic failure summary. It has no browser/DOM access, writes no files, and never changes the original result.

## Self-Tests

`npm run policy:selftest` creates temporary invalid fixtures and proves policy violations are rejected. `npm run triage:selftest` prints separate run, test-outcome, and final-attempt fields, then demonstrates provider failure becoming advisory `INCONCLUSIVE` without changing those fields.

## Known Limitations

Static checks do not prove arbitrary semantic assertion equivalence, such as changing an exact expected value to a weaker partial value. That remains a governed human review boundary.

## Production Backlog

Consider Dependency-Cruiser, semantic diffing, richer evidence reports, worker account strategy, API cleanup helpers, sharding, and broader browser coverage only when project scale justifies them.

## CI

`.github/workflows/playwright.yml` validates the framework, policy boundaries, MCP interoperability, browser smoke, Windows process lifecycle, and dependency tree without requiring a product AUT. Product-specific qualification is intentionally not bundled; add it only after the AUT, safe test data, credentials, and cleanup contract are approved.


## Maintenance & governance

- [PQF E2E authoring skill](.agents/skills/pqf-e2e-authoring/SKILL.md) gives agents the scenario-authoring and Selector Doctor workflow.
- [PQF v2 foundations](docs/PQF_V2_FOUNDATIONS.md) records the initial modular boundaries, runtime decision gates, evidence safeguards, and ERP pilot prerequisites.
- [Security reconciliation](docs/SECURITY_RECONCILIATION.md) records the advisory/lockfile distinction and the stronger moderate-severity CI gate.
- [Solo-developer branch governance](docs/REPOSITORY_GOVERNANCE.md) defines required checks and manual ruleset verification. Documentation is not an active GitHub ruleset.
- `npm run validate:framework` includes deterministic AI contract, policy-negative, and triage self-tests without an external AI provider.
- AI triage and Selector Doctor are advisory only. Automatic selector healing is not enabled; a human must review and manually apply any proposal, and Playwright's verdict remains unchanged.

