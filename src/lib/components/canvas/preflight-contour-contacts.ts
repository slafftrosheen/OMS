import { lineCubicContacts } from './cad-bezier-intersections';
import { cubicCubicContacts, type CubicIntersectionBudget } from './cad-cubic-intersections';
import { cubicEllipseContacts, ellipseIntersections, lineEllipseIntersections, type SnapEllipse } from './cad-intersections';
import { boundsOverlap, type CutBoundary, type CutSpan } from './cad-cut-topology';
import { dxfEllipsePoint, ellipseTurn, wrapEllipseParameter } from './cad-dxf-ellipse';
import type { CadPoint } from './cad-settings';

type Curve = { points: CadPoint[]; straight: boolean };
type Conic = { ellipse: SnapEllipse; ends: CadPoint[] };
type Span = Curve | Conic;
type Hit = { point: CadPoint; t?: number; u?: number };
export type ContourContact = { point: CadPoint; crossing: boolean; first: number; second: number };

const MM = 1e-6;
const delta = (a: CadPoint, b: CadPoint) => ({ x: a.x - b.x, y: a.y - b.y });
const cross = (a: CadPoint, b: CadPoint) => a.x * b.y - a.y * b.x;
const norm = (a: CadPoint) => Math.hypot(a.x, a.y);
const endpoint = (t: number) => t <= 1e-8 || t >= 1 - 1e-8;

function lineHits(a: Curve, b: Curve): Hit[] {
  const p = a.points[0], q = b.points[0], r = delta(a.points[3], p), s = delta(b.points[3], q);
  const rl = norm(r), sl = norm(s);
  if (!rl || !sl) return [];
  const u = { x: r.x / rl, y: r.y / rl }, v = { x: s.x / sl, y: s.y / sl };
  const det = cross(u, v), offset = delta(q, p);
  if (Math.abs(det) <= 64 * Number.EPSILON) {
    // Shared spans are handled by the existing common-line check. Only a
    // collinear single-endpoint contact belongs in this report.
    if (Math.abs(cross(offset, u)) > 1e-12) return [];
    const start = offset.x * u.x + offset.y * u.y, end = start + s.x * u.x + s.y * u.y;
    const lo = Math.max(0, Math.min(start, end)), hi = Math.min(rl, Math.max(start, end));
    if (Math.abs(hi - lo) > 1e-12) return [];
    const touch = (lo + hi) / 2;
    return [{ point: { x: p.x + u.x * touch, y: p.y + u.y * touch }, t: 0, u: 0 }];
  }
  const along = cross(offset, v) / det, across = cross(offset, u) / det;
  const t = along / rl, w = across / sl;
  if (t < -1e-12 || t > 1 + 1e-12 || w < -1e-12 || w > 1 + 1e-12) return [];
  return [{ point: { x: p.x + u.x * along, y: p.y + u.y * along }, t, u: w }];
}

function tangent(span: Span, point: CadPoint, t: number) {
  if ('ellipse' in span) {
    const { center, rotation, rx, ry } = span.ellipse, c = Math.cos(rotation), s = Math.sin(rotation);
    const { x, y } = delta(point, center);
    const dx = (c * x + s * y) / rx ** 2, dy = (c * y - s * x) / ry ** 2;
    return { x: -dy * c - dx * s, y: -dy * s + dx * c };
  }
  const [a, b, c, d] = span.points, k = 1 - t;
  if (span.straight) return delta(d, a);
  return { x: k * k * (b.x - a.x) + 2 * t * k * (c.x - b.x) + t * t * (d.x - c.x),
    y: k * k * (b.y - a.y) + 2 * t * k * (c.y - b.y) + t * t * (d.y - c.y) };
}

function curveHits(a: Curve, b: Curve, budget: CubicIntersectionBudget): Hit[] {
  if (a.straight && b.straight) return lineHits(a, b);
  if (b.straight) return lineCubicContacts(b.points[0], b.points[3], a.points);
  if (a.straight) return lineCubicContacts(a.points[0], a.points[3], b.points).map(h => ({ point: h.point, t: h.u, u: h.t }));
  return cubicCubicContacts(a.points, b.points, budget);
}

function conicHits(span: Curve, ellipse: SnapEllipse, budget: CubicIntersectionBudget): Hit[] {
  if (!span.straight) return cubicEllipseContacts(span.points, ellipse, budget);
  const a = span.points[0], b = span.points[3], direction = delta(b, a), length = norm(direction);
  return lineEllipseIntersections(a, b, ellipse).map(point => ({
    point, t: ((point.x - a.x) * direction.x + (point.y - a.y) * direction.y) / (length * length),
  }));
}

