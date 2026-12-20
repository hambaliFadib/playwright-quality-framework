'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '../..');

function runHelp(args = []) {
  return spawnSync(process.execPath, ['scripts/help.js', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 20_000,
    windowsHide: true,
    shell: false,
  });
}

function runTriage(args = []) {
  const env = { ...process.env };
  delete env.AI_API_KEY;
  delete env.AI_BASE_URL;
  delete env.AI_MODEL;
  return spawnSync(process.execPath, ['scripts/ai-triage.js', ...args], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    timeout: 20_000,
    windowsHide: true,
    shell: false,
  });
}

test('help command lists every package script and routes users to detailed help', () => {
  const result = runHelp(['--help']);
  const scripts = require('../../package.json').scripts;

  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  for (const command of Object.keys(scripts)) {
    assert.ok(result.stdout.includes(`npm run ${command}`), `help output omitted ${command}`);
  }
  assert.match(result.stdout, /npm run doctor:setup -- --help/);
  assert.match(result.stdout, /npm run doctor:selector -- --help/);
  assert.match(result.stdout, /Scan tracked project files for secret patterns/);
});

test('help command rejects unknown options without echoing them', () => {
  const result = runHelp(['--private-option-sentinel']);

  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Usage: npm run help/);
  assert.doesNotMatch(result.stderr, /private-option-sentinel/);
});

test('triage command help explains its input and advisory-only status fields', () => {
  const result = runTriage(['--help']);

  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /Usage: npm run triage -- \[report\.json\]/);
  assert.match(result.stdout, /runStatus.*testOutcome.*attemptStatus/);
  assert.match(result.stdout, /At most 1000 failures/);
  assert.match(result.stdout, /batch budget is 300 seconds/);
  assert.match(result.stdout, /omitted failures are counted explicitly/);
  assert.match(result.stdout, /eligibleFailures/);
  assert.match(result.stdout, /INCONCLUSIVE.*not a Playwright verdict/);
});

test('triage command rejects unknown options without echoing them', () => {
  const result = runTriage(['--private-option-sentinel']);

  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Usage: npm run triage/);
  assert.doesNotMatch(result.stderr, /private-option-sentinel/);
});

test('triage CLI rejects malformed reports with a stable diagnostic only', () => {
  const result = runTriage(['README.md']);

  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /Invalid or oversized Playwright JSON report/);
  assert.doesNotMatch(result.stderr, /SyntaxError|README\.md|stack:/);
});

test('triage CLI exposes report failure caps and exact omission counts', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pqf-triage-cli-'));
  const reportPath = path.join(directory, 'report.json');
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const specs = Array.from({ length: 1001 }, (_unused, index) => ({
    title: `failure-${index}`,
    tests: [{
      expectedStatus: 'passed',
      status: 'unexpected',
      results: [{ status: 'failed', retry: 0, error: { message: `ordinary failure ${index}` } }],
    }],
  }));
  fs.writeFileSync(reportPath, JSON.stringify({ suites: [{ specs }] }));

  const result = runTriage([reportPath]);

  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.eligibleFailures.length, 1000);
  assert.equal(output.eligibleFailureCount, 1001);
  assert.equal(output.omittedEligibleFailures, 1);
  assert.equal(output.truncated, true);
});
