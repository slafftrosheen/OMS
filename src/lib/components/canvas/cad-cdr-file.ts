import { directoryTailSize, zipDirectory, checkZipDirectory, openPreviewZip, type ZipEntry } from '../../files/zip-directory';

const text = new TextDecoder('latin1');
const localSignature = 0x04034b50;

export function isRiffCdr(bytes: Uint8Array, size = bytes.length): boolean {
  if (bytes.length < 12) return false;
  if (text.decode(bytes.subarray(0, 4)) !== 'RIFF' || !/^CDR[0-9A-Z ]$/i.test(text.decode(bytes.subarray(8, 12))))
    return false;
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
  return length >= 4 && length + 8 <= size;
}

function checkDirectory(directory: Uint8Array, count: number, start: number, check?: (entry: ZipEntry) => boolean) {
  let content = false;
  return checkZipDirectory(directory, count, start, entry => {
    if (/^content\/(?:riffData\.cdr|root\.dat)$/i.test(entry.name) && entry.length >= 12) content = true;
    return !check || check(entry);
  }) && content;
}

/** Browser preflight reads only the ZIP directory. Local headers and the
 * bounded inflated sizes are verified again on the server before conversion. */
export async function probeCdrArchive(file: Blob): Promise<boolean> {
  const tailStart = Math.max(0, file.size - directoryTailSize);
  const tail = new Uint8Array(await file.slice(tailStart).arrayBuffer());
  const archive = zipDirectory(tail, file.size);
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
  const archive = zipDirectory(bytes, bytes.length);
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

/** Return the bounded saved artwork embedded in a modern CorelDRAW package. */
export async function readCdrThumbnail(source: { size: number; read(start: number, end: number): Promise<Blob> },
  signal: AbortSignal): Promise<Blob | null> {
  let archive: Awaited<ReturnType<typeof openPreviewZip>>;
  try { archive = await openPreviewZip(source, signal); }
  catch (err) { if (err instanceof Error && ['zip-format', 'limit'].includes(err.message)) return null; throw err; }
  if (![...archive.entries.values()].some(entry => /^content\/(?:riffData\.cdr|root\.dat)$/i.test(entry.name) && entry.length >= 12)) return null;
  for (const pattern of [/^previews\/page1\.png$/i, /^previews\/thumbnail\.png$/i]) {
    for (const entry of archive.entries.values()) {
      if (!pattern.test(entry.name) || entry.length < 45) continue;
      try {
        const bytes = await archive.read(entry.name, 4 * 1024 * 1024, signal);
        if (boundedPreviewPng(bytes)) return new Blob([bytes], { type: 'image/png' });
      } catch (err) { if (!(err instanceof Error && ['zip-format', 'limit'].includes(err.message))) throw err; }
    }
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
