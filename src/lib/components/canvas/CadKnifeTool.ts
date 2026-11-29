import { atom, StateNode, type Editor, type TLEventHandlers, type TLShapeId } from '@tldraw/tldraw';
import { cadConstruction } from './cad-construction';
import { isKnifeTarget, prepareDrawnKnife, type CadKnifePlan } from './cad-knife';
import { assertCadEditable, cadRevision, CadOperationError } from './cad-plans';
import { readCadSettings, validCadPoint, type CadPoint } from './cad-settings';
import { clearCadSnap, snapCadPoint } from './cad-snap';
import { firstDrawingPickHit } from './drawing-pick-hit';
import { requestDrawingUi } from './drawing-ui-requests';

type KnifeResult = { target: TLShapeId; plan?: CadKnifePlan; error?: string };
const reviews = new WeakMap<Editor, ReturnType<typeof atom<KnifeResult | null>>>();

export function drawnKnifeReview(editor: Editor) {
  let review = reviews.get(editor);
  if (!review) {
    review = atom<KnifeResult | null>('Drawn knife review', null);
    reviews.set(editor, review);
  }
  return review;
}

export class CadKnifeTool extends StateNode {
  static override id = 'cad-knife';
  private blade: { start: CadPoint; revision: string; target: TLShapeId } | null = null;
  private press: { pointerId: number; x: number; y: number; second: boolean } | null = null;

  override onEnter = () => {
    drawnKnifeReview(this.editor).set(null);
    this.editor.setCursor({ type: 'cross', rotation: 0 });
  };

  private snap() {
    return snapCadPoint(this.editor, this.editor.inputs.currentPagePoint, null, this.blade?.start);
  }

  override onPointerDown: TLEventHandlers['onPointerDown'] = info => {
    if (info.button !== 0 || this.press) return;
    if (this.editor.getInstanceState().isReadonly || !readCadSettings(this.editor)) { this.cancel(); return; }
    const pointer = this.editor.inputs.currentPagePoint;
    const selected = this.editor.getOnlySelectedShape();
    if (!this.blade && (!selected || !isKnifeTarget(selected) || this.editor.isShapeOrAncestorLocked(selected))) {
      const hit = firstDrawingPickHit(this.editor, pointer);
      if (hit && isKnifeTarget(hit)) {
        try { assertCadEditable(this.editor, [hit.id]); this.editor.select(hit.id); }
        catch { /* Keep waiting for editable artwork. */ }
      }
      return;
    }
    const second = !!this.blade;
    if (!this.blade) {
      if (!selected) return;
      const start = this.snap();
      if (!validCadPoint(start)) return;
      this.blade = { start, revision: cadRevision(this.editor), target: selected.id };
      cadConstruction(this.editor).set({ kind: 'knife', points: [start], pointer: start, valid: true });
    }
    this.press = { pointerId: info.pointerId, x: pointer.x, y: pointer.y, second };
  };

  override onPointerMove: TLEventHandlers['onPointerMove'] = info => {
    if (this.press && this.press.pointerId !== info.pointerId) return;
    if (this.editor.getInstanceState().isReadonly || this.blade && this.editor.getOnlySelectedShape()?.id !== this.blade.target) {
      this.cancel(); return;
    }
    if (!this.blade && !isKnifeTarget(this.editor.getOnlySelectedShape())) return;
    const point = this.snap();
    if (this.blade && validCadPoint(point))
      cadConstruction(this.editor).set({ kind: 'knife', points: [this.blade.start], pointer: point, valid: true });
  };

  override onPointerUp: TLEventHandlers['onPointerUp'] = info => {
    if (!this.blade || !this.press || info.pointerId !== this.press.pointerId) return;
    const press = this.press;
    this.press = null;
    const pointer = this.editor.inputs.currentPagePoint;
    if (!press.second && Math.hypot(pointer.x - press.x, pointer.y - press.y) * this.editor.getZoomLevel() < 4) return;
    const settings = readCadSettings(this.editor);
    if (!settings || this.editor.getInstanceState().isReadonly || this.editor.getOnlySelectedShape()?.id !== this.blade.target) { this.cancel(); return; }
    const end = this.snap();
    if (!validCadPoint(end) || Math.hypot(end.x - this.blade.start.x, end.y - this.blade.start.y) < 1e-7) return;
    const { start, target, revision } = this.blade;
    try {
      if (cadRevision(this.editor) !== revision) throw new CadOperationError('stale');
      drawnKnifeReview(this.editor).set({ target, plan: prepareDrawnKnife(this.editor, settings, start, end) });
    } catch (error) {
      drawnKnifeReview(this.editor).set({ target, error: error instanceof CadOperationError ? error.code : 'failed' });
    }
    this.cancel();
    requestDrawingUi(this.editor, { kind: 'cad', action: 'knife' });
  };

  private cancel() { this.editor.setCurrentTool('select'); }
  override onCancel = () => this.cancel();
  override onInterrupt = () => this.cancel();
  override onComplete = () => this.cancel();
  override onExit = () => {
    this.blade = null;
    this.press = null;
    cadConstruction(this.editor).set(null);
    clearCadSnap(this.editor);
  };
}
