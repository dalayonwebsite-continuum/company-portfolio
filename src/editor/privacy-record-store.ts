import { getStore } from '@netlify/blobs';
import { z } from 'astro/zod';
import {
  createPrivacyCase, isSyntheticReference, PrivacyWorkflowError, privacyCaseSchema,
  type PrivacyCase, type PrivacyCaseStore,
} from '../lib/privacy-records';

interface RegisterStore extends PrivacyCaseStore {
  list(signal?: AbortSignal): Promise<{ records: PrivacyCase[]; notice?: string }>;
}

function sorted(records: PrivacyCase[]) {
  return records.sort((left, right) =>
    Number(left.status === 'completed') - Number(right.status === 'completed')
    || left.receivedOn.localeCompare(right.receivedOn)
    || left.id.localeCompare(right.id));
}

function recordKey(id: string) {
  return 'case/' + id;
}

const MAX_CASES = 1000;
const REFERENCE_SEQUENCE_KEY = 'sequence/privacy-requests';
const MAX_REFERENCE_ATTEMPTS = 64;
const referenceSequenceSchema = z.strictObject({
  lastAllocated: z.number().int().nonnegative(),
  reservations: z.record(z.uuid(), z.number().int().positive()),
  legacyCaseIds: z.array(z.uuid()),
}).refine(({ lastAllocated, reservations, legacyCaseIds }) => {
  const numbers = Object.values(reservations);
  return new Set(numbers).size === numbers.length && numbers.every((number) => number <= lastAllocated)
    && new Set(legacyCaseIds).size === legacyCaseIds.length
    && legacyCaseIds.every((id) => reservations[id] === undefined);
});
type ReferenceSequence = z.infer<typeof referenceSequenceSchema>;

function referenceNumber(reference: string, qa: boolean) {
  const match = (qa ? /^QA-PRIV-(\d+)$/i : /^PRIV-(\d+)$/i).exec(reference);
  if (!match) return 0;
  const number = Number(match[1]);
  if (!Number.isSafeInteger(number)) throw new Error('Existing privacy reference number is out of range.');
  return number;
}

function formattedReference(number: number, qa: boolean) {
  return (qa ? 'QA-PRIV-' : 'PRIV-') + String(number).padStart(3, '0');
}

function nextReferenceNumber(lastAllocated: number) {
  const next = lastAllocated + 1;
  if (!Number.isSafeInteger(next)) throw new Error('Privacy reference sequence has reached its limit.');
  return next;
}

export function hostedPrivacyStore(qa: boolean): RegisterStore {
  const store = getStore({
    name: qa ? 'dalayon-privacy-register-qa' : 'dalayon-privacy-register',
    consistency: 'strong',
  });

  const read = async (id: string) => {
    const entry = await store.getWithMetadata(recordKey(id), { type: 'json' });
    if (!entry) return undefined;
    if (!entry.etag) throw new Error('Privacy record version is unavailable.');
    const record = privacyCaseSchema.parse(entry.data);
    if (record.id !== id || (qa && !isSyntheticReference(record.reference))) {
      throw new Error('Privacy record key mismatch.');
    }
    return { record, etag: entry.etag };
  };

  // Inspect every case key, independently of the bounded dashboard list. Older
  // previews may add manually numbered cases. Their immutable references only
  // need to be read once; generated cases already have durable reservations.
  async function reconcileReferenceSequence(sequence: ReferenceSequence): Promise<ReferenceSequence> {
    let highest = sequence.lastAllocated;
    const known = new Set([...sequence.legacyCaseIds, ...Object.keys(sequence.reservations)]);
    const reservedNumbers = new Set(Object.values(sequence.reservations));
    const legacyCaseIds = [...sequence.legacyCaseIds];
    for await (const page of store.list({ prefix: 'case/', paginate: true })) {
      const unknownIds = page.blobs.map(({ key }) => key.slice('case/'.length)).filter((id) => !known.has(id));
      for (let offset = 0; offset < unknownIds.length; offset += 12) {
        const entries = await Promise.all(unknownIds.slice(offset, offset + 12).map(read));
        for (const entry of entries) {
          if (!entry) throw new Error('A privacy record could not be loaded to reconcile the sequence.');
          const number = referenceNumber(entry.record.reference, qa);
          if (reservedNumbers.has(number)) {
            throw new PrivacyWorkflowError(409, 'A legacy case conflicts with an assigned privacy request reference. Contact the administrator.');
          }
          highest = Math.max(highest, number);
          known.add(entry.record.id);
          legacyCaseIds.push(entry.record.id);
        }
      }
    }
    return { ...sequence, lastAllocated: highest, legacyCaseIds };
  }

  async function reserveReference(id: string) {
    for (let attempt = 0; attempt < MAX_REFERENCE_ATTEMPTS; attempt++) {
      const entry = await store.getWithMetadata(REFERENCE_SEQUENCE_KEY, { type: 'json' });
      if (entry && !entry.etag) throw new Error('Privacy reference sequence version is unavailable.');
      const saved: ReferenceSequence = entry
        ? referenceSequenceSchema.parse(entry.data)
        : { lastAllocated: 0, reservations: {}, legacyCaseIds: [] };
      const sequence = await reconcileReferenceSequence(saved);
      const reserved = sequence.reservations[id];
      if (reserved !== undefined) return formattedReference(reserved, qa);

      // Store the reservation together with the increment. A duplicate request
      // or a retry after an interrupted case write gets the same number.
      const next = nextReferenceNumber(sequence.lastAllocated);
      const result = await store.setJSON(REFERENCE_SEQUENCE_KEY, {
        ...sequence,
        lastAllocated: next,
        reservations: { ...sequence.reservations, [id]: next },
      }, entry ? { onlyIfMatch: entry.etag! } : { onlyIfNew: true });
      if (result.modified) return formattedReference(next, qa);
    }
    throw new PrivacyWorkflowError(409, 'The reference sequence is busy. Try creating the request again.');
  }

  return {
    read,
    reserveReference,
    async create(record) {
      return (await store.setJSON(recordKey(record.id), record, { onlyIfNew: true })).modified;
    },
    async update(record, etag) {
      return (await store.setJSON(recordKey(record.id), record, { onlyIfMatch: etag })).modified;
    },
    async list(signal) {
      const ids: string[] = [];
      let truncated = false;
      signal?.throwIfAborted();
      for await (const page of store.list({ prefix: 'case/', paginate: true })) {
        signal?.throwIfAborted();
        for (const { key } of page.blobs) {
          if (ids.length === MAX_CASES) {
            truncated = true;
            break;
          }
          ids.push(key.slice('case/'.length));
        }
        if (truncated) break;
      }
      const records: PrivacyCase[] = [];
      for (let offset = 0; offset < ids.length; offset += 12) {
        signal?.throwIfAborted();
        const results = await Promise.all(ids.slice(offset, offset + 12).map(read));
        for (const entry of results) {
          if (!entry) throw new Error('A privacy record could not be loaded.');
          records.push(entry.record);
        }
      }
      signal?.throwIfAborted();
      return {
        records: sorted(records),
        ...(truncated ? { notice: 'The register reached its 1,000-record display limit. Contact the administrator for a complete review.' } : {}),
      };
    },
  };
}

