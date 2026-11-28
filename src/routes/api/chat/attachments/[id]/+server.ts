import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { fetchPrivateObject, servePrivateFile } from '$lib/server/files/private-response';

export const GET: RequestHandler = async ({ locals, params, request, url }) => {
  if (!locals.user) throw error(401, 'Unauthorized');
  // Both the row and storage request use the current user's access policies.
  const { data: row, error: lookup } = await locals.supabase.from('chat_attachments')
    .select('file_name,file_type,file_size,storage_path,storage_bucket,attachment_kind')
    .eq('id', params.id).eq('storage_bucket', 'chat-attachments').maybeSingle();
  if (lookup || !row || row.attachment_kind === 'voice' || String(row.file_type).toLowerCase().startsWith('audio/')) {
    throw error(404, 'Attachment not found');
  }
  return servePrivateFile(request, { name: row.file_name, mime: row.file_type, size: row.file_size == null ? undefined : Number(row.file_size),
    inline: !url.searchParams.has('download') }, range => fetchPrivateObject(locals, 'chat-attachments', row.storage_path, request, range));
};

export const HEAD: RequestHandler = GET;
