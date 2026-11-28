/** Byte ranges for seekable private PDFs, audio and video. */
export interface ByteRange { start: number; end: number }
export function fileByteRange(value: string | null, size: number): ByteRange | null | false {
  if (!value) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if (!match || !match[1] && !match[2]) return false;
  const first = Number(match[1]), last = Number(match[2]);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return false;
  const start = match[1] ? first : Math.max(0, size - last);
  const end = match[1] && match[2] ? Math.min(last, size - 1) : size - 1;
  return start >= 0 && start < size && end >= start ? { start, end } : false;
}

const inlineTypes = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif',
  'video/mp4', 'video/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/webm']);
interface FileInfo { name: string; mime: string; size?: number | null; inline: boolean }

function downloadHeaders(file: FileInfo) {
  const name = String(file.name || 'download').toWellFormed().replace(/[\u0000-\u001f\u007f/"\\]/g, '_');
  const fallback = name.replace(/[^\x20-\x7e]/g, '_');
  const encoded = encodeURIComponent(name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  const mime = String(file.mime || '').split(';')[0].trim().toLowerCase();
  const type = /^[\w.+-]+\/[\w.+-]+$/.test(mime) ? mime : 'application/octet-stream';
  const disposition = file.inline && inlineTypes.has(type) ? 'inline' : 'attachment';
  return new Headers({
    'Content-Type': type, 'Content-Disposition': `${disposition}; filename="${fallback}"; filename*=UTF-8''${encoded}`,
    'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': "sandbox; default-src 'none'"
  });
}

function unavailable(status: number) {
  return new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

/** Called after the caller has authorized the metadata row. The short-lived
 * Storage URL stays on the server. Only the requested bytes cross from Storage. */
export async function fetchPrivateObject(locals: Pick<App.Locals, 'supabase'>, bucket: string, key: string,
  request: Request, range: string | null, fetcher: typeof fetch = fetch): Promise<Response> {
  const signed = await locals.supabase.storage.from(bucket).createSignedUrl(key, 60);
  if (signed.error || !signed.data?.signedUrl) {
    const storageError = signed.error as { statusCode?: string; status?: number } | null;
    const code = Number(storageError?.statusCode) || storageError?.status;
    return unavailable(!code || code >= 500 ? 503 : 404);
  }
  const headers = new Headers({ 'Accept-Encoding': 'identity' });
  if (range) headers.set('Range', range);
  return fetcher(signed.data.signedUrl, {
    method: request.method === 'HEAD' ? 'HEAD' : 'GET', headers, signal: request.signal, redirect: 'error', credentials: 'omit'
  });
}

function contentLength(headers: Headers) {
  const raw = headers.get('content-length');
  if (raw === null || !/^\d+$/.test(raw)) return null;
  const size = Number(raw);
  return Number.isSafeInteger(size) ? size : null;
}

/** Streaming validation for storage gateways which omit Content-Length. */
function checkedBody(body: ReadableStream<Uint8Array>, length: number) {
  let read = 0;
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      read += chunk.byteLength;
      if (read > length) throw new Error('Stored file exceeds recorded size');
      controller.enqueue(chunk);
    },
    flush() { if (read !== length) throw new Error('Stored file is incomplete'); }
  }));
}

export async function servePrivateFile(request: Request, file: FileInfo,
  open: (range: string | null) => Promise<Response>): Promise<Response> {
  const headers = downloadHeaders(file);
  const size = typeof file.size === 'number' && Number.isSafeInteger(file.size) && file.size >= 0 ? file.size : null;
  const head = request.method === 'HEAD';
  if (head && size !== null) {
    headers.set('Content-Length', String(size));
    return new Response(null, { headers });
  }
  // This response has no reusable public validator. A conditional Range must
  // receive the complete representation if its validator cannot be matched.
  const requested = head || request.headers.has('if-range') ? null : request.headers.get('range')?.trim() || null;
  // A missing DB size is common for older files. Keep suffix/open-ended ranges
  // intact until the backing store supplies the actual representation length.
  const range = fileByteRange(requested, size ?? Number.MAX_SAFE_INTEGER);
  if (range === false) {
    if (size !== null) headers.set('Content-Range', `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }
  const rangeHeader = range && size !== null ? `bytes=${range.start}-${range.end}` : requested;
  let upstream: Response;
  try { upstream = await open(rangeHeader); } catch (err) {
    if (request.signal.aborted) throw err;
    return unavailable(503);
  }
  const reject = (status: number) => {
    void upstream.body?.cancel().catch(() => {});
    return unavailable(status);
  };
  if (upstream.status === 416 && requested && size === null) {
    const match = /^bytes \*\/(\d+)$/i.exec(upstream.headers.get('content-range') || '');
    const actual = Number(match?.[1]);
    if (!Number.isSafeInteger(actual) || fileByteRange(requested, actual) !== false) return reject(503);
    void upstream.body?.cancel().catch(() => {});
    headers.set('Content-Range', `bytes */${actual}`);
    return new Response(null, { status: 416, headers });
  }
  if (![200, 206].includes(upstream.status)) return reject([400, 401, 403, 404, 410].includes(upstream.status) ? 404 : 503);
  const partial = upstream.status === 206;
  const upstreamLength = contentLength(upstream.headers);
  let expected = size;
  if (partial) {
    const match = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(upstream.headers.get('content-range') || '');
    const actual = Number(match?.[3]);
    if (!match || !Number.isSafeInteger(actual) || size !== null && actual !== size) return reject(503);
    const interval = fileByteRange(requested, actual);
    if (!interval || interval.start !== Number(match[1]) || interval.end !== Number(match[2])) return reject(503);
    expected = interval.end - interval.start + 1;
    headers.set('Content-Range', `bytes ${interval.start}-${interval.end}/${actual}`);
  } else if (requested || size === null && upstream.headers.get('accept-ranges')?.toLowerCase() !== 'bytes') {
    headers.set('Accept-Ranges', 'none');
  }
  if (expected !== null && upstreamLength !== null && upstreamLength !== expected) return reject(503);
  const length = expected ?? upstreamLength;
  if (length !== null) headers.set('Content-Length', String(length));
  if (head) { void upstream.body?.cancel().catch(() => {}); return new Response(null, { headers }); }
  if (!upstream.body && length !== 0) return reject(503);
  const body = upstream.body && expected !== null && upstreamLength === null ? checkedBody(upstream.body, expected) : upstream.body;
  return new Response(body, { status: partial ? 206 : 200, headers });
}
