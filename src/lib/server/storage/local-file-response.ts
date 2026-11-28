import { open } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileByteRange } from '../files/private-response';

/** Historical uploads used the same key normalization when writing to disk. */
export function localStoragePath(directory: string, key: string) {
  return path.join(directory, key.replace(/\.\./g, ''));
}

/** The caller has already checked the order link and both private buckets. */
export async function openLegacyLocalFile(request: Request, filename: string, rangeHeader: string | null) {
  request.signal.throwIfAborted();
  const handle = await open(filename, 'r').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  });
  if (!handle) return new Response(null, { status: 404 });
  let streaming = false;
  try {
    const stat = await handle.stat();
    request.signal.throwIfAborted();
    if (!stat.isFile()) return new Response(null, { status: 404 });
    const range = fileByteRange(rangeHeader, stat.size);
    const headers = new Headers({ 'Accept-Ranges': 'bytes' });
    if (range === false) {
      headers.set('Content-Range', `bytes */${stat.size}`);
      return new Response(null, { status: 416, headers });
    }
    const length = range ? range.end - range.start + 1 : stat.size;
    headers.set('Content-Length', String(length));
    if (range) headers.set('Content-Range', `bytes ${range.start}-${range.end}/${stat.size}`);
    const init = { status: range ? 206 : 200, headers };
    if (request.method === 'HEAD' || !length) return new Response(null, init);
    const stream = handle.createReadStream({ ...range, autoClose: true, signal: request.signal });
    const body = Readable.toWeb(stream, { strategy: { highWaterMark: 1 } }) as ReadableStream<Uint8Array>;
    streaming = true;
    return new Response(body, init);
  } finally {
    if (!streaming) await handle.close();
  }
}
