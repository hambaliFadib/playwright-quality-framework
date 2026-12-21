'use strict';

const { randomInt } = require('node:crypto');

// The caller determines whether the candidate collided in the target system.
async function reserveQaRecordCode(collides, generate = () => randomInt(100000, 1000000)) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const code = String(generate());
    if (!/^[0-9]{6}$/.test(code)) throw new Error('QA record code must contain exactly six digits');
    if (!(await collides(code))) return code;
  }
  throw new Error('Could not obtain an unused QA record code after 10 attempts');
}

module.exports = { reserveQaRecordCode };
