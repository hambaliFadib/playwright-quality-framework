'use strict';

const { expect, test } = require('../../../src/fixtures/test.fixture');

test.use({ screenshot: 'off' });
test.describe.configure({ timeout: 180_000 });

test('completes the configured HMX login flow and reaches the authenticated app shell', async ({
  hmxAuthenticatedPage,
  applicationShellPage,
}) => {
  await expect(applicationShellPage.readyMarker).toBeVisible();
  void hmxAuthenticatedPage;
});
