import { Vec, type Editor, type TLShape, type TLShapePartial } from '@tldraw/tldraw';
import { getCadShapePageBounds } from './cad-bounds';
import { getCadSelection, type CadAnchor } from './cad-geometry';
import { validCadPoint, type CadPoint } from './cad-settings';
import { canWriteCadSnapSettings } from './cad-snap-settings';
import { arrangementRoots } from './drawing-arrange';
import { drawingTransaction } from './drawing-commands';
import { canDuplicateMovingSelection, drawingCopyFitsDocument } from './drawing-duplicate';
import { applyRadialPlan, canRotateDrawingShape, prepareRadialPlan } from './drawing-radial';
import { getTransformSelectionBounds, transformAnchorPoint, TRANSFORM_ANCHORS } from './drawing-transform';

export const pickQuickActions = ['rotate-left', 'rotate-right', 'flip-horizontal', 'flip-vertical'] as const;
export type PickQuickAction = typeof pickQuickActions[number];

function canMirror(editor: Editor, shape: TLShape) {
  if (shape.type === 'group') return true;
  const util = editor.getShapeUtil(shape);
  if (!util.onResize || !util.canResize(shape)) return false;
  // Native labels and asymmetric geo primitives cannot mirror their artwork.
  if (shape.type === 'geo') {
    const { text, geo } = shape.props as { text?: string; geo: string };
    return !text?.trim() && ['rectangle', 'ellipse', 'diamond'].includes(geo);
  }
  return ['cad-path', 'cad-bezier', 'cad-arc', 'cad-ellipse', 'image', 'line', 'draw', 'highlight'].includes(shape.type);
}

export function pickQuickAvailability(editor: Editor) {
  const members = [...editor.getShapeAndDescendantIds([...editor.getSelectedShapeIds()])];
  if (editor.getInstanceState().isReadonly || !members.length || members.length > 500) return { rotate: false, mirror: false };
  let rotate = true, mirror = true;
  for (const id of members) {
    const shape = editor.getShape(id);
    if (!shape || editor.isShapeOrAncestorLocked(shape) || editor.getBindingsInvolvingShape(id).length ||
        editor.getShapeMask(id) || (shape.meta.omsVectorPaint as { clips?: unknown[] } | undefined)?.clips?.length ||
        (shape.type === 'cad-dimension' && (shape.props as { link?: unknown }).link))
      return { rotate: false, mirror: false };
    rotate &&= canRotateDrawingShape(editor, shape);
    mirror &&= canMirror(editor, shape);
  }
  return { rotate, mirror };
}

function mirrorLeaf(editor: Editor, shape: TLShape, pivot: CadPoint, horizontal: boolean) {
  const matrix = editor.getShapePageTransform(shape), initialBounds = editor.getShapeGeometry(shape).bounds;
  const bounds = getCadShapePageBounds(editor, shape);
  const sx = horizontal ? -1 : 1, sy = horizontal ? 1 : -1;
  const reflect = (p: CadPoint) => ({ x: pivot.x + sx * (p.x - pivot.x), y: pivot.y + sy * (p.y - pivot.y) });
  // Let each shape mirror its own control points, paint, B-spline data or
  // image flags. Reflect the pose separately so page axes also work inside
  // rotated parents. Box shapes still store the top-left as their origin.
  const change = editor.getShapeUtil(shape).onResize?.(shape, {
    initialShape: shape, initialBounds, newPoint: new Vec(shape.x, shape.y),
    mode: 'scale_shape', handle: 'bottom_right', scaleX: sx, scaleY: sy
  });
  if (!change || !bounds) throw Error('mirror-unsupported');
  const box = ['cad-ellipse', 'geo', 'image'].includes(shape.type);
  const origin = reflect(matrix.applyToPoint({
    x: box && horizontal ? initialBounds.w : 0, y: box && !horizontal ? initialBounds.h : 0
  }));
  const point = editor.getPointInParentSpace(shape, origin);
  const angle = shape.rotation - 2 * matrix.rotation(), tau = 2 * Math.PI;
  const rotation = (angle % tau + tau) % tau;
  if (![origin, point, reflect(bounds), reflect({ x: bounds.maxX, y: bounds.maxY })].every(validCadPoint))
    throw Error('mirror-bounds');
  const update = { ...change, id: shape.id, type: shape.type, x: point.x, y: point.y, rotation } as TLShapePartial;
  return { update, origin, rotation, expected: reflect(bounds.center) };
}

