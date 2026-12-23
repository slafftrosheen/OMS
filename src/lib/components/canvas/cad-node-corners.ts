import { drawingSaveBudget } from './drawing-budget';
import type { Editor } from '@tldraw/tldraw';
import { CAD_CURVE_NODE_LIMIT, CAD_FLATTEN_LIMIT, arcContour, cubicAt, curveBounds, flattenContours, mapContours, nodeAt, validContours, type CadContour } from './cad-curves';
import { cadMmPerPixel, validateCadSettings, CAD_MAX_COORDINATE, type CadPoint, type CadSettings } from './cad-settings';
import { assertCadEditable, cadRevision, CadOperationError, makeCadPlan, type CadPlan } from './cad-plans';
import { cadSelectedShapes } from './cad-editing';
import { editingBSpline } from './cad-bspline-edit';
import { canWriteCadSnapSettings } from './cad-snap-settings';
import { getSelectedCadNodes, setSelectedCadNodes, setCadNodeEditing, type CadNodeSelection } from './cad-node-selection';
import { drawingTransaction } from './drawing-commands';
import type { CadBezierShape } from './shapes/CadBezierShape';

export type CadCornerKind = 'fillet' | 'chamfer';
export const NODE_FILLET_TOLERANCE_MM = 0.005;
type CornerIndex = Pick<CadNodeSelection, 'contourIndex' | 'nodeIndex'>;
interface NodeCornerGeometry { contours: CadContour[]; region: CadPoint[] }
export interface CadNodeCornerPlan extends CadPlan {
  nodeEdit: CadNodeSelection & {
    localContours: CadContour[];
    selectedNodes?: CadNodeSelection[];
    resultNodes?: CornerIndex[];
  };
  /** Page-space close-ups in selection order, including the active node last. */
  cornerBounds?: Array<ReturnType<typeof curveBounds>>;
  originalContours: CadContour[];
  previewBounds: ReturnType<typeof curveBounds>;
}

/** Error of a unit circular cubic. Its squared radial error is proportional to
 * t²(1-t)²(2t-1)², whose maxima are at (3 ± √3)/6. Include roundoff margin. */
function radialError(angle: number): number {
  const a = Math.abs(angle) / 2, c = Math.cos(a), s = Math.sin(a), k = 4 / 3 * Math.tan(a / 2);
  const p = cubicAt([{ x: c, y: -s }, { x: c + k * s, y: -s + k * c },
    { x: c + k * s, y: s - k * c }, { x: c, y: s }], (3 - Math.sqrt(3)) / 6);
  return Math.max(0, Math.hypot(p.x, p.y) - 1) + 32 * Number.EPSILON;
}

export function circularFilletNodes(p: CadPoint, u: CadPoint, v: CadPoint, radius: number, cut: number, tolerance: number) {
  const dot = u.x * v.x + u.y * v.y, turn = -u.x * v.y + u.y * v.x, sign = Math.sign(turn);
  const cx = u.x * cut + u.y * sign * radius, cy = u.y * cut - u.x * sign * radius;
  const sweep = Math.atan2(turn, -dot), start = Math.atan2(u.y * cut - cy, u.x * cut - cx);
  let count = Math.ceil(Math.abs(sweep) / (Math.PI / 2));
  while (radius * radialError(sweep / count) > tolerance) {
    count *= 2;
    if (count > 1024) throw new CadOperationError('limit');
  }
  const nodes = arcContour(cx, cy, radius, radius, start, sweep, Math.abs(sweep) / count).nodes
    .map(node => ({ ...node, x: node.x + p.x, y: node.y + p.y }));
  // Keep tangent points exactly on the two straight edges.
  Object.assign(nodes[0], { x: p.x + u.x * cut, y: p.y + u.y * cut });
  Object.assign(nodes.at(-1)!, { x: p.x + v.x * cut, y: p.y + v.y * cut });
  return nodes;
}

function pointSegmentDistance(p: CadPoint, a: CadPoint, b: CadPoint): number {
  const dx = b.x - a.x, dy = b.y - a.y, length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2)) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}
