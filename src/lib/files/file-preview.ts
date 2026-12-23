export type FilePreviewKind = 'image' | 'pdf' | 'dxf' | 'eps' | 'cdr' | 'text' | 'xlsx' | 'docx' | 'audio' | 'video' | 'other';

const extensions: Record<string, FilePreviewKind> = {
  png: 'image', jpg: 'image', jpeg: 'image', jfif: 'image', gif: 'image', webp: 'image',
  avif: 'image', svg: 'image', bmp: 'image', ico: 'image', apng: 'image',
  pdf: 'pdf', dxf: 'dxf', dfx: 'dxf', eps: 'eps', cdr: 'cdr', txt: 'text', csv: 'text', tsv: 'text', xlsx: 'xlsx', docx: 'docx',
  mp3: 'audio', wav: 'audio', m4a: 'audio', aac: 'audio', oga: 'audio', ogg: 'audio', flac: 'audio', opus: 'audio',
  mp4: 'video', m4v: 'video', webm: 'video', ogv: 'video', mov: 'video'
};

export function filePreviewKind(name?: string | null, mime?: string | null): FilePreviewKind {
  const type = mime?.split(';')[0].trim().toLowerCase();
  if (type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return 'xlsx';
  if (type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
  if (type === 'application/pdf' || type === 'application/x-pdf') return 'pdf';
  if (/^(?:application|image)\/(?:vnd\.|x-)?(?:corel-?draw|cdr)$/.test(type ?? '')) return 'cdr';
  if (/^(?:application|image)\/(?:x-)?eps$/.test(type ?? '') ||
      type === 'application/postscript' && !/\.ps$/i.test(name ?? '')) return 'eps';
  if (/^(?:application|image)\/(?:vnd\.|x-)?(?:dxf|acad-dxf)$/.test(type ?? '')) return 'dxf';
  if (/^image\/(?:png|x-png|jpeg|pjpeg|gif|webp|avif|svg\+xml|bmp|x-icon|vnd\.microsoft\.icon|apng)$/.test(type ?? '')) return 'image';
  if (type?.startsWith('audio/')) return 'audio';
  if (type?.startsWith('video/')) return 'video';
  // Some CAD producers use text/plain for ASCII DXF. Prefer explicit non-generic
  // media types for all other files, including an error page named drawing.pdf.
  const ext = (name ?? '').trim().toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if ((type === 'application/zip' || type === 'application/x-zip-compressed') && (ext === 'xlsx' || ext === 'docx')) return ext;
  if (ext === 'cdr' && ['application/zip','application/x-zip-compressed','application/x-riff'].includes(type ?? '')) return 'cdr';
  if ((ext === 'dxf' || ext === 'dfx') && ['text/plain','text/x-dxf','application/acad','application/x-autocad'].includes(type ?? '')) return 'dxf';
  if (ext === 'eps' && ['text/plain','application/x-postscript','application/x-epsf','image/x-epsf'].includes(type ?? '')) return 'eps';
  if (['text/plain', 'text/csv', 'application/csv', 'text/tab-separated-values'].includes(type ?? '')) {
    return !ext || extensions[ext] === 'text' ? 'text' : 'other';
  }
  if (type && !['application/octet-stream', 'binary/octet-stream', 'application/binary'].includes(type)) return 'other';
  return ext && Object.hasOwn(extensions, ext) ? extensions[ext] : 'other';
}

export function filePreviewUrl(value: string, allowLocalBlob = false): string {
  const input = value?.trim();
  if (!input) return '';
  try {
    const base = typeof location === 'undefined' ? 'https://oms.invalid/' : location.href;
    const url = new URL(input, base);
    if (url.username || url.password) return '';
    if (url.protocol === 'http:' || url.protocol === 'https:') return input;
    if (allowLocalBlob && url.protocol === 'blob:' && url.origin === new URL(base).origin) return input;
  } catch { /* Invalid path. */ }
  return '';
}

export function previewFilename(value: string, disposition?: string | null): string {
  const utf8 = disposition?.match(/(?:^|;)\s*filename\*\s*=\s*UTF-8'[^']*'([^;]+)/i)?.[1];
  if (utf8) {
    try { const name = decodeURIComponent(utf8.trim()); if (name) return name; } catch { /* Try the legacy name. */ }
  }
  const plain = disposition?.match(/(?:^|;)\s*filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]+))/i);
  const name = plain?.[1]?.replace(/\\(.)/g, '$1') || plain?.[2]?.trim();
  if (name) return name;
  try {
    const url = new URL(value, 'https://oms.invalid/');
    const last = url.pathname.split('/').filter(Boolean).pop() || url.hostname;
    try { return decodeURIComponent(last); } catch { return last; }
  } catch { return ''; }
}

const labels = {
  en: { choose: 'Open a local file', path: 'File path or URL', open: 'Open', download: 'Download', unavailable: 'A preview is unavailable for this file.', failed: 'The file could not be displayed.', invalid: 'Enter a file path or an HTTP or HTTPS URL.', missing: 'File unavailable. Check the address and your access.', loading: 'Opening file…' },
  ru: { choose: 'Открыть локальный файл', path: 'Путь к файлу или URL', open: 'Открыть', download: 'Скачать', unavailable: 'Для этого файла нет предпросмотра.', failed: 'Не удалось отобразить файл.', invalid: 'Введите путь к файлу или адрес HTTP или HTTPS.', missing: 'Файл недоступен. Проверьте адрес и права доступа.', loading: 'Открытие файла…' },
  lv: { choose: 'Atvērt lokālu failu', path: 'Faila ceļš vai URL', open: 'Atvērt', download: 'Lejupielādēt', unavailable: 'Šim failam priekšskatījums nav pieejams.', failed: 'Neizdevās parādīt failu.', invalid: 'Ievadiet faila ceļu vai HTTP vai HTTPS adresi.', missing: 'Fails nav pieejams. Pārbaudiet adresi un piekļuves tiesības.', loading: 'Atver failu…' }
};
export function filePreviewLabels(locale?: string | null) {
  const language = locale?.split('-')[0].toLowerCase();
  return language === 'ru' || language === 'lv' ? labels[language] : labels.en;
}
