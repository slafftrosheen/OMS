import { arcNormalParameters, arcPoint, closestArcParameter } from './cad-arc-geometry';
import { atom, type Editor, type TLShape, type TLShapeId } from '@tldraw/tldraw';
import { CAD_MAX_COORDINATE, validCadPoint, type CadPoint } from './cad-settings';
import { isCadSnapSuppressed, readCadSnapSettings, type CadSnapSettings } from './cad-snap-settings';
import { curveSnapBounds, isCadSnapTarget, isSnapEllipse, snapEllipseFrame } from './cad-snap-targets';
import { cadSnapCenter, cadSnapGeometry, nearSnapBounds, nearbyCadSpans } from './cad-snap-spans';
import { drawingGuideLine, nearestDrawingGuidePoint, readDrawingGuides, type DrawingGuideGeometry } from './drawing-guides';
import { drawingPageBounds } from './drawing-pages';
import { nearestDrawingPageSnap } from './drawing-page-snap';
import { cubicAt, splitCubic } from './cad-curves';
import { cubicLength } from './cad-curve-length';
import { ellipseTangentPoints, perpendicularSegmentPoint } from './cad-construction-snaps';
import { cubicConstructionPoints, cubicGuideTangentPoints, nearestCubicParameter, MAX_CUBIC_CONSTRUCTION_SOURCES } from './cad-cubic-construction';
import { MAX_SNAP_INTERSECTION_SOURCES, MAX_CUBIC_ELLIPSE_SNAP_PAIRS, MAX_NONCIRCULAR_SNAP_PAIRS, snapIntersections, type SnapIntersectionSource } from './cad-intersections';
import { MAX_CUBIC_CUBIC_SNAP_PAIRS, MAX_CUBIC_CUBIC_SNAP_STEPS } from './cad-cubic-intersections';
export { lineSnapIntersection } from './cad-intersections';

const MAX_ELLIPSE_NORMAL_SOURCES = 64;
const MAX_GUIDE_ARTWORK_PAIRS = 1024;

export type CadSnapKind = 'endpoints' | 'midpoints' | 'centers' | 'quadrants' | 'intersections' | 'perpendicular' | 'tangent' | 'guidelines' | 'page' | 'nearest' | 'grid';
export interface CadSnapResult { point: CadPoint; kind: CadSnapKind; edgeAngle?: number }
/** Gesture-local filters never change the page's saved snap preferences. */
export interface CadSnapQuery {
  settings?: Partial<CadSnapSettings>;
  includeEdgeAngle?: boolean;
  /** A translating guide can touch a curve with its existing orientation. */
  guideNormal?: CadPoint;
  /** A pivot slides along its own guide and accepts only artwork crossings. */
  pivotGuide?: DrawingGuideGeometry;
  excludeIds?: ReadonlySet<TLShapeId>;
  onlyIds?: ReadonlySet<TLShapeId>;
  shapes?: readonly TLShape[];
  /** Captured DOM gestures may not update the editor's native modifier state. */
  enabled?: boolean;
}
const indicators = new WeakMap<Editor, ReturnType<typeof atom<CadSnapResult | null>>>();
export function cadSnapIndicator(editor: Editor) {
  let value = indicators.get(editor);
  if (!value) { value = atom<CadSnapResult | null>('CAD snap target', null); indicators.set(editor, value); }
  return value;
}
export function clearCadSnap(editor: Editor) {
  cadSnapIndicator(editor).set(null);
  // Never remove a native move/resize guide that replaced our point marker.
  if (editor.snaps?.getIndicators().some(value => value.id === 'oms-cad-snap')) editor.snaps.clearIndicators();
}
const distance = (a: CadPoint, b: CadPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const middle = (a: CadPoint, b: CadPoint): CadPoint => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const subtract = (a: CadPoint, b: CadPoint) => ({ x: a.x - b.x, y: a.y - b.y });
export function nearestLinePoint(point: CadPoint, a: CadPoint, b: CadPoint): CadPoint {
  const d = subtract(b, a), size = d.x * d.x + d.y * d.y;
  const t = size ? Math.max(0, Math.min(1, ((point.x - a.x) * d.x + (point.y - a.y) * d.y) / size)) : 0;
  return { x: a.x + d.x * t, y: a.y + d.y * t };
}
export function nearestCubicPoint(point: CadPoint, points: CadPoint[]): CadPoint {
  return cubicAt(points, nearestCubicParameter(point, points));
}
function cubicMidpoint(points: CadPoint[]): CadPoint {
  const budget = { remaining: 20000 }, tolerance = Math.max(0.001, distance(points[0], points[3]) * 1e-6);
  let remaining = cubicLength(points, tolerance, budget) / 2, current = points;
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) {
    const t = (lo + hi) / 2, [a, b] = splitCubic(current), left = cubicLength(a, tolerance, budget);
    if (left < remaining) { remaining -= left; lo = t; current = b; }
    else { hi = t; current = a; }
  }
  return cubicAt(points, (lo + hi) / 2);
}