const cross = (a: CadPoint, b: CadPoint, p: CadPoint) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
function segmentDistance(a: CadPoint, b: CadPoint, c: CadPoint, d: CadPoint): number {
  const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y, denominator = rx * sy - ry * sx;
  if (denominator) {
    const qx = c.x - a.x, qy = c.y - a.y;
    const t = (qx * sy - qy * sx) / denominator, u = (qx * ry - qy * rx) / denominator;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0;
  }
  return Math.min(pointSegmentDistance(a, c, d), pointSegmentDistance(b, c, d), pointSegmentDistance(c, a, b), pointSegmentDistance(d, a, b));
}
function meetsTriangle(a: CadPoint, b: CadPoint, triangle: CadPoint[], tolerance: number): boolean {
  const inside = (p: CadPoint) => {
    const signs = triangle.map((q, i) => cross(q, triangle[(i + 1) % 3], p));
    return signs.every(s => s >= 0) || signs.every(s => s <= 0);
  };
  return inside(a) || inside(b) || triangle.some((p, i) => segmentDistance(a, b, p, triangle[(i + 1) % 3]) <= tolerance);
}

function cornerGeometry(contours: CadContour[], { contourIndex: ci, nodeIndex: ni }: CornerIndex,
  amount: number, kind: CadCornerKind, tolerance: number, outgoing: number) {
  if (!Number.isInteger(ci) || !Number.isInteger(ni)) throw new CadOperationError('corner-node');
  const contour = contours[ci], p = contour?.nodes[ni];
  if (!p || contour.nodes.length < 3 || !contour.closed && (ni === 0 || ni === contour.nodes.length - 1))
    throw new CadOperationError('corner-node');
  const previous = contour.nodes[(ni + contour.nodes.length - 1) % contour.nodes.length], next = contour.nodes[(ni + 1) % contour.nodes.length];
  if (previous.outX || previous.outY || p.inX || p.inY || p.outX || p.outY || next.inX || next.inY)
    throw new CadOperationError('corner-neighbours');
  const before = Math.hypot(previous.x - p.x, previous.y - p.y), after = Math.hypot(next.x - p.x, next.y - p.y);
  if (before < 1e-8 || after < 1e-8) throw new CadOperationError('corner-node');
  const u = { x: (previous.x - p.x) / before, y: (previous.y - p.y) / before };
  const v = { x: (next.x - p.x) / after, y: (next.y - p.y) / after };
  const dot = Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y)), turn = -u.x * v.y + u.y * v.x;
  if (Math.abs(turn) < 1e-8) throw new CadOperationError('corner-node');
  const angle = Math.acos(dot), cut = kind === 'chamfer' ? amount : amount / Math.tan(angle / 2);
  const nextCut = kind === 'chamfer' ? outgoing : cut;
  if (!Number.isFinite(cut) || cut < 1e-8 || cut >= before - 1e-8 ||
      !Number.isFinite(nextCut) || nextCut < 1e-8 || nextCut >= after - 1e-8) throw new CadOperationError('corner-size');
  const a = nodeAt({ x: p.x + u.x * cut, y: p.y + u.y * cut }), b = nodeAt({ x: p.x + v.x * nextCut, y: p.y + v.y * nextCut });
  const region = [{ x: p.x, y: p.y }, { x: a.x, y: a.y }, { x: b.x, y: b.y }];
  const clearance = Math.min(tolerance / 5, cut / 1000, nextCut / 1000);
  const replacement = kind === 'fillet' ? circularFilletNodes(p, u, v, amount, cut, tolerance) : [a, b];
  return { ci, ni, cut, nextCut, after, replacement, region, clearance, resultIndex: -1,
    minX: Math.min(p.x, a.x, b.x) - clearance, maxX: Math.max(p.x, a.x, b.x) + clearance,
    minY: Math.min(p.y, a.y, b.y) - clearance, maxY: Math.max(p.y, a.y, b.y) + clearance };
}
type Corner = ReturnType<typeof cornerGeometry>;

/** Each replacement stays inside its corner triangle. Test against the original
 * compound path, including holes. Flatten each nearby cubic at most once using
 * the tightest requested clearance and a single budget for the entire edit. */
