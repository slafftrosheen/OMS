import { flattenContours, type CadContour } from './cad-curves';
import type { CadPoint } from './cad-settings';

export const MAX_PATH_REPEAT_COPIES = 200;
const EPS = 1e-8;
const MAX_SAMPLE_POINTS = 16000;
export type PathRepeatAlignment = 'start' | 'center' | 'end';
export type PathRepeatOptions = {
  startInset: number;
  endInset: number;
  offset: number;
  reverse: boolean;
  followTangent: boolean;
  /** Positive degrees turn counterclockwise in the CAD property bar. */
  rotationDegrees?: number;
  alternate?: boolean;
} & ({ mode: 'count'; count: number } | { mode: 'pitch'; pitch: number; align?: PathRepeatAlignment } | { mode: 'fit'; pitch: number });

export type PathRepeatError = 'pathInvalid' | 'pathTooComplex' | 'pathInsets' | 'pathCopyLimit';

export interface PathCopyPosition {
  center: CadPoint;
  angle: number;
}

/** Position centres along the sampled guide, measuring pitch along the guide before applying the lateral offset. */
export function layoutPathCopies(
  contour: CadContour, options: PathRepeatOptions, tolerance: number,
): { length: number; pitch: number; positions: PathCopyPosition[] } | PathRepeatError {
  const { startInset, endInset, offset, reverse, followTangent, rotationDegrees = 0 } = options;
  if (contour.nodes.length < 2 || ![startInset, endInset, offset, rotationDegrees].every(Number.isFinite) ||
      startInset < 0 || endInset < 0 ||
      (options.mode === 'count' ? !Number.isInteger(options.count) || options.count < 1 : !Number.isFinite(options.pitch) || options.pitch <= EPS)) return 'pathInvalid';
  let points: CadPoint[];
  try { [points] = flattenContours([contour], tolerance, MAX_SAMPLE_POINTS); } catch { return 'pathTooComplex'; }
  if (reverse) {
    if (contour.closed) points = [points[0], ...points.slice(1).reverse()];
    else points.reverse();
  }
  if (contour.closed) points.push(points[0]);

  let length = 0;
  const segments = [];
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1], to = points[i];
    const dx = to.x - from.x, dy = to.y - from.y, span = Math.hypot(dx, dy);
    if (!Number.isFinite(span)) return 'pathInvalid';
    if (span <= EPS) continue;
    segments.push({ from, dx, dy, span, start: length });
    length += span;
  }
  if (!segments.length || !Number.isFinite(length)) return 'pathInvalid';
  const available = length - startInset - endInset;
  if (available <= EPS) return 'pathInsets';
  const fullLoop = contour.closed && startInset === 0 && endInset === 0;
  // A full loop shares its two endpoints. Count its closing interval only once.
  let total: number;
  if (options.mode === 'count') total = options.count;
  else {
    const ratio = available / options.pitch;
    if (!Number.isFinite(ratio)) return 'pathCopyLimit';
    if (options.mode === 'fit') {
      // Allow for floating-point roundoff when the requested pitch divides the span.
      const intervals = Math.max(1, Math.ceil(ratio - Number.EPSILON * ratio * 8));
      total = intervals + (fullLoop ? 0 : 1);
    } else {
      total = fullLoop ? Math.max(1, Math.ceil(ratio - EPS)) : Math.floor(ratio + EPS) + 1;
    }
  }
  if (total > MAX_PATH_REPEAT_COPIES) return 'pathCopyLimit';
  const intervals = fullLoop ? total : total - 1;
  const pitch = options.mode === 'pitch' ? options.pitch : intervals ? available / intervals : 0;
  let first = startInset;
  if (options.mode === 'pitch') {
    const slack = Math.max(0, available - (total - 1) * pitch);
    if (options.align === 'center') first += slack / 2;
    if (options.align === 'end') first += slack;
  } else if (total === 1 && !fullLoop) first += available / 2;
  const rotation = -(rotationDegrees % 360) * Math.PI / 180;
  let segment = 0;
  const positions = Array.from({ length: total }, (_, i) => {
    const distance = Math.min(length - endInset, first + i * pitch);
    while (segment + 1 < segments.length && distance >= segments[segment + 1].start) segment++;
    const { from, dx, dy, span, start } = segments[segment];
    const progress = (distance - start) / span;
    return {
      center: { x: from.x + dx * progress + dy / span * offset, y: from.y + dy * progress - dx / span * offset },
      angle: (followTangent ? Math.atan2(dy, dx) : 0) + rotation + (options.alternate && i % 2 ? Math.PI : 0),
    };
  });
  return { length, pitch, positions };
}
