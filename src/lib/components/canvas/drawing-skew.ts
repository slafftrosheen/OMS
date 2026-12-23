import { drawingSaveBudget } from './drawing-budget';
import { readBSpline, splineMetadata } from './cad-bspline-controls';
import { Box, computed, createShapeId, getIndexBetween, type Editor, type Signal, type TLLineShape, type TLShape, type TLShapeId } from '@tldraw/tldraw';
import { getCadShapePageBounds } from './cad-bounds';
import { canRotateDrawingShape } from './drawing-radial';
import { arrangementRoots } from './drawing-arrange';
import { drawingTransaction } from './drawing-commands';
import { TRANSFORM_ANCHORS, transformAnchorPoint, type TransformAnchor } from './drawing-transform';
import { assertCadEditable, cadRevision, CadOperationError } from './cad-plans';
import { curveBounds, mapContours, nodeAt, validContours, type CadContour } from './cad-curves';
import { cadMmPerPixel, DEFAULT_CAD_SETTINGS, readCadSettings, validCadPoint, validCadPoints, type CadPoint } from './cad-settings';
import { multiplyMatrix, transformAppearance, type VectorMatrix } from './cad-appearance';
import { validVectorPaint } from './cad-paint';
import { paintMetadata } from './cad-vector';
import { convertedCurvePaint, shapeCadLocalContours } from './cad-editing';
import { retainCadSourceGroups } from './cad-source-groups';
import { affineEllipseBounds, decomposeSkewEllipse } from './drawing-skew-ellipse';
import { affineCadArc, cadArcBounds } from './cad-arc-geometry';
import type { CadArcShape } from './shapes/CadShapes';
import { cadAppearanceGeometry, cadArcPath } from './cad-shape-appearance';
import { hasLinkedRadialDimension } from './cad-dimension-links';

export const MAX_SKEW_ANGLE = 80;
const MAX_SKEW_STRETCH = 1 + Math.tan(MAX_SKEW_ANGLE * Math.PI / 180);
export type SkewAxis = 'horizontal' | 'vertical';
export interface SkewOptions {
  axis: SkewAxis;
  angle: number;
  anchor: TransformAnchor;
  keepOriginal: boolean;
}
export type SkewBounds = ReturnType<typeof curveBounds>;
export interface SkewItem {
  id: TLShapeId;
  type: TLShape['type'];
  pose?: { x: number; y: number; rotation: number };
  bounds: SkewBounds;
  source: CadContour[];
  result: CadContour[];
  arcPath?: string;
  props: Record<string, unknown>;
  meta: TLShape['meta'];
}
export interface SkewPlan {
  revision: string;
  options: SkewOptions;
  roots: TLShapeId[];
  items: SkewItem[];
  sourceBounds: SkewBounds;
  resultBounds: SkewBounds;
  anchor: CadPoint;
  generated: number;
}

/** Positive horizontal angles lean the upper edge right; positive vertical
 * angles lift the right edge. This physical-page convention is independent of
 * document units, zoom and the canvas's downward-positive Y coordinates. */
export function skewPoint(point: CadPoint, anchor: CadPoint, axis: SkewAxis, angle: number): CadPoint {
  if (!['horizontal', 'vertical'].includes(axis) || !Number.isFinite(angle) || Math.abs(angle) > MAX_SKEW_ANGLE)
    throw new CadOperationError('invalid');
  const factor = Math.tan(angle * Math.PI / 180);
  return axis === 'horizontal'
    ? { x: point.x - factor * (point.y - anchor.y), y: point.y }
    : { x: point.x, y: point.y - factor * (point.x - anchor.x) };
}

