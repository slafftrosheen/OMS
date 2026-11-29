import type { TLShape } from '@tldraw/tldraw';
import { CAD_CURVE_NODE_LIMIT, validContours, type CadContour } from './cad-curves';
import { splineContours } from './cad-nurbs';
import { validCadPoint, type CadPoint } from './cad-settings';
import type { CadBezierShape } from './shapes/CadBezierShape';

/** Open uniform cubic with repeated end knots. Two or three controls give
 * the corresponding line or quadratic. DXF import uses this same exact evaluator. */
export function openDrawingBSpline(controls: CadPoint[]): CadContour | null {
  if (controls.length < 2 || controls.length > CAD_CURVE_NODE_LIMIT || !controls.every(validCadPoint)) return null;
  const degree = Math.min(3, controls.length - 1), end = controls.length - degree;
  const knots = Array.from({ length: controls.length + degree + 1 }, (_, i) => Math.max(0, Math.min(end, i - degree)));
  const contour = splineContours(controls, undefined, knots, degree, false, 1).contours[0];
  for (let i = 1; i < contour.nodes.length - 1; i++) contour.nodes[i].mode = 'smooth';
  return validContours([contour]) ? contour : null;
}

export function splineMetadata(controls: CadPoint[]) {
  return { version: 1, controls: controls.map(({ x, y }) => [x, y]) };
}

// A record can arrive from undo, JSON recovery or a different client. Never use
// a stored polygon to overwrite geometry until the regenerated curve agrees.
function matches(controls: CadPoint[], curve: CadContour) {
  const generated = openDrawingBSpline(controls);
  if (!generated || curve.closed || generated.nodes.length !== curve.nodes.length) return false;
  const fields = ['x', 'y', 'inX', 'inY', 'outX', 'outY'] as const;
  // Affine transforms subtract nearby absolute coordinates when rebuilding handles.
  const scale = controls.reduce((m, p) => Math.max(m, Math.abs(p.x), Math.abs(p.y)), 1);
  const epsilon = 64 * Number.EPSILON * scale;
  return generated.nodes.every((node, i) => fields.every(k => Math.abs(node[k] - curve.nodes[i][k]) <= epsilon));
}

const recorded = new WeakMap<CadContour[], { raw: unknown; points: CadPoint[] | null }>();

export function readBSpline(shape: TLShape | undefined): CadPoint[] | null {
  if (shape?.type !== 'cad-bezier' || !shape.meta.omsBSpline) return null;
  const raw = shape.meta.omsBSpline as { version?: unknown; controls?: unknown };
  const contours = (shape as CadBezierShape).props.contours;
  const cached = recorded.get(contours);
  if (cached && cached.raw === raw) return cached.points;
  let points: CadPoint[] | null = null;
  if (contours.length === 1 && !contours[0].closed && raw.version === 1 && Array.isArray(raw.controls)
      && raw.controls.length >= 2 && raw.controls.length <= CAD_CURVE_NODE_LIMIT
      && raw.controls.every(p => Array.isArray(p) && p.length === 2 && typeof p[0] === 'number' && typeof p[1] === 'number')) {
    const parsed = raw.controls.map(([x, y]) => ({ x, y }));
    if (matches(parsed, contours[0])) points = parsed;
  }
  recorded.set(contours, { raw, points });
  return points;
}

const recovered = new WeakMap<CadContour[], CadPoint[] | null>();
/** Unmarked older drawings stored only cubic spans. Invert the clamped
 * uniform basis, and explicitly offer conversion only after a forward check. */
export function recoverBSpline(contours: CadContour[]): CadPoint[] | null {
  if (recovered.has(contours)) return recovered.get(contours)!;
  let result: CadPoint[] | null = null;
  if (contours.length === 1 && !contours[0].closed && contours[0].nodes.length >= 2) {
    const curve = contours[0], nodes = curve.nodes, a = nodes[0], b = nodes[nodes.length - 1];
    const from = { x: a.x, y: a.y }, to = { x: b.x, y: b.y };
    const left = { x: a.x + a.outX, y: a.y + a.outY }, right = { x: b.x + b.inX, y: b.y + b.inY };
    if (nodes.length === 2 && matches([from, to], curve)) result = [from, to];
    if (!result && nodes.length === 2) {
      const quadratic = [from, { x: a.x + 1.5 * a.outX, y: a.y + 1.5 * a.outY }, to];
      if (matches(quadratic, curve)) result = quadratic;
    }
    if (!result && nodes.length + 2 <= CAD_CURVE_NODE_LIMIT) {
      const candidate: CadPoint[] = [from, left];
      for (let j = 1; j < nodes.length - 1; j++) {
        // Blossoming: P(j+1) = b(j-1,j,j+1) = 2*b(j,j,j+1) - b(j,j+1,j+1).
        const start = nodes[j], end = nodes[j + 1];
        candidate.push({ x: 2 * (start.x + start.outX) - (end.x + end.inX),
          y: 2 * (start.y + start.outY) - (end.y + end.inY) });
      }
      candidate.push(right, to);
      if (matches(candidate, curve)) result = candidate;
    }
  }
  recovered.set(contours, result);
  return result;
}
