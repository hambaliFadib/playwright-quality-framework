# PQF v2 — Fundamental Architecture Rules

**Status:** Initial implementation baseline for `quality-revamp-v.1.0.1`
**Decision scope:** foundational constraints and sequencing; not approval to migrate every runtime or enable automatic healing.

This document translates the PQF v2 direction into rules that can be enforced incrementally. The current repository remains JavaScript/CommonJS + Playwright. Future polyglot components are allowed, but are not introduced without a measured need and a separately reviewed contract.

## 1. Product invariants

1. **Playwright owns the test verdict.** A test passes only when its deterministic assertions pass. AI, visual inspection, retries, and artifact processing cannot turn a failure into a pass.
2. **Keep the original run immutable.** Any diagnostic rerun or proposed repair is a new run linked to the original run ID; it never overwrites the original result.
3. **Business truth stays with QA and product owners.** Expected values, authorization, and state transitions must come from an approved scenario or business contract. Do not infer them from existing automation.
4. **ERP actions are not safe to replay by default.** Submit, approve, post, pay, and other state-changing operations require explicit idempotency and cleanup guarantees before retries or automation are allowed.
5. **AI is optional.** Core execution and deterministic validation must work without an AI provider or agent integration.

## 2. Reuse and module boundaries

- Model reusable behavior as small, named capabilities with explicit inputs, preconditions, outputs, and failure semantics. Compose them into scenario flows in the test layer.
- Reuse a capability by parameterizing only real variation. Avoid a universal action with opaque string switches, hidden business rules, or many unrelated branches.
- Keep the default deployment a **modular package**. A module becomes a separate process/service only when independent scaling, release ownership, security isolation, or fault containment is demonstrated to be valuable.
- Do not create one service per UI action. A browser interaction remains inside the browser runner; cross-process calls should be at job or run boundaries, not per click.
- Keep responsibilities narrow: tests own scenario and assertions; Page Objects own locators and page interactions; fixtures own lifecycle and dependency injection; core owns stable execution contracts; AI proposes bounded advisory output only.

## 3. Runtime policy

| Concern | Initial implementation | Split criterion |
|---|---|---|
| Browser automation | Existing Node.js + Playwright JavaScript/CommonJS suite | Adopt another binding only after an equivalent suite, fixtures, reporters, and CI are demonstrated and a team has ownership. Language change alone is not a performance result. |
| Scheduler / workers | Existing execution core and CI workers | Evaluate Go or another runtime only when queue latency, cancellation, process overhead, or worker density is a measured bottleneck. |
| AI triage / evaluation | Existing bounded advisory flow | Isolate a Python worker only when model/OCR/evaluation dependencies, throughput, or security boundaries justify it. |
| Trace / artifact processing | Playwright output and current Node tooling | Evaluate Rust only after profiling shows CPU or memory pressure in parsing, redaction, or compression. |

When a component does cross a process boundary, define a versioned, schema-validated job/result envelope with a stable run ID, explicit timeout/cancellation, bounded payloads, and idempotency semantics. Do not share in-memory objects or a database as an implicit integration contract. Select transport and serialization from deployment needs; do not add a broker or RPC stack pre-emptively.

## 4. Browser execution and evidence

- Use headless Chromium as the repeatable CI default and headed mode for local observation and debugging. A headed window appears on the runner host; it is not automatically visible on a remote runner from a QA workstation.
- Headed and headless runs must execute the same business assertions. Browser visibility is diagnostic evidence, not proof that a required step ran or that data persisted.
- For critical flows, assert meaningful checkpoints and the final persisted state. A toast, click, preview, or green browser window alone is not the oracle.
- Trace capture is **off by default** because traces can contain sensitive ERP data. Opt in with `PQF_TRACE_MODE=retain-on-failure` only when the artifact destination, access, and retention are approved. Unsupported values fail configuration rather than silently changing behavior.
- Keep screenshots and traces out of source control. Define retention and redaction before forwarding artifacts to AI or external services.

## 5. ERP test strategy

