import type { ProcessCMYK } from './cad-print-ink';

export const MAX_PRESS_PROFILE_BYTES = 8 * 1024 * 1024;
export type PressProfile = { name: string; bytes: Uint8Array };
export interface PressTransform {
  profile: PressProfile;
  convertHex: (hex: string) => ProcessCMYK;
  convertPixels: (rgb: Uint8Array) => Uint8Array;
  dispose: () => void;
}
const signature = (data: Uint8Array, at: number) => String.fromCharCode(...data.subarray(at, at + 4));

/** Check the v2/v4 ICC header and tag table before passing bytes to LittleCMS.
 * Shared tag bodies are permitted by the ICC file format. */
export function readPressProfile(bytes: Uint8Array, filename: string): PressProfile {
  if (bytes.length < 144 || bytes.length > MAX_PRESS_PROFILE_BYTES) throw new Error('press-profile-invalid');
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = header.getUint32(128), tableEnd = 132 + 12 * count;
  if (header.getUint32(0) !== bytes.length || ![2, 4].includes(bytes[8]) ||
    signature(bytes, 36) !== 'acsp' || signature(bytes, 12) !== 'prtr' || signature(bytes, 16) !== 'CMYK' ||
    !['Lab ', 'XYZ '].includes(signature(bytes, 20)) || !count || count > 4096 || tableEnd > bytes.length) throw new Error('press-profile-invalid');
  const names = new Set<string>();
  const ranges: Array<[number, number]> = [];
  for (let at = 132; at < tableEnd; at += 12) {
    const tag = signature(bytes, at), start = header.getUint32(at + 4), size = header.getUint32(at + 8);
    if (names.has(tag) || start % 4 || start < tableEnd || size < 8 || start + size > bytes.length) throw new Error('press-profile-invalid');
    names.add(tag); ranges.push([start, start + size]);
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (let i = 1; i < ranges.length; i++) {
    const [start, end] = ranges[i], [previous, previousEnd] = ranges[i - 1];
    if (start < previousEnd && !(start === previous && end === previousEnd)) throw new Error('press-profile-invalid');
  }
  const name = filename.replace(/\.(icc|icm)$/i, '').trim().slice(0, 120) || 'CMYK';
  return { bytes, name };
}

/** PDF objects and their xref offsets use ASCII. ASCIIHex keeps the original ICC bytes intact. */
export function attachPressOutputIntent(objects: string[], profile: PressProfile) {
  const profileId = objects.length + 1, intentId = profileId + 1;
  const hexTable = Array.from({length:256}, (_, i) => i.toString(16).padStart(2, '0'));
  const parts: string[] = [];
  for (let i = 0; i < profile.bytes.length; i += 8192)
    parts.push(Array.from(profile.bytes.subarray(i, i + 8192), byte => hexTable[byte]).join(''));
  const hex = parts.join('') + '>';
  let identifier = 'FEFF';
  for (let i = 0; i < profile.name.length; i++) identifier += profile.name.charCodeAt(i).toString(16).padStart(4, '0');
  objects.push(`<< /N 4 /Filter /ASCIIHexDecode /Length ${hex.length} >>\nstream\n${hex}\nendstream`,
    `<< /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier <${identifier}> /DestOutputProfile ${profileId} 0 R >>`);
  objects[0] = objects[0].replace(/>>$/, `/OutputIntents [${intentId} 0 R] >>`);
}
