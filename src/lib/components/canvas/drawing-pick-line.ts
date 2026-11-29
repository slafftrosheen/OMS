import type { Editor, TLLineShape, TLShapeId } from '@tldraw/tldraw';
import type { CadPathShape } from './shapes/CadShapes';
import { assertCadEditable } from './cad-plans';
import { resolveCadDraftPoint } from './cad-polyline-draft';
import { canvasLengthToUnit, validCadPoint, type CadSettings } from './cad-settings';
import { drawingTransaction } from './drawing-commands';
import { canWriteCadSnapSettings } from './cad-snap-settings';

function endpoints(editor: Editor) {
  const shape = editor.getOnlySelectedShape();
  if (!shape || (shape.type !== 'cad-path' && shape.type !== 'line') || editor.getShapeMask(shape.id) || (shape.meta.omsVectorPaint as { clips?: unknown[] })?.clips?.length) return null;
  if (shape.type === 'cad-path') {
    const props = (shape as CadPathShape).props;
    if (props.closed || props.points.length !== 2) return null;
    return { shape: shape as CadPathShape, first: props.points[0], last: props.points[1], endKey: null };
  }
  const native = shape as TLLineShape;
  if (native.props.spline !== 'line') return null;
  const handles = Object.entries(native.props.points);
  if (handles.length !== 2) return null;
  const [[, first], [endKey, last]] = handles.sort((a, b) => a[1].index < b[1].index ? -1 : 1);
  return { shape: native, first, last, endKey };
}

/** Bearing follows the CAD polar tool, counterclockwise from the page X axis. */
export function readPickLine(editor: Editor, settings: CadSettings | null) {
  const line = endpoints(editor);
  if (!line) return null;
  const transform = editor.getShapePageTransform(line.shape);
  const start = transform.applyToPoint(line.first), end = transform.applyToPoint(line.last);
  const dx = end.x - start.x, dy = end.y - start.y, length = Math.hypot(dx, dy);
  if (!validCadPoint(start) || !validCadPoint(end) || length <= 1e-8) return null;
  return { id: line.shape.id, start, end, length: settings ? canvasLengthToUnit(length, settings) : length,
    bearing: (Math.atan2(-dy, dx) * 180 / Math.PI + 360) % 360 };
}

export function editPickLine(editor: Editor, id: TLShapeId, settings: CadSettings | null, field: 'length' | 'bearing', value: number): boolean {
  const line = endpoints(editor), before = readPickLine(editor, settings);
  if (!line || !before || before.id !== id || !canWriteCadSnapSettings(editor) || !Number.isFinite(value)) return false;
  try {
    assertCadEditable(editor, [id]);
    const end = resolveCadDraftPoint('polar', field === 'length' ? value : before.length,
      field === 'bearing' ? value % 360 : before.bearing, before.start, settings);
    if (!end || Math.hypot(end.x - before.start.x, end.y - before.start.y) <= 1e-8) return false;
    const local = editor.getPointInShapeSpace(id, end);
    if (!validCadPoint(local)) return false;
    const point = { x: local.x, y: local.y };
    return drawingTransaction(editor, () => {
      const shape = line.shape;
      if (shape.type === 'line') {
        editor.updateShape({ id, type: 'line', props: { points: { ...shape.props.points, [line.endKey]: { ...shape.props.points[line.endKey], ...point } } } });
      } else {
        editor.updateShape({ id, type: 'cad-path', props: { points: [line.first, point] } });
      }
      const result = readPickLine(editor, settings);
      if (!result || Math.hypot(result.start.x - before.start.x, result.start.y - before.start.y) > 1e-6 ||
        Math.hypot(result.end.x - end.x, result.end.y - end.y) > 1e-6) throw new Error('Line edit changed its endpoints');
    });
  } catch { return false; }
}
