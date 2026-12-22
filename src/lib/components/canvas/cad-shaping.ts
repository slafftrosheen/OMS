import ClipperLib from 'clipper-lib';
import type { Editor, TLShape, TLShapeId } from '@tldraw/tldraw';
import { CAD_MAX_COORDINATE, cadMmPerPixel, unitMm, validCadPoint, type CadSettings } from './cad-settings';
import { CAD_FLATTEN_LIMIT, CAD_PLAN_GEOMETRY_LIMITS, flattenContours, mapContours, validContours, type CadContour } from './cad-curves';
import { restoreShapingCurves, shapingSpan, type Polygon, type PolygonPoint } from './cad-shaping-curves';
import { cadSelectedShapes, convertedCurvePaint, shapeCadContours, shapeCadLocalContours } from './cad-editing';
import { transformAppearance } from './cad-appearance';
import { paintMetadata } from './cad-vector';
import { assertCadMergeContext, cadReferencePaintWarnings, sourceCurveResult } from './cad-source-result';
import { makeCadPlan, CadOperationError, type CadPlan, type CadPlannedShape } from './cad-plans';
import { isProductionLayerProtected } from './cad-production-layers';
import { newCadOutlinePaint } from './drawing-outline-defaults';
import { offsetOpenPolyline } from './cad-open-offset';
import { contourSpacingMm, prepareContourSeries, type ContourSeriesOptions } from './cad-contour-series';
import { prepareCadBlend, type BlendOptions } from './cad-blend';
import { prepareMidline, type MidlineMatching, type MidlinePairing } from './cad-midline';
import { prepareCommonTangentPlan, type CommonTangentFamily } from './cad-common-tangents';
import type { CadArcShape, CadEllipseShape } from './shapes/CadShapes';

export const shapingOperations = ['weld', 'trim', 'intersect', 'frontMinusBack', 'backMinusFront', 'simplify', 'boundary', 'offset', 'midline', 'blend', 'commonTangents'] as const;
export type ShapingOperation = typeof shapingOperations[number];

export function isShapingOperation(value: string | undefined): value is ShapingOperation {
  return shapingOperations.some(operation => operation === value);
}

export function isShapingDifference(operation: ShapingOperation): boolean {
  return operation === 'trim' || operation === 'frontMinusBack' || operation === 'backMinusFront';
}

export interface CadShapingOptions {
  operation: ShapingOperation;
  toleranceMm: number;
  offset: number;
  join: 'round' | 'miter' | 'square';
  keepSources: boolean;
  targetId?: string;
  simplifyFrom?: 'front' | 'back';
  keepTrimTarget?: boolean;
  keepTrimCutters?: boolean;
  midlinePairing?: MidlinePairing;
  midlineMatching?: MidlineMatching;
  blend?: BlendOptions;
  series?: ContourSeriesOptions;
  tangentFamily?: CommonTangentFamily;
}
const SCALE = 10000;

function isCircularArc(shape: TLShape) {
  if (shape.type !== 'cad-arc') return false;
  const { radius, radiusY } = (shape as CadArcShape).props;
  return radiusY === undefined || radiusY === radius;
}

function offsetArc(editor: Editor, source: TLShape, distance: number, tolerance: number) {
  const arc = source as CadArcShape;
  const sweep = arc.props.endAngle - arc.props.startAngle;
  if (!(sweep > 0 && sweep < 360) || !(arc.props.radius > 0)) throw new CadOperationError('offset-open');
  // Positive sweep is counterclockwise in CAD coordinates, so left is inward.
  const radius = arc.props.radius - distance;
  if (radius <= 1e-8) throw new CadOperationError('offset-collapse');
  if (radius > CAD_MAX_COORDINATE) throw new CadOperationError('geometry');
  // A transformed circle can have two explicit, equal axes.
  const props = { ...arc.props, radius, ...(arc.props.radiusY === undefined ? {} : { radiusY: radius }) };
  const contours = shapeCadContours(editor, { ...arc, props }, tolerance);
  const shape = {
    type: 'cad-arc' as const, aboveSourceId: arc.id,
    x: arc.x, y: arc.y, rotation: arc.rotation, opacity: arc.opacity, props, meta: arc.meta
  };
  return { contours, shape };
}

