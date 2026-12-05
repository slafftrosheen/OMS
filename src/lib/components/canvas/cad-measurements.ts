import type { CubicSpline2d, Editor, TLShape } from '@tldraw/tldraw';
import { arcBearingSweep, degreesToRadians, type CadArcGeometry } from './cad-arc-geometry';
import { contourSegments } from './cad-curves';
import { cubicLength, ellipseLength, ellipticArcLength, type CurveLengthBudget } from './cad-curve-length';
import { cadShapeIsClipped, cadShapeHasCuttingClip, cadShapeHasNonCuttingRaster } from './cad-dxf';
import { shapeCadLocalContours } from './cad-editing';
import { cadMmPerPixel, type CadSettings } from './cad-settings';
import { angularDimensionPoints, straightDimensionEdge } from './cad-dimension-links';

export { cubicLength } from './cad-curve-length';

function emptyLengths() {
  return { perimeter: 0, openLength: 0, open: 0, closed: 0, perimeterApproximate: false, openLengthApproximate: false };
}

interface ShapeMeasurement extends ReturnType<typeof emptyLengths> {
  radius?: number;
  sweep?: number;
  angleCandidate?: boolean;
}

function localLengths(editor: Editor, shape: TLShape, tolerance: number, budget: CurveLengthBudget): ShapeMeasurement {
  const p = shape.props as Record<string, any>;
  const result: ShapeMeasurement = emptyLengths();
  if (shape.type === 'cad-arc') {
    const arc = shape.props as CadArcGeometry;
    const { radius, radiusY = radius, startAngle, endAngle } = arc;
    const sweep = endAngle - startAngle, circular = radiusY === radius;
    if (!(radius > 0 && radiusY > 0 && sweep > 0 && sweep < 360)) throw new Error('measurement-invalid');
    const length = circular ? radius * sweep * degreesToRadians
      : ellipticArcLength(radius, radiusY, startAngle * degreesToRadians, endAngle * degreesToRadians, tolerance, budget);
    return { ...result, openLength: length, open: 1, openLengthApproximate: !circular,
      radius: circular ? radius : undefined, sweep: circular ? sweep : arcBearingSweep(arc) };
  }
  if (shape.type === 'cad-ellipse' || shape.type === 'geo' && p.geo === 'ellipse' && !p.text?.trim()) {
    const native = shape.type === 'geo';
    const rx = (native ? Math.max(1, p.w) : p.w) / 2;
    const ry = (native ? Math.max(1, p.h + (p.growY ?? 0)) : p.h) / 2;
    if (!(rx > 0 && ry > 0)) throw new Error('measurement-invalid');
    const circle = Math.abs(rx - ry) < 1e-9;
    return { ...result, perimeter: circle ? 2 * Math.PI * rx : ellipseLength(rx, ry, tolerance, budget),
      closed: 1, perimeterApproximate: !circle, radius: circle ? rx : undefined };
  }
  if (shape.type === 'line' && p.spline === 'cubic') {
    const { segments } = editor.getShapeGeometry(shape) as CubicSpline2d;
    if (!segments?.length) throw new Error('measurement-invalid');
    for (const { a, b, c, d } of segments) result.openLength += cubicLength([a, b, c, d], tolerance / segments.length, budget);
    return { ...result, open: 1, openLengthApproximate: true };
  }

  // Stored CAD dimensions include scaling. Parent transforms add translation
  // and rotation only, so local curves retain their physical length.
  const contours = shapeCadLocalContours(editor, shape);
  const segments = contours.reduce((sum, c) => sum + c.nodes.length - (c.closed ? 0 : 1), 0);
  const segmentTolerance = tolerance / segments;
  for (const contour of contours) {
    let length = 0;
    for (const segment of contourSegments(contour)) length += cubicLength(segment, segmentTolerance, budget);
    const curved = contour.nodes.some((n, i) =>
      ((contour.closed || i > 0) && (n.inX || n.inY)) ||
      ((contour.closed || i < contour.nodes.length - 1) && (n.outX || n.outY)));
    if (contour.closed) {
      result.perimeter += length;
      result.closed++;
      result.perimeterApproximate ||= curved;
    } else {
      result.openLength += length;
      result.open++;
      result.openLengthApproximate ||= curved;
      result.angleCandidate = contours.length === 1 && contour.nodes.length <= 3 && !curved;
    }
  }
  return result;
}

