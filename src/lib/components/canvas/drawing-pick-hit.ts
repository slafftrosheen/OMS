import { pointInPolygon, StateNode, type Editor, type TLPointerEventInfo, type TLShape, type VecLike } from '@tldraw/tldraw';
import { isCadNodeEditing } from './cad-node-selection';
import { isDrawingPointerGestureActive } from './drawing-pointer-gesture';

/** Pick uses paint order and the shape's actual contours, including holes and clips. */
function* pickHits(editor: Editor, point: VecLike) {
  const shapes = editor.getCurrentPageRenderingShapesSorted();
  const margin = editor.options.hitTestMargin / editor.getZoomLevel();
  for (let index = shapes.length - 1; index >= 0; index--) {
    const shape = shapes[index];
    if (shape.type === 'group' || !shape.opacity || editor.isShapeOrAncestorLocked(shape)) continue;
    if (!editor.getShapePageBounds(shape)?.containsPoint(point, margin)) continue;
    const inside = shape.type !== 'frame';
    if (editor.isPointInShape(shape, point, { margin, hitInside: inside })) {
      yield shape;
    } else if (shape.type === 'cad-bezier') {
      const mask = editor.getShapeMask(shape.id);
      if (mask && !pointInPolygon(point, mask)) continue;
      const geometry = editor.getShapeGeometry(shape);
      if ('hitTestPickInterior' in geometry && typeof geometry.hitTestPickInterior === 'function' &&
          geometry.hitTestPickInterior(editor.getPointInShapeSpace(shape, point))) yield shape;
    }
  }
}

export function firstDrawingPickHit(editor: Editor, point: VecLike): TLShape | undefined {
  for (const shape of pickHits(editor, point)) return shape;
  return undefined;
}

interface ModifiedPress {
  info: TLPointerEventInfo;
  target: TLShape;
  drill: boolean;
  resumeNativeDrag: () => void;
}

/** Keep a modified click pending until release. Alt-drag still uses the editor's
 * normal duplicate gesture and Ctrl-drag keeps its native marquee/crop rules. */
class PointingPickMember extends StateNode {
  static override id = 'pointing_pick_member';
  private press!: ModifiedPress;
  override onEnter = (press: ModifiedPress) => { this.press = press; this.editor.cancelDoubleClick(); };
  override onPointerMove: NonNullable<StateNode['onPointerMove']> = info => {
    if (info.pointerId !== this.press.info.pointerId || !this.editor.inputs.isDragging) return;
    const { resumeNativeDrag } = this.press;
    this.parent.transition('idle');
    resumeNativeDrag();
    this.parent.getCurrent()?.onPointerMove?.(info);
  };
  override onPointerUp: NonNullable<StateNode['onPointerUp']> = info => {
    const { target, drill } = this.press, editor = this.editor;
    if (info.pointerId !== this.press.info.pointerId) return;
    if (editor.getAncestorPageId(target.id) === editor.getCurrentPageId() && !editor.isShapeOrAncestorLocked(target) &&
        !editor.getInstanceState().isReadonly) {
      editor.run(() => {
        const group = drill && editor.findShapeAncestor(target, shape => shape.type === 'group');
        if (group) editor.setFocusedGroup(group.id);
        if (!info.shiftKey) editor.select(target.id);
        else if (editor.getSelectedShapeIds().includes(target.id)) editor.deselect(target.id);
        else editor.setSelectedShapes([...editor.getSelectedShapeIds().filter(id =>
          !editor.hasAncestor(target, id) && !editor.hasAncestor(id, target.id)), target.id]);
      }, { history: 'ignore' });
    }
    editor.cancelDoubleClick();
    this.parent.transition('idle');
  };
  override onCancel = () => { this.parent.transition('idle'); };
  override onInterrupt = this.onCancel;
  override onComplete = this.onCancel;
}

export function installDrawingPickHit(editor: Editor): () => void {
  const select = editor.getStateDescendant('select'), children = select?.children;
  const idle = children?.idle, nativeDown = idle?.onPointerDown;
  if (!select || !children || !idle || !nativeDown) return () => {};
  const state = new PointingPickMember(editor, select);
  children[state.id] = state;
  let forwarding = false;
  const down: typeof nativeDown = info => {
    // Idle re-enters its own handler when it resolves a canvas hit to a shape.
    if (forwarding) return nativeDown.call(idle, info);
    const native = (event = info) => {
      forwarding = true;
      try { nativeDown.call(idle, event); } finally { forwarding = false; }
    };
    if (info.button !== 0 || editor.getInstanceState().isReadonly || editor.getIsMenuOpen() ||
        isCadNodeEditing(editor) || isDrawingPointerGestureActive(editor) || info.target === 'handle' ||
        (info.target === 'selection' && info.handle)) return native();
    const point = editor.inputs.currentPagePoint;
    if (!info.ctrlKey && !info.altKey) {
      if (info.target !== 'canvas') return native();
      const hit = firstDrawingPickHit(editor, point);
      if (hit) return native({ ...info, target: 'shape', shape: hit });
      return native();
    }
    const candidates = new Map<string, TLShape>();
    for (const shape of pickHits(editor, point)) {
      const candidate = info.ctrlKey ? shape : editor.getOutermostSelectableShape(shape);
      candidates.set(candidate.id, candidate);
      if (!info.altKey) break;
    }
    const stack = [...candidates.values()];
    const drill = info.ctrlKey && stack.some(shape => editor.findShapeAncestor(shape, parent => parent.type === 'group'));
    if (!stack.length || !drill && stack.length < 2) return native();
    const selected = editor.getSelectedShapeIds();
    const current = stack.findIndex(shape => selected.includes(shape.id));
    const target = info.altKey && info.shiftKey ? stack.find(shape => !selected.includes(shape.id)) ?? stack[0]
      : stack[info.altKey ? (current + 1) % stack.length : 0];
    select.transition(state.id, { info, target, drill, resumeNativeDrag: native } satisfies ModifiedPress);
  };
  idle.onPointerDown = down;
  return () => {
    if (select.getCurrent() === state) select.transition('idle');
    if (idle.onPointerDown === down) idle.onPointerDown = nativeDown;
    if (children[state.id] === state) delete children[state.id];
  };
}
