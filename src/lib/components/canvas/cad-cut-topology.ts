import { bernsteinRoots } from './cad-bernstein-roots';
import { contourSegments, cubicAt, curveBounds, splitCubic } from './cad-curves';
import { dxfEllipseBounds, dxfEllipsePoint, ellipseTurn, wrapEllipseParameter, type DxfEllipseGeometry } from './cad-dxf-ellipse';
import type { DxfEntity } from './cad-dxf';
import type { CadPoint } from './cad-settings';

export type CutBounds = { minX: number; minY: number; maxX: number; maxY: number };
export type CutSpan = { index: number; bounds: CutBounds } & (
  { points: CadPoint[]; straight: boolean } | { ellipse: DxfEllipseGeometry }
);
export interface CutBoundary {
  bounds: CutBounds;
  spans: CutSpan[];
  sample: CadPoint;
}
export interface ContainmentBudget { remaining: number; exhausted?: boolean }

const CLEARANCE = 1e-6;

function pointBounds(points: CadPoint[]): CutBounds {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const { x, y } of points) {
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  return { minX, minY, maxX, maxY };
}

function conic(entity: DxfEntity): DxfEllipseGeometry | null {
  if (entity.type === 'ellipse') return entity;
  if (entity.type !== 'circle' && entity.type !== 'arc') return null;
  return { center: entity.center, major: { x: entity.radius, y: 0 }, ratio: 1,
    ...(entity.type === 'arc' ? { interval: [entity.start * Math.PI / 180, entity.end * Math.PI / 180] } : {}) };
}

export function cutBounds(entity: DxfEntity): CutBounds {
  if (entity.type === 'polyline') return pointBounds(entity.points);
  if (entity.type === 'spline') {
    const { x, y, w, h } = curveBounds([entity.contour]);
    return { minX: x, minY: y, maxX: x + w, maxY: y + h };
  }
  return dxfEllipseBounds(conic(entity)!);
}

function curveSpan(points: CadPoint[], straight: boolean, index: number): CutSpan {
  return { points, straight, index, bounds: pointBounds(points) };
}
function conicSpan(ellipse: DxfEllipseGeometry, index = 0): CutSpan {
  return { ellipse, index, bounds: dxfEllipseBounds(ellipse) };
}
export function cutBoundary(entity: DxfEntity): CutBoundary {
  const bounds = cutBounds(entity);
  if (entity.type === 'polyline') {
    const { points, closed } = entity;
    const spans = points.slice(0, closed ? points.length : -1).map((a, i) => {
      const b = points[(i + 1) % points.length];
      return curveSpan([a, a, b, b], true, i);
    });
    return { bounds, spans, sample: points[0] };
  }
  if (entity.type === 'spline') {
    const spans = [...contourSegments(entity.contour)].map((points, i) => {
      const [a, b, c, d] = points;
      return curveSpan(points, a.x === b.x && a.y === b.y && c.x === d.x && c.y === d.y, i);
    });
    return { bounds, spans, sample: entity.contour.nodes[0] };
  }
  const ellipse = conic(entity)!;
  return { bounds, spans: [conicSpan(ellipse)], sample: dxfEllipsePoint(ellipse, ellipse.interval?.[0] ?? 0) };
}

export const boundsOverlap = (a: CutBounds, b: CutBounds, margin = 0) =>
  a.minX <= b.maxX + margin && b.minX <= a.maxX + margin && a.minY <= b.maxY + margin && b.minY <= a.maxY + margin;

export const boundsStrictlyInside = (inner: CutBounds, outer: CutBounds) =>
  inner.minX > outer.minX + CLEARANCE && inner.minY > outer.minY + CLEARANCE &&
  inner.maxX < outer.maxX - CLEARANCE && inner.maxY < outer.maxY - CLEARANCE;

function pointInEllipse(ellipse: DxfEllipseGeometry, point: CadPoint) {
  const { center, major, ratio } = ellipse, radius = Math.hypot(major.x, major.y);
  const c = major.x / radius, s = major.y / radius, x = point.x - center.x, y = point.y - center.y;
  return Math.hypot((c * x + s * y) / radius, (c * y - s * x) / (radius * ratio)) < 1;
}

