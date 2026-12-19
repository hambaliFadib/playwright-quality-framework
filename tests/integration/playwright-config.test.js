'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const test = require('node:test');

const repositoryRoot = path.resolve(__dirname, '../..');
const configProbe = "process.stdout.write(JSON.stringify(require('./playwright.config').use.trace))";

function loadTraceMode(traceMode) {
  const env = { ...process.env, PQF_EVIDENCE_ENABLED: 'false' };
  if (traceMode === undefined) delete env.PQF_TRACE_MODE;
  else env.PQF_TRACE_MODE = traceMode;

  return spawnSync(process.execPath, ['-e', configProbe], {
    cwd: repositoryRoot,
    env,
    encoding: 'utf8',
  });
}

test('trace capture is off by default to avoid retaining sensitive application data', () => {
  const result = loadTraceMode(undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout), 'off');
});

test('retain-on-failure can capture evidence even when the execution core disables retries', () => {
  const result = loadTraceMode('retain-on-failure');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout), 'retain-on-failure');
});

test('unsupported trace modes fail configuration instead of silently weakening evidence', () => {
  const result = loadTraceMode('always');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /PQF_TRACE_MODE/);
});
