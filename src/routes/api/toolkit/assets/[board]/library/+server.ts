/** Recovery list of private files uploaded to a shared Canvas.
 * A successful Storage write can outlive a failed/aborted tldraw snapshot
 * save; listing the files allows a manager to attach them again.
 */
import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireToolkitManager } from '$lib/server/toolkit/access';
import { isUuid } from '$lib/server/toolkit/assets';

const PAGE_SIZE = 50;
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const headers = { 'Cache-Control': 'private, no-store' };

export const GET: RequestHandler = async ({ locals, params, url }) => {
  requireToolkitManager(locals.user);
  if (!isUuid(params.board)) throw error(400, 'Invalid project ID');
  const cursor = url.searchParams.get('cursor');
  let before: { time: string; id: string } | undefined;
  if (cursor !== null) {
    const [time, id, extra] = cursor.split('|');
    if (extra !== undefined || !timestamp.test(time) || !Number.isFinite(Date.parse(time)) || !isUuid(id)) {
      throw error(400, 'Invalid file page');
    }
    before = { time, id };
  }
  const { data: canvas, error: canvasError } = await locals.supabase
    .from('canvas_documents').select('id').eq('id', params.board).maybeSingle();
  if (canvasError) throw error(503, 'Project database unavailable');
  if (!canvas) throw error(404, 'Project not found');
  let query = locals.supabase.from('toolkit_assets')
    .select('id,file_name,mime_type,bytes,created_at')
    .eq('canvas_id', params.board);
  if (before) {
    query = query.or(`created_at.lt.${before.time},and(created_at.eq.${before.time},id.lt.${before.id})`);
  }
  const { data, error: filesError } = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(PAGE_SIZE + 1);
  if (filesError) throw error(503, 'Project asset library unavailable');
  const page = (data ?? []).slice(0, PAGE_SIZE);
  const last = page.at(-1);
  const nextCursor = last && data && data.length > PAGE_SIZE ? `${last.created_at}|${last.id}` : null;
  return json({ nextCursor, files: page.map(row => ({
    id: row.id, fileName: row.file_name, mime: row.mime_type,
    bytes: row.bytes, createdAt: row.created_at,
    url: `/api/toolkit/assets/${params.board}/${row.id}`
  })) }, { headers });
};
