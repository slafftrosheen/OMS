import { cadPaintHasFill, cadPaintHasStroke } from './cad-shape-appearance';
import { getPrintInk, type PrintInk, type ProcessCMYK } from './cad-print-ink';
import type { VectorPath } from './cad-paint';

export type PdfColourOutput = 'document' | 'press' | 'plates';
export const processPlates = [
  { key: 'c', name: 'Cyan' }, { key: 'm', name: 'Magenta' },
  { key: 'y', name: 'Yellow' }, { key: 'k', name: 'Black' },
] as const;
export type ProcessKey = keyof ProcessCMYK;
export type PrintPlate = { kind: 'process'; key: ProcessKey; name: string } | { kind: 'spot'; name: string };
export type SpotInk = Extract<PrintInk, { kind: 'spot' }>;
export const inkValues = (ink: ProcessCMYK) => processPlates.map(({ key }) => ink[key] / 100);

export function activeSpotInks(paths: VectorPath[]): Map<string, SpotInk> {
  const spots = new Map<string, SpotInk>();
  for (const { paint } of paths) {
    for (const channel of ['fill', 'stroke'] as const) {
      if (channel === 'fill' ? !cadPaintHasFill(paint) : !cadPaintHasStroke(paint)) continue;
      const ink = getPrintInk(paint, channel);
      if (ink?.kind !== 'spot') continue;
      const existing = spots.get(ink.name);
      if (existing && processPlates.some(({ key }) => existing.alternate[key] !== ink.alternate[key]))
        throw new Error('spot-conflict');
      spots.set(ink.name, ink);
    }
  }
  return spots;
}

export function printPlates(spots: Map<string, SpotInk>): PrintPlate[] {
  if (spots.size > 32) throw new Error('plate-limit');
  return [...processPlates.map(p => ({ ...p, kind: 'process' as const })),
    ...Array.from(spots.keys(), name => ({ name, kind: 'spot' as const }))];
}

// PDF names are byte strings with #XX escapes. Keep every output stream ASCII
// so byte offsets and stream lengths remain valid for multilingual colourants.
export function pdfInkName(name: string): string {
  return '/' + Array.from(new TextEncoder().encode(name), byte => {
    const ch = String.fromCharCode(byte);
    return /[A-Za-z0-9_.-]/.test(ch) ? ch : '#' + byte.toString(16).toUpperCase().padStart(2, '0');
  }).join('');
}
export function pdfPageLabel(name: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < name.length; i++) hex += name.charCodeAt(i).toString(16).padStart(4, '0');
  return '<' + hex + '>';
}
export function plateGray(ink: PrintInk, plate: PrintPlate): number {
  if (ink.kind === 'spot') return plate.kind === 'spot' && plate.name === ink.name ? 1 - ink.tint / 100 : 1;
  return plate.kind === 'process' ? 1 - ink[plate.key] / 100 : 1;
}
/** Nonstroking and stroking overprint use PDF mode 1 independently. A named
 * Separation writes its own plate. A DeviceCMYK zero component leaves that plate intact. */
export function marksPrintPlate(ink: PrintInk | undefined, plate?: PrintPlate): boolean {
  if (!plate || !ink?.overprint) return true;
  return ink.kind === 'spot' ? plate.kind === 'spot' && ink.name === plate.name
    : plate.kind === 'process' && ink[plate.key] !== 0;
}
