import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyCloudDeployment } from './cloud-update-deploy.mjs';

const siteId = 'a1234567-1234-4123-8123-123456789abc';
const published = 'a'.repeat(24);
const candidate = 'b'.repeat(24);
const sha = 'c'.repeat(40);
const project = 'dalayon-website-continuum';
const origin = `https://${candidate}--${project}.netlify.app`;

function fixture(options = {}) {
  const branch = options.branch ?? 'cms-updates';
  const context = branch === 'main' ? 'production' : 'branch-deploy';
  const deploy = { id: candidate, site_id: siteId, branch, context, state: 'ready',
    commit_ref: sha, deploy_ssl_url: origin, created_at: '2027-01-02T05:00:00Z', ...options.deploy };
  const requests = [];
  let siteReads = 0;
  let branchReads = 0;
  const fetcher = async (url, init) => {
    requests.push({ url, init });
    const path = new URL(url);
    if (path.hostname === `${project}.netlify.app`) return new Response(null, { status: options.liveStatus ?? 401 });
    if (path.hostname !== 'api.netlify.com') return new Response(null, { status: options.publicStatus ?? 401 });
    if (path.pathname === `/api/v1/sites/${siteId}`) {
      siteReads += 1;
      if (options.siteStatus) return new Response(null, { status: options.siteStatus });
      return Response.json({ id: siteId, name: project, published_deploy: { id: options.publishedId ?? published }, ...options.site });
    }
    if (options.siteDeployMissing && path.pathname.startsWith(`/api/v1/sites/${siteId}/deploys/`)) return new Response(null, { status: 404 });
    if (path.pathname.endsWith(`/deploys/${published}`)) return Response.json({ id: published, site_id: siteId,
      context: 'production', state: 'ready', locked: options.unlockAfterInitial ? siteReads === 1 : options.locked ?? true });
    if (path.pathname.endsWith(`/deploys/${candidate}`)) return Response.json({ ...deploy, ...options.detail });
    if (path.pathname.endsWith('/deploys')) return Response.json(options.deploys ?? [deploy]);
    throw new Error('Unexpected provider endpoint');
  };
  const api = { async request(path) {
    assert.equal(path, `/git/ref/heads/${branch}`);
    branchReads += 1;
    return { ref: `refs/heads/${branch}`, object: { type: 'commit', sha: options.changedBranch && branchReads > 1 ? 'd'.repeat(40) : sha } };
  } };
  return { requests, verify: () => verifyCloudDeployment({ api, sha, branch, netlifyToken: 'test-token', siteId, liveVisibility: options.liveVisibility, fetcher }) };
}

test('verifies exact private stage and publication lock using only GET requests', async () => {
  const { verify, requests } = fixture();
  assert.deepEqual(await verify(), { deployId: candidate, publishedDeployId: published, origin, sha, branch: 'cms-updates' });
  for (const { url, init } of requests) {
    assert.equal(init.method, 'GET');
    if (new URL(url).hostname === 'api.netlify.com') {
      assert.equal(init.headers.Authorization, 'Bearer test-token');
      assert.equal(init.redirect, 'error');
    } else {
      assert.equal(init.headers, undefined);
      assert.equal(init.credentials, 'omit');
      assert.equal(init.redirect, 'manual');
    }
  }
  assert.ok(requests.some(({ url }) => url === `${origin}/_cms/system-updates`));
  assert.ok(requests.some(({ url }) => url.startsWith('https://cms-updates--')));
});

test('verifies exact unpublished main build and same locked existing publication', async () => {
  const { verify } = fixture({ branch: 'main' });
  assert.equal((await verify()).branch, 'main');
});

test('uses official global deploy read when the site-qualified endpoint is unavailable and still verifies identity', async () => {
  const result = fixture({ branch: 'main', siteDeployMissing: true });
  assert.equal((await result.verify()).deployId, candidate);
  assert.ok(result.requests.some(({ url }) => url === `https://api.netlify.com/api/v1/deploys/${candidate}`));
  await assert.rejects(fixture({ siteDeployMissing: true, deploy: { site_id: 'wrong' } }).verify(), /waiting|unpublished/);
});

test('reports provider access failure without exposing the credential or response body', async () => {
  await assert.rejects(fixture({ siteStatus: 401 }).verify(), /Netlify site access could not be verified \(HTTP 401\)/);
});

test('blocks missing credentials, unlocked publication, or changed deployment privacy', async () => {
  await assert.rejects(verifyCloudDeployment({ sha, branch: 'main' }), /credential/);
  await assert.rejects(fixture({ locked: false }).verify(), /auto-publishing/);
  await assert.rejects(fixture({ unlockAfterInitial: true }).verify(), /auto-publishing/);
  for (const status of [200, 302, 404, 503]) await assert.rejects(fixture({ publicStatus: status }).verify(), /private/);
  await assert.rejects(fixture({ liveStatus: 200 }).verify(), /launch state/);
  await assert.rejects(fixture({ liveVisibility: 'public' }).verify(), /launch state/);
});

test('explicit future public launch mode still requires the locked release and private QA builds', async () => {
  assert.equal((await fixture({ liveVisibility: 'public', liveStatus: 200 }).verify()).deployId, candidate);
  await assert.rejects(fixture({ liveVisibility: 'public', liveStatus: 200, publicStatus: 200 }).verify(), /private/);
  await assert.rejects(fixture({ liveVisibility: 'public', liveStatus: 200, locked: false }).verify(), /auto-publishing/);
});

test('blocks missing or wrong exact Ready deployment and a moving branch', async () => {
  await assert.rejects(fixture({ deploy: { state: 'building' } }).verify(), /not passed/);
  await assert.rejects(fixture({ deploy: { commit_ref: 'd'.repeat(40) } }).verify(), /waiting/);
  await assert.rejects(fixture({ deploy: { deploy_ssl_url: `https://${'e'.repeat(24)}--${project}.netlify.app` } }).verify(), /permalink/);
  await assert.rejects(fixture({ site: { name: 'other-project' } }).verify(), /project/);
  await assert.rejects(fixture({ changedBranch: true }).verify(), /branch changed/);
});

test('authenticated history corroborates omitted deployment detail fields and keeps the fixed immutable permalink', async () => {
  const result = fixture({ detail: { site_id: undefined, commit_ref: null, branch: '', context: undefined, deploy_ssl_url: `https://${project}.netlify.app` } });
  assert.equal((await result.verify()).origin, origin);
  assert.ok(result.requests.some(({ url }) => url === origin + '/admin/index.html'));
  assert.equal((await fixture({ detail: { deploy_ssl_url: origin + '/' } }).verify()).origin, origin);
});

test('contradictory detail metadata, changed ID, build error or different immutable permalink blocks the update', async () => {
  for (const detail of [{ site_id: 'wrong' }, { branch: 'main' }, { commit_ref: 'd'.repeat(40) }, { context: 'production' }]) {
    await assert.rejects(fixture({ detail }).verify(), /contradicts the authenticated project history/);
  }
  await assert.rejects(fixture({ detail: { id: 'd'.repeat(24) } }).verify(), /identity/);
  await assert.rejects(fixture({ detail: { state: 'building' } }).verify(), /Ready status/);
  await assert.rejects(fixture({ detail: { error_message: 'Build failed' } }).verify(), /build error/);
  await assert.rejects(fixture({ detail: { deploy_ssl_url: `https://${'e'.repeat(24)}--${project}.netlify.app` } }).verify(), /permalink/);
});
