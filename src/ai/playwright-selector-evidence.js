'use strict';

const { z } = require('zod');

const PLAYWRIGHT_SELECTOR_EVIDENCE_ANNOTATION = 'pqf.selector-evidence.v1';
const MAX_NORMALIZED_FAILURES = 1_000;
const MAX_ANNOTATION_CHARS = 8 * 1024;
const MAX_SUITE_DEPTH = 256;
const FAILURE_STATUSES = new Set(['failed', 'timedOut']);
const TEST_STATUSES = new Set(['skipped', 'expected', 'unexpected', 'flaky']);
const ANSI_ESCAPE_PATTERN = new RegExp(`${String.fromCharCode(27)}\\[[0-?]*[ -/]*[@-~]`, 'g');
const selectorObservationSchema = z.object({
  originalSelector: z.string().min(1).max(300),
  observedCandidates: z.array(z.string().min(1).max(300)).max(8),
}).strict();

function boundedText(value, maxLength) {
  return typeof value === 'string' ? value.replace(ANSI_ESCAPE_PATTERN, '').slice(0, maxLength) : '';
}

function reportText(value, maxLength) {
  if (typeof value !== 'string' || value.length === 0) return null;
  return boundedText(value, maxLength);
}

function positiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function selectorObservation(annotations) {
  if (!Array.isArray(annotations)) return { originalSelector: null, observedCandidates: [] };

  for (const annotation of annotations) {
    if (annotation?.type !== PLAYWRIGHT_SELECTOR_EVIDENCE_ANNOTATION ||
        typeof annotation.description !== 'string' ||
        annotation.description.length > MAX_ANNOTATION_CHARS) continue;
    try {
      const parsed = selectorObservationSchema.safeParse(JSON.parse(annotation.description));
      if (parsed.success) return parsed.data;
    } catch {
      // An invalid optional annotation must not hide the Playwright failure itself.
    }
  }

  return { originalSelector: null, observedCandidates: [] };
}

function failureMessage(result) {
  const messages = [result.error?.message, ...(Array.isArray(result.errors) ? result.errors.map(error => error?.message) : [])];
  const message = messages.find(value => typeof value === 'string' && value.length > 0);
  return message ? boundedText(message, 2_000) : 'Playwright report did not include a failure message.';
}

function titlePathFor(pathNode, specTitle) {
  const titlePath = [];
  let current = pathNode;
  while (current && titlePath.length < 32) {
    titlePath.push(current.title);
    current = current.parent;
  }
  titlePath.reverse();
  if (specTitle) titlePath.push(specTitle);
  return titlePath.slice(-32);
}

function normalizePlaywrightReport(report) {
  if (!report || typeof report !== 'object' || Array.isArray(report) || !Array.isArray(report.suites)) {
    throw new Error('PLAYWRIGHT_REPORT_INVALID');
  }

  const failures = [];
  const stack = report.suites.slice().reverse().map(suite => ({
    suite,
    parentPath: null,
    depth: 1,
  }));
  let truncated = false;

  while (stack.length > 0 && !truncated) {
    const { suite, parentPath, depth } = stack.pop();
    if (depth > MAX_SUITE_DEPTH) {
      truncated = true;
      break;
    }
    if (!suite || typeof suite !== 'object' || Array.isArray(suite) ||
        (suite.specs !== undefined && !Array.isArray(suite.specs)) ||
        (suite.suites !== undefined && !Array.isArray(suite.suites))) {
      throw new Error('PLAYWRIGHT_REPORT_INVALID');
    }

    const suiteTitle = reportText(suite.title, 512);
    const suitePath = suiteTitle ? { title: suiteTitle, parent: parentPath } : parentPath;

    for (const spec of suite.specs || []) {
      if (!spec || typeof spec !== 'object' || Array.isArray(spec) || !Array.isArray(spec.tests)) {
        throw new Error('PLAYWRIGHT_REPORT_INVALID');
      }

      const specTitle = reportText(spec.title, 512);
      const titlePath = titlePathFor(suitePath, specTitle);
      const identity = {
        specId: reportText(spec.id, 300),
        projectName: null,
        file: reportText(spec.file || suite.file, 2_048),
        line: positiveInteger(spec.line ?? suite.line),
        column: positiveInteger(spec.column ?? suite.column),
        titlePath,
      };

      for (const test of spec.tests) {
        if (!test || typeof test !== 'object' || Array.isArray(test) ||
            (test.results !== undefined && !Array.isArray(test.results))) {
          throw new Error('PLAYWRIGHT_REPORT_INVALID');
        }

        const testStatus = TEST_STATUSES.has(test.status) ? test.status : null;
        for (const result of test.results || []) {
          if (!result || typeof result !== 'object' || Array.isArray(result)) {
            throw new Error('PLAYWRIGHT_REPORT_INVALID');
          }
          if (!FAILURE_STATUSES.has(result.status)) continue;
          if (failures.length >= MAX_NORMALIZED_FAILURES) {
            truncated = true;
            break;
          }

          const observation = selectorObservation([
            ...(Array.isArray(result.annotations) ? result.annotations : []),
            ...(Array.isArray(test.annotations) ? test.annotations : []),
          ]);
          const retry = Number.isSafeInteger(result.retry) && result.retry >= 0 && result.retry <= 1_000
            ? result.retry
            : 0;

          failures.push({
            schemaVersion: 1,
            source: 'playwright-json',
            identity: {
              ...identity,
              projectName: reportText(test.projectName, 200),
            },
            attempt: { status: result.status, retry, testStatus },
            originalSelector: observation.originalSelector,
            failureMessage: failureMessage(result),
            observedCandidates: observation.observedCandidates,
          });
        }
        if (truncated) break;
      }
      if (truncated) break;
    }

    if ((suite.suites || []).length > 0 && depth >= MAX_SUITE_DEPTH) {
      truncated = true;
      break;
    }
    for (const child of (suite.suites || []).slice().reverse()) {
      stack.push({ suite: child, parentPath: suitePath, depth: depth + 1 });
    }
  }

  return { schemaVersion: 1, failures, truncated };
}

module.exports = {
  PLAYWRIGHT_SELECTOR_EVIDENCE_ANNOTATION,
  MAX_NORMALIZED_FAILURES,
  MAX_ANNOTATION_CHARS,
  normalizePlaywrightReport,
};
