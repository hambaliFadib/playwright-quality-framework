'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

function getHmxAuthStatePath(projectName, workerIndex, root = process.cwd()) {
  const safeProjectName = typeof projectName === 'string'
    ? projectName.replace(/[^a-zA-Z0-9_-]/g, '_')
    : '';
  if (!safeProjectName) throw new Error('A safe Playwright project name is required for HMX auth state');
  if (!Number.isInteger(workerIndex) || workerIndex < 0) {
    throw new Error('A non-negative Playwright worker index is required for HMX auth state');
  }
  return path.resolve(root, '.auth', `hmx-${safeProjectName}-worker-${workerIndex}.json`);
}

function isStorageState(value) {
  return value && typeof value === 'object'
    && Array.isArray(value.cookies)
    && Array.isArray(value.origins);
}

async function createHmxAuthContext(browser, baseURL, storageState) {
  if (!browser || typeof browser.newContext !== 'function') {
    throw new Error('A Playwright browser is required for HMX authentication');
  }
  if (typeof baseURL !== 'string' || !baseURL.trim()) {
    throw new Error('A valid BASE_URL is required for HMX authentication');
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(baseURL);
  } catch {
    throw new Error('A valid BASE_URL is required for HMX authentication');
  }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new Error('BASE_URL must use HTTP or HTTPS for HMX authentication');
  }
  if (storageState !== undefined && !isStorageState(storageState)) {
    throw new Error('A valid Playwright storage state is required for HMX authentication');
  }

  const contextOptions = { baseURL };
  if (storageState !== undefined) contextOptions.storageState = storageState;
  return browser.newContext(contextOptions);
}

async function readHmxAuthState(filePath) {
  let content;
  try {
    content = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }

  try {
    const state = JSON.parse(content);
    return isStorageState(state) ? state : undefined;
  } catch {
    return undefined;
  }
}

async function saveHmxAuthState(context, filePath) {
  const state = await context.storageState({ indexedDB: true });
  if (!isStorageState(state)) throw new Error('Playwright returned an invalid HMX storage state');

  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(state), { encoding: 'utf8', mode: 0o600 });
  return state;
}

module.exports = { createHmxAuthContext, getHmxAuthStatePath, readHmxAuthState, saveHmxAuthState };
