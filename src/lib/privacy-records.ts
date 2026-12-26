import { z } from 'astro/zod';

export const privacyCaseKinds = ['access', 'correction', 'objection', 'withdrawal', 'erasure', 'portability', 'information', 'retention-review', 'other'] as const;
export const privacySystems = [
  { id: 'netlify-forms', label: 'Netlify Forms' },
  { id: 'gmail', label: 'Gmail' },
  { id: 'netlify-blobs', label: 'Netlify Blobs' },
  { id: 'cal-google', label: 'Cal.com / Google' },
  { id: 'klaviyo', label: 'Klaviyo' },
  { id: 'exports-backups', label: 'Exports and backups' },
] as const;
export const privacyTaskStatuses = ['pending', 'completed', 'not-applicable', 'exception'] as const;
export const privacyIdentityStatuses = ['pending', 'verified', 'not-required'] as const;
export const privacyDecisions = ['pending', 'approved', 'retain'] as const;
export type PrivacyMode = 'hosted' | 'fixture' | 'qa' | 'isolated';

function boundedText(max: number) {
  return z.string().trim().max(max).refine((text) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text));
}

const reference = boundedText(180).refine(Boolean);
const system = z.enum(privacySystems.map(({ id }) => id));
const note = boundedText(400);
const task = z.strictObject({ system, status: z.enum(privacyTaskStatuses), evidence: note });
const tasks = z.array(task).length(privacySystems.length).refine(
  (items) => new Set(items.map(({ system }) => system)).size === privacySystems.length,
).transform((items) => privacySystems.map(({ id }) => items.find(({ system }) => system === id)!));
const reviewDate = z.union([z.iso.date(), z.literal('')]).optional().transform((date) => date || undefined);
const mutableFields = {
  reviewOn: reviewDate,
  identity: z.enum(privacyIdentityStatuses),
  holdReason: note,
  decision: z.enum(privacyDecisions),
  decisionNote: note,
  tasks,
  status: z.enum(['open', 'completed']),
};
const caseFields = {
  id: z.uuid(),
  kind: z.enum(privacyCaseKinds),
  reference,
  receivedOn: z.iso.date(),
};
const event = z.strictObject({
  at: z.iso.datetime(),
  actor: boundedText(180).refine(Boolean),
  action: z.enum(['created', 'updated', 'completed']),
  changes: z.array(z.string().max(48)).max(14).optional(),
});
export const privacyCaseSchema = z.strictObject({
  ...caseFields,
  ...mutableFields,
  version: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  events: z.array(event).min(1).max(50),
});
export type PrivacyCase = z.infer<typeof privacyCaseSchema>;
const create = z.strictObject({
  action: z.literal('create'), ...caseFields, reference: reference.optional(), reviewOn: reviewDate,
}).refine((input) => input.kind !== 'retention-review' || input.reference !== undefined);
const update = z.strictObject({
  action: z.literal('update'), id: caseFields.id, version: z.number().int().positive(), ...mutableFields,
});
export const privacyMutationSchema = z.discriminatedUnion('action', [create, update]);
export type PrivacyMutation = z.infer<typeof privacyMutationSchema>;
export type PrivacyCreate = z.infer<typeof create>;
export type PrivacyUpdate = z.infer<typeof update>;

export class PrivacyWorkflowError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export function isSyntheticReference(value: string) {
  return /^QA-[a-z\d._-]{1,96}$/i.test(value);
}

function validateDates(receivedOn: string, reviewOn?: string) {
  if (reviewOn && reviewOn < receivedOn) {
    throw new PrivacyWorkflowError(400, 'The review date must be on or after the received date.');
  }
}

export function createPrivacyCase(input: PrivacyCreate & { reference: string }, actor: string, at: string): PrivacyCase {
  validateDates(input.receivedOn, input.reviewOn);
  return privacyCaseSchema.parse({
    ...caseFieldsFor(input),
    version: 1,
    reviewOn: input.reviewOn,
    identity: input.kind === 'retention-review' ? 'not-required' : 'pending',
    holdReason: '',
    decision: 'pending',
    decisionNote: '',
    tasks: privacySystems.map(({ id }) => ({ system: id, status: 'pending', evidence: '' })),
    status: 'open',
    createdAt: at,
    updatedAt: at,
    events: [{ at, actor, action: 'created' }],
  });
}

function caseFieldsFor({ id, kind, reference, receivedOn }: PrivacyCreate & { reference: string }) {
  return { id, kind, reference, receivedOn };
}

export function initialCaseMatches(record: PrivacyCase, input: PrivacyCreate) {
  const sameReference = input.reference === undefined
    ? input.kind !== 'retention-review' && /^(?:QA-)?PRIV-\d{3,}$/i.test(record.reference)
    : record.reference === input.reference;
  return record.kind === input.kind && sameReference && record.receivedOn === input.receivedOn
    && (record.version !== 1 || record.reviewOn === input.reviewOn);
}

function mutableState({ reviewOn, identity, holdReason, decision, decisionNote, tasks, status }: PrivacyCase | PrivacyUpdate) {
  return { reviewOn, identity, holdReason, decision, decisionNote, tasks, status };
}

