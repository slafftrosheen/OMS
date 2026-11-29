import type { Editor, TLShapeId } from '@tldraw/tldraw';
import sha256 from 'crypto-js/sha256.js';
import { cdrBytesDigest } from './cad-cdr-digest';
import { CDR_SOURCE_MIME } from '$lib/files/cdr-source-limits';
import { validRasterReference } from './cad-appearance';
import { canvasFileDestination, storeCanvasImage, type CanvasStoredImage } from './cad-asset-store';
import { readCadSettings } from './cad-settings';
import { VECTOR_CONVERSION_LIMIT } from './cad-vector-file';

export const CDR_SOURCES_KEY = 'omsCdrSources';

export interface CdrOriginal {
  name: string;
  bytes: number;
  digest: string;
  page: number;
  fileId?: string;
  url?: string;
}
interface CdrImport extends CdrOriginal {
  ids: TLShapeId[];
  artwork: string;
}
const hexDigest = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function validOriginal(value: unknown): value is CdrImport {
  const r = value as CdrImport;
  return !!r && typeof r.name === 'string' && r.name.length <= 255 &&
    Number.isSafeInteger(r.bytes) && r.bytes > 0 && r.bytes <= VECTOR_CONVERSION_LIMIT && hexDigest(r.digest) &&
    Number.isInteger(r.page) && r.page > 0 && r.page <= 5000 && hexDigest(r.artwork) &&
    Array.isArray(r.ids) && r.ids.length > 0 && r.ids.length <= 2000 && r.ids.every(id => typeof id === 'string' && id.startsWith('shape:')) &&
    (r.fileId === undefined && r.url === undefined || validRasterReference(r.url, r.fileId));
}

export function readCdrImports(editor: Editor): CdrImport[] {
  const raw = editor.getCurrentPage().meta[CDR_SOURCES_KEY];
  return Array.isArray(raw) ? (raw as unknown[]).filter(validOriginal) : [];
}

async function fileDigest(file: Blob) {
  const data = await file.arrayBuffer();
  if (globalThis.crypto?.subtle) {
    const result = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    return Array.from(result, byte => byte.toString(16).padStart(2, '0')).join('');
  }
  return cdrBytesDigest(new Uint8Array(data));
}

/** Only the imported objects and their placement affect this comparison. */
const shapes = new WeakMap<object, string>();
function shapeFingerprint(shape: NonNullable<ReturnType<Editor['getShape']>>) {
  let fingerprint = shapes.get(shape);
  if (!fingerprint) {
    fingerprint = sha256(JSON.stringify([shape.type, shape.props, shape.meta, shape.opacity, shape.x, shape.y, shape.rotation,
      shape.parentId, shape.index], (_, value) => value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value)).toString();
    shapes.set(shape, fingerprint);
  }
  return fingerprint;
}
export function cdrArtworkFingerprint(editor: Editor, ids: TLShapeId[]): string {
  const objects = ids.map(id => {
    const chain: string[] = [];
    let current = editor.getShape(id);
    const seen = new Set<string>();
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      chain.push(shapeFingerprint(current));
      if (current.parentId === editor.getCurrentPageId()) return chain;
      current = editor.getShape(current.parentId as TLShapeId);
    }
    return null;
  });
  return sha256(JSON.stringify([readCadSettings(editor)?.scale, objects])).toString();
}

export function recordCdrImport(editor: Editor, original: CdrOriginal, ids: TLShapeId[]) {
  const page = editor.getCurrentPage(), raw = page.meta[CDR_SOURCES_KEY];
  const entries = readCdrImports(editor);
  if (raw !== undefined && (!Array.isArray(raw) || entries.length !== raw.length)) throw new Error('cdr-manifest');
  editor.updatePage({ id: page.id, meta: { ...page.meta, [CDR_SOURCES_KEY]: [
    ...entries.map(entry => ({ ...entry })), { ...original, ids, artwork: cdrArtworkFingerprint(editor, ids) },
  ] } });
}

/** A review owns its receipt, so retrying after a stale/capacity failure does not upload again. */
export function prepareCdrOriginal(editor: Editor, file: File, page: number) {
  const pageId = editor.getCurrentPageId(), destination = canvasFileDestination(editor);
  const check = (signal: AbortSignal) => {
    signal.throwIfAborted();
    if (editor.getInstanceState().isReadonly) throw new Error('readonly');
    if (editor.getCurrentPageId() !== pageId || canvasFileDestination(editor) !== destination) throw new Error('stale');
  };
  let digest: string | undefined, stored: CanvasStoredImage | undefined;
  return async (attach: boolean, signal: AbortSignal): Promise<CdrOriginal> => {
    check(signal);
    digest ??= await fileDigest(file);
    check(signal);
    if (attach && !stored) {
      const existing = readCdrImports(editor).find(source => source.digest === digest && source.bytes === file.size && source.fileId && source.url);
      stored = existing ? { id: existing.fileId!, url: existing.url! } : await storeCanvasImage(editor, file, signal);
      if (!validRasterReference(stored.url, stored.id)) { stored = undefined; throw new Error('asset-upload'); }
    }
    check(signal);
    return { name: file.name.slice(0, 255), bytes: file.size, page, digest,
      ...(attach && stored ? { fileId: stored.id, url: stored.url } : {}) };
  };
}

export async function verifiedCdrOriginal(source: CdrOriginal, signal: AbortSignal, local?: File) {
  let binary: Blob;
  if (local) binary = local;
  else {
    if (!validRasterReference(source.url, source.fileId)) throw new Error('asset-fetch');
    const response = await fetch(source.url!, { signal, credentials: 'same-origin', redirect: 'error' });
    if (!response.ok || Number(response.headers.get('content-length') ?? 0) > VECTOR_CONVERSION_LIMIT) throw new Error('asset-fetch');
    const reader = response.body?.getReader();
    if (!reader) throw new Error('asset-fetch');
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let bytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > source.bytes) { await reader.cancel(); throw new Error('cdr-original-mismatch'); }
        chunks.push(new Uint8Array(value));
      }
    } finally { reader.releaseLock(); }
    binary = new Blob(chunks);
  }
  if (binary.size !== source.bytes || await fileDigest(binary) !== source.digest) throw new Error('cdr-original-mismatch');
  signal.throwIfAborted();
  return new File([binary], source.name, { type: CDR_SOURCE_MIME });
}
