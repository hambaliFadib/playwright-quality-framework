'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { requestProviderJson, MAX_PROVIDER_RESPONSE_BYTES } = require('../../src/ai/provider-http');
const { requestAITriage } = require('../../src/ai/triage');
const { requestSelectorProposal } = require('../../src/ai/selector-doctor');
const { requestStructuredJson } = require('../../src/ai/structured-data');

function configureProviderEnvironment(t) {
  const original = {
    apiKey: process.env.AI_API_KEY,
    baseUrl: process.env.AI_BASE_URL,
    model: process.env.AI_MODEL,
    fetch: globalThis.fetch,
  };
  process.env.AI_API_KEY = 'test-key';
  process.env.AI_BASE_URL = 'https://provider.example.invalid/v1/chat/completions';
  process.env.AI_MODEL = 'test-model';
  t.after(() => {
    if (original.apiKey === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = original.apiKey;
    if (original.baseUrl === undefined) delete process.env.AI_BASE_URL;
    else process.env.AI_BASE_URL = original.baseUrl;
    if (original.model === undefined) delete process.env.AI_MODEL;
    else process.env.AI_MODEL = original.model;
    globalThis.fetch = original.fetch;
  });
}

function oversizedProviderResponse() {
  const payload = JSON.stringify({
    choices: [{ message: { content: '{"classification":"INCONCLUSIVE","confidence":0.2,"reason":"bounded response test"}' } }],
    padding: 'x'.repeat(MAX_PROVIDER_RESPONSE_BYTES + 1),
  });
  return new globalThis.Response(payload, { status: 200 });
}

test('provider request aborts after its configured deadline', async () => {
  let observedSignal;
  const request = requestProviderJson('https://provider.example.invalid', {}, {
    timeoutMs: 15,
    maxResponseBytes: 64,
    fetchImpl: (_url, options) => {
      observedSignal = options.signal;
      return new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new Error('fetch aborted')), { once: true });
      });
    },
  });

  await assert.rejects(request, error => error.message === 'AI_PROVIDER_TIMEOUT');
  assert.equal(observedSignal.aborted, true);
});

test('provider timeout is cleared when fetch fails before the deadline', async () => {
  const timer = Symbol('provider-timeout');
  let timeoutCleared = false;

  await assert.rejects(requestProviderJson('https://provider.example.invalid', {}, {
    timeoutMs: 500,
    fetchImpl: async () => {
      throw new Error('private provider diagnostic');
    },
    setTimeoutImpl: () => timer,
    clearTimeoutImpl: value => {
      assert.equal(value, timer);
      timeoutCleared = true;
    },
  }), error => error.message === 'AI_PROVIDER_REQUEST_FAILED');

  assert.equal(timeoutCleared, true);
});

test('provider response byte limit is enforced while streaming and cancels the body', async () => {
  let cancelled = false;
  const response = new globalThis.Response(new globalThis.ReadableStream({
    pull(controller) {
      controller.enqueue(Buffer.from('{"a":1}'));
    },
    cancel() {
      cancelled = true;
    },
  }), { status: 200 });

  await assert.rejects(
    requestProviderJson('https://provider.example.invalid', {}, {
      timeoutMs: 500,
      maxResponseBytes: 5,
      fetchImpl: async () => response,
    }),
    error => error.message === 'AI_PROVIDER_RESPONSE_TOO_LARGE',
  );
  assert.equal(cancelled, true);
});

test('provider JSON response within the byte limit is parsed', async () => {
  const parsed = await requestProviderJson('https://provider.example.invalid', {}, {
    timeoutMs: 500,
    maxResponseBytes: 64,
    fetchImpl: async () => new globalThis.Response('{"ok":true}', { status: 200 }),
  });

  assert.deepEqual(parsed, { ok: true });
});

test('all AI provider entry points enforce the shared response limit', async t => {
  configureProviderEnvironment(t);
  globalThis.fetch = async (_url, options) => {
    assert.ok(options.signal instanceof globalThis.AbortSignal);
    return oversizedProviderResponse();
  };

  const evidence = {
    testName: 'bounded provider test',
    runStatus: 'unknown',
    runStatusSource: 'test',
    testOutcome: 'unexpected',
    attemptStatus: 'failed',
    attempts: [{ retry: 0, status: 'failed' }],
    failureMessage: 'failed',
    retry: 0,
    testCounts: { total: 1, expected: 0, unexpected: 1, flaky: 0, skipped: 0 },
  };

  await assert.rejects(requestAITriage(evidence), error => error.message === 'AI_PROVIDER_RESPONSE_TOO_LARGE');
  await assert.rejects(requestSelectorProposal({ originalSelector: 'button.old' }), error => error.message === 'AI_PROVIDER_RESPONSE_TOO_LARGE');
  await assert.rejects(requestStructuredJson({ prompt: 'return JSON', identity: 'bounded-test' }), error => error.message === 'AI_PROVIDER_RESPONSE_TOO_LARGE');
});
