'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium } = require('@playwright/test');
const { DatabaseManagerPage } = require('../../src/pages/database-manager.page');

let browser;

test.before(async () => {
  browser = await chromium.launch({ headless: true });
});

test.after(async () => {
  await browser?.close();
});

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

async function renderDatabaseManager(databaseNames, actionsByDatabase = []) {
  const cards = databaseNames.map((databaseName, index) => {
    const actions = actionsByDatabase[index] ?? ['Go to Login'];
    const buttons = actions.map(action => (
      `<button type="button" data-index="${index}" onclick="document.body.dataset.selectedIndex=this.dataset.index">${escapeHtml(action)}</button>`
    )).join('');
    return `<section class="database-card"><span class="database-name">${escapeHtml(databaseName)}</span>${buttons}</section>`;
  }).join('');
  const page = await browser.newPage();
  await page.setContent(`<h1>Your Databases</h1><main>${cards}</main>`);
  return page;
}

test('opens the login action scoped to the exact configured database', async () => {
  const page = await renderDatabaseManager(['hmxmain', 'hmxfreshdb']);
  try {
    const databaseManagerPage = new DatabaseManagerPage(page, { timeout: 500 });
    await databaseManagerPage.openDatabaseLogin('hmxfreshdb');
    assert.equal(await page.locator('body').getAttribute('data-selected-index'), '1');
  } finally {
    await page.close();
  }
});

test('fails without selecting another database when the configured name is absent', async () => {
  const page = await renderDatabaseManager(['hmxmain']);
  try {
    const databaseManagerPage = new DatabaseManagerPage(page, { timeout: 50 });
    await assert.rejects(
      databaseManagerPage.openDatabaseLogin('hmxfreshdb'),
      /configured database entry was not found/i,
    );
    assert.equal(await page.locator('body').getAttribute('data-selected-index'), null);
  } finally {
    await page.close();
  }
});

test('fails closed when the configured database name matches multiple entries', async () => {
  const page = await renderDatabaseManager(['hmxfreshdb', 'hmxfreshdb']);
  try {
    const databaseManagerPage = new DatabaseManagerPage(page, { timeout: 500 });
    await assert.rejects(
      databaseManagerPage.openDatabaseLogin('hmxfreshdb'),
      /expected exactly one configured database entry; found 2/i,
    );
    assert.equal(await page.locator('body').getAttribute('data-selected-index'), null);
  } finally {
    await page.close();
  }
});

test('fails closed when the matching database has no Go to Login action', async () => {
  const page = await renderDatabaseManager(['hmxfreshdb'], [[]]);
  try {
    const databaseManagerPage = new DatabaseManagerPage(page, { timeout: 500 });
    await assert.rejects(
      databaseManagerPage.openDatabaseLogin('hmxfreshdb'),
      /expected exactly one Go to Login action; found 0/i,
    );
    assert.equal(await page.locator('body').getAttribute('data-selected-index'), null);
  } finally {
    await page.close();
  }
});

test('fails closed when the matching database has ambiguous Go to Login actions', async () => {
  const page = await renderDatabaseManager(['hmxfreshdb'], [['Go to Login', 'Go to Login']]);
  try {
    const databaseManagerPage = new DatabaseManagerPage(page, { timeout: 500 });
    await assert.rejects(
      databaseManagerPage.openDatabaseLogin('hmxfreshdb'),
      /expected exactly one Go to Login action; found 2/i,
    );
    assert.equal(await page.locator('body').getAttribute('data-selected-index'), null);
  } finally {
    await page.close();
  }
});

test('rejects an empty database name and a closed page before acting', async () => {
  const page = await renderDatabaseManager(['hmxfreshdb']);
  const databaseManagerPage = new DatabaseManagerPage(page, { timeout: 500 });
  try {
    await assert.rejects(databaseManagerPage.openDatabaseLogin('  '), /database name must be a non-empty string/i);
    await page.close();
    await assert.rejects(databaseManagerPage.openDatabaseLogin('hmxfreshdb'), /closed page/i);
  } finally {
    if (!page.isClosed()) await page.close();
  }
});
