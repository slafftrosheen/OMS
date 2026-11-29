import { cubicAt } from './cad-curves';
import { lineCubicContacts } from './cad-bezier-intersections';
import { cubicCubicContacts, type CubicIntersectionBudget } from './cad-cubic-intersections';
import type { CadPoint } from './cad-settings';

type Span = {
  index: number; points: CadPoint[]; linear: boolean;
  minX: number; maxX: number; minY: number; maxY: number;
};
type Finding = 'crossing' | 'contact';
type Visit = (first: number, second: number, location: CadPoint, kind: Finding) => void;

const subtract = (a: CadPoint, b: CadPoint) => ({ x: a.x - b.x, y: a.y - b.y });
const cross = (a: CadPoint, b: CadPoint) => a.x * b.y - a.y * b.x;
const inside = (t: number) => t > 64 * Number.EPSILON && t < 1 - 64 * Number.EPSILON;

function spanOf(points: CadPoint[], index: number): Span | null {
  const [a, b, c, d] = points;
  const minX = Math.min(a.x, b.x, c.x, d.x), maxX = Math.max(a.x, b.x, c.x, d.x);
  const minY = Math.min(a.y, b.y, c.y, d.y), maxY = Math.max(a.y, b.y, c.y, d.y);
  if (maxX === minX && maxY === minY) return null;
  const chord = subtract(d, a), squared = chord.x ** 2 + chord.y ** 2;
  const onChord = (point: CadPoint) => {
    const v = subtract(point, a), projection = v.x * chord.x + v.y * chord.y;
    return Math.abs(cross(v, chord)) <= 32 * Number.EPSILON * squared && projection >= 0 && projection <= squared;
  };
  return { index, points, linear: squared > 0 && onChord(b) && onChord(c), minX, maxX, minY, maxY };
}

function lineCrossing(a: CadPoint[], b: CadPoint[]) {
  const p = subtract(a[3], a[0]), q = subtract(b[3], b[0]), det = cross(p, q);
  if (Math.abs(det) <= 32 * Number.EPSILON * (Math.abs(p.x * q.y) + Math.abs(p.y * q.x))) return;
  const v = subtract(b[0], a[0]), t = cross(v, q) / det, u = cross(v, p) / det;
  if (t >= -1e-14 && t <= 1 + 1e-14 && u >= -1e-14 && u <= 1 + 1e-14)
    return { t, u, point: { x: a[0].x + t * p.x, y: a[0].y + t * p.y } };
}

/** A non-collinear cubic has at most one proper self-intersection.
 * After factoring (t-u) from P(t)-P(u), solve for t+u and t²+tu+u². */
function singleCubicCrossing(points: CadPoint[]): CadPoint | undefined {
  const d0 = subtract(points[1], points[0]), d1 = subtract(points[2], points[1]), d2 = subtract(points[3], points[2]);
  const a = { x: d2.x - 2 * d1.x + d0.x, y: d2.y - 2 * d1.y + d0.y };
  const b = { x: 3 * (d1.x - d0.x), y: 3 * (d1.y - d0.y) }, c = { x: 3 * d0.x, y: 3 * d0.y };
  const det = cross(a, b);
  if (Math.abs(det) <= 32 * Number.EPSILON * (Math.abs(a.x * b.y) + Math.abs(a.y * b.x))) return;
  const sum = cross(c, a) / det, h = cross(b, c) / det;
  const discriminant = 4 * h - 3 * sum * sum;
  if (discriminant <= 64 * Number.EPSILON * (4 * Math.abs(h) + 3 * sum * sum)) return;
  const gap = Math.sqrt(discriminant), t = (sum - gap) / 2, u = (sum + gap) / 2;
  if (!inside(t) || !inside(u)) return;
  const first = cubicAt(points, t), second = cubicAt(points, u);
  const magnitude = Math.max(...points.flatMap(p => [Math.abs(p.x), Math.abs(p.y)]));
  if (Math.hypot(first.x - second.x, first.y - second.y) <= 128 * Number.EPSILON * magnitude) return first;
}

function tangent(points: CadPoint[], t: number): CadPoint {
  const [a, b, c, d] = points, s = 1 - t;
  return {
    x: s * s * (b.x - a.x) + 2 * s * t * (c.x - b.x) + t * t * (d.x - c.x),
    y: s * s * (b.y - a.y) + 2 * s * t * (c.y - b.y) + t * t * (d.y - c.y),
  };
}

/** A split at a crossing must leave the finding in place. Use the outgoing
 * segment as the owner of an interior node, then check whether the four local
 * branches alternate around the contact. This excludes a vertex that merely
 * touches a path and reverses, and an open endpoint landing on another span. */
function vertexBranches(segments: CadPoint[][], index: number, closed: boolean) {
  const previous = segments[index - 1] ?? (closed ? segments.at(-1) : null);
  if (!previous) return [];
  const [a, b, c] = previous, [p, q, r, end] = segments[index];
  const direction = (controls: CadPoint[]) => controls.map(point => subtract(point, p)).find(v => v.x !== 0 || v.y !== 0);
  const incoming = direction([c, b, a]), outgoing = direction([q, r, end]);
  return incoming && outgoing ? [incoming, outgoing] : [];
}

