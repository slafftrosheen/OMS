import type { VectorMatrix } from './cad-appearance';
import { CAD_MAX_COORDINATE } from './cad-limits';
import { CadOperationError } from './cad-plans';

/** Exact axis-aligned extents of the affine image of an ellipse in the box (0,0,w,h). */
export function affineEllipseBounds(w: number, h: number, [a, b, c, d, e, f]: VectorMatrix) {
  const rx = w / 2, ry = h / 2;
  const x = e + a * rx + c * ry, y = f + b * rx + d * ry;
  const dx = Math.hypot(a * rx, c * ry), dy = Math.hypot(b * rx, d * ry);
  return { x: x - dx, y: y - dy, w: 2 * dx, h: 2 * dy };
}

/** Both input and output poses are in the shape's original coordinate frame.
 * The paint map goes from the original local frame into the new ellipse's local frame. */
export function decomposeSkewEllipse(w: number, h: number, matrix: VectorMatrix) {
  if (!(w > 0 && h > 0 && w <= CAD_MAX_COORDINATE && h <= CAD_MAX_COORDINATE) ||
      !matrix.every(Number.isFinite)) throw new CadOperationError('bounds');
  const [a, b, c, d, e, f] = matrix;
  const rx = w / 2, ry = h / 2;
  const ux = a * rx, uy = b * rx, vx = c * ry, vy = d * ry;
  // The axes of the transformed disk are eigenvectors of B Bᵀ, where the
  // columns of B are the transformed semiaxes. Derive the smaller radius
  // from area to avoid subtracting nearly equal numbers for slender ellipses.
  const xx = ux * ux + vx * vx, yy = uy * uy + vy * vy, xy = ux * uy + vx * vy;
  const major = Math.sqrt((xx + yy + Math.hypot(xx - yy, 2 * xy)) / 2);
  const minor = Math.abs(a * d - b * c) * rx * ry / major;
  if (!(minor > 0 && major > 0 && 2 * major <= CAD_MAX_COORDINATE &&
      Number.isFinite(minor) && 2 * minor <= CAD_MAX_COORDINATE)) throw new CadOperationError('bounds');
  const widthAxisIsMajor = w >= h;
  const nextRx = widthAxisIsMajor ? major : minor, nextRy = widthAxisIsMajor ? minor : major;
  let rotation = Math.atan2(2 * xy, xx - yy) / 2;
  if (!widthAxisIsMajor) rotation += rotation > 0 ? -Math.PI / 2 : Math.PI / 2;
  const cos = Math.cos(rotation), sin = Math.sin(rotation);
  const origin = {
    x: e + ux + vx - (cos * nextRx - sin * nextRy),
    y: f + uy + vy - (sin * nextRx + cos * nextRy),
  };
  const m00 = cos * a + sin * b, m01 = cos * c + sin * d;
  const m10 = cos * b - sin * a, m11 = cos * d - sin * c;
  const paintMatrix: VectorMatrix = [m00, m10, m01, m11,
    nextRx - m00 * rx - m01 * ry, nextRy - m10 * rx - m11 * ry];
  return { w: 2 * nextRx, h: 2 * nextRy, rotation, origin, paintMatrix };
}
