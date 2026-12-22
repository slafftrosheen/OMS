import type { Editor, TLShape, TLShapeId } from '@tldraw/tldraw';
import { validVectorPaint, type VectorPaint } from './cad-paint';
import { assertCadEditable, cadRevision } from './cad-plans';
import { isProductionLayerProtected } from './cad-production-layers';
import { CAD_APPEARANCE_TYPES, cadShapePaint } from './cad-shape-appearance';
import { canWriteCadSnapSettings } from './cad-snap-settings';
import { isPageSelectionArtwork } from './drawing-select-same';
import { writeDrawingPaintBatch } from './drawing-solid-fill';

export type ColourScope = 'page' | 'selection';
export const colourChannels = ['fill', 'outline', 'stops'] as const;
type Channel = typeof colourChannels[number];
export type ReplaceColourOptions = Record<Channel, boolean> & { scope: ColourScope; source: string; target: string };
export type ColourReview = {
  options: ReplaceColourOptions; key: string; revision: string; ids: TLShapeId[];
  counts: Record<Channel, number>;
};
export const isDrawingRgb = (value: string) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

function sources(editor: Editor, scope: ColourScope) {
  const selected = scope === 'selection' ? editor.getShapeAndDescendantIds([...editor.getSelectedShapeIds()]) : null;
  return editor.getCurrentPageShapesSorted().filter(shape =>
    (!selected || selected.has(shape.id)) && CAD_APPEARANCE_TYPES.has(shape.type) &&
    isPageSelectionArtwork(editor, shape) && !editor.isShapeOrAncestorLocked(shape) &&
    !isProductionLayerProtected(shape) && !editor.getShapeMask(shape.id));
}

/** Read paint only. Do not flatten curves, decode images or treat a hidden
 * fallback fill under a gradient as another occurrence of a colour. */
function visitColours(shape: TLShape, visit: (rgb: string, channel: Channel) => void): VectorPaint | undefined {
  const paint = shape.meta.omsVectorPaint === undefined ? cadShapePaint(shape) : shape.meta.omsVectorPaint;
  if (!validVectorPaint(paint) || paint.clips?.length || paint.raster && paint.raster.usage !== 'material') return;
  const closed = shape.type !== 'cad-arc' && (shape.type !== 'cad-path' || (shape.props as {closed: boolean}).closed);
  if (closed && !paint.fillInk && !paint.raster && paint.fillOpacity > 0) {
    if (paint.gradient) for (const stop of paint.gradient.stops) visit(stop.color.toLowerCase(), 'stops');
    else if (isDrawingRgb(paint.fill)) visit(paint.fill.toLowerCase(), 'fill');
  }
  if (!paint.strokeInk && paint.strokeOpacity > 0 && paint.strokeWidth > 0 && isDrawingRgb(paint.stroke))
    visit(paint.stroke.toLowerCase(), 'outline');
  return paint;
}

export function replacementPalette(editor: Editor, scope: ColourScope): string[] {
  const colours = new Set<string>();
  for (const shape of sources(editor, scope)) visitColours(shape, rgb => colours.add(rgb));
  return [...colours];
}

export function validColourOptions(options: ReplaceColourOptions): boolean {
  return ['page', 'selection'].includes(options.scope) && isDrawingRgb(options.source) && isDrawingRgb(options.target) &&
    options.source.toLowerCase() !== options.target.toLowerCase() &&
    colourChannels.every(channel => typeof options[channel] === 'boolean') && colourChannels.some(channel => options[channel]);
}

function collect(editor: Editor, options: ReplaceColourOptions) {
  if (!validColourOptions(options)) throw new Error('invalid');
  const source = options.source.toLowerCase(), target = options.target.toLowerCase();
  const counts = { fill: 0, outline: 0, stops: 0 };
  const updates: Array<{ shape: TLShape; meta: TLShape['meta'] }> = [];
  for (const shape of sources(editor, options.scope)) {
    const matches = new Set<Channel>();
    const paint = visitColours(shape, (rgb, key) => {
      if (options[key] && rgb === source) { counts[key]++; matches.add(key); }
    });
    if (!paint || !matches.size) continue;
    const next = { ...paint };
    if (matches.has('fill')) next.fill = target;
    if (matches.has('outline')) next.stroke = target;
    if (matches.has('stops') && paint.gradient) {
      next.gradient = { ...paint.gradient, stops: paint.gradient.stops.map(stop =>
        stop.color.toLowerCase() === source ? { ...stop, color: target } : stop) };
    }
    // Preserve all unedited plate metadata, affine maps and material settings.
    updates.push({ shape, meta: { ...shape.meta, omsVectorPaint: JSON.parse(JSON.stringify(next)) } });
  }
  const plan: ColourReview = { options: { ...options }, key: JSON.stringify(options), revision: cadRevision(editor),
    ids: updates.map(item => item.shape.id), counts };
  return { plan, updates };
}

export function reviewColourReplacement(editor: Editor, options: ReplaceColourOptions): ColourReview {
  return collect(editor, options).plan;
}

/** Never apply a cached set of patches. Rebuild under current permissions,
 * including the current selection, and compare the entire reviewed operation. */
export function applyColourReplacement(editor: Editor, review: ColourReview): boolean {
  try {
    if (!canWriteCadSnapSettings(editor) || editor.getEditingShapeId?.() || !review.ids.length) return false;
    const { plan, updates } = collect(editor, review.options);
    if (JSON.stringify(plan) !== JSON.stringify(review)) return false;
    assertCadEditable(editor, plan.ids);
    return writeDrawingPaintBatch(editor, updates);
  } catch { return false; }
}
