import path from 'node:path';
import { localStoragePath, openLegacyLocalFile } from '../storage/local-file-response';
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
    return openLegacyLocalFile(request, localStoragePath(path.resolve('storage'), key), range);
  });
}
