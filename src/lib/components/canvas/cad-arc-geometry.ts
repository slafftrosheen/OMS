import type { CadPoint } from './cad-settings';
import type { VectorMatrix } from './cad-appearance';

export interface CadArcGeometry {
  radius: number;
  radiusY?: number;
  startAngle: number;
  endAngle: number;
}

export const degreesToRadians = Math.PI / 180;
export const normalizeCadAngle = (degrees: number) => ((degrees % 360) + 360) % 360;

export function arcPoint(arc: CadArcGeometry, angle: number): CadPoint {
  return { x: arc.radius * Math.cos(angle * degreesToRadians),
    y: -(arc.radiusY ?? arc.radius) * Math.sin(angle * degreesToRadians) };
}

/** Endpoints and the actual projection extrema of the visible sweep. */
export function arcExtrema(arc: CadArcGeometry, rotation = 0): number[] {
  const { radius, startAngle, endAngle } = arc, ry = arc.radiusY ?? radius;
  const c = Math.cos(rotation), s = Math.sin(rotation);
  const x = Math.atan2(ry * s, radius * c) / degreesToRadians;
  const y = Math.atan2(-ry * c, radius * s) / degreesToRadians;
  const angles = [startAngle, endAngle];
  for (const candidate of [x, x + 180, y, y + 180]) {
    const delta = normalizeCadAngle(candidate - startAngle);
    if (delta <= endAngle - startAngle) angles.push(startAngle + delta);
  }
  return angles;
}

export function arcBearingSweep(arc: CadArcGeometry): number {
  const start = arcPoint(arc, arc.startAngle), end = arcPoint(arc, arc.endAngle);
  return normalizeCadAngle((Math.atan2(-end.y, end.x) - Math.atan2(-start.y, start.x)) / degreesToRadians);
}

/** Refine the closest point on the visible ellipse in its own coordinates. */
export function closestArcParameter(point: CadPoint, arc: CadArcGeometry): { angle: number; distance: number } {
  const steps = 48, step = (arc.endAngle - arc.startAngle) / steps;
  const distance = (angle: number) => {
    const candidate = arcPoint(arc, angle);
    return Math.hypot(candidate.x - point.x, candidate.y - point.y);
  };
  if ((arc.radiusY ?? arc.radius) === arc.radius) {
    const param = normalizeCadAngle(Math.atan2(-point.y, point.x) / degreesToRadians - arc.startAngle);
    if (param <= arc.endAngle - arc.startAngle) return { angle: arc.startAngle + param, distance: Math.abs(Math.hypot(point.x, point.y) - arc.radius) };
    const start = distance(arc.startAngle), end = distance(arc.endAngle);
    return start <= end ? { angle: arc.startAngle, distance: start } : { angle: arc.endAngle, distance: end };
  }
  let angle = arc.startAngle, best = distance(angle);
  for (let i = 1; i <= steps; i++) {
    const candidate = arc.startAngle + i * step, measured = distance(candidate);
    if (measured < best) { angle = candidate; best = measured; }
  }
  let lo = Math.max(arc.startAngle, angle - step), hi = Math.min(arc.endAngle, angle + step);
  for (let i = 0; i < 40; i++) {
    const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3;
    if (distance(a) < distance(b)) hi = b; else lo = a;
  }
  const refined = (lo + hi) / 2, delta = distance(refined);
  return delta < best ? { angle: refined, distance: delta } : { angle, distance: best };
}

/** Recover principal axes from an affine image of u cos(t) + v sin(t).
 * The result uses the canvas convention of counterclockwise CAD parameters. */
export function cadArcFromBasis(u: CadPoint, v: CadPoint, start: number, sweep: number) {
  const scale = Math.max(Math.hypot(u.x, u.y), Math.hypot(v.x, v.y));
  if (!Number.isFinite(scale) || scale === 0) return null;
  const ux = u.x / scale, uy = u.y / scale, vx = v.x / scale, vy = v.y / scale;
  const determinant = ux * vy - uy * vx;
  const difference = ux * ux + uy * uy - vx * vx - vy * vy;
  const twiceDot = 2 * (ux * vx + uy * vy);
  const equalAxes = Math.hypot(difference, twiceDot) <= 64 * Number.EPSILON;
  const phase = equalAxes ? 0 : Math.atan2(twiceDot, difference) / 2;
  const c = Math.cos(phase), s = Math.sin(phase);
  const x = ux * c + vx * s, y = uy * c + vy * s;
  const major = Math.hypot(x, y), minor = Math.abs(determinant) / major;
  // A rank-one projection is a retraced line with no valid ellipse axis.
  if (!(minor > major * 64 * Number.EPSILON)) return null;
  const radius = major * scale, radiusY = (equalAxes ? major : Math.min(minor, major)) * scale;
  const rotation = Math.atan2(y, x);
  const parameter = determinant < 0 ? start - phase : phase - start - sweep;
  const startAngle = normalizeCadAngle(parameter / degreesToRadians);
  return { rotation, radius, radiusY, startAngle, endAngle: startAngle + sweep / degreesToRadians };
}

export function cadArcBounds(arc: CadArcGeometry, center: CadPoint, rotation: number) {
  const c = Math.cos(rotation), s = Math.sin(rotation);
  const points = arcExtrema(arc, rotation).map(angle => {
    const { x, y } = arcPoint(arc, angle);
    return { x: center.x + c * x - s * y, y: center.y + s * x + c * y };
  });
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Exact image of a CAD arc under an affine map from its local coordinates. */
export function affineCadArc(arc: CadArcGeometry, [a, b, c, d, x, y]: VectorMatrix) {
  const { radius, radiusY = radius } = arc;
  const sweep = arc.endAngle - arc.startAngle;
  if (!(radius > 0 && radiusY > 0 && sweep > 0 && sweep < 360)) return null;
  const transformed = cadArcFromBasis({ x: a * radius, y: b * radius }, { x: -c * radiusY, y: -d * radiusY },
    arc.startAngle * degreesToRadians, sweep * degreesToRadians);
  if (!transformed) return null;
  const { rotation, radius: rx, radiusY: ry, startAngle, endAngle } = transformed;
  if (!(endAngle > startAngle && endAngle - startAngle < 360)) return null;
  return { origin: { x, y }, rotation, props: { radius: rx, ...(arc.radiusY === undefined && rx === ry ? {} : { radiusY: ry }), startAngle, endAngle } };
}
