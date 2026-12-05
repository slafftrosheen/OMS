import type { CadPoint } from './cad-settings';
import type { VectorMatrix } from './cad-appearance';
import { bernsteinRoots } from './cad-bernstein-roots';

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

const QUARTER_HALF_TANGENT = Math.tan(Math.PI / 8);
const NORMAL_ANGLE_EPSILON = 1e-10;
const QUADRANTS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

/** Stationary distances to the original conic, including far-side normals.
 * The point is in local canvas coordinates relative to the ellipse centre. */
export function arcNormalParameters(point: CadPoint, arc: CadArcGeometry): number[] {
  const { radius: rx, radiusY: ry = rx, startAngle, endAngle } = arc;
  const sweep = endAngle - startAngle;
  if (![point.x, point.y, rx, ry, startAngle, endAngle].every(Number.isFinite)
    || rx <= 0 || ry <= 0 || sweep <= 0 || sweep > 360 + NORMAL_ANGLE_EPSILON) return [];

  const results: number[] = [];
  function offer(angle: number) {
    let delta = normalizeCadAngle(angle - startAngle);
    if (360 - delta <= NORMAL_ANGLE_EPSILON) delta = 0;
    if (delta > sweep + NORMAL_ANGLE_EPSILON) return;
    const visible = startAngle + Math.min(delta, sweep);
    if (!results.some(other => Math.abs(visible - other) <= NORMAL_ANGLE_EPSILON)) results.push(visible);
  }
  if (rx === ry) {
    if (Math.hypot(point.x, point.y) <= 64 * Number.EPSILON * rx) return [];
    const angle = Math.atan2(-point.y, point.x) / degreesToRadians;
    offer(angle);
    offer(angle + 180);
    return results;
  }

  // (ellipse - point) · ellipse' = q sin(θ) cos(θ) + a sin(θ) + b cos(θ).
  const scale = Math.max(rx, ry, Math.abs(point.x), Math.abs(point.y));
  const q = ((ry - rx) / scale) * (ry / scale + rx / scale);
  const a = (rx / scale) * (point.x / scale), b = (ry / scale) * (point.y / scale);
  const h = QUARTER_HALF_TANGENT;
  for (const [quadrant, [c, s]] of QUADRANTS.entries()) {
    const stretch = q * (c * c - s * s);
    const sine = a * c - b * s, cosine = a * s + b * c;
    // In a chart centred on this axis, let t = tan((θ - centre)/2).
    // The quartic is cosine * (1 - t⁴) + 2(sine + stretch)t + 2(sine - stretch)t³.
    // These are its Bernstein coefficients on [-tan(π/8), tan(π/8)].
    const even = cosine * (1 - h ** 4), inner = cosine * (1 + h ** 4);
    const linear = 2 * (sine + stretch) * h, cubic = 2 * (sine - stretch) * h ** 3;
    const coefficients = [even - linear - cubic, inner - linear / 2 + cubic / 2, even,
      inner + linear / 2 - cubic / 2, even + linear + cubic];
    if (coefficients.every(value => value > 0) || coefficients.every(value => value < 0)) continue;
    for (const root of bernsteinRoots(coefficients)) {
      const t = h * (2 * root - 1);
      offer(quadrant * 90 + 2 * Math.atan(t) / degreesToRadians);
    }
  }
  return results;
}

/** Compare all interior distance extrema and both visible endpoints. */
export function closestArcParameter(point: CadPoint, arc: CadArcGeometry): { angle: number; distance: number } {
  const distance = (angle: number) => {
    const candidate = arcPoint(arc, angle);
    return Math.hypot(candidate.x - point.x, candidate.y - point.y);
  };
  let angle = arc.startAngle, best = distance(angle);
  for (const candidate of [...arcNormalParameters(point, arc), arc.endAngle]) {
    const measured = distance(candidate);
    if (measured < best) { angle = candidate; best = measured; }
  }
  return { angle, distance: best };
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
