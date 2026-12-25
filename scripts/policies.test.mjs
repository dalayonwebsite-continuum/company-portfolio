import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const result = await build({ entryPoints: ['src/lib/policies.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
const { getPolicyDefinition, getPolicyReviewIssues, isPolicyReady } = await import(
  `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
const legal = {
  companyName: 'QA Company', registeredAddress: 'Synthetic QA address', privacyContact: 'privacy@example.invalid',
  legalContact: 'legal@example.invalid', jurisdiction: 'Synthetic QA jurisdiction',
};
const document = { draft: false, policy: { effectiveDate: '2026-12-25', lastReviewedDate: '2026-12-24' },
  sections: [{ _template: 'text', blocks: [{ _template: 'text', text: 'Synthetic QA policy text.' }] }] };

test('both policy identifiers and fixed routes are recognized', () => {
  assert.equal(getPolicyDefinition('src/content/site-pages/privacy-policy.json').id, 'privacy-policy');
  assert.equal(getPolicyDefinition('/_cms/pages/terms?standalone').id, 'terms');
  assert.equal(getPolicyDefinition('/work/terms/'), undefined);
});
test('approval requires shared legal information, real dates, policy content and an explicit ready flag', () => {
  for (const id of ['privacy-policy', 'terms']) {
    assert.equal(isPolicyReady(document, legal, id), true);
    assert.equal(isPolicyReady({ ...document, draft: true }, legal, id), false);
    assert.equal(isPolicyReady(document, {}, id), false);
    assert.equal(isPolicyReady({ ...document, sections: [] }, legal, id), false);
    assert.equal(isPolicyReady({ ...document, policy: { ...document.policy, effectiveDate: '2026-02-30' } }, legal, id), false);
    assert.ok(getPolicyReviewIssues({ ...document, sections: [{ _template: 'text', body: 'Owner review required: confirm details' }] }, legal, id).length);
    assert.equal(isPolicyReady({ ...document, sections: [...document.sections, { _template: 'text', hidden: true, body: 'Owner review required: confirm details' }] }, legal, id), false);
    assert.ok(getPolicyReviewIssues({ ...document, sections: [{ __typename: 'SitePageSectionsText', blocks: [{ text: { type: 'root', children: [{ type: 'p', children: [{ text: 'Draft for approval.' }] }] } }] }] }, legal, id).length);
  }
  assert.equal(isPolicyReady(document, { ...legal, privacyContact: 'privacy@example.invalid?subject=test' }, 'privacy-policy'), false);
});
