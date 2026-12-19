const { test, expect } = require('../../src/fixtures/test.fixture');

test('Chromium runner renders a deterministic page in its configured mode', async ({ page }, testInfo) => {
  const html = '<!doctype html><html><head><title>PQF Browser Smoke</title></head>'
    + '<body><main data-testid="smoke-status">Browser ready</main></body></html>';
  await page.goto(`data:text/html;base64,${Buffer.from(html).toString('base64')}`);
  await expect(page).toHaveTitle('PQF Browser Smoke');
  await expect(page.getByTestId('smoke-status')).toHaveText('Browser ready');
  const isHeadless = await page.evaluate(() => globalThis.navigator.userAgent.includes('HeadlessChrome'));
  expect(isHeadless).toBe(testInfo.project.use.headless);
});
