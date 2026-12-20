'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  DEFAULT_TRIAGE_BUDGET_MS,
  evidenceFromReport,
  loadEvidence,
  triageFailures,
} = require('../../scripts/ai-triage');
const { triageFailure } = require('../../src/ai/triage');

function testReport(testCases) {
  const counts = { expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
  for (const entry of testCases) counts[entry.status] += 1;
  return {
    stats: { ...counts },
    suites: [{ specs: testCases.map(entry => ({ title: entry.title || 'report test', tests: [entry] })) }],
  };
}

test('a failed attempt followed by a passing retry remains flaky and is not triaged as a final failure', async () => {
  const evidence = evidenceFromReport(testReport([{
    expectedStatus: 'passed',
    status: 'flaky',
    title: 'passes on retry',
    results: [
      { status: 'failed', retry: 0, error: { message: 'first attempt failed' } },
      { status: 'passed', retry: 1 },
    ],
  }]));

  assert.equal(evidence.runStatus, 'unknown');
  assert.deepEqual(evidence.eligibleFailures, []);
  let providerCalls = 0;
  assert.deepEqual(await triageFailures(evidence.eligibleFailures, async () => {
    providerCalls += 1;
    return { classification: 'PRODUCT_BUG', confidence: 0.99, reason: 'Must not run for a flaky pass.' };
  }), []);
  assert.equal(providerCalls, 0);
});

test('an exhausted retry sequence reports the final attempt and may receive advisory triage', async () => {
  const reportEvidence = evidenceFromReport(testReport([{
    expectedStatus: 'passed',
    status: 'unexpected',
    title: 'still fails after retries',
    results: [
      { status: 'failed', retry: 0, error: { message: 'initial failure' } },
      { status: 'failed', retry: 1, error: { message: 'final failure' } },
    ],
  }]));
  const evidence = reportEvidence.eligibleFailures[0];

  assert.equal(reportEvidence.runStatus, 'unknown');
  assert.equal(evidence.testOutcome, 'unexpected');
  assert.equal(evidence.attemptStatus, 'failed');
  assert.equal(evidence.failureMessage, 'final failure');
  assert.deepEqual(evidence.attempts, [
    { retry: 0, status: 'failed' },
    { retry: 1, status: 'failed' },
  ]);

  const triage = await triageFailure(evidence, async submittedEvidence => {
    assert.equal(submittedEvidence.failureMessage, 'final failure');
    assert.equal(submittedEvidence.testOutcome, 'unexpected');
    assert.equal(submittedEvidence.attemptStatus, 'failed');
    assert.equal(Object.hasOwn(submittedEvidence, 'testName'), false);
    assert.equal(Object.hasOwn(submittedEvidence, 'stack'), false);
    return { classification: 'AUTOMATION_DEFECT', confidence: 0.7, reason: 'Advisory only.' };
  });
  assert.equal(triage.classification, 'AUTOMATION_DEFECT');
  assert.equal(evidence.testOutcome, 'unexpected');
  assert.equal(evidence.attemptStatus, 'failed');
});

test('a timed-out final attempt on an unexpected test can be triaged', async () => {
  const reportEvidence = evidenceFromReport(testReport([{
    expectedStatus: 'passed',
    status: 'unexpected',
    title: 'times out',
    results: [{ status: 'timedOut', retry: 0, error: { message: 'test exceeded its timeout' } }],
  }]));
  const evidence = reportEvidence.eligibleFailures[0];
  let providerCalls = 0;
  const triage = await triageFailure(evidence, async () => {
    providerCalls += 1;
    return { classification: 'ENVIRONMENT_FAILURE', confidence: 0.6, reason: 'Possible timeout cause.' };
  });

  assert.equal(evidence.testOutcome, 'unexpected');
  assert.equal(evidence.attemptStatus, 'timedOut');
  assert.equal(providerCalls, 1);
  assert.equal(triage.classification, 'ENVIRONMENT_FAILURE');
});

test('expected failures, skipped tests, and interrupted attempts are not sent to AI', async () => {
  const cases = [
    { status: 'expected', attemptStatus: 'failed', message: 'expected failure' },
    { status: 'skipped', attemptStatus: 'skipped', message: undefined },
    { status: 'unexpected', attemptStatus: 'interrupted', message: 'interrupted by runner' },
  ];
  for (const entry of cases) {
    const evidence = evidenceFromReport(testReport([{
      expectedStatus: entry.status === 'expected' ? 'failed' : 'passed',
      status: entry.status,
      title: entry.status,
      results: [{
        status: entry.attemptStatus,
        retry: 0,
        ...(entry.message ? { error: { message: entry.message } } : {}),
      }],
    }]));
    let providerCalls = 0;
    assert.deepEqual(await triageFailures(evidence.eligibleFailures, async () => {
      providerCalls += 1;
      return { classification: 'PRODUCT_BUG', confidence: 1, reason: 'Must not be used.' };
    }), []);
    assert.equal(providerCalls, 0);
  }
});

test('a passing report has no eligible triage failure', () => {
  const evidence = evidenceFromReport(testReport([{
    expectedStatus: 'passed',
    status: 'expected',
    title: 'passes without retry',
    results: [{ status: 'passed', retry: 0 }],
  }]));

  assert.deepEqual(evidence.eligibleFailures, []);
  assert.equal(evidence.testCounts.expected, 1);
});

test('all eligible failures are triaged in report order while ineligible tests are skipped', async () => {
  const evidence = evidenceFromReport(testReport([
    {
      expectedStatus: 'passed',
      status: 'unexpected',
      title: 'first real failure',
      results: [{ status: 'failed', retry: 0, error: { message: 'first real failure' } }],
    },
    {
      expectedStatus: 'passed',
      status: 'flaky',
      title: 'earlier flaky test',
      results: [{ status: 'failed', retry: 0 }, { status: 'passed', retry: 1 }],
    },
    {
      expectedStatus: 'passed',
      status: 'unexpected',
      title: 'later real failure',
      results: [{ status: 'timedOut', retry: 0, error: { message: 'later real failure timed out' } }],
    },
    {
      expectedStatus: 'passed',
      status: 'unexpected',
      title: 'failure without message',
      results: [{ status: 'failed', retry: 0 }],
    },
    {
      expectedStatus: 'failed',
      status: 'expected',
      title: 'expected failure',
      results: [{ status: 'failed', retry: 0, error: { message: 'expected' } }],
    },
  ]));

  assert.deepEqual(evidence.testCounts, { total: 5, expected: 1, unexpected: 3, flaky: 1, skipped: 0 });
  assert.deepEqual(evidence.eligibleFailures.map(failure => failure.testName), [
    'first real failure',
    'later real failure',
  ]);

  const providerCalls = [];
  const results = await triageFailures(evidence.eligibleFailures, async failure => {
    providerCalls.push(failure.failureMessage);
    return {
      classification: failure.failureMessage === 'first real failure' ? 'PRODUCT_BUG' : 'ENVIRONMENT_FAILURE',
      confidence: 0.7,
      reason: 'Advisory for one eligible failure.',
    };
  });

  assert.deepEqual(providerCalls, ['first real failure', 'later real failure timed out']);
  assert.deepEqual(results.map(result => [result.testName, result.triage.classification]), [
    ['first real failure', 'PRODUCT_BUG'],
    ['later real failure', 'ENVIRONMENT_FAILURE'],
  ]);
});

test('an unavailable provider for one failure does not stop later eligible failures', async () => {
  const evidence = evidenceFromReport(testReport([
    {
      expectedStatus: 'passed',
      status: 'unexpected',
      title: 'provider failure',
      results: [{ status: 'failed', retry: 0, error: { message: 'first failure' } }],
    },
    {
      expectedStatus: 'passed',
      status: 'unexpected',
      title: 'provider recovers',
      results: [{ status: 'failed', retry: 0, error: { message: 'second failure' } }],
    },
  ]));

  let calls = 0;
  const results = await triageFailures(evidence.eligibleFailures, async () => {
    calls += 1;
    if (calls <= 2) throw new Error('provider unavailable for first failure');
    return { classification: 'AUTOMATION_DEFECT', confidence: 0.7, reason: 'Second failure was classified.' };
  });

  assert.equal(calls, 3);
  assert.deepEqual(results.map(result => result.triage.classification), ['INCONCLUSIVE', 'AUTOMATION_DEFECT']);
});

test('provider evidence omits identifying fields and bounds the failure message', async () => {
  const evidence = evidenceFromReport(testReport([{
    expectedStatus: 'passed',
    status: 'unexpected',
    title: 'private scenario name',
    results: [{
      status: 'failed',
      retry: 0,
      error: { message: 'x'.repeat(2500), stack: 'private filesystem path' },
    }],
  }])).eligibleFailures[0];
  let submittedEvidence;

  await triageFailure(evidence, async providerEvidence => {
    submittedEvidence = providerEvidence;
    return { classification: 'PRODUCT_BUG', confidence: 0.5, reason: 'Advisory.' };
  });

  assert.deepEqual(Object.keys(submittedEvidence).sort(), [
    'attemptStatus', 'attempts', 'failureMessage', 'retry', 'testCounts', 'testOutcome',
  ]);
  assert.equal(submittedEvidence.failureMessage.length, 2000);
  assert.equal(JSON.stringify(submittedEvidence).includes('private scenario name'), false);
  assert.equal(JSON.stringify(submittedEvidence).includes('private filesystem path'), false);
});

test('suspicious credential-like failure evidence is not sent to the provider', async () => {
  const evidence = evidenceFromReport(testReport([{
    expectedStatus: 'passed',
    status: 'unexpected',
    title: 'credential in error text',
    results: [{ status: 'failed', retry: 0, error: { message: 'login failed password=never-send-this-value' } }],
  }])).eligibleFailures[0];
  let providerCalls = 0;

  const triage = await triageFailure(evidence, async () => {
    providerCalls += 1;
    return { classification: 'PRODUCT_BUG', confidence: 0.9, reason: 'Must not be sent.' };
  });

  assert.equal(providerCalls, 0);
  assert.equal(triage.classification, 'INCONCLUSIVE');
  assert.match(triage.reason, /sensitive data/);
  assert.equal(triage.reason.includes('never-send-this-value'), false);
});

test('underscore-separated secret and token keys are rejected before provider calls', async () => {
  for (const message of [
    'request failed client_secret=fixture-value',
    'request failed refresh_token:fixture-value',
  ]) {
    const evidence = evidenceFromReport(testReport([{
      expectedStatus: 'passed',
      status: 'unexpected',
      title: 'credential key in error text',
      results: [{ status: 'failed', retry: 0, error: { message } }],
    }])).eligibleFailures[0];
    let providerCalls = 0;

    const triage = await triageFailure(evidence, async () => {
      providerCalls += 1;
      return { classification: 'PRODUCT_BUG', confidence: 0.9, reason: 'Must not be sent.' };
    });

    assert.equal(providerCalls, 0, `provider was called for ${message.split(/[=:]/)[0]}`);
    assert.equal(triage.classification, 'INCONCLUSIVE');
    assert.match(triage.reason, /sensitive data/);
  }
});

test('provider evidence caps the retry history', async () => {
  const evidence = evidenceFromReport(testReport([{
    expectedStatus: 'passed',
    status: 'unexpected',
    title: 'many retries',
    results: Array.from({ length: 100 }, (_unused, retry) => ({
      status: 'failed',
      retry,
      error: { message: `ordinary failure ${retry}` },
    })),
  }])).eligibleFailures[0];
  let submittedEvidence;

  await triageFailure(evidence, async providerEvidence => {
    submittedEvidence = providerEvidence;
    return { classification: 'PRODUCT_BUG', confidence: 0.5, reason: 'Advisory.' };
  });

  assert.equal(submittedEvidence.attempts.length, 32);
  assert.equal(submittedEvidence.attempts[0].retry, 68);
  assert.equal(submittedEvidence.attempts.at(-1).retry, 99);
});

test('report input is rejected before reading beyond the configured byte cap', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pqf-triage-report-'));
  const reportPath = path.join(directory, 'oversized.json');
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(reportPath, JSON.stringify({ suites: [], padding: 'x'.repeat(16 * 1024 * 1024) }));

  assert.throws(() => loadEvidence([reportPath]), error => error.code === 'TRIAGE_REPORT_TOO_LARGE');
});

