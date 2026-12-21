'use strict';

class ProductPage {
  constructor(page, { timeout = 30_000 } = {}) {
    this.page = page;
    this.timeout = timeout;
    this.searchInput = page.locator('input[aria-label="Search"][data_uniq="searchbar_input_text"]');
    this.list = page.locator('.hx-list-view:visible');
    this.skeleton = page.locator('.hx-list-view-skeleton-loading');
    this.companyContext = page.locator('.hx-company-picker-trigger');
  }

  get form() {
    return this.page.locator('.hx-form-view:visible').last();
  }

  get nameInput() {
    return this.form.locator('[data-fieldname="name"] input:visible').first();
  }

  get displayedName() {
    return this.form.locator('[data-fieldname="name"] .hx-text-field-view > span.text-field:visible');
  }

  get codeField() {
    return this.form.locator('.form-field-wrapper[data-fieldname="default_code"]');
  }

  get createButton() {
    return this.page.getByRole('button', { name: 'Create', exact: true });
  }

  get saveButton() {
    return this.form.locator('[data_uniq="btn_save"]');
  }

  get editButton() {
    return this.form.locator('[data_uniq="btn_edit"]');
  }

  productRow(productName, code) {
    const name = typeof productName === 'string' ? productName.trim() : '';
    if (!name) throw new Error('Product row name must be a non-empty string');
    const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const displayName = code
      ? this.page.getByText(`[${code}] ${name}`, { exact: true })
      : this.page.getByText(new RegExp(`^(?:\\[[^\\]]+\\]\\s*)?${escapedName}$`));
    const rows = this.list.locator('.hx-list-view-tr').filter({ has: displayName });
    return code ? rows.filter({ has: this.page.getByText(code, { exact: true }) }) : rows;
  }

  async openProducts(applicationShellPage) {
    await applicationShellPage.readyMarker.waitFor({ state: 'visible', timeout: this.timeout });
    await applicationShellPage.readyMarker.click();
    await this.page.getByRole('menuitem', { name: 'Inventory', exact: true })
      .click({ timeout: this.timeout });
    await this.page.getByRole('link', { name: 'Inventory Dashboard', exact: true })
      .waitFor({ state: 'visible', timeout: this.timeout });
    await this.page.getByRole('link', { name: 'Products', exact: true })
      .click({ timeout: this.timeout });
    await this.openListView();
  }

  async openListView() {
    await this.page.evaluate(async () => {
      /* global viewsUtils */
      const action = await viewsUtils.loadAction({ xmlid: 'core_inventory.action_product_window' });
      if (!action) throw new Error('Product action is unavailable');
      await viewsUtils.processAction(action);
    });
    const listModeButton = this.page.locator('[data_uniq="btn_control_modes_mode_list"]');
    await listModeButton.waitFor({ state: 'visible', timeout: this.timeout });
    await listModeButton.click();
    await this.list.waitFor({ state: 'visible', timeout: this.timeout });
    await this.waitForListReady();
  }

  async waitForListReady() {
    if (await this.skeleton.count()) {
      await this.skeleton.first().waitFor({ state: 'detached', timeout: this.timeout });
    }
  }

  async search(productName) {
    const name = typeof productName === 'string' ? productName.trim() : '';
    if (!name) throw new Error('Product search name must be a non-empty string');

    await this.searchInput.waitFor({ state: 'visible', timeout: this.timeout });
    await this.searchInput.fill(name);
    await this.searchInput.press('Enter');
    if (await this.list.count()) await this.waitForListReady();
  }

  async productNameExists(name) {
    const [response] = await Promise.all([
      this.page.waitForResponse(response =>
        new URL(response.url()).pathname === '/hmx_api/record/search_read'
        && response.request().postData()?.includes(name), { timeout: this.timeout }),
      this.search(name),
    ]);
    if (!response.ok() || await response.finished()) {
      throw new Error('Product name lookup failed; uniqueness could not be checked');
    }
    await this.waitForListReady();
    return (await this.productRow(name).count()) > 0;
  }

  async open(productName, code) {
    const row = this.productRow(productName, code);
    const rowCount = await row.count();
    if (rowCount !== 1) {
      throw new Error(`Expected one exact Product row before opening; found ${rowCount}`);
    }
    await row.locator('td.hx-list-view-detail-view .hx-list-view-button-detail-view')
      .click({ timeout: this.timeout });
    await this.form.waitFor({ state: 'visible', timeout: this.timeout });
  }

