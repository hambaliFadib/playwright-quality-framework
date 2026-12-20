'use strict';

const fs = require('node:fs');
const path = require('node:path');

const GROUPS = [
  {
    title: 'Setup and validation',
    commands: {
      help: 'List package commands and their purpose.',
      'doctor:setup': 'Check local runtime, dependencies, Chromium, and AUT configuration.',
      lint: 'Run repository ESLint checks.',
      'policy:check': 'Check architecture and test-authoring policies.',
      'secret:check': 'Scan tracked project files for secret patterns.',
      'contract:ai': 'Verify the deterministic AI boundary contract.',
      'validate:framework': 'Run framework-only lint, policy, integration, and AI checks.',
      validate: 'Validate the framework and run configured application E2E tests.',
      'integration:selftest': 'Run Node.js integration tests.',
      'policy:selftest': 'Verify that known policy violations are rejected.',
      'triage:selftest': 'Verify advisory triage cannot change test outcome or attempt status.',
    },
  },
  {
    title: 'Browser and AUT',
    commands: {
      'test:browser-smoke': 'Run deterministic framework smoke in headless Chromium.',
      'test:browser-smoke:headed': 'Run the same framework smoke in visible Chromium.',
      'test:e2e': 'Run application E2E scenarios; safely skips while the suite is empty.',
      'test:headed': 'Run application E2E tests in headed mode with one worker.',
      'test:ui': 'Open the Playwright UI test runner.',
      'test:debug': 'Run Playwright in debug mode.',
      record: 'Capture an AUT interaction flow with Playwright Codegen.',
      report: 'Open the latest Playwright HTML report.',
    },
  },
  {
    title: 'AI and Selector Doctor',
    commands: {
      triage: 'Classify up to 1,000 eligible unexpected test failures within five minutes; supports --help.',
      'doctor:selector': 'Review one bounded selector-evidence input; --report normalizes a JSON report offline.',
    },
  },
  {
    title: 'MCP and integration qualification',
    commands: {
      'integration:qualify': 'Qualify the installable PQP package tarball.',
      'integration:qualify:full': 'Run full MCP consumer integration qualification.',
      'integration:qualify:e2e': 'Run MCP qualification E2E checks.',
      'mcp:serve': 'Start the local PQF MCP server.',
      'mcp:inspector:qualify': 'Qualify the MCP server with the official Inspector CLI.',
    },
  },
];

function renderHelp(packageScripts) {
  const lines = [
    'PQF command guide',
    'Usage: npm run <command> [-- <options>]',
    '',
    'Run `npm run doctor:setup -- --help` or `npm run doctor:selector -- --help` for command-specific options.',
  ];
  const listed = new Set();

  for (const group of GROUPS) {
    lines.push('', `${group.title}:`);
    for (const [name, description] of Object.entries(group.commands)) {
      if (!packageScripts[name]) continue;
      listed.add(name);
      lines.push(`  npm run ${name.padEnd(27)} ${description}`);
    }
  }

  const otherCommands = Object.keys(packageScripts).filter(name => !listed.has(name));
  if (otherCommands.length > 0) {
    lines.push('', 'Other package scripts (see package.json for details):');
    for (const name of otherCommands) lines.push(`  npm run ${name}`);
  }

  return `${lines.join('\n')}\n`;
}

function main(args = process.argv.slice(2)) {
  const helpRequested = args.length === 0 || (args.length === 1 && ['--help', '-h'].includes(args[0]));
  if (!helpRequested) {
    process.stderr.write('Usage: npm run help [-- --help]\n');
    process.exitCode = 1;
    return;
  }

  const manifestPath = path.resolve(__dirname, '..', 'package.json');
  const packageScripts = JSON.parse(fs.readFileSync(manifestPath, 'utf8')).scripts;
  process.stdout.write(renderHelp(packageScripts));
}

if (require.main === module) main();

module.exports = { main, renderHelp };
