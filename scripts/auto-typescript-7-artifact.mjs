import { createHash } from 'node:crypto';
import { crc32, inflateRawSync } from 'node:zlib';

const archiveLimit = 32 * 1024;
const reportLimit = 8192;

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

export function decodePublicationArchive(data) {
  // Accept one short JSON file in a regular, unencrypted ZIP only. Never extract
  // arbitrary paths or execute archive contents.
  requireCondition(Buffer.isBuffer(data) && data.length >= 22 && data.length <= archiveLimit, 'Invalid publication archive size.');
  const end = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  requireCondition(end >= 0 && end + 22 <= data.length && end + 22 + data.readUInt16LE(end + 20) === data.length &&
    data.readUInt16LE(end + 4) === 0 && data.readUInt16LE(end + 6) === 0 && data.readUInt16LE(end + 8) === 1 &&
    data.readUInt16LE(end + 10) === 1, 'Invalid publication archive directory.');
  const centralSize = data.readUInt32LE(end + 12);
  const central = data.readUInt32LE(end + 16);
  requireCondition(central >= 30 && central + 46 <= end && central + centralSize === end && data.readUInt32LE(central) === 0x02014b50,
    'Invalid publication archive directory entry.');
  const flags = data.readUInt16LE(central + 8);
  const method = data.readUInt16LE(central + 10);
  const crc = data.readUInt32LE(central + 16);
  const compressed = data.readUInt32LE(central + 20);
  const size = data.readUInt32LE(central + 24);
  const nameLength = data.readUInt16LE(central + 28);
  const extraLength = data.readUInt16LE(central + 30);
  const commentLength = data.readUInt16LE(central + 32);
  const name = Buffer.from('publication.json');
  requireCondition((flags & ~0x080e) === 0 && [0, 8].includes(method) && size > 0 && size <= reportLimit && compressed > 0 &&
    data.readUInt16LE(central + 34) === 0 && data.readUInt32LE(central + 42) === 0 &&
    central + 46 + nameLength + extraLength + commentLength === end &&
    data.subarray(central + 46, central + 46 + nameLength).equals(name), 'Unexpected publication archive entry.');
  requireCondition(data.readUInt32LE(0) === 0x04034b50 && data.readUInt16LE(6) === flags && data.readUInt16LE(8) === method,
    'Invalid publication archive local header.');
  const localNameLength = data.readUInt16LE(26);
  const start = 30 + localNameLength + data.readUInt16LE(28);
  const finish = start + compressed;
  requireCondition(start <= central && finish <= central && data.subarray(30, 30 + localNameLength).equals(name), 'Invalid publication archive file.');
  const localCrc = data.readUInt32LE(14);
  const localCompressed = data.readUInt32LE(18);
  const localSize = data.readUInt32LE(22);
  if (flags & 8) {
    const descriptor = central - finish;
    const fields = finish + (descriptor === 16 ? 4 : 0);
    requireCondition((!localCrc || localCrc === crc) && (!localCompressed || localCompressed === compressed) && (!localSize || localSize === size) &&
      [12, 16].includes(descriptor) && (descriptor !== 16 || data.readUInt32LE(finish) === 0x08074b50) &&
      data.readUInt32LE(fields) === crc && data.readUInt32LE(fields + 4) === compressed && data.readUInt32LE(fields + 8) === size,
      'Invalid publication archive data descriptor.');
  } else {
    requireCondition(localCrc === crc && localCompressed === compressed && localSize === size && finish === central, 'Invalid publication archive sizes.');
  }
  const compressedBytes = data.subarray(start, finish);
  const report = method === 8 ? inflateRawSync(compressedBytes, { maxOutputLength: reportLimit }) : compressedBytes;
  requireCondition(report.length === size && crc32(report) === crc, 'Invalid publication archive contents.');
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(report));
}

export async function readPublicationArtifact(api, runId, runAttempt, mainSha, fetcher = fetch) {
  const name = `typescript7-publication-${runId}-${runAttempt}`;
  const path = `/actions/runs/${runId}/artifacts?name=${name}&per_page=100`;
  const result = await api.request(path);
  const artifacts = result?.artifacts;
  requireCondition(result?.total_count === 1 && artifacts?.length === 1, 'The exact automatic publication receipt artifact is unavailable. Use the manual owner-reviewed migration route or wait for a fresh main/evidence revision.');
  const artifact = artifacts[0];
  const archivePath = `/actions/artifacts/${artifact.id}/zip`;
  requireCondition(artifact.name === name && artifact.expired === false && Number.isSafeInteger(artifact.id) && artifact.id > 0 &&
    Number.isSafeInteger(artifact.size_in_bytes) && artifact.size_in_bytes > 0 && artifact.size_in_bytes <= archiveLimit &&
    /^sha256:[a-f0-9]{64}$/.test(artifact.digest ?? '') && artifact.workflow_run?.id === runId &&
    artifact.workflow_run.head_sha === mainSha && artifact.workflow_run.head_branch === 'main' &&
    artifact.archive_download_url === `https://api.github.com/repos/dalayonwebsite-continuum/company-portfolio${archivePath}`,
    'The exact automatic publication receipt artifact could not be verified.');
  const location = await api.request(archivePath, { redirectLocation: true });
  const url = new URL(location);
  const allowedStorage = /^productionresultssa\d{1,3}\.blob\.core\.windows\.net$/.test(url.hostname) &&
    url.pathname.startsWith('/actions-results/') && Boolean(url.searchParams.get('sig'));
  const githubStorage = ['pipelines.actions.githubusercontent.com', 'results-receiver.actions.githubusercontent.com'].includes(url.hostname) &&
    ['sig', 'signature', 'token', 'X-Amz-Signature'].some(parameter => Boolean(url.searchParams.get(parameter)));
  requireCondition(url.protocol === 'https:' && !url.port && !url.username && !url.password && !url.hash && (allowedStorage || githubStorage),
    'Unapproved publication artifact storage origin.');
  const response = await fetcher(url.href, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(15000) });
  requireCondition(response.ok && response.body && Number(response.headers.get('Content-Length')) <= archiveLimit, 'Could not read the publication archive.');
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > archiveLimit) {
        await reader.cancel();
        throw new Error('Publication receipt archive exceeds the size limit.');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const archive = Buffer.concat(chunks, length);
  requireCondition(createHash('sha256').update(archive).digest('hex') === artifact.digest.slice(7), 'The publication receipt archive digest did not match.');
  return decodePublicationArchive(archive);
}
