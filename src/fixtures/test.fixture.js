const base = require('@playwright/test');

const test = base.test.extend({});

module.exports = { test, expect: base.expect };
