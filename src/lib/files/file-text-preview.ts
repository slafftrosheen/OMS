import { previewFetchOptions } from './preview-source';

export const TEXT_PREVIEW_BYTES = 128 * 1024;
const ROW_LIMIT = 200, COLUMN_LIMIT = 32;
export type TextPreview = { text: string; rows?: string[][]; partial: boolean };
const documentMime = /^(?:text\/html|(?:application|text)\/(?:[\w.-]+\+)?xml|image\/svg\+xml)\b/i;

async function readPrefix(source: File | string, signal: AbortSignal) {
  signal.throwIfAborted();
  if (typeof source !== 'string') {
    const bytes = new Uint8Array(await source.slice(0, TEXT_PREVIEW_BYTES).arrayBuffer());
    signal.throwIfAborted();
    return { bytes, partial: source.size > bytes.length, mime: source.type };
  }
  const { url, credentials } = previewFetchOptions(source, true);
  const response = await fetch(url, { credentials, signal, cache: 'no-store',
    headers: { Range: `bytes=0-${TEXT_PREVIEW_BYTES}` } });
  const range = response.headers.get('content-range'), mime = response.headers.get('content-type') ?? '';
  if (response.status === 416 && range === 'bytes */0') return { bytes: new Uint8Array(), partial: false, mime };
  const parsed = range?.match(/^bytes 0-(\d+)\/(\d+|\*)$/i);
  if (!response.ok || !response.body || documentMime.test(mime) || response.status === 206 && range && !parsed) {
    void response.body?.cancel().catch(() => {});
    throw new Error('source');
  }
  const bytes = new Uint8Array(TEXT_PREVIEW_BYTES);
  const total = response.status === 206 ? Number(parsed?.[2]) : Number(response.headers.get('content-length') ?? NaN);
  const reader = response.body.getReader();
  let length = 0, partial = false;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      const count = Math.min(bytes.length - length, part.value.length);
      bytes.set(part.value.subarray(0, count), length);
      length += count;
      if (count < part.value.length || length === bytes.length && total > length) {
        partial = true;
        void reader.cancel().catch(() => {});
        break;
      }
    }
  } finally { reader.releaseLock(); }
  signal.throwIfAborted();
  if (response.status === 206 && parsed && !partial && length !== Number(parsed[1]) + 1) throw new Error('source');
  return { bytes: bytes.subarray(0, length), partial: partial || response.status === 206 && (!Number.isFinite(total) || total > length), mime };
}

function decode(bytes: Uint8Array, partial: boolean, mime: string) {
  let encoding = mime.match(/;\s*charset\s*=\s*["']?([\w-]+)/i)?.[1] || 'utf-8';
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) encoding = 'utf-8';
  if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be';
  // A bounded prefix can end halfway through a character. Keep only decoded characters.
  const text = new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream: partial });
  if (/[\u0000-\u0008\u000e-\u001f]/.test(text) || /^\s*(?:<\?xml\b|<!doctype\s+(?:html|svg)\b|<(?:html|svg)\b)/i.test(text)) throw new Error('format');
  return text;
}

function plain(text: string, partial: boolean): TextPreview {
  let lines = 0;
  for (const match of text.matchAll(/\r\n|[\r\n]/g)) {
    if (++lines === ROW_LIMIT && match.index! + match[0].length < text.length)
      return { text: text.slice(0, match.index), partial: true };
  }
  return { text, partial };
}

function csvDelimiter(text: string) {
  let quoted = false, comma = 0, semicolon = 0;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    if (quoted) continue;
    if (char === '\n' || char === '\r') break;
    if (char === ',') comma++;
    if (char === ';') semicolon++;
  }
  return semicolon > comma ? ';' : ',';
}

function table(text: string, delimiter: string, partial: boolean): TextPreview | null {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false, afterQuote = false, omitted = partial;
  function endField() {
    if (row.length < COLUMN_LIMIT) row.push(field); else omitted = true;
    field = ''; afterQuote = false;
  }
  for (let i = 0; i < text.length; i++) {
    if (rows.length === ROW_LIMIT) { omitted = true; break; }
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; afterQuote = true; }
    } else if (ch === delimiter) endField();
    else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endField(); rows.push(row); row = [];
    } else if (ch === '"' && !field && !afterQuote) quoted = true;
    else if (afterQuote || ch === '"') return null;
    else field += ch;
  }
  if (quoted && !partial) return null;
  if (!partial && rows.length < ROW_LIMIT && !/[\r\n]$/.test(text)) { endField(); rows.push(row); }
  return rows.length ? { text: '', rows, partial: omitted } : null;
}

export async function loadTextPreview(source: File | string, name: string, mime: string, signal: AbortSignal): Promise<TextPreview> {
  if (documentMime.test(mime) || /\.(?:html?|svgz?|xhtml|xml)$/i.test(name)) throw new Error('format');
  const prefix = await readPrefix(source, signal);
  const contentType = prefix.mime || mime;
  if (documentMime.test(contentType)) throw new Error('format');
  const text = decode(prefix.bytes, prefix.partial, /charset\s*=/i.test(contentType) ? contentType : mime);
  if (text) {
    const tsv = /\.tsv$/i.test(name) || /^text\/tab-separated-values\b/i.test(contentType) || /^text\/tab-separated-values\b/i.test(mime);
    if (tsv || /\.csv$/i.test(name) || /^(?:application|text)\/csv\b/i.test(contentType) || /^(?:application|text)\/csv\b/i.test(mime)) {
      const parsed = table(text, tsv ? '\t' : csvDelimiter(text), prefix.partial);
      if (parsed) return parsed;
    }
  }
  return plain(text, prefix.partial);
}

