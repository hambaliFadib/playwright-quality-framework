const fs = require('fs');
const { triageFailure } = require('../src/ai/triage');

function stripAnsi(value) {
  const ansiPattern = new RegExp(String.raw`\u001B\[[0-?]*[ -/]*[@-~]`, 'g');
  return typeof value === 'string' ? value.replace(ansiPattern, '') : value;
}

const ATTEMPT_STATUSES = new Set(['passed', 'failed', 'timedOut', 'skipped', 'interrupted']);
const TEST_OUTCOMES = new Set(['expected', 'unexpected', 'flaky', 'skipped']);
const MAX_TRIAGE_REPORT_BYTES = 16 * 1024 * 1024;
const MAX_TRIAGE_SUITE_DEPTH = 256;
const MAX_TRIAGE_FAILURES = 1000;
const DEFAULT_TRIAGE_BUDGET_MS = 5 * 60 * 1000;
const REPORT_READ_CHUNK_BYTES = 64 * 1024;

function normalizeStatus(value, allowed) {
  return allowed.has(value) ? value : 'unknown';
}

function createReportError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function collectTestsFromSuite(suites, visitTest) {
  const pending = [];
  for (let index = suites.length - 1; index >= 0; index -= 1) {
    pending.push({ suite: suites[index], depth: 0 });
  }

  while (pending.length > 0) {
    const { suite, depth } = pending.pop();
    if (depth > MAX_TRIAGE_SUITE_DEPTH) throw createReportError('TRIAGE_REPORT_TOO_DEEP');
    if (!suite || typeof suite !== 'object' || Array.isArray(suite)) {
      throw createReportError('TRIAGE_REPORT_INVALID');
    }

    const specs = suite.specs === undefined ? [] : suite.specs;
    const children = suite.suites === undefined ? [] : suite.suites;
    if (!Array.isArray(specs) || !Array.isArray(children)) throw createReportError('TRIAGE_REPORT_INVALID');
    for (const spec of specs) {
      if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw createReportError('TRIAGE_REPORT_INVALID');
      const tests = spec.tests === undefined ? [] : spec.tests;
      if (!Array.isArray(tests)) throw createReportError('TRIAGE_REPORT_INVALID');
      for (const test of tests) {
        if (!test || typeof test !== 'object' || Array.isArray(test)) throw createReportError('TRIAGE_REPORT_INVALID');
        visitTest(spec, test);
      }
    }
    for (let index = children.length - 1; index >= 0; index -= 1) {
      pending.push({ suite: children[index], depth: depth + 1 });
    }
  }
}

function evidenceFromTest(spec, test, testCounts) {
  const results = Array.isArray(test.results) ? test.results : [];
  const result = results.length > 0 ? results[results.length - 1] : null;
  const error = result && (result.error || result.errors?.[0]) || {};
  const failureMessage = result && ['failed', 'timedOut'].includes(result.status)
    ? stripAnsi(error.message)
    : undefined;
  const stack = result && ['failed', 'timedOut'].includes(result.status)
    ? stripAnsi(error.stack || result.errors?.[0]?.stack || result.errors?.[0]?.message)
    : undefined;

  return {
    runStatus: 'unknown',
    runStatusSource: 'unavailable-in-playwright-json-report',
    testName: typeof spec.title === 'string' && spec.title ? spec.title :
      typeof test.title === 'string' && test.title ? test.title : 'unknown',
    testOutcome: normalizeStatus(test.status, TEST_OUTCOMES),
    attemptStatus: normalizeStatus(result && result.status, ATTEMPT_STATUSES),
    attempts: results.map((attempt, index) => ({
      retry: Number.isInteger(attempt.retry) && attempt.retry >= 0 ? attempt.retry : index,
      status: normalizeStatus(attempt.status, ATTEMPT_STATUSES),
    })),
    retry: result && Number.isInteger(result.retry) && result.retry >= 0 ? result.retry : 0,
    ...(typeof failureMessage === 'string' && failureMessage ? { failureMessage } : {}),
    ...(typeof stack === 'string' && stack ? { stack } : {}),
    testCounts,
  };
}

