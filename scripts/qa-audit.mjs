import { spawnSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const acceptedAdvisory = {
  id: 'GHSA-mrhx-c7xc-m3w5',
  source: 1243066,
  url: 'https://github.com/advisories/GHSA-mrhx-c7xc-m3w5',
  range: '<4.6.6',
  // Review the scoped temporary exception monthly. This checkpoint does not
  // disable a working CMS or silently broaden the owner-approved exception.
  reviewDueAt: '2027-01-27T00:00:00.000Z',
};

// Only the existing TinaCMS development dependency chain is covered by the
// temporary availability-risk exception. A different direct advisory, package
// path or propagation chain must go through the normal review gate.
const scopedPackages = {
  '@tinacms/app': { via: ['@tinacms/mdx', 'tinacms', 'zod'] },
  '@tinacms/cli': { via: ['@tinacms/app', '@tinacms/graphql', '@tinacms/schema-tools', '@tinacms/search', 'tinacms', 'zod'] },
  '@tinacms/graphql': { via: ['@tinacms/mdx', '@tinacms/schema-tools'] },
  '@tinacms/mdx': { via: ['@tinacms/schema-tools'] },
  '@tinacms/schema-tools': { via: ['zod'] },
  '@tinacms/search': { via: ['@tinacms/graphql', '@tinacms/schema-tools'] },
  tinacms: { via: ['@tinacms/mdx', '@tinacms/schema-tools', '@tinacms/search', 'zod'] },
  zod: {
    nodes: [
      'node_modules/@tinacms/app/node_modules/zod',
      'node_modules/@tinacms/cli/node_modules/zod',
      'node_modules/@tinacms/schema-tools/node_modules/zod',
      'node_modules/tinacms/node_modules/zod',
    ],
  },
};

const severities = ['info', 'low', 'moderate', 'high', 'critical'];

function auditEntries(report, label) {
  if (!report || report.error || report.auditReportVersion !== 2 ||
      !report.vulnerabilities || typeof report.vulnerabilities !== 'object' ||
      Array.isArray(report.vulnerabilities) || !report.metadata?.vulnerabilities) {
    throw new Error(label + ' audit did not return a complete npm audit report.');
  }

  const entries = Object.entries(report.vulnerabilities);
  const counts = Object.fromEntries(severities.map(severity => [severity, 0]));
  for (const [name, entry] of entries) {
    if (!entry || entry.name !== name || !severities.includes(entry.severity) ||
        !Array.isArray(entry.nodes) || !entry.nodes.length ||
        entry.nodes.some(node => typeof node !== 'string') ||
        !Array.isArray(entry.via) || !entry.via.length ||
        entry.via.some(cause => typeof cause !== 'string' &&
          (!cause || typeof cause !== 'object' || typeof cause.url !== 'string'))) {
      throw new Error(label + ' audit contains incomplete package information.');
    }
    counts[entry.severity] += 1;
  }

  if (entries.length !== report.metadata.vulnerabilities.total ||
      severities.some(severity => counts[severity] !== report.metadata.vulnerabilities[severity])) {
    throw new Error(label + ' audit counts do not match the reported findings.');
  }
  return entries;
}

function isAcceptedDirectAdvisory(cause) {
  return cause && typeof cause === 'object' &&
    cause.name === 'zod' && cause.dependency === 'zod' &&
    cause.source === acceptedAdvisory.source && cause.url === acceptedAdvisory.url &&
    cause.range === acceptedAdvisory.range && cause.severity === 'high';
}

function acceptedDevelopmentFinding(name, vulnerabilities, productionNodes, visiting = new Set()) {
  const entry = vulnerabilities[name];
  if (!Object.hasOwn(scopedPackages, name) || entry?.severity !== 'high' || visiting.has(name)) return false;

  const scope = scopedPackages[name];
  const allowedNodes = scope.nodes ?? ['node_modules/' + name];
  if (!entry.nodes.every(node => allowedNodes.includes(node) && !productionNodes.has(node))) return false;

  if (name === 'zod') return entry.via.every(isAcceptedDirectAdvisory);

  visiting.add(name);
  const accepted = entry.via.every(cause => typeof cause === 'string' && scope.via.includes(cause) &&
    Object.hasOwn(vulnerabilities, cause) && acceptedDevelopmentFinding(cause, vulnerabilities, productionNodes, visiting));
  visiting.delete(name);
  return accepted;
}

function summarizeFinding([name, entry]) {
  return { name, severity: entry.severity, nodes: entry.nodes };
}

export function evaluateAudits(fullReport, productionReport, now = new Date()) {
  const full = auditEntries(fullReport, 'Full');
  const production = auditEntries(productionReport, 'Production');
  const productionNodes = new Set(production.flatMap(([, finding]) => finding.nodes));
  const accepted = [];
  const blockedDevelopment = [];
  const additionalDevelopment = [];

  for (const finding of full) {
    const [name, entry] = finding;
    if (entry.severity === 'high' && acceptedDevelopmentFinding(name, fullReport.vulnerabilities, productionNodes)) {
      accepted.push(summarizeFinding(finding));
    } else if (entry.severity === 'high' || entry.severity === 'critical') {
      blockedDevelopment.push(summarizeFinding(finding));
    } else {
      additionalDevelopment.push(summarizeFinding(finding));
    }
  }

  const directAdvisoryPresent = full.some(([, entry]) =>
    entry.via.some(cause => typeof cause !== 'string' && cause.url === acceptedAdvisory.url));
  const exceptionStatus = accepted.length ? 'active' : directAdvisoryPresent ? 'review-required' : 'resolved';

  return {
    checkedAt: now.toISOString(),
    passed: production.length === 0 && blockedDevelopment.length === 0,
    production: { findings: production.map(summarizeFinding) },
    development: {
      accepted,
      blocking: blockedDevelopment,
      other: additionalDevelopment,
    },
    exception: {
      id: acceptedAdvisory.id,
      url: acceptedAdvisory.url,
      status: exceptionStatus,
      reviewDueAt: acceptedAdvisory.reviewDueAt,
      reviewOverdue: accepted.length > 0 && now.getTime() >= Date.parse(acceptedAdvisory.reviewDueAt),
    },
  };
}

export function renderAuditSummary(result) {
  if (result.error) return ['## Security audit', '', 'Result: blocked.', result.error, ''].join('\n');
  const { production, development, exception, passed } = result;
  const lines = [
    '## Security audit',
    '',
    'Result: ' + (passed ? 'passed' : 'blocked') + '.',
    '',
    '- Production findings: ' + production.findings.length,
    '- Temporarily accepted development findings: ' + development.accepted.length,
    '- Blocking development findings: ' + development.blocking.length,
    '- Other development findings to review: ' + development.other.length,
    '- [' + exception.id + '](' + exception.url + ') exception: ' + exception.status,
    '',
  ];
  if (development.accepted.length) {
    lines.push('The accepted advisory remains visible until a compatible fix removes it.',
      '- Owner review checkpoint: ' + exception.reviewDueAt.slice(0, 10) +
      (exception.reviewOverdue ? ' (review due; owner should reassess the existing exception now).' : '.'), '');
  }
  if (exception.status === 'resolved') {
    lines.push('The tracked advisory is absent from this audit. The exception can be retired after review.', '');
  }
  const groups = [
    ['Production findings (blocking)', production.findings],
    ['Development findings (blocking)', development.blocking],
    ['Development findings (temporarily accepted)', development.accepted],
    ['Other development findings', development.other],
  ];
  for (const [label, findings] of groups) {
    if (!findings.length) continue;
    lines.push('### ' + label, '', ...findings.map(finding => '- ' + finding.name + ' (' + finding.severity + ')'), '');
  }
  return lines.join('\n');
}

function getNpmAudit(label, extraArguments = []) {
  const npmArguments = ['audit', '--json', ...extraArguments];
  const options = { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 };
  const cli = process.env.npm_execpath;
  const result = cli
    ? spawnSync(process.execPath, [cli, ...npmArguments], options)
    : process.platform === 'win32'
      // npm.cmd is a shell script. Only the constant arguments above are used.
      ? spawnSync('cmd.exe', ['/d', '/s', '/c', ['npm.cmd', ...npmArguments].join(' ')], options)
      : spawnSync('npm', npmArguments, options);
  if (result.error || result.signal || ![0, 1].includes(result.status)) {
    throw new Error(label + ' npm audit could not complete.');
  }
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error(label + ' npm audit returned an invalid JSON report.');
  }
}

function runAudit() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--report')) {
    console.error('Usage: node scripts/qa-audit.mjs [--report PATH]');
    process.exitCode = 1;
    return;
  }
  let outcome;
  try {
    const productionReport = getNpmAudit('Production', ['--omit=dev']);
    const fullReport = getNpmAudit('Full');
    outcome = evaluateAudits(fullReport, productionReport);
  } catch (error) {
    outcome = {
      checkedAt: new Date().toISOString(),
      passed: false,
      error: error instanceof Error ? error.message : 'Security audit failed.',
      exception: { id: acceptedAdvisory.id, url: acceptedAdvisory.url, status: 'unknown' },
    };
  }
  const summary = renderAuditSummary(outcome) + '\n';
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  if (args.length) writeFileSync(args[1], JSON.stringify(outcome, null, 2) + '\n');
  if (!outcome.passed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) runAudit();