Use the narrowest test layer that proves the requirement:

1. Unit/domain tests for combinatorial calculations and rules.
2. API/integration tests for permissions, persistence, transitions, idempotency, and reconciliation where supported.
3. UI E2E for a small number of high-value end-to-end business journeys and real browser behavior.

The first candidate pilot is UPA **Save + reopen/readback**, paired with one documented Save rejection. The pilot is blocked until the ERP target, role/company scope, approved expected values, isolated test data, and safe cleanup approach are confirmed. Do not create a speculative ERP spec or connect to a tenant using guessed configuration. The same approved oracle must be used in headed and headless modes.

## 6. AI observation and selector diagnosis boundary

Roll out in this order:

1. Capture bounded, allowlisted run and step evidence without changing execution.
2. Add post-run triage that references the original Playwright result and remains advisory.
3. Allow the standalone Selector Doctor to consume explicit, sanitized failure facts and observed candidates; it must not inspect or navigate the browser/DOM.
4. Evaluate runtime observation against deterministic checkpoints and quantify false alerts before expanding automation.
5. Allow AI to produce a repair **proposal** with evidence and a diff; require policy checks and human approval.
6. Execute an approved proposal as a separate run. Preserve the initial failure and never auto-replay a non-idempotent ERP action.

The current Selector Doctor is a report adapter plus explicit-input CLI, not a runtime observer or healing service. Its versioned adapter handles nested Playwright suites/projects, caps suite depth at 256, and retains individual retry attempts as the suite grows. Report normalization is local-only; diagnosis is opt-in for one failure and returns a proposal only when it exactly matches a supplied candidate and differs from the original selector. For report-derived evidence, detailed failure text and identity remain local; the provider receives a generic summary. It never edits source, reruns a test, or changes the Playwright result.

## 7. Maintenance and quality gates

- Keep public contracts small, explicit, schema-validated, and covered by contract tests. Deprecate before removing a consumer-facing command or field.
- Add a failing regression test before changing behavior; keep unit, integration, browser smoke, and application E2E responsibilities separate.
- Preserve reproducible installs with the committed lockfile. Do not add a runtime dependency for a few lines of logic.
- Keep environment-specific URLs and credentials out of source. Credentials and authenticated browser state must use ignored environment files or approved secret storage.
- Measure before scaling: baseline queue wait, run duration (median/p95), throughput, failure/flaky rate, artifact bytes, and triage latency. Set thresholds with real workload data rather than invented targets.
- Keep policy checks and human review complementary. Static policy can block known unsafe patterns but cannot prove arbitrary business assertion equivalence.

## 8. Incremental delivery

- **Foundation (previous increment):** preserve the existing deterministic core, document boundaries, and make failure trace capture explicitly opt-in and compatible with zero-retry execution.
- **Selector Doctor (current increment):** normalize bounded Playwright JSON reports into versioned failure evidence, then validate an advisory proposal for an individually selected failure; keep the flow offline-safe when no AI provider is configured.
- **ERP pilot:** after prerequisites in Section 5 are supplied, automate one success/readback case and one documented rejection, then compare headed and headless results.
- **Observer:** introduce only after the pilot has trustworthy checkpoints and an evidence/privacy contract.
- **Polyglot evaluation:** benchmark one isolated job component against the current baseline before adopting another runtime.
- **Healing:** remains proposal-only until independent evaluation demonstrates acceptable false-repair risk and the owner approves its policy.

## References

- [Playwright languages](https://playwright.dev/docs/languages)
- [Playwright browsers and headless modes](https://playwright.dev/docs/browsers)
- [Playwright Trace Viewer](https://playwright.dev/docs/trace-viewer)
- [Martin Fowler — Monolith First](https://martinfowler.com/bliki/MonolithFirst.html)
- Existing PQF contracts: [Execution Core](EXECUTION_CORE_CONTRACT.md), [Quickstart](QUICKSTART.md), and [Security Reconciliation](SECURITY_RECONCILIATION.md)
