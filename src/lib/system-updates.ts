export const systemUpdateRepository = 'dalayonwebsite-continuum/company-portfolio';
export const systemUpdateBranch = 'cms-updates';
export const systemUpdateWorkflow = 'system-updates.yml';
export const systemUpdateBatchBranch = 'cms-update-all';
export const systemUpdateBatchWorkflow = 'update-all.yml';
export const systemUpdateBatchApprovalWorkflow = 'approve-update-all.yml';
export const systemUpdateV4MonitorWorkflow = 'monitor-tinacms-v4.yml';
export const systemUpdateV4Monitor = `https://github.com/${systemUpdateRepository}/actions/workflows/${systemUpdateV4MonitorWorkflow}`;
export const systemUpdateV4Progress = 'https://tina.io/blog/tinacms-v4-progress';
export const systemUpdatePreview = 'https://cms-updates--dalayon-website-continuum.netlify.app';
export const systemUpdateProject = 'https://app.netlify.com/projects/dalayon-website-continuum';
export const systemUpdateAdvisory = 'https://github.com/advisories/GHSA-mrhx-c7xc-m3w5';

export const systemUpdatePackages = [
  { name: 'tinacms', kind: 'Direct' },
  { name: '@tinacms/cli', kind: 'Direct' },
  { name: '@tinacms/astro', kind: 'Direct' },
  { name: '@tinacms/auth', kind: 'Direct' },
  { name: '@tinacms/mdx', kind: 'Direct' },
  { name: '@tinacms/app', kind: 'Transitive' },
  { name: '@tinacms/graphql', kind: 'Transitive' },
  { name: '@tinacms/schema-tools', kind: 'Transitive' },
  { name: '@tinacms/search', kind: 'Transitive' },
] as const;

export type SystemUpdateBuild = {
  versions: Record<string, string[]>;
  coreVersions?: Record<string, string[]>;
  zodVersions: string[];
  compiler?: { typescript: string; checkerVersion: string; checkerSpec: string; checkerPeer: string };
  branch?: string;
  commit?: string;
  context?: string;
};

export function stableVersion(value: unknown): string | undefined {
  return typeof value === 'string' && /^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(value) ? value : undefined;
}

export function compareStableVersions(a: string, b: string) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let part = 0; part < 3; part++) {
    if (left[part] !== right[part]) return left[part] - right[part];
  }
  return 0;
}

export function gitCommit(value: unknown): string | undefined {
  return typeof value === 'string' && /^[0-9a-f]{40}$/i.test(value) ? value.toLowerCase() : undefined;
}

export function systemUpdateBuildFromLock(lock: unknown, context: { branch?: string; commit?: string; context?: string } = {}): SystemUpdateBuild {
  const packages = (lock as { packages?: Record<string, { version?: string; dependencies?: Record<string, unknown>; devDependencies?: Record<string, unknown>; peerDependencies?: Record<string, unknown> }> } | null)?.packages ?? {};
  const root = packages[''];
  const typescript = stableVersion(packages['node_modules/typescript']?.version);
  const checker = packages['node_modules/@astrojs/check'];
  const checkerVersion = stableVersion(checker?.version);
  const checkerSpec = root?.devDependencies?.['@astrojs/check'];
  const checkerPeer = checker?.peerDependencies?.typescript;
  function versionsOf(name: string) {
    const versions = Object.entries(packages).flatMap(([path, data]) => {
      if (path !== `node_modules/${name}` && !path.endsWith(`/node_modules/${name}`)) return [];
      return typeof data?.version === 'string' && /^[\w.+-]{1,80}$/.test(data.version) ? [data.version] : [];
    });
    return [...new Set(versions)].sort();
  }
  return {
    versions: Object.fromEntries([
      ...systemUpdatePackages.map(({ name }) => name), '@tinacms/tinacms',
    ].map(name => [name, versionsOf(name)])),
    coreVersions: Object.fromEntries(['tinacms', '@tinacms/tinacms'].map(name => {
      const version = packages[`node_modules/${name}`]?.version;
      const declared = Object.hasOwn(root?.dependencies ?? {}, name) || Object.hasOwn(root?.devDependencies ?? {}, name);
      return [name, declared && typeof version === 'string' && /^[\w.+-]{1,80}$/.test(version) ? [version] : []];
    })),
    zodVersions: versionsOf('zod'),
    ...(typescript && checkerVersion && typeof checkerSpec === 'string' && checkerSpec.length <= 150 &&
      typeof checkerPeer === 'string' && checkerPeer.length <= 150 ? { compiler: { typescript, checkerVersion, checkerSpec, checkerPeer } } : {}),
    branch: context.branch && /^[\w./-]{1,150}$/.test(context.branch) ? context.branch : undefined,
    commit: gitCommit(context.commit),
    context: context.context && /^[\w-]{1,50}$/.test(context.context) ? context.context : undefined,
  };
}
