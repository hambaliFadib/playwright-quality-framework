'use strict';

const MAX_PROVIDER_RESPONSE_BYTES = 64 * 1024;
const DEFAULT_PROVIDER_TIMEOUT_MS = 30_000;

async function readBoundedResponse(response, maxResponseBytes) {
  const body = response && response.body;
  if (!body || typeof body.getReader !== 'function') {
    throw new Error('AI_PROVIDER_RESPONSE_INVALID');
  }

  const contentLength = response.headers && response.headers.get('content-length');
  if (typeof contentLength === 'string' && /^\d+$/.test(contentLength) &&
      Number(contentLength) > maxResponseBytes) {
    try {
      await body.cancel();
    } catch {
      // Reject the response even if the provider stream cannot be cancelled cleanly.
    }
    throw new Error('AI_PROVIDER_RESPONSE_TOO_LARGE');
  }

  const reader = body.getReader();
  const chunks = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) throw new Error('AI_PROVIDER_RESPONSE_INVALID');
      byteLength += value.byteLength;
      if (byteLength > maxResponseBytes) {
        try {
          await reader.cancel();
        } catch {
          // Reject the response even if the provider stream cannot be cancelled cleanly.
        }
        throw new Error('AI_PROVIDER_RESPONSE_TOO_LARGE');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, byteLength).toString('utf8');
}

async function requestProviderJson(url, requestOptions = {}, {
  timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS,
  maxResponseBytes = MAX_PROVIDER_RESPONSE_BYTES,
  fetchImpl = globalThis.fetch,
  setTimeoutImpl = globalThis.setTimeout,
  clearTimeoutImpl = globalThis.clearTimeout,
} = {}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 ||
      !Number.isSafeInteger(maxResponseBytes) || maxResponseBytes < 1) {
    throw new Error('AI_PROVIDER_LIMIT_INVALID');
  }
  if (typeof fetchImpl !== 'function' || typeof setTimeoutImpl !== 'function' ||
      typeof clearTimeoutImpl !== 'function') throw new Error('AI_PROVIDER_UNAVAILABLE');

  const controller = new globalThis.AbortController();
  const timeout = setTimeoutImpl(() => controller.abort(), timeoutMs);
  try {
    let response;
    try {
      response = await fetchImpl(url, { ...requestOptions, signal: controller.signal });
    } catch {
      if (controller.signal.aborted) throw new Error('AI_PROVIDER_TIMEOUT');
      throw new Error('AI_PROVIDER_REQUEST_FAILED');
    }
    if (controller.signal.aborted) throw new Error('AI_PROVIDER_TIMEOUT');
    if (!response || typeof response.ok !== 'boolean') {
      throw new Error('AI_PROVIDER_RESPONSE_INVALID');
    }
    if (!response.ok) {
      if (response.body && typeof response.body.cancel === 'function') {
        try {
          await response.body.cancel();
        } catch {
          // The HTTP status is sufficient to reject the provider response.
        }
      }
      throw new Error('AI_PROVIDER_HTTP_ERROR');
    }

    const text = await readBoundedResponse(response, maxResponseBytes);
    if (controller.signal.aborted) throw new Error('AI_PROVIDER_TIMEOUT');
    try {
      return JSON.parse(text);
    } catch {
      throw new Error('AI_PROVIDER_RESPONSE_INVALID_JSON');
    }
  } finally {
    clearTimeoutImpl(timeout);
  }
}

module.exports = {
  DEFAULT_PROVIDER_TIMEOUT_MS,
  MAX_PROVIDER_RESPONSE_BYTES,
  readBoundedResponse,
  requestProviderJson,
};
