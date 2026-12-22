import { graphPaperLayout } from './cad-graph-paper';
import { CAD_MAX_COORDINATE, unitLengthToCanvas, type CadSettings } from './cad-settings';
import { TRANSFORM_ANCHORS, transformAnchorPoint, type TransformAnchor } from './drawing-transform';
import { MAX_DRAWING_GUIDES, type DrawingGuideAxis, type DrawingGuideGeometry } from './drawing-guides';

export interface GuideLayoutFrame { x: number; y: number; w: number; h: number }
export type GuideLayoutPlacement = 'edges' | 'centers' | 'both';
export type GuideLayoutOptions = {
  left: number; right: number; top: number; bottom: number;
  columnGap: number; rowGap: number; placement?: GuideLayoutPlacement;
} & (
  | { mode?: 'count'; columns: number; rows: number }
  | { mode: 'fixed'; cellWidth: number; cellHeight: number; anchor: TransformAnchor }
);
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

// Keep decimal millimetre conversions at an exact multiple from losing the
// last cell to rounding. Never reduce the count just to fit the guide budget.
function fitCount(span: number, size: number, gap: number) {
  const ratio = (span + gap) / (size + gap);
  return Math.floor(ratio + 32 * Number.EPSILON * ratio);
}

/** Equal-count layouts fill the inset frame. Fixed layouts preserve each cell's
 * physical size and align the complete grid in the remaining space. */
export function drawingGuideLayout(frame: GuideLayoutFrame, options: GuideLayoutOptions,
  settings: CadSettings | null, existing: readonly DrawingGuideGeometry[]) {
  const { x, y, w, h } = frame;
  const { left, right, top, bottom, columnGap, rowGap, placement = 'edges' } = options;
  if (![x, y, x + w, y + h].every(n => Number.isFinite(n) && Math.abs(n) <= CAD_MAX_COORDINATE) ||
      w <= epsilon || h <= epsilon ||
      ![left, right, top, bottom, columnGap, rowGap].every(n => Number.isFinite(n) && n >= 0) ||
      !['edges', 'centers', 'both'].includes(placement)) return null;

  const px = (value: number) => settings ? unitLengthToCanvas(value, settings) : value;
  const gapX = px(columnGap), gapY = px(rowGap);
  const inner = { x: x + px(left), y: y + px(top), w: w - px(left) - px(right), h: h - px(top) - px(bottom) };
  if (![gapX, gapY, inner.w, inner.h].every(Number.isFinite) || inner.w <= epsilon || inner.h <= epsilon) return null;

  let columns: number, rows: number, cellWidth: number, cellHeight: number;
  let bounds = inner;
  if (options.mode === 'fixed') {
    if (![options.cellWidth, options.cellHeight].every(n => Number.isFinite(n) && n > 0) ||
        !TRANSFORM_ANCHORS.includes(options.anchor)) return null;
    cellWidth = px(options.cellWidth);
    cellHeight = px(options.cellHeight);
    if (cellWidth <= epsilon || cellHeight <= epsilon || cellWidth > inner.w + epsilon || cellHeight > inner.h + epsilon) return null;
    columns = fitCount(inner.w, cellWidth, gapX);
    rows = fitCount(inner.h, cellHeight, gapY);
    const width = cellWidth * columns + gapX * (columns - 1);
    const height = cellHeight * rows + gapY * (rows - 1);
    const offset = transformAnchorPoint({ x: inner.x, y: inner.y,
      w: Math.max(0, inner.w - width), h: Math.max(0, inner.h - height) }, options.anchor);
    bounds = { ...offset, w: width, h: height };
  } else {
    if (options.mode !== undefined && options.mode !== 'count') return null;
    ({ columns, rows } = options);
    cellWidth = (inner.w - (columns - 1) * gapX) / columns;
    cellHeight = (inner.h - (rows - 1) * gapY) / rows;
  }
  if (![columns, rows].every(n => Number.isInteger(n) && n > 0 && n <= MAX_DRAWING_GUIDES) ||
      ![cellWidth, cellHeight].every(n => Number.isFinite(n) && n > (placement === 'both' ? 2 : 1) * epsilon) ||
      (columns > 1 && gapX > 0 && gapX <= epsilon) || (rows > 1 && gapY > 0 && gapY <= epsilon)) return null;

  const edges: GuideLayoutLine[] = [], centers: GuideLayoutLine[] = [];
  function axisLayout(axis: DrawingGuideAxis, start: number, span: number, count: number, size: number, gap: number) {
    for (let i = 0; i < count; i++) {
      const position = start + i * (size + gap);
      if (placement !== 'centers') {
        if (!i || gap > 0) edges.push({ axis, position });
        edges.push({ axis, position: i === count - 1 ? start + span : position + size });
      }
      if (placement !== 'edges') centers.push({ axis, position: position + size / 2 });
    }
  }
  axisLayout('x', bounds.x, bounds.w, columns, cellWidth, gapX);
  axisLayout('y', bounds.y, bounds.h, rows, cellHeight, gapY);
  const lines = [...edges, ...centers];
  if (lines.some(line => !Number.isFinite(line.position) || Math.abs(line.position) > CAD_MAX_COORDINATE)) return null;
  const guides = lines.filter(line => !existing.some(guide => coincident(line, guide)));
  const available = MAX_DRAWING_GUIDES - existing.length;
  return { lines, edges, centers, guides, columns, rows, bounds, cellWidth, cellHeight,
    pitchX: cellWidth + gapX, pitchY: cellHeight + gapY, skipped: lines.length - guides.length,
    available, fits: guides.length <= available };
}

/** Use the exact layout in page space, without converting rounded UI labels.
 * Mixed gutters would leave some closed cells with coincident cut edges. */
export function graphPaperFromGuides(layout: ReturnType<typeof drawingGuideLayout>) {
  if (!layout || layout.centers.length) return null;
  const { columns, rows, bounds, pitchX, pitchY, cellWidth, cellHeight } = layout;
  const gapX = columns > 1 ? pitchX - cellWidth : 0;
  const gapY = rows > 1 ? pitchY - cellHeight : 0;
  const shared = gapX === 0 && gapY === 0;
  if (!shared && (columns > 1 && !gapX || rows > 1 && !gapY)) return null;
  return graphPaperLayout({ columns, rows, gapX, gapY, shared, cell: { w: cellWidth, h: cellHeight } },
    bounds, bounds);
}