function requireClearCorners(contours: CadContour[], corners: Corner[]): void {
  let remaining = CAD_FLATTEN_LIMIT;
  for (const [ci, { nodes, closed }] of contours.entries()) {
    for (let i = 0; i < nodes.length - (closed ? 0 : 1); i++) {
      const j = (i + 1) % nodes.length, a = nodes[i], b = nodes[j];
      const minX = Math.min(a.x, b.x, a.x + a.outX, b.x + b.inX), maxX = Math.max(a.x, b.x, a.x + a.outX, b.x + b.inX);
      const minY = Math.min(a.y, b.y, a.y + a.outY, b.y + b.inY), maxY = Math.max(a.y, b.y, a.y + a.outY, b.y + b.inY);
      const nearby = corners.filter(c => !(ci === c.ci && (i === c.ni || j === c.ni)) &&
        minX <= c.maxX && maxX >= c.minX && minY <= c.maxY && maxY >= c.minY);
      if (!nearby.length) continue;
      let points: CadPoint[] = [a, b];
      if (a.outX || a.outY || b.inX || b.inY) {
        const tolerance = Math.min(...nearby.map(c => c.clearance));
        try { points = flattenContours([{ closed: false, nodes: [a, b] }], tolerance, remaining)[0]; }
        catch { throw new CadOperationError('limit'); }
      }
      // Budget includes repeated clearance checks when one broad cubic
      // spans the bounding boxes of many selected corners.
      remaining -= points.length * nearby.length;
      if (remaining < 0) throw new CadOperationError('limit');
      for (const { region, clearance } of nearby) for (let k = 1; k < points.length; k++)
        if (meetsTriangle(points[k - 1], points[k], region, clearance)) throw new CadOperationError('corner-intersection');
    }
  }
}

/** Measure every corner on the same source. Index changes and the two uses
 * of a shared edge (including the closing edge) are independent of pick order. */
function cornersAtNodes(contours: CadContour[], selected: CornerIndex[], amount: number,
  kind: CadCornerKind, tolerance: number, outgoing: number) {
  if (!validContours(contours) || !Number.isFinite(amount) || amount <= 0 || amount > CAD_MAX_COORDINATE ||
      !['fillet', 'chamfer'].includes(kind) || !Number.isFinite(tolerance) || tolerance <= 0)
    throw new CadOperationError('corner-size');
  let count = contours.reduce((n, c) => n + c.nodes.length, 0);
  const byContour = contours.map(() => new Map<number, Corner>());
  const corners = selected.map(node => {
    const c = cornerGeometry(contours, node, amount, kind, tolerance, outgoing);
    if (byContour[c.ci].has(c.ni)) throw new CadOperationError('corner-node');
    byContour[c.ci].set(c.ni, c);
    count += c.replacement.length - 1;
    if (count > CAD_CURVE_NODE_LIMIT) throw new CadOperationError('limit');
    return c;
  });
  for (const c of corners) {
    const next = byContour[c.ci].get((c.ni + 1) % contours[c.ci].nodes.length);
    if (next && c.nextCut + next.cut >= c.after - 1e-8) throw new CadOperationError('corner-size');
  }
  requireClearCorners(contours, corners);
  const result = structuredClone(contours);
  for (const [ci, contour] of result.entries()) {
    if (!byContour[ci].size) continue;
    const nodes: CadContour['nodes'] = [];
    for (const [ni, node] of contour.nodes.entries()) {
      const c = byContour[ci].get(ni);
      if (!c) { nodes.push(node); continue; }
      c.resultIndex = nodes.length;
      nodes.push(...c.replacement);
    }
    contour.nodes = nodes;
  }
  if (!validContours(result)) throw new CadOperationError('limit');
  return { contours: result, corners };
}

export function cornerAtNode(contours: CadContour[], ci: number, ni: number, amount: number, kind: CadCornerKind, tolerance: number, outgoing = amount): NodeCornerGeometry {
  const result = cornersAtNodes(contours, [{ contourIndex: ci, nodeIndex: ni }], amount, kind, tolerance, outgoing);
  return { contours: result.contours, region: result.corners[0].region };
}

export function prepareNodeCorner(editor: Editor, settings: CadSettings, amountMm: number, kind: CadCornerKind, outgoingMm = amountMm): CadNodeCornerPlan {
  return prepareCornerEdit(editor, settings, amountMm, kind, outgoingMm, false);
}

export function prepareSelectedNodeCorners(editor: Editor, settings: CadSettings, amountMm: number, kind: CadCornerKind, outgoingMm = amountMm): CadNodeCornerPlan {
  return prepareCornerEdit(editor, settings, amountMm, kind, outgoingMm, true);
}

