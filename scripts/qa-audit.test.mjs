import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateAudits, renderAuditSummary, acceptedAdvisory } from './qa-audit.mjs';
import { securityCheckReport, checkPayload } from './publish-security-audit.mjs';

function finding(name, via, options = {}) {
  return { name, severity: 'high', via, nodes: ['node_modules/' + name], ...options };
}

function directZodAdvisory() {
  return {
    source: 1243066,
    name: 'zod',
    dependency: 'zod',
    url: 'https://github.com/advisories/GHSA-mrhx-c7xc-m3w5',
    range: '<4.6.6',
    severity: 'high',
  };
}

function currentFindings() {
  return [
    finding('@tinacms/app', ['@tinacms/mdx', 'tinacms', 'zod']),
    finding('@tinacms/cli', ['@tinacms/app', '@tinacms/graphql', '@tinacms/schema-tools', '@tinacms/search', 'tinacms', 'zod']),
    finding('@tinacms/graphql', ['@tinacms/mdx', '@tinacms/schema-tools']),
    finding('@tinacms/mdx', ['@tinacms/schema-tools']),
    finding('@tinacms/schema-tools', ['zod']),
    finding('@tinacms/search', ['@tinacms/graphql', '@tinacms/schema-tools']),
    finding('tinacms', ['@tinacms/mdx', '@tinacms/schema-tools', '@tinacms/search', 'zod']),
    finding('zod', [directZodAdvisory()], {
      nodes: [
        'node_modules/@tinacms/app/node_modules/zod',
        'node_modules/@tinacms/cli/node_modules/zod',
        'node_modules/@tinacms/schema-tools/node_modules/zod',
        'node_modules/tinacms/node_modules/zod',
      ],
    }),
  ];
}

function npmReport(findings = []) {
  const counts = { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: findings.length };
  for (const { severity } of findings) counts[severity] += 1;
  return {
    auditReportVersion: 2,
    vulnerabilities: Object.fromEntries(findings.map(item => [item.name, item])),
    metadata: { vulnerabilities: counts },
  };
}

test('accepts the current eight development findings and names the advisory', () => {
  const result = evaluateAudits(npmReport(currentFindings()), npmReport());
  assert.equal(result.passed, true);
  assert.equal(result.development.accepted.length, 8);
  assert.equal(result.exception.status, 'active');
  assert.match(renderAuditSummary(result), /GHSA-mrhx-c7xc-m3w5/);
  assert.match(renderAuditSummary(result), /Temporarily accepted development findings: 8/);
});

test('reports the scoped advisory review checkpoint without treating it as a new authorization', () => {
  const due = Date.parse(acceptedAdvisory.reviewDueAt);
  const before = evaluateAudits(npmReport(currentFindings()), npmReport(), new Date(due - 1000));
  const after = evaluateAudits(npmReport(currentFindings()), npmReport(), new Date(due));
  assert.equal(before.exception.reviewOverdue, false);
  assert.equal(after.exception.reviewOverdue, true);
  assert.equal(after.exception.status, 'active');
  assert.equal(after.passed, true);
  assert.match(renderAuditSummary(after), /review due/);
  const report = securityCheckReport(after, { sha: 'a'.repeat(40), runId: 1, runAttempt: 1 });
  assert.equal(report.reviewDueAt, acceptedAdvisory.reviewDueAt);
  assert.equal(report.reviewOverdue, true);
  assert.match(checkPayload(report).output.summary, /Owner review: 2027-01-27 \(due\)/);
  const resolved = evaluateAudits(npmReport(), npmReport(), new Date(due));
  assert.equal(resolved.exception.reviewOverdue, false);
});

test('reports the exception as resolved when the advisory disappears', () => {
  const result = evaluateAudits(npmReport(), npmReport());
  assert.equal(result.passed, true);
  assert.equal(result.exception.status, 'resolved');
  assert.equal(result.development.accepted.length, 0);
});