function contacts(first: CutSpan, second: CutSpan, budget: CubicIntersectionBudget): ContourContact[] {
  const x = Math.min(first.bounds.minX, second.bounds.minX), y = Math.min(first.bounds.minY, second.bounds.minY);
  // A transform to a small frame prevents large model coordinates and narrow
  // arc spans from reaching the snapping solvers' editor-coordinate limits.
  const length = Math.max(first.bounds.maxX - x, second.bounds.maxX - x, first.bounds.maxY - y, second.bounds.maxY - y,
    ...[first, second].map(span => 'ellipse' in span ? Math.hypot(span.ellipse.major.x, span.ellipse.major.y) : 0));
  if (!(length > 0) || !Number.isFinite(length)) return [];
  const local = (p: CadPoint) => ({ x: (p.x - x) / length, y: (p.y - y) / length });
  function spanOf(span: CutSpan): Span {
    if ('points' in span) return { points: span.points.map(local), straight: span.straight };
    const { ellipse } = span, rx = Math.hypot(ellipse.major.x, ellipse.major.y) / length;
    const start = ellipse.interval?.[0] ?? 0;
    const sweep = ellipse.interval ? wrapEllipseParameter(ellipse.interval[1] - start) : ellipseTurn;
    // SnapEllipse uses y-down angles. Reverse the parameter interval to
    // describe the same DXF y-up arc in these model coordinates.
    const from = -(start + sweep) * 180 / Math.PI;
    return { ellipse: { center: local(ellipse.center), rx, ry: rx * ellipse.ratio,
      rotation: Math.atan2(ellipse.major.y, ellipse.major.x), start: from, end: from + sweep * 180 / Math.PI },
      ends: ellipse.interval?.map(t => local(dxfEllipsePoint(ellipse, t))) ?? [] };
  }
  const a = spanOf(first), b = spanOf(second);
  const hits: Hit[] = 'ellipse' in a
    ? 'ellipse' in b ? ellipseIntersections(a.ellipse, b.ellipse, budget).map(point => ({ point }))
      : conicHits(b, a.ellipse, budget).map(h => ({ point: h.point, u: h.t }))
    : 'ellipse' in b ? conicHits(a, b.ellipse, budget) : curveHits(a, b, budget);
  return hits.map(({ point, t, u }) => {
    const atEnd = (span: Span, parameter: number | undefined) => 'ends' in span
      ? span.ends.some(end => norm(delta(end, point)) <= Math.max(MM / length, 1e-12))
      : parameter === undefined || endpoint(parameter);
    const ta = tangent(a, point, t ?? 0), tb = tangent(b, point, u ?? 0);
    const crossing = !atEnd(a, t) && !atEnd(b, u) && Math.abs(cross(ta, tb)) > 1e-8 * norm(ta) * norm(tb);
    return { point: { x: x + point.x * length, y: y + point.y * length }, crossing, first: first.index, second: second.index };
  });
}

/** Contacts between distinct toolpaths, including different contours of one
 * compound. Work and output limits are separate from the self-crossing check. */
export function visitContourContacts(
  paths: readonly { boundary: CutBoundary; key: string }[],
  visit: (a: number, b: number, hit: ContourContact) => void,
): boolean {
  const spans = paths.flatMap(({ boundary }, path) => boundary.spans.map(span => ({ span, path })));
  const crowded = (axis: 'X' | 'Y') => {
    const lo = `min${axis}` as const, hi = `max${axis}` as const;
    let sum = 0, min = Infinity, max = -Infinity;
    for (const { span: { bounds } } of spans) {
      sum += bounds[hi] - bounds[lo]; min = Math.min(min, bounds[lo]); max = Math.max(max, bounds[hi]);
    }
    return sum / (max - min || 1);
  };
  const axis = crowded('X') <= crowded('Y') ? 'X' : 'Y';
  const low = `min${axis}` as const, high = `max${axis}` as const;
  spans.sort((a, b) => a.span.bounds[low] - b.span.bounds[low]);
  const budget: CubicIntersectionBudget = { remaining: 100_000 };
  let comparisons = 250_000;
  const seen = new Set<string>();
  for (const [i, a] of spans.entries()) {
    for (let j = i + 1; j < spans.length && spans[j].span.bounds[low] <= a.span.bounds[high] + MM; j++) {
      if (--comparisons < 0 || budget.remaining < 0 || seen.size >= 25_000) return false;
      const b = spans[j];
      if (a.path === b.path || paths[a.path].key === paths[b.path].key || !boundsOverlap(a.span.bounds, b.span.bounds, MM)) continue;
      const [left, right] = a.path < b.path ? [a, b] : [b, a];
      for (const hit of contacts(left.span, right.span, budget)) {
        const { x, y } = hit.point;
        const key = `${left.path}:${right.path}:${Math.round(x / MM)}:${Math.round(y / MM)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        visit(left.path, right.path, hit);
      }
    }
  }
  return !budget.incomplete;
}
