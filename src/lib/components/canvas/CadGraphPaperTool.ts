import {
  atom, createShapeId, DefaultColorStyle, StateNode, type Editor, type TLEventHandlers
} from '@tldraw/tldraw';
import { registerCanvasDraft } from './canvas-document';
import { nodeAt } from './cad-curves';
import {
  graphPaperDraft, graphPaperLayout, graphPaperOptions, graphPaperPaths,
  type GraphPaperDraft, type GraphPaperLayout
} from './cad-graph-paper';
import { applyCadPlan, makeCadPlan, type CadPlannedShape } from './cad-plans';
import { DEFAULT_CAD_SETTINGS, readCadSettings, validCadPoint, type CadPoint } from './cad-settings';
import { clearCadSnap, snapCadPoint } from './cad-snap';
import { newCadOutlineMeta } from './drawing-outline-defaults';

function session(editor: Editor) {
  return {
    draft: atom('Graph paper fields', graphPaperDraft(readCadSettings(editor))),
    preview: atom<GraphPaperLayout | null>('Graph paper preview', null),
    issue: atom<'invalid' | 'small' | 'failed' | null>('Graph paper status', null)
  };
}
const sessions = new WeakMap<Editor, ReturnType<typeof session>>();
export function graphPaperSession(editor: Editor) {
  let value = sessions.get(editor);
  if (!value) { value = session(editor); sessions.set(editor, value); }
  return value;
}

export function createGraphPaper(editor: Editor, layout: GraphPaperLayout) {
  if (editor.getInstanceState().isReadonly) return false;
  try {
    const settings = readCadSettings(editor) ?? DEFAULT_CAD_SETTINGS;
    const paths = graphPaperPaths(layout);
    const meta = newCadOutlineMeta(editor, settings), color = editor.getStyleForNextShape(DefaultColorStyle);
    const contours = paths.map(({ closed, points }) => ({
      closed, nodes: points.map(p => nodeAt({ x: layout.x + p.x, y: layout.y + p.y }))
    }));
    const shapes: CadPlannedShape[] = paths.map(({ closed, points }) => {
      const first = points[0];
      return {
        type: 'cad-path', x: layout.x + first.x, y: layout.y + first.y, meta,
        props: { closed, color, points: points.map(p => ({ x: p.x - first.x, y: p.y - first.y })) }
      };
    });
    const name = layout.columns + ' × ' + layout.rows;
    const plan = makeCadPlan(editor, settings, contours, { name, shapes, groupResult: true });
    return applyCadPlan(editor, plan, ids => {
      for (const [i, id] of ids.entries()) {
        const actual = editor.getShapePageTransform(id).point();
        if (!(Math.hypot(actual.x - shapes[i].x, actual.y - shapes[i].y) <= 1e-6))
          throw new Error('Grid placement changed');
      }
    });
  } catch { return false; }
}

type Drag = { start: CadPoint; pointerId: number; page: string; settings: string; draft: GraphPaperDraft };

/** No temporary grid shapes enter the store. A pointer release commits one CAD plan. */
export class CadGraphPaperTool extends StateNode {
  static override id = 'cad-graph-paper';
  private drag: Drag | null = null;
  private clearDraft = () => {};

  override onEnter = () => {
    this.clearGridGesture();
    this.editor.selectNone();
    this.editor.setCursor({ type: 'cross', rotation: 0 });
  };

  private clearGridGesture() {
    this.drag = null;
    this.clearDraft();
    clearCadSnap(this.editor);
    const state = graphPaperSession(this.editor);
    state.preview.set(null);
    state.issue.set(null);
  }

  private point(square: boolean) {
    const p = this.editor.inputs.currentPagePoint;
    if (square) { clearCadSnap(this.editor); return { x: p.x, y: p.y }; }
    return snapCadPoint(this.editor, p, null);
  }

  private refresh(): GraphPaperLayout | null {
    if (this.editor.getInstanceState().isReadonly) { this.clearGridGesture(); return null; }
    const state = graphPaperSession(this.editor), settings = readCadSettings(this.editor);
    const draft = state.draft.get(), options = graphPaperOptions(draft, settings);
    const drag = this.drag;
    if (drag && (drag.page !== this.editor.getCurrentPageId() || draft !== drag.draft ||
        drag.settings !== JSON.stringify(settings))) { this.clearGridGesture(); return null; }
    const square = !!drag && this.editor.inputs.shiftKey && !draft.fixed;
    const end = this.point(square);
    if (!options || (!drag && !draft.fixed)) {
      state.preview.set(null);
      if (!options) state.issue.set('invalid');
      return null;
    }
    const layout = graphPaperLayout(options, drag?.start ?? end, end, square, this.editor.inputs.altKey);
    state.preview.set(layout);
    state.issue.set(layout ? null : 'small');
    return layout;
  }

  override onPointerDown: TLEventHandlers['onPointerDown'] = info => {
    if (info.button !== 0 || this.drag || this.editor.getInstanceState().isReadonly) return;
    const start = this.point(false), state = graphPaperSession(this.editor);
    const settings = readCadSettings(this.editor), draft = state.draft.get();
    if (!validCadPoint(start) || !graphPaperOptions(draft, settings)) { state.issue.set('invalid'); return; }
    this.drag = { start, page: this.editor.getCurrentPageId(), pointerId: info.pointerId, settings: JSON.stringify(settings), draft };
    // Mark an unfinished gesture for navigation guards without creating a document record.
    const id = createShapeId();
    this.clearDraft = registerCanvasDraft(this.editor, () => this.drag ? { id, props: null } : null);
    state.issue.set(null);
    if (draft.fixed) this.refresh();
  };
  override onPointerMove: TLEventHandlers['onPointerMove'] = info => {
    if (!this.drag || this.drag.pointerId === info.pointerId) this.refresh();
  };
  override onPointerUp: TLEventHandlers['onPointerUp'] = info => {
    if (!this.drag || this.drag.pointerId !== info.pointerId) return;
    const layout = this.refresh();
    if (!this.drag) return;
    this.clearGridGesture();
    if (!layout) { graphPaperSession(this.editor).issue.set('small'); return; }
    if (!createGraphPaper(this.editor, layout) && !this.editor.getInstanceState().isReadonly) {
      this.editor.setCurrentTool('cad-graph-paper');
      graphPaperSession(this.editor).issue.set('failed');
    }
  };
  override onKeyDown: TLEventHandlers['onKeyDown'] = info => {
    if (info.key === 'Escape') this.cancel();
    else if (info.key === 'Alt' || info.key === 'Shift') this.refresh();
  };
  override onKeyUp: TLEventHandlers['onKeyUp'] = info => {
    if (info.key === 'Alt' || info.key === 'Shift') this.refresh();
  };
  private cancel() { this.clearGridGesture(); this.editor.setCurrentTool('select'); }
  override onCancel = () => this.cancel();
  override onComplete = () => this.cancel();
  override onInterrupt = () => this.cancel();
  override onExit = () => this.clearGridGesture();
}
