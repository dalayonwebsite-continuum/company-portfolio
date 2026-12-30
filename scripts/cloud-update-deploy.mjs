const project = 'dalayon-website-continuum';
const liveOrigin = `https://${project}.netlify.app`;
const stageOrigin = `https://cms-updates--${project}.netlify.app`;
const apiOrigin = 'https://api.netlify.com/api/v1';
const shaPattern = /^[a-f0-9]{40}$/;
const deployIdPattern = /^[a-f0-9]{24}$/;
const siteIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function requireEvidence(condition, message) {
  if (!condition) throw new Error(message);
}

function deployOrigin(id) {
  return `https://${id}--${project}.netlify.app`;
}

function agreesWithDeployment(value, expected) {
  return value == null || value === '' || value === expected;
}

function hasBuildError(value) {
  return typeof value === 'string' ? Boolean(value.trim()) : Boolean(value);
}

function contradictsPermalink(value, id) {
  if (typeof value !== 'string' || !value) return false;
  try {
    const url = new URL(value);
    const atomicId = /^([a-f0-9]{24})--[^.]+\.netlify\.app$/i.exec(url.hostname)?.[1];
    return Boolean(atomicId && url.origin !== deployOrigin(id));
  } catch { return true; }
}

// This verifier deliberately has no Netlify mutation path. Its API response
// is evidence about an already-built private deploy, never a request to build,
// unlock or publish a site. Do not send the credential to preview origins.
export async function verifyCloudDeployment({ api, sha, branch, netlifyToken, siteId, liveVisibility = 'private', fetcher = fetch }) {
  requireEvidence(shaPattern.test(sha ?? '') && ['main', 'cms-updates'].includes(branch),
    'The exact main or private staging revision must be verified.');
  requireEvidence(typeof netlifyToken === 'string' && netlifyToken.length > 0 && siteIdPattern.test(siteId ?? ''),
    'Connect the DALAYON Netlify deployment verification credential before automatic application.');
  requireEvidence(['private', 'public'].includes(liveVisibility), 'The expected live site visibility needs owner review.');
  const sitePath = `/sites/${siteId}`;
  async function read(path, label, allowMissing = false) {
    const response = await fetcher(apiOrigin + path, { method: 'GET', redirect: 'error',
      headers: { Authorization: `Bearer ${netlifyToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(15000) });
    if (allowMissing && response.status === 404) return null;
    requireEvidence(response.ok, `Netlify ${label} could not be verified (HTTP ${response.status}).`);
    const data = await response.json();
    return data;
  }
  async function readDeploy(id, label) {
    return await read(`${sitePath}/deploys/${id}`, label, true) ?? await read(`/deploys/${id}`, label);
  }
  async function readLockedPublication() {
    const site = await read(sitePath, 'site access');
    requireEvidence(site?.id === siteId && site.name === project && deployIdPattern.test(site.published_deploy?.id ?? ''),
      'The configured Netlify project or its published deployment could not be verified.');
    const published = await readDeploy(site.published_deploy.id, 'published deployment');
    requireEvidence(published?.id === site.published_deploy.id && published.site_id === siteId &&
      published.state === 'ready' && published.context === 'production' && published.locked === true,
    'Netlify auto-publishing must remain stopped on the existing published deployment.');
    return published.id;
  }
  async function assertBranch() {
    if (!api) return;
    const ref = await api.request(`/git/ref/heads/${branch}`);
    requireEvidence(ref?.ref === `refs/heads/${branch}` && ref.object?.type === 'commit' && ref.object.sha === sha,
      'The selected branch changed during private deployment verification.');
  }

  await assertBranch();
  const publishedDeployId = await readLockedPublication();
  const deployments = await read(`${sitePath}/deploys?branch=${encodeURIComponent(branch)}&per_page=30&page=1`, 'deployment history');
  requireEvidence(Array.isArray(deployments) && deployments.length <= 30, 'Netlify deployment history is unavailable.');
  const context = branch === 'main' ? 'production' : 'branch-deploy';
  const candidates = deployments.filter(deploy => deploy?.branch === branch && deploy.commit_ref === sha &&
    deploy.context === context && deploy.site_id === siteId && deployIdPattern.test(deploy.id ?? ''));
  requireEvidence(candidates.length > 0 && candidates.every(deploy => Number.isFinite(Date.parse(deploy.created_at))),
    'The exact Netlify build is still waiting for deployment evidence.');
  candidates.sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at));
  const latest = candidates[0];
  requireEvidence(latest.state === 'ready', 'The latest exact Netlify build has not passed.');
  requireEvidence(latest.id !== publishedDeployId && !hasBuildError(latest.error_message), 'The latest exact Netlify build is published or reports a build error.');
  const deploy = await readDeploy(latest.id, 'exact private deployment');
  const origin = deployOrigin(latest.id);
  // The authenticated site deployment list binds all exact fields. Individual
  // deployment responses can omit fields or return an alias for deploy_ssl_url.
  // Require the same ID and Ready state, and reject any conflicting evidence.
  requireEvidence(deploy?.id === latest.id && deploy.state === 'ready', 'Netlify exact deployment identity or Ready status changed.');
  requireEvidence(agreesWithDeployment(deploy.site_id, siteId) && agreesWithDeployment(deploy.branch, branch) &&
    agreesWithDeployment(deploy.commit_ref, sha) && agreesWithDeployment(deploy.context, context),
    'Netlify exact deployment metadata contradicts the authenticated project history.');
  requireEvidence(!hasBuildError(deploy.error_message), 'Netlify exact deployment reports a build error.');
  requireEvidence(!contradictsPermalink(latest.deploy_ssl_url, latest.id) && !contradictsPermalink(deploy.deploy_ssl_url, latest.id),
    'Netlify exact deployment permalink contradicts its authenticated identity.');

  // Netlify defines its immutable permalink using deploy ID and site name.
  // Never fetch a URL supplied by the provider response.

  // The access check uses no token, no cookies, and a fixed allowlist of
  // DALAYON origins. The QA builds must be private in either launch state.
  const urls = [origin + '/', origin + '/admin/index.html', origin + '/_cms/system-updates',
    ...(branch === 'cms-updates' ? [stageOrigin + '/', stageOrigin + '/admin/index.html'] : [])];
  const checkAccess = url => fetcher(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(15000), credentials: 'omit' });
  const [live, ...results] = await Promise.all([liveOrigin + '/', ...urls].map(checkAccess));
  requireEvidence(liveVisibility === 'private' ? [401, 403].includes(live.status) : live.status === 200,
    'The live site visibility no longer matches the owner-configured launch state.');
  requireEvidence(results.every(response => [401, 403].includes(response.status)),
    'The selected preview is no longer confirmed private.');
  requireEvidence(await readLockedPublication() === publishedDeployId,
    'The published Netlify deployment changed during verification.');
  await assertBranch();
  return { deployId: deploy.id, publishedDeployId, origin, sha, branch };
}
