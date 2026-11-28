import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireToolkitManager } from '$lib/server/toolkit/access';
import { isUuid, TOOLKIT_ASSET_BUCKET } from '$lib/server/toolkit/assets';
import { fetchPrivateObject, servePrivateFile } from '$lib/server/files/private-response';

export const GET: RequestHandler = async ({ params, locals, request, fetch, url }) => {
  requireToolkitManager(locals.user);
  if (!isUuid(params.board) || !isUuid(params.asset)) throw error(400, 'Invalid file reference');
  const { data: row, error: metaError } = await locals.supabase.from('toolkit_assets')
    .select('storage_path,mime_type,file_name,bytes')
    .eq('id', params.asset).eq('canvas_id', params.board).maybeSingle();
  if (metaError) throw error(503, 'Project file unavailable');
  if (!row) throw error(404, 'Project file not found');
  return servePrivateFile(request, { name: row.file_name, mime: row.mime_type, size: row.bytes, inline: !(url ?? new URL(request.url)).searchParams.has('download') },
    range => fetchPrivateObject(locals, TOOLKIT_ASSET_BUCKET, row.storage_path, request, range, fetch));
};

export const HEAD = GET;
