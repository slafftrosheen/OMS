import type { CadPoint } from './cad-settings';

type Span = { index: number; start: CadPoint; dx: number; dy: number; minX: number; maxX: number; minY: number; maxY: number };

/** All points are in model millimetres. A cubic whose controls stay on the
 * finite chord covers that straight span, regardless of its parameterization. */
function straightSpan(points: CadPoint[], index: number): Span | undefined {
  const [a, b, c, d] = points;
  const dx = d.x - a.x, dy = d.y - a.y, squared = dx * dx + dy * dy;
  if (squared === 0) return;
  const onChord = (point: CadPoint) => {
    const x = point.x - a.x, y = point.y - a.y, projection = x * dx + y * dy;
    return Math.abs(x * dy - y * dx) <= 32 * Number.EPSILON * squared && projection >= 0 && projection <= squared;
  };
  if (!onChord(b) || !onChord(c)) return;
  return { index, start: a, dx, dy, minX: Math.min(a.x,d.x), maxX: Math.max(a.x,d.x), minY: Math.min(a.y,d.y), maxY: Math.max(a.y,d.y) };
}

function interiorCrossing(a: Span, b: Span): CadPoint | undefined {
  const det = a.dx * b.dy - a.dy * b.dx;
  const tolerance = 32 * Number.EPSILON * (Math.abs(a.dx * b.dy) + Math.abs(a.dy * b.dx));
  if (Math.abs(det) <= tolerance) return;
  const dx = b.start.x - a.start.x, dy = b.start.y - a.start.y;
  const t = (dx * b.dy - dy * b.dx) / det, u = (dx * a.dy - dy * a.dx) / det;
  // Endpoint contacts have a different meaning for cutters. Allow rounding
  // around the ends so an ordinary shared vertex cannot appear as a crossing.
  const epsilon = 64 * Number.EPSILON;
  if (t <= epsilon || t >= 1 - epsilon || u <= epsilon || u >= 1 - epsilon) return;
  return { x: a.start.x + t * a.dx, y: a.start.y + t * a.dy };
}

/** Sweep the less crowded axis and stop if a path would monopolize the UI.
 * The caller keeps the other checks and reports incomplete crossing coverage. */
export function visitStraightSelfCrossings(
  segments: CadPoint[][], budget: { remaining: number },
  visit: (first: number, second: number, location: CadPoint) => void,
): boolean {
  const spans: Span[] = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, widths = 0, heights = 0;
  for (const [index, points] of segments.entries()) {
    const span = straightSpan(points, index);
    if (!span) continue;
    spans.push(span);
    minX = Math.min(minX, span.minX); maxX = Math.max(maxX, span.maxX);
    minY = Math.min(minY, span.minY); maxY = Math.max(maxY, span.maxY);
    widths += span.maxX - span.minX; heights += span.maxY - span.minY;
  }
  const sweepX = widths / (maxX - minX || 1) <= heights / (maxY - minY || 1);
  const low = sweepX ? 'minX' : 'minY', high = sweepX ? 'maxX' : 'maxY';
  const otherLow = sweepX ? 'minY' : 'minX', otherHigh = sweepX ? 'maxY' : 'maxX';
  spans.sort((a, b) => a[low] - b[low]);
  for (let i = 0; i < spans.length; i++) {
    const a = spans[i];
    for (let j = i + 1; j < spans.length && spans[j][low] <= a[high]; j++) {
      if (budget.remaining <= 0) return false;
      budget.remaining--;
      const b = spans[j];
      if (b[otherLow] > a[otherHigh] || b[otherHigh] < a[otherLow] || Math.abs(a.index - b.index) === 1) continue;
      const location = interiorCrossing(a, b);
      if (location) visit(Math.min(a.index, b.index), Math.max(a.index, b.index), location);
    }
  }
  return true;
}
