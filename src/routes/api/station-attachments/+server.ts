import { cadAttachment } from '$lib/server/files/cad-attachment';
/**
 * Station Attachments API
 * Handles photo/document uploads for station logs
 */

import { base } from '$app/paths';
import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
// Query using the request-scoped, RLS-aware Supabase client.
import { v4 as uuidv4 } from 'uuid';
import { matchesOrderFileSignature } from '$lib/server/files/order-storage';

const stationTypes = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' };
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const THUMBNAIL_WIDTH = 400;
const attachmentURL = (id: string) => `${base}/api/station-attachments/${encodeURIComponent(id)}`;

// GET /api/station-attachments - List attachments
export const GET: RequestHandler = async ({ url, locals }) => {
  const supabase = locals.supabase;
  const user = locals.user;
  if (!user) throw error(401, 'Unauthorized');

  const orderId = url.searchParams.get('orderId');
  const station = url.searchParams.get('station');
  const type = url.searchParams.get('type');
  const page = Number(url.searchParams.get('page') || 1);
  const limit = Number(url.searchParams.get('limit') || 20);
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
      !Number.isSafeInteger(page * limit)) throw error(400, 'Invalid attachment page');
  const offset = (page - 1) * limit;

  let query = supabase
    .from('station_attachments')
    .select(`
      *,
      order:draft_orders(id, title, po_number)
    `, { count: 'exact' })
    .order('uploaded_at', { ascending: false })
    .order('id', { ascending: false })
    .range(offset, offset + limit - 1);

  if (orderId) query = query.eq('order_id', orderId);
  if (station) query = query.eq('station', station);
  if (type) query = query.eq('attachment_type', type);

  const { data, error: dbError, count } = await query;

  if (dbError) {
    console.error('[Attachments API] List error:', dbError);
    throw error(500, 'Failed to fetch attachments');
  }

  const rows = (data ?? []) as unknown as Array<{ id: string; uploaded_by: string; thumbnail_path?: string | null }>;
  const uploaderIds = [...new Set(rows.map(row => row.uploaded_by).filter(Boolean))];
  // The public PostgREST schema does not expose auth.users as an embedded relation.
  const { data: profiles } = uploaderIds.length ? await supabase.from('profiles')
    .select('id,display_name,username').in('id', uploaderIds) : { data: [] };
  const uploaders = new Map((profiles ?? []).map(profile => [profile.id, profile]));
  return json({
    data: rows.map(row => ({
      ...row, uploaded_by_user: uploaders.get(row.uploaded_by) ?? null, url: attachmentURL(row.id),
      thumbnailUrl: row.thumbnail_path ? attachmentURL(row.id) + '?thumbnail=1' : null
    })),
    pagination: {
      page,
      limit,
      total: count || 0,
      pages: Math.ceil((count || 0) / limit)
    }
  }, { headers: { 'Cache-Control': 'private, no-store' } });
};