interface CachedMeasurement {
  type: TLShape['type'];
  tolerance: number;
  cost: number;
  value: ShapeMeasurement;
}
type LengthCache = WeakMap<TLShape['props'], CachedMeasurement>;
const editorCaches = new WeakMap<Editor, LengthCache>();

function measureShape(editor: Editor, shape: TLShape, tolerance: number, budget: CurveLengthBudget, cache: LengthCache): ShapeMeasurement {
  // Frame clipping depends on the object's current position and parent.
  if (cadShapeIsClipped(editor, shape) || cadShapeHasCuttingClip(shape) || cadShapeHasNonCuttingRaster(shape))
    throw new Error('measurement-unsupported');
  const cached = cache.get(shape.props);
  if (cached && cached.type === shape.type && cached.tolerance === tolerance) {
    // Keep the same selection limit regardless of which shapes were measured earlier.
    budget.remaining -= cached.cost;
    if (cached.cost > 0 && budget.remaining < 0) throw new Error('measurement-limit');
    return cached.value;
  }
  const initial = budget.remaining;
  const value = localLengths(editor, shape, tolerance, budget);
  if (!Number.isFinite(value.perimeter + value.openLength)) throw new Error('measurement-invalid');
  cache.set(shape.props, { type: shape.type, tolerance, cost: initial - budget.remaining, value });
  return value;
}

export function measureCadSelection(editor: Editor, settings: CadSettings | null) {
  const shapes = [...editor.getShapeAndDescendantIds([...editor.getSelectedShapeIds()])]
    .map(id => editor.getShape(id)).filter((s): s is TLShape => !!s && s.type !== 'group');
  const result = { ...emptyLengths(), length: 0, approximate: false, measured: 0, omitted: 0,
    radius: undefined as number | undefined, sweep: undefined as number | undefined,
    bearing: undefined as number | undefined, cornerAngle: undefined as number | undefined };
  // A total 0.001 mm numerical target (0.001 px for legacy uncalibrated pages).
  const tolerance = (settings ? 0.001 / cadMmPerPixel(settings) : 0.001) / Math.max(1, shapes.length);
  const budget = { remaining: 100000 };
  let cache = editorCaches.get(editor);
  if (!cache) {
    cache = new WeakMap();
    editorCaches.set(editor, cache);
  }
  let measureAngle = shapes.length > 0 && shapes.length <= 2;
  for (const shape of shapes) {
    try {
      const measurement = measureShape(editor, shape, tolerance, budget, cache);
      result.perimeter += measurement.perimeter;
      result.openLength += measurement.openLength;
      result.open += measurement.open;
      result.closed += measurement.closed;
      result.perimeterApproximate ||= measurement.perimeterApproximate;
      result.openLengthApproximate ||= measurement.openLengthApproximate;
      result.measured++;
      measureAngle &&= !!measurement.angleCandidate;
      if (shapes.length === 1) { result.radius = measurement.radius; result.sweep = measurement.sweep; }
    } catch { result.omitted++; }
  }
  result.length = result.perimeter + result.openLength;
  result.approximate = result.perimeterApproximate || result.openLengthApproximate;
  // Bearings and corner angles use the current page transforms, including
  // parent rotation. Large contours do not need another node scan here.
  if (!result.omitted && measureAngle) {
    const corner = angularDimensionPoints(editor, shapes);
    if (corner) result.cornerAngle = Math.abs(corner.angleSweep!) * 180 / Math.PI;
    const edge = shapes.length === 1 && straightDimensionEdge(editor, shapes[0]);
    if (edge && Math.hypot(edge[1].x - edge[0].x, edge[1].y - edge[0].y) >= 1e-6) {
      const angle = -Math.atan2(edge[1].y - edge[0].y, edge[1].x - edge[0].x) * 180 / Math.PI;
      result.bearing = (angle + 360) % 360;
    }
  }
  return result;
}
