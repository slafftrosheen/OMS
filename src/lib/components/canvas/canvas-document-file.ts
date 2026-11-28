import { createContext } from 'react';
import { filePreviewKind, filePreviewUrl } from '$lib/files/file-preview';
import { safeCanvasDocumentUrl } from './toolkit-media-url';

export interface CanvasCardFile { title: string; url?: string; mime?: string; fileId?: string }
export interface CanvasPreviewFile { name: string; src: string; downloadUrl: string; mime?: string; file?: File }
type DraftFile = { originalName: string; url?: string; mimeType?: string; file?: File };

export const CanvasCardPreviewContext = createContext<{
  open: (card: CanvasCardFile) => void;
  drafts: ReadonlyMap<string, DraftFile>;
} | null>(null);

/** Persist the card variant; the shared viewer determines the exact format at display time. */
export function orderDocumentFileKind(name: string, mime?: string) {
  const kind = filePreviewKind(name, mime);
  return kind === 'image' || kind === 'pdf' ? kind : 'file';
}

export function canvasCardPreviewFile(card: CanvasCardFile, base: string, draft?: DraftFile): CanvasPreviewFile | null {
  if (draft?.file && draft.url) {
    const url = filePreviewUrl(draft.url, true);
    return url ? { name: draft.originalName, mime: draft.mimeType, file: draft.file, src: url, downloadUrl: url } : null;
  }
  // Older cards can store an absolute OMS URL from the same deployment.
  let source = card.url;
  if (source && typeof location !== 'undefined' && source.startsWith(location.origin + '/')) {
    const local = source.slice(location.origin.length);
    if (safeCanvasDocumentUrl(local, base)) source = local;
  }
  const url = safeCanvasDocumentUrl(source, base);
  if (!url) return null;
  const result = { name: card.title, mime: card.mime, src: url, downloadUrl: url };
  if (!url.startsWith(base + '/api/')) return result;
  const path = url.slice(base.length).split('?')[0];
  const order = /^\/api\/files\/([\w-]+)(?:\/download)?$/.exec(path);
  if (order) {
    const original = base + '/api/files/' + order[1] + '/download';
    return { ...result, src: original + '?inline=true', downloadUrl: original };
  }
  if (/^\/api\/toolkit\/assets\/[\w-]+\/[\w-]+$/.test(path)) {
    return { ...result, src: base + path, downloadUrl: base + path + '?download=1' };
  }
  return result;
}
