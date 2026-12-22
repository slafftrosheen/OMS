import { arcContour, type CadContour } from './cad-curves';
import { measureCadSegment, type CadSegment } from './cad-production-geometry';
import { CAD_MAX_COORDINATE, cadMmPerPixel, unitMm, type CadPoint, type CadSettings } from './cad-settings';

export const MAX_DRILL_HOLES = 200;

export type DrillRowOptions = {
  diameter: number; start: number; end: number; offset: number;
} & ({ mode: 'count'; count: number } | { mode: 'pitch'; pitch: number });

export interface DrillGeometry {
  contours: CadContour[];
  shapes: Array<{ type: 'cad-ellipse'; x: number; y: number; props: { w: number; h: number } }>;
}

export interface DrillRow extends DrillGeometry {
  edge: CadSegment;
  pitch: number;
}

/** Edge in model mm (Y up). Options and reported pitch in document units.
 * Generate analytic circles in page space. Only the CAD review uses cubic arcs. */
export function cadDrillRow(segment: CadSegment, settings: CadSettings, options: DrillRowOptions):
  DrillRow | 'drillInvalid' | 'drillLimit' | 'drillOverlap' | 'drillRange' {
  const { x, y, length } = measureCadSegment(segment);
  const unit = unitMm(settings.unit), factor = cadMmPerPixel(settings);
  const { diameter, start, end, offset } = options;
  const span = length / unit - start - end;
  if (![length, factor, diameter, start, end, offset, span].every(Number.isFinite) ||
      factor <= 0 || diameter <= 0 || start < 0 || end < 0 || span <= 0) return 'drillInvalid';

  let count: number;
  if (options.mode === 'count') {
    count = options.count;
    if (!Number.isInteger(count) || count < 2) return 'drillInvalid';
  } else {
    if (!Number.isFinite(options.pitch) || options.pitch <= 0) return 'drillInvalid';
    // Avoid a spurious extra interval at exact multiples after unit conversion.
    const intervals = span / options.pitch;
    if (!Number.isFinite(intervals)) return 'drillLimit';
    count = 1 + Math.max(1, Math.ceil(intervals - 1e-12));
  }
  if (count > MAX_DRILL_HOLES) return 'drillLimit';
  const pitch = span / (count - 1);
  if (pitch <= diameter * (1 + 1e-12)) return 'drillOverlap';

  const page = (p: CadPoint) => ({ x: settings.originX + p.x / factor, y: settings.originY - p.y / factor });
  const edge = { start: page(segment.start), end: page(segment.end) };
  const ux = x / length, uy = y / length;
  const centres = Array.from({ length: count }, (_, i) => {
    const along = start + i * pitch;
    return { x: segment.start.x + (along * ux - offset * uy) * unit,
      y: segment.start.y + (along * uy + offset * ux) * unit };
  });
  const geometry = drillGeometry(centres, diameter * unit, settings);
  return geometry ? { edge, pitch, ...geometry } : 'drillRange';
}

/** Both row and bolt patterns use model millimetres and persist native circles. */
export function drillGeometry(centres: CadPoint[], diameterMm: number, settings: CadSettings): DrillGeometry | null {
  const factor = cadMmPerPixel(settings), size = diameterMm / factor, radius = size / 2;
  if (!Number.isFinite(size) || diameterMm < 2e-6 || size < 1e-6 || size > CAD_MAX_COORDINATE) return null;
  const shapes: DrillGeometry['shapes'] = [], contours: CadContour[] = [];
  for (const center of centres) {
    // Match the model-space export limit in cad-dxf as well as page-space limits.
    if (Math.max(Math.abs(center.x), Math.abs(center.y)) + diameterMm / 2 > 100_000_000) return null;
    const cx = settings.originX + center.x / factor, cy = settings.originY - center.y / factor;
    if (![cx, cy].every(v => Number.isFinite(v) && Math.abs(v) + radius <= CAD_MAX_COORDINATE)) return null;
    shapes.push({ type: 'cad-ellipse', x: cx - radius, y: cy - radius, props: { w: size, h: size } });
    contours.push(arcContour(cx, cy, radius, radius, 0, Math.PI * 2));
  }
  return { shapes, contours };
}
