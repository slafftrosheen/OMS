import { atom, StateNode, type Editor, type TLEventHandlers, type TLPageId } from '@tldraw/tldraw';
import { validCadPoint, type CadPoint } from './cad-settings';
import { clearCadSnap, snapCadPoint } from './cad-snap';
import { applyDrawingGuideChange, DrawingGuideError, drawingGuidesRevision, MAX_DRAWING_GUIDES, prepareDrawingGuideChange, readDrawingGuides, selectedDrawingGuide, type DrawingGuide, type DrawingGuideGeometry } from './drawing-guides';
import { drawingGuideNotice } from './drawing-guide-drag';
import { guideThroughPoint, type GuideRelation } from './drawing-guide-construction';

export interface GuideReferenceRequest {
  guideId: string;
  relation: GuideRelation;
  revision: string;
}

interface GuideDraft {
  page: TLPageId;
  revision: string;
  first: CadPoint | null;
  reference?: { guide: DrawingGuide; relation: GuideRelation };
  geometry: DrawingGuideGeometry | null;
}

const drafts = new WeakMap<Editor, ReturnType<typeof atom<GuideDraft | null>>>();
export function twoPointGuideDraft(editor: Editor) {
  let draft = drafts.get(editor);
  if (!draft) {
    draft = atom<GuideDraft | null>('Two-point guide', null);
    drafts.set(editor, draft);
  }
  return draft;
}

function through(first: CadPoint, end: CadPoint, constrained: boolean): DrawingGuideGeometry | null {
  const dx = end.x - first.x;
  const dy = end.y - first.y;
  if (Math.hypot(dx, dy) < 1e-7) return null;
  const raw = Math.atan2(-dy, dx) * 180 / Math.PI;
  const angle = constrained ? Math.round(raw / 15) * 15 : raw;
  return { axis: 'angle', pivot: first, angle: (angle + 360) % 360 };
}

/** Construction stays in transient editor state until the placement is released. */
export class CadGuideTool extends StateNode {
  static override id = 'cad-guide-two';
  private press: { id: number; start: CadPoint; second: boolean } | null = null;

  override onEnter = (info?: { guideReference?: GuideReferenceRequest }) => {
    drawingGuideNotice(this.editor).set(null);
    this.editor.setCursor({ type: 'cross', rotation: 0 });
    const request = info?.guideReference;
    if (!request) return;
    const guides = readDrawingGuides(this.editor);
    const guide = guides.guides.find(item => item.id === request.guideId);
    if (!guide || selectedDrawingGuide(this.editor).get() !== guide.id || this.editor.getInstanceState().isReadonly ||
        guides.locked || guides.guides.length >= MAX_DRAWING_GUIDES || request.revision !== drawingGuidesRevision(this.editor)) {
      this.cancel();
      return;
    }
    twoPointGuideDraft(this.editor).set({ page: this.editor.getCurrentPageId(), revision: request.revision,
      reference: { guide, relation: request.relation }, first: null, geometry: null });
  };
  private target(anchor?: CadPoint | null) {
    const raw = this.editor.inputs.currentPagePoint;
    if (anchor && this.editor.inputs.shiftKey) {
      clearCadSnap(this.editor);
      return { x: raw.x, y: raw.y };
    }
    return snapCadPoint(this.editor, raw, null, anchor);
  }
  private fresh(draft: GuideDraft) {
    return draft.page === this.editor.getCurrentPageId() && draft.revision === drawingGuidesRevision(this.editor) &&
      (!draft.reference || selectedDrawingGuide(this.editor).get() === draft.reference.guide.id);
  }
  private preview(draft: GuideDraft): GuideDraft {
    const { reference, first } = draft;
    const end = this.target(reference ? undefined : first);
    if (!validCadPoint(end)) return { ...draft, geometry: null };
    if (reference) return { ...draft, first: end, geometry: guideThroughPoint(reference.guide, reference.relation, end) };
    return { ...draft, geometry: first && through(first, end, this.editor.inputs.shiftKey) };
  }
  override onPointerDown: TLEventHandlers['onPointerDown'] = info => {
    if (info.button !== 0 || this.press) return;
    if (this.editor.getInstanceState().isReadonly) { this.cancel(); return; }
    const state = twoPointGuideDraft(this.editor), draft = state.get();
    if (draft && !this.fresh(draft)) { this.cancel(); return; }
    const raw = this.editor.inputs.currentPagePoint;
    if (draft?.reference) state.set(this.preview(draft));
    if (!draft) {
      const first = this.target();
      if (!validCadPoint(first)) return;
      state.set({ page: this.editor.getCurrentPageId(), revision: drawingGuidesRevision(this.editor), first, geometry: null });
    }
    this.press = { id: info.pointerId, start: { x: raw.x, y: raw.y }, second: !!draft };
  };
  override onPointerMove: TLEventHandlers['onPointerMove'] = info => {
    if (this.press && this.press.id !== info.pointerId) return;
    this.updatePreview();
  };
  private updatePreview() {
    const state = twoPointGuideDraft(this.editor), draft = state.get();
    if (this.editor.getInstanceState().isReadonly || (draft && !this.fresh(draft))) { this.cancel(); return; }
    if (draft) state.set(this.preview(draft));
    else this.target();
  }
  override onPointerUp: TLEventHandlers['onPointerUp'] = info => {
    const press = this.press, draft = twoPointGuideDraft(this.editor).get();
    if (!press || press.id !== info.pointerId || !draft) return;
    this.press = null;
    if (!this.fresh(draft) || this.editor.getInstanceState().isReadonly) { this.cancel(); return; }
    const raw = this.editor.inputs.currentPagePoint;
    if (!press.second && Math.hypot(raw.x - press.start.x, raw.y - press.start.y) * this.editor.getZoomLevel() < 4) return;
    const { geometry } = this.preview(draft);
    if (!geometry) return;
    try {
      const plan = prepareDrawingGuideChange(this.editor, { kind: 'add', ...geometry }, draft.revision);
      drawingGuideNotice(this.editor).set(applyDrawingGuideChange(this.editor, plan) ? 'created' : 'failed');
    } catch (error) { drawingGuideNotice(this.editor).set(error instanceof DrawingGuideError ? error.code : 'failed'); }
    this.cancel();
  };
  private cancel() {
    this.editor.setCurrentTool('select');
  }
  override onCancel = () => this.cancel();
  override onInterrupt = () => this.cancel();
  override onComplete = () => this.cancel();
  override onKeyDown: TLEventHandlers['onKeyDown'] = info => {
    if (info.key === 'Escape') this.cancel();
    if (info.key === 'Shift') this.updatePreview();
  };
  override onKeyUp: TLEventHandlers['onKeyUp'] = info => { if (info.key === 'Shift') this.updatePreview(); };
  override onExit = () => {
    this.press = null;
    twoPointGuideDraft(this.editor).set(null);
    clearCadSnap(this.editor);
  };
}
