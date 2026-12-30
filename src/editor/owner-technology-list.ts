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
  tinacms: 'TinaCMS core',
  '@tinacms/tinacms': 'TinaCMS core',
  '@tinacms/cli': 'TinaCMS command tools',
  '@tinacms/astro': 'TinaCMS Astro integration',
  '@tinacms/auth': 'TinaCMS authentication',
  '@tinacms/mdx': 'TinaCMS content editor',
  '@tinacms/app': 'TinaCMS editor application',
  '@tinacms/graphql': 'TinaCMS GraphQL',
  '@tinacms/schema-tools': 'TinaCMS schema tools',
  '@tinacms/search': 'TinaCMS search',
  astro: 'Astro core',
  '@astrojs/check': 'Astro compatibility checker',
  '@astrojs/netlify': 'Astro Netlify integration',
  '@astrojs/node': 'Astro Node integration',
  '@astrojs/sitemap': 'Astro sitemap',
  typescript: 'TypeScript compiler',
  react: 'React',
  'react-dom': 'React page rendering',
  '@types/react': 'React type definitions',
  '@types/react-dom': 'React page rendering types',
  '@calcom/embed-snippet': 'Cal.com bookings',
  '@netlify/blobs': 'Netlify storage',
  'embla-carousel': 'Website carousel',
  'html-to-text': 'Email text conversion',
  'intl-tel-input': 'Telephone number input',
  '@types/html-to-text': 'Email conversion types',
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
    const row: OwnerTechnologyRow = { name, label: friendlyNames[name] ?? name, current, latest, state: 'unknown' };
    if (approval) {
      row.state = 'approved';
      row.approval = approval;
    } else if (current && latest) {
      const difference = compareStableVersions(latest, current);
      if (difference <= 0) {
        row.state = difference === 0 ? 'current' : 'review';
        if (difference < 0) {
          row.reviewHref = '#technology-stack-title';
          row.guidance = 'A newer version is installed. Verify the release details.';
        }
      } else if (ownerCloudBlockedVersion(name, latest)) {
        row.state = 'blocked';
        row.reviewHref = '#security-title';
        row.guidance = 'A security check stopped this version. Wait for a compatible fix.';
      } else if (name === 'typescript' && status?.typescriptMigration?.target === latest && status.typescriptMigration.state === 'waiting') {
        row.state = 'blocked';
        row.reviewHref = '#typescript-migration-title';
        row.guidance = 'The current tools do not support this version yet. Compatibility is checked again automatically.';
      } else if (current.split('.')[0] !== latest.split('.')[0]) {
        row.state = 'review';
        row.reviewHref = name === 'typescript' ? '#typescript-migration-title' : ['tinacms', '@tinacms/tinacms'].includes(name) ? '#v4-title' : '#updates-title';
        row.guidance = 'This version needs a separate compatibility review.';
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
          row.guidance = releaseKnown ? 'Open the latest private editor preview before approving this update.' : 'Release timing could not be verified. Refresh before approving.';
        }
      }
    } else {
      row.guidance = 'The current version or available release could not be verified.';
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
