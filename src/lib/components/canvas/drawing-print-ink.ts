import type { Editor, TLShape } from '@tldraw/tldraw';
import { assertCadEditable } from './cad-plans';
import { canWriteCadSnapSettings } from './cad-snap-settings';
import { paintMetadata } from './cad-vector';
import type { VectorPaint } from './cad-paint';
import { CAD_APPEARANCE_TYPES } from './cad-shape-appearance';
import { getPrintInk, inkPreviewHex, processChannels, validPrintInk, type InkChannel, type PrintInk, type ProcessCMYK } from './cad-print-ink';
import { readPropertyPaintSelection, writeDrawingPaintBatch } from './drawing-solid-fill';

export function documentSpotInks(editor: Editor, skip?: { shapes: Set<string>; channel: InkChannel }) {
  const definitions = new Map<string, ProcessCMYK>();
  const conflicts = new Set<string>();
  for (const page of editor.getPages()) for (const id of editor.getPageShapeIds(page)) {
    const shape = editor.getShape(id);
    if (!shape || !CAD_APPEARANCE_TYPES.has(shape.type) || !shape.meta.omsVectorPaint) continue;
    const paint = shape.meta.omsVectorPaint as unknown as VectorPaint;
    for (const channel of ['fill', 'stroke'] as const) {
      if (skip?.channel === channel && skip.shapes.has(id) || typeof paint[channel] !== 'string') continue;
      const ink = getPrintInk(paint, channel);
      if (ink?.kind !== 'spot') continue;
      const previous = definitions.get(ink.name);
      if (previous && processChannels.some(key => previous[key] !== ink.alternate[key])) conflicts.add(ink.name);
      else if (!previous) definitions.set(ink.name, ink.alternate);
    }
  }
  return { definitions, conflicts };
}

export function applyDrawingPrintInk(editor: Editor, expected: readonly TLShape[], channel: InkChannel, ink: PrintInk | null):
  'applied' | 'unavailable' | 'conflict' {
  try {
    if (!canWriteCadSnapSettings(editor) || !['fill','stroke'].includes(channel) || ink !== null && !validPrintInk(ink)) return 'unavailable';
    const sources = readPropertyPaintSelection(editor);
    if (!sources?.length || sources.length !== expected.length || sources.some(({shape}, i) => shape !== expected[i])) return 'unavailable';
    if (ink && channel === 'fill' && sources.some(({closed, paint}) => !closed || paint.raster && paint.raster.usage !== 'material')) return 'unavailable';
    assertCadEditable(editor, expected.map(shape => shape.id));
    if (ink?.kind === 'spot') {
      const { definitions, conflicts } = documentSpotInks(editor, { shapes: new Set(expected.map(shape => shape.id)), channel });
      const existing = definitions.get(ink.name);
      if (conflicts.has(ink.name) || existing && processChannels.some(key => existing[key] !== ink.alternate[key])) return 'conflict';
    }
    const updates = sources.map(({shape, paint}) => {
      const key = channel === 'fill' ? 'fillInk' : 'strokeInk';
      const next = { ...paint };
      if (ink) {
        next[channel] = inkPreviewHex(ink);
        next[key] = ink;
        if (channel === 'fill') {
          delete next.gradient;
          delete next.raster;
        }
      } else delete next[key];
      return { shape, meta: { ...shape.meta, ...(channel === 'fill' && ink ? { omsMaterialTexture: null } : {}), omsVectorPaint: paintMetadata(next) } };
    });
    return writeDrawingPaintBatch(editor, updates) ? 'applied' : 'unavailable';
  } catch { return 'unavailable'; }
}
