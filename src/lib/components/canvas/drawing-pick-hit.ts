import { computed, pointInPolygon, StateNode, type Editor, type TLPointerEventInfo, type TLShape, type VecLike } from '@tldraw/tldraw';
import { isCadNodeEditing } from './cad-node-selection';
import { isDrawingPointerGestureActive } from './drawing-pointer-gesture';

/** Pick uses paint order and the shape's actual contours, including holes and clips. */
function* pickHits(editor: Editor, point: VecLike, shapes = editor.getCurrentPageRenderingShapesSorted(), includeLocked = false) {
  const margin = editor.options.hitTestMargin / editor.getZoomLevel();
  for (let index = shapes.length - 1; index >= 0; index--) {
    const shape = shapes[index];
    if (shape.type === 'group' || !shape.opacity) continue;
    if (!editor.getShapePageBounds(shape)?.containsPoint(point, margin)) continue;
    if (!includeLocked && editor.isShapeOrAncestorLocked(shape)) continue;
    if (editor.findShapeAncestor(shape, ancestor => ancestor.opacity === 0)) continue;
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
    // A frame masks the layer below it, even when its empty interior is hit.
    if (!inside && editor.isPointInShape(shape, point, { hitInside: true })) break;
  }
}

export function firstDrawingPickHit(editor: Editor, point: VecLike, includeLocked = false): TLShape | undefined {
  for (const shape of pickHits(editor, point, editor.getCurrentPageRenderingShapesSorted(), includeLocked)) return shape;
  return undefined;
}

interface ModifiedPress {
  info: TLPointerEventInfo;
  target: TLShape;
  drill: boolean;
  stillUnderPointer: () => boolean;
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
    const { drill } = this.press, editor = this.editor;
    if (info.pointerId !== this.press.info.pointerId) return;
    const target = editor.getShape(this.press.target.id);
    if (target && editor.getAncestorPageId(target) === editor.getCurrentPageId() && !editor.isShapeOrAncestorLocked(target) &&
        !editor.getInstanceState().isReadonly && this.press.stillUnderPointer()) {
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

/** Blank space inside a multi-selection or a compound contour is still paper.
 * Dragging there starts a marquee. The center X has its own selection target. */
class PointingPickPaper extends StateNode {
  static override id = 'pointing_pick_paper';
  private pointerId = -1;
  override onEnter = (info: TLPointerEventInfo) => {
    this.pointerId = info.pointerId;
    if (!info.shiftKey && this.editor.getSelectedShapeIds().length) {
      this.editor.mark('selecting none');
      this.editor.selectNone();
    }
  };
  override onPointerMove: NonNullable<StateNode['onPointerMove']> = info => {
    if (info.pointerId === this.pointerId && this.editor.inputs.isDragging) this.parent.transition('brushing', info);
  };
  override onPointerUp: NonNullable<StateNode['onPointerUp']> = info => {
    if (info.pointerId !== this.pointerId) return;
    const group = this.editor.getFocusedGroup();
    if (!info.shiftKey && group && !this.editor.isPointInShape(group, this.editor.inputs.currentPagePoint, { hitInside: true })) {
      this.editor.setFocusedGroup(null);
    }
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
  const paper = new PointingPickPaper(editor, select);
  children[state.id] = state;
  children[paper.id] = paper;
  // Selection changes can produce an equivalent list of visible shapes. Keep
  // its identity stable so cycling through a dense stack reuses contour tests.
  const visible = computed('Pick paint order', () => editor.getCurrentPageRenderingShapesSorted(), {
    isEqual: (a, b) => a.length === b.length && a.every((shape, index) => shape === b[index]),
  });
  let overlap: { point: VecLike; read: () => TLShape[] } | undefined;
  function overlapAt(point: VecLike) {
    if (!overlap || overlap.point.x !== point.x || overlap.point.y !== point.y) {
      const hits = computed('Pick overlaps at pointer', () => [...pickHits(editor, point, visible.get())]);
      overlap = { point, read: () => hits.get() };
    }
    return overlap.read();
  }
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
    if (!info.ctrlKey && !info.altKey && !info.shiftKey) {
      if (info.target !== 'canvas') return native();
      const hit = firstDrawingPickHit(editor, point);
      if (hit) return native({ ...info, target: 'shape', shape: hit });
      select.transition(paper.id, info);
      return;
    }
    const start = point.clone();
    const pick = computed('Modified Pick target', () => {
      const candidates = new Map<string, TLShape>();
      let first: TLShape | undefined;
      for (const shape of info.altKey ? overlapAt(start) : pickHits(editor, start)) {
        first ??= shape;
        let candidate = editor.getOutermostSelectableShape(shape);
        if (info.ctrlKey && info.altKey) candidate = shape;
        else if (info.ctrlKey && candidate.type === 'group') {
          // Each Ctrl-click opens one more level of a nested group.
          const outer = candidate;
          candidate = editor.getOutermostSelectableShape(shape, ancestor => ancestor.id !== outer.id);
        }
        candidates.set(candidate.id, candidate);
        if (!info.altKey) break;
      }
      const stack = [...candidates.values()];
      const selected = new Set(editor.getSelectedShapeIds());
      const current = stack.findIndex(shape => selected.has(shape.id));
      const target = info.altKey && info.shiftKey ? stack.find(shape => !selected.has(shape.id)) ?? stack[0]
        : info.altKey && stack.length ? stack[(current + 1) % stack.length] : stack[0];
      const drill = !!(info.ctrlKey && target && editor.findShapeAncestor(target, parent => parent.type === 'group'));
      return { first, target, drill, count: stack.length };
    });
    const { first, target, drill, count } = pick.get();
    const shiftPick = info.shiftKey && !info.ctrlKey && !info.altKey && info.target !== 'selection';
    if (!first || !target) {
      if (shiftPick && info.target === 'canvas') select.transition(paper.id, info);
      else native();
      return;
    }
    if (!shiftPick && !drill && count < 2) return native();
    const stillUnderPointer = () => pick.get().target?.id === target.id;
    // By the first drag event the pointer can already be over a different shape.
    // Give the native tool the artwork and page point from the original press.
    const pressedId = first.id;
    const resumeNativeDrag = () => {
      const pressed = editor.getShape(pressedId);
      if (!pressed || editor.getInstanceState().isReadonly || editor.isShapeOrAncestorLocked(pressed) ||
          editor.getAncestorPageId(pressed) !== editor.getCurrentPageId()) return;
      const current = editor.inputs.currentPagePoint;
      editor.inputs.currentPagePoint = start;
      try { native(info.target === 'selection' ? info : { ...info, target: 'shape', shape: pressed }); }
      finally { editor.inputs.currentPagePoint = current; }
    };
    select.transition(state.id, { info, target, drill, stillUnderPointer, resumeNativeDrag } satisfies ModifiedPress);
  };
  idle.onPointerDown = down;
  return () => {
    if (select.getCurrent() === state || select.getCurrent() === paper) select.transition('idle');
    if (idle.onPointerDown === down) idle.onPointerDown = nativeDown;
    if (children[state.id] === state) delete children[state.id];
    if (children[paper.id] === paper) delete children[paper.id];
  };
}
