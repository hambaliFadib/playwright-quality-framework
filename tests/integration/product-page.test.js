'use strict';

const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { chromium } = require('@playwright/test');
const { ProductPage } = require('../../src/pages/product.page');

let browser;
let page;

before(async () => {
  browser = await chromium.launch({ headless: true });
  page = await browser.newPage();
});

after(async () => {
  await browser?.close();
});

test('search uses the Product Name search control without depending on its placeholder', async () => {
  await page.setContent('<input placeholder="Pinned" aria-label="Search" data_uniq="searchbar_input_text" type="text">');
  await page.locator('input').evaluate((input) => {
    input.dataset.entered = 'false';
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') input.dataset.entered = 'true';
    });
  });

  const productPage = new ProductPage(page);
  await productPage.search('Playwright Product QA-0427');

  assert.equal(await page.locator('input').inputValue(), 'Playwright Product QA-0427');
  assert.equal(await page.locator('input').getAttribute('data-entered'), 'true');
});

test('product row lookup matches the complete name rather than a partial suffix', async () => {
  await page.setContent(`
    <div class="hx-list-view">
      <table><tbody>
        <tr class="hx-list-view-tr"><td>Product QA-0427</td></tr>
        <tr class="hx-list-view-tr"><td>Product QA-04270</td></tr>
      </tbody></table>
    </div>
  `);

  const productPage = new ProductPage(page);

  assert.equal(await productPage.productRow('Product QA-0427').count(), 1);
});

test('finds the exact QA name when the list prepends a generated code', async () => {
  await page.setContent(`<div class="hx-list-view"><table><tbody>
    <tr class="hx-list-view-tr"><td>[AUTO-001] Product QA-0427</td><td>AUTO-001</td></tr>
    <tr class="hx-list-view-tr"><td>[AUTO-002] Product QA-04270</td><td>AUTO-002</td></tr>
  </tbody></table></div>`);
  const productPage = new ProductPage(page);
  assert.equal(await productPage.productRow('Product QA-0427').count(), 1);
  assert.equal(await productPage.productRow('Product QA-0427', 'AUTO-001').count(), 1);
  assert.equal(await productPage.productRow('Product QA-0427', 'AUTO-002').count(), 0);
});

test('leaves Save untouched until the asynchronously generated Product Code can be read', async () => {
  await page.setContent(`<button onclick="document.querySelector('.hx-form-view').hidden = false">Create</button>
    <div class="hx-form-view" hidden>
      <label data-fieldname="name"><input></label>
      <label data-fieldname="categ"><input value="Auto category"></label>
      <div class="form-field-wrapper" data-fieldname="default_code">
        <div class="form-field-label-wrapper">Product Code *</div>
        <input type="hidden" value="Not rendered">
        <div class="hx-text-field-view"><span class="text-field"></span></div>
      </div>
      <div class="hx-text-field-view"><span class="text-field">Unrelated value</span></div>
      <button data_uniq="btn_save" onclick="document.body.dataset.savedCode = document.querySelector('[data-fieldname=default_code] .text-field').textContent; this.hidden = true">Save</button>
    </div>`);
  const productPage = new ProductPage(page, { timeout: 500 });
  await productPage.prepareCreate('Product QA-0427');
  assert.equal(await productPage.readProductCode(), '');
  assert.equal(await page.locator('body').getAttribute('data-saved-code'), null);

  await page.locator('[data-fieldname="default_code"] .text-field').evaluate(value => { value.textContent = 'AUTO-0427'; });
  assert.equal(await productPage.readProductCode(), 'AUTO-0427');
  await productPage.saveNewProduct();
  assert.equal(await page.locator('body').getAttribute('data-saved-code'), 'AUTO-0427');
});

