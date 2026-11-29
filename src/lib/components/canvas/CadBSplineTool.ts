import { DefaultColorStyle, StateNode, createShapeId, type TLEventHandlers, type TLShapeId } from '@tldraw/tldraw';
import { registerCanvasDraft } from './canvas-document';
import { cadConstruction } from './cad-construction';
import { CAD_CURVE_NODE_LIMIT, validContours, type CadContour } from './cad-curves';
import { splineContours } from './cad-nurbs';
import { validCadPoint, type CadPoint } from './cad-settings';
import { clearCadSnap, snapCadPoint } from './cad-snap';
import { tryNewCadOutlineMeta } from './drawing-outline-defaults';

/** Open uniform cubic with repeated end knots. Two or three controls give
 * the corresponding line or quadratic. DXF import uses this same exact evaluator. */
export function openDrawingBSpline(controls: CadPoint[]): CadContour | null {
  if (controls.length < 2 || controls.length > CAD_CURVE_NODE_LIMIT || !controls.every(validCadPoint)) return null;
  const degree = Math.min(3, controls.length - 1), end = controls.length - degree;
  const knots = Array.from({ length: controls.length + degree + 1 }, (_, i) => Math.max(0, Math.min(end, i - degree)));
  const contour = splineContours(controls, undefined, knots, degree, false, 1).contours[0];
  for (let i = 1; i < contour.nodes.length - 1; i++) contour.nodes[i].mode = 'smooth';
  return validContours([contour]) ? contour : null;
}

export class CadBSplineTool extends StateNode {
  static override id = 'cad-bspline';
  private controls: CadPoint[] = [];
  private authored: CadContour | null = null;
  private previewTemplate: CadContour | null = null;
  private shapeId: TLShapeId | null = null;
  private pageId: string | null = null;
  private mark: string | null = null;
  private clearDraft = () => {};

  override onEnter = () => {
    this.clearDraft = registerCanvasDraft(this.editor, () => this.shapeId
      ? { id: this.shapeId, props: this.authored ? { contours: [this.authored] } : null } : null);
    this.editor.selectNone();
    this.editor.setCursor({ type: 'cross', rotation: 0 });
    this.publish(null);
  };
  private available() {
    return !this.editor.getInstanceState().isReadonly && (!this.pageId || this.pageId === this.editor.getCurrentPageId());
  }
  private pointer() {
    return snapCadPoint(this.editor, this.editor.inputs.currentPagePoint, this.shapeId, this.controls.at(-1));
  }
  private distinct(point: CadPoint) {
    const last = this.controls.at(-1);
    return validCadPoint(point) && (!last || Math.hypot(point.x - last.x, point.y - last.y) >= 1e-6);
  }
  private publish(pointer: CadPoint | null) {
    cadConstruction(this.editor).set({ kind: 'bspline', points: this.controls, pointer, valid: true });
  }
  private display(contour: CadContour | null) {
    if (!this.shapeId) return;
    const existing = this.editor.getShape(this.shapeId);
    if (!contour) {
      if (existing) this.editor.deleteShapes([this.shapeId]);
    } else if (existing) {
      this.editor.updateShape({ id: this.shapeId, type: 'cad-bezier', props: { contours: [contour] } });
    } else {
      const meta = tryNewCadOutlineMeta(this.editor);
      if (!meta) return;
      this.editor.createShape({ id: this.shapeId, type: 'cad-bezier', parentId: this.editor.getCurrentPageId(),
        x: 0, y: 0, props: { contours: [contour], color: this.editor.getStyleForNextShape(DefaultColorStyle) }, meta });
    }
  }
  private preview(point: CadPoint) {
    if (this.controls.length < 3 || !this.previewTemplate) {
      const result = openDrawingBSpline([...this.controls, point]);
      if (this.controls.length >= 3) this.previewTemplate = result;
      return result;
    }
    // A clamped cubic's last control changes only the final Bézier endpoint.
    // Its incoming handle stays on the preceding B-spline control.
    const previous = this.controls[this.controls.length - 1], nodes = this.previewTemplate.nodes;
    const last = { ...nodes[nodes.length - 1], x: point.x, y: point.y, inX: previous.x - point.x, inY: previous.y - point.y };
    const contour = { closed: false, nodes: [...nodes.slice(0, -1), last] };
    return validContours([contour]) ? contour : null;
  }
  override onPointerMove = () => {
    if (!this.available()) { this.cancel(); return; }
    const point = this.pointer();
    if (!this.controls.length) return;
    this.display(this.distinct(point) ? this.preview(point) ?? this.authored : this.authored);
    this.publish(point);
  };
  override onPointerDown: TLEventHandlers['onPointerDown'] = info => {
    if (info.button !== 0) return;
    if (!this.available()) { this.cancel(); return; }
    const point = this.pointer();
    if (!this.distinct(point)) return;
    const controls = [...this.controls, point];
    const contour = controls.length >= 2 ? this.preview(point) : null;
    if (controls.length >= 2 && !contour) return;
    if (!this.shapeId) {
      if (this.editor.getCurrentPageShapeIds().size >= this.editor.options.maxShapesPerPage || !tryNewCadOutlineMeta(this.editor)) return;
      this.shapeId = createShapeId();
      this.mark = `cad-bspline-${this.shapeId}`; this.editor.mark(this.mark);
      this.pageId = this.editor.getCurrentPageId();
    }
    this.controls = controls;
    this.previewTemplate = null;
    this.authored = contour;
    this.display(contour); this.publish(null);
    if (controls.length === CAD_CURVE_NODE_LIMIT) this.finish();
  };
  override onKeyDown: TLEventHandlers['onKeyDown'] = info => {
    if (!this.available() || info.key === 'Escape') { this.cancel(); return; }
    if (info.key === 'Enter') this.finish();
    else if (info.key === 'Backspace') {
      if (this.controls.length <= 1) { this.cancel(); return; }
      this.controls = this.controls.slice(0, -1);
      this.previewTemplate = null;
      this.authored = openDrawingBSpline(this.controls);
      this.display(this.authored); this.publish(null);
    }
  };
  private reset() {
    this.clearDraft();
    this.shapeId = null; this.pageId = null; this.mark = null;
    this.controls = []; this.authored = null; this.previewTemplate = null;
    cadConstruction(this.editor).set(null); clearCadSnap(this.editor);
  }
  private cancel(select = true) {
    const mark = this.mark;
    this.reset();
    if (mark) this.editor.bailToMark(mark);
    if (select) this.editor.setCurrentTool('select');
  }
  private finish(select = true) {
    const id = this.shapeId, mark = this.mark;
    if (!id || !this.authored || !this.available()) { this.cancel(select); return; }
    this.display(this.authored);
    if (!this.editor.getShape(id)) { this.cancel(select); return; }
    this.reset();
    if (select) this.editor.setCurrentTool('select');
    this.editor.setSelectedShapes([id]);
    if (mark) this.editor.mark(`${mark}-complete`);
  }
  override onDoubleClick = () => this.finish();
  override onComplete = () => this.finish();
  override onInterrupt = () => this.finish();
  override onCancel = () => this.cancel();
  override onExit = () => { if (this.mark) this.finish(false); else this.reset(); };
}
