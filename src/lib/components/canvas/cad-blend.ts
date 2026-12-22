import type { Editor, TLShape } from '@tldraw/tldraw';
import { CAD_PLAN_GEOMETRY_LIMITS, mapContours, mix, type CadContour } from './cad-curves';
import { convertedCurvePaint, shapeCadLocalContours } from './cad-editing';
import { preparePathInterpolation, type MidlineOptions } from './cad-midline';
import { validVectorPaint, type VectorPaint } from './cad-paint';
import { CadOperationError, makeCadPlan, type CadPlannedShape } from './cad-plans';
import { cadMmPerPixel, validCadPoint, type CadSettings } from './cad-settings';
import { sourceCurveResult } from './cad-source-result';
import { paintMetadata } from './cad-vector';
import type { CadEllipseShape } from './shapes/CadShapes';

export const MAX_BLEND_STEPS = 64;
export interface BlendOptions {
  count: number;
  /** A single intermediate can be placed at an exact percentage from A. */
  position?: number;
  spacing?: 'even' | 'first' | 'second';
  swap?: boolean;
  mixColors?: boolean;
  group?: boolean;
}

export function blendFractions({ count, position = 50, spacing = 'even' }: BlendOptions) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_BLEND_STEPS ||
      !['even', 'first', 'second'].includes(spacing)) throw new CadOperationError('geometry');
  if (count === 1) {
    if (!Number.isFinite(position) || position < .01 || position > 99.99) throw new CadOperationError('geometry');
    return [position / 100];
  }
  return Array.from({ length: count }, (_, i) => {
    const t = (i + 1) / (count + 1);
    return spacing === 'first' ? t * t : spacing === 'second' ? 1 - (1 - t) ** 2 : t;
  });
}

const lerp = (a: number, b: number, t: number) => a * (1 - t) + b * t;

function mixRgb(a: string, b: string, t: number) {
  if (a === 'none') return b;
  if (b === 'none') return a;
  return '#' + [1, 3, 5].map(i => {
    const channel = (hex: string) => parseInt(hex.slice(i, i + 2), 16);
    return Math.round(lerp(channel(a), channel(b), t)).toString(16).padStart(2, '0');
  }).join('');
}

/** Interpolate RGB channels independently from opacity. An absent fill or
 * outline fades without introducing a black fringe. Never invent print inks. */
function blendPaint(a: VectorPaint, b: VectorPaint, t: number): VectorPaint {
  if (a.fillInk || b.fillInk || a.strokeInk || b.strokeInk ||
      (a.stroke !== 'none' && b.stroke !== 'none' && !!a.hairline !== !!b.hairline))
    throw new CadOperationError('blend-style');
  const outline = b.stroke === 'none' ? a : b;
  return { ...outline,
    fill: mixRgb(a.fill, b.fill, t), stroke: mixRgb(a.stroke, b.stroke, t),
    fillOpacity: lerp(a.fill === 'none' ? 0 : a.fillOpacity, b.fill === 'none' ? 0 : b.fillOpacity, t),
    strokeOpacity: lerp(a.stroke === 'none' ? 0 : a.strokeOpacity, b.stroke === 'none' ? 0 : b.strokeOpacity, t),
    strokeWidth: a.stroke === 'none' || b.stroke === 'none' ? outline.strokeWidth : lerp(a.strokeWidth, b.strokeWidth, t)
  };
}

function circleSeries(editor: Editor, a: CadEllipseShape, b: CadEllipseShape, tolerance: number) {
  const centre = (shape: CadEllipseShape) => editor.getShapePageTransform(shape)
    .applyToPoint({ x: shape.props.w / 2, y: shape.props.h / 2 });
  const first = centre(a), second = centre(b);
  if (Math.hypot(first.x - second.x, first.y - second.y, a.props.w - b.props.w) <= 1e-8)
    throw new CadOperationError('blend-coincident');
  return (t: number) => {
    const point = mix(first, second, t), local = editor.getPointInParentSpace(b, point);
    const w = lerp(a.props.w, b.props.w, t), x = local.x - w / 2, y = local.y - w / 2;
    if (!validCadPoint({ x, y })) throw new CadOperationError('geometry');
    const props = { w, h: w, color: b.props.color };
    const preview = shapeCadLocalContours(editor, { ...b, props }, tolerance);
    const [contour] = mapContours(preview, p => ({ x: point.x + p.x - w / 2, y: point.y + p.y - w / 2 }));
    return { contour, shape: { type: 'cad-ellipse' as const, x, y, rotation: 0, props } };
  };
}

