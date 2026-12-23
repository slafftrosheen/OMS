const text = new TextDecoder('latin1');
const endSignature = 0x06054b50, centralSignature = 0x02014b50, localSignature = 0x04034b50;
const maxExpandedBytes = 128 * 1024 * 1024;

export const directoryTailSize = 22 + 65_535;

export function zipDirectory(bytes: Uint8Array, size: number) {
  if (bytes.length < 22) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  const minimum = Math.max(0, end - 65_535);
  for (; end >= minimum; end--) {
    if (view.getUint32(end, true) === endSignature && end + 22 + view.getUint16(end + 20, true) === bytes.length)
      break;
  }
  if (end < minimum || view.getUint16(end + 4, true) || view.getUint16(end + 6, true)) return null;
  const count = view.getUint16(end + 10, true), directorySize = view.getUint32(end + 12, true);
  const start = view.getUint32(end + 16, true);
  if (!count || count > 4096 || count !== view.getUint16(end + 8, true) ||
      start + directorySize !== size - bytes.length + end) return null;
  return { start, end: start + directorySize, count };
}

export type ZipEntry = { name: string; nameLength: number; local: number; method: number; flags: number; length: number; compressed: number };

export function checkZipDirectory(
  directory: Uint8Array, count: number, start: number, checkEntry?: (entry: ZipEntry) => boolean,
  allowStoredCdrBitmap = false,
): boolean {
  const view = new DataView(directory.buffer, directory.byteOffset, directory.byteLength);
  const end = directory.length;
  let offset = 0, expanded = 0;
  const names = new Set<string>();
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || view.getUint32(offset, true) !== centralSignature) return false;
    const flags = view.getUint16(offset + 8, true), method = view.getUint16(offset + 10, true);
    const compressed = view.getUint32(offset + 20, true), length = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true), extra = view.getUint16(offset + 30, true);
    const comment = view.getUint16(offset + 32, true), local = view.getUint32(offset + 42, true);
    const next = offset + 46 + nameLength + extra + comment;
    if (!nameLength || next > end || flags & 1 ||
        (method !== 0 && method !== 8) || view.getUint16(offset + 34, true) || local + 30 + nameLength + compressed > start) return false;
    const name = text.decode(directory.subarray(offset + 46, offset + 46 + nameLength));
    // A Corel bitmap pool is opaque during attachment storage and browser
    // probing. Never grant this exception to an inflater or generic ZIP reader.
    if (allowStoredCdrBitmap && name === 'content/data/Bitmaps.dat') {
      if (length > 640 * 1024 * 1024) return false;
    } else {
      expanded += length;
      if (expanded > maxExpandedBytes) return false;
    }
    if (name.startsWith('/') || /[\\:\u0000]/.test(name) || name.split('/').includes('..') || names.has(name)) return false;
    if (checkEntry && !checkEntry({ name, nameLength, local, method, flags, length, compressed })) return false;
    names.add(name);
    offset = next;
  }
  return offset === end;
}

interface ZipSource { size: number; read(start: number, end: number, owner?: AbortSignal): Promise<Blob> }

/** Read the central directory and fetch/inflate only the requested members. */
export async function openPreviewZip(source: ZipSource, signal: AbortSignal) {
  const invalid = () => new Error('zip-format');
  let cachedTail: Uint8Array<ArrayBuffer> | undefined;
  const tailStart = Math.max(0, source.size - directoryTailSize);
  const blob = async (start: number, end: number, owner: AbortSignal) =>
    cachedTail && start >= tailStart ? new Blob([cachedTail.subarray(start - tailStart, end - tailStart)]) : source.read(start, end, owner);
  const bytes = async (start: number, end: number, owner = signal) => {
    owner.throwIfAborted();
    const data = new Uint8Array(await (await blob(start, end, owner)).arrayBuffer());
    owner.throwIfAborted();
    if (data.length !== end - start) throw invalid();
    return data;
  };
  if (source.size < 22 || source.size > 0xffffffff) throw invalid();
  const prefix = await bytes(0, 4);
  if (new DataView(prefix.buffer).getUint32(0, true) !== localSignature) throw invalid();
  const tail = await bytes(tailStart, source.size);
  cachedTail = tail;
  const index = zipDirectory(tail, source.size);
  if (!index) throw invalid();
  const boundary = index.start;
  if (index.end - index.start > 1024 * 1024) throw new Error('limit');
  const directory = index.start >= tailStart ? tail.subarray(index.start - tailStart, index.end - tailStart) : await bytes(index.start, index.end);
  const entries = new Map<string, ZipEntry>();
  if (!checkZipDirectory(directory, index.count, index.start, entry => { entries.set(entry.name, entry); return true; })) throw invalid();

  async function read(name: string, limit: number, owner: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    owner.throwIfAborted();
    const entry = entries.get(name);
    if (!entry) throw invalid();
    const { local, nameLength, flags, method, length, compressed } = entry;
    if (Math.max(length, compressed) > limit) throw new Error('limit');
    // Most Office members have no local extra field. In that case the header,
    // name and compressed bytes fit in one range request.
    const headerSize = 30 + nameLength;
    const firstEnd = local + headerSize + compressed;
    const first = await blob(local, firstEnd, owner);
    if (first.size !== firstEnd - local) throw invalid();
    const header = new Uint8Array(await first.slice(0, headerSize).arrayBuffer());
    owner.throwIfAborted();
    const view = new DataView(header.buffer);
    if (view.getUint32(0, true) !== localSignature || view.getUint16(6, true) !== flags ||
        view.getUint16(8, true) !== method || view.getUint16(26, true) !== nameLength ||
        text.decode(header.subarray(30)) !== name) throw invalid();
    const start = local + header.length + view.getUint16(28, true);
    if (start + compressed > boundary || (!method && compressed !== length)) throw invalid();
    owner.throwIfAborted();
    let part = first.slice(start - local);
    if (part.size < compressed) {
      const remainder = await blob(Math.max(start, firstEnd), start + compressed, owner);
      part = new Blob([part, remainder]);
    }
    if (part.size !== compressed) throw invalid();
    if (!method) {
      const output = new Uint8Array(await part.arrayBuffer());
      owner.throwIfAborted();
      return output;
    }
    if (typeof DecompressionStream === 'undefined') throw invalid();
    const reader = part.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const output = new Uint8Array(length);
    const cancel = () => { void reader.cancel().catch(() => {}); };
    owner.addEventListener('abort', cancel, { once: true });
    try {
      let written = 0;
      for (;;) {
        owner.throwIfAborted();
        const { value, done } = await reader.read();
        if (done) break;
        if (written + value.byteLength > length) { await reader.cancel(); throw invalid(); }
        output.set(value, written); written += value.byteLength;
      }
      owner.throwIfAborted();
      if (written !== length) throw invalid();
      return output;
    } catch { owner.throwIfAborted(); throw invalid(); }
    finally { owner.removeEventListener('abort', cancel); reader.releaseLock(); }
  }
  return { entries, read };
}

