import type { CadArcGeometry } from './cad-arc-geometry';
import { lineCubicContacts } from './cad-bezier-intersections';
import { cubicCubicContacts, cubicLoopParameters } from './cad-cubic-intersections';
import { cubicPoints, mix, nodeAt, splitCubic, type CadContour } from './cad-curves';
import { cubicEllipseContacts, ellipseIntersections, lineEllipseIntersections, lineSnapIntersection, type SnapEllipse } from './cad-intersections';
import { CadOperationError } from './cad-plans';
import type { CadPoint } from './cad-settings';

export type TrimSpan = { points: CadPoint[]; straight: boolean; bounds: TrimBounds };
export type TrimBounds = { minX: number; maxX: number; minY: number; maxY: number };
export type TrimConic = { ellipse: SnapEllipse; bounds: TrimBounds };
export type TrimReference = TrimSpan | TrimConic;
const EDGE_EPSILON = 1e-8;

export function trimSpan(points: CadPoint[]): TrimSpan {
  const [a, b, c, d] = points;
  return { points, straight: a.x === b.x && a.y === b.y && c.x === d.x && c.y === d.y, bounds: {
    minX: Math.min(a.x, b.x, c.x, d.x), maxX: Math.max(a.x, b.x, c.x, d.x),
    minY: Math.min(a.y, b.y, c.y, d.y), maxY: Math.max(a.y, b.y, c.y, d.y)
  } };
}

export function trimBoundsOverlap(a: TrimBounds, b: TrimBounds, margin = EDGE_EPSILON) {
  return a.minX <= b.maxX + margin && a.maxX + margin >= b.minX &&
    a.minY <= b.maxY + margin && a.maxY + margin >= b.minY;
}

export function trimLineParameter([a, , , b]: CadPoint[], point: CadPoint) {
  const dx = b.x - a.x, dy = b.y - a.y;
  return Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
}

/** Positions are span index + parameter. Ordinary nodes do not delimit a cut.
 * The current contour supplies its own reference spans for self-intersections. */
export function trimIntersections(target: TrimSpan[], references: TrimReference[], closed: boolean) {
  const budget = { remaining: 16384, incomplete: false };
  let comparisons = 0, conicPairs = 0;
  const positions: number[] = [];
  const add = (index: number, t: number) => {
    if (!Number.isFinite(t)) return;
    if (t <= EDGE_EPSILON) t = 0;
    if (t >= 1 - EDGE_EPSILON) t = 1;
    const value = index + t;
    positions.push(closed && value === target.length ? 0 : value);
  };
  const average = (axis: 'X' | 'Y') => {
    const min = `min${axis}` as const, max = `max${axis}` as const;
    let low = Infinity, high = -Infinity, width = 0;
    for (const { bounds } of target) {
      low = Math.min(low, bounds[min]); high = Math.max(high, bounds[max]);
      width += bounds[max] - bounds[min];
    }
    return width / (high - low || 1);
  };
  const axis = average('X') <= average('Y') ? 'X' : 'Y';
  const low = `min${axis}` as const, high = `max${axis}` as const;
  const sorted = references.map((reference, index) => ({ reference, index }))
    .sort((a, b) => a.reference.bounds[low] - b.reference.bounds[low]);
  const candidates = target.map((span, index) => ({ span, index })).sort((a, b) => a.span.bounds[low] - b.span.bounds[low]);
  let nextReference = 0;
  let active: typeof sorted = [];
  for (const { index, span } of candidates) {
    const [a, , , b] = span.points;
    const loop = span.straight ? null : cubicLoopParameters(span.points);
    if (loop) loop.forEach(t => add(index, t));
    const following = closed ? (index + 1) % target.length : index + 1;
    const previous = closed ? (index + target.length - 1) % target.length : index - 1;
    while (nextReference < sorted.length && sorted[nextReference].reference.bounds[low] <= span.bounds[high] + EDGE_EPSILON)
      active.push(sorted[nextReference++]);
    active = active.filter(({ reference }) => reference.bounds[high] >= span.bounds[low] - EDGE_EPSILON);
    for (const { reference, index: otherIndex } of active) {
      if (++comparisons > 200000) throw new CadOperationError('limit');
      if (span === reference || !trimBoundsOverlap(span.bounds, reference.bounds)) continue;
      const adjacent = otherIndex < target.length &&
        (otherIndex === previous || otherIndex === following);
      const offer = (t: number, u: number) => {
        if (adjacent && (otherIndex === following && t >= 1 - EDGE_EPSILON && u <= EDGE_EPSILON ||
            otherIndex === previous && t <= EDGE_EPSILON && u >= 1 - EDGE_EPSILON)) return;
        add(index, t);
      };
      if ('ellipse' in reference) {
        if (span.straight) {
          for (const point of lineEllipseIntersections(a, b, reference.ellipse)) add(index, trimLineParameter(span.points, point));
        } else {
          if (++conicPairs > 128) throw new CadOperationError('limit');
          for (const { t } of cubicEllipseContacts(span.points, reference.ellipse, budget)) add(index, t);
          if (budget.incomplete) throw new CadOperationError('limit');
        }
        continue;
      }
      const [c, , , d] = reference.points;
      if (span.straight && reference.straight) {
        const point = lineSnapIntersection(a, b, c, d);
        if (point) offer(trimLineParameter(span.points, point), trimLineParameter(reference.points, point));
      } else {
        const contacts = span.straight ? lineCubicContacts(a, b, reference.points)
          : reference.straight ? lineCubicContacts(c, d, span.points) : cubicCubicContacts(span.points, reference.points, budget);
        if (budget.incomplete) throw new CadOperationError('limit');
        for (const { t, u } of contacts) {
          if (span.straight) offer(u, t);
          else offer(t, u);
        }
      }
    }
  }
  return positions.sort((a, b) => a - b).filter((value, i) => !i || value - positions[i - 1] > EDGE_EPSILON);
}

