'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  PLAYWRIGHT_SELECTOR_EVIDENCE_ANNOTATION,
  MAX_NORMALIZED_FAILURES,
  normalizePlaywrightReport,
} = require('../../src/ai/playwright-selector-evidence');

function selectorAnnotation(originalSelector, observedCandidates) {
  return {
    type: PLAYWRIGHT_SELECTOR_EVIDENCE_ANNOTATION,
    description: JSON.stringify({ originalSelector, observedCandidates }),
  };
}

function failedResult(retry, annotations = [], message = `failure on attempt ${retry}`) {
  return {
    status: 'failed',
    retry,
    error: { message },
    annotations,
    workerIndex: retry,
    futurePlaywrightField: { ignored: true },
  };
}

function reportFor(specs) {
  return {
    futureReportField: { ignored: true },
    suites: [{
      title: 'chromium',
      suites: [{
        title: 'tests/e2e/orders/create.spec.js',
        file: 'tests/e2e/orders/create.spec.js',
        specs,
      }],
    }],
  };
}

test('normalizes nested and parameterized Playwright failures without depending on test titles', () => {
  const report = reportFor([
    {
      id: 'spec-order-parameter-42',
      title: 'creates order for dataset 42',
      file: 'tests/e2e/orders/create.spec.js',
      line: 21,
      column: 5,
      tests: [{
        projectName: 'chromium',
        status: 'flaky',
        annotations: [],
        results: [
          failedResult(0, [selectorAnnotation(
            'button.old-submit',
            ["getByRole('button', { name: 'Submit' })"],
          )], '\u001b[31mfirst-attempt failure\u001b[0m'),
          { status: 'passed', retry: 1, annotations: [] },
        ],
      }],
    },
    {
      id: 'spec-order-parameter-42',
      title: 'creates order for dataset 42',
      file: 'tests/e2e/orders/create.spec.js',
      line: 21,
      column: 5,
      tests: [{
        projectName: 'firefox',
        status: 'unexpected',
        annotations: [],
        results: [failedResult(0)],
      }],
    },
  ]);

  const normalized = normalizePlaywrightReport(report);

  assert.equal(normalized.schemaVersion, 1);
  assert.equal(normalized.truncated, false);
  assert.equal(normalized.failures.length, 2);
  assert.deepEqual(normalized.failures[0], {
    schemaVersion: 1,
    source: 'playwright-json',
    identity: {
      specId: 'spec-order-parameter-42',
      projectName: 'chromium',
      file: 'tests/e2e/orders/create.spec.js',
      line: 21,
      column: 5,
      titlePath: [
        'chromium',
        'tests/e2e/orders/create.spec.js',
        'creates order for dataset 42',
      ],
    },
    attempt: { status: 'failed', retry: 0, testStatus: 'flaky' },
    originalSelector: 'button.old-submit',
    failureMessage: 'first-attempt failure',
    observedCandidates: ["getByRole('button', { name: 'Submit' })"],
  });
  assert.equal(normalized.failures[1].identity.projectName, 'firefox');
  assert.equal(normalized.failures[1].attempt.retry, 0);
  assert.equal(normalized.failures[1].originalSelector, null);
  assert.deepEqual(normalized.failures[1].observedCandidates, []);
});

test('ignores malformed or unrelated annotations and tolerates added report fields', () => {
  const report = reportFor([{
    id: 'spec-with-unrelated-annotation',
    title: 'a title that can change',
    file: 'tests/e2e/sample.spec.js',
    tests: [{
      projectName: 'chromium',
      status: 'unexpected',
      annotations: [{ type: 'owner', description: 'qa' }],
      results: [failedResult(0, [
        { type: PLAYWRIGHT_SELECTOR_EVIDENCE_ANNOTATION, description: '{bad json' },
      ])],
    }],
  }]);

  const [failure] = normalizePlaywrightReport(report).failures;
  assert.equal(failure.originalSelector, null);
  assert.deepEqual(failure.observedCandidates, []);
  assert.equal(failure.failureMessage, 'failure on attempt 0');
});

test('bounds normalized failure output and marks when more failures remain', () => {
  const specs = Array.from({ length: MAX_NORMALIZED_FAILURES + 1 }, (_, index) => ({
    id: `spec-${index}`,
    title: `test-${index}`,
    file: 'tests/e2e/generated.spec.js',
    tests: [{
      projectName: 'chromium',
      status: 'unexpected',
      results: [failedResult(0)],
    }],
  }));

  const normalized = normalizePlaywrightReport(reportFor(specs));
  assert.equal(normalized.failures.length, MAX_NORMALIZED_FAILURES);
  assert.equal(normalized.truncated, true);
});

test('bounds nested suite depth and marks the normalized report as truncated', () => {
  const root = { title: 'suite-0', specs: [], suites: [] };
  let leaf = root;
  for (let depth = 1; depth <= 300; depth += 1) {
    const child = { title: `suite-${depth}`, specs: [], suites: [] };
    leaf.suites.push(child);
    leaf = child;
  }
  leaf.specs.push({
    id: 'deep-suite-failure',
    title: 'fails below a deeply nested suite',
    tests: [{ status: 'unexpected', results: [failedResult(0)] }],
  });

  const normalized = normalizePlaywrightReport({ suites: [root] });

  assert.equal(normalized.truncated, true);
  assert.deepEqual(normalized.failures, []);
});

test('rejects a report that does not expose the Playwright JSON suites array', () => {
  assert.throws(
    () => normalizePlaywrightReport({ suites: {} }),
    error => error.message === 'PLAYWRIGHT_REPORT_INVALID',
  );
});
