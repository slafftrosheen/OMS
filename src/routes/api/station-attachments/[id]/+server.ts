import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { fetchPrivateObject, servePrivateFile } from '$lib/server/files/private-response';

export const GET: RequestHandler = async ({ locals, params, request, url }) => {
  if (!locals.user) throw error(401, 'Unauthorized');
  const { data: row, error: lookup } = await locals.supabase.from('station_attachments')
    .select('file_name,file_type,file_size,file_path,thumbnail_path').eq('id', params.id).maybeSingle();
  const thumbnail = url.searchParams.get('thumbnail') === '1';
  const path = thumbnail ? row?.thumbnail_path : row?.file_path;
  if (lookup || !row || !path) throw error(404, 'Attachment not found');
  const thumbnailType = /\.png$/i.test(path) ? 'png' : /\.webp$/i.test(path) ? 'webp' : 'jpeg';
  return servePrivateFile(request, {
    name: thumbnail ? `thumbnail.${thumbnailType}` : row.file_name, mime: thumbnail ? `image/${thumbnailType}` : row.file_type,
    size: thumbnail || row.file_size == null ? undefined : Number(row.file_size), inline: !url.searchParams.has('download')
  }, range => fetchPrivateObject(locals, 'station-attachments', path, request, range));
};

export const HEAD: RequestHandler = GET;

// DELETE /api/station-attachments/[id]
export const DELETE: RequestHandler = async ({ params, locals }) => {
  const supabase = locals.supabase;
  const session = await locals.getSession();
  if (!session) throw error(401, 'Unauthorized');

  const { id } = params as { id: string };

  try {
    const { error: dbError } = await supabase
      .from('station_attachments')
      .delete()
      .eq('id', id);

    if (dbError) {
      console.error('[Station Attachments] Delete error:', dbError);
      throw error(500, 'Failed to delete attachment');
    }

    return json({ success: true });
  } catch (err) {
    console.error('[Station Attachments] Error:', err);
    if (err && typeof err === 'object' && 'status' in err) throw err;
    throw error(500, 'Failed to delete attachment');
  }
};
