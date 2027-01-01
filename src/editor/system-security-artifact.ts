import { createHash } from 'node:crypto';
import { crc32, inflateRawSync } from 'node:zlib';
import { Buffer } from 'node:buffer';
import { githubSystemUpdateArtifactLocation } from './system-update-read';

export const securityArtifactName = (attempt: number) => `dalayon-security-audit-v1-${attempt}`;
export const securityArtifactFilename = 'security-audit-v1.json';
export const maximumSecurityArchiveBytes = 128 * 1024;
const maximumReportBytes = 55_000;

function signedStorageLocation(location: string) {
  try {
    const url = new URL(location);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) return undefined;
    const azure = /^productionresultssa\d{1,3}\.blob\.core\.windows\.net$/.test(url.hostname) &&
      url.pathname.startsWith('/actions-results/') && Boolean(url.searchParams.get('sig'));
    const github = ['pipelines.actions.githubusercontent.com', 'results-receiver.actions.githubusercontent.com'].includes(url.hostname) &&
      ['sig', 'signature', 'token', 'X-Amz-Signature'].some(parameter => Boolean(url.searchParams.get(parameter)));
    return azure || github ? url : undefined;
  } catch { return undefined; }
}

/** Decode one bounded expected JSON file, never extracting arbitrary paths or executing archive contents. */
export function readSecurityArtifactZip(data: Buffer, filename: typeof securityArtifactFilename | 'publication.json' = securityArtifactFilename): string | undefined {
  if (data.length < 22 || data.length > maximumSecurityArchiveBytes) return undefined;
  try {
    const end = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (end < 0 || end + 22 > data.length || end + 22 + data.readUInt16LE(end + 20) !== data.length ||
      data.readUInt16LE(end + 4) !== 0 || data.readUInt16LE(end + 6) !== 0 || data.readUInt16LE(end + 8) !== 1 || data.readUInt16LE(end + 10) !== 1) return undefined;
    const centralSize = data.readUInt32LE(end + 12);
    const central = data.readUInt32LE(end + 16);
    if (central < 30 || central + 46 > end || central + centralSize !== end || data.readUInt32LE(central) !== 0x02014b50) return undefined;
    const flags = data.readUInt16LE(central + 8);
    const method = data.readUInt16LE(central + 10);
    const crc = data.readUInt32LE(central + 16);
    const compressed = data.readUInt32LE(central + 20);
    const size = data.readUInt32LE(central + 24);
    const nameLength = data.readUInt16LE(central + 28);
    const extraLength = data.readUInt16LE(central + 30);
    const commentLength = data.readUInt16LE(central + 32);
    if ((flags & ~0x080e) !== 0 || (method !== 0 && method !== 8) || size < 1 || size > maximumReportBytes || compressed < 1 ||
      data.readUInt16LE(central + 34) !== 0 || data.readUInt32LE(central + 42) !== 0 ||
      central + 46 + nameLength + extraLength + commentLength !== end) return undefined;
    const expectedName = Buffer.from(filename);
    if (!data.subarray(central + 46, central + 46 + nameLength).equals(expectedName)) return undefined;
    if (data.readUInt32LE(0) !== 0x04034b50 || data.readUInt16LE(6) !== flags || data.readUInt16LE(8) !== method) return undefined;
    const localNameLength = data.readUInt16LE(26);
    const localExtraLength = data.readUInt16LE(28);
    const start = 30 + localNameLength + localExtraLength;
    const finish = start + compressed;
    if (start > central || finish > central || !data.subarray(30, 30 + localNameLength).equals(expectedName)) return undefined;
    const localCrc = data.readUInt32LE(14);
    const localCompressed = data.readUInt32LE(18);
    const localSize = data.readUInt32LE(22);
    if (flags & 8) {
      // Streaming ZIP writers may put sizes and CRC in a signed or unsigned
      // descriptor after the deflate stream instead of the local header.
      if ((localCrc && localCrc !== crc) || (localCompressed && localCompressed !== compressed) || (localSize && localSize !== size)) return undefined;
      const descriptor = central - finish;
      if (descriptor !== 12 && descriptor !== 16) return undefined;
      if (descriptor === 16 && data.readUInt32LE(finish) !== 0x08074b50) return undefined;
      const fields = finish + (descriptor === 16 ? 4 : 0);
      if (data.readUInt32LE(fields) !== crc || data.readUInt32LE(fields + 4) !== compressed || data.readUInt32LE(fields + 8) !== size) return undefined;
    } else if (localCrc !== crc || localCompressed !== compressed || localSize !== size || finish !== central) return undefined;
    const bytes = data.subarray(start, finish);
    const report = method === 8 ? inflateRawSync(bytes, { maxOutputLength: maximumReportBytes }) : bytes;
    if (report.length !== size || crc32(report) !== crc) return undefined;
    return new TextDecoder('utf-8', { fatal: true }).decode(report);
  } catch { return undefined; }
}

/** Fetch only a validated signed archive URL, never forwarding the GitHub credential. */
export async function downloadSecurityArtifact(id: number, digest: unknown, fetcher: typeof fetch = fetch,
  filename: typeof securityArtifactFilename | 'publication.json' = securityArtifactFilename): Promise<string | undefined> {
  const location = await githubSystemUpdateArtifactLocation(id, fetcher);
  const url = location && signedStorageLocation(location);
  if (!url || (digest != null && (typeof digest !== 'string' || !/^sha256:[a-f\d]{64}$/i.test(digest)))) return undefined;
  try {
    const response = await fetcher(url.href, { method: 'GET', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(6_000) });
    if (!response.ok || !response.body) return undefined;
    if (Number(response.headers.get('Content-Length')) > maximumSecurityArchiveBytes) {
      await response.body.cancel();
      return undefined;
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > maximumSecurityArchiveBytes) { await reader.cancel(); return undefined; }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const archive = Buffer.concat(chunks, length);
    if (typeof digest === 'string' && createHash('sha256').update(archive).digest('hex') !== digest.slice(7).toLowerCase()) return undefined;
    return readSecurityArtifactZip(archive, filename);
  } catch { return undefined; }
}