function mirror(editor: Editor, pivot: CadPoint, horizontal: boolean, copy: boolean) {
  const roots = arrangementRoots(editor), count = editor.getShapeAndDescendantIds(roots).size;
  if (copy && !canDuplicateMovingSelection(editor)) return false;
  const camera = copy ? { ...editor.getCamera() } : null;
  const success = drawingTransaction(editor, () => {
    let targets = roots;
    if (copy) {
      const before = new Set(editor.getCurrentPageShapeIds());
      editor.duplicateShapes(roots);
      targets = [...editor.getSelectedShapeIds()];
      if (targets.length !== roots.length || targets.some(id => before.has(id)) ||
          editor.getCurrentPageShapeIds().size - before.size !== count) throw Error('mirror-copy');
    }
    const leaves = [...editor.getShapeAndDescendantIds(targets)].map(id => editor.getShape(id)!)
      .filter(s => s.type !== 'group');
    const changes = leaves.map(s => mirrorLeaf(editor, s, pivot, horizontal));
    editor.updateShapes(changes.map(item => item.update));
    for (const { update, origin, rotation, expected } of changes) {
      const saved = editor.getShape(update.id), bounds = saved && getCadShapePageBounds(editor, saved);
      if (!saved || !bounds || Math.hypot(bounds.center.x - expected.x, bounds.center.y - expected.y) > 1e-6 ||
          Math.abs(Math.sin((saved.rotation - rotation) / 2)) > 1e-8) throw Error('mirror-placement');
      const actual = editor.getShapePageTransform(saved).point();
      if (Math.hypot(actual.x - origin.x, actual.y - origin.y) > 1e-6 ||
          Object.entries(update.props ?? {}).some(([k, v]) => JSON.stringify((saved.props as Record<string, unknown>)[k]) !== JSON.stringify(v)) ||
          (update.meta && JSON.stringify(saved.meta) !== JSON.stringify(update.meta))) throw Error('mirror-refused');
    }
    if (!drawingCopyFitsDocument(editor)) throw Error('mirror-capacity');
    editor.setSelectedShapes(targets);
  });
  if (camera) editor.setCamera(camera);
  return success;
}

export function applyPickQuickTransform(editor: Editor, action: PickQuickAction, anchor: CadAnchor, copy = false): boolean {
  try {
    if (!pickQuickActions.includes(action) || !TRANSFORM_ANCHORS.includes(anchor) ||
        !canWriteCadSnapSettings(editor) || editor.getCurrentToolId() !== 'select') return false;
    const available = pickQuickAvailability(editor);
    // Includes protection, clipping, parent, binding and document bounds checks.
    const bounds = getTransformSelectionBounds(editor);
    if (!bounds) return false;
    const single = editor.getOnlySelectedShape();
    const pivot = single && single.type !== 'group' ? getCadSelection(editor, null, anchor) : transformAnchorPoint(bounds, anchor);
    if (!pivot || !validCadPoint(pivot)) return false;
    if (action === 'rotate-left' || action === 'rotate-right') {
      return available.rotate && applyRadialPlan(editor, prepareRadialPlan(editor, {
        center: { x: pivot.x, y: pivot.y }, angle: action === 'rotate-left' ? 90 : -90, copies: copy ? 1 : 0, rotateCopies: true
      }), true);
    }
    return available.mirror && mirror(editor, pivot, action === 'flip-horizontal', copy);
  } catch { return false; }
}
