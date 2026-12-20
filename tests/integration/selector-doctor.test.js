'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { diagnoseSelector } = require('../../src/ai/selector-doctor');
const { normalizePlaywrightReport, PLAYWRIGHT_SELECTOR_EVIDENCE_ANNOTATION } = require('../../src/ai/playwright-selector-evidence');

function failureEvidence(overrides = {}) {
  return {
    testName: 'submits the approved request',
    playwrightStatus: 'failed',
    originalSelector: 'button.submit-old',
    failureMessage: 'Expected the submit button to be visible.',
    observedCandidates: ["getByRole('button', { name: 'Submit' })"],
    ...overrides,
  };
}

test('selector doctor proposes only an observed candidate and preserves source evidence', async () => {
  const evidence = failureEvidence();
  const original = JSON.parse(JSON.stringify(evidence));
  let providerCalls = 0;

  const result = await diagnoseSelector(evidence, async () => {
    providerCalls += 1;
    return {
      proposedSelector: "getByRole('button', { name: 'Submit' })",
      rationale: 'The supplied observation identifies the accessible button name.',
    };
  });

  assert.equal(providerCalls, 1);
  assert.deepEqual(result, {
    decision: 'PROPOSED',
    originalSelector: 'button.submit-old',
    proposedSelector: "getByRole('button', { name: 'Submit' })",
    rationale: 'The supplied observation identifies the accessible button name.',
  });
  assert.deepEqual(evidence, original);
  assert.equal(evidence.playwrightStatus, 'failed');
});

test('selector doctor stays inconclusive without failed status and observed candidates', async (t) => {
  for (const [name, evidence] of [
    ['passed run', failureEvidence({ playwrightStatus: 'passed' })],
    ['no observed candidates', failureEvidence({ observedCandidates: [] })],
    ['sensitive evidence', failureEvidence({ failureMessage: 'Request failed with password=do-not-send-this' })],
  ]) {
    await t.test(name, async () => {
      let providerCalls = 0;
      const result = await diagnoseSelector(evidence, async () => {
        providerCalls += 1;
        return {
          proposedSelector: "getByRole('button', { name: 'Submit' })",
          rationale: 'This response must not be requested.',
        };
      });

      assert.equal(providerCalls, 0);
      assert.equal(result.decision, 'INCONCLUSIVE');
      assert.equal(result.proposedSelector, null);
    });
  }
});

test('selector doctor rejects selectors outside observations and verdict-like provider fields', async (t) => {
  for (const providerResult of [
    {
      proposedSelector: 'button.unobserved',
      rationale: 'This selector was not observed.',
    },
    {
      proposedSelector: "getByRole('button', { name: 'Submit' })",
      rationale: 'Do not accept a provider verdict field.',
      playwrightStatus: 'passed',
    },
  ]) {
    await t.test(JSON.stringify(providerResult), async () => {
      const result = await diagnoseSelector(failureEvidence(), async () => providerResult);
      assert.equal(result.decision, 'INCONCLUSIVE');
      assert.equal(result.proposedSelector, null);
    });
  }
});

test('selector doctor returns inconclusive on provider failure or unchanged selector', async (t) => {
  await t.test('provider failure', async () => {
    const result = await diagnoseSelector(failureEvidence(), async () => {
      throw new Error('provider unavailable');
    });
    assert.equal(result.decision, 'INCONCLUSIVE');
    assert.equal(result.proposedSelector, null);
  });

  await t.test('unchanged selector', async () => {
    const evidence = failureEvidence({
      observedCandidates: ['button.submit-old'],
    });
    const result = await diagnoseSelector(evidence, async () => ({
      proposedSelector: 'button.submit-old',
      rationale: 'This is not a new proposal.',
    }));
    assert.equal(result.decision, 'INCONCLUSIVE');
    assert.equal(result.proposedSelector, null);
  });
});

