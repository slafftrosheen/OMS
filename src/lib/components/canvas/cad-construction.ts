import { atom, type Editor } from '@tldraw/tldraw';
import { CAD_MAX_COORDINATE, validCadPoint, type CadPoint } from './cad-settings';
import { arcContour, nodeAt, validContours, type CadBezierNode } from './cad-curves';

const normalize = (angle: number) => ((angle % 360) + 360) % 360;

/** Circumcircle in translated coordinates: avoids cancellation far from the origin. */
export function threePointGeometry(kind: 'arc' | 'circle', a: CadPoint, b: CadPoint, c: CadPoint) {
  if (![a, b, c].every(validCadPoint)) return null;
  const u = { x: b.x - a.x, y: b.y - a.y }, v = { x: c.x - a.x, y: c.y - a.y };
  const ul = Math.hypot(u.x, u.y), vl = Math.hypot(v.x, v.y), cross = u.x * v.y - u.y * v.x;
  if (Math.min(ul, vl, Math.hypot(c.x - b.x, c.y - b.y)) < 1e-6 || Math.abs(cross) < ul * vl * 1e-10) return null;
  const ux = ul * ul, vx = vl * vl;
  const offset = { x: (ux * v.y - vx * u.y) / (2 * cross), y: (u.x * vx - v.x * ux) / (2 * cross) };
  const center = { x: a.x + offset.x, y: a.y + offset.y }, radius = Math.hypot(offset.x, offset.y);
  if (!validCadPoint(center) || !Number.isFinite(radius) || radius < 1e-6 || radius > CAD_MAX_COORDINATE) return null;
  // Keep the whole circle within the same coordinate envelope as other CAD tools.
  if (!validCadPoint({ x: center.x - radius, y: center.y - radius }) || !validCadPoint({ x: center.x + radius, y: center.y + radius })) return null;
  if (kind === 'circle') {
    if (radius * 2 > CAD_MAX_COORDINATE) return null;
    return { type: 'cad-ellipse', x: center.x - radius, y: center.y - radius, props: { w: radius * 2, h: radius * 2 } };
  }
  const angle = (p: CadPoint) => normalize(Math.atan2(center.y - p.y, p.x - center.x) * 180 / Math.PI);
  const start = angle(a), through = angle(b), end = angle(c);
  // Native arcs travel counterclockwise. Reverse endpoints for a clockwise input,
  // retaining the requested locus through the middle point, including major arcs.
  const forward = normalize(through - start) < normalize(end - start);
  const startAngle = forward ? start : end, sweep = forward ? normalize(end - start) : normalize(start - end);
  if (sweep < 1e-8 || sweep >= 360 - 1e-8) return null;
  return { type: 'cad-arc', ...center, props: { radius, startAngle, endAngle: startAngle + sweep } };
}

export type ThreePointKind = 'arc' | 'circle' | 'rectangle' | 'ellipse' | 'curve';
export type ThreePointCurveMode = 'free' | 'symmetric' | 'circular';

/** Author an open curve from A to B. The third point belongs to the curve,
 * which is stored as ordinary editable cubic spans, including the circular variant. */
