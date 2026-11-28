export const MAX_ORDER_FILE_BYTES = 25 * 1024 * 1024;

export const ORDER_FILE_MIME: Readonly<Record<string, string>> = Object.freeze(Object.assign(Object.create(null), {
  pdf: 'application/pdf', eps: 'application/postscript', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  dxf: 'application/dxf', cdr: 'application/octet-stream', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', txt: 'text/plain'
}));

export const ORDER_FILE_ACCEPT = Object.keys(ORDER_FILE_MIME).map(ext => `.${ext}`).join(',');
export const ORDER_FILE_FORMATS = Object.keys(ORDER_FILE_MIME).join(', ').toUpperCase();

export function orderFileProblem(file: Pick<File, 'name' | 'size'>): 'fileSizeLimit' | 'unsupportedFile' | null {
  if (file.size < 1 || file.size > MAX_ORDER_FILE_BYTES) return 'fileSizeLimit';
  const dot = file.name.lastIndexOf('.');
  if (dot < 0 || !ORDER_FILE_MIME[file.name.slice(dot + 1).toLowerCase()]) return 'unsupportedFile';
  return null;
}

/** Drag-and-drop and some OS pickers omit a known file's MIME. Keep the
 * original bytes and let the upload endpoint verify the content signature. */
export function typedOrderFile(file: File): File {
  if (file.type && file.type !== 'application/octet-stream') return file;
  const dot = file.name.lastIndexOf('.');
  const mime = dot < 0 ? undefined : ORDER_FILE_MIME[file.name.slice(dot + 1).toLowerCase()];
  return mime && mime !== file.type
    ? new File([file], file.name, { type: mime, lastModified: file.lastModified })
    : file;
}
