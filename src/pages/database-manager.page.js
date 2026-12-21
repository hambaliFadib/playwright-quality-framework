'use strict';

class DatabaseManagerPage {
  constructor(page, { timeout = 30_000 } = {}) {
    this.page = page;
    this.timeout = timeout;
    this.heading = page.getByText('Your Databases', { exact: true });
  }

  async openDatabaseLogin(databaseName) {
    if (this.page.isClosed()) throw new Error('Cannot select a database on a closed page');

    const name = typeof databaseName === 'string' ? databaseName.trim() : '';
    if (!name) throw new Error('Database name must be a non-empty string');

    await this.heading.waitFor({ state: 'visible', timeout: this.timeout });
    const databaseLabel = this.page.getByText(name, { exact: true });
    let databaseCount = await databaseLabel.count();
    if (databaseCount === 0) {
      try {
        await databaseLabel.waitFor({ state: 'visible', timeout: this.timeout });
      } catch {
        throw new Error('Configured database entry was not found in the database manager');
      }
      databaseCount = await databaseLabel.count();
    }
    if (databaseCount !== 1) {
      throw new Error(`Expected exactly one configured database entry; found ${databaseCount}`);
    }

    await databaseLabel.waitFor({ state: 'visible', timeout: this.timeout });
    const databaseCard = databaseLabel.locator(
      'xpath=ancestor::*[.//button[normalize-space(.)="Go to Login"]][1]',
    );
    const loginButton = databaseCard.getByRole('button', { name: /^go to login$/i });
    const buttonCount = await loginButton.count();
    if (buttonCount !== 1) {
      throw new Error(`Expected exactly one Go to Login action; found ${buttonCount}`);
    }

    await loginButton.click();
  }
}

module.exports = { DatabaseManagerPage };
