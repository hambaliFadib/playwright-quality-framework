'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createQaRecordName, findUnusedQaRecordName } = require('../../src/data/qa-record-name');

test('appends a zero-padded four-digit QA suffix to a record name', () => {
  assert.equal(createQaRecordName('Automation Product', () => 0), 'Automation Product QA-0000');
  assert.equal(createQaRecordName('Automation Product', () => 0.9999), 'Automation Product QA-9999');
});

test('rejects blank base names and random values outside the supported range', () => {
  assert.throws(() => createQaRecordName('  ', () => 0.5), /base name must be a non-empty string/i);
  assert.throws(() => createQaRecordName('Automation Product', () => 1), /random source must return a number in \[0, 1\)/i);
  assert.throws(() => createQaRecordName('Automation Product', () => Number.NaN), /random source must return a number in \[0, 1\)/i);
});

test('chooses a short Product name after checking for collisions', async () => {
  const candidates = [0.1, 0.2];
  const checked = [];
  const name = await findUnusedQaRecordName('Playwright Product', async candidate => {
    checked.push(candidate);
    return candidate === 'Playwright Product QA-1000';
  }, () => candidates.shift());
  assert.deepEqual(checked, ['Playwright Product QA-1000', 'Playwright Product QA-2000']);
  assert.equal(name, 'Playwright Product QA-2000');
});

test('does not return a name when all ten candidates are taken', async () => {
  let checks = 0;
  await assert.rejects(findUnusedQaRecordName('Playwright Product', async () => {
    checks += 1;
    return true;
  }, () => 0.1), /10 attempts/);
  assert.equal(checks, 10);
});
