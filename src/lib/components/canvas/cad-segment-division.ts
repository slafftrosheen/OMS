import { cubicLength } from './cad-curve-length';
import { CAD_CURVE_NODE_LIMIT, cubicPoints, splitCubic, type CadBezierNode } from './cad-curves';
import type { CadPoint } from './cad-settings';

export type SegmentDivision = 'fromStart' | 'fromEnd' | 'parts';
export const SEGMENT_LENGTH_TOLERANCE_MM = 0.0001;

const curved = (a: CadBezierNode, b: CadBezierNode) => !!(a.outX || a.outY || b.inX || b.inY);

/** Coordinates and tolerance use the same units. The inspector supplies document
 * units and the editor applies the operation in local canvas coordinates. */
export function segmentLength(a: CadBezierNode, b: CadBezierNode, tolerance: number) {
  return curved(a, b) ? cubicLength(cubicPoints(a, b), tolerance) : Math.hypot(b.x - a.x, b.y - a.y);
}

interface Span {
  points: CadPoint[];
  start: number;
  width: number;
  length: number;
  distance: number;
}

/** Invert measured arc length without flattening the saved geometry. Build a
 * single ordered table for all requested distances. Even a collinear cubic
 * may have non-uniform speed, so invert inside each span as well. */
export function divisionParameters(a: CadBezierNode, b: CadBezierNode, mode: SegmentDivision,
  value: number, tolerance: number, budget = { remaining: 100000 }): number[] {
  const count = mode === 'parts' ? value : 2;
  if (!Number.isFinite(value) || value <= 0 || !Number.isInteger(count) || count < 2 ||
      count > CAD_CURVE_NODE_LIMIT || !Number.isFinite(tolerance) || tolerance <= 0 ||
      !['fromStart', 'fromEnd', 'parts'].includes(mode)) throw new Error('division-range');

  const spans: Span[] = [];
  let total = 0, start = 0;
  if (curved(a, b)) {
    cubicLength(cubicPoints(a, b), tolerance, budget, 0, (points, length, width) => {
      if (length > 0) spans.push({ points, start, width, length, distance: total });
      total += length;
      start += width;
    });
  } else total = segmentLength(a, b, tolerance);

  const first = mode === 'parts' ? total / count : mode === 'fromStart' ? value : total - value;
  // Do not insert a duplicate endpoint when the requested length is within
  // measurement uncertainty of either end of a cubic.
  const margin = spans.length ? tolerance : Number.EPSILON * Math.max(1, total) * 8;
  if (!Number.isFinite(total) || first <= margin || first >= total - margin) throw new Error('division-range');
  // Each inversion takes at most 44 partial-span evaluations per cut.
  if (spans.length) budget.remaining += 44 * (count - 1);
  let index = 0;
  const parameters: number[] = [];
  for (let i = 1; i < count; i++) {
    const target = first * i;
    if (!spans.length) { parameters.push(target / total); continue; }
    while (index + 1 < spans.length && spans[index + 1].distance <= target) index++;
    const span = spans[index], local = target - span.distance;
    let lo = 0, hi = 1;
    // The full span already meets the chord bound. Its partial lengths are
    // inexpensive to measure and share the same bounded work budget.
    for (let step = 0; step < 44; step++) {
      const t = (lo + hi) / 2;
      const length = cubicLength(splitCubic(span.points, t)[0], tolerance, budget);
      if (length === local) { lo = hi = t; break; }
      if (length < local) lo = t;
      else hi = t;
    }
    const parameter = span.start + span.width * (lo + hi) / 2;
    if (parameter <= (parameters.at(-1) ?? 0) || parameter >= 1) throw new Error('division-range');
    parameters.push(parameter);
  }
  return parameters;
}
