import type { Editor, TLLineShape, TLShapeId } from '@tldraw/tldraw';
import type { CadPathShape } from './shapes/CadShapes';
import { assertCadEditable } from './cad-plans';
import { resolveCadDraftPoint } from './cad-polyline-draft';
import { cadPointToCanvas, canvasLengthToUnit, canvasPointToCad, validCadPoint, validCadPoints, validateCadSettings, type CadPoint, type CadSettings } from './cad-settings';
import { drawingTransaction } from './drawing-commands';
import { canWriteCadSnapSettings } from './cad-snap-settings';

function endpoints(editor: Editor) {
  const shape = editor.getOnlySelectedShape();
  if (!shape || (shape.type !== 'cad-path' && shape.type !== 'line') || editor.getShapeMask(shape.id) || (shape.meta.omsVectorPaint as { clips?: unknown[] })?.clips?.length) return null;
  if (shape.type === 'cad-path') {
    const props = (shape as CadPathShape).props;
    if (props.closed || props.points.length !== 2) return null;
    return { shape: shape as CadPathShape, first: props.points[0], last: props.points[1], startKey: null, endKey: null };
  }
  const native = shape as TLLineShape;
  if (native.props.spline !== 'line') return null;
  const handles = Object.entries(native.props.points);
  if (handles.length !== 2) return null;
  const [[startKey, first], [endKey, last]] = handles.sort((a, b) => a[1].index < b[1].index ? -1 : 1);
  return { shape: native, first, last, startKey, endKey };
}

/** Bearing follows the CAD polar tool, counterclockwise from the page X axis. */
export function readPickLine(editor: Editor, settings: CadSettings | null) {
  const line = endpoints(editor);
  if (!line || (settings && !validateCadSettings(settings))) return null;
  const transform = editor.getShapePageTransform(line.shape);
  const start = transform.applyToPoint(line.first), end = transform.applyToPoint(line.last);
  const dx = end.x - start.x, dy = end.y - start.y, length = Math.hypot(dx, dy);
  if (!validCadPoint(start) || !validCadPoint(end) || length <= 1e-8) return null;
  return { id: line.shape.id, start, end, bound: editor.getBindingsInvolvingShape(line.shape.id).length > 0,
    length: settings ? canvasLengthToUnit(length, settings) : length,
    bearing: (Math.atan2(-dy, dx) * 180 / Math.PI + 360) % 360 };
}

export type PickLineAnchor = 'start' | 'middle' | 'end';
export type PickLineField = 'length' | 'bearing' | 'startX' | 'startY' | 'endX' | 'endY';
type PickLine = NonNullable<ReturnType<typeof readPickLine>>;

function targetEndpoints(before: PickLine, settings: CadSettings | null, field: PickLineField, value: number, anchor: PickLineAnchor) {
  const { start, end } = before;
  if (field !== 'length' && field !== 'bearing') {
    // Change only the requested page axis, keeping full precision on the other one.
    const point = field.startsWith('start') ? start : end;
    const axis = field.endsWith('X') ? 'x' : 'y';
    const current = settings ? canvasPointToCad(point, settings) : point;
    const next = { ...current, [axis]: value };
    const position = settings ? cadPointToCanvas(next, settings) : next;
    const moved = { x: point.x, y: point.y, [axis]: position[axis] };
    return point === start ? { start: moved, end } : { start, end: moved };
  }
  const length = field === 'length' ? value : before.length;
  const bearing = field === 'bearing' ? value % 360 : before.bearing;
  if (anchor === 'end') {
    // Direction always reads from the first node to the last, even with the last fixed.
    const first = resolveCadDraftPoint('polar', length, (bearing + 180) % 360, end, settings);
    return first && { start: first, end };
  }
  if (anchor === 'middle') {
    const centre = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const last = resolveCadDraftPoint('polar', length / 2, bearing, centre, settings);
    return last && { start: { x: 2 * centre.x - last.x, y: 2 * centre.y - last.y }, end: last };
  }
  const last = resolveCadDraftPoint('polar', length, bearing, start, settings);
  return last && { start, end: last };
}

export function editPickLine(editor: Editor, id: TLShapeId, settings: CadSettings | null,
  field: PickLineField, value: number, anchor: PickLineAnchor = 'start'): boolean {
  const line = endpoints(editor), before = readPickLine(editor, settings);
  if (!line || !before || before.id !== id || !canWriteCadSnapSettings(editor) ||
      !Number.isFinite(value) || before.bound) return false;
  try {
    assertCadEditable(editor, [id]);
    const target = targetEndpoints(before, settings, field, value, anchor);
    if (!target || !validCadPoints([target.start, target.end], false)) return false;
    const local = (point: CadPoint) => {
      const { x, y } = editor.getPointInShapeSpace(id, point);
      return { x, y };
    };
    const first = target.start === before.start ? line.first : local(target.start);
    const last = target.end === before.end ? line.last : local(target.end);
    if (!validCadPoints([first, last], false)) return false;
    return drawingTransaction(editor, () => {
      if (line.shape.type === 'line' && line.startKey !== null && line.endKey !== null) {
        const points = { ...line.shape.props.points };
        points[line.startKey] = { ...points[line.startKey], ...first };
        points[line.endKey] = { ...points[line.endKey], ...last };
        editor.updateShape({ id, type: 'line', props: { points } });
      } else {
        editor.updateShape({ id, type: 'cad-path', props: { points: [first, last] } });
      }
      const result = readPickLine(editor, settings);
      if (!result || result.id !== id ||
          Math.hypot(result.start.x - target.start.x, result.start.y - target.start.y) > 1e-6 ||
          Math.hypot(result.end.x - target.end.x, result.end.y - target.end.y) > 1e-6) throw new Error('Line edit changed its endpoints');
    });
  } catch { return false; }
}
