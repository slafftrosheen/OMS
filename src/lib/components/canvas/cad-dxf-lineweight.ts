import type { DxfPair } from './cad-dxf-decode';

// DXF group 370 stores hundredths of a millimetre, independent of INSUNITS
// and INSERT scale. DEFAULT is a workstation setting, initially 0.25 mm.
const weights = new Set([0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211]);
export function validDxfLineweight(value: number) { return weights.has(value); }

/** Hairline is a distinct export choice. A positive physical width gets the
 * nearest nonzero DXF weight, clamped to the supported 0.05–2.11 mm range. */
export function dxfLineweightForMm(mm: number): number {
  const target = mm * 100;
  let closest = 5;
  for (const weight of weights) {
    if (weight && Math.abs(weight - target) < Math.abs(closest - target)) closest = weight;
  }
  return closest;
}
type Record = { pairs: DxfPair[] };
function value(record: Record | undefined, fallback: number) {
  const raw = record?.pairs.find(([code]) => code === 370)?.[1];
  return raw?.trim() ? Number(raw) : fallback;
}

export function resolveDxfLineweight(entity: Record, layer?: Record, block?: Record): number {
  const weight = value(entity, -1);
  const resolved = weight === -1 ? value(layer, -3) : weight === -2 ? value(block, -3) : weight;
  return weights.has(resolved) ? resolved : 25;
}
