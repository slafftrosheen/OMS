import { drawingSaveBudget } from './drawing-budget';
import { createShapeId, getIndexBetween, type Editor, type TLShape } from '@tldraw/tldraw';
import { closestArcParameter, type CadArcGeometry } from './cad-arc-geometry';
import { contourSegments, cubicAt, curvePathData, mix, validContours, type CadContour } from './cad-curves';
import { getCadShapePageBounds } from './cad-bounds';
import { convertedCurvePaint, shapeCadLocalContours } from './cad-editing';
import { assertCadEditable, CadOperationError } from './cad-plans';
import { cadArcPath, cadPaintHasFill, cadPaintHasStroke, cadShapePaint } from './cad-shape-appearance';
import { isCadSnapTarget, isSnapEllipse, snapEllipseFrame } from './cad-snap-targets';
import { nearestCubicParameter } from './cad-cubic-construction';
import { isProductionLayerHidden, isProductionLayerProtected } from './cad-production-layers';
import { retainCadSourceGroups } from './cad-source-groups';
import { drawingTransaction } from './drawing-commands';
import { paintMetadata } from './cad-vector';
import { validCadPoint, type CadPoint } from './cad-settings';
import {
  conicTrimIntersections, trimBoundsOverlap, conicTrimInterval, trimContourInterval,
  trimIntersections, trimLineParameter, trimSpan, type TrimBounds, type TrimConic, type TrimReference
} from './cad-segment-trim';
import type { CadArcShape, CadEllipseShape } from './shapes/CadShapes';
import type { CadBezierShape } from './shapes/CadBezierShape';
import type { DimensionSource } from './cad-dimension-links';

type IntersectionReview = { contacts: number[] } | { issue: 'limit' };
type Geometry = { contours: CadContour[]; spans: ReturnType<typeof trimSpan>[][]; transform: string };
type ConicGeometry = TrimConic & { localCenter: CadPoint; transform: string };
type TrimHit = { source: TLShape; distance: number; position: number } &
  ({ type: 'cad-bezier'; geometry: Geometry; contour: number } | { type: 'cad-arc'; conic: ConicGeometry });
export type TrimIssue = 'protected' | 'filled' | 'unbounded' | 'limit' | 'changed';
export type SegmentTrimReview = {
  source: TLShape;
  scene: TLShape[];
  removed: string;
  transform: string;
} & ({ type: 'cad-bezier'; contours: CadContour[] } | { type: 'cad-arc'; arcs: CadArcGeometry[]; localCenter: CadPoint });

const isTrimConic = (shape: TLShape) => shape.type === 'cad-arc' || shape.type === 'cad-ellipse';
const isTrimVector = (shape: TLShape) =>
  ['cad-path', 'cad-bezier'].includes(shape.type) || shape.type === 'line' && (shape.props as { spline?: string }).spline === 'line';

