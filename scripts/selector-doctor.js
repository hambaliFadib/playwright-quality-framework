'use strict';

const { diagnoseSelector } = require('../src/ai/selector-doctor');
const { normalizePlaywrightReport } = require('../src/ai/playwright-selector-evidence');

const MAX_INPUT_BYTES = 16 * 1024;
const MAX_PLAYWRIGHT_REPORT_BYTES = 16 * 1024 * 1024;

async function readEvidenceFromStdin(maxBytes = MAX_INPUT_BYTES, tooLargeCode = 'INPUT_TOO_LARGE') {
  const chunks = [];
  let byteLength = 0;

  for await (const chunk of process.stdin) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    byteLength += buffer.length;
    if (byteLength > maxBytes) throw new Error(tooLargeCode);
    chunks.push(buffer);
  }

  return Buffer.concat(chunks).toString('utf8');
}

async function main(args = process.argv.slice(2)) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    process.stdout.write([
      'PQF Selector Doctor — advisory selector analysis; never changes Playwright verdicts.',
      'Usage: npm run doctor:selector [-- --report]',
      '',
      'Default mode reads one bounded evidence object from stdin and may request an optional AI proposal.',
      '--report reads a Playwright JSON report, normalizes it locally, and makes no AI request.',
      'Limits: 16 KiB direct evidence; 16 MiB Playwright report.',
    ].join('\n') + '\n');
    return;
  }

  const reportMode = args.length === 1 && args[0] === '--report';
  if (args.length > 0 && !reportMode) {
    process.stderr.write('Usage: npm run doctor:selector [-- --report]\n');
    process.exitCode = 1;
    return;
  }

  try {
    const maxBytes = reportMode ? MAX_PLAYWRIGHT_REPORT_BYTES : MAX_INPUT_BYTES;
    const tooLargeCode = reportMode ? 'REPORT_TOO_LARGE' : 'INPUT_TOO_LARGE';
    const input = JSON.parse(await readEvidenceFromStdin(maxBytes, tooLargeCode));
    if (reportMode) {
      process.stdout.write(`${JSON.stringify(normalizePlaywrightReport(input), null, 2)}\n`);
      return;
    }

    const result = await diagnoseSelector(input);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    const message = error.message === 'INPUT_TOO_LARGE'
      ? 'Input exceeds the 16 KiB limit.'
      : error.message === 'REPORT_TOO_LARGE'
        ? 'Playwright report exceeds the 16 MiB limit.'
        : error.message === 'PLAYWRIGHT_REPORT_INVALID'
          ? 'Invalid Playwright JSON report.'
          : 'Invalid JSON input.';
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch(() => {
    process.stderr.write('Selector Doctor failed safely.\n');
    process.exitCode = 1;
  });
}

module.exports = { MAX_INPUT_BYTES, MAX_PLAYWRIGHT_REPORT_BYTES, readEvidenceFromStdin, main };
