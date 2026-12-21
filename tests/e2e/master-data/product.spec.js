'use strict';

const { expect, test } = require('../../../src/fixtures/test.fixture');
const { findUnusedQaRecordName } = require('../../../src/data/qa-record-name');

let record;

test.afterEach(async ({ productPage }) => {
  if (record?.saved) await productPage.archive(record.names, record.code);
});

test('creates, searches, edits, and archives a Product under My Company', async ({ productPage, applicationShellPage }) => {
  await productPage.openProducts(applicationShellPage);
  await expect(productPage.companyContext).toContainText('My Company');

  const editedName = name => name.replace('Playwright Product', 'Playwright Product Edited');
  const productName = await findUnusedQaRecordName('Playwright Product', async candidate => {
    await productPage.openListView();
    if (await productPage.productNameExists(candidate)) return true;
    await productPage.openListView();
    return productPage.productNameExists(editedName(candidate));
  });
  const renamedProductName = editedName(productName);
  record = { names: [renamedProductName, productName] };
  await productPage.prepareCreate(productName, 'Default Storable Goods - AVCO');
  await expect.poll(() => productPage.readProductCode(), {
    message: 'Product Code harus terisi otomatis sebelum Save',
    timeout: 30_000,
  }).toMatch(/\S/);
  const previewCode = await productPage.readProductCode();
  await productPage.saveNewProduct();
  record.saved = true;
  record.code = previewCode;

  await productPage.openListView();
  await productPage.search(productName);
  await expect(productPage.productRow(productName)).toHaveCount(1);
  await productPage.open(productName);
  await expect(productPage.displayedName).toHaveText(productName);
  record.code = await productPage.readProductCode() || record.code;

  await productPage.rename(renamedProductName);
  await productPage.openListView();
  await productPage.search(renamedProductName);
  await expect(productPage.productRow(renamedProductName)).toHaveCount(1);
  await productPage.open(renamedProductName);
  await expect(productPage.displayedName).toHaveText(renamedProductName);
  record.code = await productPage.readProductCode() || record.code;
});
