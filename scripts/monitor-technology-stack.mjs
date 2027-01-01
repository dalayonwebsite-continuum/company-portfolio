import { appendFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { gitCommit, systemUpdateBuildFromLock, systemUpdateRepository } from '../src/lib/system-updates.ts';
import { loadTechnologyStackStatus, npmReleaseCooldown, officialActionReleaseEndpoint } from '../src/lib/technology-stack.ts';
import { evaluateTinaV4ReleaseStatus, readSystemUpdateJson, tinaV4CorePackages, tinaV4RegistryUrl } from '../src/lib/tinacms-v4.ts';

const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
const mainSha = gitCommit(process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim());
const token = process.env.GH_TOKEN;
const read = async url => {
  const resource = new URL(url);
  const repositoryContent = resource.origin === 'https://api.github.com' && resource.pathname.startsWith(`/repos/${systemUpdateRepository}/contents/`) &&
    !resource.username && !resource.password && !resource.hash && !/%(?:2f|5c|2e)/i.test(resource.pathname);
  if (token && (repositoryContent || officialActionReleaseEndpoint(resource))) {
    const authenticated = await readSystemUpdateJson(url, (input, options) => fetch(input, {
      ...options, headers: { ...options?.headers, Authorization: `Bearer ${token}` },
    }));
    if (authenticated.state === 'ok') return authenticated;
  }
  return readSystemUpdateJson(url);
};
const build = systemUpdateBuildFromLock(lock);
const status = await loadTechnologyStackStatus(build.technologyStack, mainSha, read);
const tinaResults = await Promise.all(tinaV4CorePackages.map(name => read(tinaV4RegistryUrl(name))));
const tina = evaluateTinaV4ReleaseStatus({ tinacms: tinaResults[0], '@tinacms/tinacms': tinaResults[1] }, build.coreVersions ?? {}, status.checkedAt);
let tinaTarget;
if (tina.state === 'available' && tina.releases.length === 1) {
  const release = tina.releases[0];
  const timing = await read(`https://registry.npmjs.org/${encodeURIComponent(release.name)}`);
  const evidence = timing.state === 'ok' && timing.data?.name === release.name &&
    timing.data?.['dist-tags']?.latest === release.version ? npmReleaseCooldown(release.version, timing.data, status.checkedAt) : { cooldownState: 'unknown' };
  if (evidence.cooldownState === 'eligible') tinaTarget = release;
}
const rows = status.dependencies.map(dependency => `| ${dependency.name} | ${dependency.installed ?? '—'} | ${dependency.latest ?? '—'} | ${dependency.change ?? dependency.state} | ${dependency.path} | ${dependency.eligibleAt ?? dependency.cooldownState} |`);
const actions = status.actions.map(action => `| ${action.name} | ${action.installed ?? 'Unverified'} | ${action.latest ?? '—'} | ${action.state} |`);
const summary = [
  '## Full-stack version inventory', '',
  `Exact main: ${mainSha ?? 'unknown'}. Checked: ${status.checkedAt}. Evidence: ${status.incomplete ? 'partially unavailable' : 'verified'}.`,
  '', `${status.dependencies.length} direct npm dependencies and ${status.transitiveCount} additional resolved dependency entries. The independent npm advisory scan reviews the resolved graph.`,
  '', '| Direct package | Installed | Latest stable | Change | Review path | Version-update eligibility (UTC) |', '| --- | --- | --- | --- | --- | --- |', ...rows,
  '', `Node configuration: ${status.node.configured.join(', ') || 'Unverified'}. Latest supported LTS: ${status.node.latest ?? 'Unverified'}.`,
  '', `TinaCMS v4 isolated preparation: ${tinaTarget ? `${tinaTarget.name}@${tinaTarget.version} eligible` : `${tina.state}; waiting for exact stable, unambiguous release and verified cooldown evidence`}.`,
  '', '| GitHub Action | Verified installed release | Latest stable | State |', '| --- | --- | --- | --- |', ...actions,
  '', 'The inventory reads official release and repository metadata only. Dependency compatibility, private staging and owner approval remain separate. Hosted services are managed independently.', '',
].join('\n');
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
if (process.env.GITHUB_OUTPUT) {
  // These are official stable LTS metadata plus verified current-main selectors.
  // A floating major selector does not imply a pending patch installation.
  const target = status.node.latest ?? '';
  const available = status.node.state === 'available' && Boolean(target);
  appendFileSync(process.env.GITHUB_OUTPUT, `node_target=${target}\nnode_update_available=${available}\n`);
  appendFileSync(process.env.GITHUB_OUTPUT, `tina_v4_package=${tinaTarget?.name ?? ''}\ntina_v4_version=${tinaTarget?.version ?? ''}\n`);
}
