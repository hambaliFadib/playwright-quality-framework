# Agent Rules

AI coding agents may create compliant tests, fixtures, Page Objects, and data modules.

For E2E authoring and locator diagnosis, follow [the PQF E2E Authoring skill](../.agents/skills/pqf-e2e-authoring/SKILL.md).

Ordinary automation tasks must not create or modify `src/ai/**`. Creation or modification of AI runtime modules is ARCHITECTURE MAINTENANCE and requires explicit authorization.

Agents must not delete or weaken assertions, add `test.only`, `test.skip`, `test.fixme`, arbitrary sleeps, force clicks, ESLint disables, hardcoded credentials, self-healing selectors, or LLM pass/fail decisions.

The Selector Doctor is proposal-only. It accepts bounded, sanitized evidence and explicitly observed selector candidates; a human must review any proposal before manually changing a Page Object. It must not access the browser/DOM, write source files, replay actions, or alter a Playwright result.

All E2E tests must import `test` and `expect` from `src/fixtures/test.fixture.js`.
