'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const SPEC_PATTERN = /\.(?:spec|test)\.js$/;

function isSupportedNodeVersion(version) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) return false;
  const [, majorText, minorText] = match;
  const major = Number(majorText);
  const minor = Number(minorText);
  return major === 22 && minor >= 13;
}

function hasE2ESpecs(root) {
  const testDirectory = path.join(root, 'tests', 'e2e');
  if (!fs.existsSync(testDirectory)) return false;

  const directories = [testDirectory];
  while (directories.length > 0) {
    const current = directories.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.isDirectory()) directories.push(path.join(current, entry.name));
      else if (entry.isFile() && SPEC_PATTERN.test(entry.name)) return true;
    }
  }
  return false;
}

function inspectSetup({ root = process.cwd(), nodeVersion = process.versions.node, env = process.env } = {}) {
  const checks = [];
  const add = (status, name, message) => checks.push({ status, name, message });

  if (isSupportedNodeVersion(nodeVersion)) {
    add('PASS', 'Node.js', `${nodeVersion} satisfies the supported range >=22.13.0 <23.`);
  } else {
    add('FAIL', 'Node.js', 'Install a stable Node.js version in the supported range >=22.13.0 <23.');
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  } catch {
    add('FAIL', 'Project files', 'package.json is missing or invalid. Run this command from the PQF project root.');
  }

  const requiredPaths = [
    ['playwright.config.js', 'file'],
    ['tests/e2e', 'directory'],
    ['src/fixtures/test.fixture.js', 'file'],
    ['.env.example', 'file'],
  ];
  const missingPaths = requiredPaths.filter(([relativePath, kind]) => {
    const target = path.join(root, relativePath);
    return kind === 'directory' ? !fs.existsSync(target) || !fs.statSync(target).isDirectory()
      : !fs.existsSync(target) || !fs.statSync(target).isFile();
  }).map(([relativePath]) => relativePath);

  if (missingPaths.length === 0 && manifest) {
    add('PASS', 'Framework layout', 'The Playwright config, fixture gateway, E2E folder, and environment template are present.');
  } else if (missingPaths.length > 0) {
    add('FAIL', 'Framework layout', `Required project paths are missing: ${missingPaths.join(', ')}.`);
  }

  let projectRequire;
  if (manifest) {
    projectRequire = createRequire(path.join(root, 'package.json'));
    const dependencies = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });
    const missingDependencies = dependencies.filter((name) => {
      try {
        projectRequire.resolve(name);
        return false;
      } catch {
        return true;
      }
    });

    if (missingDependencies.length === 0) {
      add('PASS', 'Dependencies', 'All declared production and development dependencies resolve.');
    } else {
      add('FAIL', 'Dependencies', `Install missing packages with npm ci: ${missingDependencies.join(', ')}.`);
    }
  }

  if (projectRequire) {
    try {
      const { chromium } = projectRequire('@playwright/test');
      if (fs.existsSync(chromium.executablePath())) {
        add('PASS', 'Chromium', 'The Playwright-managed Chromium executable is installed.');
      } else {
        add('FAIL', 'Chromium', 'Chromium is not installed. Run npx playwright install chromium.');
      }
    } catch {
      add('FAIL', 'Chromium', 'Chromium could not be checked. Install dependencies, then run npx playwright install chromium.');
    }
  }

  let suiteIsEmpty = true;
  if (fs.existsSync(path.join(root, 'tests', 'e2e'))) {
    suiteIsEmpty = !hasE2ESpecs(root);
    if (suiteIsEmpty) add('PASS', 'E2E scenario suite', 'empty; the framework can be checked without an AUT.');
    else add('PASS', 'E2E scenario suite', 'application scenarios are present.');
  } else {
    add('SKIP', 'E2E scenario suite', 'not checked because tests/e2e is missing.');
  }

  const baseUrl = typeof env.BASE_URL === 'string' ? env.BASE_URL.trim() : '';
  if (!baseUrl) {
    add(suiteIsEmpty ? 'PASS' : 'WARN', 'AUT configuration', suiteIsEmpty
      ? 'BASE_URL is optional while the E2E suite is empty.'
      : 'BASE_URL is not set; relative AUT routes may need it in .env.');
  } else {
    let parsedUrl;
    try {
      parsedUrl = new URL(baseUrl);
    } catch {
      parsedUrl = null;
    }
    if (!parsedUrl || !['http:', 'https:'].includes(parsedUrl.protocol) || !parsedUrl.hostname
      || parsedUrl.username || parsedUrl.password) {
      add('FAIL', 'AUT configuration', 'BASE_URL must be a valid HTTP(S) URL without credentials; its value is not displayed.');
    } else {
      add('PASS', 'AUT configuration', 'BASE_URL is a valid HTTP(S) URL; its value is not displayed.');
    }
  }

  return checks;
}

function printHelp() {
  process.stdout.write([
    'PQF Setup Doctor — read-only local readiness checks.',
    'Usage: npm run doctor:setup [-- --help]',
    '',
    'Checks Node.js, required project files, installed npm dependencies,',
    'Playwright Chromium, and BASE_URL format when it is configured.',
    'An empty E2E suite does not require an AUT or BASE_URL.',
    'No files are changed, no AUT is contacted, and URL values are never displayed.',
    '',
    'Fixes: npm ci; npx playwright install chromium; npm run help',
  ].join('\n') + '\n');
}

function main(args = process.argv.slice(2)) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    printHelp();
    return;
  }
  if (args.length > 0) {
    process.stderr.write('Usage: npm run doctor:setup [-- --help]\n');
    process.exitCode = 1;
    return;
  }

  const checks = inspectSetup();
  process.stdout.write('PQF Setup Doctor (read-only; no AUT requests)\n');
  for (const check of checks) process.stdout.write(`[${check.status}] ${check.name}: ${check.message}\n`);

  const failures = checks.filter(check => check.status === 'FAIL').length;
  const warnings = checks.filter(check => check.status === 'WARN').length;
  process.stdout.write(`\nSetup status: ${failures === 0 ? 'READY' : 'BLOCKED'} (${failures} blocking issue(s), ${warnings} warning(s)).\n`);
  if (failures > 0) process.exitCode = 1;
}

if (require.main === module) main();

module.exports = { hasE2ESpecs, inspectSetup, isSupportedNodeVersion, main };