test('types the category and commits the exact inline option without Enter or Search more', async () => {
  await page.setContent(`
    <div class="hx-form-view">
      <div data-fieldname="categ"><input type="text" value=""></div>
      <div class="m2o-dropdown" hidden>
        <button class="m2o-dropdown-item">Existing category extra</button>
        <button class="m2o-dropdown-item" id="exact" hidden>Existing category</button>
        <button class="m2o-dropdown-see-more" onclick="document.body.dataset.modal = 'opened'">Search more</button>
      </div>
    </div>
    <script>
      const input = document.querySelector('[data-fieldname="categ"] input');
      const dropdown = document.querySelector('.m2o-dropdown');
      const exact = document.querySelector('#exact');
      input.addEventListener('click', () => { dropdown.hidden = false; });
      input.addEventListener('input', () => { exact.hidden = input.value !== exact.textContent; });
      input.addEventListener('keydown', event => { if (event.key === 'Enter') document.body.dataset.enter = 'pressed'; });
      exact.addEventListener('click', () => {
        document.body.dataset.selected = exact.textContent;
        dropdown.hidden = true;
      });
    </script>
  `);

  const productPage = new ProductPage(page, { timeout: 500 });
  await productPage.ensureCategorySelected('Existing category');

  assert.equal(await page.locator('[data-fieldname="categ"] input').inputValue(), 'Existing category');
  assert.equal(await page.locator('body').getAttribute('data-selected'), 'Existing category');
  assert.equal(await page.locator('body').getAttribute('data-modal'), null);
  assert.equal(await page.locator('body').getAttribute('data-enter'), null);
});

test('archives the exact run-owned Product through list selection and Action menu', async () => {
  await page.setContent(`
    <input aria-label="Search" data_uniq="searchbar_input_text">
    <button data_uniq="btn_control_modes_mode_list">List</button>
    <button id="action" hidden>Action</button>
    <div role="menu" hidden><button role="menuitem" id="archive">Archive</button></div>
    <div role="dialog" hidden><button id="confirm">Archive</button></div>
    <div class="hx-list-view">
      <table><tbody>
        <tr class="hx-list-view-tr" data-code="AUTO-001">
          <td><label class="hx-list-view-checkbox"><input class="hx-list-view-checkbox-input" type="checkbox" aria-label="Select target"><span aria-hidden="true" class="hx-list-view-checkbox-box"></span></label></td>
          <td><span>[AUTO-001] Playwright Product QA-0427</span></td>
          <td><span>AUTO-001</span></td>
        </tr>
        <tr class="hx-list-view-tr" data-code="AUTO-002">
          <td><input type="checkbox" aria-label="Select other"></td>
          <td><span>[AUTO-002] Playwright Product QA-04270</span></td>
          <td><span>AUTO-002</span></td>
        </tr>
      </tbody></table>
    </div>
    <script>
      window.viewsUtils = { loadAction: async () => ({}), processAction: async () => {} };
      const search = document.querySelector('[data_uniq="searchbar_input_text"]');
      const rows = [...document.querySelectorAll('.hx-list-view-tr')];
      const action = document.querySelector('#action');
      const menu = document.querySelector('[role="menu"]');
      const dialog = document.querySelector('[role="dialog"]');
      search.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
          rows.forEach(row => { row.hidden = !row.textContent.includes(search.value); });
        }
      });
      rows.forEach(row => row.querySelector('input').addEventListener('change', () => {
        action.hidden = !rows.some(item => item.querySelector('input').checked);
      }));
      action.addEventListener('click', () => { menu.hidden = false; });
      document.querySelector('#archive').addEventListener('click', () => { dialog.hidden = false; });
      document.querySelector('#confirm').addEventListener('click', () => {
        const selected = rows.filter(row => row.querySelector('input').checked);
        document.body.dataset.archivedCodes = selected.map(row => row.dataset.code).join(',');
        selected.forEach(row => row.remove());
        dialog.hidden = true;
      });
    </script>
  `);
  const productPage = new ProductPage(page, { timeout: 500 });

  await productPage.archive(['Playwright Product QA-0427'], 'AUTO-001');

  assert.equal(await page.locator('body').getAttribute('data-archived-codes'), 'AUTO-001');
  assert.equal(await page.locator('.hx-list-view-tr[data-code="AUTO-002"]').count(), 1);
  assert.equal(await productPage.productRow('Playwright Product QA-0427', 'AUTO-001').count(), 0);
});
