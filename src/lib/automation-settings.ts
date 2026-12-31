import { systemUpdateRepository } from './system-updates';

export type AutomationFrequency = 'once' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'custom';
export type AutomationSetting = { enabled: boolean; startAt: string | null; frequency: AutomationFrequency; intervalMinutes?: number };
export type AutomationControl = 'schedule' | 'toggle' | 'protected' | 'provider';
export type AutomationStatus = 'enabled' | 'paused' | 'waiting' | 'needs-review' | 'failed' | 'unavailable' | 'protected' | 'unknown';
export type AutomationOutcome = 'success' | 'failed' | 'blocked' | 'waiting' | 'skipped' | 'canceled' | 'running' | 'unknown';
export type AutomationRun = {
  id: string; featureId: string; startedAt: string; finishedAt?: string; outcome: AutomationOutcome;
  reason?: string; url?: string; durationMs?: number; count?: number; requestId?: string;
};

type AutomationDefinition = {
  id: string; name: string; category: string; purpose: string; provider: string;
  trigger: string; control: AutomationControl; source: 'github' | 'runtime' | 'provider';
  defaultSetting?: AutomationSetting; workflow?: string; managementUrl?: string;
  defaultTimes?: { hour?: number; minute: number; weekday?: number }[];
  note?: string;
};

export type AutomationFeature = Omit<AutomationDefinition, 'source' | 'defaultSetting' | 'workflow' | 'defaultTimes' | 'note'> & {
  enabled: boolean | null; setting: AutomationSetting | null; status: AutomationStatus; reason: string;
  lastRun?: string; nextRun?: string; canEdit: boolean; canRun: boolean; revision?: string | null;
  changes?: { at: string; summary: string }[]; workLabel?: string;
};

export const automationOutcomes: readonly AutomationOutcome[] = ['success', 'failed', 'blocked', 'waiting', 'skipped', 'canceled', 'running', 'unknown'];
export type AutomationDaily = { day: string; featureId: string; durationMs: number; durationCount: number; workCount?: number; workCountRuns?: number } & Record<AutomationOutcome, number>;
export type AutomationDashboard = {
  generatedAt: string; days: number; features: AutomationFeature[]; runs: AutomationRun[]; daily: AutomationDaily[];
  coverage: string; warnings: string[];
};

const github = `https://github.com/${systemUpdateRepository}`;
const netlify = 'https://app.netlify.com/projects/dalayon-website-continuum';
const daily: AutomationSetting = { enabled: true, frequency: 'daily', startAt: null };
const custom: AutomationSetting = { enabled: true, frequency: 'custom', startAt: null, intervalMinutes: 30 };
const event: AutomationSetting = { enabled: true, startAt: null, frequency: 'once' };