function fixtureStore(data: Map<string, PrivacyCase>, sequence: ReferenceSequence): RegisterStore {
  return {
    async read(id) {
      const record = data.get(id);
      return record ? { record: structuredClone(record), etag: String(record.version) } : undefined;
    },
    async reserveReference(id) {
      let highest = sequence.lastAllocated;
      const reservedNumbers = new Set(Object.values(sequence.reservations));
      for (const record of data.values()) {
        if (sequence.reservations[record.id] !== undefined) continue;
        const number = referenceNumber(record.reference, true);
        if (reservedNumbers.has(number)) {
          throw new PrivacyWorkflowError(409, 'A legacy case conflicts with an assigned privacy request reference. Contact the administrator.');
        }
        highest = Math.max(highest, number);
      }
      const reserved = sequence.reservations[id];
      if (reserved !== undefined) return formattedReference(reserved, true);
      sequence.lastAllocated = nextReferenceNumber(highest);
      sequence.reservations[id] = sequence.lastAllocated;
      return formattedReference(sequence.lastAllocated, true);
    },
    async create(record) {
      if (!isSyntheticReference(record.reference)) throw new Error('Only synthetic fixture records may be saved locally.');
      if (data.has(record.id)) return false;
      data.set(record.id, structuredClone(record));
      return true;
    },
    async update(record, etag) {
      if (!isSyntheticReference(record.reference)) throw new Error('Only synthetic fixture records may be saved locally.');
      const current = data.get(record.id);
      if (!current || String(current.version) !== etag) return false;
      data.set(record.id, structuredClone(record));
      return true;
    },
    async list() {
      return { records: sorted(structuredClone([...data.values()])) };
    },
  };
}

type FixtureRuntime = typeof globalThis & {
  __dalayonPrivacyFixtureRecordsV1?: Map<string, PrivacyCase>;
  __dalayonPrivacyFixtureReferenceSequenceV1?: ReferenceSequence;
};

export function fixturePrivacyStore(): RegisterStore {
  if (!import.meta.env.DEV) throw new Error('Local privacy fixtures are unavailable in hosted builds.');
  const runtime = globalThis as FixtureRuntime;
  // Vite may reload this module when editor content changes. Keep synthetic
  // records scoped to this developer process until the process stops.
  if (!runtime.__dalayonPrivacyFixtureRecordsV1) {
    const example = createPrivacyCase({
      action: 'create',
      id: '00000000-0000-4000-8000-000000000001',
      kind: 'retention-review',
      reference: 'QA-inactive-inquiry-001',
      receivedOn: '2026-01-01',
      reviewOn: '2026-01-15',
    }, 'local-fixture', '2026-01-01T00:00:00.000Z');
    runtime.__dalayonPrivacyFixtureRecordsV1 = new Map([[example.id, example]]);
  }
  const data = runtime.__dalayonPrivacyFixtureRecordsV1;
  if (!runtime.__dalayonPrivacyFixtureReferenceSequenceV1) {
    const highest = [...data.values()].reduce((max, record) => Math.max(max, referenceNumber(record.reference, true)), 0);
    runtime.__dalayonPrivacyFixtureReferenceSequenceV1 = { lastAllocated: highest, reservations: {}, legacyCaseIds: [] };
  }
  return fixtureStore(data, runtime.__dalayonPrivacyFixtureReferenceSequenceV1);
}
