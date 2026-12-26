import { appendFileSync, readFileSync } from 'node:fs';
import { readTypeScriptMigrationObservation } from './typescript-migration-observation.mjs';

const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
const status = await readTypeScriptMigrationObservation(lock);
const entries = status.packages.map(pkg => `| ${pkg.group} | ${pkg.name} | ${pkg.installed.join(', ') || '—'} | ${pkg.latest ?? '—'} | ${pkg.peerSupport} |`);
const summary = [
  '## TypeScript 7 toolchain monitor', '',
  `Checked at ${status.checkedAt}. Installed: ${status.installed ?? 'unknown'}. Target: ${status.target ?? 'unknown'}.`, '',
  `Review state: ${status.state}. Preparation available: ${status.prepareAllowed ? 'yes' : 'no'}.`,
  status.guidance, '',
  '| Group | Package | Installed | Latest stable | Declared peer support |', '| --- | --- | --- | --- | --- |', ...entries,
  '', ...status.upstream.map(issue => `- ${issue.label}: ${issue.state} (${issue.url})`),
  '', ...status.blockers.map(blocker => `- ${blocker}`),
  '', 'This scan reads metadata only. Full secret-free website, TinaCMS and Netlify QA plus separate owner approvals remain required.', '',
].join('\n');
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
if (status.state === 'unknown') process.exitCode = 1;