function localContours(editor: Editor, shape: TLShape): CadContour[] {
  const props = shape.props as Record<string, any>;
  if (shape.type === 'cad-bezier') {
    if (!validContours(props.contours)) throw new CadOperationError('bounds');
    return props.contours;
  }
  if (shape.type === 'cad-path') {
    if (!validCadPoints(props.points, props.closed)) throw new CadOperationError('bounds');
    return [{ closed: props.closed, nodes: props.points.map(nodeAt) }];
  }
  if (shape.type === 'line' && props.spline === 'line') {
    const nodes = sortedLinePoints(shape as TLLineShape).map(([, point]) => nodeAt(point));
    return [{ closed: false, nodes }];
  }
  if (shape.type === 'cad-arc') {
    try { cadAppearanceGeometry(shape); } catch { throw new CadOperationError('curves'); }
    // Keep the converted curve within the same 0.005 mm budget at every
    // supported shear angle, including on scaled drawings.
    const mmPerPixel = cadMmPerPixel(readCadSettings(editor) ?? DEFAULT_CAD_SETTINGS);
    return shapeCadLocalContours(editor, shape, .005 / (mmPerPixel * MAX_SKEW_STRETCH));
  }
  if (shape.type === 'geo') {
    if (props.text || props.url || props.growY || props.dash !== 'solid' ||
        !['solid', 'none', 'fill', 'semi'].includes(props.fill)) throw new CadOperationError('curves');
    if (props.geo !== 'ellipse') {
      if (!['rectangle', 'triangle', 'diamond', 'pentagon', 'hexagon', 'octagon', 'star', 'trapezoid', 'rhombus'].includes(props.geo))
        throw new CadOperationError('curves');
      return shapeCadLocalContours(editor, shape);
    }
  }
  if (shape.type === 'cad-ellipse' || shape.type === 'geo' && props.geo === 'ellipse') {
    // After a shear the principal axes rotate relative to the old dash seam.
    const paint = shape.meta.omsVectorPaint;
    if (validVectorPaint(paint) && paint.dash.length) throw new CadOperationError('curves');
    const size = ellipseSize(shape)!;
    if (!(size.w > 0 && size.h > 0) || !validCadPoint({ x: size.w, y: size.h })) throw new CadOperationError('curves');
    // These vertices are for the preview only. The stored ellipse stays analytic.
    return shapeCadLocalContours(editor, shape, Math.max(size.w, size.h) * 1e-9);
  }
  throw new CadOperationError('curves');
}

function ellipseSize(shape: TLShape) {
  const p = shape.props as { geo?: string; w: number; h: number };
  if (shape.type === 'geo' && p.geo === 'ellipse') return { w: Math.max(1, p.w), h: Math.max(1, p.h) };
  return shape.type === 'cad-ellipse' ? { w: p.w, h: p.h } : null;
}

function commonBounds(boxes: SkewBounds[]): SkewBounds {
  const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
  return { x, y, w: Math.max(...boxes.map(b => b.x + b.w)) - x, h: Math.max(...boxes.map(b => b.y + b.h)) - y };
}

function pageMatrix(editor: Editor, shape: TLShape): VectorMatrix {
  const transform = editor.getShapePageTransform(shape), origin = transform.point(), angle = transform.rotation();
  const c = Math.cos(angle), s = Math.sin(angle);
  return [c, s, -s, c, origin.x, origin.y];
}

function sortedLinePoints(shape: TLLineShape) {
  return Object.entries(shape.props.points).sort(([, a], [, b]) => a.index < b.index ? -1 : a.index > b.index ? 1 : 0);
}

