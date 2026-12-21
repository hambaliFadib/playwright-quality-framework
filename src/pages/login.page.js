'use strict';

class LoginPage {
  constructor(page) {
    this.page = page;
    this.usernameInput = page.getByPlaceholder(/username|e-?mail/i);
    this.passwordInput = page.getByPlaceholder(/password/i);
    this.loginButton = page.getByRole('button', { name: /^(?:login|sign in)$/i });
    this.databaseManagementLink = page.getByText('Database Management', { exact: true });
    this.loginError = page.getByRole('alert');
    this.mfaPrompt = page.getByText(/one[- ]time (?:password|code)|verification code|authenticator|two-factor|multi-factor|\bMFA\b/i);
  }

  async hasDatabaseManagementEntry() {
    return this.databaseManagementLink.isVisible().catch(() => false);
  }

  async openDatabaseManager() {
    if (this.page.isClosed()) throw new Error('Cannot open the HMX database manager on a closed page');
    const count = await this.databaseManagementLink.count();
    if (count !== 1) {
      throw new Error(`Expected exactly one Database Management entry; found ${count}`);
    }
    await this.databaseManagementLink.click();
  }

  async signIn({ username, password } = {}) {
    if (this.page.isClosed()) throw new Error('Cannot submit HMX credentials on a closed page');
    if (typeof username !== 'string' || !username.trim() || typeof password !== 'string' || !password) {
      throw new Error('HMX_USERNAME and HMX_PASSWORD must be configured before login');
    }

    try {
      await this.usernameInput.fill(username);
      await this.passwordInput.fill(password);
      await this.loginButton.click();
    } catch {
      await this.clearCredentials();
      throw new Error('HMX credential form submission failed; credential values were omitted from diagnostics');
    }
  }

  async clearCredentials() {
    if (this.page.isClosed()) return;
    for (const input of [this.usernameInput, this.passwordInput]) {
      const isVisible = await input.isVisible().catch(() => false);
      if (isVisible) await input.fill('', { timeout: 1_000 }).catch(() => {});
    }
  }
}

module.exports = { LoginPage };