/** Only these stable identifiers can be managed or queried by the editor. */
export const automationDefinitions: readonly AutomationDefinition[] = [
  { id: 'dependabot', name: 'Dependency discovery', category: 'System maintenance', provider: 'GitHub Dependabot',
    purpose: 'Discover dependency and GitHub Actions updates and open proposals for review.', trigger: 'Daily at 8:00 AM PH', control: 'provider', source: 'provider',
    managementUrl: `${github}/blob/main/.github/dependabot.yml`, note: 'Schedule and grouping are managed by the reviewed repository configuration. Proposals are independent of compatibility QA.' },
  { id: 'candidate-previews', name: 'Candidate deploy previews', category: 'System maintenance', provider: 'Netlify',
    purpose: 'Prevent unreviewed dependency candidates from deploying directly with production integrations.', trigger: 'Candidate pull requests', control: 'protected', source: 'provider',
    managementUrl: `${github}/blob/main/netlify.toml`, note: 'Dependabot and system-update candidate previews are intentionally skipped. Reviewed candidates use the private cms-updates branch after GitHub QA.' },
  { id: 'security-audit', name: 'Security advisory monitor', category: 'System maintenance', provider: 'GitHub Actions',
    purpose: 'Detect vulnerable dependencies and block unverified or unsafe updates.', trigger: 'Daily at 8:15 AM PH and main changes', control: 'protected', source: 'github',
    workflow: 'security-advisory-monitor.yml', defaultTimes: [{ hour: 0, minute: 15 }], note: 'Required security verification stays active.' },
  { id: 'compatibility-qa', name: 'Compatibility and security QA', category: 'System maintenance', provider: 'GitHub Actions',
    purpose: 'Run locked dependency, website, editor, integration and security checks against the exact candidate.', trigger: 'Pull requests, main/staging changes and Monday 9:37 AM PH', control: 'protected', source: 'github',
    workflow: 'system-updates.yml', defaultTimes: [{ hour: 1, minute: 37, weekday: 1 }], note: 'Required technical update checks stay active.' },
  { id: 'typescript-monitor', name: 'TypeScript compatibility monitor', category: 'System maintenance', provider: 'GitHub Actions',
    purpose: 'Check whether a supported TypeScript migration is available.', trigger: 'Daily at 8:45 AM PH', control: 'schedule', source: 'github',
    defaultSetting: daily, workflow: 'monitor-typescript-7.yml', defaultTimes: [{ hour: 0, minute: 45 }] },
  { id: 'typescript-candidate', name: 'TypeScript migration candidate', category: 'System maintenance', provider: 'GitHub Actions',
    purpose: 'Prepare an isolated migration candidate when monitor evidence permits it.', trigger: 'Verified monitor completion', control: 'provider', source: 'github',
    workflow: 'auto-typescript-7.yml', note: 'Managed through the TypeScript monitor and separate migration approval safeguards.' },
  { id: 'technology-review', name: 'Technology stack review', category: 'System maintenance', provider: 'GitHub Actions',
    purpose: 'Review supported technology versions, provider health and eligible update candidates.', trigger: 'Daily at 9:05 AM PH and relevant repository changes', control: 'schedule', source: 'github',
    defaultSetting: daily, workflow: 'auto-review-technology.yml', defaultTimes: [{ hour: 1, minute: 5 }] },
  { id: 'tina-release-monitor', name: 'TinaCMS release monitor', category: 'System maintenance', provider: 'GitHub Actions',
    purpose: 'Watch official stable releases that may be eligible for a TinaCMS migration.', trigger: 'Daily at 10:25 AM PH', control: 'schedule', source: 'github',
    defaultSetting: daily, workflow: 'monitor-tinacms-v4.yml', defaultTimes: [{ hour: 2, minute: 25 }] },
  { id: 'cloud-updates', name: 'Owner-approved cloud updates', category: 'System maintenance', provider: 'GitHub Actions',
    purpose: 'Reconcile exact owner-approved versions after cooldown, fresh QA and private deployment verification.', trigger: 'Twice hourly, at :17 and :47', control: 'schedule', source: 'github',
    defaultSetting: custom, workflow: 'owner-cloud-updates.yml', defaultTimes: [{ minute: 17 }, { minute: 47 }],
    note: 'Schedule changes cannot authorize additional versions, bypass the release cooldown or publish the website.' },
  { id: 'cloud-completion-email', name: 'Update completion email', category: 'Notifications', provider: 'GitHub Actions / Gmail',
    purpose: 'Send a single verified completion email for a successfully applied owner-approved group.', trigger: 'Verified update completion', control: 'toggle', source: 'github',
    defaultSetting: event, managementUrl: `${github}/settings/environments`, note: 'The completion email still requires the restricted GitHub environment flag and verified Gmail credentials.' },
  { id: 'privacy-retention', name: 'Privacy and retention review', category: 'Privacy', provider: 'Netlify / Gmail',
    purpose: 'Review the retention inventory and remind the owner of records that need attention.', trigger: 'Daily at 8:00 AM PH', control: 'schedule', source: 'runtime',
    defaultSetting: daily, defaultTimes: [{ hour: 0, minute: 0 }] },
  { id: 'system-update-reminders', name: 'System update reminders', category: 'Notifications', provider: 'Netlify / Gmail',
    purpose: 'Send deduplicated review reminders when monitored system updates need attention.', trigger: 'Daily at 9:30 AM PH', control: 'schedule', source: 'runtime',
    defaultSetting: daily, defaultTimes: [{ hour: 1, minute: 30 }] },
  { id: 'gmail-sync', name: 'Gmail inquiry synchronization', category: 'Inquiries', provider: 'Netlify / Gmail',
    purpose: 'Synchronize linked Gmail conversation previews while the editor is closed.', trigger: 'Every minute on the published deployment', control: 'schedule', source: 'runtime',
    defaultSetting: { enabled: true, startAt: null, frequency: 'custom', intervalMinutes: 1 } },
  { id: 'gmail-push', name: 'Gmail push synchronization', category: 'Inquiries', provider: 'Google Cloud / Gmail',
    purpose: 'Receive mailbox changes immediately and renew the mailbox watch daily.', trigger: 'Mailbox changes and daily renewal', control: 'provider', source: 'provider',
    managementUrl: 'https://console.cloud.google.com/', note: 'Cloud Run/Pub/Sub setup and watch renewal require the provider connection, billing and a scoped Blobs credential.' },
  { id: 'inquiry-notifications', name: 'Inquiry owner alerts', category: 'Notifications', provider: 'Netlify Forms / Gmail',
    purpose: 'Send verified branded owner alerts when a contact form is submitted.', trigger: 'Verified contact submission', control: 'toggle', source: 'runtime', defaultSetting: event },
  { id: 'booking-notifications', name: 'Booking owner alerts', category: 'Notifications', provider: 'Cal.com / Gmail',
    purpose: 'Send branded owner emails for validated booking lifecycle events.', trigger: 'Verified booking webhook', control: 'toggle', source: 'runtime', defaultSetting: event },
  { id: 'newsletter-notifications', name: 'Subscriber owner alerts', category: 'Notifications', provider: 'Klaviyo / Gmail',
    purpose: 'Notify the owner when a subscriber has verified active consent and list membership.', trigger: 'Verified subscriber webhook', control: 'toggle', source: 'runtime', defaultSetting: event },
  { id: 'newsletter-forwarding', name: 'Newsletter subscription processing', category: 'Newsletter', provider: 'Netlify Forms / Klaviyo',
    purpose: 'Process website newsletter submissions through the configured consent flow.', trigger: 'Verified newsletter submission', control: 'protected', source: 'runtime',
    note: 'Subscriber consent processing remains protected to avoid dropping submitted requests.' },
  { id: 'provider-email', name: 'Native confirmations and reminders', category: 'Notifications', provider: 'Klaviyo / Cal.com',
    purpose: 'Send subscriber confirmation and provider-managed booking, invitation and reminder emails.', trigger: 'Provider events', control: 'provider', source: 'provider',
    managementUrl: 'https://www.klaviyo.com/', note: 'Native consent and booking settings are managed in their provider dashboards.' },
];

