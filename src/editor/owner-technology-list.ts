import { compareStableVersions, stableVersion, systemUpdatePackages, type SystemUpdateBuild } from '../lib/system-updates';
import type { SystemUpdateStatus } from './system-updates';
import { ownerCloudBlockedVersion, validateSystemUpdateAction } from './system-update-actions';
import type { OwnerCloudUpdate } from './owner-cloud-updates';

type OwnerTechnologyRow = {
  name: string;
  label: string;
  current?: string;
  latest?: string;
  eligibleAt?: string;
  state: 'current' | 'available' | 'cooldown' | 'review' | 'blocked' | 'unknown' | 'approved';
  reviewHref?: string;
  guidance?: string;
  approval?: OwnerCloudUpdate;
};

const groups = ['TinaCMS', 'Astro', 'TypeScript', 'React', 'Fonts', 'Website and integrations'] as const;
type GroupName = typeof groups[number];

const friendlyNames: Record<string, string> = {
  tinacms: 'TinaCMS',
  '@tinacms/tinacms': 'TinaCMS',
  '@tinacms/cli': 'TinaCMS maintenance tools',
  '@tinacms/astro': 'TinaCMS website connection',
  '@tinacms/auth': 'TinaCMS sign-in',
  '@tinacms/mdx': 'TinaCMS content editing',
  '@tinacms/app': 'TinaCMS dashboard',
  '@tinacms/graphql': 'TinaCMS content data',
  '@tinacms/schema-tools': 'TinaCMS content settings',
  '@tinacms/search': 'TinaCMS search',
  astro: 'Astro',
  '@astrojs/check': 'Astro compatibility checks',
  '@astrojs/netlify': 'Astro hosting connection',
  '@astrojs/node': 'Astro server connection',
  '@astrojs/sitemap': 'Astro sitemap',
  typescript: 'TypeScript',
  react: 'React',
  'react-dom': 'React page rendering',
  '@types/react': 'React development checks',
  '@types/react-dom': 'Page rendering checks',
  '@calcom/embed-snippet': 'Cal.com bookings',
  '@netlify/blobs': 'Netlify storage',
  'embla-carousel': 'Website carousel',
  'html-to-text': 'Email text conversion',
  'intl-tel-input': 'Telephone number input',
  '@types/html-to-text': 'Email formatting checks',
  esbuild: 'Build tools',
  playwright: 'Browser testing',
  sirv: 'Preview server',
  '@fontsource-variable/dm-sans': 'DM Sans',
  '@fontsource-variable/inter': 'Inter',
  '@fontsource-variable/jetbrains-mono': 'JetBrains Mono',
  '@fontsource-variable/lora': 'Lora',
  '@fontsource-variable/manrope': 'Manrope',
  '@fontsource-variable/montserrat': 'Montserrat',
  '@fontsource-variable/playfair-display': 'Playfair Display',
  '@fontsource-variable/roboto': 'Roboto',
  '@fontsource-variable/source-serif-4': 'Source Serif 4',
  '@fontsource-variable/space-grotesk': 'Space Grotesk',
  '@fontsource-variable/work-sans': 'Work Sans',
  '@fontsource/instrument-serif': 'Instrument Serif',
  '@fontsource/poppins': 'Poppins',
};

export function ownerTechnologyName(name: string) {
  return friendlyNames[name] ?? name;
}

function groupFor(name: string): GroupName {
  if (name === 'tinacms' || name.startsWith('@tinacms/')) return 'TinaCMS';
  if (name === 'astro' || name.startsWith('@astrojs/')) return 'Astro';
  if (name === 'typescript') return 'TypeScript';
  if (['react', 'react-dom', '@types/react', '@types/react-dom'].includes(name)) return 'React';
  if (name.startsWith('@fontsource/') || name.startsWith('@fontsource-variable/')) return 'Fonts';
  return 'Website and integrations';
}

export function isActiveOwnerApproval(approval: OwnerCloudUpdate) {
  return approval.status !== 'applied' && approval.status !== 'cancelled';
}

