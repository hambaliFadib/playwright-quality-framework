'use strict';

const { ApplicationShellPage } = require('../pages/application-shell.page');
const { DatabaseManagerPage } = require('../pages/database-manager.page');
const { LoginPage } = require('../pages/login.page');

async function waitForVisibleState(page, states, timeout) {
  if (page.isClosed()) throw new Error('HMX page closed while waiting for an authentication state');

  try {
    return await Promise.any(states.map(({ name, locator }) =>
      locator.waitFor({ state: 'visible', timeout }).then(() => name)));
  } catch {
    if (page.isClosed()) throw new Error('HMX page closed before an authentication state appeared');
    throw new Error(`No expected HMX authentication state became visible: ${states.map(({ name }) => name).join(', ')}`);
  }
}

class HmxSessionFlow {
  constructor(page, {
    timeout = 120_000,
    manualMfaEnabled = false,
    databaseManagerPage = new DatabaseManagerPage(page),
    loginPage = new LoginPage(page),
    applicationShellPage = new ApplicationShellPage(page),
  } = {}) {
    this.page = page;
    this.timeout = timeout;
    this.manualMfaEnabled = manualMfaEnabled;
    this.databaseManagerPage = databaseManagerPage;
    this.loginPage = loginPage;
    this.applicationShellPage = applicationShellPage;
  }

  async waitForManualMfaCompletion() {
    if (!this.manualMfaEnabled) {
      throw Object.assign(new Error('HMX MFA requires a headed local run; use npm run test:headed and enter the code in the browser'), { code: 'HMX_MFA_REQUIRED' });
    }

    return waitForVisibleState(this.page, [
      { name: 'database-manager', locator: this.databaseManagerPage.heading },
      { name: 'application-login', locator: this.loginPage.usernameInput },
      { name: 'application-shell', locator: this.applicationShellPage.readyMarker },
      { name: 'login-error', locator: this.loginPage.loginError },
    ], this.timeout);
  }

  async resumeSession(databaseName, entryPath) {
    const shell = { name: 'application-shell', locator: this.applicationShellPage.readyMarker };
    const database = { name: 'database-manager', locator: this.databaseManagerPage.heading };
    const login = { name: 'application-login', locator: this.loginPage.usernameInput };
    const mfa = { name: 'mfa-required', locator: this.loginPage.mfaPrompt };
    const states = [shell, database, login, mfa];
    const open = (path) => this.page.goto(path, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    let state;
    if (entryPath && entryPath !== '/') {
      try {
        const response = await open(entryPath);
        if (response?.ok()) state = await waitForVisibleState(this.page, states, this.timeout);
      } catch (error) {
        if (this.page.isClosed()) throw error;
      }
      if (state !== shell.name && state !== database.name) {
        await open('/');
        state = undefined;
      }
    } else if (entryPath === '/') {
      await open('/');
    }
    state ??= await waitForVisibleState(this.page, states, this.timeout);
    const selectedDatabase = state === database.name;
    if (state === database.name) {
      if (typeof databaseName !== 'string' || !databaseName.trim()) {
        throw new Error('DATABASE must be configured when the HMX database manager is shown');
      }
      await this.databaseManagerPage.openDatabaseLogin(databaseName);
      state = await waitForVisibleState(this.page, [shell, login, mfa], this.timeout);
    }
    if (state !== shell.name) {
      throw new Error(`Restored HMX session requires authentication (${state}); no credentials were submitted by the scenario fixture`);
    }
    return selectedDatabase ? 'database-manager' : 'application-shell';
  }

  async authenticate({ databaseName, username, password, baseURL } = {}) {
    if (this.page.isClosed()) throw new Error('Cannot authenticate on a closed HMX page');

    let state = await waitForVisibleState(this.page, [
      { name: 'database-manager', locator: this.databaseManagerPage.heading },
      { name: 'application-login', locator: this.loginPage.usernameInput },
      { name: 'application-shell', locator: this.applicationShellPage.readyMarker },
      { name: 'mfa-required', locator: this.loginPage.mfaPrompt },
    ], this.timeout);
    let loginStartState = state;
    if (state === 'application-login' && await this.loginPage.hasDatabaseManagementEntry()) {
      loginStartState = 'database-management';
    }
    let databaseManagementEntryHandled = false;

    for (let transition = 0; transition < 8; transition += 1) {
      if (state === 'database-manager') {
        if (typeof databaseName !== 'string' || !databaseName.trim()) {
          throw new Error('DATABASE must be configured when the HMX database manager is shown');
        }
        await this.databaseManagerPage.openDatabaseLogin(databaseName);
        state = await waitForVisibleState(this.page, [
          { name: 'application-login', locator: this.loginPage.usernameInput },
          { name: 'application-shell', locator: this.applicationShellPage.readyMarker },
          { name: 'mfa-required', locator: this.loginPage.mfaPrompt },
        ], this.timeout);
        continue;
      }

      if (state === 'application-login') {
        if (!databaseManagementEntryHandled && await this.loginPage.hasDatabaseManagementEntry()) {
          databaseManagementEntryHandled = true;
          await this.loginPage.openDatabaseManager();
          state = await waitForVisibleState(this.page, [
            { name: 'database-manager', locator: this.databaseManagerPage.heading },
            { name: 'application-shell', locator: this.applicationShellPage.readyMarker },
            { name: 'login-error', locator: this.loginPage.loginError },
          ], this.timeout);
          continue;
        }

        await this.loginPage.signIn({ username, password });
        try {
          state = await waitForVisibleState(this.page, [
            { name: 'application-shell', locator: this.applicationShellPage.readyMarker },
            { name: 'login-error', locator: this.loginPage.loginError },
            { name: 'mfa-required', locator: this.loginPage.mfaPrompt },
            { name: 'database-manager', locator: this.databaseManagerPage.heading },
          ], this.timeout);
        } catch {
          await this.loginPage.clearCredentials();
          throw new Error('HMX login was submitted but no recognized app-shell, database manager, error, or MFA state appeared');
        }

        if (state === 'mfa-required') await this.loginPage.clearCredentials();
        if (state === 'login-error') {
          await this.loginPage.clearCredentials();
          throw new Error('HMX rejected the login; credential values were omitted from diagnostics');
        }
        continue;
      }

      if (state === 'mfa-required') {
        state = await this.waitForManualMfaCompletion();
        continue;
      }

      if (state === 'login-error') {
        await this.loginPage.clearCredentials();
        throw new Error('HMX authentication did not complete after the MFA step; credential values were omitted from diagnostics');
      }

      if (state === 'application-shell') {
        if (!baseURL) return { state, loginStartState };
        const location = new URL(this.page.url());
        const safePath = location.origin === new URL(baseURL).origin
          && !location.pathname.startsWith('//')
          && !/(?:^|\/)(?:login|oauth2?|oidc|authorize|callback|sso)(?:\/|$)/i.test(location.pathname);
        return { state, loginStartState, entryPath: safePath ? location.pathname : '/' };
      }

      throw new Error(`HMX did not reach the authenticated app shell; observed state: ${state}`);
    }

    throw new Error('HMX authentication exceeded the expected state transitions');
  }
}

module.exports = { HmxSessionFlow, waitForVisibleState };