function selectionRecords(editor: Editor, operation: 'rotate' | 'skew') {
  const roots = arrangementRoots(editor);
  if (!roots.length) throw new CadOperationError('selection');
  try { assertCadEditable(editor, roots); } catch { throw new CadOperationError('protected'); }
  const page = editor.getCurrentPageShapeIds();
  const shapes = [...editor.getShapeAndDescendantIds(roots)].map(id => editor.getShape(id));
  if (shapes.length > 500) throw new CadOperationError('limit');
  if (shapes.some(shape => !shape || !page.has(shape.id))) throw new CadOperationError('selection');
  const records = shapes as TLShape[];
  for (const shape of records) {
    if (editor.getShapeMask(shape.id) || editor.getBindingsInvolvingShape(shape.id).length)
      throw new CadOperationError('unsupported');
    const paint = shape.meta.omsVectorPaint;
    if (paint != null && (!validVectorPaint(paint) || operation === 'skew' && (paint.clips?.length || paint.raster)) ||
        operation === 'skew' && shape.meta.omsMaterialTexture) throw new CadOperationError('appearance');
    const seen = new Set<string>([shape.id]);
    let parent = editor.getShape(shape.parentId as TLShapeId);
    while (parent) {
      if (seen.has(parent.id) || parent.type !== 'group' || editor.getBindingsInvolvingShape(parent.id).length)
        throw new CadOperationError('unsupported');
      seen.add(parent.id);
      parent = editor.getShape(parent.parentId as TLShapeId);
    }
  }
  return { roots, records };
}

interface PickSelection { bounds?: SkewBounds; error?: string }
const pickSelections = new WeakMap<Editor, Signal<PickSelection>>();

/** A rigid rotation changes the shape pose. Only skew needs editable vertices. */
export function readDrawingPickSelection(editor: Editor): PickSelection {
  let value = pickSelections.get(editor);
  if (!value) {
    value = computed<PickSelection>('Pick rotation eligibility and bounds', () => {
      try {
        const { records } = selectionRecords(editor, 'rotate');
        const boxes: Box[] = [];
        for (const shape of records) {
          if (shape.type === 'group') continue;
          // The toolbar can switch a CAD path directly from node editing back to Pick.
          if (shape.type !== 'cad-path' && shape.type !== 'cad-bezier' && !canRotateDrawingShape(editor, shape))
            throw new CadOperationError('unsupported');
          const bounds = getCadShapePageBounds(editor, shape);
          if (!bounds || !validCadPoint(bounds) || !validCadPoint({ x: bounds.maxX, y: bounds.maxY })) throw new CadOperationError('bounds');
          boxes.push(bounds);
        }
        if (!boxes.length) throw new CadOperationError('selection');
        return { bounds: Box.Common(boxes) };
      } catch (error) {
        return { error: error instanceof CadOperationError ? error.code : 'failed' };
      }
    });
    pickSelections.set(editor, value);
  }
  return value.get();
}

function selection(editor: Editor) {
  const { roots, records } = selectionRecords(editor, 'skew');
  const leaves = records.filter(shape => shape.type !== 'group').map(shape => {
    const contours = localContours(editor, shape);
    const pageContours = mapContours(contours, point => editor.getShapePageTransform(shape).applyToPoint(point));
    if (!validContours(pageContours)) throw new CadOperationError('bounds');
    const ellipse = ellipseSize(shape);
    const bounds = shape.type === 'cad-arc' ? getCadShapePageBounds(editor, shape)! :
      ellipse ? affineEllipseBounds(ellipse.w, ellipse.h, pageMatrix(editor, shape)) : curveBounds(pageContours);
    return { shape, contours, pageContours, bounds };
  });
  if (!leaves.length) throw new CadOperationError('selection');
  if (leaves.length > 100 || leaves.reduce((n, item) => n + item.contours.reduce((sum, c) => sum + c.nodes.length, 0), 0) > 20000)
    throw new CadOperationError('limit');
  return { roots, shapes: records, leaves, bounds: commonBounds(leaves.map(item => item.bounds)) };
}

/** Give the docker a specific reason before an operator prepares a preview. */
export function readSkewSelection(editor: Editor): { count: number; bounds?: SkewBounds; error?: string } {
  try { const value = selection(editor); return { count: value.leaves.length, bounds: value.bounds }; }
  catch (error) { return { count: 0, error: error instanceof CadOperationError ? error.code : 'failed' }; }
}

