import type { Editor, TLShape } from '@tldraw/tldraw';
import { contourSegments, cubicAt, curvePathData, mix, validContours, type CadContour } from './cad-curves';
import { convertedCurvePaint, shapeCadLocalContours } from './cad-editing';
import { assertCadEditable, CadOperationError } from './cad-plans';
import { cadPaintHasFill, cadPaintHasStroke, cadShapePaint } from './cad-shape-appearance';
import { isCadSnapTarget, isSnapEllipse, snapEllipseFrame } from './cad-snap-targets';
import { nearestCubicParameter } from './cad-snap';
import { isProductionLayerHidden, isProductionLayerProtected } from './cad-production-layers';
import { retainCadSourceGroups } from './cad-source-groups';
import { drawingTransaction } from './drawing-commands';
import { paintMetadata } from './cad-vector';
import { validCadPoint, type CadPoint } from './cad-settings';
import { trimBoundsOverlap, trimContourInterval, trimIntersections, trimLineParameter, trimSpan, type TrimReference } from './cad-segment-trim';
import type { CadBezierShape } from './shapes/CadBezierShape';
import type { DimensionSource } from './cad-dimension-links';

type IntersectionReview = { contacts: number[] } | { issue: 'limit' };
type Geometry = { source: TLShape; contours: CadContour[]; spans: ReturnType<typeof trimSpan>[][]; transform: string };
export type TrimIssue = 'protected' | 'filled' | 'unbounded' | 'limit' | 'changed';
export interface SegmentTrimReview {
  source: TLShape;
  scene: TLShape[];
  contours: CadContour[];
  removed: string;
  transform: string;
}
const isTrimVector = (shape: TLShape) =>
  ['cad-path', 'cad-bezier'].includes(shape.type) || shape.type === 'line' && (shape.props as { spline?: string }).spline === 'line';

export class DrawingSegmentTrim {
  private scene: TLShape[] | null = null;
  private shapes = new Map<TLShape, Geometry>();
  private intersections = new Map<CadContour, IntersectionReview>();

  constructor(private editor: Editor) {}

  private visible(shape: TLShape) {
    const paint = shape.type.startsWith('cad-') ? cadShapePaint(shape) : null;
    return isCadSnapTarget(shape) && !isProductionLayerHidden(shape) && !this.editor.getShapeMask(shape.id) &&
      !this.editor.findShapeAncestor(shape, parent => !parent.opacity || isProductionLayerHidden(parent)) &&
      (!paint || cadPaintHasStroke(paint) || cadPaintHasFill(paint));
  }

  private geometry(shape: TLShape) {
    let result = this.shapes.get(shape);
    if (!result) {
      const contours = shapeCadLocalContours(this.editor, shape);
      const matrix = this.editor.getShapePageTransform(shape);
      const spans = contours.map(contour => Array.from(contourSegments(contour), points => {
        const world = points.map(point => matrix.applyToPoint(point));
        return trimSpan(world);
      }));
      result = { source: shape, contours, spans, transform: matrix.toCssString() };
      this.shapes.set(shape, result);
    }
    return result;
  }

  private contacts(scene: TLShape[], target: Geometry, contourIndex: number): IntersectionReview {
    const contour = target.contours[contourIndex];
    const existing = this.intersections.get(contour);
    if (existing) return existing;
    const spans = target.spans[contourIndex], references: TrimReference[] = [...spans];
    const bounds = spans.reduce((box, { bounds: b }) => ({
      minX: Math.min(box.minX, b.minX), minY: Math.min(box.minY, b.minY),
      maxX: Math.max(box.maxX, b.maxX), maxY: Math.max(box.maxY, b.maxY)
    }), spans[0].bounds);
    let result: IntersectionReview;
    try {
      for (const shape of scene) {
        const analytic = isSnapEllipse(shape);
        if ((!analytic && !isTrimVector(shape) && shape.type !== 'geo') || !this.visible(shape)) continue;
        if (analytic) {
          const frame = snapEllipseFrame(shape, this.editor.getShapePageTransform(shape));
          if (!trimBoundsOverlap(bounds, frame)) continue;
          const arc = shape.type === 'cad-arc' ? shape.props as { startAngle: number; endAngle: number } : null;
          references.push({ bounds: frame, ellipse: { ...frame, start: arc?.startAngle ?? 0, end: arc?.endAngle ?? 360 } });
        } else {
          const box = this.editor.getShapePageBounds(shape);
          if (!box || !trimBoundsOverlap(bounds, box)) continue;
          let geometry: Geometry;
          try { geometry = this.geometry(shape); }
          catch { continue; } // Native annotations and unsupported primitives cannot delimit a cut.
          geometry.spans.forEach((items, i) => {
            if (shape === target.source && i === contourIndex) return;
            for (const span of items) if (trimBoundsOverlap(bounds, span.bounds)) references.push(span);
          });
        }
        if (references.length > 10000) throw new CadOperationError('limit');
      }
      if (references.some(ref => 'points' in ref && !ref.points.every(validCadPoint))) throw new CadOperationError('bound');
      result = { contacts: trimIntersections(spans, references, contour.closed) };
    } catch { result = { issue: 'limit' }; }
    this.intersections.set(contour, result);
    return result;
  }