export function matchesPrivacyUpdate(record: PrivacyCase, input: PrivacyUpdate) {
  return JSON.stringify(mutableState(record)) === JSON.stringify(mutableState(input));
}

export function applyPrivacyUpdate(previous: PrivacyCase, input: PrivacyUpdate, actor: string, at: string): PrivacyCase {
  const same = matchesPrivacyUpdate(previous, input);
  if (input.version !== previous.version) {
    if (same && input.version + 1 === previous.version) return previous;
    throw new PrivacyWorkflowError(409, 'This record changed. Reload it before saving again.');
  }
  if (same) return previous;
  if (previous.status === 'completed') throw new PrivacyWorkflowError(409, 'Completed records cannot be edited.');

  validateDates(previous.receivedOn, input.reviewOn);
  if (previous.kind !== 'retention-review' && input.identity === 'not-required') {
    throw new PrivacyWorkflowError(400, 'Identity verification is required for personal privacy requests.');
  }
  const identityReady = input.identity === 'verified' || (previous.kind === 'retention-review' && input.identity === 'not-required');
  if (input.decision !== 'pending' && (!identityReady || !input.decisionNote)) {
    throw new PrivacyWorkflowError(400, 'Verify identity where applicable and record a decision rationale.');
  }
  for (const item of input.tasks) {
    if (item.status !== 'pending' && !item.evidence) {
      throw new PrivacyWorkflowError(400, 'Each resolved system task must have an evidence or exception reference.');
    }
    const before = previous.tasks.find(({ system }) => system === item.system)!;
    if (item.status === 'completed' && before.status !== 'completed'
      && (!identityReady || input.decision === 'pending' || input.holdReason)) {
      throw new PrivacyWorkflowError(400, 'Verify identity, record an approved decision, and clear any legal hold before recording completed system actions.');
    }
  }
  if (input.status === 'completed') {
    if (input.holdReason) throw new PrivacyWorkflowError(400, 'Clear the legal hold before completing this record.');
    if (!identityReady || input.decision === 'pending' || !input.decisionNote) {
      throw new PrivacyWorkflowError(400, 'Verify identity where applicable and record a reviewed decision before completing.');
    }
    if (input.tasks.some(({ status, evidence }) => status === 'pending' || !evidence)) {
      throw new PrivacyWorkflowError(400, 'Resolve every system task and record its evidence or justified exception.');
    }
  }

  const changes = Object.entries(mutableState(input))
    .filter(([field, value]) => field !== 'tasks' && value !== previous[field as keyof PrivacyCase])
    .map(([field]) => field);
  for (const item of input.tasks) {
    const before = previous.tasks.find(({ system }) => system === item.system)!;
    if (item.status !== before.status || item.evidence !== before.evidence) changes.push('task:' + item.system);
  }
  const action = input.status === 'completed' ? 'completed' : 'updated';
  const events = [...previous.events, { at, actor, action, changes }];
  return privacyCaseSchema.parse({
    ...previous,
    ...mutableState(input),
    version: previous.version + 1,
    updatedAt: at,
    events: events.length > 50 ? [events[0], ...events.slice(-49)] : events,
  });
}

export interface PrivacyCaseStore {
  read(id: string): Promise<{ record: PrivacyCase; etag: string } | undefined>;
  reserveReference(id: string): Promise<string>;
  create(record: PrivacyCase): Promise<boolean>;
  update(record: PrivacyCase, etag: string): Promise<boolean>;
}

export async function mutatePrivacyCase(store: PrivacyCaseStore, input: PrivacyMutation, actor: string, at: string) {
  const existing = await store.read(input.id);
  if (input.action === 'create') {
    if (!existing) {
      validateDates(input.receivedOn, input.reviewOn);
      if (input.kind !== 'retention-review' && input.reference !== undefined) {
        throw new PrivacyWorkflowError(400, 'The reference for a new privacy request is assigned automatically.');
      }
      if (input.kind === 'retention-review' && input.reference && /^(?:QA-)?PRIV-\d+$/i.test(input.reference)) {
        throw new PrivacyWorkflowError(400, 'Use the provider record reference for a retention review.');
      }
      const reference = input.reference ?? await store.reserveReference(input.id);
      const record = createPrivacyCase({ ...input, reference }, actor, at);
      if (await store.create(record)) return record;
    }
    const latest = existing || await store.read(input.id);
    if (latest && initialCaseMatches(latest.record, input)) return latest.record;
    throw new PrivacyWorkflowError(409, 'This record reference already exists. Reload the register.');
  }

  if (!existing) throw new PrivacyWorkflowError(404, 'The requested privacy record could not be found.');
  const record = applyPrivacyUpdate(existing.record, input, actor, at);
  if (record === existing.record || await store.update(record, existing.etag)) return record;
  const latest = await store.read(input.id);
  if (latest && latest.record.version === record.version && matchesPrivacyUpdate(latest.record, input)) return latest.record;
  throw new PrivacyWorkflowError(409, 'This record changed. Reload it before saving again.');
}