function hasEligibleFailureEvidence(test) {
  const results = Array.isArray(test.results) ? test.results : [];
  const result = results.length > 0 ? results[results.length - 1] : null;
  if (!result || !['failed', 'timedOut'].includes(result.status)) return false;
  const error = result.error || result.errors?.[0] || {};
  const failureMessage = stripAnsi(error.message);
  return normalizeStatus(test.status, TEST_OUTCOMES) === 'unexpected' &&
    typeof failureMessage === 'string' && Boolean(failureMessage);
}

function evidenceFromReport(report) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    throw createReportError('TRIAGE_REPORT_INVALID');
  }
  const suites = report.suites === undefined ? [] : report.suites;
  if (!Array.isArray(suites)) throw createReportError('TRIAGE_REPORT_INVALID');
  const counts = { expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
  const eligibleEntries = [];
  let total = 0;
  let eligibleFailureCount = 0;
  collectTestsFromSuite(suites, (spec, test) => {
    total += 1;
    if (Object.prototype.hasOwnProperty.call(counts, test.status)) counts[test.status] += 1;
    if (hasEligibleFailureEvidence(test)) {
      eligibleFailureCount += 1;
      if (eligibleEntries.length < MAX_TRIAGE_FAILURES) eligibleEntries.push({ spec, test });
    }
  });

  const testCounts = { total, ...counts };
  const eligibleFailures = eligibleEntries.map(({ spec, test }) => evidenceFromTest(spec, test, testCounts));
  const omittedEligibleFailures = eligibleFailureCount - eligibleFailures.length;
  return {
    runStatus: 'unknown',
    runStatusSource: 'unavailable-in-playwright-json-report',
    testCounts,
    eligibleFailures,
    eligibleFailureCount,
    omittedEligibleFailures,
    truncated: omittedEligibleFailures > 0,
  };
}

function budgetExceededTriage() {
  return {
    classification: 'INCONCLUSIVE',
    confidence: 0.1,
    reason: 'AI triage batch time budget exhausted; diagnosis was not completed.',
  };
}

async function triageFailures(failures, provider, { budgetMs = DEFAULT_TRIAGE_BUDGET_MS, now = Date.now } = {}) {
  if (!Number.isSafeInteger(budgetMs) || budgetMs < 1 || typeof now !== 'function') {
    throw new Error('TRIAGE_BUDGET_INVALID');
  }
  const startedAt = now();
  const getRemainingMs = () => budgetMs - (now() - startedAt);
  const results = [];
  for (const evidence of failures) {
    const triage = getRemainingMs() <= 0
      ? budgetExceededTriage()
      : await triageFailure(evidence, provider, { getRemainingMs });
    results.push({ ...evidence, triage });
  }
  return results;
}

function readReportFile(file, maxBytes = MAX_TRIAGE_REPORT_BYTES) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw createReportError('TRIAGE_REPORT_LIMIT_INVALID');
  const descriptor = fs.openSync(file, 'r');
  const chunks = [];
  const buffer = Buffer.alloc(Math.min(REPORT_READ_CHUNK_BYTES, maxBytes + 1));
  let total = 0;
  try {
    if (fs.fstatSync(descriptor).size > maxBytes) throw createReportError('TRIAGE_REPORT_TOO_LARGE');
    while (true) {
      const bytesToRead = Math.min(buffer.length, maxBytes - total + 1);
      const bytesRead = fs.readSync(descriptor, buffer, 0, bytesToRead, total);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > maxBytes) throw createReportError('TRIAGE_REPORT_TOO_LARGE');
      chunks.push(Buffer.from(buffer.subarray(0, bytesRead)));
    }
  } finally {
    fs.closeSync(descriptor);
  }
  return Buffer.concat(chunks, total).toString('utf8');
}

