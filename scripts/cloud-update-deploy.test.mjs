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
    if (path.hostname !== 'api.netlify.com') return new Response(null, { status: options.publicStatus ?? 401 });
    if (path.pathname === `/api/v1/sites/${siteId}`) {
      siteReads += 1;
      return Response.json({ id: siteId, name: project, published_deploy: { id: options.publishedId ?? published }, ...options.site });
    }
    if (path.pathname.endsWith(`/deploys/${published}`)) return Response.json({ id: published, site_id: siteId,
      context: 'production', state: 'ready', locked: options.unlockAfterInitial ? siteReads === 1 : options.locked ?? true });
    if (path.pathname.endsWith(`/deploys/${candidate}`)) return Response.json(deploy);
    if (path.pathname.endsWith('/deploys')) return Response.json(options.deploys ?? [deploy]);
    throw new Error('Unexpected provider endpoint');
  };
  const api = { async request(path) {
    assert.equal(path, `/git/ref/heads/${branch}`);
    branchReads += 1;
    return { ref: `refs/heads/${branch}`, object: { type: 'commit', sha: options.changedBranch && branchReads > 1 ? 'd'.repeat(40) : sha } };
  } };
  return { requests, verify: () => verifyCloudDeployment({ api, sha, branch, netlifyToken: 'test-token', siteId, fetcher }) };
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

test('blocks missing credentials, unlocked publication, or changed deployment privacy', async () => {
  await assert.rejects(verifyCloudDeployment({ sha, branch: 'main' }), /credential/);
  await assert.rejects(fixture({ locked: false }).verify(), /auto-publishing/);
  await assert.rejects(fixture({ unlockAfterInitial: true }).verify(), /auto-publishing/);
  for (const status of [200, 302, 404, 503]) await assert.rejects(fixture({ publicStatus: status }).verify(), /private/);
});

test('blocks missing or wrong exact Ready deployment and a moving branch', async () => {
  await assert.rejects(fixture({ deploy: { state: 'building' } }).verify(), /not passed/);
  await assert.rejects(fixture({ deploy: { commit_ref: 'd'.repeat(40) } }).verify(), /waiting/);
  await assert.rejects(fixture({ deploy: { deploy_ssl_url: 'https://other.example/' } }).verify(), /unpublished/);
  await assert.rejects(fixture({ site: { name: 'other-project' } }).verify(), /project/);
  await assert.rejects(fixture({ changedBranch: true }).verify(), /branch changed/);
});