function piece(contour: CadContour, from: number, to: number): CadContour {
  const segments = contour.nodes.length - (contour.closed ? 0 : 1);
  const nodes: CadContour['nodes'] = [];
  for (let i = Math.floor(from); i < Math.ceil(to); i++) {
    const index = i % segments, lo = Math.max(0, from - i), hi = Math.min(1, to - i);
    const a = contour.nodes[index], b = contour.nodes[(index + 1) % contour.nodes.length];
    const straight = !a.outX && !a.outY && !b.inX && !b.inY;
    let [start, out, incoming, end] = cubicPoints(a, b);
    if (straight) {
      start = out = mix(a, b, lo);
      end = incoming = mix(a, b, hi);
    } else {
      let controls = [start, out, incoming, end];
      if (hi < 1) controls = splitCubic(controls, hi)[0];
      if (lo > 0) controls = splitCubic(controls, lo / hi)[1];
      [start, out, incoming, end] = controls;
    }
    const last = nodes.at(-1) ?? nodeAt(start);
    if (!nodes.length) nodes.push(last);
    last.outX = lo === 0 && hi === 1 ? a.outX : out.x - start.x;
    last.outY = lo === 0 && hi === 1 ? a.outY : out.y - start.y;
    if (last.mode === 'symmetric' && Math.hypot(last.inX + last.outX, last.inY + last.outY) > EDGE_EPSILON)
      last.mode = 'smooth';
    nodes.push({ ...nodeAt(end), mode: hi === 1 ? b.mode : 'corner',
      inX: lo === 0 && hi === 1 ? b.inX : incoming.x - end.x,
      inY: lo === 0 && hi === 1 ? b.inY : incoming.y - end.y });
  }
  nodes.at(-1)!.mode = 'corner';
  return { closed: false, nodes };
}

const fullTurn = 360;
const wrapTurn = (degrees: number) => ((degrees % fullTurn) + fullTurn) % fullTurn;

