import type { APIRoute } from 'astro';
import { articleDirectories, isProjectFolderMarker, validProjectFolderName } from '../lib/editor-pages';
import { getCloudPageOptions, publishedPath } from './cloud-page-options';
import { getPreviewUser, isEditorProjectAdmin, previewCookie } from './cloud-preview-auth';

export const prerender = false;

const repository = 'dalayonwebsite-continuum/company-portfolio';
const branch = import.meta.env.NEXT_PUBLIC_TINA_BRANCH || import.meta.env.HEAD || 'main';
const projectRoot = articleDirectories.project.slice(0, -1);

type TreeEntry = { type: 'tree' | 'blob' | 'commit'; path: string; sha: string; mode: string };

class FolderError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function github<T>(token: string, path: string, body?: object): Promise<T> {
  const response = await fetch('https://api.github.com' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 401 || response.status === 403) {
    throw new FolderError('GitHub denied access. Check the hosted folder token and repository permissions.', 403);
  }
  if (!response.ok) throw new FolderError('GitHub could not read or update this folder. Try again.', 502);
  return response.json();
}

async function readTree(token: string) {
  const [owner, name] = repository.split('/');
  const head = await github<{ data?: { repository?: { ref?: { target?: { oid: string; tree: { oid: string } } } } } }>(token, '/graphql', {
    query: `query FolderBranch($owner: String!, $name: String!, $ref: String!) {
      repository(owner: $owner, name: $name) {
        ref(qualifiedName: $ref) { target { ... on Commit { oid tree { oid } } } }
      }
    }`,
    variables: { owner, name, ref: `refs/heads/${branch}` },
  });
  const commit = head.data?.repository?.ref?.target;
  if (!commit?.tree) throw new FolderError('GitHub could not read the linked project branch.', 502);
  const { tree, truncated } = await github<{ tree: TreeEntry[]; truncated: boolean }>(token, `/repos/${repository}/git/trees/${commit.tree.oid}?recursive=1`);
  if (truncated) throw new FolderError('GitHub returned an incomplete folder listing. Use the local editor for this operation.', 502);
  return { revision: commit.oid, tree };
}

async function commitFolderChanges(token: string, revision: string, message: string, fileChanges: {
  additions?: { path: string; contents: string }[];
  deletions: { path: string }[];
}) {
  const result = await github<{ data?: { createCommitOnBranch?: { commit?: { oid: string } } } }>(token, '/graphql', {
    query: `mutation FolderCommit($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }`,
    variables: { input: { branch: { repositoryNameWithOwner: repository, branchName: branch }, expectedHeadOid: revision, message: { headline: message }, fileChanges } },
  });
  if (!result.data?.createCommitOnBranch?.commit?.oid) {
    throw new FolderError('GitHub rejected the folder change. Reopen the action to review the latest files. If it persists, check branch permissions.', 409);
  }
}