function prepareCornerEdit(editor: Editor, settings: CadSettings, amountMm: number, kind: CadCornerKind, outgoingMm: number, batch: boolean): CadNodeCornerPlan {
  if (!validateCadSettings(settings)) throw new CadOperationError('geometry');
  const selection = getSelectedCadNodes(editor), selected = selection.at(-1);
  let shapes;
  try { shapes = cadSelectedShapes(editor); }
  catch (error) { if ((error as CadOperationError).code === 'unsupported') throw new CadOperationError('corner-source'); throw error; }
  if (!selected || shapes.length !== 1 || shapes[0].id !== selected.shapeId) throw new CadOperationError('corner-node');
  const shape = shapes[0] as CadBezierShape, factor = cadMmPerPixel(settings);
  if (editingBSpline(editor) || editor.getBindingsInvolvingShape(shape.id).length) throw new CadOperationError('corner-source');
  const result = cornersAtNodes(shape.props.contours, batch ? selection : [selected], amountMm / factor,
    kind, NODE_FILLET_TOLERANCE_MM / factor, outgoingMm / factor);
  const matrix = editor.getShapePageTransform(shape), page = (p: CadPoint) => matrix.applyToPoint(p);
  const contours = mapContours(result.contours, page);
  const originalContours = mapContours(shape.props.contours, page);
  const regions = result.corners.map(c => ({ closed: true, nodes: c.region.map(p => nodeAt(page(p))) }));
  const resultNodes = result.corners.map(c => ({ contourIndex: c.ci, nodeIndex: c.resultIndex }));
  return { ...makeCadPlan(editor, settings, contours, { name: kind, sourceIds: [shape.id],
    fillRule: shape.props.fillRule, warnings: kind === 'fillet' ? ['node-corner-approximation'] : [] }),
    nodeEdit: { ...selected, localContours: result.contours,
      ...(batch ? { selectedNodes: structuredClone(selection), resultNodes } : {}) },
    originalContours, previewBounds: curveBounds(regions), cornerBounds: regions.map(region => curveBounds([region])) };
}

/** In-place mutation retains parent, object identity, opacity, paint and order.
 * Both the document revision and the transient node selection fence the review. */
export function applyNodeCorner(editor: Editor, plan: CadNodeCornerPlan): boolean {
  try {
    const edit = plan.nodeEdit;
    if (!edit || plan.blocked || !canWriteCadSnapSettings(editor) ||
        !validContours(edit.localContours) || !validContours(plan.contours)) return false;
    assertCadEditable(editor, [edit.shapeId]);
    editor.complete(); editor.setCurrentTool('select');
    const selection = getSelectedCadNodes(editor), selected = selection.at(-1), shapes = cadSelectedShapes(editor);
    if (plan.revision !== cadRevision(editor) || !selected || selected.shapeId !== edit.shapeId ||
        selected.contourIndex !== edit.contourIndex || selected.nodeIndex !== edit.nodeIndex ||
        shapes.length !== 1 || shapes[0].id !== edit.shapeId || editingBSpline(editor) ||
        editor.getBindingsInvolvingShape(shapes[0].id).length) return false;
    if (edit.selectedNodes && (edit.selectedNodes.length !== selection.length ||
        edit.selectedNodes.some((n, i) => n.contourIndex !== selection[i].contourIndex || n.nodeIndex !== selection[i].nodeIndex))) return false;
    const serialized = JSON.stringify(edit.localContours);
    if (editor.store) {
      const currentSize = JSON.stringify(editor.store.getStoreSnapshot()).length;
      const oldSize = JSON.stringify((shapes[0] as CadBezierShape).props.contours).length;
      if (currentSize - oldSize + serialized.length > drawingSaveBudget(editor)) return false;
    }
    const success = drawingTransaction(editor, () => {
      editor.updateShapes([{ id: shapes[0].id, type: 'cad-bezier', props: { contours: edit.localContours } }]);
      const saved = editor.getShape(shapes[0].id) as CadBezierShape | undefined;
      if (saved?.props.contours !== edit.localContours && JSON.stringify(saved?.props.contours) !== serialized)
        throw new CadOperationError('failed');
    });
    if (success) {
      setSelectedCadNodes(editor, edit.resultNodes ?? [edit]);
      setCadNodeEditing(editor, true);
    }
    return success;
  } catch { return false; }
}