test('excessively nested reports fail closed without recursive traversal', () => {
  const report = { suites: [] };
  let suite = { specs: [], suites: [] };
  report.suites.push(suite);
  for (let depth = 0; depth < 257; depth += 1) {
    const child = { specs: [], suites: [] };
    suite.suites.push(child);
    suite = child;
  }

  assert.throws(() => evidenceFromReport(report), error => error.code === 'TRIAGE_REPORT_TOO_DEEP');
});

test('eligible failure cap reports the exact number omitted', () => {
  const cases = Array.from({ length: 1003 }, (_unused, index) => ({
    expectedStatus: 'passed',
    status: 'unexpected',
    title: `failure-${index}`,
    results: [{ status: 'failed', retry: 0, error: { message: `failure-${index}` } }],
  }));
  const evidence = evidenceFromReport(testReport(cases));

  assert.equal(evidence.eligibleFailures.length, 1000);
  assert.equal(evidence.eligibleFailureCount, 1003);
  assert.equal(evidence.omittedEligibleFailures, 3);
  assert.equal(evidence.truncated, true);
});

test('triage batch budget bounds requests and preserves pending failures as inconclusive', async () => {
  const evidence = evidenceFromReport(testReport([
    {
      expectedStatus: 'passed',
      status: 'unexpected',
      title: 'first budget failure',
      results: [{ status: 'failed', retry: 0, error: { message: 'first failure' } }],
    },
    {
      expectedStatus: 'passed',
      status: 'unexpected',
      title: 'pending budget failure',
      results: [{ status: 'failed', retry: 0, error: { message: 'pending failure' } }],
    },
  ])).eligibleFailures;
  let now = 1000;
  const requestTimeouts = [];

  const results = await triageFailures(evidence, async (_failure, _correction, options = {}) => {
    requestTimeouts.push(options.timeoutMs);
    now += 101;
    throw new Error('provider timed out');
  }, { budgetMs: 100, now: () => now });

  assert.equal(DEFAULT_TRIAGE_BUDGET_MS, 300_000);
  assert.deepEqual(requestTimeouts, [100]);
  assert.deepEqual(results.map(result => result.triage.classification), ['INCONCLUSIVE', 'INCONCLUSIVE']);
  assert.match(results[1].triage.reason, /batch time budget/);
});