async function handleFolder(token: string, body: Record<string, unknown>) {
  const { action, path, name } = body;
  if (action !== 'list' && action !== 'inspect' && action !== 'rename' && action !== 'delete') {
    throw new FolderError('Choose a folder action.', 400);
  }
  if (typeof path !== 'string' || (!(action === 'list' && path === '') && !path.split('/').every(validProjectFolderName))) {
    throw new FolderError('Choose a Case Studies folder.', 400);
  }
  const folder = path ? `${projectRoot}/${path}` : projectRoot;
  const { revision, tree } = await readTree(token);
  if (path && !tree.some((entry) => entry.path === folder && entry.type === 'tree')) {
    throw new FolderError('This folder no longer exists.', 404);
  }
  const children = tree.filter((entry) => entry.path.startsWith(folder + '/'));
  if (action === 'list') {
    const folders = children.filter(({ type }) => type === 'tree').map(({ path }) => path.slice(folder.length + 1));
    return { folders: folders.filter((name) => !name.includes('/')) };
  }

  const files = children.filter(({ type }) => type !== 'tree');
  const visible = files.filter(({ path }) => !isProjectFolderMarker(path));
  if (action === 'inspect') {
    if (body.includeUrls !== true) return { files: visible.length, revision };
    const pages = await getCloudPageOptions('project', false);
    if (!Array.isArray(pages)) throw new FolderError('Could not read the case study URLs.', 502);
    const documents = new Map(pages.map((page) => [page.path, page]));
    const urls = visible.filter(({ path }) => path.endsWith('.md')).map(({ path }) => {
      const document = documents.get(path);
      if (!document) throw new FolderError('TinaCloud is still indexing this folder. Try again once the case studies appear in the collection.', 409);
      return { path: document.publishedUrl ?? publishedPath('project', path.slice(articleDirectories.project.length)), published: Boolean(document.publishedUrl) };
    });
    return { files: visible.length, revision, urls };
  }

  if (body.revision !== revision || (action === 'delete' && body.expectedFiles !== visible.length)) {
    throw new FolderError('The repository changed after you reviewed this folder. Reopen the action to review the latest files.', 409);
  }
  if (!files.length || files.some(({ type, mode }) => type !== 'blob' || mode !== '100644')) {
    throw new FolderError('Use the local editor to manage a folder containing special files.', 409);
  }
  const deletions = files.map(({ path }) => ({ path }));
  if (action === 'delete') {
    await commitFolderChanges(token, revision, `Delete case study folder ${path}`, { deletions });
    return { deleted: true };
  }

  if (!validProjectFolderName(name)) throw new FolderError('Enter a folder name using letters, numbers, periods, dashes, or underscores.', 400);
  const next = [...path.split('/').slice(0, -1), name].join('/');
  if (next === path) throw new FolderError('Enter a different folder name.', 400);
  const destination = `${projectRoot}/${next}`;
  if (tree.some((entry) => entry.path !== folder && entry.path.toLowerCase() === destination.toLowerCase())) {
    throw new FolderError('That folder name is already in use.', 409);
  }
  const additions: { path: string; contents: string }[] = [];
  for (let start = 0; start < files.length; start += 8) {
    additions.push(...await Promise.all(files.slice(start, start + 8).map(async (file) => {
      const blob = await github<{ encoding: string; content: string }>(token, `/repos/${repository}/git/blobs/${file.sha}`);
      if (blob.encoding !== 'base64') throw new FolderError('GitHub could not read one of the folder’s files.', 502);
      return { path: destination + file.path.slice(folder.length), contents: blob.content.replace(/\s/g, '') };
    })));
  }
  await commitFolderChanges(token, revision, `Rename case study folder ${path} to ${next}`, { additions, deletions });
  return { path: next };
}

export const POST: APIRoute = async ({ request, url, cookies }) => {
  if (request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') {
    return Response.json({ error: 'Open this action from the TinaCMS editor.' }, { status: 403 });
  }
  const session = cookies.get(previewCookie)?.value;
  const user = session ? await getPreviewUser(`Bearer ${session}`) : undefined;
  if (!user) {
    return Response.json({ error: 'Sign in to the TinaCloud editor to manage folders online.' }, { status: 401 });
  }
  if (!isEditorProjectAdmin(user)) {
    return Response.json({ error: 'Online folder actions require a TinaCloud project admin or the owner configured in Netlify.' }, { status: 403 });
  }
  const editorBranch = cookies.get('x-branch')?.value;
  if (editorBranch && editorBranch !== branch && editorBranch !== encodeURIComponent(branch)) {
    return Response.json({ error: 'Switch to the deployed branch to manage folders online.' }, { status: 409 });
  }
  const token = process.env.GITHUB_FOLDER_TOKEN?.trim();
  if (!token || token === 'disabled') return Response.json({ error: 'Configure GITHUB_FOLDER_TOKEN in Netlify to manage folders online.' }, { status: 503 });
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return Response.json({ error: 'Choose a folder action.' }, { status: 415 });
  }
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return Response.json({ error: 'Choose a folder action.' }, { status: 400 });
  }
  try {
    return Response.json(await handleFolder(token, body as Record<string, unknown>));
  } catch (error) {
    if (error instanceof FolderError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: 'The folder service is unavailable. Review the current folder before retrying.' }, { status: 502 });
  }
};
