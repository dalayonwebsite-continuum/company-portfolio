import type { APIRoute, APIContext } from 'astro';
import {
  PrivacyWorkflowError, isSyntheticReference, mutatePrivacyCase, privacyMutationSchema,
  type PrivacyMode, type PrivacyMutation,
} from '../lib/privacy-records';
import { isUpdatePreview } from '../lib/update-preview';
import { getPreviewUser, isEditorProjectAdmin, previewCookie } from './cloud-preview-auth';
import { fixturePrivacyStore, hostedPrivacyStore } from './privacy-record-store';

export const prerender = false;

const headers = {
  'Cache-Control': 'private, no-store, no-transform',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

function modeFor(url: URL): PrivacyMode {
  if (isUpdatePreview) return 'isolated';
  if (import.meta.env.DEV) return 'fixture';
  return url.searchParams.get('qa') === '1' ? 'qa' : 'hosted';
}

function respond(mode: PrivacyMode, status: number, data: Record<string, unknown>) {
  return Response.json({ ...data, mode }, { status, headers });
}

async function requireAdministrator({ cookies }: APIContext) {
  if (import.meta.env.DEV) return 'local-fixture';
  const token = cookies.get(previewCookie)?.value;
  const user = token ? await getPreviewUser('Bearer ' + token) : undefined;
  if (!user) throw new PrivacyWorkflowError(401, 'Sign in to TinaCMS again.');
  if (!isEditorProjectAdmin(user)) {
    throw new PrivacyWorkflowError(403, 'Only the project owner and administrators can access this register.');
  }
  return user.id;
}

function failure(mode: PrivacyMode, error: unknown) {
  if (error instanceof PrivacyWorkflowError) return respond(mode, error.status, { message: error.message });
  // Do not log or echo private references, task evidence, or stored record contents.
  return respond(mode, 503, { message: 'The private register is unavailable. Try again or contact the administrator.' });
}

function storeFor(mode: PrivacyMode) {
  return mode === 'fixture' ? fixturePrivacyStore() : hostedPrivacyStore(mode === 'qa');
}

const MAX_BODY = 24_000;

async function readMutation(request: Request) {
  if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    throw new PrivacyWorkflowError(400, 'Send a JSON register action.');
  }
  if (Number(request.headers.get('content-length')) > MAX_BODY) {
    throw new PrivacyWorkflowError(413, 'The record action is too large.');
  }
  const reader = request.body?.getReader();
  if (!reader) throw new PrivacyWorkflowError(400, 'The record action is missing.');
  const decoder = new TextDecoder();
  let body = '';
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY) {
        await reader.cancel();
        throw new PrivacyWorkflowError(413, 'The record action is too large.');
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  let input: unknown;
  try {
    input = JSON.parse(body);
  } catch {
    throw new PrivacyWorkflowError(400, 'Invalid JSON register action.');
  }
  const parsed = privacyMutationSchema.safeParse(input);
  if (!parsed.success) throw new PrivacyWorkflowError(400, 'Check the record fields, lengths, dates, and system tasks.');
  return parsed.data;
}

function validateSyntheticAction(input: PrivacyMutation) {
  if (input.action === 'create' && input.reference !== undefined && !isSyntheticReference(input.reference)) {
    throw new PrivacyWorkflowError(400, 'Use a synthetic QA reference such as QA-test-001 in this mode.');
  }
  if (input.action === 'update') {
    const notes = [input.holdReason, input.decisionNote, ...input.tasks.map(({ evidence }) => evidence)];
    const emails = notes.flatMap((value) => value.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi) || []);
    if (emails.some((email) => !email.toLowerCase().endsWith('.invalid'))) {
      throw new PrivacyWorkflowError(400, 'Use synthetic example.invalid email addresses only in QA evidence.');
    }
  }
}

export const GET: APIRoute = async (context) => {
  const mode = modeFor(context.url);
  try {
    if (context.request.headers.get('sec-fetch-site') === 'cross-site') {
      throw new PrivacyWorkflowError(403, 'Open Privacy and retention from TinaCMS.');
    }
    await requireAdministrator(context);
    if (mode === 'isolated') {
      return respond(mode, 200, { records: [], notice: 'System Updates staging is isolated from privacy records.' });
    }
    const data = await storeFor(mode).list();
    return respond(mode, 200, data);
  } catch (error) {
    return failure(mode, error);
  }
};

export const POST: APIRoute = async (context) => {
  const { request, url } = context;
  const mode = modeFor(url);
  try {
    if (request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') {
      throw new PrivacyWorkflowError(403, 'Open the Privacy and retention settings in TinaCMS.');
    }
    const actor = await requireAdministrator(context);
    if (mode === 'isolated') {
      throw new PrivacyWorkflowError(403, 'System Updates staging cannot write privacy records.');
    }
    const input = await readMutation(request);
    if (mode === 'qa' || mode === 'fixture') validateSyntheticAction(input);
    if (mode === 'hosted' && input.action === 'create' && input.reference !== undefined && /^QA-/i.test(input.reference)) {
      throw new PrivacyWorkflowError(400, 'Use the synthetic test mode for QA references.');
    }
    const record = await mutatePrivacyCase(storeFor(mode), input, actor, new Date().toISOString());
    return respond(mode, 200, { record });
  } catch (error) {
    return failure(mode, error);
  }
};