export function automationDefinition(id: unknown) {
  return automationDefinitions.find(feature => feature.id === id);
}

export function automationFeature(definition: AutomationDefinition): AutomationFeature {
  const { source, defaultSetting, workflow, defaultTimes, note, ...feature } = definition;
  return { ...feature, managementUrl: feature.managementUrl ?? (workflow ? `${github}/actions/workflows/${workflow}` : source === 'runtime' ? netlify : undefined),
    enabled: defaultSetting?.enabled ?? (feature.control === 'protected' ? true : null), setting: defaultSetting ?? null,
    status: feature.control === 'protected' ? 'protected' : 'unknown',
    reason: note ?? 'Execution evidence is not available yet.', canEdit: false, canRun: false };
}

/** Next expected occurrence of an inherited provider schedule, in UTC. */
export function nextDefaultAutomationRun(definition: AutomationDefinition, now: number) {
  if (definition.id === 'gmail-sync') return new Date(Math.floor(now / 60_000) * 60_000 + 60_000).toISOString();
  if (!definition.defaultTimes) return undefined;
  const cursor = new Date(Math.floor(now / 60_000) * 60_000 + 60_000);
  for (let i = 0; i < 8 * 24 * 60; i++, cursor.setUTCMinutes(cursor.getUTCMinutes() + 1)) {
    if (definition.defaultTimes.some(time => time.minute === cursor.getUTCMinutes() &&
      (time.hour === undefined || time.hour === cursor.getUTCHours()) && (time.weekday === undefined || time.weekday === cursor.getUTCDay()))) return cursor.toISOString();
  }
  return undefined;
}