function loadEvidence(args = process.argv.slice(2)) {
  if (args.includes('--selftest')) {
    return {
      runStatus: 'unknown',
      runStatusSource: 'selftest',
      testCounts: { total: 1, expected: 0, unexpected: 1, flaky: 0, skipped: 0 },
      eligibleFailures: [{
        testName: 'self-test failure remains separate from advisory triage',
        runStatus: 'unknown',
        runStatusSource: 'selftest',
        testOutcome: 'unexpected',
        attemptStatus: 'failed',
        attempts: [{ retry: 0, status: 'failed' }],
        failureMessage: 'Expected application state was not observed',
        stack: 'Error: expect(locator).toBeVisible() failed',
        retry: 0,
        testCounts: { total: 1, expected: 0, unexpected: 1, flaky: 0, skipped: 0 },
      }],
      eligibleFailureCount: 1,
      omittedEligibleFailures: 0,
      truncated: false,
    };
  }
  const file = args[0] || 'artifacts/playwright-results.json';
  if (!fs.existsSync(file)) return evidenceFromReport({ suites: [] });
  let report;
  try {
    report = JSON.parse(readReportFile(file));
  } catch (error) {
    if (error.code && error.code.startsWith('TRIAGE_REPORT_')) throw error;
    throw createReportError('TRIAGE_REPORT_INVALID_JSON');
  }
  return evidenceFromReport(report);
}

function renderHelp() {
  return [
    'Playwright AI triage (advisory only)',
    'Usage: npm run triage -- [report.json]',
    '       npm run triage -- --help',
    '',
    'Reports runStatus, testOutcome, and final attemptStatus separately.',
    'Unexpected tests with a failure message and a failed or timed-out final attempt are eligible.',
    `At most ${MAX_TRIAGE_FAILURES} failures are triaged per report; the batch budget is ${DEFAULT_TRIAGE_BUDGET_MS / 1000} seconds.`,
    `Reports are limited to ${MAX_TRIAGE_REPORT_BYTES / (1024 * 1024)} MiB and a nesting depth of ${MAX_TRIAGE_SUITE_DEPTH}.`,
    'Each advisory is listed under eligibleFailures in report order; any omitted failures are counted explicitly.',
    'INCONCLUSIVE is a triage classification only, not a Playwright verdict.',
  ].join('\n') + '\n';
}

async function main(args = process.argv.slice(2)) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    process.stdout.write(renderHelp());
    return;
  }
  const selftest = args.length === 1 && args[0] === '--selftest';
  if ((!selftest && args.some(arg => arg.startsWith('-'))) || args.length > 1) {
    process.stderr.write('Usage: npm run triage -- [report.json] (use --help for details)\n');
    process.exitCode = 1;
    return;
  }
  let evidence;
  try {
    evidence = loadEvidence(args);
  } catch {
    process.stderr.write('Invalid or oversized Playwright JSON report.\n');
    process.exitCode = 1;
    return;
  }

  // The self-test must stay offline even when .env.ai or ambient AI_* variables are set.
  const provider = selftest
    ? async () => { throw new Error('Simulated provider unavailable'); }
    : undefined;
  const results = await triageFailures(evidence.eligibleFailures, provider);

  if (selftest && (results.length !== 1 || results[0].testOutcome !== 'unexpected' ||
      results[0].attemptStatus !== 'failed' || results[0].triage.classification !== 'INCONCLUSIVE')) {
    throw new Error('TRIAGE_SELFTEST_FAILED');
  }

  const eligibleFailures = results.map(result => ({
    testName: result.testName,
    testOutcome: result.testOutcome,
    attemptStatus: result.attemptStatus,
    attempts: result.attempts,
    retry: result.retry,
    ...(result.failureMessage ? { failureMessage: result.failureMessage } : {}),
    ...(result.stack ? { stack: result.stack } : {}),
    triage: result.triage,
  }));
  console.log(JSON.stringify({
    runStatus: evidence.runStatus,
    runStatusSource: evidence.runStatusSource,
    testCounts: evidence.testCounts,
    eligibleFailureCount: evidence.eligibleFailureCount,
    omittedEligibleFailures: evidence.omittedEligibleFailures,
    truncated: evidence.truncated,
    eligibleFailures,
  }, null, 2));
}

if (require.main === module) {
  main().catch(() => {
    process.stderr.write('AI triage could not complete safely.\n');
    process.exitCode = 1;
  });
}

module.exports = {
  DEFAULT_TRIAGE_BUDGET_MS,
  MAX_TRIAGE_FAILURES,
  MAX_TRIAGE_REPORT_BYTES,
  MAX_TRIAGE_SUITE_DEPTH,
  evidenceFromReport,
  loadEvidence,
  main,
  readReportFile,
  renderHelp,
  stripAnsi,
  triageFailures,
};
