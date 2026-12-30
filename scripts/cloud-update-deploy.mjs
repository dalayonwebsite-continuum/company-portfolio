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

// This verifier deliberately has no Netlify mutation path. Its API response
// is evidence about an already-built private deploy, never a request to build,
// unlock or publish a site. Do not send the credential to preview origins.
export async function verifyCloudDeployment({ api, sha, branch, netlifyToken, siteId, fetcher = fetch }) {
  requireEvidence(shaPattern.test(sha ?? '') && ['main', 'cms-updates'].includes(branch),
    'The exact main or private staging revision must be verified.');
  requireEvidence(typeof netlifyToken === 'string' && netlifyToken.length > 0 && siteIdPattern.test(siteId ?? ''),
    'Connect the DALAYON Netlify deployment verification credential before automatic application.');
  const sitePath = `/sites/${siteId}`;
  async function read(path) {
    const response = await fetcher(apiOrigin + path, { method: 'GET', redirect: 'error',
      headers: { Authorization: `Bearer ${netlifyToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(15000) });
    requireEvidence(response.ok, 'Netlify could not verify the exact deployment configuration.');
    const data = await response.json();
    return data;
  }
  async function readLockedPublication() {
    const site = await read(sitePath);
    requireEvidence(site?.id === siteId && site.name === project && deployIdPattern.test(site.published_deploy?.id ?? ''),
      'The configured Netlify project or its published deployment could not be verified.');
    const published = await read(`${sitePath}/deploys/${site.published_deploy.id}`);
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
  const deployments = await read(`${sitePath}/deploys?branch=${encodeURIComponent(branch)}&per_page=30&page=1`);
  requireEvidence(Array.isArray(deployments) && deployments.length <= 30, 'Netlify deployment history is unavailable.');
  const context = branch === 'main' ? 'production' : 'branch-deploy';
  const candidates = deployments.filter(deploy => deploy?.branch === branch && deploy.commit_ref === sha &&
    deploy.context === context && deploy.site_id === siteId && deployIdPattern.test(deploy.id ?? ''));
  requireEvidence(candidates.length > 0 && candidates.every(deploy => Number.isFinite(Date.parse(deploy.created_at))),
    'The exact Netlify build is still waiting for deployment evidence.');
  candidates.sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at));
  const latest = candidates[0];
  requireEvidence(latest.state === 'ready', 'The latest exact Netlify build has not passed.');
  const deploy = await read(`${sitePath}/deploys/${latest.id}`);
  const origin = deployOrigin(latest.id);
  requireEvidence(deploy?.id === latest.id && deploy.site_id === siteId && deploy.branch === branch &&
    deploy.commit_ref === sha && deploy.context === context && deploy.state === 'ready' &&
    deploy.id !== publishedDeployId && deploy.deploy_ssl_url === origin && !deploy.error_message,
  'The exact Ready unpublished Netlify deployment could not be verified.');

  // The access check uses no token, no cookies, and a fixed allowlist of
  // DALAYON origins. A public response or redirect blocks application.
  const urls = [liveOrigin + '/', origin + '/', origin + '/admin/index.html', origin + '/_cms/system-updates',
    ...(branch === 'cms-updates' ? [stageOrigin + '/', stageOrigin + '/admin/index.html'] : [])];
  const results = await Promise.all(urls.map(url => fetcher(url, { method: 'GET', redirect: 'manual',
    signal: AbortSignal.timeout(15000), credentials: 'omit' })));
  requireEvidence(results.every(response => [401, 403].includes(response.status)),
    'The published site or selected preview is no longer confirmed private.');
  requireEvidence(await readLockedPublication() === publishedDeployId,
    'The published Netlify deployment changed during verification.');
  await assertBranch();
  return { deployId: deploy.id, publishedDeployId, origin, sha, branch };
}
