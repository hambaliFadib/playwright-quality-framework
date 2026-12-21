const base = require('@playwright/test');
const { ApplicationShellPage } = require('../pages/application-shell.page');
const { DatabaseManagerPage } = require('../pages/database-manager.page');
const { LoginPage } = require('../pages/login.page');
const { ProductPage } = require('../pages/product.page');
const { HmxSessionFlow } = require('./hmx-session-flow');
const {
  createHmxAuthContext,
  getHmxAuthStatePath,
  readHmxAuthState,
  saveHmxAuthState,
} = require('./hmx-auth-state');

const test = base.test.extend({
  databaseManagerPage: async ({ page }, use) => {
    await use(new DatabaseManagerPage(page));
  },
  loginPage: async ({ page }, use) => {
    await use(new LoginPage(page));
  },
  applicationShellPage: async ({ page }, use) => {
    await use(new ApplicationShellPage(page));
  },
  productPage: async ({ hmxAuthenticatedPage }, use) => {
    await use(new ProductPage(hmxAuthenticatedPage));
  },
  hmxStorageState: [async ({ browserName, browser }, use, workerInfo) => {
    if (!process.env.BASE_URL) {
      throw new Error('BASE_URL must be configured before using the HMX authenticated-page fixture');
    }
    if (process.env.PQF_TRACE_MODE === 'retain-on-failure') {
      throw new Error('HMX credential setup requires PQF_TRACE_MODE=off so traces do not retain credential input');
    }

    const statePath = getHmxAuthStatePath(workerInfo.project.name, workerInfo.parallelIndex);
    const savedState = await readHmxAuthState(statePath);
    const prepare = async (authBrowser, manualMfaEnabled) => {
      const context = await createHmxAuthContext(authBrowser, process.env.BASE_URL, savedState);
      try {
        const page = await context.newPage();
        await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 45_000 });
        const flow = new HmxSessionFlow(page, { manualMfaEnabled });
        const { entryPath } = await flow.authenticate({
          baseURL: process.env.BASE_URL,
          databaseName: process.env.DATABASE,
          username: process.env.HMX_USERNAME,
          password: process.env.HMX_PASSWORD,
        });
        return { entryPath, storageState: await saveHmxAuthState(context, statePath) };
      } finally {
        await context.close();
      }
    };

    const backgroundBrowser = await base[browserName].launch({ headless: true });
    let prepared;
    try {
      prepared = await prepare(backgroundBrowser, false);
    } catch (error) {
      if (error.code !== 'HMX_MFA_REQUIRED' || workerInfo.project.use.headless !== false) throw error;
    } finally {
      await backgroundBrowser.close();
    }
    if (!prepared) {
      console.log('[HMX] MFA is required; complete it directly in the browser.');
      prepared = await prepare(browser, true);
    }
    await use(prepared);
  }, { scope: 'worker', timeout: 180_000 }],
  storageState: async ({ hmxStorageState }, use) => {
    await use(hmxStorageState.storageState);
  },
  hmxAuthenticatedPage: async ({ page, databaseManagerPage, loginPage, applicationShellPage, hmxStorageState }, use) => {
    const sessionFlow = new HmxSessionFlow(page, {
      timeout: 30_000,
      databaseManagerPage,
      loginPage,
      applicationShellPage,
    });
    const entryState = await sessionFlow.resumeSession(process.env.DATABASE, hmxStorageState.entryPath);
    console.log(`[HMX] Restored session entry: ${entryState}`);
    await use(page);
  },
});

module.exports = { test, expect: base.expect };