function reportPair(segments: CadPoint[][], closed: boolean, first: Span, second: Span, t: number, u: number, point: CadPoint, visit: Visit) {
  const interior = inside(t) && inside(u);
  const atNode = (parameter: number) => parameter >= -1e-14 && parameter <= 64 * Number.EPSILON;
  // The same node occurs at the end of the previous segment. Only its start
  // owns the finding. Distinct contour endpoints do not define a through-cut.
  if (!interior && ((!inside(t) && !atNode(t)) || (!inside(u) && !atNode(u)))) return;
  const axis = (span: Span, parameter: number) => span.linear ? subtract(span.points[3], span.points[0]) : tangent(span.points, parameter);
  let kind: Finding = 'crossing';
  if (interior) {
    const left = axis(first, t), right = axis(second, u);
    const size = Math.hypot(left.x, left.y) * Math.hypot(right.x, right.y);
    if (Math.abs(cross(left, right)) <= 1e-8 * size) kind = 'contact';
  } else {
    const branches = (span: Span, parameter: number) => {
      if (atNode(parameter)) return vertexBranches(segments, span.index, closed);
      const v = axis(span, parameter);
      return [v, { x: -v.x, y: -v.y }];
    };
    const left = branches(first, t), right = branches(second, u);
    if (left.length !== 2 || right.length !== 2) return;
    const parallel = (a: CadPoint, b: CadPoint) =>
      Math.abs(cross(a, b)) <= 1e-8 * Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y);
    const smooth = ([a, b]: CadPoint[]) => a.x * b.x + a.y * b.y < 0 && parallel(a, b);
    if (smooth(left) && smooth(right) && parallel(left[0], right[0])) kind = 'contact';
    else {
      const rays = [left, right].flatMap((branch, side) =>
        branch.filter(v => v.x !== 0 || v.y !== 0).map(v => ({ side, angle: Math.atan2(v.y, v.x) })));
      if (rays.length !== 4) return;
      rays.sort((a, b) => a.angle - b.angle);
      if (rays.some((ray, i) => {
        const next = rays[(i + 1) % 4];
        return next.side === ray.side || (next.angle - ray.angle + 2 * Math.PI) % (2 * Math.PI) < 1e-8;
      })) return;
    }
  }
  visit(Math.min(first.index, second.index), Math.max(first.index, second.index), point, kind);
}

function curvePair(segments: CadPoint[][], closed: boolean, first: Span, second: Span, budget: CubicIntersectionBudget, visit: Visit) {
  // Normalizing the physical geometry keeps all calibrated drawing sizes inside
  // the snapping solver's page-coordinate limits.
  const minX = Math.min(first.minX, second.minX), minY = Math.min(first.minY, second.minY);
  const scale = Math.max(Math.max(first.maxX, second.maxX) - minX, Math.max(first.maxY, second.maxY) - minY);
  const local = (p: CadPoint) => ({ x: (p.x - minX) / scale, y: (p.y - minY) / scale });
  const a = first.points.map(local), b = second.points.map(local);
  const hits = second.linear ? lineCubicContacts(b[0], b[3], a) : cubicCubicContacts(a, b, budget);
  for (const { t, u } of hits) {
    reportPair(segments, closed, first, second, t, u, cubicAt(first.points, t), visit);
  }
}

/** Sweep the less crowded axis. A nonconstant Bézier coordinate is strictly
 * inside its control bounds for 0<t<1, so boxes meeting only at an extremity
 * cannot contain an interior/interior crossing. This also excludes ordinary
 * joins without discarding genuine interior intersections of adjacent curves. */
export function visitSelfCrossings(segments: CadPoint[][], budget: CubicIntersectionBudget, visit: Visit, closed = false): boolean {
  const spans: Span[] = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, widths = 0, heights = 0;
  for (const [index, points] of segments.entries()) {
    const span = spanOf(points, index);
    if (!span) continue;
    if (!span.linear) {
      const loop = singleCubicCrossing(points);
      if (loop) visit(index, index, loop, 'crossing');
    }
    spans.push(span);
    minX = Math.min(minX, span.minX); maxX = Math.max(maxX, span.maxX);
    minY = Math.min(minY, span.minY); maxY = Math.max(maxY, span.maxY);
    widths += span.maxX - span.minX; heights += span.maxY - span.minY;
  }
  const sweepX = widths / (maxX - minX || 1) <= heights / (maxY - minY || 1);
  const low = sweepX ? 'minX' : 'minY', high = sweepX ? 'maxX' : 'maxY';
  const otherLow = sweepX ? 'minY' : 'minX', otherHigh = sweepX ? 'maxY' : 'maxX';
  const noInterior = (a: Span, b: Span, lo: 'minX' | 'minY', hi: 'maxX' | 'maxY') =>
    (a[hi] <= b[lo] || b[hi] <= a[lo]) && (a[lo] !== b[lo] || a[hi] !== b[hi]);
  spans.sort((a, b) => a[low] - b[low]);
  for (let i = 0; i < spans.length; i++) {
    const a = spans[i];
    for (let j = i + 1; j < spans.length && spans[j][low] <= a[high]; j++) {
      if (budget.remaining <= 0) return false;
      budget.remaining--;
      const b = spans[j];
      if (b[otherLow] > a[otherHigh] || b[otherHigh] < a[otherLow]) continue;
      const separation = Math.abs(a.index - b.index);
      const adjacent = separation === 1 || closed && separation === segments.length - 1;
      if (adjacent && (noInterior(a, b, low, high) || noInterior(a, b, otherLow, otherHigh))) continue;
      if (a.linear && b.linear) {
        const hit = lineCrossing(a.points, b.points);
        if (hit) reportPair(segments, closed, a, b, hit.t, hit.u, hit.point, visit);
      } else if (a.linear) curvePair(segments, closed, b, a, budget, visit);
      else curvePair(segments, closed, a, b, budget, visit);
    }
  }
  return !budget.incomplete;
}
