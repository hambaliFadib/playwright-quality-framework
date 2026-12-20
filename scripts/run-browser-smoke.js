'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const mode = process.argv[2];

if (process.argv.length !== 3 || !['headless', 'headed'].includes(mode)) {
  process.stderr.write('Usage: node scripts/run-browser-smoke.js <headless|headed>\n');
  process.exitCode = 2;
} else {
  fs.mkdirSync(path.join(root, 'artifacts', 'browser-smoke', mode), { recursive: true });
  fs.mkdirSync(path.join(root, 'playwright-report', 'browser-smoke', mode), { recursive: true });

  const cli = path.join(root, 'node_modules', '@playwright', 'test', 'cli.js');
  const result = spawnSync(process.execPath, [cli, 'test', '--config=playwright.smoke.config.js'], {
    cwd: root,
    env: { ...process.env, PQF_SMOKE_MODE: mode },
    stdio: 'inherit',
    windowsHide: true,
    shell: false,
  });

  if (result.error) {
    process.stderr.write('Unable to start the Playwright browser smoke runner.\n');
    process.exitCode = 1;
  } else {
    process.exitCode = result.status === null ? 1 : result.status;
  }
}
