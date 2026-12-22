import { atom, StateNode, type Editor, type TLEventHandlers, type TLShape, type TLShapeId } from '@tldraw/tldraw';
import { applyDrawingAppearanceAt, copyDrawingAppearance, getDrawingAppearance, subscribeDrawingAppearance,
  type DrawingAppearance, type DrawingAppearanceError, type DrawingAppearanceFields } from './drawing-appearance';
import { firstDrawingPickHit } from './drawing-pick-hit';
import { hasCanvasDraft } from './canvas-document';
import { isDrawingPointerGestureActive } from './drawing-pointer-gesture';

interface Brush {
  phase: 'sample' | 'apply';
  source: DrawingAppearance | null;
  fields: DrawingAppearanceFields;
  notice?: DrawingAppearanceError | 'sampled' | 'applied' | 'unchanged';
}
const emptyFields = { fill: false, outline: false, opacity: false };
const initial = (source: DrawingAppearance | null): Brush => ({
  source, phase: 'sample', fields: source?.available ?? emptyFields,
});
const brushes = new WeakMap<Editor, ReturnType<typeof atom<Brush>>>();
export function appearanceBrush(editor: Editor) {
  let brush = brushes.get(editor);
  if (!brush) {
    brush = atom<Brush>('Attributes eyedropper', initial(getDrawingAppearance(editor)));
    brushes.set(editor, brush);
  }
  return brush;
}

export function changeAppearanceBrush(editor: Editor, action: Brush['phase'] | keyof DrawingAppearanceFields) {
  const brush = appearanceBrush(editor), state = brush.get();
  if (action === 'sample' || action === 'apply') {
    if (action === 'sample' || state.source) brush.set({ ...state, phase: action, notice: undefined });
  } else if (state.source?.available[action]) {
    brush.set({ ...state, fields: { ...state.fields, [action]: !state.fields[action] }, notice: undefined });
  }
}

/** Sample a leaf, then paint independent leaves without disturbing the current
 * selection. Keep the captured style in the regular appearance clipboard. */
export class DrawingEyedropperTool extends StateNode {
  static override id = 'eyedropper';
  private press?: { pointerId: number; shape: TLShape; state: Brush; sample: boolean };
  private hinted?: TLShapeId;
  private canvas: Element | null = null;
  private unsubscribe?: () => void;

  override onEnter = () => {
    const brush = appearanceBrush(this.editor);
    brush.set(initial(getDrawingAppearance(this.editor)));
    this.unsubscribe = subscribeDrawingAppearance(this.editor, () => {
      const source = getDrawingAppearance(this.editor);
      if (!source) return;
      const previous = brush.get();
      const fields = { ...source.available };
      // Keep explicitly disabled channels disabled when sampling another object.
      // Never restore a fill from an open contour or a raster-only source.
      if (previous.source) for (const key of ['fill', 'outline', 'opacity'] as const) {
        if (previous.source.available[key]) fields[key] &&= previous.fields[key];
      }
      brush.set({ source, phase: 'apply', fields, notice: Object.values(fields).some(Boolean) ? 'sampled' : 'fieldsRequired' });
    });
    this.editor.setCursor({ type: 'cross', rotation: 0 });
    this.canvas = this.editor.getContainer().querySelector('.tl-canvas');
    this.canvas?.addEventListener('pointerleave', this.clear);
    this.canvas?.addEventListener('pointercancel', this.clear);
    this.canvas?.ownerDocument.defaultView?.addEventListener('blur', this.clear);
  };

  private clear = () => {
    this.press = undefined;
    if (this.hinted) this.editor.setHintingShapes([]);
    this.hinted = undefined;
  };

  private hit() {
    // A locked reference can be sampled. It must also block painting through
    // it onto another object farther down the stack.
    if (this.editor.getInstanceState().isReadonly || hasCanvasDraft(this.editor) ||
        isDrawingPointerGestureActive(this.editor)) return;
    return firstDrawingPickHit(this.editor, this.editor.inputs.currentPagePoint, true);
  }

  override onPointerMove: TLEventHandlers['onPointerMove'] = info => {
    if (this.press && this.press.pointerId !== info.pointerId) return;
    if (this.editor.inputs.isDragging) { this.clear(); return; }
    const id = this.hit()?.id;
    if (id !== this.hinted) {
      this.editor.setHintingShapes(id ? [id] : []);
      this.hinted = id;
    }
  };

  override onPointerDown: TLEventHandlers['onPointerDown'] = info => {
    if (info.button !== 0 || this.press) return;
    const brush = appearanceBrush(this.editor), state = brush.get();
    const sample = state.phase === 'sample' || info.shiftKey;
    const shape = this.hit();
    if (!shape) {
      brush.set({ ...state, notice: sample ? 'sourceRequired' : 'targetRequired' });
      return;
    }
    this.press = { pointerId: info.pointerId, shape, state, sample };
  };

  override onPointerUp: TLEventHandlers['onPointerUp'] = info => {
    const press = this.press;
    if (!press || info.button !== 0 || info.pointerId !== press.pointerId) return;
    this.press = undefined;
    if (this.editor.inputs.isDragging) return;
    const brush = appearanceBrush(this.editor), current = brush.get();
    if (current !== press.state || this.hit() !== press.shape) {
      brush.set({ ...current, notice: 'selectionChanged' });
      return;
    }
    this.editor.cancelDoubleClick();
    if (press.sample) {
      const result = copyDrawingAppearance(this.editor, press.shape.id);
      if (result.ok === false) brush.set({ ...current, notice: result.error });
      return;
    }
    const result = applyDrawingAppearanceAt(this.editor, press.shape, current.fields);
    brush.set({ ...current, notice: result.ok === false ? result.error : result.count ? 'applied' : 'unchanged' });
  };

  override onCancel = () => { this.editor.setCurrentTool('select'); };
  override onComplete = this.clear;
  override onInterrupt = this.clear;
  override onExit = () => {
    this.clear();
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.canvas?.removeEventListener('pointerleave', this.clear);
    this.canvas?.removeEventListener('pointercancel', this.clear);
    this.canvas?.ownerDocument.defaultView?.removeEventListener('blur', this.clear);
    this.canvas = null;
  };
}
