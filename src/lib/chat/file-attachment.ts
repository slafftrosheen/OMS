import { base } from '$app/paths';
import type { Attachment } from './types';

export function fileAttachment(row: Record<string, any>): Attachment {
  return {
    id: row.id, kind: row.attachment_kind || 'file', fileName: row.file_name, fileType: row.file_type || '',
    fileSize: Number(row.file_size), url: `${base}/api/chat/attachments/${encodeURIComponent(row.id)}`,
    duration: row.duration_secs, width: row.width, height: row.height, createdAt: row.created_at
  };
}
