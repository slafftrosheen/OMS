import { atom, type Editor, type TLShapeId } from '@tldraw/tldraw';
import { drawingTransaction } from './drawing-commands';
import { assertCadEditable } from './cad-plans';
import { CAD_CURVE_NODE_LIMIT } from './cad-curves';
import { openDrawingBSpline, readBSpline, recoverBSpline, splineMetadata } from './cad-bspline-controls';
import { validCadPoint, type CadPoint } from './cad-settings';
import type { CadBezierShape } from './shapes/CadBezierShape';

interface ControlSelection { id: TLShapeId; indices: number[] }
const selectionAtom = () => atom<ControlSelection | null>('B-spline control selection', null);
const selections = new WeakMap<Editor, ReturnType<typeof selectionAtom>>();
function session(editor: Editor) {
  let state = selections.get(editor);
  if (!state) { state = selectionAtom(); selections.set(editor, state); }
  return state;
}
export function leaveBSplineControls(editor: Editor) { selections.get(editor)?.set(null); }

export function editingBSpline(editor: Editor) {
  const selection = session(editor).get();
  if (!selection) return null;
  const shape = editor.getOnlySelectedShape() as CadBezierShape | undefined;
  if (shape?.id !== selection.id || shape.type !== 'cad-bezier') return null;
  const controls = readBSpline(shape);
  if (!controls) return null;
  const indices = selection.indices.filter(index => index >= 0 && index < controls.length);
  return { shape, controls, indices, active: indices.at(-1) };
}
export function enterBSplineControls(editor: Editor) {
  const shape = editor.getOnlySelectedShape() as CadBezierShape | undefined;
  if (shape?.type !== 'cad-bezier') return false;
  try { assertCadEditable(editor, [shape.id]); } catch { return false; }
  if (!readBSpline(shape)) {
    const recovered = recoverBSpline(shape.props.contours);
    if (!recovered || !drawingTransaction(editor, () => {
      editor.updateShape({ id: shape.id, type: shape.type, meta: { ...shape.meta, omsBSpline: splineMetadata(recovered) } });
    })) return false;
  }
  session(editor).set({ id: shape.id, indices: [0] });
  return true;
}
export function selectBSplineControls(editor: Editor, indices: number[]) {
  const current = editingBSpline(editor);
  if (!current || indices.some(i => !Number.isInteger(i) || i < 0 || i >= current.controls.length)) return false;
  session(editor).set({ id: current.shape.id, indices: [...new Set(indices)] });
  return true;
}
export function pressBSplineControl(editor: Editor, index: number, extend: boolean) {
  const current = editingBSpline(editor);
  if (!current) return;
  const rest = current.indices.filter(i => i !== index);
  const included = rest.length !== current.indices.length;
  selectBSplineControls(editor, extend ? included ? rest : [...rest,index] : included ? [...rest,index] : [index]);
}

function splineUpdate(shape: CadBezierShape, controls: CadPoint[]) {
  const contour = openDrawingBSpline(controls);
  return contour ? { id: shape.id, type: shape.type, props: { contours: [contour] },
    meta: { ...shape.meta, omsBSpline: splineMetadata(controls) } } : null;
}

/** Native handle drag owns its own history mark. Move the other selected
 * controls by the same local displacement as the handle being dragged. */
export function movedBSplineControls(shape: CadBezierShape, controls: CadPoint[], indices: number[], index: number, point: CadPoint) {
  if (!controls[index] || !validCadPoint(point)) return null;
  const selected = new Set(indices.includes(index) ? indices : [index]);
  const dx = point.x - controls[index].x, dy = point.y - controls[index].y;
  return splineUpdate(shape, controls.map((p, i) => selected.has(i) ? { x: p.x + dx, y: p.y + dy } : p));
}

function editable(editor: Editor) {
  const state = editingBSpline(editor);
  if (!state || state.active === undefined || !editor.isIn('select.idle')) return null;
  try { assertCadEditable(editor, [state.shape.id]); } catch { return null; }
  return { ...state, active: state.active };
}

export function placeBSplineControls(editor: Editor, pagePoint: CadPoint, relative = false) {
  const state = editable(editor);
  if (!state || !validCadPoint(pagePoint)) return false;
  const { shape, controls, indices, active } = state;
  const previous = editor.getShapePageTransform(shape).applyToPoint(controls[active]);
  const target = relative ? { x: previous.x + pagePoint.x, y: previous.y + pagePoint.y } : pagePoint;
  if (!validCadPoint(target)) return false;
  const patch = movedBSplineControls(shape, controls, indices, active, editor.getPointInShapeSpace(shape, target));
  return !!patch && drawingTransaction(editor, () => editor.updateShape(patch));
}
export function changeBSplineCount(editor: Editor, action: 'insert' | 'remove') {
  const state = editable(editor);
  if (!state) return false;
  const { shape, controls, indices, active } = state;
  let next: CadPoint[], selected: number;
  if (action === 'remove') {
    const removed = new Set(indices);
    if (controls.length - removed.size < 2) return false;
    next = controls.filter((_, i) => !removed.has(i));
    selected = Math.min(Math.min(...indices), next.length - 1);
  } else {
    if (controls.length >= CAD_CURVE_NODE_LIMIT) return false;
    const at = Math.min(active, controls.length - 2), a = controls[at], b = controls[at+1];
    selected = at + 1;
    next = [...controls.slice(0, selected), { x: (a.x+b.x)/2, y: (a.y+b.y)/2 }, ...controls.slice(selected)];
  }
  const patch = splineUpdate(shape, next);
  if (!patch || !drawingTransaction(editor, () => editor.updateShape(patch))) return false;
  session(editor).set({ id: shape.id, indices: [selected] });
  return true;
}
