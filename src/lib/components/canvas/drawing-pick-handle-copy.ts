import { getPointerInfo, type Editor, type StateNode, type TLPointerEventInfo, type TLRecord } from '@tldraw/tldraw';
import { canDuplicateMovingSelection, drawingCopyFitsDocument } from './drawing-duplicate';
import { setDrawingSkewMode } from './drawing-pick-skew';

/** Incorporate fields changed by a second writer into the shape's pre-drag
 * values. CAD geometry lives in props, so preserve independent style changes
 * there as well as on the outer record. */
function retainEdits(base: any, last: any, current: any, nested = true): any {
  if (last === current) return base;
  if (!base || !last || !current) return current;
  const restored = { ...base };
  for (const key of new Set([...Object.keys(last), ...Object.keys(current)])) {
    if (last[key] === current[key]) continue;
    if (!(key in current)) delete restored[key];
    else restored[key] = nested && (key === 'props' || key === 'meta')
      ? retainEdits(base[key], last[key], current[key], false) : current[key];
  }
  return restored;
}

export type PickHandleTransform = 'resizing' | 'rotating';
type HandleState = StateNode & { markId: string; info: TLPointerEventInfo & { target: 'selection'; onInteractionEnd?: string; isCreating?: boolean } };
let sequence = 0;

/** Capture only records updated from inside the native handle callbacks. An
 * unrelated edit may land between two mouse events, even under the same Undo
 * mark. Rewinding that whole mark at drop would discard the other edit. */
export function trackDrawingHandlePreview(editor: Editor, kind: PickHandleTransform, copying: () => boolean) {
  const state = editor.getStateDescendant(`select.${kind}`)!;
  const page = editor.getCurrentPageId(), selected = new Set(editor.getSelectedShapeIds());
  const changes = new Map<TLRecord['id'], { before: TLRecord | undefined; after: TLRecord | undefined }>();
  let stale = false;
  function remember(before: TLRecord | undefined, after: TLRecord | undefined) {
    const record = (after ?? before)!;
    if (!editor.store.scopedTypes.document.has(record.typeName)) return;
    const previous = changes.get(record.id);
    if (previous) {
      if (previous.after !== before) {
        stale = true;
        previous.before = retainEdits(previous.before, previous.after, before);
      }
      previous.after = after;
    } else changes.set(record.id, { before, after });
  }
  const restore = () => {
    const put: TLRecord[] = [], remove: TLRecord['id'][] = [];
    for (const [id, change] of changes) {
      const current = editor.store.get(id);
      if (current !== change.after) stale = true;
      const original = retainEdits(change.before, change.after, current);
      if (original === current) continue;
      if (original) put.push(original); else remove.push(id);
    }
    changes.clear();
    if (remove.length) editor.store.remove(remove);
    if (put.length) editor.store.put(put);
    const ids = editor.getSelectedShapeIds();
    return !stale && page === editor.getCurrentPageId() && ids.length === selected.size && ids.every(id => selected.has(id));
  };
  const cleanups: (() => void)[] = [];
  for (const key of ['onEnter', 'onPointerMove', 'onKeyDown', 'onKeyUp'] as const) {
    const original = state[key];
    if (!original) continue;
    const tracked = (...args: any[]) => {
      const diff = editor.store.extractingChanges(() => Reflect.apply(original, state, args));
      for (const record of Object.values(diff.added)) remember(undefined, record);
      for (const [before, after] of Object.values(diff.updated)) remember(before, after);
      for (const record of Object.values(diff.removed)) remember(record, undefined);
    };
    state[key] = tracked;
    cleanups.push(() => { if (state[key] === tracked) Object.assign(state, { [key]: original }); });
  }
  const cancel = state.onCancel;
  const cancelCopy: NonNullable<typeof cancel> = info => {
    if (!copying()) { cancel?.call(state, info); return; }
    editor.setCurrentTool('select.idle');
    restore();
  };
  state.onCancel = cancelCopy;
  return { restore, dispose() {
    for (const cleanup of cleanups) cleanup();
    if (state.onCancel === cancelCopy) state.onCancel = cancel;
  } };
}

/** The live native preview owns the initial history mark. At the drop point
 * restart the same native transform on the duplicates, preserving the press
 * origin, shape-specific callbacks, bindings, constraints and final rotation snap. */
export function dropDrawingHandleCopy(editor: Editor, kind: PickHandleTransform, event: PointerEvent, preview: ReturnType<typeof trackDrawingHandlePreview>) {
  const path = `select.${kind}`;
  editor.dispatch({ type: 'misc', name: 'tick', elapsed: 0 });
  if (!editor.isIn(path)) return;
  const state = editor.getStateDescendant(path) as HandleState;
  const { info, markId } = state;
  if (!markId || info?.target !== 'selection' || info.isCreating || info.onInteractionEnd) return;
  const pointer = getPointerInfo(event);
  const up = { ...pointer, type: 'pointer', name: 'pointer_up', target: 'canvas', button: 0 } as const;
  editor.run(() => {
    editor.setCurrentTool('select.idle');
    preview.dispose();
    const fresh = preview.restore();
    const sources = [...editor.getSelectedShapeIds()];
    if (!fresh || !canDuplicateMovingSelection(editor)) { editor.dispatch(up); return; }
    const copyMark = `Pick handle copy ${++sequence}`;
    editor.mark(copyMark);
    try {
      const existing = new Set(editor.getCurrentPageShapeIds()), count = editor.getShapeAndDescendantIds(sources).size;
      editor.duplicateShapes(sources);
      const copies = editor.getSelectedShapeIds();
      if (copies.length !== sources.length || copies.some(id => existing.has(id)) ||
          editor.getCurrentPageShapeIds().size !== existing.size + count) throw new Error('Incomplete handle copy');

      editor.setCurrentTool(path, info);
      editor.dispatch({ ...up, name: 'pointer_move' });
      editor.dispatch(up);
      if (!drawingCopyFitsDocument(editor)) throw new Error('Handle copy exceeds drawing capacity');
      // Native resize/rotate creates its own mark on entry. The user expects
      // Undo to remove the transformed copies in one step.
      editor.squashToMark(copyMark);
      if (kind === 'rotating') setDrawingSkewMode(editor, true);
    } catch {
      editor.setCurrentTool('select.idle');
      editor.bailToMark(copyMark);
      if (editor.inputs.isPointing) editor.dispatch(up);
    }
  });
}
