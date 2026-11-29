import { registerCanvasDraft } from './canvas-document';
import { StateNode, createShapeId, DefaultColorStyle, type TLEventHandlers, type TLShapeId } from '@tldraw/tldraw';
import { validCadPoint, type CadPoint } from './cad-settings';
import { clearCadSnap, snapCadPoint } from './cad-snap';
import { isCadSnapSuppressed } from './cad-snap-settings';
import { cadConstruction, threePointBoxGeometry, threePointCurveGeometry, threePointGeometry,
  type ThreePointKind, type ThreePointCurveMode } from './cad-construction';
import { tryNewCadOutlineMeta } from './drawing-outline-defaults';

class CadThreePointTool extends StateNode {
  protected kind: ThreePointKind = 'arc';
  private points: CadPoint[] = [];
  private shapeId: TLShapeId | null = null;
  private baselineDrag: { pointerId: number; origin: CadPoint } | null = null;
  private baselineMode: ThreePointCurveMode = 'free';
  private pageId: string | null = null;
  private mark: string | null = null;
  private clearDraft: () => void = () => {};
  override onEnter = () => {
    this.clearDraft();
    this.clearDraft = registerCanvasDraft(this.editor, () => this.shapeId ? { id: this.shapeId, props: null } : null);
    clearCadSnap(this.editor);
    this.points = []; this.shapeId = null; this.mark = null; this.baselineMode = 'free';
    this.editor.selectNone(); this.editor.setCursor({ type: 'cross', rotation: 0 }); this.publish(null, false);
  };
  private publish(pointer: CadPoint | null, valid: boolean) {
    cadConstruction(this.editor).set({ kind: this.kind, points: [...this.points], pointer, valid });
  }
  private available() {
    return !this.editor.getInstanceState().isReadonly && (!this.pageId || this.editor.getCurrentPageId() === this.pageId);
  }
  private pointer() {
    // Ctrl chooses the curve family here. Keep the document's snap setting
    // active while the circular modifier is held.
    const curve = this.kind === 'curve';
    return snapCadPoint(this.editor, this.editor.inputs.currentPagePoint, this.shapeId,
      curve && this.points.length === 1 ? this.points[0] : undefined,
      curve ? { enabled: this.editor.user.getIsSnapMode() && !isCadSnapSuppressed(this.editor) } : undefined);
  }
  private curveMode(): ThreePointCurveMode {
    return this.editor.inputs.ctrlKey ? 'circular' : this.editor.inputs.shiftKey ? 'symmetric' : this.baselineMode;
  }
  private preview(point: CadPoint) {
    const [a, b] = this.points;
    const geometry = !b ? null : this.kind === 'curve' ? threePointCurveGeometry(a, b, point, this.curveMode())
      : this.kind === 'ellipse' || this.kind === 'rectangle' ? threePointBoxGeometry(this.kind, a, b, point)
      : threePointGeometry(this.kind, a, b, point);
    if (geometry && this.shapeId) {
      if (this.editor.getShape(this.shapeId)) this.editor.updateShape({ id: this.shapeId, ...geometry });
      else {
        const meta = tryNewCadOutlineMeta(this.editor); if (!meta) { this.publish(point, false); return false; }
        this.editor.createShape({ id: this.shapeId, parentId: this.editor.getCurrentPageId(), ...geometry,
          props: { ...geometry.props, color: this.editor.getStyleForNextShape(DefaultColorStyle) }, meta });
      }
    } else if (this.shapeId && this.editor.getShape(this.shapeId)) this.editor.deleteShapes([this.shapeId]);
    const valid = !!geometry && !!this.shapeId && !!this.editor.getShape(this.shapeId);
    this.publish(point, valid); return valid;
  }
  override onPointerDown: TLEventHandlers['onPointerDown'] = info => {
    if (info.button !== 0) return;
    if (!this.available()) { this.cancel(); return; }
    const point = this.pointer(); if (!validCadPoint(point)) return;
    if (this.points.length === 2) { if (this.preview(point)) this.finish(); return; }
    if (this.points.some(p => Math.hypot(p.x - point.x, p.y - point.y) < 1e-6)) return;
    if (!this.shapeId) {
      if (this.editor.getCurrentPageShapeIds().size >= this.editor.options.maxShapesPerPage) return;
      this.pageId = this.editor.getCurrentPageId();
      if (this.kind === 'ellipse' || this.kind === 'rectangle' || this.kind === 'curve') {
        const { x, y } = this.editor.inputs.currentPagePoint;
        this.baselineDrag = { pointerId: info.pointerId, origin: { x, y } };
      }
      this.shapeId = createShapeId(); this.mark = `cad-three-point-${this.shapeId}`; this.editor.mark(this.mark);
    }
    if (this.kind === 'curve' && this.points.length === 1) this.baselineMode = this.curveMode();
    this.points.push(point); this.publish(point, false);
  };
  override onPointerUp: TLEventHandlers['onPointerUp'] = info => {
    const drag = this.baselineDrag;
    if (!drag || info.pointerId !== drag.pointerId || this.points.length !== 1) return;
    this.baselineDrag = null;
    if (!this.available()) { this.cancel(); return; }
    const raw = this.editor.inputs.currentPagePoint;
    if (Math.hypot(raw.x - drag.origin.x, raw.y - drag.origin.y) * this.editor.getZoomLevel() < 4) return;
    const point = this.pointer(), start = this.points[0];
    if (validCadPoint(point) && Math.hypot(point.x - start.x, point.y - start.y) >= 1e-6) {
      if (this.kind === 'curve') this.baselineMode = this.curveMode();
      this.points.push(point); this.publish(point, false);
    }
  };
  override onPointerMove = () => { if (!this.available()) this.cancel(); else this.preview(this.pointer()); };
  override onKeyDown: TLEventHandlers['onKeyDown'] = info => {
    if (!this.available()) { this.cancel(); return; }
    if (info.key === 'Escape') this.cancel();
    else if (info.key === 'Enter' && this.preview(this.pointer())) this.finish();
    else if (info.key === 'Backspace') { if (!this.points.length) this.cancel(); else { this.points.pop(); this.baselineMode = 'free'; this.preview(this.pointer()); } }
    else if (this.kind === 'curve' && (info.key === 'Shift' || info.key === 'Control')) this.preview(this.pointer());
  };
  override onKeyUp: TLEventHandlers['onKeyUp'] = info => {
    if (!this.available()) this.cancel();
    else if (this.kind === 'curve' && (info.key === 'Shift' || info.key === 'Control')) this.preview(this.pointer());
  };
  override onCancel = () => this.cancel();
  override onComplete = () => this.cancel();
  override onInterrupt = () => this.cancel();
  override onExit = () => this.cancel(false);
  private finish() {
    this.clearDraft();
    this.baselineDrag = null; this.pageId = null;
    clearCadSnap(this.editor);
    const id = this.shapeId, mark = this.mark;
    this.shapeId = null; this.mark = null; this.points = []; cadConstruction(this.editor).set(null);
    this.editor.setCurrentTool('select'); if (id) this.editor.setSelectedShapes([id]); if (mark) this.editor.mark(`${mark}-complete`);
  }
  private cancel(select = true) {
    this.clearDraft();
    this.baselineDrag = null; this.pageId = null;
    clearCadSnap(this.editor);
    const mark = this.mark; this.mark = null; this.shapeId = null; this.points = []; cadConstruction(this.editor).set(null);
    if (mark) this.editor.bailToMark(mark); if (select) this.editor.setCurrentTool('select');
  }
}
export class CadArcThreePointTool extends CadThreePointTool { static override id = 'cad-arc-three'; }
export class CadCurveThreePointTool extends CadThreePointTool { static override id = 'cad-curve-three'; protected override kind = 'curve' as const; }
export class CadCircleThreePointTool extends CadThreePointTool { static override id = 'cad-circle-three'; protected override kind = 'circle' as const; }
export class CadRectangleThreePointTool extends CadThreePointTool { static override id = 'cad-rectangle-three'; protected override kind = 'rectangle' as const; }
export class CadEllipseThreePointTool extends CadThreePointTool { static override id = 'cad-ellipse-three'; protected override kind = 'ellipse' as const; }
