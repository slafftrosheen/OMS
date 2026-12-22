import {
  CAD_MAX_COORDINATE, convertCadUnit, unitLengthToCanvas, validCadPoint,
  type CadPoint, type CadSettings, type CadUnit
} from './cad-settings';

export type GraphPaperDraft = {
  columns: string; rows: string; gapX: string; gapY: string; width: string; height: string;
  fixed: boolean; shared: boolean; unit: CadUnit | 'px';
};
export type GraphPaperOptions = {
  columns: number; rows: number; gapX: number; gapY: number;
  cell: { w: number; h: number } | null; shared: boolean;
};
export type GraphPaperLayout = GraphPaperOptions & {
  x: number; y: number; w: number; h: number; cell: { w: number; h: number };
};
export type GraphPaperPath = { closed: boolean; points: CadPoint[] };
export const GRAPH_AXIS_LIMIT = 64;
export const GRAPH_CELL_LIMIT = 400;
const minimum = 1e-6;

export function graphPaperDraft(settings: CadSettings | null, old?: GraphPaperDraft): GraphPaperDraft {
  const unit = settings?.unit ?? 'px';
  if (old && old.unit === unit) return old;
  const from = old?.unit ?? 'mm';
  const length = (value: string) => !value || unit === 'px' || from === 'px'
    ? value : String(convertCadUnit(Number(value), from, unit));
  return {
    unit, columns: old?.columns ?? '4', rows: old?.rows ?? '3',
    gapX: length(old?.gapX ?? '0'), gapY: length(old?.gapY ?? '0'),
    width: length(old?.width ?? '50'), height: length(old?.height ?? '30'),
    fixed: old?.fixed ?? false, shared: old?.shared ?? false
  };
}

export function graphPaperOptions(draft: GraphPaperDraft, settings: CadSettings | null): GraphPaperOptions | null {
  const d = graphPaperDraft(settings, draft);
  const length = (value: string) => !value.trim() ? NaN : settings ? unitLengthToCanvas(Number(value), settings) : Number(value);
  const options = {
    columns: Number(d.columns), rows: Number(d.rows), shared: d.shared,
    gapX: d.shared || Number(d.columns) === 1 ? 0 : length(d.gapX),
    gapY: d.shared || Number(d.rows) === 1 ? 0 : length(d.gapY),
    cell: d.fixed ? { w: length(d.width), h: length(d.height) } : null
  };
  return validOptions(options) ? options : null;
}

function validOptions({ columns, rows, gapX, gapY, shared, cell }: GraphPaperOptions) {
  return [columns, rows].every(n => Number.isInteger(n) && n > 0 && n <= GRAPH_AXIS_LIMIT) &&
    (shared ? gapX === 0 && gapY === 0 : columns * rows <= GRAPH_CELL_LIMIT) &&
    [gapX, gapY].every(n => Number.isFinite(n) && n >= 0 && n < CAD_MAX_COORDINATE) &&
    (!cell || (cell.w >= minimum && cell.h >= minimum &&
      cell.w * columns + gapX * (columns - 1) <= CAD_MAX_COORDINATE &&
      cell.h * rows + gapY * (rows - 1) <= CAD_MAX_COORDINATE));
}

/** A free drag defines the overall bounds. Shift constrains the individual cells.
 * Fixed dimensions use the pointer as the top left or, with Alt, the centre. */
export function graphPaperLayout(options: GraphPaperOptions, start: CadPoint, end: CadPoint,
  square = false, centered = false): GraphPaperLayout | null {
  if (!validOptions(options) || !validCadPoint(start) || !validCadPoint(end)) return null;
  const { columns, rows, gapX, gapY, cell } = options;
  const dx = end.x - start.x, dy = end.y - start.y;
  const gapsX = (columns - 1) * gapX, gapsY = (rows - 1) * gapY;
  const scale = centered ? 2 : 1;
  let cw = cell?.w ?? (Math.abs(dx) * scale - gapsX) / columns;
  let ch = cell?.h ?? (Math.abs(dy) * scale - gapsY) / rows;
  if (square && !cell) cw = ch = Math.max(cw, ch);
  if (!(cw >= minimum && ch >= minimum)) return null;
  const w = cw * columns + gapsX, h = ch * rows + gapsY;
  const origin = cell ? end : start;
  const x = origin.x - (centered ? w / 2 : !cell && dx < 0 ? w : 0);
  const y = origin.y - (centered ? h / 2 : !cell && dy < 0 ? h : 0);
  if (Math.max(w, h) > CAD_MAX_COORDINATE || !validCadPoint({ x, y }) || !validCadPoint({ x: x + w, y: y + h })) return null;
  return { ...options, x, y, w, h, cell: { w: cw, h: ch } };
}

/** Both the live overlay and the committed CAD paths use the same local geometry.
 * Shared lines have one closed perimeter and exactly one path per interior cut. */
export function graphPaperPaths(layout: GraphPaperLayout): GraphPaperPath[] {
  const { columns, rows, gapX, gapY, w, h, cell } = layout;
  const rectangle = (x: number, y: number, width: number, height: number) => ({
    closed: true, points: [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }]
  });
  const paths: GraphPaperPath[] = [];
  if (layout.shared) {
    paths.push(rectangle(0, 0, w, h));
    for (let i = 1; i < columns; i++) {
      const x = i * cell.w;
      paths.push({ closed: false, points: [{ x, y: 0 }, { x, y: h }] });
    }
    for (let i = 1; i < rows; i++) {
      const y = i * cell.h;
      paths.push({ closed: false, points: [{ x: 0, y }, { x: w, y }] });
    }
  } else {
    for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
      paths.push(rectangle(col * (cell.w + gapX), row * (cell.h + gapY), cell.w, cell.h));
    }
  }
  return paths;
}
