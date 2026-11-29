import type { VectorPaint } from './cad-paint';

export type ProcessCMYK = { c: number; m: number; y: number; k: number };
export type PrintInk = (({ kind: 'process' } & ProcessCMYK)
  | { kind: 'spot'; name: string; tint: number; alternate: ProcessCMYK }) & { overprint?: boolean };
export type InkChannel = 'fill' | 'stroke';
export const processChannels = ['c', 'm', 'y', 'k'] as const;

function percent(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;
}
function validCMYK(value: unknown): value is ProcessCMYK {
  return value !== null && typeof value === 'object' && processChannels.every(key => percent((value as ProcessCMYK)[key]));
}
export function validSpotName(name: unknown): name is string {
  return typeof name === 'string' && name.length > 0 && name.length <= 80 && name === name.trim() &&
    !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(name) && !/^(?:all|none|cyan|magenta|yellow|black)$/i.test(name);
}
export function validPrintInk(value: unknown): value is PrintInk {
  if (!value || typeof value !== 'object') return false;
  const ink = value as PrintInk;
  if (ink.overprint !== undefined && typeof ink.overprint !== 'boolean') return false;
  return ink.kind === 'process' ? validCMYK(ink) : ink.kind === 'spot' &&
    validSpotName(ink.name) && percent(ink.tint) && validCMYK(ink.alternate);
}

/** A device preview for the canvas. The plate values stay at their authored precision. */
export function inkPreviewHex(ink: PrintInk): string {
  const { c, m, y, k } = ink.kind === 'process' ? ink : ink.alternate;
  const tint = ink.kind === 'spot' ? ink.tint / 100 : 1;
  return '#' + [c, m, y].map(component =>
    Math.round(255 * (1 - tint * component / 100) * (1 - tint * k / 100)).toString(16).padStart(2, '0')
  ).join('');
}

/** Device RGB fallback using maximum black generation. Explicit process and spot inks bypass this mapping. */
export function rgbToProcessCMYK(hex: string): ProcessCMYK {
  if (!/^#[\da-f]{6}$/i.test(hex)) throw new Error('invalid-rgb');
  const value = parseInt(hex.slice(1), 16);
  return rgbBytesToProcessCMYK(value >>> 16, value >>> 8 & 255, value & 255);
}
export function rgbBytesToProcessCMYK(r: number, g: number, b: number): ProcessCMYK {
  const max = Math.max(r, g, b);
  const component = (v: number) => max ? 100 * (max - v) / max : 0;
  return { c: component(r), m: component(g), y: component(b), k: 100 * (1 - max / 255) };
}
export function getPrintInk(paint: VectorPaint, channel: InkChannel): PrintInk | undefined {
  if (channel === 'fill' && (paint.gradient || paint.raster)) return;
  const ink = channel === 'fill' ? paint.fillInk : paint.strokeInk;
  return ink && validPrintInk(ink) && paint[channel].toLowerCase() === inkPreviewHex(ink) ? ink : undefined;
}