/** Display the actual, verified main-branch version, independently of the viewed build. */
export function ownerTechnologyGroups(build: SystemUpdateBuild, status: SystemUpdateStatus | undefined, approvals: OwnerCloudUpdate[]) {
  const directPackages = status?.technologyStack?.dependencies ?? build.technologyStack?.dependencies ?? [];
  const directNames = new Set(directPackages.map(pkg => pkg.name));
  const names = new Set([...directNames, ...systemUpdatePackages.map(pkg => pkg.name), ...approvals.map(approval => approval.name)]);
  const currentMainVerified = status?.githubState === 'available' && Boolean(status.currentMain);
  const buildIsCurrent = currentMainVerified && build.commit === status?.currentMain;
  const rowsByGroup = new Map<GroupName, OwnerTechnologyRow[]>();
  for (const name of names) {
    const direct = status?.technologyStack?.dependencies.find(pkg => pkg.name === name);
    const tracked = status?.packages.find(pkg => pkg.name === name);
    const installed = buildIsCurrent ? (build.versions[name] ?? tracked?.installed ?? []) : [];
    const current = currentMainVerified ? stableVersion(status?.mainVersions?.[name]) ?? (installed.length === 1 ? stableVersion(installed[0]) : undefined) : undefined;
    const latest = stableVersion(direct?.latest ?? tracked?.latest);
    const approval = approvals.find(item => item.name === name && isActiveOwnerApproval(item));
    const row: OwnerTechnologyRow = { name, label: ownerTechnologyName(name), current, latest, state: 'unknown' };
    if (approval) {
      row.state = 'approved';
      row.approval = approval;
    } else if (current && latest) {
      const difference = compareStableVersions(latest, current);
      if (difference <= 0) {
        row.state = difference === 0 ? 'current' : 'review';
        if (difference < 0) {
          row.reviewHref = '#technology-stack-title';
          row.guidance = 'Your installed version is newer. Review before updating.';
        }
      } else if (ownerCloudBlockedVersion(name, latest)) {
        row.state = 'blocked';
        row.reviewHref = '#security-title';
        row.guidance = 'Waiting for a security fix.';
      } else if (name === 'typescript' && status?.typescriptMigration?.target === latest && status.typescriptMigration.state === 'waiting') {
        row.state = 'blocked';
        row.reviewHref = '#typescript-migration-title';
        row.guidance = 'Waiting for compatibility. We will check again automatically.';
      } else if (current.split('.')[0] !== latest.split('.')[0]) {
        row.state = 'review';
        row.reviewHref = name === 'typescript' ? '#typescript-migration-title' : ['tinacms', '@tinacms/tinacms'].includes(name) ? '#v4-title' : '#updates-title';
        row.guidance = 'A larger update needs extra testing.';
      } else {
        const timing = direct?.cooldownState ?? tracked?.cooldownState;
        const eligibleAt = direct?.eligibleAt ?? tracked?.eligibleAt;
        const releaseKnown = (timing === 'waiting' || timing === 'eligible') && eligibleAt && Number.isFinite(Date.parse(eligibleAt));
        if (releaseKnown && status && !validateSystemUpdateAction({ action: 'owner-approve-version', name, from: current, to: latest }, status)) {
          row.state = timing === 'waiting' ? 'cooldown' : 'available';
          row.eligibleAt = eligibleAt;
        } else {
          row.state = 'review';
          row.reviewHref = '#technology-stack-title';
          row.guidance = releaseKnown ? 'Open the latest editor to approve.' : 'Check again to confirm when this version is ready.';
        }
      }
    } else {
      row.guidance = 'Version check incomplete. Check for updates again.';
    }
    if (!row.approval) {
      const previous = approvals.find(item => item.name === name && (item.status === 'applied' && item.to === current || item.status === 'cancelled' && item.from === current && item.to === latest));
      if (previous?.status === 'applied') row.guidance ??= 'The approved update was applied.';
      if (previous?.status === 'cancelled') row.guidance ??= 'The previous approval was cancelled.';
    }
    const group = groupFor(name);
    if (!rowsByGroup.has(group)) rowsByGroup.set(group, []);
    rowsByGroup.get(group)!.push(row);
  }
  const rank = { approved: 0, available: 1, cooldown: 2, blocked: 3, review: 4, unknown: 5, current: 6 };
  return groups.flatMap(name => {
    const rows = rowsByGroup.get(name);
    if (!rows?.length) return [];
    rows.sort((a, b) => rank[a.state] - rank[b.state] || a.label.localeCompare(b.label));
    return [{ name, rows, pending: rows.filter(row => !['current', 'unknown'].includes(row.state)).length }];
  });
}
