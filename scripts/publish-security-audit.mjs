import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const repository = 'dalayonwebsite-continuum/company-portfolio';
const checkName = 'DALAYON Security Advisory Audit';
const advisory = 'GHSA-mrhx-c7xc-m3w5';
const severities = ['info', 'low', 'moderate', 'high', 'critical'];
const packageName = /^(?:@[a-z\d_.-]+\/)?[a-z\d_.-]{1,200}$/i;

export function securityCheckReport(report, { sha, runId, runAttempt }) {
  if (!/^[a-f\d]{40}$/.test(sha) || !Number.isSafeInteger(runId) || runId < 1 || !Number.isSafeInteger(runAttempt) || runAttempt < 1) {
    throw new Error('Invalid security monitor run identity.');
  }
  const checkedAt = typeof report?.checkedAt === 'string' && Number.isFinite(Date.parse(report.checkedAt))
    ? new Date(report.checkedAt).toISOString() : new Date().toISOString();
  const identity = { version: 1, sha, runId, runAttempt, checkedAt };
  const unavailable = { ...identity, state: 'unverified', exception: 'unknown' };
  if (!report || report.error || typeof report.passed !== 'boolean' || report.exception?.id !== advisory ||
    !['active', 'resolved', 'review-required'].includes(report.exception.status)) return unavailable;
  const groups = [
    ['production', report.production?.findings], ['accepted', report.development?.accepted],
    ['blocking', report.development?.blocking], ['other', report.development?.other],
  ];
  const findings = [];
  for (const [category, entries] of groups) {
    if (!Array.isArray(entries)) return unavailable;
    for (const entry of entries) {
      if (!entry || typeof entry.name !== 'string' || entry.name.length > 214 || !packageName.test(entry.name) || !severities.includes(entry.severity)) return unavailable;
      findings.push({ name: entry.name, severity: entry.severity, category });
    }
  }
  if (findings.length > 250 || (report.passed !== !findings.some(finding => ['production', 'blocking'].includes(finding.category)))) return unavailable;
  const due = typeof report.exception.reviewDueAt === 'string' && Number.isFinite(Date.parse(report.exception.reviewDueAt))
    ? new Date(report.exception.reviewDueAt).toISOString() : undefined;
  const review = due ? { reviewDueAt: due, reviewOverdue: report.exception.status === 'active' &&
    Date.parse(checkedAt) >= Date.parse(due) } : {};
  const result = { ...identity, state: report.passed ? 'passed' : 'blocked', exception: report.exception.status, findings, ...review };
  return JSON.stringify(result).length <= 55_000 ? result : unavailable;
}

export function checkPayload(report) {
  const runUrl = `https://github.com/${repository}/actions/runs/${report.runId}`;
  return {
    name: checkName,
    head_sha: report.sha,
    details_url: runUrl,
    external_id: `dalayon-security-audit-v1:${report.runId}:${report.runAttempt}`,
    status: 'completed',
    conclusion: report.state === 'passed' ? 'success' : report.state === 'blocked' ? 'failure' : 'neutral',
    output: {
      title: `Security audit: ${report.state}`,
      summary: report.findings ? [
        `Verified npm advisory audit for commit ${report.sha}.`,
        `Accepted advisory exception: ${report.exception}.`,
        ...(report.reviewDueAt ? [`Owner review: ${report.reviewDueAt.slice(0, 10)} (${report.reviewOverdue ? 'due' : 'upcoming'}).`] : []),
        ...['production', 'accepted', 'blocking', 'other'].map(category => `${category}: ${report.findings.filter(finding => finding.category === category).length}`),
        `See the [trusted workflow run](${runUrl}) for the audit output.`,
      ].join('\n\n') : 'The npm advisory result could not be verified. Review the trusted workflow run.',
      text: JSON.stringify(report),
    },
  };
}

async function run() {
  if (process.env.GITHUB_REPOSITORY !== repository || process.env.GITHUB_REF !== 'refs/heads/main' ||
    !['push', 'schedule', 'workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME) || !process.env.GITHUB_TOKEN) {
    throw new Error('Security reports can be published only by the trusted main-branch workflow.');
  }
  const [path, artifactPath] = process.argv.slice(2);
  let report;
  try { report = JSON.parse(await readFile(path, 'utf8')); }
  catch { report = undefined; }
  const identity = { sha: process.env.GITHUB_SHA, runId: Number(process.env.GITHUB_RUN_ID), runAttempt: Number(process.env.GITHUB_RUN_ATTEMPT) };
  const audit = securityCheckReport(report, identity);
  if (artifactPath) await writeFile(artifactPath, JSON.stringify(audit), 'utf8');
  try {
    const response = await fetch(`https://api.github.com/repos/${repository}/check-runs`, {
      method: 'POST',
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28' },
      body: JSON.stringify(checkPayload(audit)), redirect: 'error', signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Could not record security audit check: HTTP ${response.status}.`);
  } catch {
    // The attempt-specific Actions artifact provides the same exact, sanitized
    // report, even when the GitHub Checks API is restricted.
    if (!artifactPath) throw new Error('Could not record the security audit check.');
    console.warn('Security check publication was unavailable; the exact audit artifact is still available for upload.');
  }
  console.log(`Recorded ${audit.state} audit for ${audit.sha}.`);
  if (audit.state !== 'passed') process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run().catch(error => {
  console.error(error instanceof Error ? error.message : 'Security check publication failed.');
  process.exitCode = 1;
});
