const text = new TextDecoder('latin1');
const endSignature = 0x06054b50, centralSignature = 0x02014b50, localSignature = 0x04034b50;
const maxExpandedBytes = 128 * 1024 * 1024;

export function isRiffCdr(bytes: Uint8Array, size = bytes.length): boolean {
  if (bytes.length < 12) return false;
  if (text.decode(bytes.subarray(0, 4)) !== 'RIFF' || !/^CDR[0-9A-Z ]$/i.test(text.decode(bytes.subarray(8, 12))))
    return false;
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
  return length >= 4 && length + 8 <= size;
}

const directoryTailSize = 22 + 65_535;

function cdrDirectory(bytes: Uint8Array, size: number) {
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

type CdrEntry = { name: string; nameLength: number; local: number; method: number; flags: number; length: number; compressed: number };

function checkDirectory(
  directory: Uint8Array, count: number, start: number, checkEntry?: (entry: CdrEntry) => boolean,
): boolean {
  const view = new DataView(directory.buffer, directory.byteOffset, directory.byteLength);
  const end = directory.length;
  let offset = 0, expanded = 0, found = false;
  const names = new Set<string>();
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || view.getUint32(offset, true) !== centralSignature) return false;
    const flags = view.getUint16(offset + 8, true), method = view.getUint16(offset + 10, true);
    const compressed = view.getUint32(offset + 20, true), length = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true), extra = view.getUint16(offset + 30, true);
    const comment = view.getUint16(offset + 32, true), local = view.getUint32(offset + 42, true);
    const next = offset + 46 + nameLength + extra + comment;
    expanded += length;
    if (!nameLength || next > end || expanded > maxExpandedBytes || flags & 1 ||
        (method !== 0 && method !== 8) || view.getUint16(offset + 34, true) || local + 30 + nameLength + compressed > start) return false;
    const name = text.decode(directory.subarray(offset + 46, offset + 46 + nameLength));
    if (name.startsWith('/') || /[\\:\u0000]/.test(name) || name.split('/').includes('..') || names.has(name)) return false;
    if (checkEntry && !checkEntry({ name, nameLength, local, method, flags, length, compressed })) return false;
    names.add(name);
    if (/^content\/(?:riffData\.cdr|root\.dat)$/i.test(name) && length >= 12) found = true;
    offset = next;
  }
  return offset === end && found;
}

/** Browser preflight reads only the ZIP directory. Local headers and the
 * bounded inflated sizes are verified again on the server before conversion. */
export async function probeCdrArchive(file: Blob): Promise<boolean> {
  const tailStart = Math.max(0, file.size - directoryTailSize);
  const tail = new Uint8Array(await file.slice(tailStart).arrayBuffer());
  const archive = cdrDirectory(tail, file.size);
  if (!archive) return false;
  const { start, end, count } = archive;
  const directory = start >= tailStart ? tail.subarray(start - tailStart, end - tailStart)
    : new Uint8Array(await file.slice(start, end).arrayBuffer());
  return checkDirectory(directory, count, start);
}

/** Check the directory and every local entry before a native decoder inflates the package. */
export function isCdrArchive(
  bytes: Uint8Array,
  verifyEntry?: (data: Uint8Array, size: number, method: number) => boolean,
): boolean {
  if (bytes.length < 22) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== localSignature) return false;
  const archive = cdrDirectory(bytes, bytes.length);
  if (!archive) return false;
  const { start, end, count } = archive;
  return checkDirectory(bytes.subarray(start, end), count, start, entry => {
    const { name, nameLength, local, method, flags, length, compressed } = entry;
    if (view.getUint32(local, true) !== localSignature || view.getUint16(local + 26, true) !== nameLength ||
        view.getUint16(local + 8, true) !== method || view.getUint16(local + 6, true) !== flags) return false;
    const nameStart = local + 30;
    const dataStart = nameStart + nameLength + view.getUint16(local + 28, true);
    if (dataStart + compressed > start || name !== text.decode(bytes.subarray(nameStart, nameStart + nameLength))) return false;
    return !verifyEntry || verifyEntry(bytes.subarray(dataStart, dataStart + compressed), length, method);
  });
}