// A horizontal ray crosses each monotone span once at most. The half-open
// endpoint rule counts a vertex once and a curve touching the ray zero times.
function rayHits(span: Extract<CutSpan, { points: CadPoint[] }>, p: CadPoint) {
  const { points, bounds, straight } = span;
  if (p.y < bounds.minY || p.y >= bounds.maxY || p.x >= bounds.maxX) return 0;
  if (straight) {
    const [a, , , b] = points;
    return (a.y > p.y) !== (b.y > p.y) && a.x + (b.x - a.x) * (p.y - a.y) / (b.y - a.y) > p.x ? 1 : 0;
  }
  const [a, b, c, d] = points.map(point => point.y - p.y);
  const ends = [0, ...bernsteinRoots([b - a, c - b, d - c]).filter(t => t > 0 && t < 1), 1];
  const above = (t: number) => {
    const k = 1 - t;
    return k ** 3 * a + 3 * k * k * t * b + 3 * k * t * t * c + t ** 3 * d > 0;
  };
  let hits = 0;
  for (let i = 1; i < ends.length; i++) {
    let lo = ends[i - 1], hi = ends[i];
    const startsAbove = above(lo);
    if (startsAbove === above(hi)) continue;
    for (let step = 0; step < 48; step++) {
      const mid = (lo + hi) / 2;
      if (above(mid) === startsAbove) lo = mid; else hi = mid;
    }
    if (cubicAt(points, (lo + hi) / 2).x > p.x) hits++;
  }
  return hits;
}

function spend(budget: ContainmentBudget) {
  if (budget.remaining-- > 0) return true;
  budget.exhausted = true;
  return false;
}

function spanSize(span: CutSpan) {
  const { minX, minY, maxX, maxY } = span.bounds;
  return Math.max(maxX - minX, maxY - minY);
}
function halve(span: CutSpan): [CutSpan, CutSpan] {
  if ('points' in span) {
    const [a, b] = splitCubic(span.points, 0.5);
    return [curveSpan(a, span.straight, span.index), curveSpan(b, span.straight, span.index)];
  }
  const { ellipse } = span;
  const start = ellipse.interval?.[0] ?? 0;
  const end = start + (ellipse.interval ? wrapEllipseParameter(ellipse.interval[1] - start) : ellipseTurn);
  const mid = (start + end) / 2;
  return [conicSpan({ ...ellipse, interval: [start, mid] }), conicSpan({ ...ellipse, interval: [mid, end] })];
}

// Cubic control hulls and analytic arc bounds enclose the entire span. A
// tangent, coincident segment or near-edge ambiguity cannot prove separation.
function separated(a: CutSpan, b: CutSpan, budget: ContainmentBudget, depth = 0): boolean {
  if (!spend(budget)) return false;
  if (!boundsOverlap(a.bounds, b.bounds, CLEARANCE)) return true;
  const sizeA = spanSize(a), sizeB = spanSize(b);
  if (depth >= 60 || Math.max(sizeA, sizeB) <= CLEARANCE) return false;
  if (sizeA >= sizeB) return halve(a).every(piece => separated(piece, b, budget, depth + 1));
  return halve(b).every(piece => separated(a, piece, budget, depth + 1));
}

/** The inner boundary is connected. One point inside a simple outer outline
 * plus strict separation of the full boundaries proves it stays inside. */
export function containsCutBoundary(inner: CutBoundary, outer: CutBoundary, budget: ContainmentBudget): boolean {
  if (!boundsStrictlyInside(inner.bounds, outer.bounds)) return false;
  const first = outer.spans[0];
  if (!first) return false;
  if ('ellipse' in first) {
    if (!pointInEllipse(first.ellipse, inner.sample)) return false;
  } else {
    let hits = 0;
    for (const span of outer.spans) {
      if (!spend(budget)) return false;
      if ('points' in span) hits += rayHits(span, inner.sample);
    }
    if (!(hits % 2)) return false;
  }
  return inner.spans.every(a => outer.spans.every(b => separated(a, b, budget)));
}