function nativeCircle(shape: TLShape) {
  if (shape.type !== 'cad-ellipse') return null;
  const circle = shape as CadEllipseShape;
  return circle.props.w === circle.props.h && circle.props.w > 0 ? circle : null;
}

function concentric(a: CadEllipseShape, b: CadEllipseShape) {
  // Merge context already requires a common parent. Only allow roundoff
  // from rotating the two local top-left corners, never the fit tolerance.
  const center = ({ x, y, rotation, props }: CadEllipseShape) => {
    const r = props.w / 2, c = Math.cos(rotation), s = Math.sin(rotation);
    return { x: x + (c - s) * r, y: y + (s + c) * r };
  };
  const p = center(a), q = center(b);
  const scale = Math.max(1, a.props.w, b.props.w, Math.abs(p.x), Math.abs(p.y), Math.abs(q.x), Math.abs(q.y));
  return Math.hypot(p.x - q.x, p.y - q.y) <= 64 * Number.EPSILON * scale;
}

function circleGeometry(editor: Editor, source: CadEllipseShape, diameter: number, tolerance: number) {
  if (diameter <= 2e-8) throw new CadOperationError('offset-collapse');
  if (!Number.isFinite(diameter) || diameter > CAD_MAX_COORDINATE) throw new CadOperationError('geometry');
  const delta = (diameter - source.props.w) / 2;
  const { rotation, opacity } = source, c = Math.cos(rotation), s = Math.sin(rotation);
  const x = source.x - (c - s) * delta, y = source.y - (s + c) * delta;
  if (!validCadPoint({ x, y })) throw new CadOperationError('geometry');
  const props = { ...source.props, w: diameter, h: diameter };
  const matrix = editor.getShapePageTransform(source);
  const preview = shapeCadLocalContours(editor, { ...source, props }, tolerance);
  const contours = mapContours(preview, p => matrix.applyToPoint({ x: p.x - delta, y: p.y - delta }));
  return { contours, delta, shape: { type: 'cad-ellipse' as const, aboveSourceId: source.id, x, y, rotation, opacity, props } };
}

/** The preview uses cubic spans. Persist a real circle for dimensions,
 * snapping and DXF, with the same centre and artwork in page coordinates. */
function circlePlan(editor: Editor, settings: CadSettings, source: CadEllipseShape, diameter: number,
  tolerance: number, options: Pick<CadPlan, 'sourceIds' | 'removeIds' | 'name' | 'warnings' | 'reviewContext'>) {
  const { contours, shape, delta } = circleGeometry(editor, source, diameter, tolerance);
  const paint = transformAppearance(convertedCurvePaint(editor, source), [1, 0, 0, 1, delta, delta]);
  const sizeMm = diameter * cadMmPerPixel(settings);
  return makeCadPlan(editor, settings, contours, {
    ...options, widthMm: sizeMm, heightMm: sizeMm,
    shapes: [{ ...shape,
      meta: { ...source.meta, omsVectorPaint: paintMetadata(paint) } }]
  });
}

function clip(a: Polygon[], b: Polygon[], operation: number, evenOdd = false, exteriorOnly = false): Polygon[] {
  const engine = new ClipperLib.Clipper();
  engine.StrictlySimple = true;
  engine.AddPaths(a, ClipperLib.PolyType.ptSubject, true);
  if (b.length) engine.AddPaths(b, ClipperLib.PolyType.ptClip, true);
  const result: Polygon[] = [],
    fill = evenOdd ? ClipperLib.PolyFillType.pftEvenOdd : ClipperLib.PolyFillType.pftNonZero;
  if (exteriorOnly) {
    const tree = new ClipperLib.PolyTree();
    if (!engine.Execute(operation, tree, fill, fill)) throw new CadOperationError('geometry');
    // The root's direct children are the outside silhouettes. A positive-area
    // island inside a hole is also enclosed by the outside silhouette.
    return tree.Childs().map((child: { Contour: () => Polygon }) => child.Contour());
  }
  if (!engine.Execute(operation, result, fill, fill)) throw new CadOperationError('geometry');
  return result;
}