test('selector doctor accepts versioned report evidence and keeps test identity out of provider requests', async () => {
  const evidence = normalizePlaywrightReport({
    suites: [{
      title: 'chromium',
      file: 'tests/e2e/orders/create.spec.js',
      specs: [{
        id: 'parameterized-order-spec',
        title: 'creates order for customer-9281',
        line: 12,
        column: 3,
        tests: [{
          projectName: 'chromium',
          status: 'flaky',
          results: [{
            status: 'failed',
            retry: 2,
            error: { message: 'Expected the submit button to be visible.' },
            annotations: [{
              type: PLAYWRIGHT_SELECTOR_EVIDENCE_ANNOTATION,
              description: JSON.stringify({
                originalSelector: 'button.submit-old',
                observedCandidates: ["getByRole('button', { name: 'Submit' })"],
              }),
            }],
          }],
        }],
      }],
    }],
  }).failures[0];
  let providerEvidence;

  const result = await diagnoseSelector(evidence, async (request) => {
    providerEvidence = request;
    return {
      proposedSelector: "getByRole('button', { name: 'Submit' })",
      rationale: 'The candidate was explicitly recorded in the report annotation.',
    };
  });

  assert.deepEqual(providerEvidence, {
    originalSelector: 'button.submit-old',
    failureMessage: 'Playwright reported a failed attempt; detailed error text remains local.',
    observedCandidates: ["getByRole('button', { name: 'Submit' })"],
  });
  assert.equal(JSON.stringify(providerEvidence).includes('customer-9281'), false);
  assert.equal(result.decision, 'PROPOSED');
  assert.deepEqual(result.evidenceRef, {
    source: 'playwright-json',
    identity: evidence.identity,
    attempt: evidence.attempt,
  });
});

test('selector doctor keeps report-derived stack paths and test titles local to the provider boundary', async () => {
  const testTitle = 'creates payment for customer-9281';
  const reportPath = 'C:\\private\\repo\\tests\\e2e\\payment.spec.js';
  const fullFailureMessage = `Element was not found for ${testTitle}\n    at ${reportPath}:44:9`;
  const evidence = normalizePlaywrightReport({
    suites: [{
      title: 'chromium',
      file: reportPath,
      specs: [{
        id: 'private-payment-spec',
        title: testTitle,
        tests: [{
          projectName: 'chromium',
          status: 'unexpected',
          results: [{ status: 'failed', retry: 0, error: { message: fullFailureMessage } }],
          annotations: [{
            type: PLAYWRIGHT_SELECTOR_EVIDENCE_ANNOTATION,
            description: JSON.stringify({
              originalSelector: 'button.pay-old',
              observedCandidates: ["getByRole('button', { name: 'Pay' })"],
            }),
          }],
        }],
      }],
    }],
  }).failures[0];
  let providerEvidence;

  const result = await diagnoseSelector(evidence, async request => {
    providerEvidence = request;
    return {
      proposedSelector: "getByRole('button', { name: 'Pay' })",
      rationale: 'This candidate was explicitly observed.',
    };
  });

  assert.equal(evidence.failureMessage, fullFailureMessage);
  assert.equal(providerEvidence.failureMessage, 'Playwright reported a failed attempt; detailed error text remains local.');
  assert.equal(JSON.stringify(providerEvidence).includes(testTitle), false);
  assert.equal(JSON.stringify(providerEvidence).includes(reportPath), false);
  assert.equal(result.decision, 'PROPOSED');
  assert.equal(result.evidenceRef.identity.file, reportPath);
});

test('selector doctor keeps report failures inconclusive when explicit selector observations are absent', async () => {
  const [evidence] = normalizePlaywrightReport({
    suites: [{
      title: 'chromium',
      specs: [{
        id: 'missing-observation-spec',
        title: 'locator failure',
        tests: [{
          projectName: 'chromium',
          status: 'unexpected',
          results: [{ status: 'failed', retry: 0, error: { message: 'locator timed out' } }],
        }],
      }],
    }],
  }).failures;
  let providerCalls = 0;

  const result = await diagnoseSelector(evidence, async () => {
    providerCalls += 1;
    return { proposedSelector: 'button.unknown', rationale: 'must not be requested' };
  });

  assert.equal(providerCalls, 0);
  assert.equal(result.decision, 'INCONCLUSIVE');
  assert.equal(result.proposedSelector, null);
  assert.equal(result.evidenceRef.identity.specId, 'missing-observation-spec');
});
