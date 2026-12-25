import { appendFileSync, readFileSync } from 'node:fs';
import { systemUpdateBuildFromLock } from '../src/lib/system-updates.ts';
import { checkTinaV4Release } from '../src/lib/tinacms-v4.ts';

const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
const build = systemUpdateBuildFromLock(lock);
const status = await checkTinaV4Release(build.coreVersions ?? {});

const result = {
  'not-released': 'No stable v4 release is tagged latest.',
  prerelease: 'A v4 prerelease is tagged latest. Wait for a stable release.',
  available: 'Stable v4 release detected. Review the official migration instructions and prepare a private migration candidate.',
  installed: 'The build already includes a confirmed stable v4 core release at least as recent as the latest version.',
  unknown: 'The release status could not be verified. Recheck the registry before preparing migration.',
}[status.state];

const summary = [
  '## TinaCMS v4 release monitor', '',
  result, '', `Checked at ${status.checkedAt}`, '',
  '| Official core package | Installed direct version | Registry latest | Status |',
  '| --- | --- | --- | --- |',
  ...status.packages.map(pkg => `| ${pkg.name} | ${pkg.installed.join(', ') || '—'} | ${pkg.latest ?? '—'} | ${pkg.state} |`),
  '',
  ...status.releases.map(release => `- [${release.name} ${release.version}](${release.url})`),
  '',
  'Migration remains subject to the reviewed candidate workflow, exact compatibility checks and private preview approval.',
].join('\n');

console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
if (status.state === 'unknown') process.exitCode = 1;
