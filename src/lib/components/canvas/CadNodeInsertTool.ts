import { atom, StateNode, type Editor, type TLEventHandlers } from '@tldraw/tldraw';
import { CAD_CURVE_NODE_LIMIT } from './cad-curves';
import { splitCadCurveSegment } from './cad-editing';
import { nearestNodePlacement, type NodePlacement } from './cad-node-placement';
import { selectCadNode, setCadNodeEditing } from './cad-node-selection';
import { assertCadEditable } from './cad-plans';
import { SEGMENT_LENGTH_TOLERANCE_MM } from './cad-segment-division';
import { cadMmPerPixel, readCadSettings, type CadPoint } from './cad-settings';
import { hasCanvasDraft } from './canvas-document';
import { isDrawingPointerGestureActive } from './drawing-pointer-gesture';
import type { CadBezierShape } from './shapes/CadBezierShape';

interface Placement extends NodePlacement {
  shape: CadBezierShape;
  transform: string;
  page: CadPoint;
  midpoint: boolean;
}

function createState() {
  return {
    hover: atom<Placement | null>('Insert node preview', null),
    midpoint: atom('Insert at measured midpoint', false),
    failed: atom('Insert node failed', false)
  };
}
const states = new WeakMap<Editor, ReturnType<typeof createState>>();
export function nodeInsertState(editor: Editor) {
  let state = states.get(editor);
  if (!state) { state = createState(); states.set(editor, state); }
  return state;
}

export function finishNodeInsertion(editor: Editor) {
  editor.setCurrentTool('select');
  setCadNodeEditing(editor, true);
  editor.focus();
}

export function canInsertNode(editor: Editor) {
  const shape = editor.getOnlySelectedShape() as CadBezierShape | undefined;
  if (shape?.type !== 'cad-bezier' || editor.getBindingsInvolvingShape(shape.id).length ||
      editor.getEditingShapeId() || hasCanvasDraft(editor) || isDrawingPointerGestureActive(editor) ||
      shape.props.contours.reduce((n, c) => n + c.nodes.length, 0) >= CAD_CURVE_NODE_LIMIT) return false;
  try { assertCadEditable(editor, [shape.id]); } catch { return false; }
  return true;
}

export class CadNodeInsertTool extends StateNode {
  static override id = 'cad-node-insert';
  private press: { pointerId: number; hit: Placement; at: CadPoint } | null = null;
  private canvas: Element | null = null;

  override onEnter = () => {
    this.editor.setCursor({ type: 'cross', rotation: 0 });
    this.canvas = this.editor.getContainer().querySelector('.tl-canvas');
    this.canvas?.addEventListener('pointerleave', this.clear);
    this.canvas?.addEventListener('pointercancel', this.clear);
    this.canvas?.ownerDocument.defaultView?.addEventListener('blur', this.clear);
  };

  private clear = () => {
    this.press = null;
    nodeInsertState(this.editor).hover.set(null);
  };

  private update(shift: boolean) {
    const editor = this.editor, state = nodeInsertState(editor);
    const shape = editor.getOnlySelectedShape() as CadBezierShape | undefined;
    if (!shape || !canInsertNode(editor)) {
      state.hover.set(null);
      return null;
    }
    const settings = readCadSettings(editor), midpoint = state.midpoint.get() || shift;
    const local = editor.getPointInShapeSpace(shape, editor.inputs.currentPagePoint);
    const hit = nearestNodePlacement(shape.props.contours, local, 9 / editor.getZoomLevel(), midpoint,
      SEGMENT_LENGTH_TOLERANCE_MM / (settings ? cadMmPerPixel(settings) : 1));
    const matrix = editor.getShapePageTransform(shape);
    const placement = hit && { ...hit, shape, midpoint, transform: matrix.toCssString(), page: matrix.applyToPoint(hit.point) };
    state.hover.set(placement);
    return placement;
  }

  override onPointerMove: TLEventHandlers['onPointerMove'] = info => {
    if (this.press && this.press.pointerId !== info.pointerId) return;
    if (this.editor.inputs.isDragging) { this.clear(); return; }
    this.update(info.shiftKey);
  };
  override onKeyDown: TLEventHandlers['onKeyDown'] = info => {
    if (info.key === 'Shift' && nodeInsertState(this.editor).hover.get()) this.update(true);
  };
  override onKeyUp: TLEventHandlers['onKeyUp'] = info => {
    if (info.key === 'Shift' && nodeInsertState(this.editor).hover.get()) this.update(false);
  };
  override onPointerDown: TLEventHandlers['onPointerDown'] = info => {
    if (info.button !== 0 || this.press) return;
    nodeInsertState(this.editor).failed.set(false);
    const hit = this.update(info.shiftKey);
    if (hit) this.press = { pointerId: info.pointerId, hit, at: { ...this.editor.inputs.currentPagePoint } };
  };
  override onPointerUp: TLEventHandlers['onPointerUp'] = info => {
    if (info.button !== 0 || info.pointerId !== this.press?.pointerId) return;
    const { hit, at } = this.press, editor = this.editor;
    this.clear();
    const p = editor.inputs.currentPagePoint;
    if (editor.inputs.isDragging || Math.hypot(p.x - at.x, p.y - at.y) * editor.getZoomLevel() > 5) return;
    const now = this.update(info.shiftKey);
    this.clear();
    if (!now || now.shape !== hit.shape || now.transform !== hit.transform || now.midpoint !== hit.midpoint ||
        now.contourIndex !== hit.contourIndex || now.nodeIndex !== hit.nodeIndex) return;
    // Use the down position to avoid moving the new anchor on pen lift.
    if (splitCadCurveSegment(editor, hit.contourIndex, hit.nodeIndex, hit.t))
      selectCadNode(editor, hit.contourIndex, hit.nodeIndex + 1);
    else nodeInsertState(editor).failed.set(true);
  };
  override onCancel = () => finishNodeInsertion(this.editor);
  override onComplete = this.clear;
  override onInterrupt = this.clear;
  override onExit = () => {
    this.clear();
    const state = nodeInsertState(this.editor);
    state.midpoint.set(false);
    state.failed.set(false);
    this.canvas?.removeEventListener('pointerleave', this.clear);
    this.canvas?.removeEventListener('pointercancel', this.clear);
    this.canvas?.ownerDocument.defaultView?.removeEventListener('blur', this.clear);
    this.canvas = null;
  };
}