/** Bound an infinite guide to the cursor neighbourhood. The curve solvers
 * need finite endpoints inside the CAD coordinate range, even near its edge. */
function nearbyGuideSegments(guides: DrawingGuideGeometry[], point: CadPoint, tolerance: number) {
  const segments: Array<{ distance: number; line: Extract<SnapIntersectionSource, { kind: 'line' }> }> = [];
  for (const guide of guides) {
    const { point: origin, normal, along } = drawingGuideLine(guide);
    if (!origin) continue;
    const offset = (point.x - origin.x) * normal.x + (point.y - origin.y) * normal.y;
    if (Math.abs(offset) > tolerance) continue;
    const foot = { x: point.x - offset * normal.x, y: point.y - offset * normal.y };
    let lo = -2 * tolerance, hi = 2 * tolerance;
    for (const axis of ['x', 'y'] as const) {
      if (!along[axis]) continue;
      const a = (-CAD_MAX_COORDINATE - foot[axis]) / along[axis], b = (CAD_MAX_COORDINATE - foot[axis]) / along[axis];
      lo = Math.max(lo, Math.min(a, b));
      hi = Math.min(hi, Math.max(a, b));
    }
    if (lo >= hi) continue;
    const at = (t: number) => ({ x: foot.x + t * along.x, y: foot.y + t * along.y });
    segments.push({ distance: Math.abs(offset), line: { kind: 'line', a: at(lo), b: at(hi) } });
  }
  return segments.sort((a, b) => a.distance - b.distance);
}

/** Geometric snaps are shared by every CAD drawing tool. Discrete targets win
 * over nearest-edge and grid fallback; each category remains independently off. */
