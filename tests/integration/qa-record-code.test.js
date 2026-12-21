'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { reserveQaRecordCode } = require('../../src/data/qa-record-code');

test('reserves an unused six-digit numeric code after a collision', async () => {
  const candidates = [100000, 999999];
  const checked = [];
  const code = await reserveQaRecordCode(async (candidate) => {
    checked.push(candidate);
    return candidate === '100000';
  }, () => candidates.shift());
  assert.deepEqual(checked, ['100000', '999999']);
  assert.equal(code, '999999');
});

test('stops after the bounded collision budget', async () => {
  let checks = 0;
  await assert.rejects(reserveQaRecordCode(async () => {
    checks += 1;
    return true;
  }, () => 123456), /10 attempts/);
  assert.equal(checks, 10);
});
