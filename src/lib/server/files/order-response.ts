import { ORDER_FILE_BUCKET, orderStorageLocation } from './order-storage';
import { fetchPrivateObject, servePrivateFile } from './private-response';

/** Call only for a file reached through an RLS-visible order_files link. */
export function serveOrderStoredFile(locals: App.Locals, row: Record<string, any>, request: Request, inline: boolean) {
  const { bucket, key } = orderStorageLocation(row);
  const size = row.size == null || row.size === '' ? undefined : Number(row.size);
  return servePrivateFile(request, {
    name: row.original_name || row.filename, mime: row.mimetype, size, inline
  }, async range => {
    if (bucket === ORDER_FILE_BUCKET) return fetchPrivateObject(locals, bucket, key, request, range);
    for (const candidate of ['order-files', ORDER_FILE_BUCKET]) {
      const response = await fetchPrivateObject(locals, candidate, key, request, range);
      if (response.status !== 404) return response;
      await response.body?.cancel();
    }
    // Historical installations could save to the local StorageService.
    const { storageService } = await import('$lib/server/storage/StorageService');
    try {
      const { buffer } = await storageService.download(key);
      if (range && (size !== buffer.length || range.end >= buffer.length)) return new Response(null, { status: 503 });
      const bytes = range ? buffer.subarray(range.start, range.end + 1) : buffer;
      return new Response(request.method === 'HEAD' ? null : new Uint8Array(bytes), {
        status: range ? 206 : 200, headers: {
          'Content-Length': String(bytes.length),
          ...(range ? { 'Content-Range': `bytes ${range.start}-${range.end}/${buffer.length}` } : {})
        }
      });
    } catch { return new Response(null, { status: 404 }); }
  });
}