test('accepts a narrowed dependency chain after a partial upstream fix', () => {
  const zod = finding('zod', [directZodAdvisory()], {
    nodes: ['node_modules/@tinacms/schema-tools/node_modules/zod'],
  });
  const result = evaluateAudits(npmReport([zod, finding('@tinacms/schema-tools', ['zod'])]), npmReport());
  assert.equal(result.passed, true);
  assert.equal(result.development.accepted.length, 2);
});

test('blocks every production finding regardless of severity', () => {
  const productionFinding = finding('new-dependency', [{
    url: 'https://github.com/advisories/GHSA-test-lowx-test',
    severity: 'low',
  }], { severity: 'low' });
  const result = evaluateAudits(npmReport([...currentFindings(), productionFinding]), npmReport([productionFinding]));
  assert.equal(result.passed, false);
  assert.equal(result.production.findings.length, 1);
});

test('blocks even the existing advisory when it reaches production', () => {
  const findings = currentFindings();
  const zod = findings.at(-1);
  const result = evaluateAudits(npmReport(findings), npmReport([zod]));
  assert.equal(result.passed, false);
  assert.equal(result.development.accepted.length, 0);
});

test('blocks new high and critical development vulnerabilities', () => {
  for (const severity of ['high', 'critical']) {
    const unrelated = finding('new-dependency', [{
      url: 'https://github.com/advisories/GHSA-test-high-test',
      severity,
    }], { severity });
    const result = evaluateAudits(npmReport([...currentFindings(), unrelated]), npmReport());
    assert.equal(result.passed, false);
    assert.equal(result.development.blocking.length, 1);
  }
});

test('does not hide new moderate development findings', () => {
  const moderate = finding('new-dependency', [{
    url: 'https://github.com/advisories/GHSA-test-modx-test',
    severity: 'moderate',
  }], { severity: 'moderate' });
  const result = evaluateAudits(npmReport([...currentFindings(), moderate]), npmReport());
  assert.equal(result.passed, true);
  assert.equal(result.development.other.length, 1);
  assert.match(renderAuditSummary(result), /new-dependency \(moderate\)/);
});

test('blocks the existing advisory at an unexpected Zod dependency path', () => {
  const findings = currentFindings();
  findings.at(-1).nodes.push('node_modules/zod');
  const result = evaluateAudits(npmReport(findings), npmReport());
  assert.equal(result.passed, false);
  assert.equal(result.development.accepted.length, 0);
  assert.equal(result.exception.status, 'review-required');
});

test('blocks the existing advisory through a new dependent package', () => {
  const findings = [...currentFindings(), finding('another-editor', ['zod'])];
  const result = evaluateAudits(npmReport(findings), npmReport());
  assert.equal(result.passed, false);
  assert.equal(result.development.accepted.length, 8);
  assert.equal(result.development.blocking[0].name, 'another-editor');
});

test('blocks a changed chain or additional advisory inside an accepted package', () => {
  const altered = currentFindings();
  altered[0].via.push('@tinacms/graphql');
  assert.equal(evaluateAudits(npmReport(altered), npmReport()).passed, false);
  const additional = currentFindings();
  additional.at(-1).via.push({ url: 'https://github.com/advisories/GHSA-test-zodx-test', severity: 'high' });
  assert.equal(evaluateAudits(npmReport(additional), npmReport()).passed, false);
});

test('blocks a severity change, even for the same direct advisory', () => {
  const findings = currentFindings();
  findings.at(-1).severity = 'critical';
  findings.at(-1).via[0].severity = 'critical';
  const result = evaluateAudits(npmReport(findings), npmReport());
  assert.equal(result.passed, false);
  assert.equal(result.development.accepted.length, 0);
});

test('rejects an audit error or a report whose counts are incomplete', () => {
  assert.throws(() => evaluateAudits({ error: { code: 'ENETUNREACH' } }, npmReport()), /complete npm audit/);
  const incomplete = npmReport(currentFindings());
  incomplete.metadata.vulnerabilities.high = 0;
  assert.throws(() => evaluateAudits(incomplete, npmReport()), /do not match/);
});