// POST /api/station-attachments - Upload attachment
export const POST: RequestHandler = async ({ request, locals }) => {
  const supabase = locals.supabase;
  const user = locals.user;
  if (!user) throw error(401, 'Unauthorized');

  if (Number(request.headers.get('content-length')) > MAX_FILE_SIZE + 65_536) throw error(413, 'File exceeds 10 MB');
  const formData = await request.formData();
  const file = formData.get('file');
  const orderId = formData.get('orderId') as string;
  const station = formData.get('station') as string;
  const attachmentType = formData.get('type') as string || 'photo';
  const caption = formData.get('caption') as string || '';
  const notes = formData.get('notes') as string || '';
  const stationLogId = formData.get('stationLogId') as string || null;
  const tags = formData.get('tags') as string || '';

  // Validate required fields
  if (!(file instanceof File) || !orderId || !station) {
    throw error(400, 'Missing required fields: file, orderId, station');
  }

  if (!file.size) throw error(400, 'Choose a non-empty file');
  if (file.size > MAX_FILE_SIZE) {
    throw error(400, `File too large. Maximum size: ${MAX_FILE_SIZE / 1024 / 1024}MB`);
  }
  // Image and PDF signatures fit in 12 bytes. A PDF can pass
  // straight from the multipart file to Storage without a full Buffer copy.
  const signature = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const original = Object.entries(stationTypes).find(([ext]) => matchesOrderFileSignature(ext, signature));
  const declared = file.type.toLowerCase().split(';')[0].trim();
  const drawing = /\.(dxf|dfx|eps|cdr)$/i.test(file.name);
  const cad = drawing ? cadAttachment(file, new Uint8Array(await file.arrayBuffer())) : null;
  const recognized = cad ? [cad.extension, cad.mime] : drawing ? undefined : original;
  if (!recognized || (!cad && declared && declared !== 'application/octet-stream' && declared !== recognized[1])) {
    throw error(400, 'Invalid file type. Allowed: JPEG, PNG, WebP, PDF, DXF, EPS, CDR');
  }
  const [fileExtension, mime] = recognized;

  try {
    const fileId = uuidv4();
    const fileName = `${fileId}.${fileExtension}`;
    const filePath = `${user.id}/${orderId}/${fileName}`;
    
    let width: number | null = null;
    let height: number | null = null;
    let thumbnailPath: string | null = null;

    // Process images
    if (mime.startsWith('image/')) {
      // Lazy-load sharp at runtime (dynamic import) so the native module is
      // resolved by Node, not bundled by adapter-node — avoids the
      // "Could not dynamically require sharp-linux-arm64.node" build error.
      const sharp = (await import('sharp')).default;
      const image = sharp(Buffer.from(await file.arrayBuffer()));
      const metadata = await image.metadata();
      const swapAxes = (metadata.orientation ?? 1) >= 5;
      width = (swapAxes ? metadata.height : metadata.width) || null;
      height = (swapAxes ? metadata.width : metadata.height) || null;

      // Create thumbnail
      const thumbnailBuffer = await image.rotate()
        .resize(THUMBNAIL_WIDTH, THUMBNAIL_WIDTH, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80 })
        .toBuffer();

      thumbnailPath = `${user.id}/${orderId}/thumb_${fileId}.jpg`;

      // Upload thumbnail
      const { error: thumbError } = await supabase.storage
        .from('station-attachments')
        .upload(thumbnailPath, thumbnailBuffer, {
          contentType: 'image/jpeg',
          upsert: false
        });

      if (thumbError) {
        thumbnailPath = null;
        console.error('[Attachments API] Thumbnail upload error:', thumbError);
      }
    }

    // Upload original file
    const { error: uploadError } = await supabase.storage
      .from('station-attachments')
      .upload(filePath, file.type === mime ? file : file.slice(0, file.size, mime), {
        contentType: mime,
        upsert: false
      });

    if (uploadError) {
      if (thumbnailPath) await supabase.storage.from('station-attachments').remove([thumbnailPath]);
      console.error('[Attachments API] Upload error:', uploadError);
      throw error(500, 'Failed to upload file');
    }

    // Create database record
    const { data: attachment, error: dbError } = await supabase
      .from('station_attachments')
      .insert({
        order_id: orderId,
        station_log_id: stationLogId,
        file_name: file.name,
        file_path: filePath,
        file_type: mime,
        file_size: file.size,
        mime_type: mime,
        width,
        height,
        thumbnail_path: thumbnailPath,
        station,
        attachment_type: attachmentType,
        caption,
        notes,
        uploaded_by: user.id,
        tags: tags ? tags.split(',').map(t => t.trim()) : []
      })
      .select('*')
      .single();

    if (dbError) {
      console.error('[Attachments API] Database error:', dbError);
      // Cleanup uploaded files
      await supabase.storage.from('station-attachments').remove([filePath]);
      if (thumbnailPath) {
        await supabase.storage.from('station-attachments').remove([thumbnailPath]);
      }
      throw error(500, 'Failed to save attachment record');
    }

    return json({
      data: { ...attachment, url: attachmentURL(attachment.id),
        thumbnailUrl: thumbnailPath ? attachmentURL(attachment.id) + '?thumbnail=1' : null }
    }, { status: 201 });

  } catch (err) {
    console.error('[Attachments API] Error:', err);
    throw error(500, 'Failed to process attachment');
  }
};

// DELETE /api/station-attachments/[id] - Delete attachment
export const DELETE: RequestHandler = async ({ params, locals }) => {
  const supabase = locals.supabase;
  const user = locals.user;
  if (!user) throw error(401, 'Unauthorized');

  // Get attachment details
  const { data: attachment, error: fetchError } = await supabase
    .from('station_attachments')
    .select('*')
    .eq('id', ((params as Record<string, string|undefined>).id ?? ''))
    .single();

  if (fetchError || !attachment) {
    throw error(404, 'Attachment not found');
  }

  // Check ownership
  if (attachment.uploaded_by !== user.id) {
    throw error(403, 'You can only delete your own attachments');
  }

  // Delete from storage
  const filesToDelete = [attachment.file_path];
  if (attachment.thumbnail_path) {
    filesToDelete.push(attachment.thumbnail_path);
  }

  const { error: storageError } = await supabase.storage
    .from('station-attachments')
    .remove(filesToDelete);

  if (storageError) {
    console.error('[Attachments API] Storage deletion error:', storageError);
  }

  // Delete from database
  const { error: dbError } = await supabase
    .from('station_attachments')
    .delete()
    .eq('id', ((params as Record<string, string|undefined>).id ?? ''));

  if (dbError) {
    console.error('[Attachments API] Database deletion error:', dbError);
    throw error(500, 'Failed to delete attachment');
  }

  return json({ success: true });
};
