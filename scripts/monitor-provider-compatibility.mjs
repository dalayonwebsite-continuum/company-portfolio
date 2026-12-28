import { appendFile } from 'node:fs/promises';
import { providerReviewSignals, readPublicProviderCompatibility } from '../src/lib/provider-compatibility.mjs';

const report = await readPublicProviderCompatibility();
const lines = [
  '## External service and API version review',
  '',
  `Checked ${report.checkedAt} (credential-free official public status).`,
  '',
  '| Service | Public service status | API contract | Lifecycle |',
  '| --- | --- | --- | --- |',
  ...report.providers.map(provider => `| [${provider.name}](${provider.url}) | ${provider.serviceState} | ${provider.apiVersion} | ${provider.lifecycle?.state ?? 'Provider review'} |`),
  '',
  'Account access and private deployment compatibility require the owner dashboard and exact preview QA.',
];
for (const item of providerReviewSignals(report)) {
  // The messages contain only fixed labels, never provider payloads or credentials.
  console.log(`::warning title=External service review::${item.label}`);
}
const summary = lines.join('\n') + '\n';
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
