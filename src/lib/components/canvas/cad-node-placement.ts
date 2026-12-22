import { cubicAt, cubicPoints, mix, type CadBezierNode, type CadContour } from './cad-curves';
import { MAX_CUBIC_CONSTRUCTION_SOURCES, nearestCubicParameter } from './cad-cubic-construction';
import { divisionParameters } from './cad-segment-division';
import type { CadPoint } from './cad-settings';

export interface NodePlacement {
  contourIndex: number;
  nodeIndex: number;
  t: number;
  point: CadPoint;
}

// A pen can send many moves along one edge. Reuse its measured parameter
// while both immutable endpoint records and document tolerance are unchanged.
const halves = new WeakMap<CadBezierNode, { end: CadBezierNode; tolerance: number; t: number }>();
function halfParameter(a: CadBezierNode, b: CadBezierNode, tolerance: number) {
  const cached = halves.get(a);
  if (cached?.end === b && cached.tolerance === tolerance) return cached.t;
  const [t] = divisionParameters(a, b, 'parts', 2, tolerance);
  halves.set(a, { end: b, tolerance, t });
  return t;
}

/** Measure in shape space. Parent transforms are rigid, so the page-space
 * pick radius works here too. Never flatten a curve to pick its parameter. */
export function nearestNodePlacement(contours: CadContour[], query: CadPoint, radius: number,
  midpoint: boolean, tolerance: number): NodePlacement | null {
  if (![query.x, query.y, radius].every(Number.isFinite) || radius <= 0) return null;
  let best: NodePlacement | null = null, distance = radius, candidates = 0;
  for (let ci = 0; ci < contours.length; ci++) {
    const { nodes, closed } = contours[ci];
    for (let i = 0; i < nodes.length - (closed ? 0 : 1); i++) {
      const a = nodes[i], b = nodes[(i + 1) % nodes.length];
      // Reject distant control hulls before allocating points or solving roots.
      const ax = a.x + a.outX, ay = a.y + a.outY, bx = b.x + b.inX, by = b.y + b.inY;
      if (query.x < Math.min(a.x, b.x, ax, bx) - distance || query.x > Math.max(a.x, b.x, ax, bx) + distance ||
          query.y < Math.min(a.y, b.y, ay, by) - distance || query.y > Math.max(a.y, b.y, ay, by) + distance) continue;
      let t: number, point: CadPoint;
      if (a.outX || a.outY || b.inX || b.inY) {
        // An ambiguous pile of overlapping cubics must not stall pen movement.
        if (++candidates > MAX_CUBIC_CONSTRUCTION_SOURCES) return null;
        const points = cubicPoints(a, b);
        t = nearestCubicParameter(query, points);
        point = cubicAt(points, t);
      } else {
        const dx = b.x - a.x, dy = b.y - a.y;
        if (!dx && !dy) continue;
        t = Math.max(0, Math.min(1, ((query.x - a.x) * dx + (query.y - a.y) * dy) / (dx * dx + dy * dy)));
        point = mix(a, b, t);
      }
      const d = Math.hypot(point.x - query.x, point.y - query.y);
      if (d < distance) {
        distance = d;
        best = { contourIndex: ci, nodeIndex: i, t, point };
      }
    }
  }
  if (!best || !(best.t > 0 && best.t < 1)) return null;
  const nodes = contours[best.contourIndex].nodes;
  const a = nodes[best.nodeIndex], b = nodes[(best.nodeIndex + 1) % nodes.length];
  if (midpoint) {
    // Only measure the winning edge. Halfway along a cubic need not be t=0.5.
    try {
      const t = halfParameter(a, b, tolerance);
      best.t = t;
      best.point = a.outX || a.outY || b.inX || b.inY ? cubicAt(cubicPoints(a, b), t) : mix(a, b, t);
    } catch { return null; }
  }
  // Suppress a second tap on the anchor just created, including at a seam.
  const margin = midpoint ? 1e-9 : radius / 3;
  const { point } = best;
  return [a, b].some(p => Math.hypot(point.x - p.x, point.y - p.y) <= margin) ? null : best;
}
