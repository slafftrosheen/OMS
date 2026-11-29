import type { Editor, TLGeoShape, TLShape } from '@tldraw/tldraw';
import { nativeContourPolygons } from './cad-editing';
import { cadShapeHasCuttingClip, cadShapeHasNonCuttingRaster } from './cad-dxf';
import { hasCanvasDraft } from './canvas-document';
import { isDrawingPointerGestureActive } from './drawing-pointer-gesture';
import { isDrawingArtwork } from './drawing-operations';
import { isPageSelectionArtwork } from './drawing-select-same';
import type { CadBezierShape } from './shapes/CadBezierShape';
import type { CadArcShape, CadPathShape } from './shapes/CadShapes';

type CurveClosure = 'open' | 'closed';

/** A compound object is open when any of its contours is open. Authored
 * closure matters: coincident ends on a polyline still need to be joined. */
export function drawingCurveClosure(shape: TLShape): CurveClosure | null {
  switch (shape.type) {
    case 'cad-bezier': {
      const { contours } = (shape as CadBezierShape).props;
      if (!contours.length) return null;
      return contours.every(contour => contour.closed) ? 'closed' : 'open';
    }
    case 'cad-path': return (shape as CadPathShape).props.closed ? 'closed' : 'open';
    case 'cad-arc': {
      const { startAngle, endAngle, radius } = (shape as CadArcShape).props;
      const sweep = endAngle - startAngle;
      return radius > 0 && sweep > 0 && sweep < 360 ? 'open' : null;
    }
    case 'cad-ellipse': return 'closed';
    case 'line': return 'open';
    case 'geo': {
      const { geo, text } = (shape as TLGeoShape).props;
      return !text?.trim() && (geo === 'ellipse' || nativeContourPolygons.includes(geo)) ? 'closed' : null;
    }
    default: return null;
  }
}

export function canSelectPageArtwork(editor: Editor): boolean {
  if (editor.inputs.isPointing || editor.inputs.isDragging || editor.getEditingShapeId() ||
      hasCanvasDraft(editor) || isDrawingPointerGestureActive(editor)) return false;
  return editor.isIn('select.idle') ||
    editor.getInstanceState().isReadonly && editor.isIn('hand.idle');
}

/** Inspect the current page on invocation only. A no-match search preserves
 * the previous selection so it can still be measured or edited. */
export function selectPageArtwork(editor: Editor, kind: CurveClosure | 'text' | 'image' | 'group'): number | null {
  if (!canSelectPageArtwork(editor)) return null;
  const ids = editor.getCurrentPageShapesSorted().filter(shape => {
    if (kind === 'group') {
      if (shape.type !== 'group' || shape.parentId !== editor.getCurrentPageId() || shape.isLocked) return false;
      // Select outer groups once and keep production forms and locked members out of batch operations.
      for (const id of editor.getShapeAndDescendantIds([shape.id])) {
        const member = editor.getShape(id);
        if (!member || member.isLocked || (member.type !== 'group' && !isDrawingArtwork(member))) return false;
      }
      return true;
    }
    let matches: boolean;
    if (kind === 'image') matches = shape.type === 'image' || cadShapeHasNonCuttingRaster(shape);
    else if (kind === 'text') matches = shape.type === 'text';
    else matches = drawingCurveClosure(shape) === kind && !cadShapeHasCuttingClip(shape) && !cadShapeHasNonCuttingRaster(shape);
    return matches && isPageSelectionArtwork(editor, shape) && !editor.isShapeOrAncestorLocked(shape);
  }).map(shape => shape.id);
  if (ids.length) editor.setSelectedShapes(ids);
  return ids.length;
}
