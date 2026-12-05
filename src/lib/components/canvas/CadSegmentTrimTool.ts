import { atom, StateNode, type Editor, type TLEventHandlers } from '@tldraw/tldraw';
import { DrawingSegmentTrim, type SegmentTrimReview, type TrimIssue } from './drawing-segment-trim';

type TrimHover = { review?: SegmentTrimReview; issue?: TrimIssue };
const states = new WeakMap<Editor, ReturnType<typeof atom<TrimHover>>>();
export function segmentTrimHover(editor: Editor) {
  let hover = states.get(editor);
  if (!hover) {
    hover = atom<TrimHover>('Segment trim hover', {});
    states.set(editor, hover);
  }
  return hover;
}

export class CadSegmentTrimTool extends StateNode {
  static override id = 'cad-segment-trim';
  private trim: DrawingSegmentTrim | null = null;
  private press: { pointerId: number; review: SegmentTrimReview } | null = null;
  private canvas: Element | null = null;

  override onEnter = () => {
    this.trim = new DrawingSegmentTrim(this.editor);
    this.editor.setCursor({ type: 'cross', rotation: 0 });
    this.canvas = this.editor.getContainer().querySelector('.tl-canvas');
    this.canvas?.addEventListener('pointerleave', this.clear);
    this.canvas?.addEventListener('pointercancel', this.clear);
    this.canvas?.ownerDocument.defaultView?.addEventListener('blur', this.clear);
  };

  private clear = () => {
    this.press = null;
    segmentTrimHover(this.editor).set({});
  };

  private update() {
    const hover = this.trim?.review(this.editor.inputs.currentPagePoint) ?? {};
    const state = segmentTrimHover(this.editor), previous = state.get();
    if (previous.issue !== hover.issue || previous.review?.scene !== hover.review?.scene ||
        previous.review?.source !== hover.review?.source || previous.review?.removed !== hover.review?.removed) state.set(hover);
    return hover.review;
  }

  override onPointerMove: TLEventHandlers['onPointerMove'] = info => {
    if (this.press && this.press.pointerId !== info.pointerId) return;
    if (this.editor.inputs.isDragging) this.press = null;
    this.update();
  };

  override onPointerDown: TLEventHandlers['onPointerDown'] = info => {
    if (info.button !== 0 || this.press) return;
    const review = this.update();
    if (review) this.press = { pointerId: info.pointerId, review };
  };

  override onPointerUp: TLEventHandlers['onPointerUp'] = info => {
    if (info.button !== 0 || info.pointerId !== this.press?.pointerId) return;
    const { review: pressed } = this.press;
    this.press = null;
    if (this.editor.inputs.isDragging) return;
    const current = this.update();
    if (!current || pressed.scene !== current.scene || pressed.source !== current.source || pressed.removed !== current.removed) return;
    if (!this.trim?.apply(current)) segmentTrimHover(this.editor).set({ issue: 'changed' });
    else this.clear();
  };

  override onCancel = () => { this.editor.setCurrentTool('select'); };
  override onComplete = this.clear;
  override onInterrupt = this.clear;
  override onExit = () => {
    this.clear();
    this.trim = null;
    this.canvas?.removeEventListener('pointerleave', this.clear);
    this.canvas?.removeEventListener('pointercancel', this.clear);
    this.canvas?.ownerDocument.defaultView?.removeEventListener('blur', this.clear);
    this.canvas = null;
  };
}
