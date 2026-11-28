import { base } from '$app/paths';

/** Private OMS attachment routes need the session cookie. Other open-file URLs
 * are read without credentials, including remote URLs supplied in chat. */
export function previewFetchOptions(source: string, openedFile: boolean, appBase = base): { url: URL; credentials: RequestCredentials } {
  const url = new URL(source, location.href);
  const local = url.origin === location.origin;
  const path = appBase && url.pathname.startsWith(appBase + '/') ? url.pathname.slice(appBase.length) : url.pathname;
  const card = local && (/^\/api\/files\/[\w-]+(?:\/download)?$/.test(path) ||
    /^\/api\/toolkit\/assets\/[\w-]+\/[\w-]+$/.test(path));
  const attachment = openedFile && local && /^\/api\/(?:chat\/attachments|station-attachments)\/[\w-]+$/.test(path);
  if (url.username || url.password ||
      !(local && url.protocol === 'blob:' || ['http:', 'https:'].includes(url.protocol) && (card || openedFile))) {
    throw new Error('source');
  }
  return { url, credentials: card || attachment ? 'same-origin' : 'omit' };
}

function previewRequest(source: string, signal: AbortSignal, openedFile: boolean, headers?: HeadersInit) {
  const { url, credentials } = previewFetchOptions(source, openedFile);
  return fetch(url, { headers, signal, cache: 'no-store', credentials });
}

async function boundedBlob(response: Response, limit: number, signal: AbortSignal) {
  const tooLarge = Number(response.headers.get('Content-Length')) > limit;
  if (!response.ok || !response.body || tooLarge) {
    await response.body?.cancel().catch(() => {});
    throw new Error(response.ok && tooLarge ? 'limit' : 'source');
  }
  const reader = response.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > limit) { await reader.cancel(); throw new Error('limit'); }
      parts.push(part.value as Uint8Array<ArrayBuffer>);
    }
  } finally { reader.releaseLock(); }
  signal.throwIfAborted();
  return new Blob(parts);
}

export async function readPreviewBlob(source: File | string, limit: number, signal: AbortSignal, openedFile = true) {
  signal.throwIfAborted();
  if (typeof source !== 'string') {
    if (source.size > limit) throw new Error('limit');
    return source;
  }
  return boundedBlob(await previewRequest(source, signal, openedFile), limit, signal);
}

export interface PreviewSlices {
  size: number;
  read(start: number, end: number): Promise<Blob>;
}

/** Modern CDRs keep their preview in the package directory. Reading just the
 * prefix, tail and PNG avoids transferring every page of the drawing. */
export async function previewSlices(source: File | string, fallbackLimit: number, signal: AbortSignal): Promise<PreviewSlices> {
  const local = (blob: Blob): PreviewSlices => ({
    size: blob.size, async read(start, end) { signal.throwIfAborted(); return blob.slice(start, end); }
  });
  signal.throwIfAborted();
  if (typeof source !== 'string') return local(source);
  const request = (start: number, end: number) => previewRequest(source, signal, true, { Range: `bytes=${start}-${end - 1}` });
  const initial = await request(0, 4);
  if (initial.status !== 206) return local(await boundedBlob(initial, fallbackLimit, signal));
  const match = /^bytes 0-([0-3])\/(\d+)$/i.exec(initial.headers.get('Content-Range') || '');
  const size = Number(match?.[2]);
  if (!match || !Number.isSafeInteger(size) || size <= 0 || Number(match[1]) !== Math.min(3, size - 1)) {
    await initial.body?.cancel(); throw new Error('source');
  }
  const prefix = await boundedBlob(initial, Math.min(4, size), signal);
  if (prefix.size !== Math.min(4, size)) throw new Error('source');
  return {
    size,
    async read(start, end) {
      signal.throwIfAborted();
      if (start < 0 || end < start || end > size) throw new Error('source');
      if (end <= prefix.size) return prefix.slice(start, end);
      const response = await request(start, end);
      if (response.status !== 206 || response.headers.get('Content-Range')?.toLowerCase() !== `bytes ${start}-${end - 1}/${size}`) {
        await response.body?.cancel(); throw new Error('source');
      }
      const result = await boundedBlob(response, end - start, signal);
      if (result.size !== end - start) throw new Error('source');
      return result;
    }
  };
}