  review(point: CadPoint): { review?: SegmentTrimReview; issue?: TrimIssue } {
    if (this.editor.getInstanceState().isReadonly || !validCadPoint(point)) return {};
    const scene = this.editor.getCurrentPageShapesSorted();
    if (scene !== this.scene) {
      this.scene = scene;
      this.shapes.clear();
      this.intersections.clear();
    }
    const margin = 7 / this.editor.getZoomLevel();
    const box = { minX: point.x, minY: point.y, maxX: point.x, maxY: point.y };
    let best: { geometry: Geometry; contour: number; position: number; distance: number } | undefined;
    let checks = 0;
    for (let index = scene.length - 1; index >= 0; index--) {
      const shape = scene[index];
      if (!isTrimVector(shape) || !this.editor.getShapePageBounds(shape)?.containsPoint(point, margin) || !this.visible(shape)) continue;
      const geometry = this.geometry(shape);
      for (const [contourIndex, spans] of geometry.spans.entries()) {
        for (const [i, span] of spans.entries()) {
          if (!trimBoundsOverlap(span.bounds, box, margin)) continue;
          if (++checks > 512) return { issue: 'limit' };
          const t = span.straight ? trimLineParameter(span.points, point) : nearestCubicParameter(point, span.points);
          if (!Number.isFinite(t)) continue;
          const at = span.straight ? mix(span.points[0], span.points[3], t) : cubicAt(span.points, t);
          const distance = Math.hypot(at.x - point.x, at.y - point.y);
          if (distance <= margin && (!best || distance < best.distance - 1e-8))
            best = { geometry, contour: contourIndex, position: i + t, distance };
        }
      }
    }
    if (!best) return {};
    const { geometry, contour, position } = best, { source } = geometry;
    try {
      this.assertTarget(source, scene);
      const paint = convertedCurvePaint(this.editor, source);
      if (cadPaintHasFill(paint)) return { issue: 'filled' };
      if (!cadPaintHasStroke(paint)) return {};
    } catch { return { issue: 'protected' }; }
    const intersections = this.contacts(scene, geometry, contour);
    if ('issue' in intersections) return intersections;
    const result = trimContourInterval(geometry.contours[contour], intersections.contacts, position);
    if (!result) return { issue: 'unbounded' };
    const contours = [...geometry.contours.slice(0, contour), ...result.retained, ...geometry.contours.slice(contour + 1)];
    if (!validContours(contours)) return { issue: 'limit' };
    return { review: { source, scene, contours, removed: curvePathData([result.removed]), transform: geometry.transform } };
  }

  private assertTarget(source: TLShape, scene: TLShape[]) {
    assertCadEditable(this.editor, [source.id]);
    if (isProductionLayerProtected(source) || this.editor.getBindingsInvolvingShape(source.id).length ||
        scene.some(shape => shape.type === 'cad-dimension' && (shape as DimensionSource).props.link?.sourceIds.includes(source.id)))
      throw new CadOperationError('locked');
  }

  apply(review: SegmentTrimReview): boolean {
    const { source, scene, contours } = review, editor = this.editor;
    if (scene !== editor.getCurrentPageShapesSorted() || editor.getShape(source.id) !== source) return false;
    try {
      this.assertTarget(source, scene);
      const meta = { ...source.meta };
      // The trimmed spans no longer represent the original editable spline polygon.
      delete meta.omsBSpline;
      const props = source.props as CadBezierShape['props'];
      const replacement: CadBezierShape = { ...source, type: 'cad-bezier', props: { contours, color: props.color, fillRule: props.fillRule ?? 'evenodd' },
        meta: source.type === 'cad-bezier' ? meta : { ...meta, omsVectorPaint: paintMetadata(convertedCurvePaint(editor, source)) } };
      if (JSON.stringify(editor.store.getStoreSnapshot()).length + JSON.stringify(replacement).length -
          JSON.stringify(source).length > 1_900_000) return false;
      const finish = retainCadSourceGroups(editor, source.parentId);
      let committed = false;
      try {
        committed = drawingTransaction(editor, () => {
          if (source.type === 'cad-bezier') editor.updateShape(replacement);
          else {
            // Keep the original ID, ancestry and stacking position when a path
            // becomes a compound curve. Defer native group cleanup until both writes finish.
            const store = editor.store as unknown as { atomic: (change: () => void) => void };
            store.atomic(() => { editor.deleteShapes([source.id]); editor.createShape(replacement); });
          }
          const updated = editor.getShape(source.id) as CadBezierShape | undefined;
          if (updated?.type !== 'cad-bezier' || updated.index !== source.index || updated.parentId !== source.parentId ||
              JSON.stringify(updated.props.contours) !== JSON.stringify(contours)) throw new CadOperationError('failed');
        });
        return committed;
      } finally { finish(committed); }
    } catch { return false; }
  }
}
