'use strict';

function createQaRecordName(baseName, random = Math.random) {
  const normalizedBaseName = typeof baseName === 'string' ? baseName.trim() : '';
  if (!normalizedBaseName) throw new Error('QA record base name must be a non-empty string');
  if (typeof random !== 'function') throw new Error('QA record random source must be a function');

  const value = random();
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value >= 1) {
    throw new Error('QA record random source must return a number in [0, 1)');
  }

  const uniqueCode = String(Math.floor(value * 10_000)).padStart(4, '0');
  return `${normalizedBaseName} QA-${uniqueCode}`;
}

async function findUnusedQaRecordName(baseName, isTaken, random = Math.random) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const name = createQaRecordName(baseName, random);
    if (!(await isTaken(name))) return name;
  }
  throw new Error('Could not find an unused QA record name after 10 attempts');
}

module.exports = { createQaRecordName, findUnusedQaRecordName };
