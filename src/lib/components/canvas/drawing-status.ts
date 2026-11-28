import type { TLShape } from '@tldraw/tldraw';
import { CAD_APPEARANCE_TYPES, cadShapePaint, cadPaintHasFill, cadPaintHasStroke } from './cad-shape-appearance';
import type { VectorGradient } from './cad-appearance';
import type { VectorPaint } from './cad-paint';

/** A colour as the status bar shows it: a hex, none (crossed swatch) or mixed. */
export type DrawingStatusPaint = { kind: 'colour'; hex: string } | { kind: 'none' } | { kind: 'mixed' }
  | { kind: 'gradient'; gradient: VectorGradient } | { kind: 'bitmap'; source: string };
export interface DrawingSelectionSummary {
  /** Shape-type key for the copy dictionary (`rectangle`, `cad-bezier`, `group`, …) or null when mixed. */
  type: string | null;
  count: number;
  fill: DrawingStatusPaint | null;
  outline: DrawingStatusPaint | null;
  outlineWidth: number | null;
  /** A device hairline has no fixed physical width to display. */
  outlineHairline?: boolean;
}

type Theme = Record<string, { solid: string; semi?: string; pattern?: string } | unknown>;
const solid = (theme: Theme, color: unknown) => {
  const entry = typeof color === 'string' ? theme[color] as { solid?: string } | undefined : undefined;
  return entry?.solid ?? null;
};

function cadFill(paint: VectorPaint): DrawingStatusPaint {
  if (!cadPaintHasFill(paint)) return { kind: 'none' };
  if (paint.raster) return { kind: 'bitmap', source: paint.raster.fileId || paint.raster.png };
  if (paint.gradient) return { kind: 'gradient', gradient: paint.gradient };
  return { kind: 'colour', hex: paint.fill };
}

function shapePaint(shape: TLShape, theme: Theme): { fill: DrawingStatusPaint; outline: DrawingStatusPaint; width: number | 'hairline' | null } | null {
  const props = shape.props as Record<string, unknown>;
  if (CAD_APPEARANCE_TYPES.has(shape.type)) {
    const paint = cadShapePaint(shape);
    const outline: DrawingStatusPaint = cadPaintHasStroke(paint) ? { kind: 'colour', hex: paint.stroke } : { kind: 'none' };
    return { fill: cadFill(paint), outline, width: outline.kind === 'none' ? null : paint.hairline ? 'hairline' : paint.strokeWidth };
  }
  if (typeof props.color !== 'string') return null;
  const hex = solid(theme, props.color);
  if (!hex) return null;
  if (shape.type === 'text') return { fill: { kind: 'colour', hex }, outline: { kind: 'none' }, width: null };
  const fillStyle = typeof props.fill === 'string' ? props.fill : 'none';
  return { fill: fillStyle === 'none' ? { kind: 'none' } : { kind: 'colour', hex }, outline: { kind: 'colour', hex }, width: null };
}

function same(a: DrawingStatusPaint, b: DrawingStatusPaint) {
  if (a === b) return true;
  if (a.kind !== b.kind) return false;
  if (a.kind === 'colour' && b.kind === 'colour') return a.hex.toLowerCase() === b.hex.toLowerCase();
  if (a.kind === 'gradient' && b.kind === 'gradient') return JSON.stringify(a.gradient) === JSON.stringify(b.gradient);
  if (a.kind === 'bitmap' && b.kind === 'bitmap') return a.source === b.source;
  return true;
}

/** One line of status: what is selected and its fill and outline, like a desktop vector suite. */
export function summarizeDrawingSelection(shapes: readonly TLShape[], theme: Theme): DrawingSelectionSummary {
  const typeOf = (shape: TLShape) => {
    if (shape.type === 'geo') return String((shape.props as { geo?: string }).geo ?? 'geo');
    if (shape.type === 'cad-ellipse') return 'ellipse';
    return shape.type;
  };
  const types = new Set(shapes.map(typeOf));
  const paints = shapes.map(shape => shapePaint(shape, theme));
  const merge = (pick: (paint: NonNullable<typeof paints[number]>) => DrawingStatusPaint): DrawingStatusPaint | null => {
    if (!paints.length) return null;
    const valid = paints.find(paint => paint !== null);
    if (!valid) return null;
    const first = pick(valid);
    return paints.every(paint => paint && same(pick(paint), first)) ? first : { kind: 'mixed' };
  };
  const widths = new Set(paints.map(paint => paint?.width ?? null));
  const width = widths.size === 1 ? [...widths][0] : null;
  return {
    type: types.size === 1 ? [...types][0] : null,
    count: shapes.length,
    fill: merge(paint => paint.fill),
    outline: merge(paint => paint.outline),
    outlineWidth: typeof width === 'number' ? width : null,
    ...(width === 'hairline' ? { outlineHairline: true } : {}),
  };
}
