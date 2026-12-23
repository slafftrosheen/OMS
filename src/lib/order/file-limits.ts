import { filePreviewKind } from '../files/file-preview';
import { CDR_SOURCE_MAX_BYTES, isCdrName } from '../files/cdr-source-limits';

export const MAX_ORDER_FILE_BYTES = 25 * 1024 * 1024;
export const orderFileLimit = (name: string) => isCdrName(name) ? CDR_SOURCE_MAX_BYTES : MAX_ORDER_FILE_BYTES;

export const ORDER_FILE_MIME: Readonly<Record<string, string>> = Object.freeze(Object.assign(Object.create(null), {
  pdf: 'application/pdf', eps: 'application/postscript', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  dxf: 'application/dxf', dfx: 'application/dxf', cdr: 'application/octet-stream', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', txt: 'text/plain'
}));

export const ORDER_FILE_ACCEPT = Object.keys(ORDER_FILE_MIME).map(ext => `.${ext}`).join(',');
export const ORDER_FILE_FORMATS = Object.keys(ORDER_FILE_MIME).join(', ').toUpperCase();

export function orderFileProblem(file: Pick<File, 'name' | 'size'>): 'fileSizeLimit' | 'unsupportedFile' | null {
  if (file.size < 1 || file.size > orderFileLimit(file.name)) return 'fileSizeLimit';
  const dot = file.name.lastIndexOf('.');
  if (dot < 0 || !ORDER_FILE_MIME[file.name.slice(dot + 1).toLowerCase()]) return 'unsupportedFile';
  return null;
}

/** Keep the upload contract in sync with formats the shared viewer can identify.
 * The server still checks the original file signature before storing it. */
export function orderFileMime(name: string, rawType: string): string | undefined {
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
  const canonical = extension && ORDER_FILE_MIME[extension];
  if (!canonical) return;
  const declared = rawType.split(';')[0].trim().toLowerCase();
  if (!declared || declared === canonical || ['application/octet-stream', 'binary/octet-stream', 'application/binary'].includes(declared)) return canonical;
  if (extension === 'zip' && declared === 'application/x-zip-compressed') return canonical;
  if (extension === 'png' && declared === 'image/x-png' || (extension === 'jpg' || extension === 'jpeg') && declared === 'image/pjpeg') return canonical;
  // These formats each have a distinct preview kind. The image viewer covers
  // many formats, so its general 'image' result cannot validate an extension.
  if (filePreviewKind(name, declared) === (extension === 'dfx' ? 'dxf' : extension)) return canonical;
}

/** Browsers may label a DOCX as ZIP or an ASCII DXF as plain text. Preserve
 * the bytes and last-modified date while uploading with the canonical MIME. */
export function typedOrderFile(file: File): File {
  const mime = orderFileMime(file.name, file.type);
  return mime && mime !== file.type
    ? new File([file], file.name, { type: mime, lastModified: file.lastModified })
    : file;
}
