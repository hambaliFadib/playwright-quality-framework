const assert = require('assert');
const { z } = require('zod');
const { generateStructuredData } = require('../src/ai/structured-data');
const { triageFailure } = require('../src/ai/triage');
const { evidenceFromReport } = require('./ai-triage');

async function main() {
  const schema = z.object({
    id: z.string().min(1),
    value: z.string().min(1),
  });

  const validData = await generateStructuredData({
    prompt: 'Return neutral structured data.',
    schema,
    identity: 'valid-branch',
    provider: async () => ({ id: 'valid-branch', value: 'accepted' }),
    fallback: async () => ({ id: 'fallback', value: 'unused' }),
  });
  assert.deepStrictEqual(validData, { id: 'valid-branch', value: 'accepted' });

  const invalidData = await generateStructuredData({
    prompt: 'Return neutral structured data.',
    schema,
    identity: 'invalid-branch',
    provider: async () => ({ id: '', value: '' }),
    fallback: async () => ({ id: 'fallback-invalid', value: 'accepted' }),
  });
  assert.deepStrictEqual(invalidData, { id: 'fallback-invalid', value: 'accepted' });

  const unavailableData = await generateStructuredData({
    prompt: 'Return neutral structured data.',
    schema,
    identity: 'provider-unavailable',
    provider: async () => { throw new Error('provider unavailable'); },
    fallback: async ({ identity }) => ({ id: identity, value: 'fallback' }),
  });
  assert.deepStrictEqual(unavailableData, { id: 'provider-unavailable', value: 'fallback' });

  const failedEvidence = {
    testName: 'keeps failed status',
    runStatus: 'unknown',
    runStatusSource: 'synthetic-contract-check',
    testOutcome: 'unexpected',
    attemptStatus: 'failed',
    attempts: [{ retry: 0, status: 'failed' }],
    failureMessage: 'Expected visible heading',
    stack: 'Error: expect(locator).toBeVisible() failed',
    retry: 0,
    testCounts: { total: 1, expected: 0, unexpected: 1, flaky: 0, skipped: 0 },
  };
  const advisory = await triageFailure(failedEvidence, async () => ({
    classification: 'AUTOMATION_DEFECT',
    confidence: 0.77,
    reason: 'Selector contract did not match rendered page.',
  }));
  assert.strictEqual(failedEvidence.testOutcome, 'unexpected');
  assert.strictEqual(failedEvidence.attemptStatus, 'failed');
  assert.strictEqual(advisory.classification, 'AUTOMATION_DEFECT');

  const fenced = await triageFailure(failedEvidence, async () => '```json\n{"classification":"FLAKY","confidence":0.61,"reason":"Failure passed after retry evidence."}\n```');
  assert.strictEqual(failedEvidence.testOutcome, 'unexpected');
  assert.strictEqual(failedEvidence.attemptStatus, 'failed');
  assert.strictEqual(fenced.classification, 'FLAKY');

  let retryCount = 0;
  const retryAdvisory = await triageFailure(failedEvidence, async (_evidence, correction) => {
    retryCount += 1;
    if (!correction) {
      return {
        classification: { value: 'PRODUCT_BUG' },
        confidence: 0.9,
        reason: 'Invalid nested classification.',
      };
    }
    return {
      classification: 'PRODUCT_BUG',
      confidence: 0.8,
      reason: 'Retry returned the required flat enum value.',
    };
  });
  assert.strictEqual(retryCount, 2);
  assert.strictEqual(failedEvidence.testOutcome, 'unexpected');
  assert.strictEqual(failedEvidence.attemptStatus, 'failed');
  assert.strictEqual(retryAdvisory.classification, 'PRODUCT_BUG');

  const invalidFinal = await triageFailure(failedEvidence, async () => ({
    classification: { value: 'PRODUCT_BUG' },
    confidence: 0.9,
    reason: 'Still invalid.',
  }));
  assert.strictEqual(failedEvidence.testOutcome, 'unexpected');
  assert.strictEqual(failedEvidence.attemptStatus, 'failed');
  assert.deepStrictEqual(invalidFinal, {
    classification: 'INCONCLUSIVE',
    confidence: 0.1,
    reason: 'AI triage output was unavailable or invalid.',
  });

  const insufficient = { ...failedEvidence, testName: 'missing message' };
  delete insufficient.failureMessage;
  const insufficientTriage = await triageFailure(insufficient, async () => ({
    classification: 'PRODUCT_BUG',
    confidence: 0.9,
    reason: 'Should not be used.',
  }));
  assert.strictEqual(insufficient.testOutcome, 'unexpected');
  assert.strictEqual(insufficient.attemptStatus, 'failed');
  assert.strictEqual(insufficientTriage, null);

  const previousApiKey = process.env.AI_API_KEY;
  const previousBaseUrl = process.env.AI_BASE_URL;
  const previousModel = process.env.AI_MODEL;
  delete process.env.AI_API_KEY;
  delete process.env.AI_BASE_URL;
  delete process.env.AI_MODEL;
  const unavailable = await triageFailure(failedEvidence);
  assert.strictEqual(failedEvidence.testOutcome, 'unexpected');
  assert.strictEqual(failedEvidence.attemptStatus, 'failed');
  assert.strictEqual(unavailable.classification, 'INCONCLUSIVE');
  process.env.AI_API_KEY = previousApiKey;
  process.env.AI_BASE_URL = previousBaseUrl;
  process.env.AI_MODEL = previousModel;

  const nestedReport = {
    suites: [{
      title: 'root',
      suites: [{
        title: 'child',
        suites: [{
          title: 'recursive child',
          specs: [{
            title: 'should preserve real Playwright failure',
            tests: [{
              expectedStatus: 'passed',
              status: 'unexpected',
              results: [{
                status: 'failed',
                retry: 1,
                error: {
                  message: '\x1B[31mExpected red text\x1B[39m',
                  stack: 'Error: \x1B[32mstack text\x1B[39m',
                },
              }],
            }],
          }],
        }],
      }],
    }],
  };
  const extractedReport = evidenceFromReport(nestedReport);
  const extracted = extractedReport.eligibleFailures[0];
  assert.strictEqual(extractedReport.runStatus, 'unknown');
  assert.strictEqual(extracted.testOutcome, 'unexpected');
  assert.strictEqual(extracted.attemptStatus, 'failed');
  assert.strictEqual(extracted.testName, 'should preserve real Playwright failure');
  assert.strictEqual(extracted.failureMessage, 'Expected red text');
  assert.strictEqual(extracted.stack, 'Error: stack text');
  assert.strictEqual(extracted.retry, 1);

  const errorsFallbackReport = {
    suites: [{
      specs: [{
        title: 'should use errors fallback',
        tests: [{
          status: 'unexpected',
          results: [{
            status: 'failed',
            retry: 0,
            errors: [{ message: '\x1B[2mFallback message\x1B[22m' }],
          }],
        }],
      }],
    }],
  };
  const fallbackExtracted = evidenceFromReport(errorsFallbackReport).eligibleFailures[0];
  assert.strictEqual(fallbackExtracted.testOutcome, 'unexpected');
  assert.strictEqual(fallbackExtracted.attemptStatus, 'failed');
  assert.strictEqual(fallbackExtracted.failureMessage, 'Fallback message');
  assert.strictEqual(fallbackExtracted.stack, 'Fallback message');

  const noFailure = evidenceFromReport({ suites: [] });
  assert.strictEqual(noFailure.runStatus, 'unknown');
  assert.deepStrictEqual(noFailure.testCounts, { total: 0, expected: 0, unexpected: 0, flaky: 0, skipped: 0 });
  assert.deepStrictEqual(noFailure.eligibleFailures, []);

  console.log('AI data contract: valid provider accepted, invalid provider rejected, unavailable provider used supplied fallback.');
  console.log('AI triage contract: exact JSON accepted, fenced JSON accepted, invalid output retried once, final invalid output becomes INCONCLUSIVE, deterministic statuses unchanged.');
  console.log('Playwright report extraction contract: nested test outcome and final attempt are separated, ANSI stripped, retry preserved, and run status stays unknown when absent.');
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