/** Subtract only higher-priority solids. Each result keeps the coordinate
 * system and appearance of its own source. Never convert untouched objects. */
function simplifyStack(
  editor: Editor, settings: CadSettings, shapes: TLShape[], sources: CadContour[][],
  solids: Polygon[][], spans: ReturnType<typeof shapingSpan>[], clearance: number,
  toPage: (point: PolygonPoint) => { x: number; y: number }
): CadPlan {
  const context = sources.flat();
  if (!validContours(context, CAD_PLAN_GEOMETRY_LIMITS)) throw new CadOperationError('limit');
  const bounds = solids.map(paths => {
    if (!paths.length) throw new CadOperationError('geometry');
    let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity, size = 0;
    for (const path of paths) for (const { X, Y } of path) {
      left = Math.min(left, X); right = Math.max(right, X);
      bottom = Math.min(bottom, Y); top = Math.max(top, Y); size++;
    }
    return { left, bottom, right, top, size };
  });
  const retainedIds: TLShapeId[] = [], removeIds: TLShapeId[] = [];
  const output: CadPlannedShape[] = [], contours: CadContour[] = [];
  const reviewPieces: NonNullable<CadPlan['reviewPieces']> = [];
  let work = 0, restored = 0, nodes = 0;
  for (const [i, source] of shapes.entries()) {
    const box = bounds[i], cutters: Polygon[] = [];
    // The highest priority object comes last. Ignore disjoint and touching
    // boxes, and bound total clipping work on dense imported selections.
    for (let j = i + 1; j < shapes.length; j++) {
      const other = bounds[j];
      if (other.left >= box.right || other.right <= box.left || other.bottom >= box.top || other.top <= box.bottom) continue;
      work += other.size;
      if (work > CAD_FLATTEN_LIMIT * 8) throw new CadOperationError('limit');
      cutters.push(...solids[j]);
    }
    if (!cutters.length || !clip(solids[i], cutters, ClipperLib.ClipType.ctIntersection).length) {
      retainedIds.push(source.id);
      reviewPieces.push({ id: source.id, contours: sources[i],
        fillRule: (source.props as { fillRule?: string }).fillRule === 'nonzero' ? 'nonzero' : 'evenodd' });
      contours.push(...sources[i]);
      continue;
    }
    if (editor.getBindingsInvolvingShape(source.id).length) throw new CadOperationError('bound');
    removeIds.push(source.id);
    // All solids were normalized separately. Non-zero fill treats overlapping
    // cutters as a union and leaves counters inside compound paths open.
    const remainder = clip(solids[i], cutters, ClipperLib.ClipType.ctDifference);
    if (!remainder.length) continue;
    const result = restoreShapingCurves(remainder, spans, clearance, toPage);
    nodes += result.contours.reduce((n, c) => n + c.nodes.length, 0);
    if (nodes > CAD_PLAN_GEOMETRY_LIMITS.maxNodes || !validContours(result.contours)) throw new CadOperationError('limit');
    reviewPieces.push({ id: source.id, contours: result.contours, fillRule: 'nonzero' });
    restored += result.restored;
    contours.push(...result.contours);
    output.push(sourceCurveResult(editor, source, result.contours, 'nonzero'));
  }
  if (!removeIds.length) throw new CadOperationError('no-overlap');
  return makeCadPlan(editor, settings, contours, {
    name: 'Simplify', reviewPieces, reviewContext: context, sourceIds: shapes.map(s => s.id), removeIds, retainedIds,
    shapes: output, warnings: output.length ? ['curves-approximated', ...(restored ? ['curves-retained'] : [])] : []
  });
}