/** Sources have passed cadSelectedShapes and assertCadMergeContext. Build
 * independent objects in their shared parent and retain both endpoints. */
export function prepareCadBlend(editor: Editor, settings: CadSettings, shapes: TLShape[], curves: CadContour[][],
  toleranceMm: number, matching: MidlineOptions, options: BlendOptions) {
  if (shapes.length !== 2 || curves.some(c => c.length !== 1) || curves[0][0].closed !== curves[1][0].closed)
    throw new CadOperationError('blend-pair');
  const [a, b] = shapes, fractions = blendFractions(options), tolerance = toleranceMm / cadMmPerPixel(settings);
  const [from, to] = shapes.map(shape => convertedCurvePaint(editor, shape));
  if ([from, to].some(p => !validVectorPaint(p) || p.gradient || p.raster || p.clips?.length))
    throw new CadOperationError('blend-pair');
  const circles = (matching.pairing ?? 'auto') === 'auto' && (matching.matching ?? 'auto') === 'auto' &&
    shapes.every(s => s.type === 'cad-ellipse' && (s as CadEllipseShape).props.w === (s as CadEllipseShape).props.h)
    ? circleSeries(editor, a as CadEllipseShape, b as CadEllipseShape, tolerance / 8) : null;
  const pair = circles ? null : preparePathInterpolation(curves[0][0], curves[1][0], tolerance, matching);
  if (pair?.coincident) throw new CadOperationError('blend-coincident');
  if (pair && pair.nodeCount * fractions.length > CAD_PLAN_GEOMETRY_LIMITS.maxNodes) throw new CadOperationError('limit');

  const contours: CadContour[] = [], results: CadPlannedShape[] = [], warnings = new Set<string>();
  const colors = options.mixColors !== false;
  const layer = b.meta.omsProductionLayer;
  let nodes = 0;
  for (const [index, t] of fractions.entries()) {
    const paint = colors ? blendPaint(from, to, t) : to;
    let shape: CadPlannedShape;
    if (circles) {
      const result = circles(t);
      contours.push(result.contour);
      shape = result.shape;
    } else {
      // For a series keep identical sample stations and avoid running the
      // full curve fitter once per copy. Matched cubic spans remain exact.
      const { contour, sampled, fitted } = pair!.at(t, fractions.length === 1);
      if (sampled) warnings.add(fitted ? 'midline-fitted' : 'midline-sampled');
      contours.push(contour);
      shape = sourceCurveResult(editor, b, [contour], 'nonzero', paint);
      delete shape.aboveSourceId;
    }
    nodes += contours.at(-1)!.nodes.length;
    if (nodes > CAD_PLAN_GEOMETRY_LIMITS.maxNodes) throw new CadOperationError('limit');
    shape.opacity = colors ? lerp(a.opacity, b.opacity, t) : b.opacity;
    shape.meta = { omsObjectName: `Blend ${index + 1}`, omsVectorPaint: paintMetadata(paint),
      ...(typeof layer === 'string' ? { omsProductionLayer: layer } : {}) };
    results.push(shape);
  }
  return makeCadPlan(editor, settings, contours, {
    name: 'Blend', sourceIds: [a.id, b.id], reviewContext: curves.flat(), shapes: results,
    placement: { parentId: b.parentId, aboveId: a.index > b.index ? a.id : b.id },
    groupResult: results.length > 1 && options.group !== false, warnings: [...warnings]
  });
}