/** Exact page-space curves for the guarded Pick transformation preview. */
export function readSkewSelectionContours(editor: Editor): CadContour[] {
  return selection(editor).leaves.flatMap(item => item.pageContours);
}

function capacity(editor: Editor, shapes: TLShape[], items: SkewItem[], keepOriginal: boolean) {
  if (keepOriginal && editor.getCurrentPageShapeIds().size + shapes.length > editor.options.maxShapesPerPage)
    throw new CadOperationError('limit');
  if (!editor.store) return;
  const replacements = new Map(items.map(item => [item.id, item]));
  let delta = 0;
  for (const shape of shapes) {
    const item = replacements.get(shape.id);
    const next = item ? { ...shape, type: item.type, ...item.pose, props: item.props, meta: item.meta } : shape;
    delta += JSON.stringify(next).length - (keepOriginal ? 0 : JSON.stringify(shape).length);
  }
  // New IDs and root stack indices can be longer than those in the source.
  if (JSON.stringify(editor.store.getStoreSnapshot()).length + delta + (keepOriginal ? shapes.length * 128 : 0) > drawingSaveBudget(editor))
    throw new CadOperationError('limit');
}

export function prepareSkewPlan(editor: Editor, options: SkewOptions): SkewPlan {
  if (!options || !['horizontal', 'vertical'].includes(options.axis) || !TRANSFORM_ANCHORS.includes(options.anchor) ||
      !Number.isFinite(options.angle) || Math.abs(options.angle) > MAX_SKEW_ANGLE || typeof options.keepOriginal !== 'boolean')
    throw new CadOperationError('invalid');
  if (Math.abs(options.angle) < 1e-9) throw new CadOperationError('unchanged');
  const { roots, shapes, leaves, bounds } = selection(editor);
  if (!options.keepOriginal && hasLinkedRadialDimension(editor, leaves.map(leaf => leaf.shape)))
    throw new CadOperationError('radialDimension');
  const anchor = transformAnchorPoint(bounds, options.anchor);
  const factor = Math.tan(options.angle * Math.PI / 180);
  const shear: VectorMatrix = options.axis === 'horizontal'
    ? [1, 0, -factor, 1, factor * anchor.y, 0]
    : [1, -factor, 0, 1, 0, factor * anchor.x];
  let changed = false;
  const items: SkewItem[] = leaves.map(({ shape, contours, pageContours }) => {
    const transform = editor.getShapePageTransform(shape), origin = transform.point();
    const cos = Math.cos(transform.rotation()), sin = Math.sin(transform.rotation());
    const forward: VectorMatrix = [cos, sin, -sin, cos, origin.x, origin.y];
    const inverse: VectorMatrix = [cos, -sin, sin, cos, -cos * origin.x - sin * origin.y, sin * origin.x - cos * origin.y];
    const matrix = multiplyMatrix(inverse, multiplyMatrix(shear, forward));
    const localPoint = (p: CadPoint) => ({ x: matrix[0] * p.x + matrix[2] * p.y + matrix[4], y: matrix[1] * p.x + matrix[3] * p.y + matrix[5] });
    const next = mapContours(contours, localPoint);
    const result = mapContours(pageContours, point => skewPoint(point, anchor, options.axis, options.angle));
    if (!validContours(next) || !validContours(result)) throw new CadOperationError('bounds');
    for (let ci = 0; ci < pageContours.length; ci++) for (let ni = 0; ni < pageContours[ci].nodes.length; ni++) {
      const a = pageContours[ci].nodes[ni], b = result[ci].nodes[ni];
      if (['x', 'y', 'inX', 'inY', 'outX', 'outY'].some(key => Math.abs(a[key as 'x'] - b[key as 'x']) > 1e-8)) changed = true;
    }
    const ellipse = ellipseSize(shape);
    let arcPath: string | undefined;
    let pose: SkewItem['pose'], type = shape.type, resultBounds: SkewBounds;
    let paintMatrix = matrix;
    let props: Record<string, unknown>, meta = structuredClone(shape.meta);
    if (ellipse) {
      const conic = decomposeSkewEllipse(ellipse.w, ellipse.h, matrix);
      const c = Math.cos(shape.rotation), s = Math.sin(shape.rotation);
      pose = { x: shape.x + c * conic.origin.x - s * conic.origin.y,
        y: shape.y + s * conic.origin.x + c * conic.origin.y, rotation: shape.rotation + conic.rotation };
      if (!validCadPoint(pose) || !validCadPoint({ x: conic.w, y: conic.h }) ||
          shape.type === 'geo' && Math.min(conic.w, conic.h) < 1) throw new CadOperationError('bounds');
      props = { ...shape.props, w: conic.w, h: conic.h };
      paintMatrix = conic.paintMatrix;
      resultBounds = affineEllipseBounds(ellipse.w, ellipse.h, multiplyMatrix(shear, forward));
    } else if (shape.type === 'cad-arc') {
      const arc = affineCadArc((shape as CadArcShape).props, matrix);
      if (!arc || !validCadPoint({ x: arc.props.radius, y: arc.props.radiusY ?? arc.props.radius }))
        throw new CadOperationError('bounds');
      const c = Math.cos(shape.rotation), s = Math.sin(shape.rotation);
      pose = { x: shape.x + c * arc.origin.x - s * arc.origin.y, y: shape.y + s * arc.origin.x + c * arc.origin.y,
        rotation: shape.rotation + arc.rotation };
      if (!validCadPoint(pose)) throw new CadOperationError('bounds');
      props = { ...shape.props, ...arc.props };
      const pagePose = { ...transform.applyToPoint(arc.origin), rotation: transform.rotation() + arc.rotation };
      resultBounds = cadArcBounds(arc.props, pagePose, pagePose.rotation);
      if (!validCadPoint(resultBounds) || !validCadPoint({ x: resultBounds.x + resultBounds.w, y: resultBounds.y + resultBounds.h }))
        throw new CadOperationError('bounds');
      arcPath = cadArcPath(arc.props, pagePose);
    } else if (shape.type === 'geo') {
      type = 'cad-bezier';
      props = { color: (shape.props as { color?: string }).color, fillRule: 'evenodd', contours: next };
      meta = { ...meta, omsVectorPaint: paintMetadata(convertedCurvePaint(editor, shape)) };
      resultBounds = curveBounds(result);
    } else {
      props = { ...shape.props, ...(shape.type === 'line' ? {
        points: Object.fromEntries(sortedLinePoints(shape as TLLineShape).map(([key, point], index) => [
          key, { ...point, x: next[0].nodes[index].x, y: next[0].nodes[index].y },
        ])),
      } : shape.type === 'cad-path'
        ? { points: next[0].nodes.map(({ x, y }) => ({ x, y })) }
        : { contours: next }) };
      resultBounds = curveBounds(result);
    }
    if (shape.type === 'cad-path' && !validCadPoints((props as any).points, (props as any).closed))
      throw new CadOperationError('bounds');
    const spline = readBSpline(shape);
    if (spline) meta.omsBSpline = splineMetadata(spline.map(localPoint));
    const paint = meta.omsVectorPaint;
    // A gradient's own matrix receives exactly the same local affine map as
    // its curve. Solid paint, physical stroke width and dashes are retained.
    const nextPaint = validVectorPaint(paint) && paint.gradient ? transformAppearance(paint, paintMatrix) : undefined;
    if (nextPaint && !validVectorPaint(nextPaint)) throw new CadOperationError('bounds');
    return { id: shape.id, type, pose, bounds: resultBounds, source: pageContours, result, arcPath, props,
      meta: nextPaint ? { ...meta, omsVectorPaint: paintMetadata(nextPaint) } : meta };
  });
  if (!changed) throw new CadOperationError('unchanged');
  capacity(editor, shapes, items, options.keepOriginal);
  return { revision: cadRevision(editor), options: { ...options }, roots, items,
    sourceBounds: bounds, resultBounds: commonBounds(items.map(item => item.bounds)), anchor, generated: options.keepOriginal ? shapes.length : 0 };
}