/** Return the saved first-page PNG from an X4+ CorelDRAW package. A missing
 * or unsupported thumbnail leaves the original drawing available for conversion. */
export async function readCdrThumbnail(source: { size: number; read(start: number, end: number): Promise<Blob> },
  signal: AbortSignal): Promise<Blob | null> {
  const read = async (start: number, end: number) => {
    signal.throwIfAborted();
    return new Uint8Array(await (await source.read(start, end)).arrayBuffer());
  };
  if (source.size < 22 || source.size > 0xffffffff) return null;
  const prefix = await read(0, 4);
  if (new DataView(prefix.buffer).getUint32(0, true) !== localSignature) return null;
  const tailStart = Math.max(0, source.size - directoryTailSize);
  const tail = await read(tailStart, source.size);
  const archive = cdrDirectory(tail, source.size);
  if (!archive || archive.end - archive.start > 1024 * 1024) return null;
  const directory = archive.start >= tailStart ? tail.subarray(archive.start - tailStart, archive.end - tailStart)
    : await read(archive.start, archive.end);
  const candidates: CdrEntry[] = [];
  if (!checkDirectory(directory, archive.count, archive.start, entry => {
    if (/^previews\/(?:page1|thumbnail)\.png$/i.test(entry.name) &&
        entry.length >= 45 && entry.length <= 4 * 1024 * 1024 && entry.compressed > 0 && entry.compressed <= 4 * 1024 * 1024)
      candidates.push(entry);
    return true;
  })) return null;
  candidates.sort((a, b) => Number(/thumbnail/i.test(a.name)) - Number(/thumbnail/i.test(b.name)));
  for (const entry of candidates) {
    const { local, nameLength, flags, method, compressed, length } = entry;
    const header = await read(local, local + 30 + nameLength);
    const view = new DataView(header.buffer);
    if (view.getUint32(0, true) !== localSignature || view.getUint16(6, true) !== flags ||
        view.getUint16(8, true) !== method || view.getUint16(26, true) !== nameLength ||
        text.decode(header.subarray(30)) !== entry.name) continue;
    const start = local + 30 + nameLength + view.getUint16(28, true);
    if (start + compressed > archive.start) continue;
    const part = await source.read(start, start + compressed);
    let bytes: Uint8Array<ArrayBuffer>;
    if (method === 0) {
      if (part.size !== length) continue;
      bytes = new Uint8Array(await part.arrayBuffer());
    } else {
      if (typeof DecompressionStream === 'undefined') continue;
      const reader = part.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      const cancel = () => { void reader.cancel().catch(() => {}); };
      signal.addEventListener('abort', cancel, { once: true });
      bytes = new Uint8Array(length);
      let written = 0;
      try {
        for (;;) {
          signal.throwIfAborted();
          const { value, done } = await reader.read();
          if (done) break;
          if (written + value.byteLength > length) { await reader.cancel(); written = -1; break; }
          bytes.set(value, written); written += value.byteLength;
        }
      } catch { signal.throwIfAborted(); continue; }
      finally { signal.removeEventListener('abort', cancel); reader.releaseLock(); }
      if (written !== length) continue;
    }
    signal.throwIfAborted();
    if (boundedPreviewPng(bytes)) return new Blob([bytes], { type: 'image/png' });
  }
  return null;
}

function boundedPreviewPng(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 45 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a ||
      view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) return false;
  const w = view.getUint32(16), h = view.getUint32(20);
  if (!w || !h || w > 4096 || h > 4096 || w * h > 4194304) return false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset), type = view.getUint32(offset + 4);
    if (offset + 12 + length > bytes.length || type === 0x6163544c) return false; // Exclude animated PNG.
    offset += 12 + length;
    if (type === 0x49454e44) return length === 0 && offset === bytes.length;
  }
  return false;
}
