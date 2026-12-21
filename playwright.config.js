const { defineConfig, devices } = require('@playwright/test');
const { isPqpReporterEnabled, hasValidOptInValue } = require('./src/integration/pqp-reporter-config');
const { outputFileFromEnvironment } = require('./src/core/run-report');

const pqpEvidenceOptIn = process.env.PQF_EVIDENCE_ENABLED;
if (!hasValidOptInValue(pqpEvidenceOptIn)) {
  console.error('PQF_EVIDENCE_ENABLED must be "true" or "false"; PQP integration remains disabled.');
}

const TRACE_MODES = new Set(['off', 'retain-on-failure']);
const traceMode = process.env.PQF_TRACE_MODE || 'off';
if (!TRACE_MODES.has(traceMode)) {
  throw new Error('PQF_TRACE_MODE must be "off" or "retain-on-failure".');
}

const reporters = [
  ['list'],
  ['html', { outputFolder: 'playwright-report', open: 'never' }],
  ['json', { outputFile: outputFileFromEnvironment(__dirname) }],
];


if (isPqpReporterEnabled(pqpEvidenceOptIn)) reporters.push(['./src/integration/pqp-reporter.js']);

const requestedBrowsers = new Set(
  (process.env.BROWSERS || '')
    .split(',')
    .map((browser) => browser.trim().toLowerCase())
    .filter(Boolean),
);

const browserProjects = [
  { name: 'chromium', device: 'Desktop Chrome' },
];

if (requestedBrowsers.has('all') || requestedBrowsers.has('firefox')) {
  browserProjects.push({ name: 'firefox', device: 'Desktop Firefox' });
}

if (requestedBrowsers.has('all') || requestedBrowsers.has('webkit')) {
  browserProjects.push({ name: 'webkit', device: 'Desktop Safari' });
}

module.exports = defineConfig({
  testDir: './tests/e2e',
  timeout: process.env.BASE_URL ? 180_000 : 30_000,
  expect: { timeout: 5_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.BASE_URL ? 1 : undefined,
  fullyParallel: false,
  reporter: reporters,
  use: {
    ...devices['Desktop Chrome'],
    browserName: 'chromium',
    baseURL: process.env.BASE_URL || undefined,
    actionTimeout: 10_000,
    navigationTimeout: 10_000,
    screenshot: process.env.BASE_URL ? 'off' : 'only-on-failure',
    trace: traceMode,
  },
  projects: browserProjects.map(({ name, device }) => ({
    name,
    use: { ...devices[device], browserName: name },
  })),
});