export function threePointCurveGeometry(a: CadPoint, b: CadPoint, through: CadPoint, mode: ThreePointCurveMode) {
  if (![a, b, through].every(validCadPoint)) return null;
  const dx = b.x - a.x, dy = b.y - a.y, chord = Math.hypot(dx, dy);
  if (chord < 1e-6) return null;
  const nx = -dy / chord, ny = dx / chord;
  const height = (through.x - a.x) * nx + (through.y - a.y) * ny;
  const middle = mode === 'symmetric'
    ? { x: a.x + dx / 2 + height * nx, y: a.y + dy / 2 + height * ny }
    : through;
  const first = Math.hypot(middle.x - a.x, middle.y - a.y);
  const second = Math.hypot(middle.x - b.x, middle.y - b.y);
  if (Math.min(first, second) < 1e-6) return null;
  let nodes: CadBezierNode[];
  if (Math.abs(height) < 1e-8) {
    if (first >= chord || second >= chord) return null;
    nodes = [nodeAt(a), nodeAt(b)];
  } else if (mode === 'circular') {
    const circle = threePointGeometry('arc', a, middle, b);
    const radius = circle?.props.radius;
    if (!circle || !radius) return null;
    const angle = (p: CadPoint) => Math.atan2(p.y - circle.y, p.x - circle.x);
    const direction = -Math.sign(height), turn = 2 * Math.PI;
    const span = (from: CadPoint, to: CadPoint) => {
      const start = angle(from), sweep = direction * (((angle(to) - start) * direction + turn) % turn);
      return arcContour(circle.x, circle.y, radius, radius, start, sweep, Math.PI / 4, false).nodes;
    };
    // Split at the picked point so both endpoints and that point are exact.
    const left = span(a, middle), right = span(middle, b);
    Object.assign(left[0], { x: a.x, y: a.y });
    Object.assign(left[left.length - 1], { x: middle.x, y: middle.y, outX: right[0].outX, outY: right[0].outY });
    Object.assign(right[right.length - 1], { x: b.x, y: b.y });
    nodes = [...left, ...right.slice(1)];
  } else {
    // Chord-length parameterization keeps curvature well behaved near either end.
    // Solve the quadratic through the pick, then degree-elevate it to a cubic.
    const t = first / (first + second), u = 1 - t;
    const controlX = (middle.x - a.x - t * t * dx) / (2 * u * t);
    const controlY = (middle.y - a.y - t * t * dy) / (2 * u * t);
    nodes = [
      { ...nodeAt(a), outX: controlX * 2 / 3, outY: controlY * 2 / 3 },
      { ...nodeAt(b), inX: (controlX - dx) * 2 / 3, inY: (controlY - dy) * 2 / 3 },
    ];
  }
  const contours = [{ closed: false, nodes }];
  return validContours(contours) ? { type: 'cad-bezier' as const, x: 0, y: 0, props: { contours } } : null;
}

/** A and B form an edge (rectangle) or diameter (ellipse). Only the component
 * of C perpendicular to AB sets the height. Store the actual rotation so the
 * native handles, dimensions and DXF exporter retain the two principal axes. */
export function threePointBoxGeometry(kind: 'rectangle' | 'ellipse', a: CadPoint, b: CadPoint, c: CadPoint) {
  if (![a, b, c].every(validCadPoint)) return null;
  const dx = b.x - a.x, dy = b.y - a.y, w = Math.hypot(dx, dy);
  if (w < 1e-6 || w > CAD_MAX_COORDINATE) return null;
  const nx = -dy / w, ny = dx / w;
  const distance = nx * (c.x - a.x) + ny * (c.y - a.y);
  const h = Math.abs(distance) * (kind === 'ellipse' ? 2 : 1);
  if (h < 1e-6 || h > CAD_MAX_COORDINATE) return null;
  const offset = kind === 'ellipse' ? -h / 2 : Math.min(0, distance);
  const x = a.x + offset * nx, y = a.y + offset * ny;
  const rotation = Math.atan2(dy, dx);
  if (![a, b].every(base => [offset, offset + h].every(v =>
    validCadPoint({ x: base.x + v * nx, y: base.y + v * ny })))) return null;
  if (kind === 'ellipse') return { type: 'cad-ellipse' as const, x, y, rotation, props: { w, h } };
  return { type: 'cad-path' as const, x, y, rotation, props: { closed: true,
    points: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }] } };
}

export interface CadConstruction {
  kind: ThreePointKind | 'angle' | 'knife' | 'bspline'; points: CadPoint[]; pointer: CadPoint | null; valid: boolean;
}
export function threePointHintKey({ kind, points }: CadConstruction) {
  if (kind === 'bspline') return 'bsplineHelp';
  if (kind === 'curve') return !points.length ? 'startCurveBaseline' : points.length === 1 ? 'endBaseline' : 'setCurveThrough';
  if (kind === 'rectangle' || kind === 'ellipse') {
    if (!points.length) return kind === 'rectangle' ? 'startRectEdge' : 'startEllipseAxis';
    if (points.length === 1) return 'endBaseline';
    return kind === 'rectangle' ? 'setRectHeight' : 'setEllipseHeight';
  }
  return points.length === 0 ? 'pickFirst' : points.length === 1 ? 'pickThrough' : kind === 'arc' ? 'pickArcEnd' : 'pickThird';
}

function constructionAtom() { return atom<CadConstruction | null>('cad construction', null); }
const sessions = new WeakMap<Editor, ReturnType<typeof constructionAtom>>();
export function cadConstruction(editor: Editor) {
  let value = sessions.get(editor);
  if (!value) { value = constructionAtom(); sessions.set(editor, value); }
  return value;
}
