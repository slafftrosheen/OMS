import type { Editor } from '@tldraw/tldraw';
import { drillGeometry, MAX_DRILL_HOLES, type DrillGeometry } from './cad-drill-row';
import { cadShapeDxfGeometry } from './cad-dxf';
import { assertCadEditable } from './cad-plans';
import { cadMmPerPixel, unitMm, type CadPoint, type CadSettings } from './cad-settings';

export type BoltCircleOptions = { count: number; diameter: number; inset: number; start: number; sweep: number };
type Circle = { center: CadPoint; radius: number };
export interface BoltCircle extends DrillGeometry {
  reference: Circle;
  pitchRadius: number;
  pitchDiameter: number;
  step: number;
  chord: number;
  touchesSource: boolean;
}

export function selectedBoltReference(editor: Editor, settings: CadSettings) {
  const source = editor.getOnlySelectedShape();
  if (source?.type !== 'cad-ellipse') return;
  try {
    assertCadEditable(editor, [source.id]);
    // Use the same clipping checks, page transforms and calibration as export.
    const { entity } = cadShapeDxfGeometry(editor, source, settings);
    if (entity?.type === 'circle') return { id: source.id, center: entity.center, radius: entity.radius };
  } catch {
    // Locked, invalid and protected references cannot supply a pattern.
  }
}

/** Input reference in model mm, lengths in drawing units, angles CCW from +X.
 * Preview geometry uses the same Y-down page coordinates as the output shapes. */
export function cadBoltCircle(circle: Circle, settings: CadSettings, options: BoltCircleOptions):
  BoltCircle | 'boltInvalid' | 'boltRadius' | 'drillLimit' | 'drillRange' | 'drillOverlap' {
  const { count, diameter, inset, start, sweep } = options;
  const unit = unitMm(settings.unit), factor = cadMmPerPixel(settings);
  const { center, radius } = circle;
  if (![center.x, center.y, radius, factor, unit, diameter, inset, start, sweep].every(Number.isFinite) ||
      !Number.isInteger(count) || count < 2 || radius <= 0 || factor <= 0 || diameter <= 0 ||
      Math.abs(start) > 360 || sweep === 0 || Math.abs(sweep) > 360) return 'boltInvalid';
  if (count > MAX_DRILL_HOLES) return 'drillLimit';
  const pitchRadiusMm = radius - inset * unit;
  if (pitchRadiusMm <= 0) return 'boltRadius';
  if (!Number.isFinite(pitchRadiusMm)) return 'drillRange';

  // A full turn wraps. A partial turn includes both ends, which can be
  // closer across the uncovered arc than consecutive holes along the sweep.
  const full = Math.abs(sweep) === 360;
  const step = sweep / (full ? count : count - 1);
  const chordMm = (degrees: number) => 2 * pitchRadiusMm * Math.sin(degrees * Math.PI / 360);
  const shortest = full ? Math.abs(step) : Math.min(Math.abs(step), 360 - Math.abs(sweep));
  if (chordMm(shortest) <= diameter * unit * (1 + 1e-12)) return 'drillOverlap';
  const centres = Array.from({ length: count }, (_, i) => {
    const angle = (start + i * step) * Math.PI / 180;
    return { x: center.x + pitchRadiusMm * Math.cos(angle), y: center.y + pitchRadiusMm * Math.sin(angle) };
  });
  const geometry = drillGeometry(centres, diameter * unit, settings);
  if (!geometry) return 'drillRange';
  return {
    ...geometry, step, chord: chordMm(Math.abs(step)) / unit, pitchDiameter: 2 * pitchRadiusMm / unit,
    pitchRadius: pitchRadiusMm / factor, touchesSource: Math.abs(inset) <= diameter / 2,
    reference: { center: { x: settings.originX + center.x / factor, y: settings.originY - center.y / factor }, radius: radius / factor }
  };
}