  async ensureCategorySelected(category) {
    const categoryInput = this.form.locator('[data-fieldname="categ"] input:visible').first();
    await categoryInput.waitFor({ state: 'visible', timeout: this.timeout });
    const selected = (await categoryInput.inputValue()).trim();
    if (!category && selected) return;

    await categoryInput.click();
    if (category) {
      await categoryInput.fill('');
      await categoryInput.pressSequentially(category);
    }
    const dropdown = this.page.locator('.m2o-dropdown:visible');
    const options = dropdown.locator('.m2o-dropdown-item:not(.m2o-disabled):not(.m2o-create)');
    const option = category ? options.and(dropdown.getByText(category, { exact: true })).or(
      options.filter({ has: this.page.getByText(category, { exact: true }) }),
    ) : options.first();
    await option.click({ timeout: this.timeout });
    await dropdown.waitFor({ state: 'hidden', timeout: this.timeout });
    const committed = (await categoryInput.inputValue()).trim();
    if (category ? committed !== category : !committed) {
      throw new Error('Product category selection did not commit the intended category');
    }
  }

  async prepareCreate(productName, category) {
    const name = typeof productName === 'string' ? productName.trim() : '';
    if (!name) throw new Error('Product name must be a non-empty string');

    await this.createButton.click({ timeout: this.timeout });
    await this.form.waitFor({ state: 'visible', timeout: this.timeout });
    await this.nameInput.fill(name);
    await this.ensureCategorySelected(category);
  }

  async saveNewProduct() {
    await this.saveButton.click({ timeout: this.timeout });
    const requiredCode = this.page.getByText('Product Code is required', { exact: true })
      .or(this.codeField.getByText('This field is required', { exact: true })).first();
    const outcome = await Promise.race([
      this.saveButton.waitFor({ state: 'hidden', timeout: this.timeout }).then(() => 'closed'),
      requiredCode.waitFor({ state: 'visible', timeout: this.timeout }).then(() => 'missing-code'),
    ]);
    if (outcome === 'missing-code' || await requiredCode.isVisible()) {
      throw new Error('Product Code is required: STG rejected Save without an automatically generated code');
    }
  }

  async readProductCode() {
    const values = await this.codeField.locator('div.hx-text-field-view > span.text-field:visible').allTextContents();
    const value = values.length === 1 ? values[0].trim() : '';
    return /^[-–—]+$/.test(value) ? '' : value;
  }

  async rename(productName) {
    const name = typeof productName === 'string' ? productName.trim() : '';
    if (!name) throw new Error('Product name must be a non-empty string');

    await this.editButton.click({ timeout: this.timeout });
    await this.nameInput.fill(name);
    await this.saveButton.click({ timeout: this.timeout });
    await this.saveButton.waitFor({ state: 'hidden', timeout: this.timeout });
  }

  async archive(productNames, code) {
    if (!code) throw new Error(`Archive not attempted: missing persisted Product Code for ${productNames.join(' / ')}`);
    const names = [...new Set(productNames)]
      .filter((name) => typeof name === 'string' && name.trim())
      .map((name) => name.trim());
    let archivedCount = 0;

    for (const name of names) {
      await this.openListView();
      await this.search(name);
      const row = this.productRow(name, code);
      const rowCount = await row.count();
      if (rowCount === 0) continue;
      if (rowCount !== 1) {
        throw new Error(`Refusing to archive an ambiguous Product name; found ${rowCount} exact rows`);
      }

      const checkbox = row.locator('input.hx-list-view-checkbox-input');
      const checkboxLabel = row.locator('label.hx-list-view-checkbox');
      if (await checkbox.count() !== 1 || await checkboxLabel.count() !== 1) {
        throw new Error('Refusing to archive Product: the exact list row has no unique selection control');
      }
      if (!await checkbox.isChecked()) await checkboxLabel.click({ timeout: this.timeout });

      const actionButton = this.page.getByRole('button', { name: 'Action', exact: true });
      await actionButton.click({ timeout: this.timeout });
      const archiveAction = this.page.getByText('Archive', { exact: true })
        .and(this.page.locator(':visible'));
      const archiveActionCount = await archiveAction.count();
      if (archiveActionCount !== 1) {
        throw new Error(`Refusing to archive Product: expected one visible Archive action; found ${archiveActionCount}`);
      }
      await archiveAction.click({ timeout: this.timeout });

      const confirmation = this.page.getByRole('dialog').getByRole('button', { name: 'Archive', exact: true });
      const outcome = await Promise.race([
        confirmation.waitFor({ state: 'visible', timeout: this.timeout }).then(() => 'confirm'),
        row.waitFor({ state: 'hidden', timeout: this.timeout }).then(() => 'archived'),
      ]);
      if (outcome === 'confirm') {
        await confirmation.click({ timeout: this.timeout });
        await row.waitFor({ state: 'hidden', timeout: this.timeout });
      }
      if (await row.isVisible().catch(() => false)) {
        throw new Error('Product archive action completed without removing the exact row from the active list');
      }
      archivedCount += 1;
    }

    if (archivedCount === 0) {
      throw new Error('Product cleanup could not find the exact run-owned record in the active list');
    }
  }
}

module.exports = { ProductPage };
