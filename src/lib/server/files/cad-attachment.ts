import { isCdrArchive, isRiffCdr } from '$lib/components/canvas/cad-cdr-file';
import { dosEpsSection, vectorPayloadKind } from '$lib/components/canvas/cad-vector-file';
import { CDR_SOURCE_MIME } from '$lib/files/cdr-source-limits';
import { orderFileMime } from '$lib/order/file-limits';

/** Keep CAD uploads on private attachment routes. The extension, declared MIME and
 * the actual drawing signature must agree. Parsing and conversion stay separate. */
export function cadAttachment(file: Pick<File, 'name' | 'type'>, bytes: Uint8Array) {
  const ext = /\.(dxf|dfx|eps|cdr)$/i.exec(file.name)?.[1].toLowerCase();
  if (!ext || !orderFileMime(file.name, file.type) || bytes.length < 12) return null;
  if (ext === 'cdr') {
    return isRiffCdr(bytes) || isCdrArchive(bytes) ? { extension: ext, mime: CDR_SOURCE_MIME } : null;
  }
  if (ext === 'eps') {
    try {
      const part = dosEpsSection(bytes);
      const body = part ? bytes.subarray(part.start, part.end) : bytes;
      return vectorPayloadKind(body) === 'eps' ? { extension: ext, mime: 'application/postscript' } : null;
    } catch { return null; }
  }
  const header = new TextDecoder().decode(bytes.subarray(0, 4096));
  if (!header.startsWith('AutoCAD Binary DXF\r\n\x1a\0') &&
      !/^\s*(?:999[ \t]*[\r\n]+[^\r\n]*[\r\n]+\s*)*0\s+SECTION\s+2\s+[A-Z]+/i.test(header)) return null;
  return { extension: 'dxf', mime: 'application/dxf' };
}