export class DrawingSegmentTrim {
  private scene: TLShape[] | null = null;
  private shapes = new Map<TLShape, Geometry>();
  private conics = new Map<TLShape, ConicGeometry>();
  private intersections = new Map<CadContour | TLShape, IntersectionReview>();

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
      result = { contours, spans, transform: matrix.toCssString() };
      this.shapes.set(shape, result);
    }
    return result;
  }

  private conicGeometry(shape: TLShape): ConicGeometry {
    let conic = this.conics.get(shape);
    if (!conic) {
      const matrix = this.editor.getShapePageTransform(shape);
      const frame = snapEllipseFrame(shape, matrix);
      const arc = shape.type === 'cad-arc' ? (shape as CadArcShape).props : null;
      const bounds = arc ? getCadShapePageBounds(this.editor, shape) ?? frame : frame;
      const localCenter = { x: frame.cx, y: frame.cy };
      conic = { bounds, localCenter, ellipse: { ...frame, start: arc?.startAngle ?? 0, end: arc?.endAngle ?? 360 },
        transform: `${matrix.toCssString()} translate(${localCenter.x} ${localCenter.y})` };
      this.conics.set(shape, conic);
    }
    return conic;
  }

  private references(scene: TLShape[], bounds: TrimBounds, source: TLShape, contourIndex?: number, seed: TrimReference[] = []) {
    const references = [...seed];
    for (const shape of scene) {
      if (shape === source && contourIndex === undefined) continue;
      const analytic = isSnapEllipse(shape);
      if ((!analytic && !isTrimVector(shape) && shape.type !== 'geo') || !this.visible(shape)) continue;
      if (analytic) {
        const conic = this.conicGeometry(shape);
        if (trimBoundsOverlap(bounds, conic.bounds)) references.push(conic);
      } else {
        const box = this.editor.getShapePageBounds(shape);
        if (!box || !trimBoundsOverlap(bounds, box)) continue;
        let geometry: Geometry;
        try { geometry = this.geometry(shape); }
        catch { continue; } // Native annotations and unsupported primitives cannot delimit a cut.
        geometry.spans.forEach((items, i) => {
          if (shape === source && i === contourIndex) return;
          for (const span of items) if (trimBoundsOverlap(bounds, span.bounds)) references.push(span);
        });
      }
      if (references.length > 10000) throw new CadOperationError('limit');
    }
    if (references.some(ref => 'points' in ref && !ref.points.every(validCadPoint))) throw new CadOperationError('bound');
    return references;
  }

  private contacts(scene: TLShape[], target: TrimHit): IntersectionReview {
    const key = target.type === 'cad-bezier' ? target.geometry.contours[target.contour] : target.source;
    const existing = this.intersections.get(key);
    if (existing) return existing;
    let result: IntersectionReview;
    try {
      if (target.type === 'cad-arc') {
        result = { contacts: conicTrimIntersections(target.conic, this.references(scene, target.conic.bounds, target.source)) };
      } else {
        const contour = target.geometry.contours[target.contour], spans = target.geometry.spans[target.contour];
        const bounds = spans.reduce((box, { bounds: b }) => ({
          minX: Math.min(box.minX, b.minX), minY: Math.min(box.minY, b.minY),
          maxX: Math.max(box.maxX, b.maxX), maxY: Math.max(box.maxY, b.maxY)
        }), spans[0].bounds);
        const references = this.references(scene, bounds, target.source, target.contour, spans);
        result = { contacts: trimIntersections(spans, references, contour.closed) };
      }
    } catch { result = { issue: 'limit' }; }
    this.intersections.set(key, result);
    return result;
  }

  review(point: CadPoint): { review?: SegmentTrimReview; issue?: TrimIssue } {
    if (this.editor.getInstanceState().isReadonly || !validCadPoint(point)) return {};
    const scene = this.editor.getCurrentPageShapesSorted();
    if (scene !== this.scene) {
      this.scene = scene;
      this.shapes.clear();
      this.conics.clear();
      this.intersections.clear();
    }
    const margin = 7 / this.editor.getZoomLevel();
    const box = { minX: point.x, minY: point.y, maxX: point.x, maxY: point.y };
    let best: TrimHit | undefined;
    const accept = (distance: number) => distance <= margin && (!best || distance < best.distance - 1e-8);
    let checks = 0;
    for (let index = scene.length - 1; index >= 0; index--) {
      const shape = scene[index];
      const conic = isTrimConic(shape);
      if ((!conic && !isTrimVector(shape)) || !this.visible(shape)) continue;
      if (conic) {
        const conic = this.conicGeometry(shape), { ellipse } = conic;
        if (!trimBoundsOverlap(conic.bounds, box, margin)) continue;
        if (++checks > 512) return { issue: 'limit' };
        const x = point.x - ellipse.center.x, y = point.y - ellipse.center.y;
        if (!x && !y) continue;
        const c = Math.cos(ellipse.rotation), s = Math.sin(ellipse.rotation);
        const { angle, distance } = closestArcParameter({ x: c * x + s * y, y: -s * x + c * y }, {
          radius: ellipse.rx, radiusY: ellipse.ry, startAngle: ellipse.start, endAngle: ellipse.end,
        });
        if (accept(distance)) best = { type: 'cad-arc', source: shape, conic, position: angle - ellipse.start, distance };
        continue;
      }
      if (!this.editor.getShapePageBounds(shape)?.containsPoint(point, margin)) continue;
      const geometry = this.geometry(shape);
      for (const [contourIndex, spans] of geometry.spans.entries()) {
        for (const [i, span] of spans.entries()) {
          if (!trimBoundsOverlap(span.bounds, box, margin)) continue;
          if (++checks > 512) return { issue: 'limit' };
          const t = span.straight ? trimLineParameter(span.points, point) : nearestCubicParameter(point, span.points);
          if (!Number.isFinite(t)) continue;
          const at = span.straight ? mix(span.points[0], span.points[3], t) : cubicAt(span.points, t);
          const distance = Math.hypot(at.x - point.x, at.y - point.y);
          if (accept(distance)) best = { type: 'cad-bezier', source: shape, geometry, contour: contourIndex, position: i + t, distance };
        }
      }
    }
    if (!best) return {};
    const { source, position } = best;
    try {
      this.assertTarget(source, scene);
      const paint = convertedCurvePaint(this.editor, source);
      if (cadPaintHasFill(paint)) return { issue: 'filled' };
      if (!cadPaintHasStroke(paint)) return {};
    } catch { return { issue: 'protected' }; }
    const intersections = this.contacts(scene, best);
    if ('issue' in intersections) return intersections;
    if (best.type === 'cad-arc') {
      const { ellipse, localCenter, transform } = best.conic;
      const result = conicTrimInterval(ellipse, intersections.contacts, position);
      if (!result) return { issue: 'unbounded' };
      if (this.editor.getCurrentPageShapeIds().size + result.retained.length - 1 > this.editor.options.maxShapesPerPage)
        return { issue: 'limit' };
      const removed = cadArcPath(result.removed);
      return { review: { type: 'cad-arc', source, scene, arcs: result.retained, removed, localCenter, transform } };
    }
    const { geometry, contour } = best;
    const result = trimContourInterval(geometry.contours[contour], intersections.contacts, position);
    if (!result) return { issue: 'unbounded' };
    const contours = [...geometry.contours.slice(0, contour), ...result.retained, ...geometry.contours.slice(contour + 1)];
    if (!validContours(contours)) return { issue: 'limit' };
    return { review: { type: 'cad-bezier', source, scene, contours, removed: curvePathData([result.removed]), transform: geometry.transform } };
  }

  private assertTarget(source: TLShape, scene: TLShape[]) {
    assertCadEditable(this.editor, [source.id]);
    if (isProductionLayerProtected(source) || this.editor.getBindingsInvolvingShape(source.id).length ||
        scene.some(shape => shape.type === 'cad-dimension' && (shape as DimensionSource).props.link?.sourceIds.includes(source.id)))
      throw new CadOperationError('locked');
  }

  private replacements(review: SegmentTrimReview): (CadBezierShape | CadArcShape)[] {
    const { source } = review;
    if (review.type === 'cad-arc') {
      const color = (source as CadArcShape | CadEllipseShape).props.color;
      const { x, y } = this.editor.getShapeLocalTransform(source).applyToPoint(review.localCenter);
      const next = review.arcs.length > 1 ? this.editor.getSortedChildIdsForParent(source.parentId)
        .map(id => this.editor.getShape(id)).find(shape => shape && shape.index > source.index) : undefined;
      return review.arcs.map((arc, i) => ({ ...source, type: 'cad-arc', x, y, props: { ...arc, color },
        id: i ? createShapeId() : source.id, index: i ? getIndexBetween(source.index, next?.index) : source.index }));
    }
    const meta = { ...source.meta };
    // The trimmed spans no longer represent the original editable spline polygon.
    delete meta.omsBSpline;
    const props = source.props as CadBezierShape['props'];
    return [{ ...source, type: 'cad-bezier', props: { contours: review.contours, color: props.color, fillRule: props.fillRule ?? 'evenodd' },
      meta: source.type === 'cad-bezier' ? meta : { ...meta, omsVectorPaint: paintMetadata(convertedCurvePaint(this.editor, source)) } }];
  }

  apply(review: SegmentTrimReview): boolean {
    const { source, scene } = review, editor = this.editor;
    if (scene !== editor.getCurrentPageShapesSorted() || editor.getShape(source.id) !== source) return false;
    try {
      this.assertTarget(source, scene);
      const [replacement, ...extra] = this.replacements(review);
      if (editor.getCurrentPageShapeIds().size + extra.length > editor.options.maxShapesPerPage ||
          JSON.stringify(editor.store.getStoreSnapshot()).length + JSON.stringify([replacement, ...extra]).length -
          JSON.stringify(source).length > drawingSaveBudget(editor)) return false;
      const finish = retainCadSourceGroups(editor, source.parentId);
      let committed = false;
      try {
        committed = drawingTransaction(editor, () => {
          if (source.type === replacement.type) editor.updateShape(replacement);
          else {
            // Conversion keeps the original ID. Defer native group cleanup and
            // restore a pre-existing selection after the ID is recreated.
            const selection = editor.getSelectedShapeIds();
            const store = editor.store as unknown as { atomic: (change: () => void) => void };
            store.atomic(() => { editor.deleteShapes([source.id]); editor.createShape(replacement); });
            if (selection.includes(source.id)) editor.setSelectedShapes(selection);
          }
          if (extra.length) editor.createShapes(extra);
          for (const expected of [replacement, ...extra]) {
            const updated = editor.getShape(expected.id);
            if (!updated || updated.type !== expected.type || updated.index !== expected.index || updated.parentId !== expected.parentId ||
                updated.x !== expected.x || updated.y !== expected.y || updated.rotation !== expected.rotation || updated.opacity !== expected.opacity ||
                Object.entries(expected.props).some(([key, value]) => JSON.stringify((updated.props as Record<string, unknown>)[key]) !== JSON.stringify(value)))
              throw new CadOperationError('failed');
          }
        });
        return committed;
      } finally { finish(committed); }
    } catch { return false; }
  }
}
