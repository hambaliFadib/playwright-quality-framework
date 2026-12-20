'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const test = require('node:test');

const projectRoot = path.resolve(__dirname, '../..');

function runSelectorDoctor(input, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/selector-doctor.js', ...args], {
      cwd: projectRoot,
      env: {
        ...process.env,
        AI_API_KEY: '',
        AI_BASE_URL: '',
        AI_MODEL: '',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(input);
  });
}

test('selector doctor CLI reads bounded evidence from stdin and works without an AI provider', async () => {
  const result = await runSelectorDoctor(JSON.stringify({
    testName: 'observed locator failure',
    playwrightStatus: 'failed',
    originalSelector: 'button.submit-old',
    failureMessage: 'Expected the submit button to be visible.',
    observedCandidates: ["getByRole('button', { name: 'Submit' })"],
  }));

  assert.equal(result.code, 0);
  assert.equal(result.stderr, '');
  assert.equal(JSON.parse(result.stdout).decision, 'INCONCLUSIVE');
  assert.equal(JSON.parse(result.stdout).proposedSelector, null);
});

test('selector doctor CLI rejects malformed and oversized input without echoing it', async (t) => {
  await t.test('malformed JSON', async () => {
    const result = await runSelectorDoctor('{"private":"must not be echoed"');
    assert.equal(result.code, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /Invalid JSON input/);
    assert.doesNotMatch(result.stderr, /must not be echoed/);
  });

  await t.test('oversized input', async () => {
    const oversized = 'x'.repeat(16 * 1024 + 1);
    const result = await runSelectorDoctor(oversized);
    assert.equal(result.code, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /Input exceeds the 16 KiB limit/);
    assert.doesNotMatch(result.stderr, /x{20}/);
  });
});

test('selector doctor CLI normalizes larger Playwright reports without contacting an AI provider', async () => {
  const report = {
    futureReportMetadata: 'x'.repeat(20 * 1024),
    suites: [{
      title: 'chromium',
      specs: [{
        id: 'dynamic-spec-id',
        title: 'test title may change',
        file: 'tests/e2e/dynamic.spec.js',
        tests: [{
          projectName: 'chromium',
          status: 'unexpected',
          results: [{ status: 'failed', retry: 0, error: { message: 'locator failed' } }],
        }],
      }],
    }],
  };
  const serialized = JSON.stringify(report);
  assert.ok(Buffer.byteLength(serialized) > 16 * 1024);

  const result = await runSelectorDoctor(serialized, ['--report']);
  assert.equal(result.code, 0);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), {
    schemaVersion: 1,
    failures: [{
      schemaVersion: 1,
      source: 'playwright-json',
      identity: {
        specId: 'dynamic-spec-id',
        projectName: 'chromium',
        file: 'tests/e2e/dynamic.spec.js',
        line: null,
        column: null,
        titlePath: ['chromium', 'test title may change'],
      },
      attempt: { status: 'failed', retry: 0, testStatus: 'unexpected' },
      originalSelector: null,
      failureMessage: 'locator failed',
      observedCandidates: [],
    }],
    truncated: false,
  });
});

test('selector doctor CLI rejects unknown modes without echoing arguments', async () => {
  const result = await runSelectorDoctor('{}', ['--unknown-mode']);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /Usage:/);
  assert.doesNotMatch(result.stderr, /unknown-mode/);
});

test('selector doctor CLI supports --help without reading stdin or contacting a provider', async () => {
  const result = await runSelectorDoctor('sensitive-input-sentinel', ['--help']);

  assert.equal(result.code, 0);
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /Usage: npm run doctor:selector/);
  assert.match(result.stdout, /--report/);
  assert.doesNotMatch(result.stdout, /sensitive-input-sentinel/);
});
