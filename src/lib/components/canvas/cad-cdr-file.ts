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

function checkDirectory(directory: Uint8Array, count: number, start: number, check?: (entry: ZipEntry) => boolean, opaqueBitmap = false) {
  let content = false;
  return checkZipDirectory(directory, count, start, entry => {
    if (/^content\/(?:riffData\.cdr|root\.dat)$/i.test(entry.name) && entry.length >= 12) content = true;
    return !check || check(entry);
  }, opaqueBitmap) && content;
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
  return checkDirectory(directory, count, start, undefined, true);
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
  }, !verifyEntry);
}

export const MAX_CDR_PAGE = 5000;
const invalidPreview = (error: unknown) => error instanceof Error && ['zip-format', 'limit'].includes(error.message);

/** Open the package directory once. Preview image numbers can be sparse, and
 * thumbnail.png is a document cover rather than evidence of a numbered page. */
export async function openCdrPages(source: { size: number; read(start: number, end: number, owner?: AbortSignal): Promise<Blob> },
  signal: AbortSignal) {
  let archive: Awaited<ReturnType<typeof openPreviewZip>>;
  try { archive = await openPreviewZip(source, signal); }
  catch (error) { if (invalidPreview(error)) return null; throw error; }
  const names = new Map<number, string>();
  let content = false, cover: string | undefined, metadata: string | undefined;
  for (const entry of archive.entries.values()) {
    if (/^content\/(?:riffData\.cdr|root\.dat)$/i.test(entry.name) && entry.length >= 12) content = true;
    else if (/^(?:META-INF|metadata)\/metadata\.xml$/i.test(entry.name)) metadata = entry.name;
    else if (entry.length >= 45 && Math.max(entry.length, entry.compressed) <= 4 * 1024 * 1024) {
      if (/^previews\/thumbnail\.png$/i.test(entry.name)) cover = entry.name;
      const match = /^previews\/page([1-9]\d{0,3})\.png$/i.exec(entry.name);
      if (match && Number(match[1]) <= MAX_CDR_PAGE) names.set(Number(match[1]), entry.name);
    }
  }
  if (!content) return null;
  const pages = [...names.keys()].sort((a, b) => a - b);
  let pageCount: number | null = null;
  if (metadata && typeof DOMParser !== 'undefined') {
    try {
      const bytes = await archive.read(metadata, 256 * 1024, signal);
      const xml = new TextDecoder().decode(bytes);
      if (!/<!DOCTYPE|<!ENTITY|\0/i.test(xml)) {
        const doc = new DOMParser().parseFromString(xml, 'application/xml');
        const field = doc.getElementsByTagNameNS('http://namespace.corel.com/cdr/metadata/1.0/fileinfo/', 'NumPages')[0] ??
          doc.getElementsByTagNameNS('http://namespace.corel.com/Cdr/metadata', 'NumPages')[0];
        const count = Number(field?.textContent);
        if (!doc.querySelector('parsererror') && Number.isInteger(count) && count >= (pages.at(-1) ?? 1) && count <= MAX_CDR_PAGE)
          pageCount = count;
      }
    } catch { signal.throwIfAborted(); } // Optional page count. Saved pictures can still be read.
  }
  return { pages, pageCount, async thumbnail(page: number, owner: AbortSignal) {
    signal.throwIfAborted(); owner.throwIfAborted();
    const candidates = [names.get(page), page === 1 ? cover : undefined];
    for (const name of candidates) {
      if (!name) continue;
      try {
        const bytes = await archive.read(name, 4 * 1024 * 1024, owner);
        if (boundedPreviewPng(bytes)) return { blob: new Blob([bytes], { type: 'image/png' }), cover: name === cover };
      } catch (error) { if (!invalidPreview(error)) throw error; }
    }
    return null;
  } };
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