export function findCadSnap(editor: Editor, point: CadPoint, exclude: TLShapeId | null, anchor?: CadPoint | null, query: CadSnapQuery = {}): CadSnapResult | null {
  if (!validCadPoint(point) || !(query.enabled ?? (!isCadSnapSuppressed(editor) && editor.user.getIsSnapMode() !== !!editor.inputs.ctrlKey))) return null;
  const settings = { ...readCadSnapSettings(editor), ...query.settings }, tolerance = settings.tolerance / editor.getZoomLevel();
  const { pivotGuide } = query;
  if (pivotGuide) {
    if (!settings.objects || !settings.intersections || !settings.guidelines) return null;
    settings.endpoints = settings.midpoints = settings.centers = settings.quadrants = false;
    settings.nearest = settings.tangent = settings.perpendicular = false;
  }
  const constructionAnchor = anchor && validCadPoint(anchor) ? anchor : null;
  if (!Number.isFinite(tolerance) || tolerance <= 0) return null;
  let best: CadSnapResult | null = null, bestDistance = tolerance;
  const nearestEdges: Array<{ project: () => CadPoint; angle?: number }> = [], intersections: SnapIntersectionSource[] = [];
  let constructionCubics = 0, constructionEllipses = 0;
  const offer = (candidate: CadPoint, kind: CadSnapKind, edgeAngle?: number) => {
    if (!validCadPoint(candidate)) return;
    const delta = distance(point, candidate);
    const edgeAtSamePoint = edgeAngle !== undefined && best && best.kind !== 'endpoints' &&
      best.point.x === candidate.x && best.point.y === candidate.y;
    if (delta <= bestDistance && (!best || delta < bestDistance || edgeAtSamePoint || kind === 'endpoints' && best.kind !== 'endpoints')) {
      best = { point: { x: candidate.x, y: candidate.y }, kind, ...(edgeAngle === undefined ? {} : { edgeAngle }) }; bestDistance = delta;
    }
  };
  const shapes = !settings.objects ? [] : query.shapes ?? (query.onlyIds
    ? [...query.onlyIds].flatMap(id => { const shape = editor.getShape(id); return shape ? [shape] : []; })
    : editor.getCurrentPageShapesSorted());
  for (const shape of shapes) {
    if (shape.id === exclude || query.excludeIds?.has(shape.id) || query.onlyIds && !query.onlyIds.has(shape.id) || !isCadSnapTarget(shape)) continue;
    // Clipped artwork has a different visible boundary. Do not target hidden nodes.
    if (editor.getShapeMask?.(shape.id)) continue;
    const p = shape.props as Record<string, any>;
    const analytic = isSnapEllipse(shape);
    // Native page bounds use sampled vertices and can undershoot a rotated
    // ellipse. Its exact analytic envelope is checked below instead.
    if (!analytic) {
      const bounds = curveSnapBounds(editor, shape);
      if (bounds && !nearSnapBounds(bounds, point, tolerance)) continue;
    }
    const matrix = editor.getShapePageTransform(shape);
    const world = (q: CadPoint) => matrix.applyToPoint(q);
    const offerLocal = (q: CadPoint, kind: CadSnapKind) => offer(world(q), kind);
    const segment = (aa: CadPoint, bb: CadPoint) => {
      if (point.x < Math.min(aa.x, bb.x) - tolerance || point.x > Math.max(aa.x, bb.x) + tolerance ||
          point.y < Math.min(aa.y, bb.y) - tolerance || point.y > Math.max(aa.y, bb.y) + tolerance) return;
      const angle = query.includeEdgeAngle && settings.nearest && distance(aa, bb) > 0
        ? Math.atan2(aa.y - bb.y, bb.x - aa.x) * 180 / Math.PI : undefined;
      if (settings.midpoints) offer(middle(aa, bb), 'midpoints', angle);
      if (settings.perpendicular && constructionAnchor) {
        const foot = perpendicularSegmentPoint(constructionAnchor, aa, bb);
        if (foot) offer(foot, 'perpendicular');
      }
      if (settings.intersections && intersections.length < MAX_SNAP_INTERSECTION_SOURCES) intersections.push({ kind: 'line', a: aa, b: bb });
      if (settings.nearest) nearestEdges.push({ project: () => nearestLinePoint(point, aa, bb), angle });
    };
    const path = (points: CadPoint[], closed: boolean) => {
      if (settings.endpoints) points.forEach(q => offerLocal(q, 'endpoints'));
      for (let i = 0; i < points.length - (closed ? 0 : 1); i++) segment(world(points[i]), world(points[(i + 1) % points.length]));
    };
    if (shape.type === 'cad-bezier' || shape.type === 'cad-path' || shape.type === 'line' && p.spline === 'cubic') {
      const geometry = cadSnapGeometry(editor, shape, matrix);
      if (settings.centers) {
        const center = shape.type === 'line' ? world(editor.getShapeGeometry(shape).bounds.center) : cadSnapCenter(editor, shape, geometry);
        if (center) offer(center, 'centers');
      }
      for (const span of nearbyCadSpans(geometry, point, tolerance)) {
        const { points, localCurve } = span;
        if (settings.endpoints) {
          offer(points[0], 'endpoints'); offer(points[points.length - 1], 'endpoints');
        }
        if (!localCurve) { segment(points[0], points[1]); continue; }
        if (settings.intersections && intersections.length < MAX_SNAP_INTERSECTION_SOURCES) intersections.push({ kind: 'cubic', points });
        if (settings.midpoints) {
          try {
            // Preserve native line insertion handles at t=0.5. CAD uses half the arc length.
            offer(span.midpoint ??= world(shape.type === 'line' ? cubicAt(localCurve, .5) : cubicMidpoint(localCurve)), 'midpoints');
          } catch { /* Bounded integration refuses pathological curves. */ }
        }
        if (constructionAnchor && (settings.perpendicular || settings.tangent) && constructionCubics++ < MAX_CUBIC_CONSTRUCTION_SOURCES) {
          if (settings.perpendicular) for (const candidate of cubicConstructionPoints(constructionAnchor, points, 'perpendicular')) offer(candidate, 'perpendicular');
          if (settings.tangent) for (const candidate of cubicConstructionPoints(constructionAnchor, points, 'tangent')) offer(candidate, 'tangent');
        }
        if (query.guideNormal && settings.tangent && constructionCubics++ < MAX_CUBIC_CONSTRUCTION_SOURCES) {
          for (const contact of cubicGuideTangentPoints(points, query.guideNormal)) offer(contact, 'tangent');
        }
        if (settings.nearest) nearestEdges.push({ project: () => nearestCubicPoint(point, points) });
      }
    } else if (shape.type === 'line') {
      const points = Object.values(p.points) as Array<CadPoint & { index: string }>;
      path(points.sort((a, b) => a.index < b.index ? -1 : a.index > b.index ? 1 : 0), false);
      if (settings.centers) offerLocal(editor.getShapeGeometry(shape).bounds.center, 'centers');
    } else if (shape.type === 'draw' || shape.type === 'highlight') {
      for (const stroke of p.segments) {
        const first = stroke.points[0], last = stroke.points.at(-1);
        if (!first || !last) continue;
        if (settings.endpoints) { offerLocal(first, 'endpoints'); offerLocal(last, 'endpoints'); }
        if (stroke.type === 'straight') segment(world(first), world(last));
      }
      if (settings.centers) offerLocal(editor.getShapeGeometry(shape).bounds.center, 'centers');
    } else if (analytic) {
      const arc = shape.type === 'cad-arc';
      const frame = snapEllipseFrame(shape, matrix);
      if (!nearSnapBounds(frame, point, tolerance)) continue;
      const { cx, cy, rx, ry, center, rotation } = frame;
      const cos = Math.cos(rotation), sin = Math.sin(rotation);
      const relative = (q: CadPoint) => {
        const x = q.x - center.x, y = q.y - center.y;
        return { x: x * cos + y * sin, y: -x * sin + y * cos };
      };
      const start = arc ? p.startAngle : 0, end = arc ? p.endAngle : 360;
      const geometry = { radius: rx, radiusY: ry, startAngle: start, endAngle: end };
      const place = (q: CadPoint) => ({ x: cx + q.x, y: cy + q.y });
      const at = (angle: number) => place(arcPoint(geometry, angle));
      const cursor = relative(point);
      // Within tolerance in page space implies at most this much displacement
      // in unit-circle space. Enclosing a cursor does not use a solver slot.
      const nearOutline = Math.abs(Math.hypot(cursor.x / rx, cursor.y / ry) - 1) <= tolerance / Math.min(rx, ry) + 1e-12;
      if (settings.intersections && intersections.length < MAX_SNAP_INTERSECTION_SOURCES) {
        intersections.push({ kind: 'ellipse', ellipse: { center, rx, ry, rotation, start, end } });
      }
      if (settings.centers) offerLocal({ x: cx, y: cy }, 'centers');
      if (settings.endpoints && arc) { offerLocal(at(start), 'endpoints'); offerLocal(at(end), 'endpoints'); }
      if (settings.midpoints && arc) offerLocal(at((start + end) / 2), 'midpoints');
      if (settings.quadrants) for (let angle = Math.ceil(start / 90) * 90; angle <= end; angle += 90) offerLocal(at(angle), 'quadrants');
      if (settings.tangent && query.guideNormal) {
        // The extrema of the ellipse projected onto the guide normal are its
        // two parallel tangencies. Limit them to the visible sweep on arcs.
        const n = query.guideNormal;
        const nx = n.x * cos + n.y * sin;
        const ny = -n.x * sin + n.y * cos;
        const first = Math.atan2(-ry * ny, rx * nx) * 180 / Math.PI;
        for (const angle of [first, first + 180]) {
          const delta = ((angle - start) % 360 + 360) % 360;
          if (delta <= end - start + 1e-9 || 360 - delta < 1e-9) offerLocal(at(angle), 'tangent');
        }
      }
      if (nearOutline && constructionAnchor && (settings.perpendicular || settings.tangent)) {
        const anchor = relative(constructionAnchor);
        if (settings.perpendicular && (rx === ry || constructionEllipses++ < MAX_ELLIPSE_NORMAL_SOURCES)) {
          for (const angle of arcNormalParameters(anchor, geometry)) {
            const foot = arcPoint(geometry, angle);
            if (distance(foot, anchor) >= 1e-6) offerLocal(place(foot), 'perpendicular');
          }
        }
        if (settings.tangent)
          for (const tangent of ellipseTangentPoints(anchor, { x: 0, y: 0 }, rx, ry, start, end))
            offerLocal(place(tangent), 'tangent');
      }
      if (nearOutline && settings.nearest) nearestEdges.push({ project: () => {
        const nearest = closestArcParameter(cursor, geometry);
        return world(at(nearest.angle));
      } });
    } else if (shape.type === 'geo' && ['rectangle', 'triangle', 'diamond', 'pentagon', 'hexagon', 'octagon', 'star'].includes(p.geo)) {
      const geometry = editor.getShapeGeometry(shape) as any;
      path((geometry.children?.[0] ?? geometry).vertices, true);
      if (settings.centers) offerLocal(geometry.bounds.center, 'centers');
    } else if (shape.type === 'image' || shape.type === 'text') {
      const box = editor.getShapeGeometry(shape).bounds;
      path([{ x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY },
        { x: box.maxX, y: box.maxY }, { x: box.minX, y: box.maxY }], true);
      if (settings.centers) offerLocal(box.center, 'centers');
    }
  }
  let cubicEllipsePairs = 0, cubicPairs = 0, noncircularPairs = 0;
  const cubicBudget = { remaining: MAX_CUBIC_CUBIC_SNAP_STEPS };
  if (!pivotGuide && settings.intersections && bestDistance > 0) for (let i = 0; i < intersections.length; i++) for (let j = i + 1; j < intersections.length; j++) {
    const a = intersections[i], b = intersections[j];
    const cubicEllipse = a.kind === 'cubic' && b.kind === 'ellipse' || a.kind === 'ellipse' && b.kind === 'cubic';
    if (cubicEllipse && cubicEllipsePairs++ >= MAX_CUBIC_ELLIPSE_SNAP_PAIRS) continue;
    if (a.kind === 'cubic' && b.kind === 'cubic' && (cubicPairs++ >= MAX_CUBIC_CUBIC_SNAP_PAIRS || cubicBudget.remaining <= 0)) continue;
    if (a.kind === 'ellipse' && b.kind === 'ellipse' && (a.ellipse.rx !== a.ellipse.ry || b.ellipse.rx !== b.ellipse.ry) &&
        noncircularPairs++ >= MAX_NONCIRCULAR_SNAP_PAIRS) continue;
    for (const intersection of snapIntersections(a, b, cubicBudget)) offer(intersection, 'intersections');
  }
  // Preserve existing landmark and artwork intersection priority. Guide
  // crossings take precedence over a projection, nearest edge or grid.
  if (best) return best;
  const state = settings.guidelines && !pivotGuide ? readDrawingGuides(editor) : null;
  const guides = pivotGuide ? [pivotGuide] : state?.guides;
  if (guides?.length && intersections.length) {
    // Separate budget so a dense set of guides cannot crowd out artwork pairs.
    let remaining = MAX_GUIDE_ARTWORK_PAIRS;
    for (const { line, distance } of nearbyGuideSegments(guides, point, tolerance)) {
      if (distance > bestDistance || remaining <= 0) break;
      for (const source of intersections) {
        if (remaining-- <= 0) break;
        for (const crossing of snapIntersections(line, source)) offer(crossing, 'intersections');
      }
    }
  }
  if (best || pivotGuide) return best;
  if (state) {
    const guide = nearestDrawingGuidePoint(state, point, tolerance);
    if (guide) return { point: guide, kind: 'guidelines' };
  }
  if (settings.page) {
    const page = drawingPageBounds(editor), snap = page && nearestDrawingPageSnap(page, point, tolerance);
    if (snap) return { point: snap.point, kind: 'page' };
  }
  for (const edge of nearestEdges) offer(edge.project(), 'nearest', edge.angle);
  if (best) return best;
  if (settings.grid) offer({ x: Math.round(point.x / settings.gridSpacing) * settings.gridSpacing, y: Math.round(point.y / settings.gridSpacing) * settings.gridSpacing }, 'grid');
  return best;
}

export function snapCadPoint(editor: Editor, point: CadPoint, exclude: TLShapeId | null, anchor?: CadPoint | null, query?: CadSnapQuery): CadPoint {
  const result = findCadSnap(editor, point, exclude, anchor, query);
  if (!result) { clearCadSnap(editor); return { x: point.x, y: point.y }; }
  cadSnapIndicator(editor).set(result);
  editor.snaps?.setIndicators([{ id: 'oms-cad-snap', type: 'points', points: [result.point] }]);
  return result.point;
}

/** Node editing passes local handle positions; targets live in page space. */
export function snapCadHandle(editor: Editor, shape: TLShape, point: CadPoint): CadPoint {
  const matrix = editor.getShapePageTransform(shape);
  return matrix.clone().invert().applyToPoint(snapCadPoint(editor, matrix.applyToPoint(point), shape.id));
}
