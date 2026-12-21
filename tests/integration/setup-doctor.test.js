'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const test = require('node:test');
const { isSupportedNodeVersion } = require('../../scripts/setup-doctor');

const ROOT = path.resolve(__dirname, '../..');

function runSetupDoctor(args = [], env = process.env) {
  return spawnSync(process.execPath, ['scripts/setup-doctor.js', ...args], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    timeout: 20_000,
    windowsHide: true,
    shell: false,
  });
}

test('setup doctor help explains its read-only checks and remediation commands', () => {
  const result = runSetupDoctor(['--help']);

  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /Usage: npm run doctor:setup/);
  assert.match(result.stdout, /read-only/);
  assert.match(result.stdout, /npm run help/);
});

test('configured HMX scenarios warn about missing BASE_URL without printing its value', () => {
  const env = { ...process.env };
  delete env.BASE_URL;
  const result = runSetupDoctor([], env);

  assert.equal(result.error, undefined);
  assert.match(result.stdout, /E2E scenario suite: application scenarios are present/);
  assert.match(result.stdout, /BASE_URL is not set; relative AUT routes may need it in \.env/);
  assert.doesNotMatch(result.stdout, /BASE_URL=.*https?:/);
  assert.equal(result.stderr, '');
});

test('invalid BASE_URL is rejected without echoing potentially sensitive URL content', () => {
  const sensitiveUrl = 'https://operator:secret-sentinel@example.invalid';
  const result = runSetupDoctor([], { ...process.env, BASE_URL: sensitiveUrl });

  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /BASE_URL must be a valid HTTP\(S\) URL without credentials/);
  assert.doesNotMatch(`${result.stdout}\n${result.stderr}`, /secret-sentinel|operator/);
});

test('setup doctor rejects unknown options without echoing them', () => {
  const result = runSetupDoctor(['--private-option-sentinel']);

  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Usage: npm run doctor:setup/);
  assert.doesNotMatch(result.stderr, /private-option-sentinel/);
});

test('setup doctor honors the Node engine range declared by the starter', () => {
  assert.equal(isSupportedNodeVersion('22.13.0'), true);
  assert.equal(isSupportedNodeVersion('22.23.5'), true);
  assert.equal(isSupportedNodeVersion('22.12.99'), false);
  assert.equal(isSupportedNodeVersion('23.0.0'), false);
  assert.equal(isSupportedNodeVersion('not-a-version'), false);
});
