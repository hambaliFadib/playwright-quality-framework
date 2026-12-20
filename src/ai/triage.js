const { z } = require('zod');
const { DEFAULT_PROVIDER_TIMEOUT_MS, requestProviderJson } = require('./provider-http');

const MAX_PROVIDER_FAILURE_MESSAGE_LENGTH = 2000;
const MAX_PROVIDER_ATTEMPT_HISTORY = 32;
const sensitiveEvidencePatterns = [
  /(?:^|[^A-Za-z0-9])(?:[A-Za-z0-9-]+[_-])*(?:password|passwd|pwd|secret|token|credential|api[_-]?key|private[_-]?key|authorization)(?:[_-][A-Za-z0-9_-]+)?["']?\s*[:=]\s*(?:"[^"]+"|'[^']+'|[^\s,;]+)/i,
  /\b(?:bearer|basic)\s+[A-Za-z0-9._~+/-]+=*/i,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/,
  /\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/,
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
];

const triageSchema = z.object({
  classification: z.enum(['PRODUCT_BUG', 'AUTOMATION_DEFECT', 'ENVIRONMENT_FAILURE', 'TEST_DATA_FAILURE', 'FLAKY', 'INCONCLUSIVE']),
  confidence: z.number().min(0).max(1),
  reason: z.string().min(1),
}).strict();

const evidenceSchema = z.object({
  testName: z.string().min(1),
  runStatus: z.enum(['passed', 'failed', 'timedout', 'interrupted', 'unknown']),
  runStatusSource: z.string().min(1),
  testOutcome: z.enum(['expected', 'unexpected', 'flaky', 'skipped', 'unknown']),
  attemptStatus: z.enum(['passed', 'failed', 'timedOut', 'skipped', 'interrupted', 'unknown']),
  attempts: z.array(z.object({
    retry: z.number().int().min(0),
    status: z.enum(['passed', 'failed', 'timedOut', 'skipped', 'interrupted', 'unknown']),
  }).strict()),
  failureMessage: z.string().optional(),
  stack: z.string().optional(),
  retry: z.number().int().min(0),
  testCounts: z.object({
    total: z.number().int().min(0),
    expected: z.number().int().min(0),
    unexpected: z.number().int().min(0),
    flaky: z.number().int().min(0),
    skipped: z.number().int().min(0),
  }).strict(),
}).strict();

const triageContract = 'Return exactly one JSON object with no Markdown, no code fences, no explanation before or after JSON. classification MUST be one of PRODUCT_BUG, AUTOMATION_DEFECT, ENVIRONMENT_FAILURE, TEST_DATA_FAILURE, FLAKY, INCONCLUSIVE. confidence MUST be a number between 0 and 1. reason MUST be a non-empty string. Do not add a nested classification object or any extra fields.';

function parseTriageContent(content) {
  const trimmed = String(content || '').trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return JSON.parse(fenced ? fenced[1] : trimmed);
}

async function requestAITriage(evidence, correctionInstruction, { timeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS } = {}) {
  const payload = await requestProviderJson(process.env.AI_BASE_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.AI_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: process.env.AI_MODEL,
      messages: [{
        role: 'user',
        content: [
          triageContract,
          correctionInstruction || '',
          `Classify the likely cause of this Playwright evidence without changing its runStatus, testOutcome, or attemptStatus: ${JSON.stringify(evidence)}`,
        ].filter(Boolean).join('\n'),
      }],
      temperature: 0,
    }),
  }, { timeoutMs });
  return parseTriageContent(payload.choices?.[0]?.message?.content);
}

function containsSensitiveEvidence(value) {
  return sensitiveEvidencePatterns.some(pattern => pattern.test(value));
}

function providerEvidenceFrom(evidence) {
  return {
    testOutcome: evidence.testOutcome,
    attemptStatus: evidence.attemptStatus,
    attempts: evidence.attempts.slice(-MAX_PROVIDER_ATTEMPT_HISTORY),
    retry: evidence.retry,
    failureMessage: evidence.failureMessage.slice(0, MAX_PROVIDER_FAILURE_MESSAGE_LENGTH),
    testCounts: evidence.testCounts,
  };
}

async function triageFailure(evidence, provider = requestAITriage, { getRemainingMs } = {}) {
  const validatedEvidence = evidenceSchema.safeParse(evidence);
  if (!validatedEvidence.success) return null;
  const triageEvidence = validatedEvidence.data;
  if (triageEvidence.testOutcome !== 'unexpected' ||
      !['failed', 'timedOut'].includes(triageEvidence.attemptStatus) ||
      !triageEvidence.failureMessage) return null;
  if (containsSensitiveEvidence(triageEvidence.failureMessage)) {
    return {
      classification: 'INCONCLUSIVE',
      confidence: 0.1,
      reason: 'AI triage skipped because failure evidence may contain sensitive data.',
    };
  }
  const providerEvidence = providerEvidenceFrom(triageEvidence);
  if (provider === requestAITriage && (!process.env.AI_API_KEY || !process.env.AI_BASE_URL || !process.env.AI_MODEL)) {
    return { classification: 'INCONCLUSIVE', confidence: 0.2, reason: 'AI analysis unavailable; provider is not configured.' };
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const remainingMs = typeof getRemainingMs === 'function'
      ? getRemainingMs()
      : DEFAULT_PROVIDER_TIMEOUT_MS;
    if (remainingMs <= 0) {
      return {
        classification: 'INCONCLUSIVE',
        confidence: 0.1,
        reason: 'AI triage batch time budget exhausted; diagnosis was not completed.',
      };
    }
    try {
      const correction = attempt === 0 ? undefined : `Previous response failed validation. ${triageContract}`;
      const raw = await provider(providerEvidence, correction, {
        timeoutMs: Math.max(1, Math.min(DEFAULT_PROVIDER_TIMEOUT_MS, Math.floor(remainingMs))),
      });
      if (typeof getRemainingMs === 'function' && getRemainingMs() <= 0) {
        return {
          classification: 'INCONCLUSIVE',
          confidence: 0.1,
          reason: 'AI triage batch time budget exhausted; diagnosis was not completed.',
        };
      }
      const parsedRaw = typeof raw === 'string' ? parseTriageContent(raw) : raw;
      return triageSchema.parse(parsedRaw);
    } catch {
      if (attempt === 1) {
        return { classification: 'INCONCLUSIVE', confidence: 0.1, reason: 'AI triage output was unavailable or invalid.' };
      }
    }
  }
  return { classification: 'INCONCLUSIVE', confidence: 0.1, reason: 'AI triage output was unavailable or invalid.' };
}

module.exports = {
  triageSchema,
  evidenceSchema,
  triageFailure,
  requestAITriage,
  parseTriageContent,
};
