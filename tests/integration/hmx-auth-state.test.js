'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('@playwright/test');
const {
  createHmxAuthContext,
  getHmxAuthStatePath,
  readHmxAuthState,
  saveHmxAuthState,
} = require('../../src/fixtures/hmx-auth-state');

const scratchRoot = process.env.TMPDIR || os.tmpdir();

test('uses a local per-project and per-worker authentication state file', () => {
  const root = path.join(scratchRoot, 'pqf-hmx-state-path');
  const statePath = getHmxAuthStatePath('chromium', 2, root);

  assert.equal(statePath, path.join(root, '.auth', 'hmx-chromium-worker-2.json'));
});

test('persists bounded Playwright storage state and can load it for reuse', async () => {
  const root = await fs.mkdtemp(path.join(scratchRoot, 'pqf-hmx-auth-state-'));
  const statePath = path.join(root, '.auth', 'state.json');
  const expectedState = {
    cookies: [{ name: 'session', value: 'synthetic-session', domain: 'example.test', path: '/', expires: -1, httpOnly: true, secure: true, sameSite: 'Lax' }],
    origins: [{ origin: 'https://example.test', localStorage: [{ name: 'tenant', value: 'synthetic-stg' }] }],
  };
  let receivedOptions;
  const context = {
    async storageState(options) {
      receivedOptions = options;
      return expectedState;
    },
  };

  try {
    const state = await saveHmxAuthState(context, statePath);
    const loadedState = await readHmxAuthState(statePath);

    assert.deepEqual(receivedOptions, { indexedDB: true });
    assert.deepEqual(state, expectedState);
    assert.deepEqual(loadedState, expectedState);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('treats missing or malformed cached auth state as absent without exposing its contents', async () => {
  const root = await fs.mkdtemp(path.join(scratchRoot, 'pqf-hmx-auth-state-invalid-'));
  const missingPath = path.join(root, 'missing.json');
  const malformedPath = path.join(root, 'malformed.json');

  try {
    await fs.writeFile(malformedPath, '{"cookies":', 'utf8');

    assert.equal(await readHmxAuthState(missingPath), undefined);
    assert.equal(await readHmxAuthState(malformedPath), undefined);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('restores a saved session cookie in a fresh Playwright browser context', async () => {
  const root = await fs.mkdtemp(path.join(scratchRoot, 'pqf-hmx-auth-context-'));
  const statePath = path.join(root, '.auth', 'state.json');
  const browser = await chromium.launch({ headless: true });
  let sourceContext;
  let restoredContext;

  try {
    sourceContext = await browser.newContext();
    await sourceContext.addCookies([{
      name: 'synthetic_hmx_session',
      value: 'synthetic-session-value',
      url: 'https://hmx.example.test',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    }]);
    await saveHmxAuthState(sourceContext, statePath);

    restoredContext = await browser.newContext({ storageState: await readHmxAuthState(statePath) });
    const cookies = await restoredContext.cookies('https://hmx.example.test');

    assert.equal(cookies.some((cookie) => cookie.name === 'synthetic_hmx_session'), true);
  } finally {
    await restoredContext?.close();
    await sourceContext?.close();
    await browser.close();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('preserves the configured base URL for root-relative navigation in an auth context', async () => {
  const browser = await chromium.launch({ headless: true });
  let context;
  let page;

  try {
    context = await createHmxAuthContext(browser, 'https://hmx.example.test');
    await context.route('https://hmx.example.test/**', (route) => route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><title>synthetic HMX</title>',
    }));
    page = await context.newPage();
    await page.goto('/');

    assert.equal(new URL(page.url()).origin, 'https://hmx.example.test');
    assert.equal(await page.title(), 'synthetic HMX');
  } finally {
    await page?.close();
    await context?.close();
    await browser.close();
  }
});
