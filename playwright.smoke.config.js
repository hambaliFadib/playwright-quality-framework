const { defineConfig } = require('@playwright/test');

const mode = process.env.PQF_SMOKE_MODE || 'headless';
if (!['headless', 'headed'].includes(mode)) {
  throw new Error('PQF_SMOKE_MODE must be "headless" or "headed".');
}

// Keep browser readiness independent of application E2E and optional PQP reporters.
module.exports = defineConfig({
  testDir: './tests/browser-smoke',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: [
    ['list'],
    ['html', { outputFolder: `playwright-report/browser-smoke/${mode}`, open: 'never' }],
    ['json', { outputFile: `artifacts/browser-smoke/${mode}/results.json` }],
  ],
  outputDir: `test-results/browser-smoke/${mode}`,
  projects: [{ name: 'chromium', use: { browserName: 'chromium', headless: mode === 'headless' } }],
});