export function conicTrimPosition(ellipse: SnapEllipse, point: CadPoint) {
  const x = point.x - ellipse.center.x, y = point.y - ellipse.center.y;
  const c = Math.cos(ellipse.rotation), s = Math.sin(ellipse.rotation);
  const local = Math.atan2((s * x - c * y) / ellipse.ry, (c * x + s * y) / ellipse.rx);
  const position = wrapTurn(local * 180 / Math.PI - ellipse.start);
  return fullTurn - position <= EDGE_EPSILON ? 0 : position;
}

/** All contacts lie on the source's actual visible sweep. Turn the contact
 * points into distances in degrees from the start, preserving wrapped arcs. */
export function conicTrimIntersections(target: TrimConic, references: TrimReference[]) {
  const conic = target.ellipse;
  const budget = { remaining: 16384, incomplete: false };
  let curvePairs = 0;
  const angles: number[] = [];
  for (const reference of references) {
    if (!trimBoundsOverlap(target.bounds, reference.bounds)) continue;
    if (('ellipse' in reference || !reference.straight) && ++curvePairs > 128) throw new CadOperationError('limit');
    const contacts = 'ellipse' in reference ? ellipseIntersections(conic, reference.ellipse, budget)
      : reference.straight ? lineEllipseIntersections(reference.points[0], reference.points[3], conic)
      : cubicEllipseContacts(reference.points, conic, budget).map(({ point }) => point);
    if (budget.incomplete) throw new CadOperationError('limit');
    for (const contact of contacts) {
      const position = conicTrimPosition(conic, contact);
      if (position <= conic.end - conic.start + EDGE_EPSILON) angles.push(position);
    }
  }
  angles.sort((a, b) => a - b);
  return angles.filter((value, i) => !i || value - angles[i - 1] > EDGE_EPSILON);
}

type Interval = [start: number, end: number];

/** An open outline may use an existing end. A closed outline needs two
 * isolated contacts and may wrap through its seam in either result. */
function trimIntervals(length: number, closed: boolean, contacts: number[], position: number) {
  if (!Number.isFinite(position) || position < 0 || position > length + EDGE_EPSILON ||
      contacts.some(t => Math.abs(t - position) < EDGE_EPSILON ||
        closed && Math.abs(Math.abs(t - position) - length) < EDGE_EPSILON)) return null;
  const boundaries = closed ? contacts : contacts.filter(t => t > EDGE_EPSILON && t < length - EDGE_EPSILON);
  if (boundaries.length < (closed ? 2 : 1)) return null;
  const before = boundaries.findLast(t => t < position) ?? (closed ? boundaries.at(-1)! - length : 0);
  const after = boundaries.find(t => t > position) ?? (closed ? boundaries[0] + length : length);
  const removed: Interval = before < 0 ? [before + length, after + length] : [before, after];
  const retained: Interval[] = closed ? [[after, before + length]] : [];
  if (!closed && before > 0) retained.push([0, before]);
  if (!closed && after < length) retained.push([after, length]);
  return { removed, retained };
}

export function trimContourInterval(contour: CadContour, contacts: number[], position: number) {
  const length = contour.nodes.length - (contour.closed ? 0 : 1);
  const interval = trimIntervals(length, contour.closed, contacts, position);
  if (!interval) return null;
  // Normalize the beginning of a wrapped contour. Its upper limit may still
  // cross the seam, which piece() handles by traversing the original spans.
  const contourPiece = ([start, end]: Interval) => {
    const wraps = start >= length ? length : 0;
    return piece(contour, start - wraps, end - wraps);
  };
  return { removed: contourPiece(interval.removed), retained: interval.retained.map(contourPiece) };
}

export function conicTrimInterval(conic: SnapEllipse, contacts: number[], position: number) {
  const sweep = conic.end - conic.start;
  const interval = trimIntervals(sweep, sweep === fullTurn, contacts, position);
  if (!interval) return null;
  const arc = ([start, end]: Interval): CadArcGeometry => {
    const startAngle = wrapTurn(conic.start + start);
    return { radius: conic.rx, ...(conic.ry !== conic.rx ? { radiusY: conic.ry } : {}), startAngle, endAngle: startAngle + (end - start) };
  };
  return { removed: arc(interval.removed), retained: interval.retained.map(arc) };
}
