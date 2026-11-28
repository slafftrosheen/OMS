import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { serveOrderStoredFile } from '$lib/server/files/order-response';

export const GET: RequestHandler = async ({ params, locals, url, request }) => {
  const user = locals.user;
  if (!user) throw error(401, 'Unauthorized');

  const inline = url.searchParams.get('inline') === 'true';
  const { data: links, error: linkError } = await locals.supabase
    .from('order_files')
    .select('draft_order_id, files!inner(*)')
    .eq('file_id', params.fileId);
  if (linkError || !links?.length) throw error(404, 'File not found');

  // Selecting the order_files link is subject to role-aware order access RLS.
  const link = links[0] as any;
  const file = Array.isArray(link.files) ? link.files[0] : link.files;
  if (!file) throw error(404, 'File not found');

  return serveOrderStoredFile(locals, file, request, inline);
};

export const HEAD = GET;