export function prepareCadShaping(editor: Editor, settings: CadSettings, options: CadShapingOptions): CadPlan {
  const shapes = cadSelectedShapes(editor, true);
  if (options.operation === 'commonTangents') return prepareCommonTangentPlan(editor, settings, shapes, options.tangentFamily ?? 'all');
  const factor = cadMmPerPixel(settings), tolerance = options.toleranceMm;
  if (
    !isShapingOperation(options.operation) ||
    !Number.isFinite(tolerance) ||
    tolerance < 0.001 ||
    tolerance > 1 ||
    !['round', 'miter', 'square'].includes(options.join)
  )
    throw new CadOperationError('geometry');
  if (options.operation === 'blend' && options.blend?.swap) shapes.reverse();
  const series = options.operation === 'offset' ? options.series : undefined;
  const boundary = options.operation === 'boundary';
  const difference = isShapingDifference(options.operation);
  if (!boundary && options.operation !== 'offset' && shapes.length < 2) throw new CadOperationError('selection');
  assertCadMergeContext(shapes, shapes[0]);
  const simplify = options.operation === 'simplify';
  if (simplify && options.simplifyFrom !== undefined && !['front', 'back'].includes(options.simplifyFrom))
    throw new CadOperationError('geometry');
  if (simplify && shapes.some(isProductionLayerProtected)) throw new CadOperationError('locked');
  const ordered = simplify || !!series || options.operation === 'frontMinusBack' || options.operation === 'backMinusFront' || boundary;
  if (ordered) {
    if (new Set(shapes.map(shape => shape.index)).size !== shapes.length) throw new CadOperationError('geometry');
    shapes.sort((a, b) => a.index < b.index ? -1 : a.index > b.index ? 1 : 0);
  }
  if (simplify && options.simplifyFrom === 'back') shapes.reverse();
  const target = options.operation === 'trim' ? shapes.findIndex(s => s.id === options.targetId)
    : options.operation === 'backMinusFront' ? 0 : shapes.length - 1;
  if (target < 0) throw new CadOperationError('selection');
  const reference = shapes[target];
  if ((boundary || series || simplify) && shapes.some(shape => editor.getShapeMask(shape.id) || (shape.meta.omsVectorPaint as { clips?: unknown[] })?.clips?.length))
    throw new CadOperationError('unsupported');
  const sourceCurves = shapes.map(shape => shapeCadContours(editor, shape, tolerance / factor / 8));
  if (options.operation === 'blend') return prepareCadBlend(editor, settings, shapes, sourceCurves, tolerance,
    { pairing: options.midlinePairing, matching: options.midlineMatching }, options.blend ?? { count: 3 });
  const hasOpen = sourceCurves.some(curves => curves.some(curve => !curve.closed));
  const distanceMm = series ? contourSpacingMm(options.offset, settings, series) : options.offset * unitMm(settings.unit);
  if (series && hasOpen && (series.side === 'center' || shapes.length !== 1 || sourceCurves[0].some(path => path.closed)))
    throw new CadOperationError('series-open');
  if (options.operation === 'offset' && (!Number.isFinite(distanceMm) || !distanceMm || Math.abs(distanceMm) > 100_000))
    throw new CadOperationError('geometry');
  const ids = shapes.map(shape => shape.id);
  const removeIds = difference ? ids.filter((_, i) =>
    !(i === target ? options.keepTrimTarget ?? options.keepSources : options.keepTrimCutters ?? options.keepSources))
    : boundary || options.keepSources ? [] : ids;
  if (options.operation === 'midline') {
    if (shapes.length !== 2 || sourceCurves.some(curves => curves.length !== 1))
      throw new CadOperationError('midline-pair');
    const first = nativeCircle(shapes[0]), second = nativeCircle(shapes[1]);
    if (first && second && (options.midlinePairing ?? 'auto') === 'auto' &&
        (options.midlineMatching ?? 'auto') === 'auto' && concentric(first, second)) {
      return circlePlan(editor, settings, second, (first.props.w + second.props.w) / 2, tolerance / factor / 8, {
        sourceIds: ids, removeIds, name: 'CAD midline', reviewContext: sourceCurves.flat(),
        warnings: cadReferencePaintWarnings(editor, shapes, reference)
      });
    }
    const { contour, sampled, fitted } = prepareMidline(sourceCurves[0][0], sourceCurves[1][0], tolerance / factor,
      { pairing: options.midlinePairing, matching: options.midlineMatching });
    return makeCadPlan(editor, settings, [contour], {
      sourceIds: ids, removeIds, name: 'CAD midline', reviewContext: sourceCurves.flat(),
      shapes: [sourceCurveResult(editor, reference, [contour], 'nonzero')],
      warnings: [...(sampled ? [fitted ? 'midline-fitted' : 'midline-sampled'] : []), ...cadReferencePaintWarnings(editor, shapes, reference)]
    });
  }
  if (options.operation === 'offset' && shapes.length === 1) {
    const circle = nativeCircle(reference);
    if (series && circle) return prepareContourSeries(editor, settings, shapes, sourceCurves[0], series, distanceMm, distance => {
      const diameter = circle.props.w + 2 * distance / factor;
      return diameter <= 2e-8 ? null : circleGeometry(editor, circle, diameter, tolerance / factor / 8);
    });
    if (circle) return circlePlan(editor, settings, circle, circle.props.w + 2 * distanceMm / factor, tolerance / factor / 8, {
      sourceIds: ids, removeIds, name: 'CAD offset', reviewContext: sourceCurves.flat(),
      warnings: options.keepSources ? ['sources-overlap'] : []
    });
  }
  if (options.operation === 'offset' && hasOpen) {
    const offsetPolyline = (curves: typeof sourceCurves[number], distance = distanceMm) =>
      curves.map(contour => offsetOpenPolyline(contour, distance / factor, options.join, tolerance / factor));
    if (series) return prepareContourSeries(editor, settings, shapes, sourceCurves[0], series, distanceMm, distance =>
      isCircularArc(reference) ? offsetArc(editor, reference, distance / factor, tolerance / factor / 8) :
        { contours: offsetPolyline(sourceCurves[0], distance) });
    if (shapes.some(isCircularArc)) {
      const results = shapes.map((source, i) => {
        if (isCircularArc(source)) return offsetArc(editor, source, distanceMm / factor, tolerance / factor / 8);
        const contours = offsetPolyline(sourceCurves[i]);
        return { contours, shape: sourceCurveResult(editor, source, contours, 'nonzero') };
      });
      return makeCadPlan(editor, settings, results.flatMap(result => result.contours), {
        sourceIds: ids, removeIds, name: 'CAD offset', shapes: results.map(result => result.shape)
      });
    }
    const contours = sourceCurves.flatMap(curves => offsetPolyline(curves));
    return makeCadPlan(editor, settings, contours, {
      sourceIds: ids, removeIds, name: 'CAD offset',
      shapes: [sourceCurveResult(editor, reference, contours, 'nonzero')],
      warnings: cadReferencePaintWarnings(editor, shapes, reference)
    });
  }
  if (hasOpen) throw new CadOperationError('open');
  let vertices = 0;
  const spans: ReturnType<typeof shapingSpan>[] = [];
  const toClip = (point: { x: number; y: number }) => ({
    x: (point.x - settings.originX) * factor * SCALE,
    y: (settings.originY - point.y) * factor * SCALE
  });
  const toPage = (point: PolygonPoint) => ({
    x: settings.originX + point.X / SCALE / factor,
    y: settings.originY - point.Y / SCALE / factor
  });
  const polygons = shapes.map((shape, i) => {
    const curves = sourceCurves[i];
    const ranges: Array<Array<{ index: number; first: number; last: number }>> = curves.map(() => []);
    const flattened = flattenContours(curves, tolerance / factor / 2, CAD_FLATTEN_LIMIT,
      options.operation === 'offset' ? undefined : (contour, index, first, last) => ranges[contour].push({ index, first, last }));
    const paths = flattened.map((points) =>
      points.map((p) => {
        if (++vertices > CAD_FLATTEN_LIMIT) throw new CadOperationError('limit');
        const point = toClip(p), X = Math.round(point.x), Y = Math.round(point.y);
        if (![X, Y].every((n) => Number.isSafeInteger(n) && Math.abs(n) <= 1e12))
          throw new CadOperationError('geometry');
        return { X, Y };
      })
    );
    paths.forEach((path, ci) => {
      for (const { index, first, last } of ranges[ci]) {
        const samples = path.slice(first, last + 1);
        // flattenContours omits the final duplicate anchor of a closed ring.
        if (last === path.length) samples.push(path[0]);
        spans.push(shapingSpan(curves[ci], index, samples, toClip));
      }
    });
    // Font outlines retain winding-based holes and overlapping glyphs. Other compounds
    // use even-odd holes. Combine the normalized separate solids with non-zero.
    return clip(paths, [], ClipperLib.ClipType.ctUnion, (shape.props as { fillRule?: string }).fillRule !== 'nonzero');
  });
  if (simplify) return simplifyStack(editor, settings, shapes, sourceCurves, polygons, spans, tolerance * SCALE + 2, toPage);
  let result: Polygon[];
  if (difference) {
    const cutters = clip(polygons.filter((_, i) => i !== target).flat(), [], ClipperLib.ClipType.ctUnion);
    result = clip(polygons[target], cutters, ClipperLib.ClipType.ctDifference);
  } else if (options.operation === 'intersect')
    result = polygons
      .slice(1)
      .reduce((a, b) => (a.length ? clip(a, b, ClipperLib.ClipType.ctIntersection) : []), polygons[0]);
  else result = clip(polygons.flat(), [], ClipperLib.ClipType.ctUnion, false, boundary);
  if (options.operation === 'offset') {
    const base = result;
    const offsetAt = (distance: number) => {
      const offset = new ClipperLib.ClipperOffset(2, (tolerance * SCALE) / 4);
      offset.AddPaths(base, {
        round: ClipperLib.JoinType.jtRound, miter: ClipperLib.JoinType.jtMiter, square: ClipperLib.JoinType.jtSquare
      }[options.join], ClipperLib.EndType.etClosedPolygon);
      const output: Polygon[] = [];
      offset.Execute(output, distance * SCALE);
      return output;
    };
    if (series) return prepareContourSeries(editor, settings, shapes, sourceCurves.flat(), series, distanceMm, distance =>
      restoreShapingCurves(offsetAt(distance), [], tolerance * SCALE + 2, toPage), true);
    result = offsetAt(distanceMm);
  }
  if (!result.length) throw new CadOperationError('empty');
  const { contours, restored } = restoreShapingCurves(result, spans, tolerance * SCALE + 2, toPage);
  if (boundary) {
    const outline = sourceCurveResult(editor, reference, contours, 'nonzero', newCadOutlinePaint(editor, settings));
    outline.opacity = 1;
    // This independent cutting curve receives the current outline. Shaping
    // must not copy source-specific identities, material fills or clip masks.
    outline.meta = { omsVectorPaint: outline.meta!.omsVectorPaint, omsObjectName: 'Boundary',
      ...(typeof reference.meta.omsProductionLayer === 'string' ? { omsProductionLayer: reference.meta.omsProductionLayer } : {}) };
    return makeCadPlan(editor, settings, contours, { sourceIds: ids, name: 'Boundary', shapes: [outline],
      fillRule: 'nonzero', warnings: ['curves-approximated', ...(restored ? ['curves-retained'] : [])] });
  }
  return makeCadPlan(editor, settings, contours, {
    sourceIds: ids,
    removeIds,
    name: `CAD ${options.operation}`,
    fillRule: 'nonzero',
    shapes: [sourceCurveResult(editor, reference, contours, 'nonzero')],
    warnings: ['curves-approximated', ...(restored ? ['curves-retained'] : []), ...cadReferencePaintWarnings(editor, shapes, reference),
      ...(removeIds.length < ids.length ? ['sources-overlap'] : [])]
  });
}
