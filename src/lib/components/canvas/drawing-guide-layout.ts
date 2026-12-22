import { CAD_MAX_COORDINATE, unitLengthToCanvas, type CadSettings } from './cad-settings';
import { MAX_DRAWING_GUIDES, type DrawingGuideAxis, type DrawingGuideGeometry } from './drawing-guides';

export interface GuideLayoutFrame { x: number; y: number; w: number; h: number }
export interface GuideLayoutOptions {
  left: number; right: number; top: number; bottom: number;
  columns: number; rows: number; columnGap: number; rowGap: number;
}
export interface GuideLayoutLine { axis: DrawingGuideAxis; position: number }

// Use the same exact, protected artwork bounds as the Frame selection action.
// A horizontal or vertical line alone cannot define a two-dimensional layout.
export function selectionGuideFrame(edges: readonly DrawingGuideGeometry[]): GuideLayoutFrame | null {
  const x: number[] = [], y: number[] = [];
  for (const edge of edges) {
    if (edge.axis === 'angle') return null;
    (edge.axis === 'x' ? x : y).push(edge.position);
  }
  if (x.length !== 2 || y.length !== 2) return null;
  return { x: Math.min(...x), y: Math.min(...y), w: Math.abs(x[1] - x[0]), h: Math.abs(y[1] - y[0]) };
}

const epsilon = 1e-7;
function coincident(line: GuideLayoutLine, guide: DrawingGuideGeometry) {
  if (guide.axis !== 'angle') return line.axis === guide.axis && Math.abs(guide.position - line.position) <= epsilon;
  // A rotated horizontal or vertical guideline can still occupy a grid line.
  const degrees = ((guide.angle % 180) + 180) % 180;
  return degrees === (line.axis === 'x' ? 90 : 0) && Math.abs(guide.pivot[line.axis] - line.position) <= epsilon;
}

/** All margins are insets from the named physical edge in document units.
 * Compute each boundary directly to avoid accumulating errors on long sheets.
 * A zero gutter has a single shared edge. Never truncate a layout at capacity. */
export function drawingGuideLayout(frame: GuideLayoutFrame, options: GuideLayoutOptions,
  settings: CadSettings | null, existing: readonly DrawingGuideGeometry[]) {
  const { x, y, w, h } = frame;
  const { columns, rows, left, right, top, bottom, columnGap, rowGap } = options;
  if (![x, y, x + w, y + h].every(n => Number.isFinite(n) && Math.abs(n) <= CAD_MAX_COORDINATE) ||
      w <= epsilon || h <= epsilon ||
      ![columns, rows].every(n => Number.isInteger(n) && n > 0 && n <= MAX_DRAWING_GUIDES) ||
      ![left, right, top, bottom, columnGap, rowGap].every(n => Number.isFinite(n) && n >= 0)) return null;

  const px = (value: number) => settings ? unitLengthToCanvas(value, settings) : value;
  const lines: GuideLayoutLine[] = [];
  function axisLayout(axis: DrawingGuideAxis, start: number, end: number, count: number, gap: number) {
    const size = (end - start - (count - 1) * gap) / count;
    if (!Number.isFinite(size) || size <= epsilon || (count > 1 && gap > 0 && gap <= epsilon)) return null;
    lines.push({ axis, position: start });
    for (let i = 1; i < count; i++) {
      const next = start + i * (size + gap);
      if (gap > 0) lines.push({ axis, position: next - gap });
      lines.push({ axis, position: next });
    }
    lines.push({ axis, position: end });
    return size;
  }
  const cellWidth = axisLayout('x', x + px(left), x + w - px(right), columns, px(columnGap));
  const cellHeight = axisLayout('y', y + px(top), y + h - px(bottom), rows, px(rowGap));
  if (cellWidth === null || cellHeight === null) return null;
  const guides = lines.filter(line => !existing.some(guide => coincident(line, guide)));
  const available = MAX_DRAWING_GUIDES - existing.length;
  return { lines, guides, cellWidth, cellHeight, skipped: lines.length - guides.length,
    available, fits: guides.length <= available };
}
