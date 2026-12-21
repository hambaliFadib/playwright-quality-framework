'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const test = require('node:test');

const repositoryRoot = path.resolve(__dirname, '../..');
const configProbe = "process.stdout.write(JSON.stringify(require('./playwright.config').use.trace))";
const workersConfigProbe = "process.stdout.write(JSON.stringify(require('./playwright.config').workers ?? null))";
const screenshotConfigProbe = "process.stdout.write(JSON.stringify(require('./playwright.config').use.screenshot))";
const testTimeoutConfigProbe = "process.stdout.write(JSON.stringify(require('./playwright.config').timeout))";
const smokeConfigProbe = "const c=require('./playwright.smoke.config');const h=c.reporter.find(r=>r[0]==='html');const j=c.reporter.find(r=>r[0]==='json');process.stdout.write(JSON.stringify({headless:c.projects[0].use.headless,outputDir:c.outputDir,html:h&&h[1].outputFolder,json:j&&j[1].outputFile}))";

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

function loadSmokeConfig(mode) {
  const env = { ...process.env, PQF_SMOKE_MODE: mode };
  return spawnSync(process.execPath, ['-e', smokeConfigProbe], {
    cwd: repositoryRoot,
    env,
    encoding: 'utf8',
  });
}

function loadWorkers(baseUrl) {
  const env = { ...process.env, PQF_EVIDENCE_ENABLED: 'false' };
  if (baseUrl === undefined) delete env.BASE_URL;
  else env.BASE_URL = baseUrl;

  return spawnSync(process.execPath, ['-e', workersConfigProbe], {
    cwd: repositoryRoot,
    env,
    encoding: 'utf8',
  });
}

function loadScreenshotMode(baseUrl) {
  const env = { ...process.env, PQF_EVIDENCE_ENABLED: 'false' };
  if (baseUrl === undefined) delete env.BASE_URL;
  else env.BASE_URL = baseUrl;

  return spawnSync(process.execPath, ['-e', screenshotConfigProbe], {
    cwd: repositoryRoot,
    env,
    encoding: 'utf8',
  });
}

function loadTestTimeout(baseUrl) {
  const env = { ...process.env, PQF_EVIDENCE_ENABLED: 'false' };
  if (baseUrl === undefined) delete env.BASE_URL;
  else env.BASE_URL = baseUrl;

  return spawnSync(process.execPath, ['-e', testTimeoutConfigProbe], {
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

test('serializes configured AUT tests so one interactive HMX auth session can be reused', () => {
  const result = loadWorkers('https://aut.example.test');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout), 1);
});

test('leaves the empty starter worker count at Playwright default', () => {
  const result = loadWorkers(undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout), null);
});

test('disables screenshots for configured AUT runs that may require interactive MFA', () => {
  const result = loadScreenshotMode('https://aut.example.test');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout), 'off');
});

test('keeps failure screenshots enabled for the empty starter', () => {
  const result = loadScreenshotMode(undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout), 'only-on-failure');
});

test('allows time for interactive HMX authentication in configured AUT runs', () => {
  const result = loadTestTimeout('https://aut.example.test');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout), 180_000);
});

test('keeps the framework default test timeout when no AUT is configured', () => {
  const result = loadTestTimeout(undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout), 30_000);
});

test('browser smoke keeps headed and headless reports isolated and inspectable', () => {
  for (const mode of ['headless', 'headed']) {
    const result = loadSmokeConfig(mode);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {
      headless: mode === 'headed' ? false : true,
      outputDir: `test-results/browser-smoke/${mode}`,
      html: `playwright-report/browser-smoke/${mode}`,
      json: `artifacts/browser-smoke/${mode}/results.json`,
    });
  }
});

test('unsupported browser smoke modes fail configuration', () => {
  const result = loadSmokeConfig('unknown');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /PQF_SMOKE_MODE/);
});
