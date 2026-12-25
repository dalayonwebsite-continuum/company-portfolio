import { getStore } from '@netlify/blobs';
import {
  createPrivacyCase, isSyntheticReference, privacyCaseSchema,
  type PrivacyCase, type PrivacyCaseStore,
} from '../lib/privacy-records';

interface RegisterStore extends PrivacyCaseStore {
  list(): Promise<{ records: PrivacyCase[]; notice?: string }>;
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

  return {
    read,
    async create(record) {
      return (await store.setJSON(recordKey(record.id), record, { onlyIfNew: true })).modified;
    },
    async update(record, etag) {
      return (await store.setJSON(recordKey(record.id), record, { onlyIfMatch: etag })).modified;
    },
    async list() {
      const ids: string[] = [];
      let truncated = false;
      for await (const page of store.list({ prefix: 'case/', paginate: true })) {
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
        const results = await Promise.all(ids.slice(offset, offset + 12).map(read));
        for (const entry of results) {
          if (!entry) throw new Error('A privacy record could not be loaded.');
          records.push(entry.record);
        }
      }
      return {
        records: sorted(records),
        ...(truncated ? { notice: 'The register reached its 1,000-record display limit. Contact the administrator for a complete review.' } : {}),
      };
    },
  };
}

export function makeMemoryPrivacyStore(seed: PrivacyCase[] = []): RegisterStore {
  const data = new Map(seed.map((record) => [record.id, structuredClone(record)]));
  return {
    async read(id) {
      const record = data.get(id);
      return record ? { record: structuredClone(record), etag: String(record.version) } : undefined;
    },
    async create(record) {
      if (data.has(record.id)) return false;
      data.set(record.id, structuredClone(record));
      return true;
    },
    async update(record, etag) {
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

export const fixturePrivacyStore = makeMemoryPrivacyStore([
  createPrivacyCase({
    action: 'create',
    id: '00000000-0000-4000-8000-000000000001',
    kind: 'retention-review',
    reference: 'QA-inactive-inquiry-001',
    receivedOn: '2026-01-01',
    reviewOn: '2026-01-15',
  }, 'local-fixture', '2026-01-01T00:00:00.000Z'),
]);