function sameValues(actual: object, expected: object) {
  return Object.keys(actual).length === Object.keys(expected).length &&
    Object.entries(expected).every(([key, value]) => JSON.stringify((actual as Record<string, unknown>)[key]) === JSON.stringify(value));
}

/** Keep source identity and stacking when a polygon becomes a curve. Copy mode
 * makes one complete hierarchy above its originals. */
export function applySkewPlan(editor: Editor, plan: SkewPlan): boolean {
  const finishes: Array<(committed: boolean) => void> = [];
  let committed = false;
  try {
    if (plan.revision !== cadRevision(editor)) return false;
    editor.complete(); editor.setCurrentTool('select');
    if (plan.revision !== cadRevision(editor)) return false;
    const fresh = prepareSkewPlan(editor, plan.options), { shapes } = selection(editor);
    const items = new Map(fresh.items.map(item => [item.id, item]));
    const ids = new Map(shapes.map(shape => [shape.id, fresh.options.keepOriginal ? createShapeId() : shape.id]));
    const roots = new Set(fresh.roots);
    const expected = shapes.map(shape => {
      const item = items.get(shape.id);
      let index = shape.index;
      if (fresh.options.keepOriginal && roots.has(shape.id)) {
        const siblings = editor.getSortedChildIdsForParent(shape.parentId).map(id => editor.getShape(id)!).filter(Boolean);
        index = getIndexBetween(shape.index, siblings.find(sibling => sibling.index > shape.index)?.index);
      }
      return { ...structuredClone(shape), id: ids.get(shape.id)!, parentId: ids.get(shape.parentId as TLShapeId) ?? shape.parentId, index,
        ...(item ? { type: item.type, ...item.pose, props: item.props, meta: item.meta } : {}) };
    });
    const camera = { ...editor.getCamera() };
    const replacements = fresh.options.keepOriginal ? [] : expected.filter(shape => shape.type !== editor.getShape(shape.id)?.type);
    for (const parent of new Set(replacements.map(shape => shape.parentId))) finishes.push(retainCadSourceGroups(editor, parent));
    committed = drawingTransaction(editor, () => {
      if (fresh.options.keepOriginal) editor.createShapes(expected as any);
      else {
        const replace = () => {
          if (replacements.length) {
            editor.deleteShapes(replacements.map(shape => shape.id));
            if (replacements.some(shape => editor.getShape(shape.id))) throw new CadOperationError('failed');
            editor.createShapes(replacements as any);
          }
          const updates = expected.filter(shape => items.has(shape.id) && !replacements.includes(shape));
          if (updates.length) editor.updateShapes(updates.map(({ id, type, x, y, rotation, props, meta }) =>
            ({ id, type, x, y, rotation, props, meta })) as any);
        };
        const store = editor.store as unknown as { atomic?: (change: () => void) => void };
        if (replacements.length && store?.atomic) store.atomic(replace); else replace();
      }
      for (const shape of expected) {
        const actual = editor.getShape(shape.id);
        if (!actual || !['type', 'parentId', 'index', 'x', 'y', 'rotation', 'opacity', 'isLocked'].every(key => actual[key as 'x'] === shape[key as 'x']) ||
            !sameValues(actual.props, shape.props) || !sameValues(actual.meta, shape.meta))
          throw new CadOperationError('failed');
      }
      if (editor.store && JSON.stringify(editor.store.getStoreSnapshot()).length > drawingSaveBudget(editor)) throw new CadOperationError('limit');
      editor.setSelectedShapes(fresh.roots.map(id => ids.get(id)!));
    });
    editor.setCamera(camera);
    return committed;
  } catch { return false; }
  finally { for (const finish of finishes.reverse()) finish(committed); }
}
